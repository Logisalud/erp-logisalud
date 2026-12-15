// 0089: «Rechazado por el cliente» avisa a Natalia en el momento, y el conductor puede deshacer el rechazo mientras la ruta no esté cerrada
// y no haya un caso de devolución abierto por ese rechazo. Nada se borra.
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type BaseDePrueba, crearBaseDePrueba, falla } from './helpers'

let base: BaseDePrueba
let conductor: string
let ajeno: string
let jt: string
let natalia: string
let ruta: string
let p1: string
let p2: string
let p3: string
let salida3: string
const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' })
const q = (sql: string, args: unknown[] = []) => base.admin.query(sql, args).then((r) => r.rows)
const uno = async (sql: string, args: unknown[] = []) => (await q(sql, args))[0]
const como = <T>(id: string, fn: (c: import('pg').Client) => Promise<T>) => base.como(id, fn)
const evento = (quien: string, parada: string, ev: string, datos: Record<string, unknown> = {}) => como(quien, async (c) => (await c.query('select wms.registrar_evento_parada($1, $2, $3::jsonb) id', [parada, ev, JSON.stringify(datos)])).rows[0].id as string)
const deshacer = (quien: string, parada: string, motivo: string) => como(quien, async (c) => (await c.query('select wms.deshacer_rechazo_parada($1, $2) id', [parada, motivo])).rows[0].id as string)
const entrega = { recibio_nombre: 'María Pérez', recibio_documento: '12345678' }
const estadoRuta = async () => (await uno('select estado from wms.rutas where id = $1', [ruta])).estado as string

async function persona(rol: string): Promise<string> {
  const id = randomUUID()
  await base.admin.query('insert into auth.users (id) values ($1)', [id])
  await base.admin.query('insert into wms.usuario_roles (user_id, rol) values ($1, $2)', [id, rol])
  return id
}
async function parada(n: number, salida: string | null = null): Promise<string> {
  const pd = (await uno(`insert into wms.pedidos_despacho (pedido_id, version, numero, fecha, cliente_id, cliente_nombre, cliente_ruc, snapshot, cambios, vigente, importado_por, salida_id)
    values ($1, 1, $1, current_date, 'c1', $2, null, $3::jsonb, '{}', true, $4, $5) returning id`, [`rd-${n}-${randomUUID().slice(0, 4)}`, `Botica ${n} SAC`, JSON.stringify({ cliente: { direccion: `Av. Prueba ${n}` }, lineas: [{ cantidad: 5 }] }), jt, salida])).id
  const pedidoId = (await uno('select pedido_id from wms.pedidos_despacho where id = $1', [pd])).pedido_id
  return (await uno(`insert into wms.ruta_paradas (ruta_id, secuencia, pedido_id, pedido_despacho_id) values ($1, $2, $3, $4) returning id`, [ruta, n, pedidoId, pd])).id
}

beforeAll(async () => {
  base = await crearBaseDePrueba({ piloto: true })
  jt = await persona('jefe_transporte'); natalia = await persona('aprobador_devoluciones')
  conductor = await persona('conductor'); ajeno = await persona('conductor')
  const c = (await uno(`insert into wms.personal_transporte (nombre, funcion, usuario_id) values ('Luis Prueba', 'CONDUCTOR', $1) returning id`, [conductor])).id
  await base.admin.query(`insert into wms.personal_transporte (nombre, funcion, usuario_id) values ('Otro Prueba', 'CONDUCTOR', $1)`, [ajeno])
  ruta = (await uno(`insert into wms.rutas (numero, fecha, estado, conductor_id, creada_por) values ('RUT-TEST-RD', $1, 'EN_RUTA', $2, $3) returning id`, [hoy, c, jt])).id
  const dueno = (await uno(`select id from wms.propietarios where codigo = 'LOGISSA'`)).id
  salida3 = (await uno(`insert into wms.salidas (numero, tipo, motivo, propietario_id, estado, creada_por) values ('SAL-2026-97001', 'DISTRIBUCION', 'VENTA', $1, 'ABIERTA', $2) returning id`, [dueno, jt])).id
  p1 = await parada(1); p2 = await parada(2); p3 = await parada(3, salida3)
}, 120_000)
afterAll(async () => { await base?.cerrar() })

describe('Rechazo en ruta: aviso a Natalia y deshacer (0089)', () => {
  it('al marcar «Rechazado por el cliente» le llega un aviso a Natalia (sin caso todavía) y otro al Jefe de Transporte', async () => {
    await evento(conductor, p1, 'LLEGUE')
    await evento(conductor, p1, 'RECHAZADO', { motivo: 'No hizo ese pedido' })
    const a = await uno(`select caso_id, parada_id, tipo, destino, mensaje from wms.devolucion_avisos where parada_id = $1`, [p1])
    expect(a).toMatchObject({ caso_id: null, parada_id: p1, tipo: 'RECHAZO_EN_RUTA', destino: 'aprobador_devoluciones' })
    expect(a.mensaje).toMatch(/RUT-TEST-RD: Botica 1 SAC .*No hizo ese pedido/)
    expect(await uno(`select estado from wms.alertas where clave = $1`, [`retorno-parada:${p1}`])).toMatchObject({ estado: 'ABIERTA' })
    // Natalia lo ve y lo puede marcar leído
    const id = (await como(natalia, (c) => c.query(`select id from wms.devolucion_avisos where parada_id = $1`, [p1]))).rows[0].id
    await como(natalia, (c) => c.query('select wms.marcar_aviso_devolucion($1)', [id]))
    expect((await uno('select leido_en from wms.devolucion_avisos where id = $1', [id])).leido_en).not.toBeNull()
  })
  it('«No se pudo entregar» no le avisa a Natalia', async () => {
    await evento(conductor, p2, 'NO_ENTREGADO', { motivo: 'Local cerrado' })
    expect(await q('select 1 from wms.devolucion_avisos where parada_id = $1', [p2])).toHaveLength(0)
  })
  it('deshacer exige motivo, que sea su ruta y que haya un rechazo; «no se pudo entregar» no se deshace', async () => {
    expect((await falla(deshacer(conductor, p1, 'ok'))).message).toMatch(/al menos 5 letras/)
    expect((await falla(deshacer(ajeno, p1, 'Natalia habló con el cliente'))).code).toBe('42501')
    expect((await falla(deshacer(jt, p1, 'Natalia habló con el cliente'))).code).toBe('42501')
    expect((await falla(deshacer(conductor, p2, 'Natalia habló con el cliente'))).message).toMatch(/no tiene un rechazo/)
  })
  it('el conductor deshace el rechazo: queda en el historial, la parada vuelve a «Llegué», se puede entregar y la ruta vuelve a estar en ruta', async () => {
    await evento(conductor, p3, 'LLEGUE')
    await evento(conductor, p3, 'RECHAZADO', { motivo: 'Dice que no lo pidió' })
    expect(await estadoRuta()).toBe('PENDIENTE_CIERRE')   // las tres paradas tienen resultado
    await deshacer(conductor, p1, 'Natalia habló con el cliente y lo acepta')
    expect(await estadoRuta()).toBe('EN_RUTA')
    const ev = await q(`select evento, deshace_evento is not null deshace from wms.ruta_paradas_eventos where parada_id = $1 order by creado_en`, [p1])
    expect(ev.map((x) => x.evento)).toEqual(['LLEGUE', 'RECHAZADO', 'RECHAZO_DESHECHO'])
    expect(await uno(`select estado, nota_atencion from wms.alertas where clave = $1`, [`retorno-parada:${p1}`])).toMatchObject({ estado: 'ATENDIDA', nota_atencion: expect.stringMatching(/Natalia habló/) })
    expect(await uno(`select tipo, destino from wms.devolucion_avisos where parada_id = $1 and tipo = 'RECHAZO_DESHECHO'`, [p1])).toMatchObject({ destino: 'aprobador_devoluciones' })
    expect(await uno(`select evento from wms.audit_events where evento = 'parada_rechazo_deshecho' and entidad_id = $1`, [p1])).toBeTruthy()
    // no se deshace dos veces; ahora sí se entrega
    expect((await falla(deshacer(conductor, p1, 'Otra vez lo mismo'))).message).toMatch(/no tiene un rechazo/)
    await evento(conductor, p1, 'ENTREGADO', entrega)
    expect(await estadoRuta()).toBe('PENDIENTE_CIERRE')
    expect((await falla(evento(conductor, p1, 'RECHAZADO', { motivo: 'Cambió de opinión' }))).message).toMatch(/ya tiene su resultado/)
    // nada se borra ni se cambia
    expect((await falla(q(`delete from wms.ruta_paradas_eventos where parada_id = $1 and evento = 'RECHAZADO'`, [p1])))).toBeTruthy()
  })
  it('no se deshace si ya se abrió el caso de devolución de esa orden', async () => {
    await base.admin.query(`insert into wms.devolucion_casos (numero, origen, estado, ambito, resolucion, cliente_ruc, cliente_nombre, salida_id, evaluacion, creado_por)
      values ('DEV-2026-09999', 'RECHAZO_ENTREGA', 'APROBADO', 'LIMA', 'NOTA_CREDITO', '20610629793', 'Botica 3 SAC', $1, '{}'::jsonb, $2)`, [salida3, jt])
    expect((await falla(deshacer(conductor, p3, 'Natalia habló con el cliente'))).message).toMatch(/DEV-2026-09999/)
  })
  it('con la ruta cerrada ya no se deshace', async () => {
    const pd = await parada(4)
    await evento(conductor, pd, 'LLEGUE'); await evento(conductor, pd, 'RECHAZADO', { motivo: 'Producto equivocado' })
    await base.admin.query(`update wms.rutas set estado = 'CERRADA' where id = $1`, [ruta])
    expect((await falla(deshacer(conductor, pd, 'Natalia habló con el cliente'))).message).toMatch(/ya se cerró/)
    await base.admin.query(`update wms.rutas set estado = 'EN_RUTA' where id = $1`, [ruta])
  })
  it('es re-ejecutable', async () => {
    await base.admin.query(await readFile('supabase/migrations/0089_wms_rechazo_en_ruta_aviso_y_deshacer.sql', 'utf8'))
    expect((await uno(`select count(*)::int n from pg_constraint where conname = 'ruta_paradas_eventos_deshace_check'`)).n).toBe(1)
  })
})

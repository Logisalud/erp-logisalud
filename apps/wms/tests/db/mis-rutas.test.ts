// Fase 4 · P4 (migración 0043): «Mis rutas» del conductor y del auxiliar de transporte.
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type BaseDePrueba, crearBaseDePrueba, falla } from './helpers'

let base: BaseDePrueba
let conductor: string
let auxiliarT: string
let ajeno: string
let jt: string
let ruta: string
let p1: string
let p2: string
const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' })
const q = (sql: string, args: unknown[] = []) => base.admin.query(sql, args).then((r) => r.rows)
const uno = async (sql: string, args: unknown[] = []) => (await q(sql, args))[0]
const como = <T>(id: string, fn: (c: import('pg').Client) => Promise<T>) => base.como(id, fn)
const HASH = 'a'.repeat(64)
const evento = (quien: string, parada: string, ev: string, datos: Record<string, unknown> = {}) => como(quien, async (c) => (await c.query('select wms.registrar_evento_parada($1, $2, $3::jsonb) id', [parada, ev, JSON.stringify(datos)])).rows[0].id as string)
const entrega = { recibio_nombre: 'María Pérez', recibio_documento: '12345678' }   // sin foto (0080)
const foto = { foto_ref: 'entregas/abc-unidad.jpg', foto_nombre: 'unidad.jpg', foto_hash: HASH, foto_bytes: 2048, foto_tipo: 'image/jpeg' }
const mias = (quien: string) => como(quien, async (c) => (await c.query('select wms.mis_rutas_del_dia() r')).rows[0].r as { id: string; estado: string; paradas: { id: string; cliente: string; eventos: { evento: string }[] }[] }[])

async function persona(rol: string): Promise<string> {
  const id = randomUUID()
  await base.admin.query('insert into auth.users (id) values ($1)', [id])
  await base.admin.query('insert into wms.usuario_roles (user_id, rol) values ($1, $2)', [id, rol])
  return id
}
async function parada(n: number): Promise<string> {
  const pd = (await uno(`insert into wms.pedidos_despacho (pedido_id, version, numero, fecha, cliente_id, cliente_nombre, cliente_ruc, snapshot, cambios, vigente, importado_por)
    values ($1, 1, $1, current_date, 'c1', $2, null, $3::jsonb, '{}', true, $4) returning id`, [`mr-${n}-${randomUUID().slice(0, 4)}`, `Botica ${n} SAC`, JSON.stringify({ cliente: { direccion: `Av. Prueba ${n}`, distrito: 'Lima', telefono: '995021257' }, vendedor: 'Cintya Vilchez', condicionPago: 'CREDITO', lineas: [{ cantidad: 10 }] }), jt])).id
  const pedidoId = (await uno('select pedido_id from wms.pedidos_despacho where id = $1', [pd])).pedido_id
  return (await uno(`insert into wms.ruta_paradas (ruta_id, secuencia, pedido_id, pedido_despacho_id) values ($1, $2, $3, $4) returning id`, [ruta, n, pedidoId, pd])).id
}

beforeAll(async () => {
  base = await crearBaseDePrueba({ piloto: true })
  jt = await persona('jefe_transporte')
  conductor = await persona('conductor'); auxiliarT = await persona('auxiliar_transporte'); ajeno = await persona('conductor')
  const c = (await uno(`insert into wms.personal_transporte (nombre, funcion, usuario_id) values ('Luis Prueba', 'CONDUCTOR', $1) returning id`, [conductor])).id
  const a = (await uno(`insert into wms.personal_transporte (nombre, funcion, usuario_id) values ('Ana Prueba', 'AUXILIAR', $1) returning id`, [auxiliarT])).id
  await base.admin.query(`insert into wms.personal_transporte (nombre, funcion, usuario_id) values ('Otro Prueba', 'CONDUCTOR', $1)`, [ajeno])
  ruta = (await uno(`insert into wms.rutas (numero, fecha, estado, conductor_id, auxiliar_id, creada_por) values ('RUT-TEST-1', $1, 'EN_RUTA', $2, $3, $4) returning id`, [hoy, c, a, jt])).id
  p1 = await parada(1); p2 = await parada(2)
})
afterAll(async () => { await base?.cerrar() })

describe('Mis rutas', () => {
  it('cada quien ve solo sus rutas del día (conductor y auxiliar de la ruta sí; otro conductor, no) y sin leer el inventario', async () => {
    for (const quien of [conductor, auxiliarT]) {
      const r = await mias(quien)
      expect(r).toHaveLength(1)
      expect(r[0].paradas.map((p) => p.cliente)).toEqual(['Botica 1 SAC', 'Botica 2 SAC'])
    }
    expect(await mias(ajeno)).toEqual([])
    expect(Number((await como(conductor, (c) => c.query('select count(*)::int n from wms.saldos'))).rows[0].n)).toBe(0)   // no lee el inventario (RLS)
    expect((await falla(mias(base.personas.charlie.id))).code).toBe('42501')
  })
  it('trae lo que el transportista necesita para iniciar la ruta: teléfono, representante, forma de pago, condición y guía (0062)', async () => {
    const r = (await como(conductor, async (c) => (await c.query('select wms.mis_rutas_del_dia() r')).rows[0].r)) as { paradas: Record<string, unknown>[] }[]
    expect(r[0].paradas[0]).toMatchObject({ telefono: '995021257', representante: 'Cintya Vilchez', forma_pago: 'CREDITO' })
    expect(Object.keys(r[0].paradas[0])).toEqual(expect.arrayContaining(['condicion', 'guia', 'telefono', 'representante', 'forma_pago']))
    // re-ejecutar la migración no duplica nada
    await base.admin.query(await (await import('node:fs/promises')).readFile('supabase/migrations/0062_wms_mis_rutas_con_los_datos_de_la_ruta_interna.sql', 'utf8'))
    expect((await uno(`select (length(pg_get_functiondef(p.oid)) - length(replace(pg_get_functiondef(p.oid), '''representante''', ''))) / length('''representante''') n from pg_proc p where p.pronamespace = 'wms'::regnamespace and p.proname = 'mis_rutas_del_dia'`)).n).toBe(1)
  })
  it('el Jefe de Transporte ve la ruta como la ve el transportista (solo lectura, antes de salir); el conductor y quien no es de transporte, no (0063)', async () => {
    const r = (await como(jt, async (c) => (await c.query('select wms.ruta_como_la_ve_el_transportista($1) r', [ruta])).rows[0].r)) as { numero: string; conductor: string; paradas: Record<string, unknown>[] }
    expect(r).toMatchObject({ numero: 'RUT-TEST-1', conductor: 'Luis Prueba' })
    expect(r.paradas.map((p) => p.cliente)).toEqual(['Botica 1 SAC', 'Botica 2 SAC'])
    expect(r.paradas[0]).toMatchObject({ telefono: '995021257', representante: 'Cintya Vilchez', forma_pago: 'CREDITO' })
    expect((await falla(como(conductor, (c) => c.query('select wms.ruta_como_la_ve_el_transportista($1)', [ruta])))).code).toBe('42501')
    expect((await falla(como(base.personas.sinRol.id, (c) => c.query('select wms.ruta_como_la_ve_el_transportista($1)', [ruta])))).code).toBe('42501')
  })
  it('llegué → entregado con quién recibió (nombre y DNI), sin foto (0080); el orden y las reglas se aplican en la base', async () => {
    expect((await falla(evento(conductor, p1, 'ENTREGADO', entrega))).message).toMatch(/Primero marca «Llegué»/)
    await evento(conductor, p1, 'LLEGUE')
    expect((await falla(evento(conductor, p1, 'LLEGUE'))).message).toMatch(/Ya marcaste/)
    expect((await falla(evento(conductor, p1, 'ENTREGADO', { ...entrega, recibio_documento: '123' }))).message).toMatch(/8 números/)
    expect((await falla(evento(conductor, p1, 'ENTREGADO', { ...entrega, recibio_nombre: '' }))).message).toMatch(/nombre de quien recibió/)
    await evento(auxiliarT, p1, 'ENTREGADO', entrega)
    expect((await uno(`select recibio_nombre, recibio_documento, foto_hash, por from wms.ruta_paradas_eventos where parada_id = $1 and evento = 'ENTREGADO'`, [p1]))).toMatchObject({ recibio_nombre: 'María Pérez', recibio_documento: '12345678', foto_hash: null, por: auxiliarT })
    expect((await falla(evento(conductor, p1, 'NO_ENTREGADO', { motivo: 'cliente ausente' }))).message).toMatch(/ya tiene su resultado/)
    await evento(conductor, p1, 'INCIDENCIA', { motivo: 'Tráfico en la avenida' })   // una incidencia se puede anotar siempre
  })
  it('conformidad del cliente (0056): sin marcar cuenta como conforme; «no» pide el tipo de diferencia (cantidad, descripción, lote o documento)', async () => {
    const r3 = (await uno(`insert into wms.rutas (numero, fecha, estado, conductor_id, creada_por) values ('RUT-TEST-3', $1, 'EN_RUTA', (select id from wms.personal_transporte where usuario_id = $2), $3) returning id`, [hoy, conductor, jt])).id
    const pd = (await uno(`select id from wms.pedidos_despacho limit 1`)).id
    const mk = async (n: number) => (await uno(`insert into wms.ruta_paradas (ruta_id, secuencia, pedido_id, pedido_despacho_id, activa) values ($1, $2, $3, $4, true) returning id`, [r3, n, `conf-${n}`, pd])).id as string
    const [a, b, c] = [await mk(1), await mk(2), await mk(3)]
    for (const x of [a, b, c]) await evento(conductor, x, 'LLEGUE')
    await evento(conductor, a, 'ENTREGADO', entrega)
    expect(await uno(`select conforme, tipo_diferencia from wms.ruta_paradas_eventos where parada_id = $1 and evento = 'ENTREGADO'`, [a])).toMatchObject({ conforme: true, tipo_diferencia: null })
    expect((await falla(evento(conductor, b, 'ENTREGADO', { ...entrega, conforme: false }))).message).toMatch(/Elige qué no coincidió/)
    expect((await falla(evento(conductor, b, 'ENTREGADO', { ...entrega, conforme: false, tipo_diferencia: 'COLOR' }))).message).toMatch(/Elige qué no coincidió/)
    await evento(conductor, b, 'ENTREGADO', { ...entrega, conforme: false, tipo_diferencia: 'lote', detalle_diferencia: 'Llegó otro lote' })
    expect(await uno(`select conforme, tipo_diferencia, detalle_diferencia from wms.ruta_paradas_eventos where parada_id = $1 and evento = 'ENTREGADO'`, [b])).toMatchObject({ conforme: false, tipo_diferencia: 'LOTE', detalle_diferencia: 'Llegó otro lote' })
    await evento(conductor, c, 'RECHAZADO', { motivo: 'No lo quiso recibir', conforme: false, tipo_diferencia: 'CANTIDAD' })   // en un rechazo la conformidad no aplica
    expect(await uno(`select conforme, tipo_diferencia from wms.ruta_paradas_eventos where parada_id = $1 and evento = 'RECHAZADO'`, [c])).toMatchObject({ conforme: null, tipo_diferencia: null })
    const vista = (await mias(conductor)).find((r) => r.id === r3)!.paradas.find((p) => p.id === b)!.eventos.find((e) => e.evento === 'ENTREGADO') as unknown as { conforme: boolean; tipo_diferencia: string }
    expect(vista).toMatchObject({ conforme: false, tipo_diferencia: 'LOTE' })
  })
  it('una sola foto de la unidad antes de salir (0080): con la ruta liberada o en ruta, con foto y huella; ya no hay foto por pedido; no cambia la ruta', async () => {
    const r4 = (await uno(`insert into wms.rutas (numero, fecha, estado, conductor_id, auxiliar_id, creada_por) values ('RUT-TEST-4', $1, 'LIBERADA', (select id from wms.personal_transporte where usuario_id = $2), (select id from wms.personal_transporte where usuario_id = $3), $4) returning id`, [hoy, conductor, auxiliarT, jt])).id
    const pd = (await uno(`select id from wms.pedidos_despacho limit 1`)).id
    const pf = (await uno(`insert into wms.ruta_paradas (ruta_id, secuencia, pedido_id, pedido_despacho_id, activa) values ($1, 1, 'foto-1', $2, true) returning id`, [r4, pd])).id as string
    expect((await falla(evento(conductor, pf, 'FOTO_PEDIDO', foto))).message).toMatch(/Ya no se toma foto por pedido/)
    const unidad = (quien: string, datos: object) => como(quien, (c) => c.query('select wms.registrar_foto_unidad($1, $2::jsonb)', [r4, JSON.stringify(datos)]))
    expect((await falla(unidad(conductor, { foto_nombre: 'x.jpg' }))).message).toMatch(/Falta la foto de la unidad/)
    await unidad(conductor, foto)
    await unidad(auxiliarT, { ...foto, foto_hash: 'b'.repeat(64) })
    expect(Number((await uno(`select count(*)::int n from wms.ruta_fotos_unidad where ruta_id = $1`, [r4])).n)).toBe(2)
    expect((await falla(unidad(ajeno, foto))).code).toBe('42501')
    const vista = (await mias(conductor)).find((r) => r.id === r4) as unknown as { fotos_unidad: { foto_nombre: string }[] }
    expect(vista.fotos_unidad.map((f) => f.foto_nombre)).toEqual(['unidad.jpg', 'unidad.jpg'])
    expect((await falla(base.admin.query('delete from wms.ruta_fotos_unidad'))).message).toMatch(/solo admite agregar/)
    await base.admin.query(`update wms.rutas set estado = 'CERRADA' where id = $1`, [r4])
    expect((await falla(unidad(conductor, foto))).message).toMatch(/antes de salir/)
    await base.admin.query(`update wms.rutas set estado = 'LIBERADA' where id = $1`, [r4])
    expect((await falla(evento(conductor, pf, 'LLEGUE'))).message).toMatch(/todavía no salió/)   // las entregas siguen pidiendo la ruta en camino
    expect((await uno(`select estado from wms.rutas where id = $1`, [r4])).estado).toBe('LIBERADA')
  })
  it('otro conductor no registra nada en una ruta ajena; los eventos solo se agregan', async () => {
    expect((await falla(evento(ajeno, p2, 'LLEGUE'))).code).toBe('42501')
    expect((await falla(base.admin.query('delete from wms.ruta_paradas_eventos'))).message).toMatch(/solo admite agregar/)
    expect((await falla(base.admin.query(`update wms.ruta_paradas_eventos set motivo = 'x'`))).message).toMatch(/solo admite agregar/)
  })
  it('rechazado y no entregado piden motivo y avisan al Jefe de Transporte (retorno por originar); con todas las paradas resueltas la ruta queda pendiente de cierre', async () => {
    expect((await falla(evento(conductor, p2, 'NO_ENTREGADO', { motivo: 'no' }))).message).toMatch(/motivo/)
    await evento(conductor, p2, 'NO_ENTREGADO', { motivo: 'Cliente ausente, local cerrado' })
    const a = await uno(`select tipo, destinatario_rol, mensaje from wms.alertas where tipo = 'RETORNO_POR_ORIGINAR'`)
    expect(a).toMatchObject({ destinatario_rol: 'jefe_transporte' })
    expect(a.mensaje).toMatch(/Origina el retorno/)
    expect((await uno('select estado from wms.rutas where id = $1', [ruta])).estado).toBe('PENDIENTE_CIERRE')
    expect((await mias(conductor))[0].estado).toBe('PENDIENTE_CIERRE')
  })
  it('una ruta que todavía no salió no admite entregas', async () => {
    const r2 = (await uno(`insert into wms.rutas (numero, fecha, estado, conductor_id, creada_por) values ('RUT-TEST-2', $1, 'LIBERADA', (select id from wms.personal_transporte where usuario_id = $2), $3) returning id`, [hoy, conductor, jt])).id
    const pd = (await uno(`select id from wms.pedidos_despacho limit 1`)).id
    const pp = (await uno(`insert into wms.ruta_paradas (ruta_id, secuencia, pedido_id, pedido_despacho_id, activa) values ($1, 1, 'x-lib', $2, true) returning id`, [r2, pd])).id
    expect((await falla(evento(conductor, pp, 'LLEGUE'))).message).toMatch(/todavía no salió/)
  })
  it('ve sus rutas en curso aunque la fecha no sea hoy; las cerradas, solo el día de su fecha (0079)', async () => {
    const c = `(select id from wms.personal_transporte where usuario_id = '${conductor}')`
    const manana = (await uno(`insert into wms.rutas (numero, fecha, estado, conductor_id, creada_por) values ('RUT-TEST-M', ($1::date + 1), 'EN_RUTA', ${c}, $2) returning id`, [hoy, jt])).id
    const ayer = (await uno(`insert into wms.rutas (numero, fecha, estado, conductor_id, creada_por) values ('RUT-TEST-A', ($1::date - 1), 'CERRADA', ${c}, $2) returning id`, [hoy, jt])).id
    const ids = (await mias(conductor)).map((r) => r.id)
    expect(ids).toContain(manana)
    expect(ids).not.toContain(ayer)
  })
})

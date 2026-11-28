// Maestro de transportistas de proveedores (0072): RLS (lee el personal, escriben el Jefe de Transporte y el Administrador), funciones del maestro,
// alta desde el acta por quien registra la firma y firma del transportista elegido del maestro (la firma de siempre + de dónde salió, inmutable).
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type BaseDePrueba, crearBaseDePrueba, falla, idPosicion, idPropietario } from './helpers'
import { ayudasDeIngreso } from './ingreso-ayudas'

let base: BaseDePrueba
let A: ReturnType<typeof ayudasDeIngreso>
let jt: string        // Jefe de Transporte
let conductor: string // rol de campo: no es personal
const IMG = 'firmas/' + 'a'.repeat(16) + '-' + 'b'.repeat(64) + '.png'
const RUC_PROV = '20100000001'

beforeAll(async () => {
  base = await crearBaseDePrueba()
  A = ayudasDeIngreso(base)
  jt = await A.persona('jefe_transporte')
  conductor = await A.persona('conductor')
}, 120_000)
afterAll(async () => { await base?.cerrar() })

const como = <T>(id: string, sql: string, args: unknown[] = []) => base.como(id, async (c) => (await c.query(sql, args)).rows[0] as T)

/** Un acta de recepción de una compra al proveedor RUC_PROV, en borrador y esperando la firma del transportista. */
async function actaEnEspera(): Promise<string> {
  const logissa = await idPropietario(base.admin, 'LOGISSA')
  const producto = await A.productoNuevo()
  const prov = (await A.uno(`insert into compras.proveedores (ruc, razon_social) values ($1, 'Distribuidora Andina') on conflict (ruc) do update set razon_social = excluded.razon_social returning id`, [RUC_PROV])).id
  const oc = await A.uno(`insert into compras.ordenes_compra (codigo, proveedor_id) values ($1, $2) returning id`, ['OC-TR-' + randomUUID().slice(0, 6), prov])
  const oi = (await A.uno(`insert into compras.ordenes_compra_items (oc_id, producto_id, cantidad_pedida) values ($1, $2, 100) returning id`, [oc.id, producto])).id
  const sol = await base.como(base.personas.sandra.id, async (c) => (await c.query(`select wms.crear_solicitud('COMPRA_LOCAL', $1, $2::jsonb, $3::jsonb, true) id`,
    [logissa, JSON.stringify({ oc_id: oc.id, guia_numero: 'T001-77' }), JSON.stringify([{ oc_item_id: oi, lote: 'TR-' + randomUUID().slice(0, 4), vence: '2028-06-30', cantidad: 10 }])])).rows[0].id as string)
  const ing = await A.recibir(sol)
  const pos = await idPosicion(base.admin, 'A-6')
  for (const l of await A.q('select id from wms.solicitud_ingreso_lineas where solicitud_id = $1 and cantidad > 0', [sol])) await A.verificar(l.id, pos)
  await A.datosRecepcion(ing)
  return base.como(base.personas.charlie.id, async (c) => (await c.query('select wms.generar_acta_recepcion($1) id', [ing])).rows[0].id as string)
}

describe('maestro: quién escribe y quién lee', () => {
  let emp: string

  it('el Jefe de Transporte crea la empresa, sus vehículos, conductores y proveedores asociados', async () => {
    emp = (await como<{ id: string }>(jt, `select wms.guardar_transportista(null, 'Transportes del Sur S.A.C.', '20512345678', 'Rosa · 987654321') id`)).id
    const veh = (await como<{ id: string }>(jt, `select wms.guardar_vehiculo_transportista(null, $1, 'abc 123', 'Hyundai') id`, [emp])).id
    const con = (await como<{ id: string }>(jt, `select wms.guardar_conductor_transportista(null, $1, 'Pedro Quispe', '45678912', 'q45678912') id`, [emp])).id
    await como(jt, `select wms.asociar_proveedor_transportista($1, $2, 'Distribuidora Andina')`, [emp, RUC_PROV])
    expect(await A.uno('select placa, placa_norm, marca from wms.transportista_vehiculos where id = $1', [veh])).toEqual({ placa: 'ABC123', placa_norm: 'ABC123', marca: 'Hyundai' })
    expect(await A.uno('select nombre, dni, licencia from wms.transportista_conductores where id = $1', [con])).toEqual({ nombre: 'Pedro Quispe', dni: '45678912', licencia: 'Q45678912' })
    expect((await A.uno('select count(*)::int n from wms.transportista_proveedores where transportista_id = $1 and activo', [emp])).n).toBe(1)
    // Auditoría de respaldo del maestro
    expect((await A.uno(`select count(*)::int n from wms.audit_events where entidad in ('transportistas', 'transportista_vehiculos', 'transportista_conductores')`)).n).toBeGreaterThanOrEqual(3)
  })

  it('el Administrador también edita (cuenta como Jefe de Transporte); se desactiva, no se borra', async () => {
    await como(base.personas.admin.id, `select wms.guardar_transportista($1, 'Transportes del Sur S.A.C.', '20512345678', null, false)`, [emp])
    expect((await A.uno('select activo, contacto from wms.transportistas where id = $1', [emp]))).toEqual({ activo: false, contacto: null })
    await como(jt, `select wms.guardar_transportista($1, 'Transportes del Sur S.A.C.', '20512345678', 'Rosa', true)`, [emp])
    const e = await falla(base.como(jt, (c) => c.query('delete from wms.transportistas where id = $1', [emp])))
    expect(e.message).toMatch(/permission denied/)
  })

  it('valida RUC, placa, DNI y duplicados con mensajes para personas', async () => {
    expect((await falla(como(jt, `select wms.guardar_transportista(null, 'X', '123', null)`))).message).toMatch(/RUC tiene 11 dígitos/)
    expect((await falla(como(jt, `select wms.guardar_transportista(null, 'Otra', '20512345678', null)`))).message).toMatch(/Ya existe una empresa/)
    expect((await falla(como(jt, `select wms.guardar_vehiculo_transportista(null, $1, 'A1', null)`, [emp]))).message).toMatch(/placa tiene entre 5 y 8/)
    expect((await falla(como(jt, `select wms.guardar_vehiculo_transportista(null, $1, 'ABC-123', null)`, [emp]))).message).toMatch(/ya tiene un vehículo con la placa/)
    expect((await falla(como(jt, `select wms.guardar_conductor_transportista(null, $1, 'Juan', '1234', null)`, [emp]))).message).toMatch(/DNI tiene 8 dígitos/)
    expect((await falla(como(jt, `select wms.guardar_conductor_transportista(null, $1, 'Otro', '45678912', null)`, [emp]))).message).toMatch(/ya tiene un conductor con el DNI/)
  })

  it('el almacén, Dirección Técnica y la auditoría leen pero no editan (ni por función ni directo)', async () => {
    for (const quien of [base.personas.charlie.id, base.personas.aux.id, base.personas.katia.id, base.personas.auditor.id]) {
      expect((await base.como(quien, (c) => c.query('select id from wms.transportistas'))).rows.length).toBeGreaterThanOrEqual(1)
      expect((await falla(como(quien, `select wms.guardar_transportista(null, 'Y', '20999999999', null)`))).message).toMatch(/Solo el Jefe de Transporte/)
      expect((await falla(base.como(quien, (c) => c.query(`insert into wms.transportistas (razon_social, ruc) values ('Z', '20888888888')`)))).message).toMatch(/row-level security/)
      const r = await base.como(quien, (c) => c.query(`update wms.transportistas set contacto = 'x' where id = $1`, [emp]))
      expect(r.rowCount).toBe(0)
    }
  })

  it('quien no es personal (conductor, sin rol) no lee el maestro; anon no tiene permiso', async () => {
    for (const quien of [conductor, base.personas.sinRol.id]) {
      expect((await base.como(quien, (c) => c.query('select id from wms.transportistas'))).rows).toEqual([])
      expect((await falla(como(quien, `select wms.guardar_transportista(null, 'Y', '20999999999', null)`))).message).toMatch(/Solo el Jefe de Transporte|Sesión requerida/)
    }
    const c = await base.nuevaConexion()
    await c.query('begin; set local role anon')
    expect((await falla(c.query('select 1 from wms.transportistas'))).message).toMatch(/permission denied/)
    await c.query('rollback')
  })
})

describe('desde el acta: elegir del maestro y agregar lo que falta', () => {
  let emp: string
  let veh: string
  let con: string

  beforeAll(async () => {
    emp = (await A.uno(`select id from wms.transportistas where ruc = '20512345678'`)).id
    veh = (await A.uno('select id from wms.transportista_vehiculos where transportista_id = $1', [emp])).id
    con = (await A.uno('select id from wms.transportista_conductores where transportista_id = $1', [emp])).id
  })

  it('firma con el conductor y el vehículo del maestro: la firma de siempre y de dónde salió (inmutable)', async () => {
    const acta = await actaEnEspera()
    const r = await como<{ r: { completa: boolean } }>(base.personas.charlie.id, `select wms.firmar_acta_transportista($1, $2, $3, $4, 'Pedro Quispe', '45678912', 'ABC-123', $5) r`, [acta, emp, veh, con, IMG])
    expect(r.r.completa).toBe(false)
    expect(await A.uno(`select nombre, dni, placa from wms.acta_firmas where acta_id = $1 and rol_firma = 'TRANSPORTISTA'`, [acta])).toEqual({ nombre: 'Pedro Quispe', dni: '45678912', placa: 'ABC-123' })
    expect(await A.uno('select transportista_id, vehiculo_id, conductor_id from wms.acta_transportista where acta_id = $1', [acta])).toEqual({ transportista_id: emp, vehiculo_id: veh, conductor_id: con })
    expect((await falla(base.admin.query(`update wms.acta_transportista set vehiculo_id = null where acta_id = $1`, [acta]))).message).toMatch(/inmutable/i)
    // Ya firmó: el orden de siempre sigue mandando
    expect((await falla(como(base.personas.charlie.id, `select wms.firmar_acta_transportista($1, $2, $3, $4, 'Pedro Quispe', '45678912', 'ABC-123', $5)`, [acta, emp, veh, con, IMG]))).message).toMatch(/ya firmó/)
  })

  it('si el DNI o la placa no son los del maestro elegido, no se firma (nada queda a medias)', async () => {
    const acta = await actaEnEspera()
    expect((await falla(como(base.personas.charlie.id, `select wms.firmar_acta_transportista($1, $2, $3, $4, 'Pedro Quispe', '11111111', 'ABC-123', $5)`, [acta, emp, veh, con, IMG]))).message).toMatch(/DNI no es el del conductor/)
    expect((await falla(como(base.personas.charlie.id, `select wms.firmar_acta_transportista($1, $2, $3, null, 'Pedro Quispe', '45678912', 'XYZ-999', $4)`, [acta, emp, veh, IMG]))).message).toMatch(/placa no es la del vehículo/)
    expect((await A.uno(`select count(*)::int n from wms.acta_firmas where acta_id = $1`, [acta])).n).toBe(0)
    // Sin elegir del maestro, sigue funcionando como siempre (y no anota nada)
    await como(base.personas.charlie.id, `select wms.firmar_acta_transportista($1, null, null, null, 'Ana Ruiz', '87654321', 'ZZZ-111', $2)`, [acta, IMG])
    expect((await A.uno('select count(*)::int n from wms.acta_transportista where acta_id = $1', [acta])).n).toBe(0)
  })

  it('el auxiliar agrega desde el acta un conductor y un vehículo nuevos (y la empresa nueva queda asociada al proveedor)', async () => {
    const acta = await actaEnEspera()
    const r = (await como<{ r: { transportista_id: string; vehiculo_id: string; conductor_id: string } }>(base.personas.aux.id,
      `select wms.agregar_transportista_desde_acta($1, null, 'Cargas Rápidas S.A.C.', '20600000123', 'B2C-456', 'Volvo', 'Rosa Díaz', '12345678', null) r`, [acta])).r
    expect(r.vehiculo_id).toBeTruthy()
    expect(await A.uno('select ruc, razon_social from wms.transportistas where id = $1', [r.transportista_id])).toEqual({ ruc: '20600000123', razon_social: 'Cargas Rápidas S.A.C.' })
    expect((await A.uno('select count(*)::int n from wms.transportista_proveedores where transportista_id = $1 and ruc = $2', [r.transportista_id, RUC_PROV])).n).toBe(1)
    // Volver a agregar lo mismo lo reutiliza (no duplica, no edita)
    const r2 = (await como<{ r: { vehiculo_id: string; conductor_id: string } }>(base.personas.aux.id,
      `select wms.agregar_transportista_desde_acta($1, $2, null, null, 'b2c 456', 'Otra marca', 'Otro nombre', '12345678', null) r`, [acta, r.transportista_id])).r
    expect(r2).toMatchObject({ vehiculo_id: r.vehiculo_id, conductor_id: r.conductor_id })
    expect((await A.uno('select nombre from wms.transportista_conductores where id = $1', [r.conductor_id])).nombre).toBe('Rosa Díaz')
    await como(base.personas.aux.id, `select wms.firmar_acta_transportista($1, $2, $3, $4, 'Rosa Díaz', '12345678', 'B2C-456', $5)`, [acta, r.transportista_id, r.vehiculo_id, r.conductor_id, IMG])
    // Con la firma puesta, desde esa acta ya no se agrega nada
    expect((await falla(como(base.personas.aux.id, `select wms.agregar_transportista_desde_acta($1, $2, null, null, 'NEW-001', null, null, null, null)`, [acta, r.transportista_id]))).message).toMatch(/ya tiene la firma del transportista/)
  })

  it('Dirección Técnica, el Jefe de Transporte solo, la auditoría y quien no es personal no agregan ni firman como transportista', async () => {
    const acta = await actaEnEspera()
    for (const quien of [base.personas.katia.id, base.personas.auditor.id, conductor, base.personas.sinRol.id]) {
      expect((await falla(como(quien, `select wms.agregar_transportista_desde_acta($1, $2, null, null, 'QWE-123', null, null, null, null)`, [acta, emp]))).message, quien).toMatch(/Solo el personal de almacén|Sesión requerida/)
      expect((await falla(como(quien, `select wms.firmar_acta_transportista($1, $2, $3, $4, 'Pedro Quispe', '45678912', 'ABC-123', $5)`, [acta, emp, veh, con, IMG]))).message, quien).toMatch(/Solo el personal de almacén|Sesión requerida/)
    }
  })
})

// 0092 · Devoluciones en un solo módulo: el caso aprobado crea su solicitud de ingreso (tipo Devolución) y su conteo es el del acta de recepción;
// Facturación recibe el aviso con la firma del Responsable del conteo; sin factura de origen se completa a mano; «No se pudo entregar» y reprogramar.
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type BaseDePrueba, crearBaseDePrueba, falla, idPosicion, idPropietario } from './helpers'
import { ayudasDeIngreso } from './ingreso-ayudas'

let base: BaseDePrueba
let a: ReturnType<typeof ayudasDeIngreso>
let logissa: string
let roberto: string // jefe_transporte (origina retornos)
let gestor: string
let arlette: string
let natalia: string
let n = 0

beforeAll(async () => {
  base = await crearBaseDePrueba(); a = ayudasDeIngreso(base); logissa = await idPropietario(base.admin, 'LOGISSA')
  roberto = await a.persona('jefe_transporte'); gestor = await a.persona('gestor_devoluciones'); arlette = await a.persona('facturacion'); natalia = await a.persona('aprobador_devoluciones')
}, 120_000)
afterAll(async () => { await base?.cerrar() })

/** Una Orden de Salida ya despachada con 40 unidades de un lote (armada directo, como en os5-retornos). */
async function salidaDespachada() {
  n += 1
  const prod = await a.productoNuevo()
  const codigo = (await a.uno('select codigo from catalogo.productos where id = $1', [prod])).codigo as string
  const pos = await idPosicion(base.admin, 'F-1.1')
  const lote = `DU${n}`
  const la = (await a.uno(`insert into wms.lotes (producto_id, codigo, vence, propietario_id) values ($1, $2, '2028-05-31', $3) returning id`, [prod, lote, logissa])).id as string
  const s = (await a.uno(`insert into wms.salidas (numero, tipo, motivo, propietario_id, estado, creada_por) values ($1, 'DISTRIBUCION', 'VENTA', $2, 'CONFIRMADA', $3) returning id`,
    [`SAL-2026-8${String(n).padStart(4, '0')}`, logissa, roberto])).id as string
  const linea = (await a.uno(`insert into wms.salida_lineas (salida_id, producto_id, cantidad, estado) values ($1, $2, 40, 'CONFIRMADA') returning id`, [s, prod])).id
  await base.admin.query(`insert into wms.reservas (linea_id, posicion_id, posicion_origen_id, producto_id, lote_id, propietario_id, procedencia_id, cantidad, estado)
                          values ($1, $2, $2, $3, $4, $5, $6, 40, 'CONSUMIDA')`, [linea, pos, prod, la, logissa, randomUUID()])
  await base.admin.query(`insert into wms.guias_remision (salida_id, numero, lineas, registrada_por) values ($1, $2, '[]'::jsonb, $3)`, [s, `T001-0007${n}`, roberto])
  return { salida: s, prod, codigo, lote }
}
type Salida = Awaited<ReturnType<typeof salidaDespachada>>

const crearCaso = (quien: string, x: Salida, o: { aDevolver: number; motivo?: string; factura?: string | null; reprogramar?: boolean }) =>
  base.como(quien, async (c) => (await c.query('select wms.crear_caso_devolucion($1) r', [{
    origen: 'RECHAZO_ENTREGA', ambito: 'LIMA', resolucion: 'NOTA_CREDITO', cliente: { ruc: '20610629793', nombre: 'BOTICA DE PRUEBA SAC' }, salida_id: x.salida,
    factura: o.factura === null ? null : { numero: o.factura ?? 'F001-5501', origen: 'EXTERNA', fuente: 'MANUAL' }, reprogramar: o.reprogramar ?? false,
    lineas: [{ producto_codigo: x.codigo, producto: 'Producto', lote: x.lote, vence: '2028-05-31', a_devolver: o.aDevolver, motivo: o.motivo ?? 'ERROR_DESPACHO' }],
  }])).rows[0].r as { id: string; numero: string; resultado: string })
/** La matriz manda a excepción lo que no tiene fecha de entrega: Natalia lo aprueba. */
const aprobar = (id: string) => base.como(natalia, (q) => q.query('select wms.decidir_excepcion_devolucion($1, true, null)', [id]))
const caso = (id: string) => a.uno('select * from wms.devolucion_casos where id = $1', [id])
const avisos = (id: string) => a.q('select tipo, destino from wms.devolucion_avisos where caso_id = $1 order by creado_en', [id])

describe('0092 · el caso aprobado se recibe como una solicitud de ingreso', () => {
  it('nace su solicitud (Devolución, por autorizar); el conteo del acta pasa el caso a «contado» y avisa a Facturación; reprogramado avisa al emitir la nota', async () => {
    const x = await salidaDespachada()
    const r = await crearCaso(roberto, x, { aDevolver: 12, reprogramar: true })
    expect((await caso(r.id)).solicitud_id).toBeNull()
    await aprobar(r.id)
    const c = await caso(r.id)
    expect(c.reprogramar).toBe(true)
    const sol = await a.uno('select * from wms.solicitudes_ingreso where id = $1', [c.solicitud_id])
    expect(sol).toMatchObject({ tipo: 'DEVOLUCION', estado: 'ENVIADA', salida_id: x.salida, retorno_motivo: 'RECHAZADO_CLIENTE', doc_original_tipo: 'FACTURA', doc_original_numero: 'F001-5501' })
    expect((await a.uno('select sum(cantidad)::int n from wms.solicitud_ingreso_lineas where solicitud_id = $1', [c.solicitud_id])).n).toBe(12)
    expect((await a.q(`select 1 from wms.alertas where tipo = 'RETORNO_POR_AUTORIZAR' and clave = 'retorno:' || $1`, [c.solicitud_id])).length).toBe(1)
    // un retorno suelto de esa orden ya no se puede; el conteo viejo tampoco
    expect((await falla(base.como(roberto, (q) => q.query('select wms.crear_retorno($1, $2, $3::jsonb, $4::jsonb, false)', [x.salida, 'NO_ENTREGADO', a.j({ doc_original_tipo: 'FACTURA', doc_original_numero: 'F001-1' }), a.j([])])))).message).toMatch(/ya tiene su devolución \(DEV-/)
    expect((await falla(base.como(gestor, (q) => q.query('select wms.registrar_conteo_devolucion($1, $2)', [r.id, a.j([])])))).message).toMatch(/acta de recepción/)

    await base.como(base.personas.katia.id, (q) => q.query('select wms.autorizar_solicitud($1)', [c.solicitud_id]))
    await a.recepcionCompleta(c.solicitud_id, 'E-8.1.1')
    const despues = await caso(r.id)
    expect(despues.estado).toBe('VERIFICADO')
    expect(despues.conteo_por).toBe(base.personas.aux.id)
    expect((await a.uno('select recibida from wms.devolucion_lineas where caso_id = $1', [r.id])).recibida).toBe(12)
    expect(await avisos(r.id)).toContainEqual({ tipo: 'CONTEO_VERIFICADO', destino: 'facturacion' })

    await base.como(arlette, (q) => q.query('select wms.registrar_nota_devolucion($1, $2, $3, null)', [r.id, 'FC01-77', new Date().toISOString().slice(0, 10)]))
    expect(await avisos(r.id)).toContainEqual({ tipo: 'REPROGRAMAR', destino: 'aprobador_devoluciones' })
  })

  it('sin factura de origen avisa «complétala desde el caso»; a mano se crea con la boleta; «No se pudo entregar» = retorno NO_ENTREGADO', async () => {
    const x = await salidaDespachada()
    const r = await crearCaso(roberto, x, { aDevolver: 5, motivo: 'NO_ENTREGADO', factura: null })
    await aprobar(r.id)
    expect((await caso(r.id)).solicitud_id).toBeNull()
    expect(await avisos(r.id)).toContainEqual({ tipo: 'INGRESO_A_MANO', destino: 'gestor_devoluciones' })
    expect((await falla(base.como(gestor, (q) => q.query('select wms.crear_ingreso_de_devolucion($1, $2, $3)', [r.id, 'BOLETA', 'B001'])))).message).toMatch(/serie-número/)
    const sol = await base.como(gestor, async (q) => (await q.query('select wms.crear_ingreso_de_devolucion($1, $2, $3) id', [r.id, 'BOLETA', 'b001-45'])).rows[0].id as string)
    expect(await a.uno('select doc_original_tipo, doc_original_numero, retorno_motivo from wms.solicitudes_ingreso where id = $1', [sol]))
      .toEqual({ doc_original_tipo: 'BOLETA', doc_original_numero: 'B001-45', retorno_motivo: 'NO_ENTREGADO' })
    expect((await caso(r.id)).solicitud_id).toBe(sol)
    expect((await a.uno(`select leido_en from wms.devolucion_avisos where caso_id = $1 and tipo = 'INGRESO_A_MANO'`, [r.id])).leido_en).not.toBeNull()
  })

  it('0093: las últimas órdenes que salieron, sin las que ya tienen su devolución; sin permiso, no', async () => {
    const x = await salidaDespachada()
    const recientes = (quien: string) => base.como(quien, async (q) => (await q.query('select wms.ordenes_recientes_para_devolucion() r')).rows[0].r as { salida_id: string; guia: string; lineas: unknown[] }[])
    const antes = (await recientes(roberto)).find((o) => o.salida_id === x.salida)
    expect(antes?.guia).toMatch(/^T001-0007/)
    expect(Array.isArray(antes?.lineas)).toBe(true)
    expect((await recientes(gestor)).some((o) => o.salida_id === x.salida)).toBe(true)
    await crearCaso(roberto, x, { aDevolver: 2 })
    expect((await recientes(roberto)).some((o) => o.salida_id === x.salida)).toBe(false)
    expect((await falla(base.como(arlette, (q) => q.query('select wms.ordenes_recientes_para_devolucion()')))).message).toMatch(/permiso/)
  })

  it('las avisadas por el conductor se leen con permiso; sin permiso, no', async () => {
    expect(Array.isArray(await base.como(gestor, async (q) => (await q.query('select wms.devoluciones_avisadas_por_conductor() r')).rows[0].r))).toBe(true)
    expect(Array.isArray(await base.como(roberto, async (q) => (await q.query('select wms.devoluciones_avisadas_por_conductor() r')).rows[0].r))).toBe(true)
    expect((await falla(base.como(arlette, (q) => q.query('select wms.devoluciones_avisadas_por_conductor()')))).message).toMatch(/permiso/)
  })
})

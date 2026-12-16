// 0085 · facturación desde la pre-guía: rol Facturación, una factura viva por orden, número con candado y sin huecos, nota de crédito sin devolver de más.
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type BaseDePrueba, crearBaseDePrueba } from './helpers'

let base: BaseDePrueba
let jt: string
let fac: string
beforeAll(async () => {
  base = await crearBaseDePrueba({ piloto: true, con0008: false })
  jt = randomUUID(); fac = randomUUID()
  await base.admin.query('insert into auth.users (id) values ($1), ($2)', [jt, fac])
  await base.admin.query(`insert into wms.usuario_roles (user_id, rol) values ($1, 'jefe_transporte'), ($2, 'facturacion')`, [jt, fac])
  await base.admin.query(`insert into wms.guia_correlativos (serie, ultimo) values ('TTT1', 0) on conflict (serie) do nothing`)
}, 120_000)
afterAll(async () => { await base?.cerrar() })

const q = (sql: string, args: unknown[] = []) => base.admin.query(sql, args).then((r) => r.rows)
const uno = async (sql: string, args: unknown[] = []) => (await q(sql, args))[0]
let n = 0
async function ordenConPreGuia() {
  n += 1
  const dueno = (await uno(`select id from wms.propietarios where codigo = 'LOGISSA'`)).id
  const id = (await uno(`insert into wms.salidas (numero, tipo, motivo, propietario_id, estado, creada_por, conformada_por, conformada_en) values ($1, 'DISTRIBUCION', 'VENTA', $2, 'ABIERTA', $3, $3, now()) returning id`, [`SAL-2026-8${String(n).padStart(4, '0')}`, dueno, jt])).id as string
  await base.como(jt, (c) => c.query(`select wms.crear_pre_guia('TTT1', 'PRUEBA', $1)`, [id]))
  return id
}
const linea = (item: number, cantidad: number, total: number, bonificacion = false) => ({ item, productoCodigo: `P${item}`, descripcion: 'X', unidad: 'BX', cantidad, afectacion: 'GRAVADO', bonificacion, tasaIgv: 18, precioUnitario: total / cantidad, valorUnitario: 1, subtotal: total, igv: 0, total })
const datos = (lineas: ReturnType<typeof linea>[]) => ({ cliente_documento: '20610629793', cliente_nombre: 'MEDICENTER', cliente_direccion: 'AV. LA MOLINA', forma_pago: 'CONTADO', lineas, total: lineas.filter((l) => !l.bonificacion).reduce((s, l) => s + l.total, 0) })
const comoFac = <T>(fn: (c: import('pg').Client) => Promise<T>) => base.como(fac, fn)
const crearFactura = (salida: string, d: object) => comoFac(async (c) => (await c.query(`select wms.crear_factura($1, $2) id`, [salida, d])).rows[0].id as string)
const reservar = (id: string, entorno = 'PRUEBA') => comoFac(async (c) => (await c.query(`select wms.reservar_numero_comprobante($1, $2) r`, [id, entorno])).rows[0].r as { serie: string; numero: number; reintento: boolean })
const emitir = (id: string) => comoFac((c) => c.query(`select wms.registrar_emision_comprobante($1, $2)`, [id, { enlace_pdf: 'https://x/pdf', aceptada_sunat: true }]))

describe('0085 · facturación desde la pre-guía', () => {
  it('Facturación ve la orden por facturar, la factura y deja de verla; una sola factura viva por orden', async () => {
    const s = await ordenConPreGuia()
    const pendientes = await comoFac(async (c) => (await c.query(`select * from wms.ordenes_por_facturar()`)).rows)
    expect(pendientes.find((p) => p.salida_id === s)).toMatchObject({ es_pre_guia: true })
    const id = await crearFactura(s, datos([linea(1, 3, 169.29)]))
    expect((await uno(`select estado, numero, serie, guia from wms.comprobantes where id = $1`, [id]))).toMatchObject({ estado: 'BORRADOR', numero: null, serie: 'FFF1' })
    await expect(crearFactura(s, datos([linea(1, 3, 169.29)]))).rejects.toThrow(/ya tiene su factura/)
    const despues = await comoFac(async (c) => (await c.query(`select * from wms.ordenes_por_facturar()`)).rows)
    expect(despues.some((p) => p.salida_id === s)).toBe(false)
  })

  it('sin permiso no se factura; un total que no cuadra o un RUC inválido se rechazan', async () => {
    const s = await ordenConPreGuia()
    await expect(base.como(base.personas.sinRol.id, (c) => c.query(`select wms.crear_factura($1, $2)`, [s, datos([linea(1, 1, 10)])]))).rejects.toThrow()
    await expect(crearFactura(s, { ...datos([linea(1, 1, 10)]), total: 11 })).rejects.toThrow(/no cuadra/)
    await expect(crearFactura(s, { ...datos([linea(1, 1, 10)]), cliente_documento: '123' })).rejects.toThrow(/RUC/)
  })

  it('número con candado: reintento conserva el número; un rechazo lo devuelve sin dejar hueco; en el piloto no hay PRODUCCION', async () => {
    const a = await crearFactura(await ordenConPreGuia(), datos([linea(1, 1, 10)]))
    await expect(reservar(a, 'PRODUCCION')).rejects.toThrow(/piloto/)
    const r1 = await reservar(a)
    expect(await reservar(a)).toEqual({ ...r1, reintento: true })
    await comoFac((c) => c.query(`select wms.devolver_numero_comprobante($1, 'RUC no existe')`, [a]))
    expect(await uno(`select estado, numero, error from wms.comprobantes where id = $1`, [a])).toMatchObject({ estado: 'BORRADOR', numero: null, error: 'RUC no existe' })
    const r2 = await reservar(a)
    expect(r2.numero).toBe(r1.numero)
    await emitir(a)
    expect(await uno(`select estado, enlace_pdf from wms.comprobantes where id = $1`, [a])).toMatchObject({ estado: 'EMITIDO', enlace_pdf: 'https://x/pdf' })
    await expect(q(`update wms.comprobantes set total = 1 where id = $1`, [a])).rejects.toThrow(/no se cambia/)
    await expect(q(`delete from wms.comprobantes where id = $1`, [a])).rejects.toThrow(/no se borra/)
  })

  it('nota de crédito: sale de una factura emitida y no devuelve de más', async () => {
    const f = await crearFactura(await ordenConPreGuia(), datos([linea(1, 3, 30), linea(2, 6, 0.6, true)]))
    const nc = (motivo: string, d: object) => comoFac(async (c) => (await c.query(`select wms.crear_nota_credito($1, $2, 'PRODUCTO_DANADO', 'Devolución del cliente', $3) id`, [f, motivo, d])).rows[0].id as string)
    await expect(nc('07', datos([linea(1, 1, 10)]))).rejects.toThrow(/factura emitida/)
    await reservar(f); await emitir(f)
    const n1 = await nc('07', datos([linea(1, 2, 20)]))
    expect(await uno(`select tipo, serie, referencia_id, motivo, causa from wms.comprobantes where id = $1`, [n1])).toMatchObject({ tipo: 'NOTA_CREDITO', serie: 'FC01', referencia_id: f, motivo: '07', causa: 'PRODUCTO_DANADO' })
    // 0090: la causa sale de la lista; «Otro motivo» obliga a escribirlo
    const conCausa = (causa: string | null, sustento: string) => comoFac((c) => c.query(`select wms.crear_nota_credito($1, '07', $2, $3, $4)`, [f, causa, sustento, datos([linea(1, 1, 10)])]))
    await expect(conCausa(null, 'Devolución')).rejects.toThrow(/Elige por qué se hace la nota/)
    await expect(conCausa('INVENTADA', 'Devolución')).rejects.toThrow(/Elige por qué se hace la nota/)
    await expect(conCausa('OTRO', 'xx')).rejects.toThrow(/Otro motivo/)
    await expect(q(`update wms.comprobantes set causa = 'INVENTADA' where id = $1`, [n1])).rejects.toThrow(/comprobantes_causa_check/)
    await expect(q(`update wms.comprobantes set causa = 'OTRO' where id = $1`, [f])).rejects.toThrow(/comprobantes_causa_check|no se cambia/)
    await expect(nc('07', datos([linea(1, 2, 20)]))).rejects.toThrow(/quedan 1 por devolver/)
    await expect(nc('01', datos([linea(1, 1, 10)]))).rejects.toThrow(/ya tiene notas de crédito/)
    await comoFac((c) => c.query(`select wms.descartar_comprobante($1, 'Me equivoqué')`, [n1]))
    expect(await nc('07', datos([linea(1, 3, 30)]))).toBeTruthy()
  })

  it('0090 · factura sin pedido: sin orden ni stock, mismas series, se emite; nota de crédito de una factura externa', async () => {
    const stockAntes = (await uno(`select count(*)::int n from wms.movimientos`).catch(() => ({ n: 0 }))).n
    const sinPed = (d: object) => comoFac(async (c) => (await c.query(`select wms.crear_factura_sin_pedido($1) id`, [d])).rows[0].id as string)
    await expect(sinPed({ ...datos([linea(1, 2, 20)]), cliente_nombre: ' ' })).rejects.toThrow(/razón social/)
    await expect(sinPed({ ...datos([linea(1, 2, 20)]), total: 99 })).rejects.toThrow(/no cuadra/)
    await expect(base.como(jt, (c) => c.query(`select wms.crear_factura_sin_pedido($1)`, [datos([linea(1, 2, 20)])]))).rejects.toThrow()
    const f = await sinPed({ ...datos([linea(1, 2, 20)]), guia: 't001-55' })
    expect(await uno(`select tipo, serie, salida_id, sin_pedido, guia from wms.comprobantes where id = $1`, [f])).toMatchObject({ tipo: 'FACTURA', serie: 'FFF1', salida_id: null, sin_pedido: true, guia: 'T001-55' })
    await reservar(f); await emitir(f)
    // la nota de crédito normal también sale de una factura sin pedido
    expect(await comoFac(async (c) => (await c.query(`select wms.crear_nota_credito($1, '07', 'ERROR_PRECIO', 'Error de precio', $2) id`, [f, datos([linea(1, 1, 10)])])).rows[0].id)).toBeTruthy()
    // nota de crédito de una factura que no está en el WMS
    const ext = (ref: string, fecha: string, causa = 'ERROR_PRECIO') => comoFac(async (c) => (await c.query(`select wms.crear_nota_credito_externa($1, $2, '07', $3, 'Error de precio', $4) id`, [ref, fecha, causa, datos([linea(1, 1, 10)])])).rows[0].id as string)
    await expect(ext('XX-1', '2026-12-01')).rejects.toThrow(/serie y número/)
    await expect(ext('F001-12', '2999-01-01')).rejects.toThrow(/fecha de la factura/)
    await expect(ext('F001-12', '2026-12-01', 'NADA')).rejects.toThrow(/Elige por qué/)
    const num = (await uno(`select serie || '-' || numero r from wms.comprobantes where id = $1`, [f])).r as string
    await expect(ext(num, '2026-12-01')).rejects.toThrow(/está en el WMS/)
    const nc = await ext('f001-00012', '2026-12-01')
    expect(await uno(`select tipo, serie, referencia_id, referencia_externa, sin_pedido, causa from wms.comprobantes where id = $1`, [nc]))
      .toMatchObject({ tipo: 'NOTA_CREDITO', serie: 'FC01', referencia_id: null, referencia_externa: 'F001-12', sin_pedido: true, causa: 'ERROR_PRECIO' })
    expect((await reservar(nc)).serie).toBe('FC01')
    await emitir(nc)
    await expect(q(`update wms.comprobantes set referencia_externa = 'F001-13' where id = $1`, [nc])).rejects.toThrow(/no se cambia/)
    // una factura del WMS sin orden y sin la marca «sin pedido» no entra
    await expect(q(`insert into wms.comprobantes (tipo, serie, cliente_documento, cliente_nombre, cliente_direccion, forma_pago, fecha_emision, fecha_vencimiento, lineas, creado_por) values ('FACTURA', 'FFF1', '20610629793', 'X', 'Y', 'CONTADO', current_date, current_date, '[{}]', $1)`, [fac])).rejects.toThrow(/comprobantes_factura_origen/)
    expect((await uno(`select count(*)::int n from wms.movimientos`).catch(() => ({ n: 0 }))).n).toBe(stockAntes)
  })

  it('0090 es re-ejecutable y deja una sola versión de crear_nota_credito', async () => {
    await base.admin.query(await readFile('supabase/migrations/0090_wms_nota_credito_causa.sql', 'utf8'))
    expect((await q(`select count(*)::int n from pg_proc where proname = 'crear_nota_credito' and pronamespace = 'wms'::regnamespace`))[0].n).toBe(1)
    expect((await q(`select count(*)::int n from pg_constraint where conname in ('comprobantes_causa_check', 'comprobantes_factura_origen', 'comprobantes_nota_referencia')`))[0].n).toBe(3)
    expect((await q(`select count(*)::int n from pg_constraint where conrelid = 'wms.comprobantes'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%salida_id IS NOT NULL%'`))[0].n).toBe(1)
  })

  it('0086 · el pedido dejado fuera de la carga deja su pre-guía «pendiente de anular» con el motivo; no se factura y se limpia al cancelarla', async () => {
    const s = await ordenConPreGuia()
    const ruta = (await uno(`insert into wms.rutas (numero, fecha, estado, creada_por) values ($1, current_date, 'LIBERADA', $2) returning id`, [`RUT-PA-${randomUUID().slice(0, 6)}`, jt])).id as string
    await q(`insert into wms.carga_exclusiones (ruta_id, salida_id, motivo, por, tipo) values ($1, $2, 'El cliente cerró el local', $3, 'REPROGRAMADO')`, [ruta, s, jt])
    const pend = await base.como(jt, async (c) => (await c.query(`select * from wms.guias_pendientes_de_anular()`)).rows)
    expect(pend.find((p) => p.salida_id === s)).toMatchObject({ es_pre_guia: true, motivo: 'El cliente cerró el local', tipo: 'REPROGRAMADO' })
    await expect(crearFactura(s, datos([linea(1, 1, 10)]))).rejects.toThrow(/pendiente de anular/)
    await base.como(jt, (c) => c.query(`select wms.cancelar_pre_guia($1, 'Pedido fuera de la salida')`, [s]))
    const despues = await base.como(jt, async (c) => (await c.query(`select * from wms.guias_pendientes_de_anular()`)).rows)
    expect(despues.some((p) => p.salida_id === s)).toBe(false)
    // una pre-guía nueva, hecha después de dejarlo fuera, ya no está pendiente
    await base.como(jt, (c) => c.query(`select wms.crear_pre_guia('TTT1', 'PRUEBA', $1)`, [s]))
    const nueva = await base.como(jt, async (c) => (await c.query(`select * from wms.guias_pendientes_de_anular()`)).rows)
    expect(nueva.some((p) => p.salida_id === s)).toBe(false)
  })
})

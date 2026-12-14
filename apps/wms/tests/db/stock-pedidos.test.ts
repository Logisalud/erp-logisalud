// Migración 0087: stock del almacén hacia Pedidos (apagado de fábrica). Solo APROBADO, en Aprobados, de Logisalud; menos lo comprometido; los que vencen en < 90 días marcados.
import { createHash, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type BaseDePrueba, crearBaseDePrueba, idPosicion, idPropietario, postear } from './helpers'

let base: BaseDePrueba
let logissa: string
let ajr: string
let prod: string
let codigo: string
const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' })
const en = (dias: number) => { const d = new Date(`${hoy}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + dias); return d.toISOString().slice(0, 10) }
const q = (sql: string, args: unknown[] = []) => base.admin.query(sql, args).then((r) => r.rows)
const uno = async (sql: string, args: unknown[] = []) => (await q(sql, args))[0]
type R = Record<string, any> // eslint-disable-line @typescript-eslint/no-explicit-any
const TOKEN = 'token-de-prueba-stock-pedidos'
const sha = (s: string) => createHash('sha256').update(s).digest('hex')
async function anon<T>(fn: () => Promise<T>): Promise<T> { await base.admin.query('set role anon'); try { return await fn() } finally { await base.admin.query('reset role') } }
const stock = (token: string) => anon(async () => (await base.admin.query('select wms.stock_para_pedidos($1) r', [token])).rows[0].r as R)

async function sembrar(pos: string, lote: string, vence: string, dueno: string, cantidad: number, estado: 'APROBADO' | 'CUARENTENA' = 'APROBADO') {
  const posId = await idPosicion(base.admin, pos)
  const loteId = (await uno(`insert into wms.lotes (producto_id, codigo, vence, propietario_id) values ($1, $2, $3, $4) returning id`, [prod, lote, vence, dueno])).id
  await base.como(base.personas.admin.id, (c) => postear(c, 'CARGA_INICIAL', [{
    posicion_id: posId, producto_id: prod, lote_id: loteId, propietario_id: dueno, estado, origen: estado === 'CUARENTENA' ? 'COMPRA_LOCAL' : 'CARGA_INICIAL', procedencia_id: randomUUID(), delta: cantidad }]))
}

beforeAll(async () => {
  base = await crearBaseDePrueba()
  logissa = await idPropietario(base.admin, 'LOGISSA')
  ajr = await idPropietario(base.admin, 'AJR_LABS')
  const posDe = async (dueno: string) => (await q(`select ps.codigo from wms.asignaciones_posicion a join wms.posiciones ps on ps.id = a.posicion_id where a.propietario_id = $1 and ps.tipo_area = 'APROBADOS' and ps.activa and a.desde <= current_date and (a.hasta is null or a.hasta >= current_date) order by ps.codigo`, [dueno])).map((r) => r.codigo as string)
  const posL = await posDe(logissa); const posA = await posDe(ajr)
  codigo = `SP-${randomUUID().slice(0, 6)}`
  prod = (await uno(`insert into catalogo.productos (codigo, descripcion, presentacion, unidad_medida) values ($1, 'Losartán 50 mg', 'Caja x 30', 'TABLETA') returning id`, [codigo])).id
  await sembrar(posL[0], 'L-OK', en(300), logissa, 100)     // vigente
  await sembrar(posL[1], 'L-PRONTO', en(40), logissa, 20)   // vence en menos de 90 días: se informa marcado
  await sembrar(posL[2], 'L-VENCIDO', en(-5), logissa, 7)   // vencido: no cuenta
  await sembrar(posA[0], 'A-1', en(300), ajr, 500)          // de otro propietario: no cuenta
  // una orden de salida abierta de Logisalud con una línea todavía sin stock asignado
  const sal = (await uno(`insert into wms.salidas (numero, tipo, motivo, propietario_id, estado, creada_por) values ($1, 'DISTRIBUCION', 'VENTA', $2, 'ABIERTA', $3) returning id`, [`SAL-SP-${randomUUID().slice(0, 4)}`, logissa, base.personas.admin.id])).id
  await q(`insert into wms.salida_lineas (salida_id, producto_id, cantidad, estado) values ($1, $2, 8, 'PENDIENTE')`, [sal, prod])
}, 120_000)
afterAll(async () => { await base?.cerrar() })

describe('0087 · stock del almacén hacia Pedidos', () => {
  it('apagado de fábrica; sin el token correcto no responde stock', async () => {
    expect(await stock(TOKEN)).toEqual({ estado: 'APAGADO' })
    await q(`update wms.parametros set valor = 'true' where clave = 'stock_pedidos_habilitado'`)
    expect(await stock(TOKEN)).toEqual({ estado: 'NO_AUTORIZADO' })   // sin hash configurado nadie lo lee
    await q(`update wms.parametros set valor = $1 where clave = 'stock_pedidos_token_hash'`, [sha(TOKEN)])
    expect(await stock('otro')).toEqual({ estado: 'NO_AUTORIZADO' })
  })

  it('cantidad exacta: solo lo aprobado de Logisalud, sin vencidos, marcando lo que vence pronto; informa lo que falta asignar', async () => {
    const r = await stock(TOKEN)
    expect(r.estado).toBe('OK')
    const mios = (r.lotes as R[]).filter((l) => l.codigo === codigo)
    expect(mios).toEqual([
      expect.objectContaining({ lote: 'L-PRONTO', cantidad: 20, vence_pronto: true }),
      expect.objectContaining({ lote: 'L-OK', cantidad: 100, vence_pronto: false }),
    ])
    expect((r.sin_reservar as R[]).find((s) => s.codigo === codigo)).toEqual({ codigo, cantidad: 8 })
    expect(Array.isArray(r.pedidos_considerados)).toBe(true)
  })

  it('la aplicación no puede encender el interruptor ni cambiar el token', async () => {
    await expect(base.como(base.personas.admin.id, (c) => c.query(`update wms.parametros set valor = 'true' where clave = 'stock_pedidos_habilitado'`))).rejects.toThrow()
    await expect(base.como(base.personas.admin.id, (c) => c.query(`update wms.parametros set valor = 'x' where clave = 'stock_pedidos_token_hash'`))).rejects.toThrow()
  })
})

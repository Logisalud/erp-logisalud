// 0087 · la ruta que entrega el stock a Pedidos: doble llave (firma de Pedidos + token de la base) y apagada de fábrica.
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { firmar } from '@/services/pedidos/firma'
import { RUTA_STOCK_PEDIDOS, responderStockPedidos } from '@/services/pedidos/stock-hacia-pedidos'

const SECRETO = 'secreto-de-prueba'
const ahora = new Date('2027-01-02T15:00:00Z')
const hora = String(Math.floor(ahora.getTime() / 1000))
const firmado = (search = '') => ({ search, hora, firma: firmar(SECRETO, 'GET', RUTA_STOCK_PEDIDOS + search, '', hora) })
const ok = { estado: 'OK', lotes: [{ codigo: 'DHP001', lote: 'L1', vence: '2027-02-01', cantidad: 20, vence_pronto: true }], sin_reservar: [], pedidos_considerados: [] }

describe('stock del WMS hacia Pedidos', () => {
  it('sin secreto o token configurados no responde (503) y no consulta la base', async () => {
    const consultar = vi.fn()
    expect((await responderStockPedidos(firmado(), { secreto: '', token: 't', consultar, ahora })).status).toBe(503)
    expect(consultar).not.toHaveBeenCalled()
  })

  it('sin firma o con firma ajena no consulta la base', async () => {
    const consultar = vi.fn()
    expect((await responderStockPedidos({ search: '', hora: null, firma: null }, { secreto: SECRETO, token: 't', consultar, ahora })).status).toBe(401)
    expect((await responderStockPedidos({ ...firmado(), firma: firmar('otro', 'GET', RUTA_STOCK_PEDIDOS, '', hora) }, { secreto: SECRETO, token: 't', consultar, ahora })).status).toBe(403)
    expect(consultar).not.toHaveBeenCalled()
  })

  it('con firma: pasa el token a la base; apagado → 503; OK → el stock tal cual', async () => {
    const apagado = await responderStockPedidos(firmado(), { secreto: SECRETO, token: 'tok', consultar: async () => ({ data: { estado: 'APAGADO' }, error: null }), ahora })
    expect(apagado.status).toBe(503)
    const consultar = vi.fn(async () => ({ data: ok, error: null }))
    const r = await responderStockPedidos(firmado('?v=1'), { secreto: SECRETO, token: 'tok', consultar, ahora })
    expect(consultar).toHaveBeenCalledWith('tok')
    expect(r).toEqual({ status: 200, cuerpo: ok })
  })
})

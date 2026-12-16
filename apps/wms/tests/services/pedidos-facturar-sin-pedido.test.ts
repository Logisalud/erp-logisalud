// 0090: el WMS lee de Pedidos (GET firmado) los clientes y los productos con el precio de la lista del cliente.
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { buscarClientesEnPedidos, buscarClientesDemo, productosDemo, productosEnPedidos, RUTA_BUSCAR_CLIENTES, RUTA_PRECIOS_CLIENTE } from '@/services/pedidos/facturar-sin-pedido'
import { ENCABEZADO_FIRMA, ENCABEZADO_HORA, firmar } from '@/services/pedidos/firma'

const o = (fetchFn: typeof fetch) => ({ baseUrl: 'https://pedidos.test/api/', secreto: 's3cr3t', fetchFn, ahora: new Date('2026-12-15T12:00:00Z') })
const responde = (status: number, body: unknown) => vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch

describe('clientes y precios desde Pedidos', () => {
  it('busca clientes con GET firmado y lee la lista', async () => {
    const f = responde(200, { clientes: [{ clienteId: 'c1', nombre: 'X', documento: '20512345671', tipoComprobante: 'FACTURA' }] })
    const r = await buscarClientesEnPedidos('botica', o(f))
    expect(r).toMatchObject({ ok: true, clientes: [{ clienteId: 'c1' }] })
    const [url, init] = (f as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [URL, RequestInit]
    expect(url.pathname).toBe(`/api${RUTA_BUSCAR_CLIENTES}`)
    expect(init.method).toBe('GET')
    const h = init.headers as Record<string, string>
    expect(h[ENCABEZADO_FIRMA]).toBe(firmar('s3cr3t', 'GET', url.pathname + url.search, '', h[ENCABEZADO_HORA]))
  })

  it('menos de 2 letras no busca; sin configuración o con error avisa que se puede escribir a mano', async () => {
    const f = responde(200, {})
    expect(await buscarClientesEnPedidos('b', o(f))).toEqual({ ok: true, clientes: [] })
    expect(f).not.toHaveBeenCalled()
    expect(await buscarClientesEnPedidos('botica', { baseUrl: '', secreto: '' })).toMatchObject({ ok: false, mensaje: expect.stringMatching(/a mano/) })
    expect(await buscarClientesEnPedidos('botica', o(responde(500, {})))).toMatchObject({ ok: false })
  })

  it('los productos van con el cliente; 404 = el cliente no está', async () => {
    const f = responde(200, { productos: [{ productoCodigo: 'DHP101', precioUnitario: 11.8 }] })
    expect(await productosEnPedidos('c1', 'guan', o(f))).toMatchObject({ ok: true, productos: [{ productoCodigo: 'DHP101' }] })
    const [url] = (f as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [URL]
    expect(url.pathname).toBe(`/api${RUTA_PRECIOS_CLIENTE}`)
    expect(url.searchParams.get('cliente')).toBe('c1')
    expect(await productosEnPedidos('nada', 'guan', o(responde(404, {})))).toEqual({ ok: false, mensaje: 'Pedidos no encuentra ese cliente.' })
  })

  it('la demo trae clientes y productos de ejemplo con precio de lista', () => {
    const c = buscarClientesDemo('20512')
    expect(c.ok && c.clientes[0]?.condicionPago?.dias).toBe(30)
    const p = productosDemo('cli-demo-1', 'guantes')
    expect(p.ok && p.productos.every((x) => typeof x.precioUnitario === 'number')).toBe(true)
  })
})

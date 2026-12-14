import 'server-only'

import type { PreciosPedido } from '@/domain/facturacion'
import { ENCABEZADO_FIRMA, ENCABEZADO_HORA, firmar } from './firma'

export const RUTA_PRECIOS_PEDIDO = '/integracion/wms/precios-pedido'

export type ResultadoPrecios = { ok: true; precios: PreciosPedido } | { ok: false; mensaje: string }

/**
 * 0085: los precios de UN pedido al momento de facturar (Pedidos es el dueño de los precios, el IGV, la condición de pago y la vendedora).
 * Misma conexión firmada que la bandeja (WMS_PEDIDOS_URL y WMS_PEDIDOS_SECRETO); nunca se imprime el secreto.
 */
export async function preciosDePedidos(pedidoId: string, o: { baseUrl?: string; secreto?: string; fetchFn?: typeof fetch; ahora?: Date } = {}): Promise<ResultadoPrecios> {
  const baseUrl = o.baseUrl ?? process.env.WMS_PEDIDOS_URL
  const secreto = o.secreto ?? process.env.WMS_PEDIDOS_SECRETO
  if (!baseUrl || !secreto) return { ok: false, mensaje: 'La conexión con Pedidos no está configurada: no se pueden leer los precios.' }
  const url = new URL(`${baseUrl.replace(/\/$/, '')}${RUTA_PRECIOS_PEDIDO}?pedido=${encodeURIComponent(pedidoId)}`)
  const hora = String(Math.floor((o.ahora ?? new Date()).getTime() / 1000))
  const control = new AbortController(); const t = setTimeout(() => control.abort(), 10_000)
  try {
    const r = await (o.fetchFn ?? fetch)(url, {
      method: 'GET', cache: 'no-store', signal: control.signal,
      headers: { accept: 'application/json', [ENCABEZADO_HORA]: hora, [ENCABEZADO_FIRMA]: firmar(secreto, 'GET', url.pathname + url.search, '', hora) },
    })
    if (r.status === 404) return { ok: false, mensaje: 'Pedidos no encuentra ese pedido.' }
    if (r.status === 401 || r.status === 403) return { ok: false, mensaje: 'Pedidos rechazó la firma de la solicitud.' }
    if (!r.ok) return { ok: false, mensaje: `Pedidos respondió con un error (${r.status}). Intenta de nuevo en unos minutos.` }
    const j = (await r.json()) as PreciosPedido
    if (!j || !Array.isArray(j.lineas) || !j.cliente) return { ok: false, mensaje: 'La respuesta de Pedidos no trae los precios.' }
    return { ok: true, precios: j }
  } catch {
    return { ok: false, mensaje: 'Pedidos no respondió. Intenta de nuevo.' }
  } finally {
    clearTimeout(t)
  }
}

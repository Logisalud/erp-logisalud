import 'server-only'

import { ENCABEZADO_FIRMA, ENCABEZADO_HORA, verificar } from './firma'

/** Ruta que FIRMA Pedidos: sin el basePath `/wms` (las dos apps firman esta misma cadena más la query). */
export const RUTA_STOCK_PEDIDOS = '/api/integracion/stock-pedidos'

export type RespuestaStockPedidos = { status: number; cuerpo: Record<string, unknown> }

/**
 * 0087 · Pedidos pide el stock vendible del almacén. Doble llave: la firma HMAC de Pedidos (WMS_PEDIDOS_SECRETO) y el token de la base
 * (WMS_STOCK_PEDIDOS_TOKEN, cuyo hash vive en `stock_pedidos_token_hash`). Apagado de fábrica en la base (`stock_pedidos_habilitado`).
 * Nunca se imprimen el secreto ni el token.
 */
export async function responderStockPedidos(
  pedido: { search: string; hora: string | null; firma: string | null },
  o: { secreto?: string; token?: string; consultar: (token: string) => Promise<{ data: unknown; error: unknown }>; ahora?: Date },
): Promise<RespuestaStockPedidos> {
  const secreto = o.secreto ?? process.env.WMS_PEDIDOS_SECRETO
  const token = o.token ?? process.env.WMS_STOCK_PEDIDOS_TOKEN
  if (!secreto || !token) return { status: 503, cuerpo: { error: 'La conexión de stock con Pedidos no está configurada.' } }
  const v = verificar(secreto, 'GET', RUTA_STOCK_PEDIDOS + pedido.search, '', pedido.hora, pedido.firma, o.ahora)
  if (!v.ok) return { status: v.motivo === 'FALTA_FIRMA' || v.motivo === 'HORA_INVALIDA' ? 401 : 403, cuerpo: { error: 'Firma no válida.' } }
  const { data, error } = await o.consultar(token)
  if (error || !data || typeof data !== 'object') return { status: 500, cuerpo: { error: 'No se pudo leer el stock del almacén.' } }
  const r = data as Record<string, unknown>
  if (r.estado === 'APAGADO') return { status: 503, cuerpo: { estado: 'APAGADO', error: 'El stock hacia Pedidos está apagado en el WMS.' } }
  if (r.estado !== 'OK') return { status: 403, cuerpo: { estado: String(r.estado ?? ''), error: 'El WMS no reconoce la conexión de stock.' } }
  return { status: 200, cuerpo: r }
}

export { ENCABEZADO_FIRMA, ENCABEZADO_HORA }

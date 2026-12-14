import 'server-only'

import { ENCABEZADO_FIRMA, ENCABEZADO_HORA, firmar } from './firma'

export const RUTA_BUSCAR_PEDIDOS = '/integracion/wms/buscar-pedidos'

/** Un pedido de Pedidos para elegir en la Orden de Salida tipo A (no llegó por la bandeja). Solo lectura. */
export interface PedidoEncontrado {
  pedidoId: string
  numero: string
  estado: string
  fecha: string | null
  cliente: { ruc: string; razonSocial: string; direccion: string; ubigeo: string }
  vendedor: string
}

export type ResultadoBusquedaPedidos = { ok: true; pedidos: PedidoEncontrado[] } | { ok: false; mensaje: string }

/** Misma conexión firmada que la bandeja (WMS_PEDIDOS_URL y WMS_PEDIDOS_SECRETO); nunca se imprime el secreto. */
export async function buscarEnPedidos(q: string, o: { baseUrl?: string; secreto?: string; fetchFn?: typeof fetch; ahora?: Date } = {}): Promise<ResultadoBusquedaPedidos> {
  const texto = q.trim()
  if (texto.length < 3) return { ok: true, pedidos: [] }
  const baseUrl = o.baseUrl ?? process.env.WMS_PEDIDOS_URL
  const secreto = o.secreto ?? process.env.WMS_PEDIDOS_SECRETO
  if (!baseUrl || !secreto) return { ok: false, mensaje: 'La conexión con Pedidos no está configurada: escribe el número del pedido.' }
  const url = new URL(`${baseUrl.replace(/\/$/, '')}${RUTA_BUSCAR_PEDIDOS}?q=${encodeURIComponent(texto.slice(0, 80))}`)
  const hora = String(Math.floor((o.ahora ?? new Date()).getTime() / 1000))
  const control = new AbortController(); const t = setTimeout(() => control.abort(), 8_000)
  try {
    const r = await (o.fetchFn ?? fetch)(url, {
      method: 'GET', cache: 'no-store', signal: control.signal,
      headers: { accept: 'application/json', [ENCABEZADO_HORA]: hora, [ENCABEZADO_FIRMA]: firmar(secreto, 'GET', url.pathname + url.search, '', hora) },
    })
    if (!r.ok) return { ok: false, mensaje: 'No se pudo buscar en Pedidos ahora. Puedes escribir el número del pedido.' }
    const j = (await r.json()) as { pedidos?: unknown }
    if (!j || !Array.isArray(j.pedidos)) return { ok: false, mensaje: 'La respuesta de Pedidos no trae pedidos.' }
    return { ok: true, pedidos: j.pedidos as PedidoEncontrado[] }
  } catch {
    return { ok: false, mensaje: 'Pedidos no respondió. Puedes escribir el número del pedido.' }
  } finally {
    clearTimeout(t)
  }
}

/** La demo: pedidos que existen en «Pedidos» pero no llegaron por la bandeja (un estado de excepción, por ejemplo). */
export function buscarEnPedidosDemo(q: string): ResultadoBusquedaPedidos {
  const texto = q.trim().toLowerCase()
  if (texto.length < 3) return { ok: true, pedidos: [] }
  const lista: PedidoEncontrado[] = [
    { pedidoId: 'ped-manual-1', numero: '3611', estado: 'ADMINISTRATIVE_EXCEPTION', fecha: '2026-12-14', cliente: { ruc: '20512345671', razonSocial: 'Botica Salud Total SAC', direccion: 'Av. Giraldez 480, Huancayo', ubigeo: '120101' }, vendedor: 'Rosa Paredes' },
    { pedidoId: 'ped-manual-2', numero: '3598', estado: 'COMMERCIAL_EXCEPTION', fecha: '2026-12-12', cliente: { ruc: '20698765432', razonSocial: 'Farmacia Los Ángeles EIRL', direccion: 'Calle Mercaderes 214, Arequipa', ubigeo: '040101' }, vendedor: 'Luis Quispe' },
    { pedidoId: 'ped-manual-3', numero: '3580', estado: 'READY_FOR_OPERATIONS', fecha: '2026-12-10', cliente: { ruc: '20456789123', razonSocial: 'Clínica San Marcos SA', direccion: 'Av. Brasil 2100, Jesús María', ubigeo: '150113' }, vendedor: 'Rosa Paredes' },
  ]
  return { ok: true, pedidos: lista.filter((p) => p.numero.includes(texto.replace(/\D/g, '') || '¬') || p.cliente.ruc.includes(texto) || p.cliente.razonSocial.toLowerCase().includes(texto)) }
}


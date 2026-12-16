import 'server-only'

import type { ClienteParaFactura, ProductoParaFactura } from '@/domain/facturacion'
import { precioDemo } from '../demo/facturacion-demo'
import { ENCABEZADO_FIRMA, ENCABEZADO_HORA, firmar } from './firma'

export const RUTA_BUSCAR_CLIENTES = '/integracion/wms/buscar-clientes'
export const RUTA_PRECIOS_CLIENTE = '/integracion/wms/precios-cliente'

type Opciones = { baseUrl?: string; secreto?: string; fetchFn?: typeof fetch; ahora?: Date }
export type ResultadoClientes = { ok: true; clientes: ClienteParaFactura[] } | { ok: false; mensaje: string }
export type ResultadoProductos = { ok: true; productos: ProductoParaFactura[] } | { ok: false; mensaje: string }

/** GET firmado a Pedidos (misma conexión que la bandeja: WMS_PEDIDOS_URL y WMS_PEDIDOS_SECRETO; nunca se imprime el secreto). Solo lectura. */
async function getFirmado(ruta: string, params: Record<string, string>, o: Opciones): Promise<{ ok: true; json: unknown } | { ok: false; mensaje: string; status?: number }> {
  const baseUrl = o.baseUrl ?? process.env.WMS_PEDIDOS_URL
  const secreto = o.secreto ?? process.env.WMS_PEDIDOS_SECRETO
  if (!baseUrl || !secreto) return { ok: false, mensaje: 'La conexión con Pedidos no está configurada: escribe los datos a mano.' }
  const url = new URL(`${baseUrl.replace(/\/$/, '')}${ruta}`)
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v))
  const hora = String(Math.floor((o.ahora ?? new Date()).getTime() / 1000))
  const control = new AbortController(); const t = setTimeout(() => control.abort(), 8_000)
  try {
    const r = await (o.fetchFn ?? fetch)(url, {
      method: 'GET', cache: 'no-store', signal: control.signal,
      headers: { accept: 'application/json', [ENCABEZADO_HORA]: hora, [ENCABEZADO_FIRMA]: firmar(secreto, 'GET', url.pathname + url.search, '', hora) },
    })
    if (!r.ok) return { ok: false, status: r.status, mensaje: 'No se pudo buscar en Pedidos ahora. Puedes escribir los datos a mano.' }
    return { ok: true, json: await r.json() }
  } catch {
    return { ok: false, mensaje: 'Pedidos no respondió. Puedes escribir los datos a mano.' }
  } finally {
    clearTimeout(t)
  }
}

/** Clientes de Pedidos por RUC o razón social (para «Nueva factura» y «Nueva nota de crédito»). */
export async function buscarClientesEnPedidos(q: string, o: Opciones = {}): Promise<ResultadoClientes> {
  const texto = q.trim()
  if (texto.length < 2) return { ok: true, clientes: [] }
  const r = await getFirmado(RUTA_BUSCAR_CLIENTES, { q: texto.slice(0, 80) }, o)
  if (!r.ok) return r
  const j = r.json as { clientes?: unknown }
  return j && Array.isArray(j.clientes) ? { ok: true, clientes: j.clientes as ClienteParaFactura[] } : { ok: false, mensaje: 'La respuesta de Pedidos no trae clientes.' }
}

/** Productos con el precio de la lista del cliente (el precio se puede cambiar en el WMS). */
export async function productosEnPedidos(clienteId: string, q: string, o: Opciones = {}): Promise<ResultadoProductos> {
  const texto = q.trim()
  if (texto.length < 2) return { ok: true, productos: [] }
  const r = await getFirmado(RUTA_PRECIOS_CLIENTE, { cliente: clienteId, q: texto.slice(0, 80) }, o)
  if (!r.ok) return r.status === 404 ? { ok: false, mensaje: 'Pedidos no encuentra ese cliente.' } : r
  const j = r.json as { productos?: unknown }
  return j && Array.isArray(j.productos) ? { ok: true, productos: j.productos as ProductoParaFactura[] } : { ok: false, mensaje: 'La respuesta de Pedidos no trae productos.' }
}

// ── Demo: clientes y productos de ejemplo ──────────────────────────────────────────────────────────────────────────
const CLIENTES_DEMO: ClienteParaFactura[] = [
  { clienteId: 'cli-demo-1', nombre: 'BOTICA SALUD TOTAL SAC', documento: '20512345671', direccion: 'AV. GIRALDEZ 480, HUANCAYO', tipoComprobante: 'FACTURA', vendedor: { nombre: 'Rosa Paredes', codigo: 'CRP1001' }, condicionPago: { nombre: 'Crédito 30 días', dias: 30 } },
  { clienteId: 'cli-demo-2', nombre: 'FARMACIA LOS ÁNGELES EIRL', documento: '20698765432', direccion: 'CALLE MERCADERES 214, AREQUIPA', tipoComprobante: 'FACTURA', vendedor: { nombre: 'Luis Quispe', codigo: 'CRP1002' }, condicionPago: { nombre: 'Contado', dias: 0 } },
  { clienteId: 'cli-demo-3', nombre: 'CLÍNICA SAN MARCOS SA', documento: '20456789123', direccion: 'AV. BRASIL 2100, JESÚS MARÍA', tipoComprobante: 'FACTURA', vendedor: { nombre: 'Rosa Paredes', codigo: 'CRP1001' }, condicionPago: { nombre: 'Crédito 60 días', dias: 60 } },
]
const PRODUCTOS_DEMO: Omit<ProductoParaFactura, 'precioUnitario'>[] = [
  { productoCodigo: 'DHP101', descripcion: 'GUANTES DE NITRILO TALLA M X 100', unidad: 'BX', afectacion: 'GRAVADO', tasaIgv: 18 },
  { productoCodigo: 'DHP102', descripcion: 'JERINGA DESCARTABLE 5 ML X 100', unidad: 'BX', afectacion: 'GRAVADO', tasaIgv: 18 },
  { productoCodigo: 'DHP103', descripcion: 'ALCOHOL GEL 70% 1 LT', unidad: 'UND', afectacion: 'GRAVADO', tasaIgv: 18 },
  { productoCodigo: 'DHP104', descripcion: 'PARACETAMOL 500 MG X 100 TAB', unidad: 'BX', afectacion: 'INAFECTO', tasaIgv: 0 },
  { productoCodigo: 'BO-DHP101', descripcion: 'GUANTES DE NITRILO TALLA M X 100 (BONIFICACIÓN)', unidad: 'BX', afectacion: 'GRAVADO', tasaIgv: 18 },
]
const contiene = (a: string, q: string) => a.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().includes(q.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim())

export function buscarClientesDemo(q: string): ResultadoClientes {
  if (q.trim().length < 2) return { ok: true, clientes: [] }
  return { ok: true, clientes: CLIENTES_DEMO.filter((c) => c.documento.includes(q.trim()) || contiene(c.nombre, q)) }
}
export function productosDemo(clienteId: string, q: string): ResultadoProductos {
  if (!CLIENTES_DEMO.some((c) => c.clienteId === clienteId)) return { ok: false, mensaje: 'Pedidos no encuentra ese cliente.' }
  if (q.trim().length < 2) return { ok: true, productos: [] }
  return { ok: true, productos: PRODUCTOS_DEMO.filter((p) => contiene(`${p.productoCodigo} ${p.descripcion}`, q)).map((p) => ({ ...p, precioUnitario: Math.round(precioDemo(p.productoCodigo) * 100) / 100 })) }
}

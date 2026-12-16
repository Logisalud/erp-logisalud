// Lista de Productos: los filtros de la pantalla y las filas del Excel salen de aquí, para que la descarga traiga exactamente lo que se ve.
import type { Producto, Regulatorio } from './tipos'
import { normalizar, puntaje } from './busqueda'
import { datosVacios, productoCompleto, situacionRS, type CampoFicha, type SituacionRS } from './regulatorio'

export type ProductoLista = Producto & { reg?: Regulatorio }

export const SITUACIONES_RS: readonly SituacionRS[] = ['VENCIDO', 'POR_VENCER', 'VIGENTE', 'SIN_DATO', 'NO_APLICA']
export const ETIQUETA_SITUACION_RS: Record<SituacionRS, string> = { VENCIDO: 'Vencido', POR_VENCER: 'Por vencer', VIGENTE: 'Vigente', SIN_DATO: 'Sin registro', NO_APLICA: 'No lleva registro' }

/** Valor del filtro para los productos a los que Compras no les puso proveedor. */
export const SIN_PROVEEDOR = 'ninguno'

export interface FiltrosProductos { q: string; rs?: SituacionRS; prov?: string }

/** Los filtros desde la URL (?q=&rs=&prov=), ignorando valores que no existen. */
export function filtrosProductosDeUrl(sp: { q?: string; rs?: string; prov?: string }): FiltrosProductos {
  return {
    q: (sp.q ?? '').trim(),
    rs: SITUACIONES_RS.find((v) => v === sp.rs),
    prov: (sp.prov ?? '').trim() || undefined,
  }
}

/** Los proveedores que tienen al menos un producto, por nombre; `sinProveedor` = cuántos no tienen. */
export function proveedoresDeProductos(productos: readonly ProductoLista[]): { opciones: { id: string; nombre: string; productos: number }[]; sinProveedor: number } {
  const m = new Map<string, { id: string; nombre: string; productos: number }>()
  let sinProveedor = 0
  for (const p of productos) {
    if (!p.proveedorId) { sinProveedor++; continue }
    const o = m.get(p.proveedorId) ?? { id: p.proveedorId, nombre: p.proveedor ?? 'Proveedor sin nombre', productos: 0 }
    o.productos++
    m.set(p.proveedorId, o)
  }
  return { opciones: [...m.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es')), sinProveedor }
}

/** Aplica los filtros y ordena por descripción. La búsqueda de texto también mira el proveedor. */
export function filtrarProductos<T extends ProductoLista>(productos: readonly T[], f: FiltrosProductos, hoy: string): { prod: T; sit: SituacionRS }[] {
  return productos
    .map((prod) => ({ prod, sit: situacionRS(prod.reg?.rsVence, hoy, prod.reg?.registroSanitario) }))
    .filter(({ prod, sit }) => {
      if (f.rs && sit !== f.rs) return false
      if (f.prov === SIN_PROVEEDOR ? !!prod.proveedorId : f.prov && prod.proveedorId !== f.prov) return false
      if (f.q && Math.max(
        puntaje(f.q, prod.descripcion), puntaje(f.q, prod.codigo), puntaje(f.q, prod.principioActivo ?? ''),
        puntaje(f.q, prod.reg?.registroSanitario ?? ''), puntaje(f.q, prod.proveedor ?? ''), puntaje(f.q, prod.codigoBonificacion ?? ''),
      ) === 0) return false
      return true
    })
    .sort((a, b) => a.prod.descripcion.localeCompare(b.prod.descripcion, 'es'))
}

/** Texto de los filtros para el encabezado del Excel. */
export function describirFiltrosProductos(f: FiltrosProductos, proveedores: { id: string; nombre: string }[]): string {
  const partes: string[] = []
  if (f.q) partes.push(`búsqueda «${f.q}»`)
  if (f.rs) partes.push(`registro sanitario: ${ETIQUETA_SITUACION_RS[f.rs].toLowerCase()}`)
  if (f.prov) partes.push(`proveedor: ${f.prov === SIN_PROVEEDOR ? 'sin proveedor' : proveedores.find((p) => p.id === f.prov)?.nombre ?? 'desconocido'}`)
  return partes.length ? `Filtros: ${partes.join(' · ')}` : 'Todos los productos'
}

export interface ColumnaProducto { etiqueta: string; tipo: 'texto' | 'fecha'; ancho: number }
export const COLUMNAS_REPORTE_PRODUCTOS: readonly ColumnaProducto[] = [
  { etiqueta: 'Código', tipo: 'texto', ancho: 12 },
  { etiqueta: 'Código BO', tipo: 'texto', ancho: 12 },
  { etiqueta: 'Descripción', tipo: 'texto', ancho: 44 },
  { etiqueta: 'Presentación', tipo: 'texto', ancho: 24 },
  { etiqueta: 'Marca', tipo: 'texto', ancho: 16 },
  { etiqueta: 'Principio activo', tipo: 'texto', ancho: 32 },
  { etiqueta: 'Proveedor', tipo: 'texto', ancho: 32 },
  { etiqueta: 'Estado', tipo: 'texto', ancho: 10 },
  { etiqueta: 'Registro sanitario', tipo: 'texto', ancho: 18 },
  { etiqueta: 'Vence el registro', tipo: 'fecha', ancho: 14 },
  { etiqueta: 'Situación del registro', tipo: 'texto', ancho: 14 },
  { etiqueta: 'Fabricante', tipo: 'texto', ancho: 28 },
  { etiqueta: 'Forma farmacéutica', tipo: 'texto', ancho: 20 },
  { etiqueta: 'Concentración', tipo: 'texto', ancho: 16 },
  { etiqueta: 'Condición de almacenamiento', tipo: 'texto', ancho: 18 },
  { etiqueta: 'Ficha', tipo: 'texto', ancho: 26 },
  { etiqueta: 'Qué le falta', tipo: 'texto', ancho: 34 },
]

/** Una fila del Excel por producto, en el orden de COLUMNAS_REPORTE_PRODUCTOS (fechas en ISO; vacío = null). */
export function filaReporteProducto(prod: ProductoLista, sit: SituacionRS, obligatorios?: readonly CampoFicha[]): (string | null)[] {
  const r = prod.reg
  const completo = productoCompleto(r, obligatorios)
  const ficha = !completo ? 'Pendiente de Dirección Técnica' : r?.estadoValidacion === 'PENDIENTE' ? 'Por validar' : r?.estadoValidacion === 'OBSERVADO' ? 'Observada' : 'Completa'
  const v = (x?: string) => (x && x.trim() ? x.trim() : null)
  return [
    prod.codigo, v(prod.codigoBonificacion), prod.descripcion, v(prod.presentacion), v(prod.marca), v(prod.principioActivo), v(prod.proveedor),
    prod.estado === 'inactivo' ? 'Inactivo' : 'Activo',
    v(r?.registroSanitario), v(r?.rsVence), ETIQUETA_SITUACION_RS[sit], v(r?.fabricante), v(r?.formaPresentacion), v(r?.concentracion), v(r?.condicionAlmacenamiento),
    ficha, datosVacios(r).join(', ') || null,
  ]
}

/** Nombre del archivo: «Productos 2026-12-16.xlsx» (y el proveedor, si se filtró por uno). */
export function nombreArchivoProductos(hoy: string, proveedor?: string): string {
  const prov = proveedor ? ` ${normalizar(proveedor).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40)}` : ''
  return `Productos${prov} ${hoy}.xlsx`
}

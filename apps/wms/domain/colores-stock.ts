import type { FilaStock } from './panorama'
import type { Estado, Rol } from './tipos'
import { normalizar } from './busqueda'

// 0094 (Gerencia, 31-dic-2026): color interno de un lote en un estado. Es una etiqueta: no mueve ni bloquea stock. Quién la ve y quién la cambia se decide persona por
// persona en la base (`wms.stock_colores_acceso`); el Administrador siempre puede. Va por lote y estado para que siga al stock cuando cambia de rack.

export type ColorStock = 'AMARILLO' | 'ROJO' | 'NARANJA' | 'AZUL' | 'VERDE' | 'MORADO'
export type AccesoColores = 'NO' | 'VER' | 'CAMBIAR'
export interface ColorDeStock { loteId: string; estado: Estado; color: ColorStock }

export const COLORES_STOCK: readonly { color: ColorStock; etiqueta: string }[] = [
  { color: 'AMARILLO', etiqueta: 'Amarillo · vendible' },
  { color: 'ROJO', etiqueta: 'Rojo' },
  { color: 'NARANJA', etiqueta: 'Naranja' },
  { color: 'AZUL', etiqueta: 'Azul' },
  { color: 'VERDE', etiqueta: 'Verde' },
  { color: 'MORADO', etiqueta: 'Morado' },
]
export const etiquetaColor = (c: ColorStock) => COLORES_STOCK.find((x) => x.color === c)!.etiqueta

/** Solo para la demostración: los roles de quienes tienen acceso en producción (Roberto cambia; Arlette, Katia y Sandra ven). */
export function accesoColoresPorRol(roles: readonly Rol[]): AccesoColores {
  if (roles.includes('admin_wms') || roles.includes('jefe_transporte')) return 'CAMBIAR'
  return roles.some((r) => r === 'direccion_tecnica' || r === 'asistente_dt' || r === 'facturacion') ? 'VER' : 'NO'
}

export interface FilaColor {
  loteId: string; estado: Estado; codigo: string; producto: string; lote: string; vence?: string; propietario: string
  unidades: number; ubicaciones: { codigo: string; unidades: number }[]; color?: ColorStock
}

/** El stock agrupado por lote y estado, con su color y en qué ubicaciones está. */
export function filasPorColor(stock: readonly FilaStock[], colores: readonly ColorDeStock[]): FilaColor[] {
  const color = new Map(colores.map((c) => [`${c.loteId}|${c.estado}`, c.color]))
  const filas = new Map<string, FilaColor>()
  for (const f of stock) {
    const k = `${f.lote.id}|${f.saldo.estado}`
    let x = filas.get(k)
    if (!x) filas.set(k, x = { loteId: f.lote.id, estado: f.saldo.estado, codigo: f.producto.codigo, producto: f.producto.descripcion, lote: f.lote.codigo, vence: f.lote.vence, propietario: f.propietario.codigo, unidades: 0, ubicaciones: [], color: color.get(k) })
    x.unidades += f.saldo.cantidad
    const u = x.ubicaciones.find((y) => y.codigo === f.posicion.codigo)
    if (u) u.unidades += f.saldo.cantidad; else x.ubicaciones.push({ codigo: f.posicion.codigo, unidades: f.saldo.cantidad })
  }
  return [...filas.values()].sort((a, b) => a.producto.localeCompare(b.producto, 'es') || (a.vence ?? '').localeCompare(b.vence ?? '') || a.lote.localeCompare(b.lote))
}

export type FiltroColor = ColorStock | 'SIN_COLOR' | ''
export const filtroColorDeUrl = (v: string | undefined): FiltroColor => (v === 'SIN_COLOR' || COLORES_STOCK.some((c) => c.color === v) ? (v as FiltroColor) : '')

export function filtrarPorColor(filas: readonly FilaColor[], q: string, color: FiltroColor): FilaColor[] {
  const palabras = normalizar(q).split(/\s+/).filter(Boolean)
  return filas.filter((f) => {
    if (color && (color === 'SIN_COLOR' ? !!f.color : f.color !== color)) return false
    const texto = normalizar(`${f.codigo} ${f.producto} ${f.lote} ${f.ubicaciones.map((u) => u.codigo).join(' ')}`)
    return palabras.every((p) => texto.includes(p))
  })
}

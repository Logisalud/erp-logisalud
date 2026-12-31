import type { Panorama } from './panorama'
import type { Rol } from './tipos'
import { normalizar } from './busqueda'
import { posicionAcepta } from './zonas'

// 0094 (Gerencia, 31-dic-2026): lo que entró por carga inicial en Cuarentena o en Devoluciones no tiene acta. Se aprueba por lote eligiendo su rack.
// Lo hace Dirección Técnica; el Jefe de Almacén también, solo mientras dure la carga inicial (la fecha la manda la base). Rechazar es «Dar de baja».

export interface StockPorAprobar {
  loteId: string; posicionId: string; estado: 'CUARENTENA' | 'DEVOLUCIONES'
  codigo: string; producto: string; lote: string; vence?: string; propietarioId: string; propietario: string; posicion: string; cantidad: number
}
export interface AprobarStockDeCarga { loteId: string; desdeId: string; estado: StockPorAprobar['estado']; hastaId: string; cantidad: number; nota?: string }

/** Quién ve la opción en el menú; la base decide si todavía puede. */
export const puedeVerStockPorAprobar = (roles: readonly Rol[]) => roles.some((r) => r === 'direccion_tecnica' || r === 'jefe_almacen' || r === 'admin_wms')

/** Racks de Aprobados que aceptan a cada propietario, sin los que están en conteo. */
export function racksPara(p: Pick<Panorama, 'posiciones' | 'asignaciones' | 'hoy'>, propietarioIds: readonly string[], bloqueadas: Readonly<Record<string, string>>): Record<string, { id: string; codigo: string }[]> {
  const orden = new Intl.Collator('es', { numeric: true })
  return Object.fromEntries([...new Set(propietarioIds)].map((prop) => [prop, p.posiciones
    .filter((x) => x.tipoArea === 'APROBADOS' && !bloqueadas[x.id] && posicionAcepta(x, prop, p.asignaciones, p.hoy))
    .map((x) => ({ id: x.id, codigo: x.codigo })).sort((a, b) => orden.compare(a.codigo, b.codigo))]))
}

export function filtrarPorAprobar(filas: readonly StockPorAprobar[], q: string, estado: string | undefined): StockPorAprobar[] {
  const palabras = normalizar(q).split(/\s+/).filter(Boolean)
  return filas.filter((f) => (estado !== 'CUARENTENA' && estado !== 'DEVOLUCIONES' || f.estado === estado)
    && palabras.every((x) => normalizar(`${f.codigo} ${f.producto} ${f.lote} ${f.posicion}`).includes(x)))
}

export function errorDeAprobacion(f: Pick<StockPorAprobar, 'cantidad' | 'vence'>, hastaId: string, cantidad: number, hoy: string): string | null {
  if (f.vence && f.vence < hoy) return 'El lote está vencido: no se aprueba. Regístralo en «Dar de baja».'
  if (!hastaId) return 'Elige el rack al que va.'
  if (!Number.isInteger(cantidad) || cantidad <= 0) return 'La cantidad debe ser un número entero mayor que cero.'
  return cantidad > f.cantidad ? `Solo hay ${f.cantidad.toLocaleString('es-PE')} unidades.` : null
}

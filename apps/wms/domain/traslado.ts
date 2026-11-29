// 0073 · Regla 3 de Gerencia: al aprobarse un lote nace la tarea «Mover a su ubicación definitiva». La tarea (con su hora de creación) la guarda la base
// (`wms.tareas_traslado`) o la demo; lo que falta mover, desde dónde y el destino sugerido se calculan aquí, desde los saldos del Panorama.
import type { Panorama } from './panorama'
import type { Posicion } from './tipos'
import { claveCelda } from './inventario'
import { posicionAcepta } from './zonas'
import { nuevoBorrador, type BorradorMovimiento } from './movimiento-tabla'
import { porTrasladarVencido, PLAZO_POR_TRASLADAR_HORAS_DEFECTO } from './entradas'

export const TEXTO_TAREA_TRASLADO = 'Mover a su ubicación definitiva'
export const MOTIVO_TRASLADO = 'Salida de Cuarentena'

/** Lo que guarda la base (o la demo) de cada tarea. */
export interface RegistroTareaTraslado {
  id: string
  actaNumero?: string
  productoId: string
  loteId: string
  propietarioId: string
  /** El ingreso del lote (procedencia de sus unidades). */
  procedenciaId: string
  creadaEn: string
  cerradaEn?: string
}

export interface OrigenTraslado { posicionId: string; codigo: string; cantidad: number; celdaClave: string; enCuarentena: boolean }
export type RazonDestino = 'MISMO_LOTE' | 'MISMO_PRODUCTO' | 'LIBRE'
export interface DestinoSugerido { posicionId: string; codigo: string; razon: RazonDestino }

export interface TareaTraslado {
  id: string
  /** Todo lo que falta mover ya está en un movimiento abierto: falta que otra persona lo verifique. */
  enMovimiento?: boolean
  /** Su ubicación está en un conteo abierto (el motivo): se mueve cuando el conteo se cierre. */
  enConteo?: string
  actaNumero?: string
  productoId: string
  producto: string
  loteId: string
  lote: string
  propietarioId: string
  propietario: string
  creadaEn: string
  origenes: OrigenTraslado[]
  cantidad: number
  destino?: DestinoSugerido
  /** Lleva más del plazo (D-28b, 24 h): el Jefe de Almacén ya recibió el recordatorio. */
  vencida: boolean
}

export const TEXTO_RAZON_DESTINO: Record<RazonDestino, string> = {
  MISMO_LOTE: 'ya hay unidades de este lote ahí',
  MISMO_PRODUCTO: 'ya hay este producto ahí',
  LIBRE: 'primera ubicación libre de su área de Aprobados',
}

const natural = (a: Posicion, b: Posicion) => a.codigo.localeCompare(b.codigo, 'es', { numeric: true })

/**
 * Destino sugerido (se puede cambiar en la pantalla Mover): una ubicación de Aprobados que acepte al propietario donde ya está ESE lote;
 * si no, donde ya está ese producto; si no, la primera libre de su área de Aprobados.
 */
export function destinoSugerido(p: Panorama, t: { productoId: string; loteId: string; propietarioId: string }, bloqueadas: Record<string, string> = {}): DestinoSugerido | undefined {
  const aprobados = p.posiciones
    .filter((x) => x.tipoArea === 'APROBADOS' && x.activa && !bloqueadas[x.id] && posicionAcepta(x, t.propietarioId, p.asignaciones, p.hoy))
    .sort(natural)
  const conStock = (f: (s: Panorama['saldos'][number]) => boolean) => new Set(p.saldos.filter((s) => s.cantidad > 0 && f(s)).map((s) => s.posicionId))
  const deLote = conStock((s) => s.loteId === t.loteId && s.propietarioId === t.propietarioId)
  const deProducto = conStock((s) => s.productoId === t.productoId && s.propietarioId === t.propietarioId)
  const ocupadas = conStock(() => true)
  const lote = aprobados.find((x) => deLote.has(x.id))
  if (lote) return { posicionId: lote.id, codigo: lote.codigo, razon: 'MISMO_LOTE' }
  const prod = aprobados.find((x) => deProducto.has(x.id))
  if (prod) return { posicionId: prod.id, codigo: prod.codigo, razon: 'MISMO_PRODUCTO' }
  const libre = aprobados.find((x) => !ocupadas.has(x.id))
  return libre ? { posicionId: libre.id, codigo: libre.codigo, razon: 'LIBRE' } : undefined
}

/**
 * Las tareas abiertas: cada registro con lo que sigue Aprobado FUERA del área de Aprobados (lo que falta mover). Sin nada por mover, la tarea está
 * cerrada (el stock cambia de lugar solo cuando otra persona verifica el movimiento). De la más antigua a la más nueva.
 */
export function tareasDeTraslado(p: Panorama, registros: readonly RegistroTareaTraslado[], ahoraIso = new Date().toISOString(), plazoHoras = PLAZO_POR_TRASLADAR_HORAS_DEFECTO, bloqueadas: Record<string, string> = {}, reservado: ReadonlyMap<string, number> = new Map()): TareaTraslado[] {
  const pos = new Map(p.posiciones.map((x) => [x.id, x]))
  const prod = new Map(p.productos.map((x) => [x.id, x]))
  const lote = new Map(p.lotes.map((x) => [x.id, x]))
  const prop = new Map(p.propietarios.map((x) => [x.id, x]))
  const out: TareaTraslado[] = []
  for (const r of registros) {
    if (r.cerradaEn) continue
    const origenes: OrigenTraslado[] = p.saldos
      .filter((s) => s.cantidad > 0 && s.estado === 'APROBADO' && s.loteId === r.loteId && s.procedenciaId === r.procedenciaId && pos.get(s.posicionId)?.tipoArea !== 'APROBADOS')
      .map((s) => ({ posicionId: s.posicionId, codigo: pos.get(s.posicionId)?.codigo ?? '—', cantidad: s.cantidad, celdaClave: claveCelda(s.posicionId, s.loteId, s.estado, s.procedenciaId), enCuarentena: pos.get(s.posicionId)?.tipoArea === 'CUARENTENA' }))
    const cantidad = origenes.reduce((n, o) => n + o.cantidad, 0)
    if (cantidad <= 0) continue
    // Lo que ya está en un movimiento abierto no se vuelve a ofrecer: la tarea sigue abierta, «en movimiento», hasta que otra persona verifique.
    const sinReservar = origenes.map((o) => ({ ...o, cantidad: Math.max(0, o.cantidad - (reservado.get(o.celdaClave) ?? 0)) })).filter((o) => o.cantidad > 0)
    // Una ubicación en conteo no se mueve hasta que el conteo se cierre.
    const libres = sinReservar.filter((o) => !bloqueadas[o.posicionId])
    const enMovimiento = sinReservar.length === 0
    const enConteo = !enMovimiento && libres.length === 0 ? bloqueadas[sinReservar[0].posicionId] : undefined
    out.push({ enMovimiento, enConteo,
      id: r.id, actaNumero: r.actaNumero, productoId: r.productoId, producto: prod.get(r.productoId)?.descripcion ?? '—', loteId: r.loteId, lote: lote.get(r.loteId)?.codigo ?? '—',
      propietarioId: r.propietarioId, propietario: prop.get(r.propietarioId)?.codigo ?? '—', creadaEn: r.creadaEn, origenes: enMovimiento || enConteo ? origenes : libres, cantidad: enMovimiento || enConteo ? cantidad : libres.reduce((n, o) => n + o.cantidad, 0),
      destino: destinoSugerido(p, r, bloqueadas), vencida: porTrasladarVencido(r.creadaEn, ahoraIso, plazoHoras),
    })
  }
  return out.sort((a, b) => a.creadaEn.localeCompare(b.creadaEn))
}

/** El borrador con el que se abre la pantalla Mover: producto, lote, origen y propietario precargados y el destino sugerido (cambiable). */
export function borradorDeTraslado(t: TareaTraslado, token: string): BorradorMovimiento {
  const b = nuevoBorrador(token)
  const lineas = t.origenes.map((o, k) => ({ id: k + 1, productoId: t.productoId, celdaClave: o.celdaClave, destinoId: t.destino?.posicionId, cantidad: String(o.cantidad) }))
  return { ...b, motivo: t.origenes.every((o) => o.enCuarentena) ? MOTIVO_TRASLADO : 'Reorganización', lineas, siguienteId: lineas.length + 1 }
}

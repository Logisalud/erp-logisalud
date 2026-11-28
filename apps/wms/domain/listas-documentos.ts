// Listas en tabla del menú Entradas: Solicitudes de ingreso, Actas de recepción y Actas organolépticas. Dominio puro: filas, filtros y quién ve «Firmar».
// Las filas salen de las solicitudes armadas como en su detalle (el expediente completo); no hay datos nuevos.
import type { EstadoActa, RolFirma } from './entradas'
import { puedeFirmarComo, siguienteEnFirmar } from './entradas'
import type { Decision } from './entradas'
import type { SolicitudDetalle } from './entradas-vistas'
import { hoyEnLima } from './fechas'
import type { Rol } from './tipos'

/** Los filtros de las tres listas (todos opcionales; vienen de la URL). */
export interface FiltrosDocumentos {
  q?: string
  estado?: string
  desde?: string
  hasta?: string
  proveedor?: string
  producto?: string
  oc?: string
  guia?: string
}
export const CLAVES_FILTRO = ['q', 'estado', 'desde', 'hasta', 'proveedor', 'producto', 'oc', 'guia'] as const

const FECHA = /^\d{4}-\d{2}-\d{2}$/
/** Lee los filtros de la URL: recorta, limita el largo y descarta fechas mal escritas. */
export function leerFiltros(sp: Record<string, string | string[] | undefined>): FiltrosDocumentos {
  const f: FiltrosDocumentos = {}
  for (const k of CLAVES_FILTRO) {
    const crudo = sp[k]
    const v = (Array.isArray(crudo) ? crudo[0] : crudo)?.trim().slice(0, 80)
    if (!v) continue
    if ((k === 'desde' || k === 'hasta') && !FECHA.test(v)) continue
    f[k] = v
  }
  return f
}
export const hayFiltros = (f: FiltrosDocumentos) => CLAVES_FILTRO.some((k) => k !== 'estado' && !!f[k])

/** Lo común que se filtra en cualquiera de las tres listas. */
export interface Filtrable {
  estado: string
  /** AAAA-MM-DD (Lima). */
  fecha: string
  proveedor?: string
  proveedorRuc?: string
  productos: string[]
  ocCodigo?: string
  guiaNumero?: string
  /** Texto donde busca la caja «Buscar» (número, solicitud, lote, etc.). */
  buscable: string
}

const norm = (s?: string) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
const contiene = (donde: string | undefined, que: string | undefined) => !que || norm(donde).includes(norm(que))

export function cumpleFiltros(x: Filtrable, f: FiltrosDocumentos): boolean {
  if (f.estado && x.estado !== f.estado) return false
  if (f.desde && x.fecha < f.desde) return false
  if (f.hasta && x.fecha > f.hasta) return false
  if (f.proveedor && !contiene(`${x.proveedor ?? ''} ${x.proveedorRuc ?? ''}`, f.proveedor)) return false
  if (f.producto && !x.productos.some((p) => contiene(p, f.producto))) return false
  if (!contiene(x.ocCodigo, f.oc)) return false
  if (!contiene(x.guiaNumero, f.guia)) return false
  if (f.q && !contiene([x.buscable, x.proveedor, x.proveedorRuc, x.ocCodigo, x.guiaNumero, ...x.productos].join(' '), f.q)) return false
  return true
}

const diaLima = (iso: string) => (FECHA.test(iso) ? iso : hoyEnLima(new Date(iso)))
const productosDe = (s: SolicitudDetalle) => [...new Set(s.lineas.filter((l) => l.cantidad > 0).map((l) => `${l.codigo} ${l.descripcion}`.trim()))]

// ── Solicitudes de ingreso (la lista /entradas de siempre: aquí solo el filtro de búsqueda) ─────────────

export function filtrableSolicitud(s: SolicitudDetalle): Filtrable {
  return {
    estado: s.estado, fecha: diaLima(s.creadoEn), proveedor: s.contraparteNombre, proveedorRuc: s.contraparteRuc, productos: productosDe(s),
    ocCodigo: s.ocCodigo, guiaNumero: s.guiaNumero, buscable: [s.numero, ...s.lineas.map((l) => l.lote), s.docOriginalNumero ?? ''].join(' '),
  }
}

// ── Actas de recepción ──────────────────────────────────────────────────────

export const ETIQUETA_ESTADO_ACTA_RECEPCION: Record<EstadoActa, string> = { BORRADOR: 'En firma', FIRMADA: 'Firmada', ANULADA: 'Anulada' }

export interface FilaActaRecepcion extends Filtrable {
  id: string
  numero: string
  estado: EstadoActa
  solicitudId: string
  solicitudNumero: string
  generadaEn: string
  firmadas: number
  /** A quién le toca firmar ahora (null si no está en firma). */
  toca: RolFirma | null
}

export function filasActasRecepcion(solicitudes: readonly SolicitudDetalle[]): FilaActaRecepcion[] {
  return solicitudes.flatMap((s) => s.actas.map((a): FilaActaRecepcion => ({
    id: a.id, numero: a.numero, estado: a.estado, solicitudId: s.id, solicitudNumero: s.numero, generadaEn: a.generadaEn,
    firmadas: a.firmas.length, toca: a.estado === 'BORRADOR' ? siguienteEnFirmar(a.firmas.map((f) => f.rol)) : null,
    fecha: diaLima(a.generadaEn), proveedor: s.contraparteNombre, proveedorRuc: s.contraparteRuc, productos: productosDe(s),
    ocCodigo: s.ocCodigo, guiaNumero: s.guiaNumero, buscable: [a.numero, s.numero, ...s.lineas.map((l) => l.lote)].join(' '),
  }))).sort((x, y) => y.generadaEn.localeCompare(x.generadaEn) || y.numero.localeCompare(x.numero))
}

/** «Firmar» solo si el acta está en firma, le toca a una parte y esta persona puede firmar como esa parte (la base lo vuelve a exigir). */
export const puedeFirmarActaRecepcion = (fila: Pick<FilaActaRecepcion, 'estado' | 'toca'>, roles: readonly Rol[]) =>
  fila.estado === 'BORRADOR' && !!fila.toca && puedeFirmarComo(roles, fila.toca)

// ── Actas organolépticas ────────────────────────────────────────────────────

export type EstadoOrganoleptica = 'BORRADOR' | 'PENDIENTE_DT' | 'FIRMADA'
export const ETIQUETA_ESTADO_ORGANOLEPTICA: Record<EstadoOrganoleptica, string> = { BORRADOR: 'Por llenar', PENDIENTE_DT: 'Lista para firma', FIRMADA: 'Firmada' }

export interface FilaOrganoleptica extends Filtrable {
  id: string
  numero: string
  estado: EstadoOrganoleptica
  decision?: Decision
  solicitudId: string
  solicitudNumero: string
  producto: string
  lote: string
  creadaEn: string
}

export function filasOrganolepticas(solicitudes: readonly SolicitudDetalle[]): FilaOrganoleptica[] {
  return solicitudes.flatMap((s) => s.organolepticas.map((o): FilaOrganoleptica => ({
    id: o.id, numero: o.numero, estado: o.estado, decision: o.decision, solicitudId: s.id, solicitudNumero: s.numero,
    producto: `${o.productoCodigo} ${o.producto}`.trim(), lote: o.lote, creadaEn: o.creadaEn,
    fecha: diaLima(o.creadaEn), proveedor: s.contraparteNombre, proveedorRuc: s.contraparteRuc, productos: [`${o.productoCodigo} ${o.producto}`.trim()],
    ocCodigo: s.ocCodigo, guiaNumero: s.guiaNumero, buscable: [o.numero, s.numero, o.lote].join(' '),
  }))).sort((x, y) => y.creadaEn.localeCompare(x.creadaEn) || y.numero.localeCompare(x.numero))
}

/** «Firmar» la organoléptica: solo Dirección Técnica y solo cuando está lista para firma (llena y enviada, sin decisión). */
export const puedeFirmarOrganoleptica = (fila: Pick<FilaOrganoleptica, 'estado' | 'decision'>, roles: readonly Rol[]) =>
  roles.includes('direccion_tecnica') && fila.estado === 'PENDIENTE_DT' && !fila.decision

/** Quién ve las listas de actas en el menú: Dirección Técnica y su asistente, Jefe de Almacén, auxiliares, Administrador y auditoría. */
export const puedeVerListasDeActas = (roles: readonly Rol[]) =>
  roles.some((r) => ['direccion_tecnica', 'asistente_dt', 'jefe_almacen', 'auxiliar', 'admin_wms', 'auditoria_lectura'].includes(r))

/** Opciones únicas de proveedor para el desplegable del filtro. */
export const proveedoresDe = (filas: readonly Filtrable[]) =>
  [...new Set(filas.map((f) => f.proveedor).filter((p): p is string => !!p))].sort((a, b) => a.localeCompare(b, 'es'))

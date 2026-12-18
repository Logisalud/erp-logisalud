// Devoluciones en un solo módulo (0092, Sebas 18-dic-2026): tres tipos con palabras directas, etapas para la lista, la línea de pasos del caso y «Ahora».
// El caso aprobado se recibe como una solicitud de ingreso tipo Devolución (el almacén la cuenta y firma el acta); Facturación emite la nota al firmar el conteo.
import type { Rol } from './tipos'
import {
  puedeAprobarDevoluciones, puedeGestionarDevoluciones, puedeRegistrarNota, siguienteDelCaso, siguienteHitoGreen,
  type CasoDevolucion, type SiguienteDelCaso,
} from './devoluciones'
import { puede } from './permisos'

export type TipoDevolucion = 'CAMION' | 'RECOJO' | 'CAMBIO'
export type RazonCamion = 'RECHAZADO' | 'NO_ENTREGADO'

export const ETIQUETA_TIPO: Record<TipoDevolucion, string> = { CAMION: 'Volvió en el camión', RECOJO: 'Recojo posterior', CAMBIO: 'Cambio mano a mano' }
export const AYUDA_TIPO: Record<TipoDevolucion, string> = {
  CAMION: 'El pedido regresó en la misma ruta.',
  RECOJO: 'El cliente lo recibió y luego lo devuelve (Lima o provincia).',
  CAMBIO: 'Se recoge y se entrega el reemplazo. No lleva nota de crédito.',
}
export const ETIQUETA_RAZON: Record<RazonCamion, string> = { RECHAZADO: 'El cliente no lo aceptó', NO_ENTREGADO: 'No se pudo entregar' }

export const tipoDeCaso = (c: Pick<CasoDevolucion, 'resolucion' | 'origen'>): TipoDevolucion =>
  c.resolucion === 'CANJE' ? 'CAMBIO' : c.origen === 'RECHAZO_ENTREGA' ? 'CAMION' : 'RECOJO'

/** «No se pudo entregar» = todas las líneas que vuelven con el motivo NO_ENTREGADO. */
export const razonCamion = (c: Pick<CasoDevolucion, 'lineas'>): RazonCamion => {
  const vuelven = c.lineas.filter((l) => l.aDevolver > 0)
  return vuelven.length > 0 && vuelven.every((l) => l.motivo === 'NO_ENTREGADO') ? 'NO_ENTREGADO' : 'RECHAZADO'
}

export function etiquetaTipo(c: CasoDevolucion): string {
  const t = tipoDeCaso(c)
  if (t === 'CAMION') return `${ETIQUETA_TIPO.CAMION} · ${ETIQUETA_RAZON[razonCamion(c)]}`
  if (t === 'RECOJO') return `${ETIQUETA_TIPO.RECOJO} · ${c.ambito === 'LIMA' ? 'Lima' : 'Provincia'}`
  return ETIQUETA_TIPO.CAMBIO
}

/** Lo que dejó en Mis rutas el conductor y todavía no tiene caso. */
export interface AvisadaPorConductor {
  paradaId: string
  evento: RazonCamion
  motivo?: string
  hora: string
  ruta: string
  conductor?: string
  salidaId: string
  salidaNumero?: string
  pedidoNumero?: string
  cliente: string
  ruc?: string
}

// ── Etapas ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export type Etapa = 'POR_APROBAR' | 'FALTA_DOCUMENTO' | 'POR_LLEGAR' | 'POR_CONTAR' | 'NOTA_POR_EMITIR' | 'REEMPLAZO_POR_ENTREGAR' | 'EN_CALIDAD' | 'CERRADO' | 'RECHAZADO'

export const ETIQUETA_ETAPA: Record<Etapa, string> = {
  POR_APROBAR: 'Por aprobar', FALTA_DOCUMENTO: 'Falta la factura', POR_LLEGAR: 'Por llegar', POR_CONTAR: 'Por contar', NOTA_POR_EMITIR: 'Nota por emitir',
  REEMPLAZO_POR_ENTREGAR: 'Reemplazo por entregar', EN_CALIDAD: 'En Calidad', CERRADO: 'Cerrado', RECHAZADO: 'No procede',
}

/** Orden de la lista: primero lo que alguien tiene que hacer ya; lo cerrado al final. */
export const ORDEN_ETAPAS: readonly Etapa[] = ['POR_APROBAR', 'FALTA_DOCUMENTO', 'NOTA_POR_EMITIR', 'REEMPLAZO_POR_ENTREGAR', 'POR_CONTAR', 'POR_LLEGAR', 'EN_CALIDAD', 'CERRADO', 'RECHAZADO']

/** El caso nuevo (0092) se cuenta en el acta de recepción de su solicitud de ingreso. */
export const vaPorSolicitud = (c: Pick<CasoDevolucion, 'solicitudId' | 'ingresoAMano'>) => !!c.solicitudId || !!c.ingresoAMano

export function etapaDeCaso(c: CasoDevolucion): Etapa {
  if (c.estado === 'RECHAZADO') return 'RECHAZADO'
  if (c.estado === 'ESPERANDO_CLIENTE' || c.estado === 'POR_APROBAR') return 'POR_APROBAR'
  if (c.estado === 'APROBADO') {
    if (!c.solicitudId && c.ingresoAMano) return 'FALTA_DOCUMENTO'
    if (c.solicitudId) return c.solicitudEstado === 'EN_RECEPCION' ? 'POR_CONTAR' : 'POR_LLEGAR'
    // camino viejo: lo que espera el recojo o a Green está por llegar; lo demás, por contar
    if (c.origen === 'RECOJO_POSTERIOR' && ((c.ambito === 'LIMA' && !c.retiradoEn) || (c.ambito === 'PROVINCIA' && siguienteHitoGreen(c.hitosGreen) !== null))) return 'POR_LLEGAR'
    return 'POR_CONTAR'
  }
  if (c.estado === 'CONTADO') return 'POR_CONTAR'
  if (!c.cierreComercial) return c.resolucion === 'CANJE' ? 'REEMPLAZO_POR_ENTREGAR' : 'NOTA_POR_EMITIR'
  return c.cierreSanitario ? 'CERRADO' : 'EN_CALIDAD'
}

export type FiltroEtapa = 'POR_APROBAR' | 'POR_LLEGAR' | 'POR_CONTAR' | 'NOTA_POR_EMITIR' | 'TODAS'
export const FILTROS_ETAPA: readonly { id: FiltroEtapa; etiqueta: string }[] = [
  { id: 'POR_APROBAR', etiqueta: 'Por aprobar' }, { id: 'POR_LLEGAR', etiqueta: 'Por llegar' }, { id: 'POR_CONTAR', etiqueta: 'Por contar' },
  { id: 'NOTA_POR_EMITIR', etiqueta: 'Nota por emitir' }, { id: 'TODAS', etiqueta: 'Todas' },
]
export function enFiltro(c: CasoDevolucion, f: FiltroEtapa): boolean {
  const e = etapaDeCaso(c)
  if (f === 'TODAS') return true
  if (f === 'POR_LLEGAR') return e === 'POR_LLEGAR' || e === 'FALTA_DOCUMENTO'
  if (f === 'NOTA_POR_EMITIR') return e === 'NOTA_POR_EMITIR' || e === 'REEMPLAZO_POR_ENTREGAR'
  return e === f
}

/** La lista ordenada: por etapa (lo urgente arriba) y, dentro de cada una, lo más antiguo primero. */
export const ordenarCasos = (casos: readonly CasoDevolucion[]) =>
  [...casos].sort((a, b) => ORDEN_ETAPAS.indexOf(etapaDeCaso(a)) - ORDEN_ETAPAS.indexOf(etapaDeCaso(b)) || a.creadoEn.localeCompare(b.creadoEn))

// ── Línea de pasos ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export type EstadoPaso = 'HECHO' | 'AHORA' | 'FALTA'
export interface Paso { id: 'REGISTRADO' | 'APROBADO' | 'LLEGA' | 'CONTEO' | 'NOTA' | 'REEMPLAZO' | 'CALIDAD'; titulo: string; estado: EstadoPaso }

export function pasosDelCaso(c: CasoDevolucion): Paso[] {
  const cambio = c.resolucion === 'CANJE'
  const e = etapaDeCaso(c)
  const hechos = {
    REGISTRADO: true,
    APROBADO: !['POR_APROBAR', 'RECHAZADO'].includes(e),
    LLEGA: !['POR_APROBAR', 'RECHAZADO', 'FALTA_DOCUMENTO', 'POR_LLEGAR'].includes(e),
    CONTEO: ['NOTA_POR_EMITIR', 'REEMPLAZO_POR_ENTREGAR', 'EN_CALIDAD', 'CERRADO'].includes(e),
    NOTA: !!c.cierreComercial,
    REEMPLAZO: !!c.cierreComercial,
    CALIDAD: !!c.cierreSanitario,
  }
  const lista: Omit<Paso, 'estado'>[] = [
    { id: 'REGISTRADO', titulo: 'Registrado' }, { id: 'APROBADO', titulo: 'Aprobado' }, { id: 'LLEGA', titulo: 'Llega al almacén' }, { id: 'CONTEO', titulo: 'Conteo' },
    cambio ? { id: 'REEMPLAZO', titulo: 'Entregar el reemplazo' } : { id: 'NOTA', titulo: 'Nota de crédito' }, { id: 'CALIDAD', titulo: 'Calidad' },
  ]
  let ahora = false
  return lista.map((p) => {
    if (hechos[p.id]) return { ...p, estado: 'HECHO' as const }
    if (!ahora && e !== 'RECHAZADO') { ahora = true; return { ...p, estado: 'AHORA' as const } }
    return { ...p, estado: 'FALTA' as const }
  })
}

// ── «Ahora»: qué sigue, quién y el botón ─────────────────────────────────────────────────────────────────────────────────────────────────────

export function ahoraDelCaso(c: CasoDevolucion, roles: readonly Rol[], actorId?: string): SiguienteDelCaso {
  const base = siguienteDelCaso(c, roles, actorId)
  const almacen = puede(roles, 'ejecutar')
  const autoriza = roles.some((r) => r === 'asistente_dt' || r === 'direccion_tecnica' || r === 'admin_wms')
  const sol = c.solicitudNumero ?? 'la solicitud'
  if (c.estado === 'POR_APROBAR') return { ...base, titulo: 'Por aprobar', texto: 'Revisa las reglas y aprueba o rechaza con motivo.', quien: 'Natalia', puedeYo: puedeAprobarDevoluciones(roles) }
  // la baja de la guía y el recojo (programar, retiro, Green) van antes; luego, escribir la factura que falta
  const antes = base.accion === 'BAJA_GUIA' || base.accion === 'PROGRAMAR_RECOJO' || base.accion === 'REGISTRAR_RETIRO' || base.accion === 'HITO_GREEN'
  if (c.estado === 'APROBADO' && !c.solicitudId && c.ingresoAMano && !antes)
    return { titulo: 'Falta la factura o boleta', texto: `Para recibirla en el almacén falta su factura o boleta de origen. Escríbela y se crea la solicitud de ingreso.`, accion: 'INGRESO', boton: 'Escribir la factura', quien: 'Marycielo o Sandra', puedeYo: puedeGestionarDevoluciones(roles) || puede(roles, 'originar_retorno') }
  if (c.estado === 'APROBADO' && c.solicitudId) {
    if (base.accion === 'PROGRAMAR_RECOJO' || base.accion === 'REGISTRAR_RETIRO' || base.accion === 'HITO_GREEN' || base.accion === 'BAJA_GUIA') return base
    if (c.solicitudEstado === 'ENVIADA' || c.solicitudEstado === 'BORRADOR')
      return { titulo: 'Autorizar la solicitud', texto: `Sandra autoriza ${sol} para que el almacén la reciba.`, accion: 'VER_SOLICITUD', boton: `Abrir ${sol}`, quien: 'Sandra', puedeYo: autoriza }
    if (c.solicitudEstado === 'EN_RECEPCION')
      return { titulo: 'Contar y firmar el acta', texto: `El almacén cuenta en ${sol} y firma el acta de recepción. Con la firma del Responsable del conteo, Facturación ya puede emitir la nota.`, accion: 'VER_SOLICITUD', boton: `Abrir ${sol}`, quien: 'Charlie, Christians o un auxiliar', puedeYo: almacen }
    return { titulo: tipoDeCaso(c) === 'CAMION' ? 'Vuelve en el camión' : 'Llega al almacén', texto: `Cuando llegue, el almacén registra la llegada en ${sol} (Solicitudes de ingreso).`, accion: 'VER_SOLICITUD', boton: `Abrir ${sol}`, quien: 'Charlie, Christians o un auxiliar', puedeYo: almacen }
  }
  if (c.estado === 'VERIFICADO' && !c.cierreComercial && c.resolucion === 'CANJE')
    return { ...base, titulo: 'Entregar el reemplazo', texto: 'Anota lo recogido, lo entregado y su documento. No lleva nota de crédito.', boton: 'Registrar el cambio' }
  if (c.estado === 'VERIFICADO' && !c.cierreComercial)
    return { ...base, titulo: 'Emitir la nota de crédito', quien: 'Arlette o Marycielo', puedeYo: puedeRegistrarNota(roles) }
  return base
}

/** Registran devoluciones los gestores y quienes originaban retornos (DT, asistente DT, Jefe de Almacén, Jefe de Transporte). */
export const puedeRegistrarDevolucion = (roles: readonly Rol[]) => puedeGestionarDevoluciones(roles) || puede(roles, 'originar_retorno')

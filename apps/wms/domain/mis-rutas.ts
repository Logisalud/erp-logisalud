// «Mis rutas» (Fase 4 · P4; S9 y S10): el conductor y el auxiliar de transporte ven sus rutas del día en el celular, toman UNA foto de la unidad antes de salir (0080) y marcan,
// por parada, llegué y el resultado: entregado (completo o con diferencia), rechazado por el cliente o no se pudo entregar; además, incidencias. Puro: lo usan la demo, las acciones y la pantalla. La base (`wms.registrar_evento_parada`, migración 0043) aplica las mismas reglas y manda.
import { puede } from './permisos'
import type { EstadoRuta } from './rutas'
import type { Rol } from './tipos'

export type EventoParada = 'LLEGUE' | 'ENTREGADO' | 'NO_ENTREGADO' | 'RECHAZADO' | 'INCIDENCIA' | 'FOTO_PEDIDO' | 'RECHAZO_DESHECHO'
/** Lo que se registra hoy (FOTO_PEDIDO solo queda en el historial: desde la 0080 no se toma foto por pedido). */
export const EVENTOS_PARADA: readonly EventoParada[] = ['LLEGUE', 'ENTREGADO', 'NO_ENTREGADO', 'RECHAZADO', 'INCIDENCIA']
export const ETIQUETA_EVENTO: Record<EventoParada, string> = { LLEGUE: 'Llegué', ENTREGADO: 'Entregado', NO_ENTREGADO: 'No se pudo entregar', RECHAZADO: 'Rechazado por el cliente', INCIDENCIA: 'Incidencia', FOTO_PEDIDO: 'Foto del pedido', RECHAZO_DESHECHO: 'Rechazo deshecho' }
export type EstadoParadaMia = 'PENDIENTE' | 'LLEGUE' | 'ENTREGADO' | 'NO_ENTREGADO' | 'RECHAZADO'
export const ETIQUETA_ESTADO_PARADA: Record<EstadoParadaMia, string> = { PENDIENTE: 'Por visitar', LLEGUE: 'Llegué', ENTREGADO: 'Entregado', NO_ENTREGADO: 'No se pudo entregar', RECHAZADO: 'Rechazado por el cliente' }
/**
 * Los resultados de una parada, en palabras del transportista. La pregunta que los separa: ¿el cliente vio el pedido?
 * - Entregado: lo recibió (completo, o con una diferencia de cantidad, producto, lote o documento que se anota).
 * - Rechazado por el cliente: lo vio y no lo aceptó (todo). Vuelve al almacén como devolución.
 * - No se pudo entregar: no llegó a sus manos (cerrado, ausente, dirección, horario, tiempo). Vuelve al almacén y se reprograma.
 */
export const AYUDA_RESULTADO: Record<'ENTREGADO' | 'ENTREGADO_DIFERENCIA' | 'RECHAZADO' | 'NO_ENTREGADO', string> = {
  ENTREGADO: 'El cliente recibió todo, conforme.',
  ENTREGADO_DIFERENCIA: 'El cliente recibió, pero algo no coincidió (cantidad, producto, lote o documento).',
  RECHAZADO: 'El cliente vio el pedido y no lo aceptó.',
  NO_ENTREGADO: 'El pedido no llegó a manos del cliente.',
}
/** Motivos de un vistazo (el transportista elige uno; «Otro» pide escribirlo). */
export const MOTIVOS_RESULTADO: Record<'RECHAZADO' | 'NO_ENTREGADO', readonly string[]> = {
  RECHAZADO: ['No hizo este pedido', 'Producto o lote equivocado', 'Vencimiento corto', 'Empaque dañado', 'Precio o forma de pago', 'Otro'],
  NO_ENTREGADO: ['Local cerrado', 'Cliente ausente o no recibe', 'Dirección no ubicada', 'Fuera de su horario', 'No alcanzó el tiempo', 'Otro'],
}
/** Arma el motivo que se guarda: el elegido y, si lo hay, el detalle («Local cerrado: volver el lunes»). «Otro» exige el detalle. */
export function armarMotivo(evento: EventoParada, elegido: string, detalle: string): { motivo?: string; error?: string } {
  const d = detalle.trim()
  if (evento !== 'RECHAZADO' && evento !== 'NO_ENTREGADO') return { motivo: d || undefined }
  const e = elegido.trim()
  if (!MOTIVOS_RESULTADO[evento].includes(e)) return { error: 'Elige el motivo' }
  if (e === 'Otro') return d.length >= 5 ? { motivo: d } : { error: 'Cuéntanos qué pasó (al menos 5 letras)' }
  return { motivo: d ? `${e}: ${d}` : e }
}
/** La etiqueta del resultado de una parada, con la diferencia si la hubo. */
export function etiquetaDeParada(p: Pick<ParadaMia, 'estado' | 'eventos'>): string {
  if (p.estado === 'ENTREGADO' && p.eventos.some((e) => e.evento === 'ENTREGADO' && e.conforme === false)) return 'Entregado con diferencia'
  return ETIQUETA_ESTADO_PARADA[p.estado]
}

/** La conformidad del cliente en la entrega (formato CONFORMIDAD): si no quedó conforme, qué no coincidió. */
export type TipoDiferenciaEntrega = 'CANTIDAD' | 'DESCRIPCION' | 'LOTE' | 'DOCUMENTO'
export const TIPOS_DIFERENCIA_ENTREGA: readonly TipoDiferenciaEntrega[] = ['CANTIDAD', 'DESCRIPCION', 'LOTE', 'DOCUMENTO']
export const ETIQUETA_DIFERENCIA_ENTREGA: Record<TipoDiferenciaEntrega, string> = { CANTIDAD: 'Cantidad', DESCRIPCION: 'Descripción', LOTE: 'Lote', DOCUMENTO: 'Documento' }

export const puedeVerMisRutas = (roles: readonly Rol[]) => puede(roles, 'mis_rutas')
/** Quien solo tiene «Mis rutas» (conductor, auxiliar de transporte): no lee el inventario y su Inicio es esta pantalla. */
export const soloMisRutas = (roles: readonly Rol[]) => puedeVerMisRutas(roles) && !roles.some((r) => !['conductor', 'auxiliar_transporte'].includes(r))
/**
 * Quien conduce o ayuda en la ruta y, además, pica o da conformidad como auxiliar: su Inicio también es «Mis rutas» (el picking, la conformidad y la carga los abre desde el menú).
 * Si tiene cualquier otro rol (jefes, dirección técnica, conformidad de despacho…), su Inicio es el general.
 */
export const inicioEsMisRutas = (roles: readonly Rol[]) => puedeVerMisRutas(roles) && !roles.some((r) => !['conductor', 'auxiliar_transporte', 'auxiliar'].includes(r))

export const TEXTO_PILOTO_MIS_RUTAS = 'Sigue entregando con la guía firmada y llenando el formato en papel; lo que marques aquí acompaña al proceso, no lo reemplaza.'

export interface EventoParadaVista { id: string; evento: EventoParada; motivo?: string; recibioNombre?: string; recibioDocumento?: string; fotoNombre?: string; hora: string; conforme?: boolean; tipoDiferencia?: TipoDiferenciaEntrega; detalleDiferencia?: string }
export interface ParadaMia {
  id: string; secuencia: number; cliente: string; direccion?: string; distrito?: string; ventanaCita?: string; pedidoNumero?: string; ordenNumero?: string; unidades: number
  /** Lo que la hoja interna «RUTA DEL dd/mm/aaaa» le da al transportista para iniciar la ruta (0062). */
  telefono?: string; condicion?: string; guia?: string; representante?: string; formaPago?: string
  eventos: EventoParadaVista[]
  estado: EstadoParadaMia
}
export interface FotoUnidadVista { id: string; hora: string; fotoNombre?: string }
export interface RutaMia { id: string; numero: string; fecha: string; estado: EstadoRuta; vehiculo?: string; conductor?: string; auxiliar?: string; paradas: ParadaMia[]; puedeMarcar: boolean; fotosUnidad?: FotoUnidadVista[] }

const TERMINALES: readonly EventoParada[] = ['ENTREGADO', 'NO_ENTREGADO', 'RECHAZADO']
export const esTerminal = (e: EventoParada) => TERMINALES.includes(e)

/**
 * Los eventos que siguen en pie (0089): cada «Rechazo deshecho» anula el último rechazo vigente anterior. Nada se borra del historial;
 * esto solo dice qué cuenta para el estado de la parada. Los eventos llegan en orden (como los guarda la base).
 */
export function eventosVigentes<T extends Pick<EventoParadaVista, 'evento'>>(eventos: readonly T[]): T[] {
  const vigentes: T[] = []
  for (const e of eventos) {
    if (e.evento === 'RECHAZO_DESHECHO') {
      const i = vigentes.map((x) => x.evento).lastIndexOf('RECHAZADO')
      if (i >= 0) vigentes.splice(i, 1)
      continue
    }
    vigentes.push(e)
  }
  return vigentes
}

/** El estado de una parada sale de sus eventos: el resultado (entregado, no entregado, rechazado) si lo hay; si no, «llegué» si ya llegó; si no, por visitar. */
export function estadoDeParada(eventos: readonly Pick<EventoParadaVista, 'evento'>[]): EstadoParadaMia {
  const vigentes = eventosVigentes(eventos)
  const t = vigentes.find((e) => esTerminal(e.evento))
  if (t) return t.evento as EstadoParadaMia
  return vigentes.some((e) => e.evento === 'LLEGUE') ? 'LLEGUE' : 'PENDIENTE'
}

/** Una sola foto general de la unidad, antes de salir de ruta (0080): con la ruta liberada o recién en ruta. No bloquea nada. Ya no hay foto por pedido. */
export const RUTA_PERMITE_FOTO_UNIDAD: readonly EstadoRuta[] = ['LIBERADA', 'EN_RUTA']
export const puedeFotografiarUnidad = (estadoRuta: EstadoRuta) => RUTA_PERMITE_FOTO_UNIDAD.includes(estadoRuta)

/** Las entregas se registran con la ruta en camino. */
export const RUTA_PERMITE_MARCAR: readonly EstadoRuta[] = ['EN_RUTA', 'PENDIENTE_CIERRE']

/** Qué botones se ofrecen ahora en una parada (los mismos órdenes que la base). */
export function eventosPosibles(estado: EstadoParadaMia, rutaPuedeMarcar: boolean): EventoParada[] {
  if (!rutaPuedeMarcar) return []
  if (estado === 'PENDIENTE') return ['LLEGUE', 'NO_ENTREGADO', 'INCIDENCIA']
  if (estado === 'LLEGUE') return ['ENTREGADO', 'RECHAZADO', 'NO_ENTREGADO', 'INCIDENCIA']
  return ['INCIDENCIA']   // con su resultado ya no cambia; una incidencia se puede anotar siempre
}

export const MAXIMO_FOTO_BYTES = 10 * 1024 * 1024
export function validarFoto(nombre: string, bytes: number, tipo?: string): string | null {
  if (!nombre.trim() || bytes <= 0) return 'Toma o elige la foto de la unidad.'
  if (!/\.(jpe?g|png|webp|heic)$/i.test(nombre) && !(tipo ?? '').startsWith('image/')) return 'La foto debe ser una imagen (JPG, PNG o WEBP).'
  if (bytes > MAXIMO_FOTO_BYTES) return 'La foto pesa más de 10 MB: toma otra con menos calidad.'
  return null
}

export interface DatosEvento { motivo?: string; recibioNombre?: string; recibioDocumento?: string; conforme?: boolean; tipoDiferencia?: string }
/** Errores por campo, con los mismos textos que la base. Vacío = vale. */
export function validarEventoParada(evento: EventoParada, d: DatosEvento): Record<string, string> {
  const e: Record<string, string> = {}
  if (evento === 'FOTO_PEDIDO') {
    e.foto = 'Ya no se toma foto por pedido: toma una sola foto de la unidad antes de salir'
  } else if (evento === 'ENTREGADO') {
    if ((d.recibioNombre ?? '').trim().length < 3) e.recibioNombre = 'Escribe el nombre de quien recibió'
    if (!/^\d{8}$/.test((d.recibioDocumento ?? '').trim())) e.recibioDocumento = 'El DNI de quien recibió tiene 8 números'
    if (d.conforme === false && !TIPOS_DIFERENCIA_ENTREGA.includes(d.tipoDiferencia as TipoDiferenciaEntrega)) e.tipoDiferencia = 'Elige qué no coincidió: cantidad, descripción, lote o documento'
  } else if (evento === 'NO_ENTREGADO' || evento === 'RECHAZADO' || evento === 'INCIDENCIA') {
    if ((d.motivo ?? '').trim().length < 5) e.motivo = 'Cuéntanos el motivo (al menos 5 letras)'
  }
  return e
}

/** Por qué un evento no se puede ahora (vacío = se puede). */
export function motivoNoSePuede(evento: EventoParada, estado: EstadoParadaMia, rutaPuedeMarcar: boolean): string | null {
  if (!rutaPuedeMarcar) return 'La ruta todavía no salió: las entregas se registran cuando está en ruta'
  if (evento === 'INCIDENCIA') return null
  if (esTerminal(estado as EventoParada)) return 'Esta parada ya tiene su resultado: no se cambia (si hubo un error, avisa al Jefe de Transporte)'
  if (evento === 'LLEGUE' && estado === 'LLEGUE') return 'Ya marcaste que llegaste a esta parada'
  if ((evento === 'ENTREGADO' || evento === 'RECHAZADO') && estado !== 'LLEGUE') return 'Primero marca «Llegué» en esta parada'
  return null
}

/** El conductor puede deshacer un «Rechazado por el cliente» (el cliente ya aceptó) mientras la ruta no esté cerrada (0089). */
export const puedeDeshacerRechazo = (estado: EstadoParadaMia, rutaPuedeMarcar: boolean) => rutaPuedeMarcar && estado === 'RECHAZADO'
export function validarDeshacerRechazo(motivo: string | undefined): string | null {
  return (motivo ?? '').trim().length < 5 ? 'Cuéntanos por qué se deshace el rechazo (al menos 5 letras)' : null
}
export const AYUDA_DESHACER_RECHAZO = 'Úsalo solo si el cliente ya aceptó el pedido (por ejemplo, Natalia o el vendedor hablaron con él). El rechazo queda en el historial y la parada vuelve a «Llegué» para que marques la entrega. No se puede si ya se abrió el caso de devolución.'

/** ¿Todas las paradas tienen su resultado? (la ruta pasa a «Pendiente de cierre»). */
export const todasResueltas = (paradas: readonly Pick<ParadaMia, 'estado'>[]) => paradas.length > 0 && paradas.every((p) => esTerminal(p.estado as EventoParada))

/** Lo que le falta a una parada para que el transportista pueda iniciar su ruta (lo ve el Jefe de Transporte para corregirlo): en palabras, sin inventar nada. */
export function faltantesDeParada(p: Pick<ParadaMia, 'direccion' | 'telefono' | 'guia' | 'representante' | 'formaPago'>): string[] {
  const falta: string[] = []
  if (!p.direccion?.trim()) falta.push('la dirección')
  if (!p.telefono?.trim()) falta.push('el teléfono del cliente')
  if (!p.guia?.trim()) falta.push('la guía')
  if (!p.representante?.trim()) falta.push('el representante')
  if (!p.formaPago?.trim()) falta.push('la forma de pago')
  return falta
}

/** ¿La parada quedó sin entregar? (su último estado es «no entregado» o «rechazado»): no va en la hoja de DIGEMID. */
export const quedoSinEntregar = (eventos: readonly EventoParadaVista[]): boolean => { const t = eventosVigentes(eventos).find((e) => esTerminal(e.evento)); return !!t && t.evento !== 'ENTREGADO' }

/** Lo que alimenta el LS-FR.43.03 por parada: hora de entrega y observaciones (quién recibió, o el motivo de lo que no se entregó). */
export function datosParaLsFr(eventos: readonly EventoParadaVista[]): { horaEntrega?: string; observaciones?: string } {
  const t = eventosVigentes(eventos).find((e) => esTerminal(e.evento))
  const incidencias = eventos.filter((e) => e.evento === 'INCIDENCIA' || e.evento === 'RECHAZO_DESHECHO').map((e) => `${e.evento === 'INCIDENCIA' ? 'Incidencia' : 'Rechazo deshecho'}: ${e.motivo}`)
  const partes: string[] = []
  if (t?.evento === 'ENTREGADO') partes.push(`Recibió ${t.recibioNombre} (DNI ${t.recibioDocumento})`)
  else if (t) partes.push(`${ETIQUETA_EVENTO[t.evento]}: ${t.motivo}`)
  partes.push(...incidencias)
  return { horaEntrega: t?.evento === 'ENTREGADO' ? t.hora : undefined, observaciones: partes.length ? partes.join(' · ') : undefined }
}

/**
 * Los estados del pedido tal como los marca el transportista en «Mis rutas», en orden y con lo que pasa después. Lo lee el Jefe de Transporte en
 * «Así la ve el transportista» para saber qué significa cada uno (pedido de Sebas, 2026-12-11).
 */
export interface EstadoExplicado { estado: EstadoParadaMia; etiqueta: string; boton?: string; queSignifica: string; pide?: string; motivos?: readonly string[]; despues: string }
export const ESTADOS_EXPLICADOS: readonly EstadoExplicado[] = [
  { estado: 'PENDIENTE', etiqueta: 'Por visitar', queSignifica: 'El pedido va en la ruta y todavía no llegan al cliente.', despues: 'Al llegar, el transportista toca «Llegué».' },
  { estado: 'LLEGUE', etiqueta: 'Llegué', boton: 'Llegué', queSignifica: 'El transportista ya está en el local del cliente. Todavía no hay resultado.', despues: 'Elige uno de los cuatro resultados de abajo.' },
  { estado: 'ENTREGADO', etiqueta: 'Entregado', boton: 'Entregado completo', queSignifica: AYUDA_RESULTADO.ENTREGADO, pide: 'Quién recibió: nombre y DNI.', despues: 'El pedido queda entregado. No vuelve nada al almacén.' },
  { estado: 'ENTREGADO', etiqueta: 'Entregado con diferencia', boton: 'Entregado con diferencia', queSignifica: AYUDA_RESULTADO.ENTREGADO_DIFERENCIA, pide: 'Quién recibió (nombre y DNI) y qué no coincidió: cantidad, descripción, lote o documento, con el detalle.', despues: 'Cuenta como entregado; la diferencia queda anotada en el pedido y en el LS-FR.43.03 para revisarla.' },
  { estado: 'RECHAZADO', etiqueta: 'Rechazado por el cliente', boton: 'Rechazado por el cliente', queSignifica: AYUDA_RESULTADO.RECHAZADO, motivos: MOTIVOS_RESULTADO.RECHAZADO, despues: 'La mercadería vuelve al almacén como devolución. Te avisamos para que registres el retorno (Orden de Salida → Devoluciones).' },
  { estado: 'NO_ENTREGADO', etiqueta: 'No se pudo entregar', boton: 'No se pudo entregar', queSignifica: AYUDA_RESULTADO.NO_ENTREGADO, motivos: MOTIVOS_RESULTADO.NO_ENTREGADO, despues: 'La mercadería vuelve al almacén y el pedido se reprograma. Te avisamos para que registres el retorno.' },
]
export const NOTA_INCIDENCIA = '«Anotar incidencia» es solo una nota (tráfico, demora, algo que contar): no cambia el estado del pedido.'
export const NOTA_FIN_DE_RUTA = 'Cuando todos los pedidos de la ruta tienen resultado (entregado, rechazado o no se pudo entregar), la ruta pasa sola a «Pendiente de cierre».'

export const AVISO_RETORNO_POR_ORIGINAR = 'Avisamos al Jefe de Transporte para que registre el retorno de este pedido (Orden de Salida → Devoluciones). Tú no tienes que hacer nada más.'

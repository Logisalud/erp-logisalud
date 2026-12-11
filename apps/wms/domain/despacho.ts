// Salidas por pedido (S5 en adelante): asignación de lotes, picking, conformidad. Vistas, permisos y reglas puras (la base de datos manda: wms.editar_asignacion,
// wms.registrar_picking, wms.dar_conformidad, wms.resolver_discrepancia_picking). Las etapas siguientes (documentos, embalaje, carga, salida) extienden `EtapaSalida`.
import { normalizar } from './busqueda'
import type { FaltanteLineaVista } from './faltante'
import { puede } from './permisos'
import type { CreadaDesde, ClienteManual, OrigenOrden } from './salida-manual'
import type { MotivoSalida, TipoSalida } from './salidas'
import { estadoDeOrden, type EstadoOrden } from './estado-orden'
import type { Rol } from './tipos'

// ── Permisos ──────────────────────────────────────────────────────────────────────────────────────────────────────
export const puedePrepararSalidas = (roles: readonly Rol[]) => puede(roles, 'preparar_salidas')
export const puedePickear = (roles: readonly Rol[]) => puede(roles, 'ejecutar')
export const puedeDarConformidad = (roles: readonly Rol[]) => puede(roles, 'dar_conformidad')
export const puedeCambiarLote = (roles: readonly Rol[]) => puede(roles, 'cambiar_lote_asignado')
export const puedeVerSalidas = (roles: readonly Rol[]) => roles.some((r) => ['jefe_transporte', 'jefe_almacen', 'auxiliar', 'asistente_dt', 'conformidad_despacho', 'direccion_tecnica', 'admin_wms', 'auditoria_lectura', 'autoriza_salidas_sin_venta', 'facturacion'].includes(r))
export const puedeVerCambiosFefo = (roles: readonly Rol[]) => roles.some((r) => ['jefe_almacen', 'jefe_transporte', 'direccion_tecnica', 'admin_wms', 'auditoria_lectura'].includes(r))

// ── Estados ───────────────────────────────────────────────────────────────────────────────────────────────────────
export type EstadoLineaSalida = 'PENDIENTE' | 'ASIGNADA' | 'SIN_STOCK' | 'EN_PICKING' | 'PICKEADA' | 'CONFORME' | 'OBSERVADA' | 'CONFIRMADA' | 'CANCELADA'
export type EstadoOrdenPicking = 'GENERADA' | 'EN_CURSO' | 'COMPLETA' | 'CON_DISCREPANCIA' | 'CANCELADA'
export type ResultadoPicking = 'PENDIENTE' | 'PICKEADA' | 'DISCREPANCIA'
export type ResultadoConformidad = 'PENDIENTE' | 'CONFORME' | 'OBSERVADA'

/** Dónde va el pedido en su camino a la salida (una sola columna para mirar y filtrar). */
export type EtapaSalida =
  | 'SIN_STOCK' | 'ASIGNADA' | 'EN_PICKING' | 'CON_DISCREPANCIA' | 'PENDIENTE_CONFORMIDAD' | 'OBSERVADA' | 'CONFORME' | 'DOCUMENTACION_COMPLETA' | 'EMBALADA'
  | 'LISTA_PARA_CARGA' | 'CARGADA' | 'CONFIRMADA' | 'CANCELADA'
  /** SA-6: orden por cuenta de un cliente (B) ya entregada al transportista del cliente: la salida está confirmada y el stock bajó. */
  | 'ENTREGADA_AL_TRANSPORTISTA'
  /** SA-3: llegó un cambio o una cancelación del pedido con el picking ya iniciado: hay que devolver lo picado a su ubicación (movimiento verificado) antes de seguir o cerrar. */
  | 'POR_DEVOLVER_PICKING'
export const ETIQUETA_ETAPA: Record<EtapaSalida, string> = {
  SIN_STOCK: 'Sin stock suficiente', ASIGNADA: 'Stock asignado', EN_PICKING: 'En picking', CON_DISCREPANCIA: 'Picking con discrepancia', PENDIENTE_CONFORMIDAD: 'Pendiente de conformidad',
  OBSERVADA: 'Observada', CONFORME: 'Conforme: falta la documentación', DOCUMENTACION_COMPLETA: 'Documentación completa: falta embalar', EMBALADA: 'Embalada: falta la documentación',
  LISTA_PARA_CARGA: 'Lista para carga', CARGADA: 'Cargada: falta liberar la unidad', CONFIRMADA: 'Salida confirmada', CANCELADA: 'Cancelada', POR_DEVOLVER_PICKING: 'Por devolver lo picado', ENTREGADA_AL_TRANSPORTISTA: 'Entregada al transportista',
}

/** La salida ya se confirmó (el stock bajó): por una ruta o por la entrega al transportista del cliente. */
export const esSalidaConfirmada = (e: EtapaSalida) => e === 'CONFIRMADA' || e === 'ENTREGADA_AL_TRANSPORTISTA'

/** Las etapas en las que todo el pedido ya tiene la conformidad. */
export const ETAPAS_CONFORMES: readonly EtapaSalida[] = ['CONFORME', 'DOCUMENTACION_COMPLETA', 'EMBALADA', 'LISTA_PARA_CARGA', 'CARGADA']

/** Lo que ocurre después de la conformidad. «Listo para carga» exige guía registrada y embalaje (o sin embalaje). 0077: el paquete documental ya no bloquea (se saca a mano). */
export interface AvanceSalida { guia?: boolean; paquete?: boolean; embalada?: boolean; cargada?: boolean; /** Un pedido a Lima no se embala: sus bultos ya son los de la conformidad. */ sinEmbalaje?: boolean }

export const NO_CONFORMIDADES = ['CANTIDAD', 'PRODUCTO', 'LOTE', 'VENCIMIENTO', 'DANO', 'DOCUMENTO', 'OTRO'] as const
export type TipoNoConformidad = (typeof NO_CONFORMIDADES)[number]
export const ETIQUETA_NO_CONFORMIDAD: Record<TipoNoConformidad, string> = {
  CANTIDAD: 'Cantidad', PRODUCTO: 'Producto', LOTE: 'Lote', VENCIMIENTO: 'Vencimiento', DANO: 'Daño del producto o la caja', DOCUMENTO: 'Documento o dato', OTRO: 'Otro',
}

export function etapaDeSalida(s: {
  estado: 'ABIERTA' | 'CONFIRMADA' | 'CANCELADA'
  lineas: readonly { estado: EstadoLineaSalida }[]
  orden?: { lineas: readonly { picking: ResultadoPicking; conformidad: ResultadoConformidad }[] } | null
  /** Hay unidades picadas por devolver a su ubicación (por un cambio o una cancelación del pedido) y la devolución todavía no está verificada. */
  devolucionPendiente?: boolean
  /** SA-6: la salida se confirmó con la entrega al transportista del cliente (tipo B). */
  entregadaAlTransportista?: boolean
}, avance: AvanceSalida = {}): EtapaSalida {
  if (s.estado === 'CANCELADA') return 'CANCELADA'
  if (s.estado === 'CONFIRMADA') return s.entregadaAlTransportista ? 'ENTREGADA_AL_TRANSPORTISTA' : 'CONFIRMADA'
  if (s.devolucionPendiente) return 'POR_DEVOLVER_PICKING'
  if (s.lineas.some((l) => l.estado === 'SIN_STOCK' || l.estado === 'PENDIENTE')) return 'SIN_STOCK'
  const o = s.orden
  if (!o) return 'ASIGNADA'
  if (o.lineas.some((l) => l.picking === 'DISCREPANCIA')) return 'CON_DISCREPANCIA'
  if (o.lineas.some((l) => l.picking === 'PENDIENTE')) return 'EN_PICKING'
  if (o.lineas.some((l) => l.conformidad === 'OBSERVADA')) return 'OBSERVADA'
  if (o.lineas.some((l) => l.conformidad === 'PENDIENTE')) return 'PENDIENTE_CONFORMIDAD'
  return etapaConAvance('CONFORME', avance)
}

/** Si el pedido ya está conforme, la etapa sigue con la documentación, el embalaje y la carga; antes de eso no cambia. */
export function etapaConAvance(base: EtapaSalida, avance: AvanceSalida): EtapaSalida {
  if (base !== 'CONFORME') return base
  const documentada = !!avance.guia // 0077: el paquete documental ya no bloquea la carga
  const embalaje = !!avance.embalada || !!avance.sinEmbalaje
  if (avance.cargada) return 'CARGADA'
  if (documentada && embalaje) return 'LISTA_PARA_CARGA'
  if (documentada) return 'DOCUMENTACION_COMPLETA'
  return avance.embalada && !avance.sinEmbalaje ? 'EMBALADA' : 'CONFORME'
}

// ── Asignación de lotes ────────────────────────────────────────────────────────────────────────────────────────────
export interface AsignacionVista { loteId: string; lote: string; vence: string | null; cantidad: number; ubicaciones: string[] }

export interface LineaSalidaVista {
  id: string
  productoId: string
  producto: string
  productoCodigo: string
  cantidad: number
  estado: EstadoLineaSalida
  /** La propuesta FEFO original (no cambia nunca) y la vigente. */
  fefo: AsignacionVista[]
  asignacion: AsignacionVista[]
  apartadaDeFefo: boolean
  nota?: string
  /** Se pueden editar los lotes mientras no haya empezado el picking de la línea. */
  editable: boolean
  /** La línea queda en esta cantidad (0 = se quita) cuando se verifique la devolución de lo picado. */
  cantidadNueva?: number
}

export interface CambioFefoVista { lineaId: string; en: string; por: string; anterior: string; nueva: string; distintoDeFefo: boolean; motivo?: string }

export interface SalidaResumen {
  id: string
  numero: string
  pedidoNumero?: string
  cliente?: string
  rutaNumero?: string
  fecha: string
  unidades: number
  lineas: number
  etapa: EtapaSalida
  ordenNumero?: string
  /** N.° de la guía de remisión vigente y documentos exigidos que faltan o están vencidos (S6b). */
  guia?: string
  /** La pre-guía reservada (número sin enviar a Nubefact todavía): Arlette ya puede facturar con él; falta la ruta y el envío. */
  preGuia?: string
  documentosFaltantes?: number
  /** Lo que marcó el conductor en «Mis rutas» para este pedido (solo cuando la orden ya salió): entregado, o no entregado/rechazado. */
  resultadoEntrega?: 'ENTREGADA' | 'NO_ENTREGADA'
  /** D-191: la orden ya salió, su guía se anuló y no hay otra vigente (el stock no se toca; falta emitir la nueva). */
  faltaGuiaVigente?: boolean
  /** SA-2: de dónde nació la orden y quién la creó (las órdenes viejas no traen estos datos: son de un pedido). */
  tipo?: TipoSalida
  motivo?: MotivoSalida
  origen?: OrigenOrden
  creadaDesde?: CreadaDesde
  /** Orden manual de venta cuyo pedido todavía no se comprobó contra Pedidos (D-80). */
  porConciliar?: boolean
  creadaPor?: string
  /** SA-1: orden de ejemplo de la demostración. */
  ejemplo?: boolean
  /** Tipo B: el cliente de almacenamiento a cuyo nombre se creó. */
  enNombreDe?: string
  /** SA-3: el vendedor del pedido (decide con falta de stock); una orden sin pedido (muestra de Logissa) no tiene vendedor. */
  vendedor?: string
  sinPedido?: boolean
  /** Lo picado por devolver: si falta devolverlo o falta que otra persona lo verifique, y dónde (el movimiento interno). */
  devolucion?: 'POR_EJECUTAR' | 'POR_VERIFICAR'
  devolucionHref?: string
}

/** Lo picado (o en Despacho) que un cambio o la cancelación del pedido dejó sin pedido y vuelve a su ubicación con un movimiento verificado. */
export interface DevolucionPickingVista {
  id: string; producto: string; productoCodigo: string; lote: string; cantidad: number
  estado: 'POR_DEVOLVER' | 'DEVUELTA' | 'VERIFICADA'
  estadoReserva: 'EN_TRANSITO' | 'EN_STAGING'
  desde: string; hasta: string
  causa: 'CAMBIO_PEDIDO' | 'PEDIDO_CANCELADO'
  movimientoId?: string; movimientoNumero?: string; devueltaPor?: string; verificadaPor?: string
}

export interface SalidaVista extends SalidaResumen {
  estado: 'ABIERTA' | 'CONFIRMADA' | 'CANCELADA'
  /** Un pedido a provincia se embala; uno a Lima queda con los bultos de la conformidad. */
  requiereEmbalaje: boolean
  creadaPor: string
  /** SA-2: lo que se ingresó a mano en la venta manual y la GRE que trajo el cliente (tipo B). */
  clienteManual?: ClienteManual
  greNumero?: string
  greArchivo?: string
  /** D-161: el motivo escrito para continuar una devolución al proveedor con menos de 90 días para vencer. */
  devolucionAvisoMotivo?: string
  lineasDetalle: LineaSalidaVista[]
  ordenPickingId?: string
  cambios: CambioFefoVista[]
  /** SA-3: la orden nace de un pedido (en la demo y en la base: bandeja o manual tipo A). */
  conPedido?: boolean
  vendedor?: string
  /** Las líneas que faltan, con POR QUÉ falta y cuánto de cada causa, y el aviso listo para copiarle al vendedor. */
  faltantes?: FaltanteLineaVista[]
  avisoVendedor?: string
  /** Estado de la factura (solo lectura: la emite Pedidos). */
  factura?: string
  facturaEstado?: 'PENDIENTE' | 'FACTURADA'
  pedidoCancelado?: { motivo: string; por?: string }
  motivoCancelacion?: string
  cancelacionPendiente?: boolean
  /** 0059: la nota de la orden (la escribe y cambia quien prepara salidas). */
  nota?: string
  devoluciones?: DevolucionPickingVista[]
  /** SA-6: la entrega al transportista del cliente (tipo B), si ya se registró. */
  entrega?: import('./entrega-transportista').EntregaTransportistaVista
  /** SA-6: el destinatario (cliente de la venta manual, destino de la muestra o proveedor) también para el tipo C. */
}

/** Un lote que se puede elegir en la celda: vencimiento, ubicación y disponible a la vista; el FEFO marcado como «sugerido». */
export interface LoteEditable { loteId: string; lote: string; vence: string | null; diasDeVida: number | null; ubicacion: string; ubicaciones: number; disponible: number; asignado: number; sugerido: boolean }

export interface CambioFefoPersona { personaId: string; persona: string; veces: number; lineas: number; unidades: number; primeraEn: string; ultimaEn: string }

// ── Picking y conformidad ─────────────────────────────────────────────────────────────────────────────────────────
export interface LineaPickingVista {
  id: string
  lineaId: string
  ubicacion: string
  ordenRecorrido: number
  productoCodigo: string
  producto: string
  loteId: string
  lote: string
  vence: string | null
  cantidad: number
  picking: ResultadoPicking
  picker?: string
  pickerId?: string
  pickeadaEn?: string
  notaPicking?: string
  conformidad: ResultadoConformidad
  verificador?: string
  verificadaEn?: string
  notaConformidad?: string
  noConformidad?: TipoNoConformidad
}

export interface OrdenPickingResumen {
  id: string
  numero: string
  salidaNumero: string
  pedidoNumero?: string
  cliente?: string
  rutaNumero?: string
  estado: EstadoOrdenPicking
  lineas: number
  unidades: number
  pickeadas: number
  conformes: number
  observadas: number
  discrepancias: number
  generadaEn: string
  /** 0060: quién tiene tomada la conformidad (nadie más la da mientras tanto). */
  conformidadTomadaPor?: string
  conformidadTomadaNombre?: string
  /** Quién hace el picking (se elige al imprimir la orden o al iniciarla). */
  pickerId?: string
  picker?: string
}

export interface OrdenPickingVista extends OrdenPickingResumen {
  salidaId: string
  generadaPor: string
  lineasDetalle: LineaPickingVista[]
  /** Un pedido a provincia se embala; uno a Lima queda con los bultos de la conformidad. */
  requiereEmbalaje: boolean
  /** Los bultos que registró la conformidad (cuando ya se dio). */
  bultosConformidad?: number
  ajustes: AjusteConformidadVista[]
  /** 0081: fotos de la mercadería que adjuntó quien dio la conformidad. */
  fotosConformidad?: FotoConformidadVista[]
}

export interface FotoConformidadVista { id: string; nombre: string; por: string; creadoEn: string; bytes?: number }
/** 0081: cuántas fotos se suben de una vez. */
export const MAX_FOTOS_CONFORMIDAD = 10

// ── Conformidad de toda la orden (OS-2) ──────────────────────────────────────────────────────────────
export const RESULTADOS_LINEA = ['CONFORME', 'OTRO_LOTE', 'MENOS', 'NO_ENCONTRADO'] as const
export type ResultadoLineaOrden = (typeof RESULTADOS_LINEA)[number]
export const ETIQUETA_RESULTADO_LINEA: Record<ResultadoLineaOrden, string> = {
  CONFORME: 'Conforme', OTRO_LOTE: 'Otro lote', MENOS: 'Menos cantidad', NO_ENCONTRADO: 'No lo encontré',
}
/** Lo que decide quien da la conformidad por cada línea. Lo que no se menciona es «Conforme». */
export interface ResultadoLineaConformidad { ordenLineaId: string; resultado: ResultadoLineaOrden; loteId?: string; cantidad?: number; nota?: string }
export interface AjusteConformidadVista { ordenLineaId: string; tipo: Exclude<ResultadoLineaOrden, 'CONFORME'>; loteAntes?: string; loteDespues?: string; cantidadAntes: number; cantidadDespues: number; nota?: string; por: string; en: string }
export interface PersonaPicking { id: string; nombre: string }
export const MAX_BULTOS_CONFORMIDAD = 99

/**
 * Lo que la pantalla puede comprobar antes de enviar la conformidad (la base de datos vuelve a comprobarlo todo): una cantidad válida por línea,
 * el lote elegido y los bultos. Devuelve el primer problema, en lenguaje de personas, o null.
 */
export function validarConformidadOrden(
  lineas: readonly { id: string; cantidad: number; lote: string }[],
  resultados: readonly ResultadoLineaConformidad[],
  bultos: number | null | undefined,
): string | null {
  let unidades = 0
  for (const l of lineas) {
    const r = resultados.find((x) => x.ordenLineaId === l.id) ?? { ordenLineaId: l.id, resultado: 'CONFORME' as const }
    if (r.resultado === 'CONFORME') { unidades += l.cantidad; continue }
    if (r.resultado === 'NO_ENCONTRADO') continue
    if (r.resultado === 'MENOS') {
      if (!r.cantidad || r.cantidad < 1 || r.cantidad >= l.cantidad) return `Cuántas unidades encontraste del lote ${l.lote}: tiene que ser más de cero y menos de las ${l.cantidad}. Si no hay ninguna, elige «No lo encontré»`
      unidades += r.cantidad; continue
    }
    if (r.resultado === 'OTRO_LOTE') {
      if (!r.loteId) return `Elige el lote que encontraste en lugar del ${l.lote}`
      const c = r.cantidad ?? l.cantidad
      if (c < 1 || c > l.cantidad) return `La cantidad del otro lote tiene que estar entre 1 y ${l.cantidad}`
      unidades += c; continue
    }
    return 'Cada línea es Conforme, Otro lote, Menos cantidad o No lo encontré'
  }
  if (unidades === 0) return 'Ninguna línea quedó conforme: cancela la Orden de Salida o corrige el picking'
  if (!bultos || !Number.isInteger(bultos) || bultos < 1 || bultos > MAX_BULTOS_CONFORMIDAD) return 'Registra el número de bultos (cajas master): de 1 a 99'
  return null
}

export interface ReemplazoVista { posicionId: string; posicion: string; loteId: string; lote: string; vence: string | null; disponible: number; motivo: 'MISMO_LOTE_OTRA_UBICACION' | 'SIGUIENTE_FEFO' }
export const ETIQUETA_REEMPLAZO: Record<ReemplazoVista['motivo'], string> = { MISMO_LOTE_OTRA_UBICACION: 'El mismo lote, en otra ubicación', SIGUIENTE_FEFO: 'El siguiente lote por vencimiento' }

// ── Reglas puras de la pantalla ───────────────────────────────────────────────────────────────────────────────────
export const avancePicking = (o: Pick<OrdenPickingResumen, 'pickeadas' | 'lineas'>) => (o.lineas === 0 ? 0 : Math.round((o.pickeadas / o.lineas) * 100))

/** Lo que sigue por hacer en una orden, para la cola de picking. */
export function siguientePaso(l: Pick<LineaPickingVista, 'picking'>[]): 'PICKEAR' | 'RESOLVER' | 'LISTA' {
  if (l.some((x) => x.picking === 'DISCREPANCIA')) return 'RESOLVER'
  return l.some((x) => x.picking === 'PENDIENTE') ? 'PICKEAR' : 'LISTA'
}

/** `desde`/`hasta` (AAAA-MM-DD, inclusive): el día en que se creó la orden. */
export function filtrarSalidas(salidas: readonly SalidaResumen[], f: { q: string; etapa?: '' | EtapaSalida; estado?: '' | EstadoOrden; soloPreGuia?: boolean; desde?: string; hasta?: string }): SalidaResumen[] {
  const q = normalizar(f.q.trim())
  return salidas.filter((s) => (!f.desde || s.fecha >= f.desde) && (!f.hasta || s.fecha <= f.hasta) && (!f.soloPreGuia || (!!s.preGuia && !s.guia)) && (!f.etapa || s.etapa === f.etapa) && (!f.estado || estadoDeOrden(s) === f.estado) && (!q || q.split(/\s+/).every((t) => normalizar(`${s.numero} ${s.pedidoNumero ?? ''} ${s.cliente ?? ''} ${s.rutaNumero ?? ''} ${s.ordenNumero ?? ''} ${s.guia ?? ''} ${s.preGuia ?? ''}`).includes(t))))
}

/** ¿Quién puede dar la conformidad de la orden? Otra persona, no quien hizo el picking (espejo de la base). Sin picker indicado todavía no hay conformidad. */
export function motivoNoPuedeConformar(roles: readonly Rol[], personaId: string, pickerId?: string, ordenSinPicker = false, tomada?: { por?: string; nombre?: string }): string | null {
  if (!puedeDarConformidad(roles)) return 'No tienes permiso para dar la conformidad'
  if (ordenSinPicker) return 'Antes de la conformidad se indica quién hizo el picking'
  if (pickerId && pickerId === personaId) return 'La conformidad la da otra persona, no quien hizo el picking'
  if (tomada?.por && tomada.por !== personaId) return `La tomó ${tomada.nombre ?? 'otra persona'} para la conformidad: si hace falta, que la suelte o el Jefe`
  return null
}

/** 0060: «Tomar para conformidad». Libre = nadie la tomó (cualquiera con permiso, que no haya picado, puede darla o tomarla); mía; de otra persona (bloqueada para los demás). */
export type TomaConformidad = 'LIBRE' | 'MIA' | 'DE_OTRA'
export const tomaDeConformidad = (o: Pick<OrdenPickingResumen, 'conformidadTomadaPor'>, personaId: string): TomaConformidad => (!o.conformidadTomadaPor ? 'LIBRE' : o.conformidadTomadaPor === personaId ? 'MIA' : 'DE_OTRA')
/** Por qué esta persona no puede tomar la orden (vacío = puede). */
export function motivoNoPuedeTomar(roles: readonly Rol[], personaId: string, o: Pick<OrdenPickingResumen, 'pickerId' | 'conformidadTomadaPor' | 'conformidadTomadaNombre'>): string | null {
  if (!puedeDarConformidad(roles)) return 'No tienes permiso para dar la conformidad'
  if (o.pickerId && o.pickerId === personaId) return 'La conformidad la da otra persona, no quien hizo el picking'
  if (o.conformidadTomadaPor && o.conformidadTomadaPor !== personaId) return `La tomó ${o.conformidadTomadaNombre ?? 'otra persona'}: pídele que la suelte (o avisa al Jefe si no está)`
  return null
}
/** La suelta quien la tomó; un Jefe (quien prepara salidas) también, si alguien la dejó tomada y no está. El Jefe no la asigna. */
export const puedeSoltarConformidadAjena = (roles: readonly Rol[]) => puede(roles, 'preparar_salidas')

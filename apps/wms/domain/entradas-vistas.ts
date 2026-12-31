// Formas de datos que las pantallas de Entradas y Calidad leen. Las producen los dos
// adaptadores (demo y Supabase); no tienen lógica.

import type { AjusteFechaVista } from './ajustes-fecha'
import type {
  CambioEntrada, Checklist, DatosOrganoleptica, DestinatarioAlerta, Decision, DestinoSugerido, EstadoActa, EstadoLineaSolicitud, EstadoRegistroCompras,
  EstadoSolicitud, PasoSolicitud, RolFirma, TipoAlerta, TipoDocumentoExpediente, TipoIngreso, VerificacionLinea,
} from './entradas'
import type { Estado } from './tipos'
import type { RegimenMuestreo } from './muestreo'
import type { DictamenClienteVista, ObservacionVista } from './liberacion'
import type { MotivoRetorno } from './retornos'

/** Una orden de compra de Compras (solo lectura) con sus líneas, desde la que se prepara una solicitud. */
export interface OcPendiente {
  ocId: string
  codigo: string
  proveedorNombre: string
  proveedorRuc: string
  estado?: string
  /** Fecha de emisión de la OC en Compras (AAAA-MM-DD); ayuda a encontrar la OC que se quiere recepcionar. */
  fechaEmision?: string
  fechaEntrega?: string
  /** `saldo` = saldo pendiente (0070): pedido − recibido (Compras o WMS, lo mayor) − comprometido en solicitudes abiertas del WMS. */
  items: { ocItemId: string; productoId: string; codigo: string; descripcion: string; pedida: number; recibida: number; saldo: number; facturada: number; recibidaWms?: number; comprometidaWms?: number }[]
}

export interface LineaSolicitudVista {
  id: string
  ocItemId?: string
  productoId: string
  codigo: string
  descripcion: string
  registroSanitario?: string
  rsVence?: string
  lote: string
  vence: string
  venceTexto?: string
  /** Piloto F: avisos de vencimiento (proveedor «solo mes y año», vida útil corta). */
  avisosVencimiento?: import('./vencimiento').AvisoVencimiento[]
  /** Lo que pedía la OC y su saldo cuando se preparó la solicitud. */
  ocPedida?: number
  ocSaldo?: number
  /** Lo que Compras tiene facturado hoy de esta línea de OC (solo lectura). */
  ocFacturada?: number
  /** Lo que Compras ya tenía recibido cuando se preparó la solicitud (base para la conciliación). */
  comprasRecibidaAntes?: number
  /** Lo anunciado al autorizar (inmutable). */
  inicial?: number
  /** Solicitud final (la vigente). 0 = ya no llega. */
  cantidad: number
  estadoLinea: EstadoLineaSolicitud
  /** null mientras no hay recepción física. */
  verificacion: VerificacionLinea | null
  posicionId?: string
  posicionCodigo?: string
  /** Lo físico confirmado (solo con el ingreso confirmado). */
  fisica?: number
  /** 0070: la línea se quitó de esta solicitud (motivo estructurado; la OC no cambia y su saldo queda para otra solicitud). */
  retiro?: import('./recepcion').QuitarLinea
  /** 0070: unidades de esta línea que esperan en Recepción (estado Cuarentena) y desde cuándo. */
  enRecepcion?: { posicionCodigo: string; cantidad: number; desde?: string }
}

export interface CambioVista {
  id: string
  lineaId?: string
  version: number
  campo: string
  antes?: string
  despues?: string
  motivo?: string
  usuario: string
  ts: string
  /** "Dapagliflozina 10 mg · lote L24071" para los cambios de línea. */
  etiqueta?: string
}

/** "Cantidad física confirmada": lo que Contabilidad/Compras debe copiar a mano a la recepción de la OC. */
export interface BloqueFisico {
  ocItemId: string
  productoId: string
  descripcion: string
  ocCodigo: string
  fisica: number
  /** Cuánto mostraba Compras antes y cuánto debería mostrar ahora. */
  base: number
  esperado: number
  registrado?: number
  estado: EstadoRegistroCompras
}

export interface RecepcionVista {
  id: string
  confirmado: boolean
  confirmadoEn?: string
  facturaNumero?: string
  temperaturaC?: number
  alertaTemperatura: boolean
  bultos?: number
  paletas?: number
  placa?: string
  marcaVehiculo?: string
  tipoConteo?: 'MUESTREO' | 'TOTAL' | 'OTROS'
  horaInicio?: string
  horaFin?: string
  verificaciones: Record<string, boolean>
  observaciones?: string
  /** 0070: posición de Cuarentena prevista (adonde pasa el stock de Recepción al emitirse el acta). */
  posicionCuarentenaId?: string
  posicionCuarentenaCodigo?: string
}

export interface FirmaVista {
  rol: RolFirma
  nombre: string
  dni?: string
  placa?: string
  /** PNG en data URL: solo las firmas viejas, que guardaban la imagen dentro de la fila. */
  imagen?: string
  /** Piloto C: referencia de la firma dibujada en el Storage (solo el transportista) y su huella SHA-256. */
  imagenRef?: string
  imagenHash?: string
  /** Quién capturó la firma (el usuario que atendía al transportista); `nombre` es quién firmó. */
  capturadoPor?: string
  firmadoEn: string
  /** 0081: si la fecha y hora de la firma se corrigió, la original (lo firmado no cambia). */
  firmadoEnOriginal?: string
  hash: string
}

export interface ContenidoActaRecepcion {
  numero: string
  solicitud?: { numero: string; version: number }
  ingreso: {
    tipo: TipoIngreso
    propietario: string
    contraparteNombre?: string
    contraparteRuc?: string
    ocCodigo?: string
    guiaNumero?: string
    facturaNumero?: string
    docOriginalTipo?: string
    docOriginalNumero?: string
    motivo?: string
    temperaturaC?: number
    bultos?: number
    paletas?: number
    placa?: string
    marcaVehiculo?: string
    tipoConteo?: string
    horaInicio?: string
    horaFin?: string
    observaciones?: string
    verificaciones: Record<string, boolean>
  }
  lineas: {
    codigo: string
    descripcion: string
    registroSanitario?: string
    cantidadEstablecida: number
    cantidadRecibida: number
    lotes: { lote: string; vence: string; venceTexto?: string; cantidad: number; cantidadInicial?: number; posicion: string }[]
  }[]
}

export interface ActaRecepcionVista {
  id: string
  numero: string
  estado: EstadoActa
  hash: string
  generadaEn: string
  firmadaEn?: string
  reemplazaA?: string
  reemplazaANumero?: string
  reemplazadaPorNumero?: string
  anuladaEn?: string
  motivoAnulacion?: string
  contenido: ContenidoActaRecepcion
  firmas: FirmaVista[]
  faltan: RolFirma[]
  /** 0081: correcciones de fecha y hora hechas después de firmar (se muestran con `actaRecepcionConAjustes`). */
  ajustesFecha?: AjusteFechaVista[]
  /** 0081: la fecha corregida del acta (la pone `actaRecepcionConAjustes`). */
  fechaActa?: string
}

export interface VersionSolicitud {
  version: number
  motivo?: string
  editadoPor: string
  editadoEn: string
  datos: Record<string, unknown>
}

export interface AlertaVista {
  id: string
  tipo: TipoAlerta
  destinatario: DestinatarioAlerta
  mensaje: string
  estado: 'ABIERTA' | 'ATENDIDA'
  creadaEn: string
  atendidaPor?: string
  atendidaEn?: string
  nota?: string
  /** La solicitud a la que se refiere (la pantalla /entradas/[id]). */
  solicitudId?: string
  productoId?: string
  /** Para llevar al mapa (búsqueda por lote). */
  loteCodigo?: string
}

export interface OrganolepticaVista {
  id: string
  numero: string
  /** Piloto F3: versión del formato LS-FR.55.02 con la que nació el acta (visible en pantalla y PDF). */
  formatoVersion?: number
  /** Piloto F3: el producto está marcado «sin material de envase» (lo marca Dirección Técnica). */
  sinMaterialEnvase?: boolean
  /** Piloto F3: con esta versión del formato y este producto, el punto «Material del envase» no se muestra. */
  materialEnvaseOculto?: boolean
  /** PIL-8: el producto tiene completos sus datos regulatorios (si no, está pendiente de Dirección Técnica y no se aprueban sus lotes). */
  productoCompleto?: boolean
  /** Lo que escribió la persona si el vencimiento era solo mes y año («06/2028»). */
  venceTexto?: string
  estado: 'BORRADOR' | 'PENDIENTE_DT' | 'FIRMADA'
  solicitudId: string
  solicitudNumero: string
  ingresoTipo: TipoIngreso
  ingresoLoteId: string
  productoId: string
  productoCodigo: string
  producto: string
  principioActivo?: string
  registroSanitario?: string
  rsVence?: string
  fabricante?: string
  formaPresentacion?: string
  lote: string
  vence: string
  propietario: string
  cantidadLote: number
  cantidadMuestra: number
  /** Cómo se calculó la muestra (LS-TB.02.02, OS-5): el régimen, la tabla y la razón. */
  regimenMuestreo?: RegimenMuestreo
  tablaMuestreo?: string
  referencia?: string
  /** 0071: la OC de la solicitud (va en su propio campo del acta, no en «N.° de guía/DAM»). */
  ocCodigo?: string
  /** 0071: la guía del proveedor que trae la solicitud (o el ingreso). */
  guiaProveedor?: string
  /** 0071: N.° de guía/DAM escrito en el acta (si la solicitud no lo traía; p. ej. la DAM de una importación). */
  guiaDam?: string
  /** 0071: el proveedor de la OC (o la contraparte de la solicitud: quien devuelve, en una devolución). */
  proveedor?: string
  /** 0071: el destino que decidió Dirección Técnica al firmar (Sandra propone `datos.destinoSugerido`). */
  destinoFinal?: DestinoSugerido
  /** 0071: datos de la ficha que faltan y bloquean aprobar (según el parámetro `ficha_campos_obligatorios`). */
  faltanFicha?: string[]
  /** 0094: con `false`, el registro sanitario vencido o sin cargar avisa pero no impide aprobar. */
  rsBloquea?: boolean
  /** El producto es de un cliente de almacenamiento: lo libera el DT del cliente (LS-POE.04.05), no Dirección Técnica de Logissa. */
  esDeCliente?: boolean
  /** Unidades de este lote que siguen esperando decisión. */
  pendienteDecision?: number
  /** Observación reversible vigente (el producto sigue en Cuarentena hasta la disposición final) y sus anteriores. */
  observaciones?: ObservacionVista[]
  /** Dictámenes del DT del cliente registrados para esta acta (solo productos de clientes). */
  dictamenes?: DictamenClienteVista[]
  datos: DatosOrganoleptica
  decision?: Decision
  decididoPor?: string
  decididoEn?: string
  /** La firma dibujada de Dirección Técnica con la que se firmó el acta (referencia en el Storage y su huella): va en «Vº Bº Director Técnico». */
  /** 0081: correcciones de la fecha y hora de la firma de DT; `decididoEnOriginal` la guarda si se corrigió. */
  ajustesFecha?: AjusteFechaVista[]
  decididoEnOriginal?: string
  firmaDt?: { imagenRef?: string; imagenHash?: string }
  observacionDt?: string
  hash?: string
  actaRecepcion?: string
  creadaEn: string
}

export interface DocumentoExpediente {
  id: string
  tipo: TipoDocumentoExpediente | string
  descripcion: string
  agregadoEn: string
  referenciaTipo?: string
  referenciaId?: string
}

export interface FaltanteExpediente {
  id: string
  tipo: string
  documento: string
  responsable: string
  estado: 'ABIERTO' | 'RESUELTO'
  resueltoEn?: string
  nota?: string
}

export interface ExpedienteVista {
  id: string
  clave: string
  tipo: 'OC' | 'ACTA'
  estado: 'ABIERTO' | 'CERRADO'
  cerradoEn?: string
  documentos: DocumentoExpediente[]
  faltantes: FaltanteExpediente[]
  ingresos: { id: string; numero: string; tipo: TipoIngreso; actaNumero?: string; unidades: number; confirmadoEn?: string }[]
}

export interface ResumenExpediente {
  id: string
  clave: string
  tipo: 'OC' | 'ACTA'
  estado: 'ABIERTO' | 'CERRADO'
  faltantesAbiertos: number
  documentos: number
  ingresos: number
}

/** Por qué una recepción «tiene diferencia»: lo que llegó o se declaró no es lo que anunciaba la solicitud (D-35: un lote o vencimiento distinto es un ajuste explícito, no un rechazo). */
export type TipoDiferenciaRecepcion = 'LINEA_NO_ESPERADA' | 'CANTIDAD' | 'LOTE' | 'VENCIMIENTO'
export const ETIQUETA_DIFERENCIA_RECEPCION: Record<TipoDiferenciaRecepcion, string> = {
  LINEA_NO_ESPERADA: 'línea no esperada', CANTIDAD: 'cantidad distinta', LOTE: 'lote distinto', VENCIMIENTO: 'vencimiento distinto',
}

/**
 * Los tipos de diferencia de una solicitud, a partir de sus líneas y del historial de cambios campo a campo:
 * línea no esperada (agregada o con otro estado que «esperada» sin otra explicación), cantidad final distinta de la inicial,
 * y lote o vencimiento distinto al declarado.
 */
export function tiposDeDiferencia(
  lineas: { id: string; estadoLinea: string; inicial?: number | null; cantidad: number }[],
  cambios: { lineaId?: string; campo: string }[],
): TipoDiferenciaRecepcion[] {
  const t = new Set<TipoDiferenciaRecepcion>()
  const ajustada = new Map(lineas.map((l) => [l.id, l.estadoLinea !== 'ESPERADA']))
  const agregadas = new Set(cambios.filter((c) => c.campo === 'línea agregada' && c.lineaId).map((c) => c.lineaId!))
  for (const l of lineas) if (!agregadas.has(l.id) && l.inicial != null && l.inicial !== l.cantidad) t.add('CANTIDAD')
  for (const c of cambios) {
    if (c.campo === 'línea agregada') t.add('LINEA_NO_ESPERADA')
    else if (c.lineaId && !agregadas.has(c.lineaId) && ajustada.get(c.lineaId)) {
      if (c.campo === 'lote') t.add('LOTE'); else if (c.campo === 'vence') t.add('VENCIMIENTO'); else if (c.campo === 'cantidad') t.add('CANTIDAD')
    }
  }
  // Una línea que ya no es la esperada, sin que el historial diga por qué
  if (t.size === 0 && lineas.some((l) => l.estadoLinea !== 'ESPERADA')) t.add('LINEA_NO_ESPERADA')
  return [...t]
}

export interface SolicitudResumen {
  id: string
  numero: string
  tipo: TipoIngreso
  estado: EstadoSolicitud
  paso: PasoSolicitud
  propietario: string
  contraparte?: string
  referencia?: string
  actaNumero?: string
  unidades: number
  productos: number
  fechaPrevista?: string
  creadoEn: string
  alertasAbiertas: number
  /** La solicitud final difiere de la inicial. */
  conDiferencias: boolean
  /** De qué tipo(s) es la diferencia (vacío si no hay). */
  tiposDiferencia: TipoDiferenciaRecepcion[]
  /** Cuándo se confirmó la recepción física. */
  confirmadaEn?: string
  cerradaEn?: string
  /** Cuándo Dirección Técnica aprobó (acta organoléptica firmada con decisión Aprobado): fin de la Cuarentena. */
  aprobadaEn?: string
  /** Solo compras cerradas: peor estado del registro en Compras entre sus líneas. */
  registroCompras?: EstadoRegistroCompras
  /** Los lotes que trae (producto y lote tal como están impresos), para saber cuándo quedó disponible todo lo recibido. */
  lotes?: { productoId: string; lote: string }[]
  /** OS-5: la devolución viene de una Orden de Salida (retorno). */
  retorno?: RetornoDeSalida
  /** 0073: el acta vigente que todavía espera firmas (para «Faltan tus firmas» de Inicio). */
  actaEnFirmas?: { id: string; numero: string; generadaEn: string; firmas: RolFirma[] }
}

/** De qué Orden de Salida vuelve una devolución, con qué guía y por qué. */
export interface RetornoDeSalida {
  salidaId: string
  salidaNumero: string
  motivo: MotivoRetorno
  guiaNumero?: string
}

export interface SolicitudDetalle {
  id: string
  numero: string
  tipo: TipoIngreso
  estado: EstadoSolicitud
  paso: PasoSolicitud
  version: number
  propietarioId: string
  propietario: string
  ocId?: string
  ocCodigo?: string
  contraparteNombre?: string
  contraparteRuc?: string
  guiaNumero?: string
  docOriginalTipo?: 'FACTURA' | 'BOLETA'
  docOriginalNumero?: string
  motivo?: string
  observaciones?: string
  fechaPrevista?: string
  origenCreacion: 'INTERNO' | 'CLIENTE'
  creadoEn: string
  creadoPor?: string
  autorizadoPor?: string
  autorizadoEn?: string
  cerradaEn?: string
  lineas: LineaSolicitudVista[]
  /** Datos propios de la recepción física (existe desde que empieza la recepción). */
  recepcion?: RecepcionVista
  /** Historial campo a campo, de lo más reciente a lo más antiguo. */
  cambios: CambioVista[]
  versiones: VersionSolicitud[]
  actas: ActaRecepcionVista[]
  organolepticas: OrganolepticaVista[]
  alertas: AlertaVista[]
  expedienteId?: string
  /** Hay firmas en el acta vigente: los datos y las cantidades ya no se editan. */
  bloqueadoPorFirmas: boolean
  conDiferencias: boolean
  tiposDiferencia: TipoDiferenciaRecepcion[]
  /** Bloque "Cantidad física confirmada" (solo compras con ingreso confirmado). */
  cantidadFisica: BloqueFisico[]
  /** Estado de inventario con el que nacen las unidades de esta solicitud. */
  estadoInicial: Estado
  /** OS-5: si es un retorno de una Orden de Salida. */
  retorno?: RetornoDeSalida
}

export interface PosicionDestino {
  id: string
  codigo: string
  area: string
  ocupadas: number
  /** 0070: otra recepción en curso ya la tiene como Cuarentena prevista. */
  prevista?: boolean
}

export interface ColaDT {
  /** Llenas y enviadas: esperan la decisión de Dirección Técnica. */
  organolepticas: OrganolepticaVista[]
  /** Todavía sin llenar (las llena Sandra). */
  borradores: OrganolepticaVista[]
  /** Ya decididas (las más recientes). */
  decididas: OrganolepticaVista[]
  alertas: AlertaVista[]
}

/** Solo lo propio de la recepción física. La guía, el proveedor o el cliente y lo demás de la solicitud se cambian con un ajuste. */
export interface DatosEdicionRecepcion {
  temperaturaC?: number | null
  bultos?: number | null
  paletas?: number | null
  placa?: string
  marcaVehiculo?: string
  tipoConteo?: 'MUESTREO' | 'TOTAL' | 'OTROS' | ''
  horaInicio?: string
  horaFin?: string
  verificaciones?: Record<string, boolean>
  observaciones?: string
  facturaNumero?: string
}

/** Qué encontró quien verifica una línea. */
export interface DatosVerificacion {
  coincide: boolean
  /** Solo cuando hay una diferencia. */
  cantidad?: number
  lote?: string
  vence?: string
  venceTexto?: string
  motivo?: string
  posicionId?: string
}

export type { CambioEntrada }

export interface DatosOrganolepticaGuardar {
  certAnalisis?: boolean | null
  checklist?: Checklist
  observacion?: string
  destinoSugerido?: 'APROBADO' | 'DEVOLUCION' | 'BAJA' | null
  conclusion?: 'CONFORME' | 'NO_CONFORME' | null
  /** 0071: N.° de guía/DAM escrito en el acta cuando la solicitud no lo trae (vacío = quitarlo). */
  guiaDam?: string
}

export interface FirmaEntrada {
  rol: RolFirma
  /** Transportista. */
  nombre?: string
  dni?: string
  placa?: string
  imagen?: string
}

export const ESTADO_UNIDADES: Estado[] = ['CUARENTENA', 'DEVOLUCIONES', 'APROBADO', 'BAJAS_RECHAZADOS']

/**
 * 0075: ¿se puede corregir la solicitud? Hasta que el acta se emite, siempre («libre»; si el acta en borrador tiene firmas, se reinician).
 * Con el acta emitida, no. Tras anularla, sí («tras-anular»: también quitar o agregar líneas), salvo en una devolución o si
 * Dirección Técnica ya decidió algún lote.
 */
export function solicitudCorregible(s: Pick<SolicitudDetalle, 'estado' | 'tipo' | 'actas' | 'organolepticas'>): 'libre' | 'tras-anular' | null {
  if (s.estado === 'ANULADA') return null
  if (s.actas.some((a) => a.estado === 'FIRMADA')) return null
  if (s.estado !== 'CERRADA') return 'libre'
  if (s.tipo === 'DEVOLUCION' || !s.actas.some((a) => a.estado === 'ANULADA') || s.organolepticas.some((o) => o.decision)) return null
  return 'tras-anular'
}

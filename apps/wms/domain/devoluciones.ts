// Devoluciones (DEV-01, versión mínima; decisión de Sebas del 11-dic-2026, cierra «devoluciones en espera»). Todo lo de aquí es puro: la matriz de
// aprobación, el camino del caso («Dónde va y qué sigue»), la factura de origen, la tarea de baja de guía, los hitos de Green, la alerta de nota
// demorada, el formato LS-POE.57.01 (paginado) y el reporte. La base (0086) repite las reglas que protegen datos: estado, segunda persona, cantidades.
//
// Lo que se reutiliza de OS-5 (no se cambia): lo devuelto entra como solicitud tipo DEVOLUCIÓN (crear_retorno), se ubica en el Área de Devoluciones con
// estado Devoluciones (D-31, no picable), y Calidad sigue igual (acta organoléptica al 100 % de Sandra, firma de Katia, «Mover a su ubicación definitiva»).
import { hoyEnLima } from './fechas'
import { puede } from './permisos'
import type { Rol } from './tipos'

export type OrigenCaso = 'RECHAZO_ENTREGA' | 'RECOJO_POSTERIOR'
export type Ambito = 'LIMA' | 'PROVINCIA'
/** Canje no es motivo: es resolución (y siempre es excepción). */
export type Resolucion = 'NOTA_CREDITO' | 'CANJE'
export type EstadoCaso = 'ESPERANDO_CLIENTE' | 'POR_APROBAR' | 'APROBADO' | 'RECHAZADO' | 'CONTADO' | 'VERIFICADO' | 'CERRADO'
export type EstadoExterior = 'BUEN_ESTADO' | 'EMPAQUE_DANADO' | 'PRODUCTO_DANADO'
export type CodigoMotivo = 'ERROR_DESPACHO' | 'ERROR_PEDIDO' | 'DETERIORADO' | 'DEFECTO_CALIDAD' | 'PROXIMO_VENCIMIENTO' | 'VENCIDO' | 'OTROS' | 'NO_ENTREGADO'
export type HitoGreen = 'SOLICITUD' | 'RECOJO' | 'LLEGADA_AGENCIA_LIMA' | 'ENTREGA_LURIN'
export type TipoAviso = 'CASO_NUEVO' | 'POR_APROBAR' | 'APROBADO' | 'EXCEPCION_EN_RUTA' | 'CONTEO_VERIFICADO' | 'NOTA_DEMORADA' | 'CLIENTE_ENVIO' | 'RECHAZO_EN_RUTA' | 'RECHAZO_DESHECHO' | 'CONTEO_CAMBIO' | 'INGRESO_A_MANO' | 'REPROGRAMAR'
export type DestinoAviso = 'gestor_devoluciones' | 'aprobador_devoluciones' | 'facturacion'

export const ETIQUETA_ORIGEN: Record<OrigenCaso, string> = { RECHAZO_ENTREGA: 'Rechazo en la entrega', RECOJO_POSTERIOR: 'Recojo posterior' }
export const ETIQUETA_AMBITO: Record<Ambito, string> = { LIMA: 'Lima', PROVINCIA: 'Provincia' }
export const ETIQUETA_RESOLUCION: Record<Resolucion, string> = { NOTA_CREDITO: 'Nota de crédito', CANJE: 'Cambio mano a mano' }
export const ETIQUETA_ESTADO_CASO: Record<EstadoCaso, string> = {
  ESPERANDO_CLIENTE: 'Esperando al cliente', POR_APROBAR: 'Por aprobar', APROBADO: 'Aprobado', RECHAZADO: 'Rechazado',
  CONTADO: 'Contado, por verificar', VERIFICADO: 'Conteo verificado', CERRADO: 'Cerrado',
}
export const ETIQUETA_ESTADO_EXTERIOR: Record<EstadoExterior, string> = { BUEN_ESTADO: 'Buen estado', EMPAQUE_DANADO: 'Empaque dañado', PRODUCTO_DANADO: 'Producto dañado' }
export const ETIQUETA_HITO_GREEN: Record<HitoGreen, string> = {
  SOLICITUD: 'Solicitud a Green', RECOJO: 'Recojo en el cliente', LLEGADA_AGENCIA_LIMA: 'Llegada a la agencia de Lima', ENTREGA_LURIN: 'Entrega en Lurín',
}
export const HITOS_GREEN: readonly HitoGreen[] = ['SOLICITUD', 'RECOJO', 'LLEGADA_AGENCIA_LIMA', 'ENTREGA_LURIN']
export const ESTADOS_CASO: readonly EstadoCaso[] = ['ESPERANDO_CLIENTE', 'POR_APROBAR', 'APROBADO', 'RECHAZADO', 'CONTADO', 'VERIFICADO', 'CERRADO']

// ── Motivos (lista cerrada editable: vive en wms.devolucion_motivos; esta es la de fábrica) ──────────────────────────────────────────────────────────

export interface MotivoDevolucion {
  codigo: CodigoMotivo
  nombre: string
  /** El número de la leyenda del LS-POE.57.01 (1 a 6). */
  codigoFormato: 1 | 2 | 3 | 4 | 5 | 6
  /** «Otros» obliga a escribir el texto. */
  requiereTexto: boolean
  /** La matriz puede aprobarlo sola (Vencido y Otros, nunca). */
  permiteAutomatica: boolean
  /** Error de despacho y Deteriorado solo se aprueban solos si el origen es el rechazo en la entrega. */
  soloRechazoEntrega: boolean
  activo: boolean
}

export const MOTIVOS_DE_FABRICA: readonly MotivoDevolucion[] = [
  { codigo: 'ERROR_DESPACHO', nombre: 'Error de despacho', codigoFormato: 1, requiereTexto: false, permiteAutomatica: true, soloRechazoEntrega: true, activo: true },
  { codigo: 'PROXIMO_VENCIMIENTO', nombre: 'Próximo vencimiento', codigoFormato: 2, requiereTexto: false, permiteAutomatica: true, soloRechazoEntrega: false, activo: true },
  { codigo: 'DETERIORADO', nombre: 'Producto deteriorado', codigoFormato: 3, requiereTexto: false, permiteAutomatica: true, soloRechazoEntrega: true, activo: true },
  { codigo: 'DEFECTO_CALIDAD', nombre: 'Defectos de calidad', codigoFormato: 4, requiereTexto: false, permiteAutomatica: true, soloRechazoEntrega: false, activo: true },
  { codigo: 'ERROR_PEDIDO', nombre: 'Error de pedido', codigoFormato: 5, requiereTexto: false, permiteAutomatica: true, soloRechazoEntrega: false, activo: true },
  // «Vencido» no está en la leyenda del formato: se imprime como 6 Otros (vencido) hasta que Katia lo apruebe (D-218).
  { codigo: 'VENCIDO', nombre: 'Vencido', codigoFormato: 6, requiereTexto: false, permiteAutomatica: false, soloRechazoEntrega: false, activo: true },
  { codigo: 'OTROS', nombre: 'Otros', codigoFormato: 6, requiereTexto: true, permiteAutomatica: false, soloRechazoEntrega: false, activo: true },
  // 0092: «No se pudo entregar» (volvió en el camión sin llegar a manos del cliente)
  { codigo: 'NO_ENTREGADO', nombre: 'No se pudo entregar', codigoFormato: 6, requiereTexto: false, permiteAutomatica: true, soloRechazoEntrega: true, activo: true },
]
export const LEYENDA_FORMATO: readonly string[] = ['1 Error de despacho', '2 Vencimiento próximo', '3 Producto deteriorado', '4 Defectos de calidad', '5 Error de pedido', '6 Otros (especificar)']

export const motivoPorCodigo = (codigo: string, motivos: readonly MotivoDevolucion[] = MOTIVOS_DE_FABRICA) => motivos.find((m) => m.codigo === codigo)

/** Cómo va un motivo en la columna «Motivo» del LS-POE.57.01: su número de la leyenda; Vencido como «6 Otros (vencido)». */
export function motivoEnFormato(codigo: string, texto?: string | null, motivos: readonly MotivoDevolucion[] = MOTIVOS_DE_FABRICA): string {
  const m = motivoPorCodigo(codigo, motivos)
  if (!m) return ''
  if (m.codigo === 'VENCIDO') return '6 Otros (vencido)'
  if (m.codigoFormato === 6) return texto?.trim() ? `6 Otros (${texto.trim()})` : '6 Otros'
  return String(m.codigoFormato)
}

// ── Parámetros (wms.parametros; todos editables) ─────────────────────────────────────────────────────────────────────────────────────────────────────

export interface ParametrosDevolucion {
  /** Próximo vencimiento: se aprueba solo si faltan al menos estos días al vencimiento. */
  diasMinimosVencimiento: number
  /** Más horas que estas desde la entrega: alerta «Fuera de 72 h» y va a excepción (no rechaza sola). */
  horasPlazo: number
  /** Nota demorada: días hábiles desde el conteo verificado. */
  diasAlertaNc: number
  /** Vigencia del enlace de provincia. */
  diasVigenciaEnlace: number
  correoDevoluciones: string
  /** Código del documento del formato: por confirmar con Katia (el encabezado mezcla LS-POE.13.05 y LS-POE.57.01). */
  codigoPoeFormato: string
  codigoFormato: string
  vigenciaFormato: string
}
export const PARAMETROS_DE_FABRICA: ParametrosDevolucion = {
  diasMinimosVencimiento: 90, horasPlazo: 72, diasAlertaNc: 2, diasVigenciaEnlace: 7, correoDevoluciones: 'devoluciones@logisalud.com',
  codigoPoeFormato: 'LS-POE.13.05', codigoFormato: 'LS-POE.57.01', vigenciaFormato: 'Desde 01.09.2026 hasta 01.09.2028',
}

// ── El caso ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface LineaCaso {
  id: string
  productoId?: string
  productoCodigo: string
  producto: string
  lote: string
  /** YYYY-MM-DD. */
  vence?: string | null
  /** Lo que salió en la guía de origen (sin guía: desconocido). */
  despachada?: number | null
  /** Rechazo en la entrega: lo que el cliente se quedó. */
  aceptada?: number | null
  aDevolver: number
  recibida?: number | null
  estadoExterior?: EstadoExterior | null
  guia?: string | null
  factura?: string | null
  motivo: CodigoMotivo | string
  motivoTexto?: string | null
}

export interface ReglaAplicada { regla: string; cumple: boolean; detalle: string }
export interface Evaluacion {
  resultado: 'AUTOMATICA' | 'EXCEPCION'
  reglas: ReglaAplicada[]
  fuera72h: boolean
  /** Con qué parámetros se decidió (la decisión guarda qué regla aplicó). */
  parametros: Pick<ParametrosDevolucion, 'diasMinimosVencimiento' | 'horasPlazo'>
}

export interface FacturaOrigen {
  numero: string
  /** WMS: la emitió el WMS (la nota sale de aquí por la API). EXTERNA: la emitió el panel de Nubefact (solo se registra la nota). */
  origen: 'WMS' | 'EXTERNA'
  comprobanteId?: string
  /** De dónde salió: de la guía, sugerida (Arlette la confirmó) o escrita a mano. */
  fuente: 'GUIA' | 'SUGERIDA' | 'MANUAL'
}

export interface NotaRegistrada {
  numero: string
  fecha: string
  /** Cuándo se le envió al cliente (sin esto, la nota no cierra lo comercial). */
  enviadaEn?: string | null
  origen: 'WMS' | 'REGISTRADA'
  comprobanteId?: string
}

export interface TareaCaso { id: string; tipo: 'BAJA_GUIA'; creadaEn: string; cerradaEn?: string | null; fechaBaja?: string | null; cerradaPor?: string | null }
export interface HitoGreenRegistrado { hito: HitoGreen; fecha: string; ticket: string; por?: string }
export interface EventoCaso { tipo: string; en: string; por?: string; detalle?: string }
export interface Persona { id?: string; nombre: string }

export interface CasoDevolucion {
  id: string
  numero: string
  origen: OrigenCaso
  estado: EstadoCaso
  ambito: Ambito
  cliente: { ruc: string; nombre: string; direccion?: string }
  vendedor?: string
  propietarioId?: string
  salidaId?: string
  salidaNumero?: string
  pedidoNumero?: string
  guia?: string
  factura?: FacturaOrigen
  resolucion: Resolucion
  contacto?: { nombre?: string; cargo?: string; celular?: string; correo?: string }
  recojo?: { direccion?: string; distrito?: string; provincia?: string; referencia?: string }
  /** Cuándo se entregó el pedido (para las 72 h). */
  entregadoEn?: string | null
  creadoEn: string
  creadoPor?: Persona
  lineas: LineaCaso[]
  evaluacion?: Evaluacion
  decision?: { resultado: 'AUTOMATICA' | 'EXCEPCION_APROBADA' | 'RECHAZADA'; por?: Persona; en: string; motivo?: string; enRuta?: boolean }
  recojoProgramado?: { fecha: string; por?: Persona } | null
  retiradoEn?: string | null
  conteo?: { por: Persona; en: string } | null
  verificacion?: { por: Persona; en: string } | null
  solicitudId?: string
  solicitudNumero?: string
  /** 0092: el estado de la solicitud de ingreso del caso (BORRADOR, ENVIADA, PROGRAMADA, EN_RECEPCION, CERRADA, ANULADA). */
  solicitudEstado?: string
  /** 0092: el caso aprobado no pudo crear su solicitud (falta la factura o boleta de origen): el porqué. */
  ingresoAMano?: string | null
  /** 0092: el cliente sí lo quiere otro día (al emitir la nota se avisa para que el vendedor lo ingrese de nuevo). */
  reprogramar?: boolean
  nota?: NotaRegistrada | null
  canje?: { recogido: string; entregado: string; documento: string; en: string } | null
  cierreComercial?: { tipo: 'NOTA' | 'EXCEPCIONAL' | 'CANJE'; en: string; detalle?: string } | null
  cierreSanitario?: { en: string; detalle?: string } | null
  hitosGreen: HitoGreenRegistrado[]
  tareas: TareaCaso[]
  eventos: EventoCaso[]
  enlace?: { venceEn: string; usado: boolean } | null
  fotoFormato?: string | null
  observaciones?: string
  ejemplo?: boolean
}

export const totalADevolver = (c: Pick<CasoDevolucion, 'lineas'>) => c.lineas.reduce((t, l) => t + l.aDevolver, 0)

// ── Matriz de aprobación ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

const DIA_MS = 86_400_000
const diasEntre = (desde: string, hasta: string) => Math.floor((Date.parse(`${hasta.slice(0, 10)}T00:00:00Z`) - Date.parse(`${desde.slice(0, 10)}T00:00:00Z`)) / DIA_MS)

/**
 * Aprueba sola si: el motivo lo permite (no Vencido, no Otros) y la resolución no es Canje; la guía de origen está identificada; ninguna línea devuelve más
 * de lo despachado; Error de despacho y Deteriorado solo con origen «rechazo en la entrega»; Próximo vencimiento solo con 90 días o más al vencimiento.
 * Más de 72 h desde la entrega: alerta «Fuera de 72 h» y excepción (nunca rechaza sola). Todo lo demás es excepción.
 */
export function evaluarMatriz(
  c: Pick<CasoDevolucion, 'origen' | 'resolucion' | 'guia' | 'lineas' | 'entregadoEn'>,
  ahora: string,
  p: Pick<ParametrosDevolucion, 'diasMinimosVencimiento' | 'horasPlazo'> = PARAMETROS_DE_FABRICA,
  motivos: readonly MotivoDevolucion[] = MOTIVOS_DE_FABRICA,
): Evaluacion {
  const reglas: ReglaAplicada[] = []
  reglas.push({ regla: 'RESOLUCION', cumple: c.resolucion !== 'CANJE', detalle: c.resolucion === 'CANJE' ? 'El canje siempre es excepción.' : 'Resolución: nota de crédito.' })
  reglas.push({ regla: 'GUIA_ORIGEN', cumple: !!c.guia?.trim(), detalle: c.guia?.trim() ? `Guía de origen ${c.guia}.` : 'Sin guía de origen identificada.' })
  for (const l of c.lineas.filter((x) => x.aDevolver > 0)) {
    const m = motivoPorCodigo(l.motivo, motivos)
    const nombre = `${l.producto} (lote ${l.lote})`
    reglas.push({ regla: 'MOTIVO', cumple: !!m?.permiteAutomatica, detalle: `${nombre}: ${m?.nombre ?? 'motivo desconocido'}${m?.permiteAutomatica ? '' : ', siempre es excepción'}.` })
    const tope = l.despachada
    reglas.push({ regla: 'CANTIDAD', cumple: tope != null && l.aDevolver <= tope, detalle: tope == null ? `${nombre}: no se sabe cuánto se despachó.` : `${nombre}: devuelve ${l.aDevolver} de ${tope} despachadas.` })
    if (m?.soloRechazoEntrega) reglas.push({ regla: 'SOLO_RECHAZO_ENTREGA', cumple: c.origen === 'RECHAZO_ENTREGA', detalle: `${nombre}: ${m.nombre} se aprueba solo en el rechazo en la entrega.` })
    if (m?.codigo === 'PROXIMO_VENCIMIENTO') {
      const dias = l.vence ? diasEntre(ahora, l.vence) : null
      reglas.push({ regla: 'DIAS_VENCIMIENTO', cumple: dias != null && dias >= p.diasMinimosVencimiento,
        detalle: dias == null ? `${nombre}: sin fecha de vencimiento.` : `${nombre}: faltan ${dias} días al vencimiento (mínimo ${p.diasMinimosVencimiento}).` })
    }
  }
  const horas = c.entregadoEn ? (Date.parse(ahora) - Date.parse(c.entregadoEn)) / 3_600_000 : 0
  const fuera72h = c.origen === 'RECOJO_POSTERIOR' && !!c.entregadoEn && horas > p.horasPlazo
  reglas.push({ regla: 'PLAZO', cumple: !fuera72h, detalle: fuera72h ? `Fuera de ${p.horasPlazo} h: pasaron ${Math.floor(horas)} h desde la entrega.` : `Dentro de ${p.horasPlazo} h.` })
  return { resultado: reglas.every((r) => r.cumple) ? 'AUTOMATICA' : 'EXCEPCION', reglas, fuera72h, parametros: { diasMinimosVencimiento: p.diasMinimosVencimiento, horasPlazo: p.horasPlazo } }
}

// ── Validación del caso nuevo ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface EntradaCaso {
  origen: OrigenCaso
  ambito: Ambito
  resolucion: Resolucion
  cliente: { ruc: string; nombre: string; direccion?: string }
  vendedor?: string
  salidaId?: string
  guia?: string
  factura?: FacturaOrigen
  entregadoEn?: string | null
  contacto?: CasoDevolucion['contacto']
  recojo?: CasoDevolucion['recojo']
  observaciones?: string
  /** Rechazo en la entrega: la foto del formato firmado. */
  fotoFormato?: string | null
  lineas: Omit<LineaCaso, 'id' | 'recibida' | 'estadoExterior'>[]
  /** El cliente llena las líneas desde el enlace (provincia): el caso nace esperando al cliente. */
  esperarCliente?: boolean
  /** 0092: el cliente sí lo quiere otro día. */
  reprogramar?: boolean
}

export function validarCaso(e: EntradaCaso, motivos: readonly MotivoDevolucion[] = MOTIVOS_DE_FABRICA): string[] {
  const errores: string[] = []
  if (!/^(10|15|17|20)\d{9}$/.test(e.cliente.ruc.trim())) errores.push('Escribe el RUC del cliente (11 dígitos).')
  if (!e.cliente.nombre.trim()) errores.push('Falta la razón social del cliente.')
  if (e.esperarCliente) return errores
  const conCantidad = e.lineas.filter((l) => l.aDevolver > 0)
  if (conCantidad.length === 0) errores.push('Indica cuánto se devuelve de al menos un producto.')
  for (const l of conCantidad) {
    const n = `${l.producto} (lote ${l.lote || 's/l'})`
    if (!Number.isInteger(l.aDevolver) || l.aDevolver < 0) errores.push(`${n}: la cantidad es un número entero.`)
    if (l.despachada != null && l.aDevolver > l.despachada && e.origen === 'RECHAZO_ENTREGA') errores.push(`${n}: no se puede rechazar más de lo despachado (${l.despachada}).`)
    const m = motivoPorCodigo(l.motivo, motivos)
    if (!m || !m.activo) errores.push(`${n}: elige el motivo.`)
    else if (m.requiereTexto && !l.motivoTexto?.trim()) errores.push(`${n}: «${m.nombre}» obliga a escribir el motivo.`)
    if (!l.lote.trim()) errores.push(`${n}: escribe el lote.`)
  }
  if (e.origen === 'RECHAZO_ENTREGA' && !e.salidaId) errores.push('El rechazo en la entrega sale de una orden con guía: búscala por guía, pedido u orden.')
  return errores
}

/** Rechazo total en la entrega: el cliente no se quedó con nada de lo despachado. Solo ahí se da de baja la guía (no aplica a recojos). */
export const esRechazoTotal = (c: Pick<CasoDevolucion, 'origen' | 'lineas'>) =>
  c.origen === 'RECHAZO_ENTREGA' && c.lineas.length > 0 && c.lineas.every((l) => (l.despachada ?? 0) > 0 && l.aDevolver === l.despachada)

// ── Factura de origen ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Una factura posible para aplicar la nota de crédito. Las del WMS traen sus productos; las antiguas del panel de Nubefact solo están en Cobranzas (monto y saldo,
 * sin detalle de productos): `productos` = null. `saldo` es el saldo por cobrar de Cobranzas (null si Cobranzas no la conoce).
 */
export interface FacturaCandidata { numero: string; fecha: string; clienteRuc: string; comprobanteId?: string; saldo: number | null; productos: { codigo: string; pendiente: number }[] | null }
export interface FacturaRankeada extends FacturaCandidata {
  /** true: tiene el producto; null: no se sabe (factura sin detalle). */
  conProducto: boolean | null
  enElAnio: boolean
  conSaldo: boolean
  cubreNota: boolean
}

/**
 * Sin guía ni factura (Mariela, 14-dic-2026), en este orden de preferencia y «en lo posible»: 1) una factura del último año; 2) con saldo por cobrar (una de saldo
 * cero ya no admite la nota); 3) con saldo igual o mayor que la nota. Siempre del mismo cliente y, si se sabe, con el producto. Entre las que empatan, la más antigua.
 * Nunca se aplica sola: Arlette elige de la lista. Se descartan las que seguro no tienen el producto y las de saldo cero.
 */
export function rankearFacturas(c: Pick<CasoDevolucion, 'cliente' | 'lineas'>, candidatas: readonly FacturaCandidata[], montoNota: number, hoy: string): FacturaRankeada[] {
  const codigos = new Set(c.lineas.filter((l) => (l.recibida ?? l.aDevolver) > 0).map((l) => l.productoCodigo))
  const haceUnAnio = `${Number(hoy.slice(0, 4)) - 1}${hoy.slice(4, 10)}`
  return candidatas
    .filter((f) => f.clienteRuc === c.cliente.ruc)
    .map((f): FacturaRankeada => ({
      ...f,
      conProducto: f.productos === null ? null : f.productos.some((p) => codigos.has(p.codigo) && p.pendiente > 0),
      enElAnio: f.fecha.slice(0, 10) >= haceUnAnio,
      conSaldo: f.saldo == null || f.saldo > 0,
      cubreNota: f.saldo == null ? false : f.saldo >= montoNota,
    }))
    .filter((f) => f.conProducto !== false && f.saldo !== 0)
    .sort((a, b) => Number(b.enElAnio) - Number(a.enElAnio) || Number(b.conSaldo) - Number(a.conSaldo) || Number(b.cubreNota) - Number(a.cubreNota)
      || Number(b.conProducto === true) - Number(a.conProducto === true) || a.fecha.localeCompare(b.fecha) || a.numero.localeCompare(b.numero))
}

/** La factura sale de la guía (la guía está vinculada a su factura). Solo sin guía ni factura se sugiere; la primera del ranking es la sugerida. */
export const sugerirFactura = (c: Pick<CasoDevolucion, 'guia' | 'factura' | 'cliente' | 'lineas'>, candidatas: readonly FacturaCandidata[], montoNota: number, hoy: string): FacturaRankeada | null =>
  c.guia || c.factura ? null : rankearFacturas(c, candidatas, montoNota, hoy)[0] ?? null

// ── Días hábiles y nota demorada ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** Días hábiles (lunes a viernes) completos entre dos fechas: del día siguiente a `desde` hasta `hasta` inclusive. */
export function diasHabilesEntre(desde: string, hasta: string): number {
  let n = 0
  const d = new Date(`${desde.slice(0, 10)}T12:00:00Z`)
  const fin = new Date(`${hasta.slice(0, 10)}T12:00:00Z`)
  while (d < fin) { d.setUTCDate(d.getUTCDate() + 1); const w = d.getUTCDay(); if (w !== 0 && w !== 6) n++ }
  return n
}

/** Alerta (no meta): la nota no se envió y pasaron más de `diasAlertaNc` días hábiles desde el conteo verificado. Avisa a Natalia y a Marycielo. */
export function notaDemorada(c: Pick<CasoDevolucion, 'verificacion' | 'nota' | 'cierreComercial' | 'resolucion' | 'estado'>, hoy: string, p: Pick<ParametrosDevolucion, 'diasAlertaNc'> = PARAMETROS_DE_FABRICA): boolean {
  if (!c.verificacion || c.cierreComercial || c.resolucion === 'CANJE' || c.estado === 'RECHAZADO') return false
  if (c.nota?.enviadaEn) return false
  return diasHabilesEntre(c.verificacion.en, hoy) > p.diasAlertaNc
}

// ── Hitos de Green (provincia) ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────

/** El siguiente hito de Green por registrar (en orden), o null si ya están todos. */
export function siguienteHitoGreen(hitos: readonly HitoGreenRegistrado[]): HitoGreen | null {
  return HITOS_GREEN.find((h) => !hitos.some((x) => x.hito === h)) ?? null
}
export function validarHitoGreen(hitos: readonly HitoGreenRegistrado[], nuevo: HitoGreenRegistrado): string | null {
  const toca = siguienteHitoGreen(hitos)
  if (!toca) return 'Ya están todos los hitos de Green.'
  if (nuevo.hito !== toca) return `Primero va «${ETIQUETA_HITO_GREEN[toca]}».`
  if (!nuevo.ticket.trim()) return 'Escribe el N.° de ticket de Green.'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(nuevo.fecha)) return 'Escribe la fecha del hito.'
  const previo = hitos[hitos.length - 1]
  if (previo && nuevo.fecha < previo.fecha.slice(0, 10)) return `La fecha no puede ser anterior a «${ETIQUETA_HITO_GREEN[previo.hito]}» (${previo.fecha.slice(0, 10)}).`
  return null
}
/** Plazo externo (Green: solicitud → entrega en Lurín) separado del interno (entrega en Lurín → conteo verificado), en días. */
export function plazosProvincia(c: Pick<CasoDevolucion, 'hitosGreen' | 'verificacion'>): { externo?: number; interno?: number } {
  const sol = c.hitosGreen.find((h) => h.hito === 'SOLICITUD'); const lur = c.hitosGreen.find((h) => h.hito === 'ENTREGA_LURIN')
  return { externo: sol && lur ? diasEntre(sol.fecha, lur.fecha) : undefined, interno: lur && c.verificacion ? diasEntre(lur.fecha, c.verificacion.en) : undefined }
}

// ── Conteo en el Área de Devoluciones ────────────────────────────────────────────────────────────────────────────────────────────────────────────

export interface ConteoLinea { lineaId: string; recibida: number; estadoExterior: EstadoExterior }
export interface Diferencia { lineaId: string; producto: string; lote: string; esperado: number; recibido: number }

export function validarConteo(c: Pick<CasoDevolucion, 'lineas'>, conteo: readonly ConteoLinea[]): string[] {
  const errores: string[] = []
  for (const l of c.lineas.filter((x) => x.aDevolver > 0)) {
    const x = conteo.find((y) => y.lineaId === l.id)
    if (!x) { errores.push(`${l.producto} (lote ${l.lote}): falta contar.`); continue }
    if (!Number.isInteger(x.recibida) || x.recibida < 0) errores.push(`${l.producto} (lote ${l.lote}): la cantidad es un número entero.`)
    if (!x.estadoExterior) errores.push(`${l.producto} (lote ${l.lote}): marca el estado exterior.`)
  }
  return errores
}
export const diferenciasConteo = (c: Pick<CasoDevolucion, 'lineas'>): Diferencia[] =>
  c.lineas.filter((l) => l.recibida != null && l.recibida !== l.aDevolver).map((l) => ({ lineaId: l.id, producto: l.producto, lote: l.lote, esperado: l.aDevolver, recibido: l.recibida ?? 0 }))

/** Segunda persona: quien verifica no puede ser quien contó. */
export const puedeVerificarConteo = (c: Pick<CasoDevolucion, 'conteo' | 'estado'>, actorId: string) => c.estado === 'CONTADO' && !!c.conteo && c.conteo.por.id !== actorId

export function avisoDiferenciasCliente(c: Pick<CasoDevolucion, 'numero' | 'cliente'>, difs: readonly Diferencia[], correo = PARAMETROS_DE_FABRICA.correoDevoluciones): string {
  const filas = difs.map((d) => `• ${d.producto} (lote ${d.lote}): esperábamos ${d.esperado} y recibimos ${d.recibido}.`).join('\n')
  return `Estimado cliente ${c.cliente.nombre}:\nAl contar su devolución ${c.numero} en nuestro almacén encontramos estas diferencias:\n${filas}\nLa nota de crédito se emitirá por lo recibido. Si tiene dudas, escríbanos a ${correo}.\nLogisalud`
}
export function avisoDiferenciasVendedor(c: Pick<CasoDevolucion, 'numero' | 'cliente'>, difs: readonly Diferencia[]): string {
  return `Devolución ${c.numero} (${c.cliente.nombre}): al contar hay diferencias contra lo esperado.\n${difs.map((d) => `• ${d.producto} (lote ${d.lote}): esperado ${d.esperado}, recibido ${d.recibido}.`).join('\n')}`
}

// ── Permisos ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export const puedeVerDevoluciones = (roles: readonly Rol[]) => puede(roles, 'gestionar_devoluciones') || puede(roles, 'aprobar_devoluciones') || puede(roles, 'registrar_nota_devolucion')
/** Marycielo, Roberto y Arlette (mismos poderes): abrir, editar, aprobar excepciones, programar recojo, hitos de Green, cerrar lo comercial. */
export const puedeGestionarDevoluciones = (roles: readonly Rol[]) => puede(roles, 'gestionar_devoluciones')
/** Natalia: ve y aprueba todo. Los gestores también aprueban excepciones. */
export const puedeAprobarDevoluciones = (roles: readonly Rol[]) => puede(roles, 'aprobar_devoluciones') || puede(roles, 'gestionar_devoluciones')
/** Arlette (Facturación): registra la nota de crédito y la factura. */
export const puedeRegistrarNota = (roles: readonly Rol[]) => puede(roles, 'registrar_nota_devolucion')
/** El conteo en el Área de Devoluciones lo hacen los gestores y el almacén (auxiliar o jefes). */
export const puedeContarDevolucion = (roles: readonly Rol[]) => puede(roles, 'gestionar_devoluciones') || puede(roles, 'ejecutar')

// ── «Dónde va y qué sigue»: un único botón de acción ─────────────────────────────────────────────────────────────────────────────────────────────

export type AccionCaso =
  | 'COPIAR_ENLACE' | 'APROBAR' | 'PROGRAMAR_RECOJO' | 'HITO_GREEN' | 'REGISTRAR_RETIRO' | 'CONTAR' | 'VERIFICAR' | 'NOTA' | 'CANJE' | 'BAJA_GUIA' | 'INGRESO' | 'VER_SOLICITUD'

export interface SiguienteDelCaso { titulo: string; texto: string; accion?: AccionCaso; boton?: string; quien: string; puedeYo: boolean }

const ESPERA_CALIDAD = 'Calidad: Sandra hace el acta organoléptica al 100 % y Katia la firma; luego «Mover a su ubicación definitiva» a Aprobados o Bajas.'

export function siguienteDelCaso(c: CasoDevolucion, roles: readonly Rol[], actorId?: string): SiguienteDelCaso {
  const gestor = puedeGestionarDevoluciones(roles)
  const tareaBaja = c.tareas.find((t) => t.tipo === 'BAJA_GUIA' && !t.cerradaEn)
  if (c.estado === 'RECHAZADO') return { titulo: 'Rechazado', texto: c.decision?.motivo ? `No procede: ${c.decision.motivo}` : 'No procede.', quien: '—', puedeYo: false }
  if (c.estado === 'ESPERANDO_CLIENTE')
    return { titulo: 'Esperando al cliente', texto: 'El cliente llena el enlace: marca lo que devuelve, con lote, vencimiento y motivo, y deja su contacto y la dirección de recojo.', accion: 'COPIAR_ENLACE', boton: 'Copiar enlace y mensaje', quien: 'Marycielo', puedeYo: gestor }
  if (c.estado === 'POR_APROBAR')
    return { titulo: 'Por aprobar', texto: 'La matriz lo mandó a excepción. Revisa las reglas y aprueba o rechaza con motivo.', accion: 'APROBAR', boton: 'Aprobar o rechazar', quien: 'Natalia o un gestor de devoluciones', puedeYo: puedeAprobarDevoluciones(roles) }
  if (tareaBaja)
    return { titulo: 'Dar de baja la guía', texto: `Rechazo total: da de baja la guía ${c.guia ?? ''} en el panel de Nubefact (el WMS no lo hace por la API) y anota la fecha.`, accion: 'BAJA_GUIA', boton: 'Registrar la baja de la guía', quien: 'Marycielo o Roberto', puedeYo: gestor }
  if (c.estado === 'APROBADO') {
    if (c.origen === 'RECOJO_POSTERIOR' && c.ambito === 'PROVINCIA' && siguienteHitoGreen(c.hitosGreen) !== null) {
      const h = siguienteHitoGreen(c.hitosGreen)!
      return { titulo: 'En manos de Green', texto: `Siguiente hito: ${ETIQUETA_HITO_GREEN[h]} (con N.° de ticket y fecha).`, accion: 'HITO_GREEN', boton: `Registrar: ${ETIQUETA_HITO_GREEN[h]}`, quien: 'Marycielo o Roberto', puedeYo: gestor }
    }
    if (c.origen === 'RECOJO_POSTERIOR' && c.ambito === 'LIMA' && !c.recojoProgramado)
      return { titulo: 'Programar el recojo', texto: `Coordina con ${c.contacto?.nombre || 'el cliente'} el recojo en ${c.recojo?.direccion || 'su dirección'} (9:00 a 17:00).`, accion: 'PROGRAMAR_RECOJO', boton: 'Programar el recojo', quien: 'Marycielo o Roberto', puedeYo: gestor }
    if (c.origen === 'RECOJO_POSTERIOR' && c.ambito === 'LIMA' && !c.retiradoEn)
      return { titulo: 'Recojo programado', texto: `Recojo el ${c.recojoProgramado?.fecha}. Cuando la mercadería se retire, anótalo.`, accion: 'REGISTRAR_RETIRO', boton: 'Registrar el retiro', quien: 'Marycielo o Roberto', puedeYo: gestor }
    return { titulo: 'Contar en el Área de Devoluciones', texto: 'Cuenta por línea: producto, lote, vencimiento, cantidad y estado exterior. Nunca en Recepción.', accion: 'CONTAR', boton: 'Registrar el conteo', quien: 'un gestor de devoluciones o el almacén', puedeYo: puedeContarDevolucion(roles) }
  }
  if (c.estado === 'CONTADO') {
    const yo = !!actorId && puedeVerificarConteo(c, actorId) && puedeContarDevolucion(roles)
    return { titulo: 'Verificar el conteo', texto: `Una segunda persona (no ${c.conteo?.por.nombre ?? 'quien contó'}) vuelve a contar. Al verificarse, se avisa a Facturación.`, accion: 'VERIFICAR', boton: 'Verificar el conteo', quien: 'otra persona, no quien contó', puedeYo: yo }
  }
  if (c.estado === 'VERIFICADO') {
    if (!c.cierreComercial && c.resolucion === 'CANJE')
      return { titulo: 'Registrar el canje', texto: 'Anota el producto recogido y el producto entregado, con su documento. Cierra lo comercial sin nota.', accion: 'CANJE', boton: 'Registrar el canje', quien: 'Marycielo o Roberto', puedeYo: gestor }
    if (!c.cierreComercial)
      return { titulo: 'Nota de crédito por emitir', texto: c.factura?.origen === 'WMS' ? `Factura ${c.factura.numero} del WMS: la nota sale de aquí por lo recibido. No espera a Calidad.` : 'Factura del panel de Nubefact: emite la nota allí y anota aquí serie-número, fecha y envío. No espera a Calidad.', accion: 'NOTA', boton: 'Nota de crédito', quien: 'Arlette (Facturación)', puedeYo: puedeRegistrarNota(roles) }
    return { titulo: 'Esperando a Calidad', texto: ESPERA_CALIDAD, quien: 'Sandra y Katia', puedeYo: false }
  }
  return { titulo: 'Cerrado', texto: 'Cerrado lo comercial y lo sanitario.', quien: '—', puedeYo: false }
}

/** El caso se cierra con los dos cierres independientes: comercial (nota enviada, canje o resolución excepcional) y sanitario (Aprobados o Bajas). */
export const estaCerrado = (c: Pick<CasoDevolucion, 'cierreComercial' | 'cierreSanitario'>) => !!c.cierreComercial && !!c.cierreSanitario

// ── Enlace público de provincia ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export const CONDICIONES_ENLACE = [
  'El producto se devuelve en buen estado, con su empaque.',
  'Green recoge de lunes a viernes de 9:00 a 17:00.',
  'La solicitud se hace dentro de las 72 horas de recibido el pedido.',
]

export interface EnvioCliente {
  ruc: string
  contacto: { nombre: string; cargo?: string; celular: string; correo?: string }
  recojo: { direccion: string; distrito: string; provincia: string; referencia?: string }
  aceptaCondiciones: boolean
  lineas: { lineaId: string; cantidad: number; lote: string; vence: string; motivo: string; motivoTexto?: string }[]
}

export function validarEnvioCliente(e: EnvioCliente, despachadas: readonly { id: string; despachada: number }[], motivos: readonly MotivoDevolucion[] = MOTIVOS_DE_FABRICA): string[] {
  const errores: string[] = []
  if (!e.aceptaCondiciones) errores.push('Acepta las condiciones para enviar.')
  if (!e.contacto.nombre.trim() || !/^\d{9}$/.test(e.contacto.celular.replace(/\s/g, ''))) errores.push('Deja tu nombre y un celular de 9 dígitos.')
  if (!e.recojo.direccion.trim() || !e.recojo.distrito.trim() || !e.recojo.provincia.trim()) errores.push('Completa la dirección de recojo, el distrito y la provincia.')
  const marcadas = e.lineas.filter((l) => l.cantidad > 0)
  if (marcadas.length === 0) errores.push('Marca al menos un producto que devuelves.')
  for (const l of marcadas) {
    const d = despachadas.find((x) => x.id === l.lineaId)
    if (!d) { errores.push('Un producto no corresponde a tu pedido.'); continue }
    if (!Number.isInteger(l.cantidad) || l.cantidad > d.despachada) errores.push(`La cantidad no puede ser mayor que la despachada (${d.despachada}).`)
    if (!l.lote.trim() || !l.vence.trim()) errores.push('Escribe el lote y el vencimiento de cada producto que devuelves.')
    const m = motivoPorCodigo(l.motivo, motivos)
    if (!m || !m.activo) errores.push('Elige el motivo de cada producto.')
    else if (m.requiereTexto && !l.motivoTexto?.trim()) errores.push('Si eliges «Otros», cuéntanos el motivo.')
  }
  return [...new Set(errores)]
}

export function mensajeEnlace(c: Pick<CasoDevolucion, 'numero' | 'cliente'>, url: string, venceEn: string, correo = PARAMETROS_DE_FABRICA.correoDevoluciones): string {
  return `Hola, ${c.cliente.nombre}. Para su devolución ${c.numero}, ingrese a este enlace, confirme su RUC y marque lo que devuelve: ${url}\nEl enlace vence el ${venceEn.slice(0, 10)}. Consultas: ${correo}.\nLogisalud`
}

// ── Formato LS-POE.57.01 ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export const LINEAS_POR_HOJA = 12
export interface FilaFormato { n: number; descripcion: string; lote: string; vence: string; cantidad: string; motivo: string }
export interface HojaFormato { hoja: number; de: number; filas: FilaFormato[] }

/** 12 líneas por hoja; si hay más, pagina. Las filas vacías completan la hoja (el chofer las llena en papel). */
export function paginarFormato(lineas: readonly Pick<LineaCaso, 'producto' | 'productoCodigo' | 'lote' | 'vence' | 'aDevolver' | 'motivo' | 'motivoTexto'>[], conCantidades: boolean): HojaFormato[] {
  const filas: FilaFormato[] = lineas.map((l, i) => ({
    n: i + 1, descripcion: `${l.productoCodigo} ${l.producto}`.trim(), lote: l.lote, vence: l.vence ? `${l.vence.slice(8, 10)}/${l.vence.slice(5, 7)}/${l.vence.slice(0, 4)}` : '',
    cantidad: conCantidades && l.aDevolver > 0 ? String(l.aDevolver) : '', motivo: conCantidades && l.aDevolver > 0 ? motivoEnFormato(l.motivo, l.motivoTexto) : '',
  }))
  const de = Math.max(1, Math.ceil(filas.length / LINEAS_POR_HOJA))
  return Array.from({ length: de }, (_, h) => {
    const trozo = filas.slice(h * LINEAS_POR_HOJA, (h + 1) * LINEAS_POR_HOJA)
    while (trozo.length < LINEAS_POR_HOJA) trozo.push({ n: h * LINEAS_POR_HOJA + trozo.length + 1, descripcion: '', lote: '', vence: '', cantidad: '', motivo: '' })
    return { hoja: h + 1, de, filas: trozo }
  })
}

// ── Reporte (Control → Indicadores, sin metas: D-42) ─────────────────────────────────────────────────────────────────────────────────────────────

export interface TramoReporte { casos: number; promedioDias: number | null; maximoDias: number | null }
export interface ReporteDevoluciones {
  recojo: Record<Ambito, TramoReporte>
  cierre: Record<Ambito, TramoReporte>
  porMotivo: { motivo: string; casos: number }[]
  total: number
  /** Casos por estado (en el orden de ESTADOS_CASO, solo los que tienen casos). */
  porEstado: { estado: EstadoCaso; casos: number }[]
  /** La matriz los aprobó sola. */
  automaticas: number
  /** Fueron a excepción (aprobadas, rechazadas o todavía por aprobar). */
  excepciones: { total: number; aprobadas: number; rechazadas: number; porAprobar: number }
  /** Recojos que llegaron pasadas las horas del plazo («Fuera de 72 h»). */
  fuera72h: number
  /** Días calendario del conteo verificado a la fecha de la nota de crédito. */
  diasANc: TramoReporte
  /** Notas que pasaron `diasAlertaNc` días hábiles sin enviarse (alerta, no meta). */
  notasDemoradas: number
}

const tramo = (dias: number[]): TramoReporte => ({
  casos: dias.length, promedioDias: dias.length ? Math.round((dias.reduce((a, b) => a + b, 0) / dias.length) * 10) / 10 : null, maximoDias: dias.length ? Math.max(...dias) : null,
})
/** Inicio del retiro: Lima, el retiro anotado; provincia, el recojo de Green. */
const retiroDe = (c: CasoDevolucion) => (c.ambito === 'PROVINCIA' ? c.hitosGreen.find((h) => h.hito === 'RECOJO')?.fecha : c.retiradoEn) ?? null

/** Sin metas ni semáforos (D-42). Los casos «Ejemplo» de la demostración no cuentan. Con `hoy`, cuenta también las notas demoradas. */
export function reporteDevoluciones(casos: readonly CasoDevolucion[], motivos: readonly MotivoDevolucion[] = MOTIVOS_DE_FABRICA, hoy?: string,
  p: Pick<ParametrosDevolucion, 'diasAlertaNc'> = PARAMETROS_DE_FABRICA): ReporteDevoluciones {
  const r = { LIMA: [] as number[], PROVINCIA: [] as number[] }
  const ci = { LIMA: [] as number[], PROVINCIA: [] as number[] }
  const conteo = new Map<string, number>()
  const nc: number[] = []
  const reales = casos.filter((c) => !c.ejemplo)
  for (const c of reales) {
    if (c.verificacion && c.nota?.fecha) nc.push(Math.max(0, diasEntre(c.verificacion.en, c.nota.fecha)))
    const ret = c.origen === 'RECOJO_POSTERIOR' ? retiroDe(c) : null
    if (ret) r[c.ambito].push(Math.max(0, diasEntre(c.creadoEn, ret)))
    if (c.verificacion && c.nota?.enviadaEn) ci[c.ambito].push(Math.max(0, diasEntre(c.verificacion.en, c.nota.enviadaEn)))
    for (const m of new Set(c.lineas.filter((l) => l.aDevolver > 0).map((l) => l.motivo))) conteo.set(m, (conteo.get(m) ?? 0) + 1)
  }
  return {
    recojo: { LIMA: tramo(r.LIMA), PROVINCIA: tramo(r.PROVINCIA) },
    cierre: { LIMA: tramo(ci.LIMA), PROVINCIA: tramo(ci.PROVINCIA) },
    porMotivo: [...conteo.entries()].map(([m, n]) => ({ motivo: motivoPorCodigo(m, motivos)?.nombre ?? m, casos: n })).sort((a, b) => b.casos - a.casos || a.motivo.localeCompare(b.motivo)),
    total: reales.length,
    porEstado: ESTADOS_CASO.map((estado) => ({ estado, casos: reales.filter((c) => c.estado === estado).length })).filter((x) => x.casos > 0),
    automaticas: reales.filter((c) => c.decision?.resultado === 'AUTOMATICA').length,
    excepciones: {
      total: reales.filter((c) => c.evaluacion?.resultado === 'EXCEPCION').length,
      aprobadas: reales.filter((c) => c.decision?.resultado === 'EXCEPCION_APROBADA').length,
      rechazadas: reales.filter((c) => c.decision?.resultado === 'RECHAZADA').length,
      porAprobar: reales.filter((c) => c.estado === 'POR_APROBAR').length,
    },
    fuera72h: reales.filter((c) => c.evaluacion?.fuera72h).length,
    diasANc: tramo(nc),
    notasDemoradas: hoy ? reales.filter((c) => notaDemorada(c, hoy, p)).length : 0,
  }
}

/** Los casos creados entre dos fechas (YYYY-MM-DD, inclusive), para el reporte de un periodo. */
export const casosDelPeriodo = (casos: readonly CasoDevolucion[], desde: string, hasta: string) => casos.filter((c) => c.creadoEn.slice(0, 10) >= desde && c.creadoEn.slice(0, 10) <= hasta)

// ── Fase B: recojo, retiro, canje, formato y enlace ─────────────────────────────────────────────────────────────────────────────────────────────

/** Quién elabora el LS-POE.57.01 y quién lo firma (lo sanitario no cambia: acta organoléptica de Sandra y firma de Katia). */
export const ELABORA_FORMATO = 'Sandra (Asistente de Dirección Técnica)'
export const FIRMA_FORMATO = 'Katia (Directora Técnica)'
/** El código del documento está por confirmar con Katia (el encabezado del formato mezcla LS-POE.13.05 y LS-POE.57.01). */
export const NOTA_CODIGO_FORMATO = 'por confirmar con Katia'

/**
 * Lo aprobado que ya está en el Área de Devoluciones y se puede contar: sin la baja de guía pendiente; un recojo en Lima, con el retiro anotado; uno de provincia,
 * con todos los hitos de Green (hasta la entrega en Lurín). La base (0088) exige lo mismo en `registrar_conteo_devolucion`.
 */
export function listoParaContar(c: Pick<CasoDevolucion, 'estado' | 'tareas' | 'origen' | 'ambito' | 'retiradoEn' | 'hitosGreen'>): boolean {
  if (c.estado !== 'APROBADO') return false
  if (c.tareas.some((t) => t.tipo === 'BAJA_GUIA' && !t.cerradaEn)) return false
  if (c.origen === 'RECOJO_POSTERIOR' && c.ambito === 'LIMA') return !!c.retiradoEn
  if (c.origen === 'RECOJO_POSTERIOR' && c.ambito === 'PROVINCIA') return siguienteHitoGreen(c.hitosGreen) === null
  return true
}

/** Programar el recojo (Lima): solo un recojo posterior aprobado, sin retiro anotado, y en una fecha de hoy en adelante (se puede reprogramar). */
export function validarProgramarRecojo(c: Pick<CasoDevolucion, 'estado' | 'origen' | 'ambito' | 'retiradoEn'>, fecha: string, hoy: string): string | null {
  if (c.origen !== 'RECOJO_POSTERIOR' || c.ambito !== 'LIMA') return 'Solo se programa el recojo de un recojo posterior en Lima.'
  if (c.estado !== 'APROBADO') return 'El recojo se programa cuando el caso está aprobado.'
  if (c.retiradoEn) return 'La mercadería ya se retiró.'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return 'Escribe la fecha del recojo.'
  if (fecha < hoy) return 'La fecha del recojo no puede ser pasada.'
  return null
}

/** Registrar el retiro (Lima): después de programar el recojo; la fecha no puede ser futura ni anterior a la creación del caso. */
export function validarRetiro(c: Pick<CasoDevolucion, 'estado' | 'origen' | 'ambito' | 'retiradoEn' | 'recojoProgramado' | 'creadoEn'>, fecha: string, hoy: string): string | null {
  if (c.origen !== 'RECOJO_POSTERIOR' || c.ambito !== 'LIMA') return 'Solo se registra el retiro de un recojo posterior en Lima.'
  if (c.estado !== 'APROBADO') return 'El retiro se registra cuando el caso está aprobado.'
  if (!c.recojoProgramado) return 'Primero programa el recojo.'
  if (c.retiradoEn) return 'El retiro ya está registrado.'
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return 'Escribe la fecha del retiro.'
  if (fecha > hoy) return 'La fecha del retiro no puede ser futura.'
  const creado = Number.isNaN(Date.parse(c.creadoEn)) ? c.creadoEn.slice(0, 10) : hoyEnLima(new Date(c.creadoEn))
  if (fecha < creado) return 'La fecha del retiro no puede ser anterior al caso.'
  return null
}

export interface EntradaCanje { recogido: string; entregado: string; documento: string }
/** Canje: con el conteo verificado se anota el producto recogido, el entregado y su documento; cierra lo comercial sin nota de crédito. */
export function validarCanje(c: Pick<CasoDevolucion, 'estado' | 'resolucion' | 'cierreComercial'>, e: EntradaCanje): string | null {
  if (c.resolucion !== 'CANJE') return 'Este caso se resuelve con nota de crédito, no con canje.'
  if (c.estado !== 'VERIFICADO') return 'El canje se registra después del conteo verificado.'
  if (c.cierreComercial) return 'Lo comercial ya está cerrado.'
  if (!e.recogido.trim()) return 'Escribe el producto que se recogió.'
  if (!e.entregado.trim()) return 'Escribe el producto que se entregó a cambio.'
  if (!e.documento.trim()) return 'Escribe el documento del canje (guía u otro).'
  return null
}

/** El enlace público de provincia: `<origen><basePath>/devolucion/<token>`. */
export const direccionEnlaceDevolucion = (origen: string, prefijo: string, token: string) => `${origen}${prefijo}/devolucion/${encodeURIComponent(token)}`

/** El caso que ve el cliente desde el enlace (solo lo de su guía: ni personal, ni precios, ni ubicaciones). */
export interface CasoParaCliente {
  numero: string
  cliente: string
  guia?: string
  lineas: { id: string; productoCodigo: string; producto: string; lote: string; vence?: string | null; despachada: number }[]
}
export type RespuestaEnlaceDevolucion =
  | { estado: 'OK'; caso: CasoParaCliente; correo: string }
  | { estado: 'ENVIADO'; numero: string; correo: string }
  | { estado: 'NO_ENCONTRADO' }
  | { estado: 'ESPERA'; esperaSegundos: number }
  | { estado: 'ERROR' }
export type RespuestaEnvioDevolucion =
  | { estado: 'OK'; numero: string; resultado: 'AUTOMATICA' | 'EXCEPCION'; correo: string }
  | { estado: 'INVALIDO'; mensaje: string }
  | { estado: 'ENVIADO'; numero: string; correo: string }
  | { estado: 'NO_ENCONTRADO' }
  | { estado: 'ESPERA'; esperaSegundos: number }
  | { estado: 'ERROR' }
export const TEXTO_ENLACE_DEVOLUCION_INVALIDO = 'No encontramos una devolución con esos datos, o el enlace ya venció. Revisa tu RUC (11 números) o pide un enlace nuevo.'
export const TEXTO_ERROR_DEVOLUCION = 'No pudimos abrir tu devolución en este momento. Intenta de nuevo en unos minutos.'

// ── Lista: búsqueda y filtros ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────

export type BuscarPor = 'TODO' | 'CASO' | 'PEDIDO' | 'GUIA' | 'FACTURA' | 'ORDEN' | 'CLIENTE'
export const ETIQUETA_BUSCAR_POR: Record<BuscarPor, string> = { TODO: 'Todo', CASO: 'N.° de caso', PEDIDO: 'Pedido', GUIA: 'Guía', FACTURA: 'Factura', ORDEN: 'Orden de salida', CLIENTE: 'Cliente o RUC' }
const camposBusqueda = (c: CasoDevolucion, por: BuscarPor): (string | undefined)[] => {
  const lineas = (k: 'guia' | 'factura') => c.lineas.map((l) => l[k] ?? undefined)
  switch (por) {
    case 'CASO': return [c.numero]
    case 'PEDIDO': return [c.pedidoNumero]
    case 'GUIA': return [c.guia, ...lineas('guia')]
    case 'FACTURA': return [c.factura?.numero, c.nota?.numero, ...lineas('factura')]
    case 'ORDEN': return [c.salidaNumero]
    case 'CLIENTE': return [c.cliente.nombre, c.cliente.ruc]
    default: return [c.numero, c.cliente.nombre, c.cliente.ruc, c.guia, c.factura?.numero, c.nota?.numero, c.pedidoNumero, c.salidaNumero, ...lineas('guia'), ...lineas('factura'), ...c.lineas.map((l) => `${l.productoCodigo} ${l.producto} ${l.lote}`)]
  }
}
export interface FiltrosCasos { buscarPor?: BuscarPor; q?: string; estado?: EstadoCaso | ''; ambito?: Ambito | ''; cliente?: string; vendedor?: string; desde?: string; hasta?: string; pendienteNota?: boolean }

export const pendienteDeNota = (c: CasoDevolucion) => c.estado === 'VERIFICADO' && !c.cierreComercial && c.resolucion === 'NOTA_CREDITO'

export function filtrarCasos(casos: readonly CasoDevolucion[], f: FiltrosCasos): CasoDevolucion[] {
  const q = f.q?.trim().toLowerCase()
  return casos.filter((c) =>
    (!q || camposBusqueda(c, f.buscarPor ?? 'TODO').some((x) => x?.toLowerCase().includes(q)))
    && (!f.estado || c.estado === f.estado) && (!f.ambito || c.ambito === f.ambito)
    && (!f.cliente?.trim() || c.cliente.nombre.toLowerCase().includes(f.cliente.trim().toLowerCase()))
    && (!f.vendedor?.trim() || (c.vendedor ?? '').toLowerCase().includes(f.vendedor.trim().toLowerCase()))
    && (!f.desde || c.creadoEn.slice(0, 10) >= f.desde) && (!f.hasta || c.creadoEn.slice(0, 10) <= f.hasta)
    && (!f.pendienteNota || pendienteDeNota(c)))
}

/** DEV-AAAA-NNNNN (se reinicia cada año). */
export const numeroCaso = (anio: number, n: number) => `DEV-${anio}-${String(n).padStart(5, '0')}`

/** `casoId` vacío: el aviso sale de la ruta antes de que haya caso (rechazo en ruta o rechazo deshecho, 0089). */
export interface AvisoDevolucion { id: string; casoId?: string; casoNumero?: string; tipo: TipoAviso; destino: DestinoAviso; mensaje: string; creadoEn: string; leido: boolean }
export const ETIQUETA_DESTINO_AVISO: Record<DestinoAviso, string> = { gestor_devoluciones: 'Gestores de devoluciones', aprobador_devoluciones: 'Natalia (aprobadora)', facturacion: 'Facturación' }
export const destinosDe = (roles: readonly Rol[]): DestinoAviso[] => (['gestor_devoluciones', 'aprobador_devoluciones', 'facturacion'] as const).filter((d) => roles.includes(d))

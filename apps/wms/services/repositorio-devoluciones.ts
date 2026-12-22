import type { AvisadaPorConductor } from '@/domain/devoluciones-flujo'
import type {
  AvisoDevolucion, CasoDevolucion, ConteoLinea, EntradaCanje, EntradaCaso, EnvioCliente, FacturaCandidata, HitoGreen, MotivoDevolucion, ParametrosDevolucion,
  RespuestaEnlaceDevolucion, RespuestaEnvioDevolucion,
} from '@/domain/devoluciones'
import type { Actor, ResultadoAccion } from './repositorio'

/** La orden de origen de una devolución (búsqueda por guía, pedido u orden), con lo despachado por producto y lote según su guía. */
export interface OrdenOrigenDevolucion {
  salidaId: string
  salidaNumero: string
  guia: string
  pedidoNumero?: string
  cliente: string
  ruc?: string
  /** Fecha de la ruta en la que se entregó (YYYY-MM-DD), si la hay. */
  entrega?: string | null
  lineas: { productoCodigo: string; producto: string; lote: string; vence: string | null; cantidad: number }[]
}

export interface ResultadoCasoNuevo { id: string; numero: string; resultado: 'AUTOMATICA' | 'EXCEPCION' | 'ESPERANDO_CLIENTE'; fuera72h: boolean; rechazoTotal: boolean }
export interface NotaDevolucion { numero: string; fecha: string; enviadaEn?: string | null }

/**
 * Devoluciones DEV-01, fase A (0088): el caso, la matriz (la corre la base), la excepción, el conteo con segunda persona, la nota de crédito, la baja de guía
 * y la bandeja interna de avisos. Mismas reglas en la demo y en la base.
 */
export interface RepositorioDevoluciones {
  casosDevolucion(actor: Actor): Promise<CasoDevolucion[]>
  casoDevolucion(id: string, actor: Actor): Promise<CasoDevolucion | null>
  motivosDevolucion(): Promise<MotivoDevolucion[]>
  parametrosDevolucion(): Promise<ParametrosDevolucion>
  ordenesParaDevolucion(texto: string, actor: Actor): Promise<OrdenOrigenDevolucion[]>
  /** Las últimas órdenes con guía que todavía no tienen su devolución (para elegir sin escribir). */
  ordenesRecientesParaDevolucion(actor: Actor): Promise<OrdenOrigenDevolucion[]>
  crearCasoDevolucion(e: EntradaCaso, actor: Actor): Promise<ResultadoAccion<ResultadoCasoNuevo>>
  decidirExcepcionDevolucion(id: string, aprobar: boolean, motivo: string, actor: Actor): Promise<ResultadoAccion>
  registrarConteoDevolucion(id: string, conteo: ConteoLinea[], actor: Actor): Promise<ResultadoAccion>
  verificarConteoDevolucion(id: string, actor: Actor): Promise<ResultadoAccion>
  registrarNotaDevolucion(id: string, nota: NotaDevolucion, actor: Actor): Promise<ResultadoAccion>
  /** 0092: crea a mano la solicitud de ingreso del caso aprobado escribiendo su factura o boleta de origen. */
  crearIngresoDeDevolucion(id: string, docTipo: 'FACTURA' | 'BOLETA', docNumero: string, actor: Actor): Promise<ResultadoAccion<{ id: string }>>
  /** 0092: rechazos y «no se pudo entregar» de Mis rutas que todavía no tienen su devolución registrada. */
  avisadasPorConductor(actor: Actor): Promise<AvisadaPorConductor[]>
  cerrarTareaBajaGuia(id: string, fecha: string, actor: Actor): Promise<ResultadoAccion>
  /** La bandeja interna: los avisos para los roles de la persona (el Administrador ve todos). */
  avisosDevolucion(actor: Actor): Promise<AvisoDevolucion[]>
  marcarAvisoDevolucion(id: string, actor: Actor): Promise<ResultadoAccion>
  /** Facturas del cliente para sugerir dónde aplicar la nota (solo pista: sin guía ni factura). Las del WMS; el saldo de Cobranzas puede faltar (null). */
  facturasCandidatasDevolucion(ruc: string, actor: Actor): Promise<FacturaCandidata[]>

  // ── Fase B ──
  /** Recojo en Lima: programar (o reprogramar) la fecha; luego anotar el retiro. Sin el retiro no se cuenta. */
  programarRecojoDevolucion(id: string, fecha: string, actor: Actor): Promise<ResultadoAccion>
  registrarRetiroDevolucion(id: string, fecha: string, actor: Actor): Promise<ResultadoAccion>
  /** Provincia: los hitos de Green, en orden, con fecha y N.° de ticket. */
  registrarHitoDevolucion(id: string, hito: HitoGreen, fecha: string, ticket: string, actor: Actor): Promise<ResultadoAccion>
  /** Canje: con el conteo verificado, lo recogido, lo entregado y su documento; cierra lo comercial sin nota. */
  registrarCanjeDevolucion(id: string, canje: EntradaCanje, actor: Actor): Promise<ResultadoAccion>
  /** Avisa (una vez por caso) las notas de crédito que pasaron los días hábiles de alerta. Devuelve cuántos casos nuevos avisó. */
  revisarNotasDemoradas(actor: Actor): Promise<number>
  /** El enlace de provincia: el token en claro se devuelve una sola vez (en la base, solo su hash); revoca el anterior. */
  crearEnlaceDevolucion(id: string, actor: Actor): Promise<ResultadoAccion<{ token: string; venceEn: string }>>
  /** Público (sin sesión): token + RUC, con intentos limitados por enlace y por IP. */
  devolucionPorEnlace(token: string, ruc: string, ip: string): Promise<RespuestaEnlaceDevolucion>
  enviarDevolucionPorEnlace(token: string, envio: EnvioCliente, ip: string): Promise<RespuestaEnvioDevolucion>
}

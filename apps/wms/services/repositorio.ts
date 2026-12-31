import type { ActaTipoAjuste, CampoAjuste } from '@/domain/ajustes-fecha'
import type { CambioRegulatorio, EventoAuditoria, Rol } from '@/domain/tipos'
import type { Panorama } from '@/domain/panorama'
import type { RepositorioOperacion } from './repositorio-operacion'
import type { RepositorioPedidos } from './repositorio-pedidos'
import type { RepositorioCambioPedido } from './repositorio-cambio-pedido'
import type { RepositorioRutas } from './repositorio-rutas'
import type { RepositorioPicking } from './repositorio-picking'
import type { RepositorioReservas } from './repositorio-reservas'
import type { RepositorioBajas } from './repositorio-bajas'
import type { RepositorioDocumentos } from './repositorio-documentos'
import type { RepositorioDocumentacion } from './repositorio-documentacion'
import type { RepositorioEmbalaje } from './repositorio-embalaje'
import type { RepositorioCarga } from './repositorio-carga'
import type { RepositorioCierreRuta } from './repositorio-cierre-ruta'
import type { RepositorioMisRutas } from './repositorio-mis-rutas'
import type { RepositorioInspecciones } from './repositorio-inspecciones'
import type { RepositorioStockCliente } from './repositorio-stock-cliente'
import type { RepositorioSeguimiento } from './repositorio-seguimiento'
import type { RepositorioLiberacion } from './repositorio-liberacion'
import type { RepositorioSalidaManual } from './repositorio-salida-manual'
import type { RepositorioPiloto } from './repositorio-piloto'
import type { RepositorioInventario } from './repositorio-inventario'
import type { RepositorioTransportistas } from './repositorio-transportistas'
import type { RepositorioFacturacion } from './repositorio-facturacion'
import type { RepositorioDevoluciones } from './repositorio-devoluciones'
import type { DatosRegulatorios, EntradaProducto } from '@/domain/productos'
import type { CambioEntrada, Decision, EntradaSolicitud, TipoIngreso } from '@/domain/entradas'
import type {
  AlertaVista, ColaDT, DatosEdicionRecepcion, DatosOrganolepticaGuardar, DatosVerificacion, ExpedienteVista, FirmaEntrada,
  OcPendiente, OrganolepticaVista, PosicionDestino, ResumenExpediente, SolicitudDetalle, SolicitudResumen,
} from '@/domain/entradas-vistas'
import type { ResultadoBusqueda } from '@/domain/panorama'

export interface Actor {
  id: string
  nombre: string
  roles: Rol[]
}

export type ResultadoAccion<T = unknown> =
  | ({ ok: true } & T)
  | { ok: false; mensaje: string; errores?: Record<string, string> }

/**
 * Puerto de datos del WMS. Hay dos adaptadores con la MISMA interfaz:
 *  · demo     → datos de prueba en memoria (solo Preview / local con WMS_DEMO_LOCAL=1);
 *  · supabase → el schema `wms` del proyecto consolidado (RLS por persona).
 */
export interface ConteoAlertas { direccion_tecnica: number; jefe_almacen: number; asistente_dt: number; jefe_transporte: number }

export interface Repositorio extends RepositorioInventario, RepositorioOperacion, RepositorioPedidos, RepositorioRutas, RepositorioPicking, RepositorioReservas, RepositorioDocumentos, RepositorioDocumentacion, RepositorioEmbalaje, RepositorioCarga, RepositorioBajas, RepositorioCierreRuta, RepositorioLiberacion, RepositorioSalidaManual, RepositorioCambioPedido, RepositorioPiloto, RepositorioMisRutas, RepositorioSeguimiento, RepositorioInspecciones, RepositorioStockCliente, RepositorioTransportistas, RepositorioFacturacion, RepositorioDevoluciones {
  panorama(): Promise<Panorama>
  auditoria(limite?: number): Promise<EventoAuditoria[]>
  /** 0094: ¿la persona ve o cambia los colores internos del stock? */
  accesoColoresStock(actor: Actor): Promise<import('@/domain/colores-stock').AccesoColores>
  coloresStock(actor: Actor): Promise<import('@/domain/colores-stock').ColorDeStock[]>
  /** Pone, cambia o quita (null) el color de un lote en un estado. Es una etiqueta: no mueve ni bloquea stock. */
  marcarColorStock(loteId: string, estado: import('@/domain/tipos').Estado, color: import('@/domain/colores-stock').ColorStock | null, actor: Actor): Promise<ResultadoAccion>
  /** 0095: productos de un cliente de almacenamiento (no pasan por Compras). Todo o nada. */
  crearProductosCliente(propietarioId: string, productos: import('@/domain/productos-cliente').ProductoCliente[], actor: Actor): Promise<ResultadoAccion>
  crearProducto(entrada: EntradaProducto, actor: Actor): Promise<ResultadoAccion<{ id: string }>>
  /** D-37: Katia o Sandra editan los datos regulatorios; rige de inmediato y cada cambio queda con su motivo. Devuelve cuántos campos cambiaron. */
  editarRegulatorio(id: string, datos: DatosRegulatorios, motivo: string, actor: Actor): Promise<ResultadoAccion<{ cambios: number }>>
  /** D-196: Dirección Técnica (o su asistente) valida un producto dado de alta o editado por el Administrador; sin eso no se aprueban sus lotes. */
  validarProducto(id: string, actor: Actor): Promise<ResultadoAccion>
  /** Historial de cambios regulatorios de un producto, del más reciente al más antiguo. */
  historialRegulatorio(id: string): Promise<CambioRegulatorio[]>
  /** 0071 (excepción PIL-8 aprobada por Gerencia): Katia o Sandra cambian SOLO el nombre del producto en el catálogo de Compras; motivo obligatorio e historial. */
  renombrarProducto(id: string, nombre: string, motivo: string, actor: Actor): Promise<ResultadoAccion<{ cambio: boolean }>>
  /** Historial de nombres de un producto, del más reciente al más antiguo. */
  historialNombre(id: string): Promise<import('@/domain/productos').CambioNombreProducto[]>
  /** 0071: Dirección Técnica o el Administrador eligen qué datos de la ficha bloquean aprobar un lote (el registro y su vencimiento siempre). */
  cambiarCamposFichaObligatorios(campos: import('@/domain/regulatorio').CampoFicha[], actor: Actor): Promise<ResultadoAccion>

  // ── Entradas: la solicitud es la entidad primaria (su id es el de /entradas/[id]) ───────────────
  /** Órdenes de compra de Compras (solo lectura) con saldo por recibir, para preparar una solicitud. */
  ocsPendientes(): Promise<OcPendiente[]>
  /** Dónde se puede dejar lo que llega: Cuarentena (compras y clientes) o Devoluciones (devoluciones). */
  posicionesDestino(tipo: TipoIngreso): Promise<PosicionDestino[]>
  listarSolicitudes(): Promise<SolicitudResumen[]>
  obtenerSolicitud(id: string): Promise<SolicitudDetalle | null>
  crearSolicitud(entrada: EntradaSolicitud, autorizar: boolean, actor: Actor): Promise<ResultadoAccion<{ id: string; numero: string }>>
  autorizarSolicitud(id: string, actor: Actor): Promise<ResultadoAccion>
  /** Corrige la solicitud en el MISMO correlativo (sin límite de vueltas); después de autorizada exige motivo. */
  ajustarSolicitud(id: string, cambios: CambioEntrada[], motivo: string | undefined, actor: Actor): Promise<ResultadoAccion<{ version: number }>>
  anularSolicitud(id: string, motivo: string, actor: Actor): Promise<ResultadoAccion>
  /** Registra la llegada con la posición de Cuarentena prevista (por defecto, la primera libre). */
  iniciarRecepcion(id: string, actor: Actor, cuarentenaId?: string, recepcionId?: string): Promise<ResultadoAccion>
  /** Posiciones de Cuarentena para la prevista (A-6 a A-9), con su ocupación. */
  posicionesCuarentena(): Promise<PosicionDestino[]>
  /** Cambia la Cuarentena prevista mientras el acta no se emite. */
  elegirCuarentenaPrevista(solicitudId: string, posicionId: string, actor: Actor): Promise<ResultadoAccion>
  /** "Esto es lo que esperamos": coincide, o hay una diferencia que actualiza la solicitud con su motivo. */
  verificarLinea(solicitudId: string, lineaId: string, datos: DatosVerificacion, actor: Actor): Promise<ResultadoAccion<{ verificadas: number; total: number }>>
  editarRecepcion(solicitudId: string, datos: DatosEdicionRecepcion, actor: Actor): Promise<ResultadoAccion>
  generarActa(solicitudId: string, actor: Actor): Promise<ResultadoAccion<{ actaId: string }>>
  firmarActa(actaId: string, firma: FirmaEntrada, actor: Actor): Promise<ResultadoAccion<{ completa: boolean }>>
  anularActa(actaId: string, motivo: string, actor: Actor): Promise<ResultadoAccion>
  reemitirActa(actaId: string, actor: Actor): Promise<ResultadoAccion<{ actaId: string }>>
  confirmarIngreso(solicitudId: string, actor: Actor): Promise<ResultadoAccion>
  /** 0081: corrige la fecha o la hora de un acta ya firmada (recepción u organoléptica) sin tocar lo firmado: queda una fila con el valor anterior y el motivo. */
  ajustarFechaActa(tipo: ActaTipoAjuste, actaId: string, campo: CampoAjuste, valor: string, motivo: string, actor: Actor): Promise<ResultadoAccion>

  // ── Calidad ─────────────────────────────────────────────────────────────
  obtenerOrganoleptica(id: string): Promise<OrganolepticaVista | null>
  guardarOrganoleptica(id: string, datos: DatosOrganolepticaGuardar, enviar: boolean, actor: Actor): Promise<ResultadoAccion>
  decidirOrganoleptica(id: string, decision: Decision, observacion: string | undefined, actor: Actor): Promise<ResultadoAccion>
  /** 0071: Katia firma eligiendo el destino (puede cambiar el que propuso Sandra): Aprobado → Aprobado; Devolución o Baja → Bajas/Rechazados. */
  firmarOrganoleptica(id: string, destino: import('@/domain/entradas').DestinoSugerido, observacion: string | undefined, actor: Actor): Promise<ResultadoAccion>
  colaDireccionTecnica(): Promise<ColaDT>

  // ── 0073: traslado a Aprobados y firma guardada ─────────────────────────
  /** Las tareas «Mover a su ubicación definitiva» abiertas (lo que falta mover se calcula con `tareasDeTraslado`). */
  tareasTraslado(): Promise<import('@/domain/traslado').RegistroTareaTraslado[]>
  /** La firma guardada de la persona con la sesión (nunca la de otra). */
  miFirma(actor: Actor): Promise<import('@/domain/firmas-pendientes').FirmaGuardada | null>
  /** Guarda o reemplaza la firma dibujada (PNG en data URL) de la persona con la sesión. */
  guardarMiFirma(imagen: string, actor: Actor): Promise<ResultadoAccion>

  // ── Alertas ─────────────────────────────────────────────────────────────
  /** Revisa la conciliación con Compras, los traslados vencidos y los vencimientos, y devuelve las alertas. */
  listarAlertas(): Promise<AlertaVista[]>
  /** Cuántas alertas abiertas hay por destinatario (para la insignia del menú; no ejecuta las revisiones). */
  contarAlertasAbiertas(): Promise<ConteoAlertas>
  atenderAlerta(id: string, nota: string | undefined, actor: Actor): Promise<ResultadoAccion>

  // ── Expediente ──────────────────────────────────────────────────────────
  listarExpedientes(): Promise<ResumenExpediente[]>
  obtenerExpediente(id: string): Promise<ExpedienteVista | null>
  agregarDocumento(expedienteId: string, tipo: string, descripcion: string, actor: Actor): Promise<ResultadoAccion>
  agregarFaltante(expedienteId: string, documento: string, responsable: string, actor: Actor): Promise<ResultadoAccion>
  resolverFaltante(faltanteId: string, nota: string | undefined, actor: Actor): Promise<ResultadoAccion>
  cerrarExpediente(expedienteId: string, actor: Actor): Promise<ResultadoAccion>

  /** OC y actas para la búsqueda universal. */
  buscarEntradas(consulta: string): Promise<ResultadoBusqueda[]>

  // ── Piloto F: vencimiento, proveedores y formatos controlados ───────────────────────────────────
  /** Proveedores de Compras (solo lectura) con su marca «vencimiento solo mes y año» (tabla propia del WMS). */
  proveedoresVencimiento(): Promise<{ ruc: string; nombre: string; soloMesAnio: boolean }[]>
  marcarProveedorVencimiento(ruc: string, nombre: string | undefined, soloMesAnio: boolean, motivo: string, actor: Actor): Promise<ResultadoAccion>
  /** Corregir la fecha de un lote ya registrado: Jefe de Almacén o Dirección Técnica, con motivo y con historial. */
  corregirVencimientoLote(loteId: string, fecha: string, motivo: string, actor: Actor): Promise<ResultadoAccion>
  historialVencimientoLote(loteId: string): Promise<import('@/domain/vencimiento').CambioVencimientoLote[]>
  versionesFormato(formato: import('@/domain/formatos').FormatoControlado): Promise<import('@/domain/formatos').VersionFormatoVista[]>
  /** Solo Dirección Técnica: la versión nueva rige desde que se aprueba. */
  aprobarVersionFormato(formato: import('@/domain/formatos').FormatoControlado, version: number, actor: Actor): Promise<ResultadoAccion>
}

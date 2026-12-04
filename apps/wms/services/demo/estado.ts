import type { CambioRegulatorio, EventoAuditoria } from '@/domain/tipos'
import type { Panorama } from '@/domain/panorama'
import type {
  ActaRecepcionVista, AlertaVista, CambioVista, ExpedienteVista, FirmaVista, OcPendiente, OrganolepticaVista, VersionSolicitud,
} from '@/domain/entradas-vistas'
import type { EstadoLineaSolicitud, EstadoSolicitud, TipoIngreso, VerificacionLinea } from '@/domain/entradas'
import { VERSIONES_ORGANOLEPTICA_INICIALES } from '@/domain/formatos'
import { construirPanoramaDemo, sumarDias } from './datos'
import { iniciarInventario, type InvDemo } from './libro'
import type { Actor } from '../repositorio'
import { hoyLima } from '@/lib/hoy-lima'

export interface LineaSolicitudDemo {
  id: string
  ocItemId?: string
  productoId: string
  lote: string
  vence: string
  venceTexto?: string
  ocPedida?: number
  ocSaldo?: number
  comprasRecibidaAntes?: number
  inicial?: number
  cantidad: number
  estadoLinea: EstadoLineaSolicitud
  /** 0070: la línea se quitó de la solicitud con su motivo. */
  retiro?: import('@/domain/recepcion').QuitarLinea
}

/** Una fila por línea de solicitud con cantidad > 0 (la "mercadería que llegó"): refleja la solicitud y se verifica. */
export interface LoteRecepcionDemo {
  id: string
  lineaId: string
  verificacion: VerificacionLinea
  posicionId?: string
  /** Lo que tenía la línea cuando se verificó: si cambia, vuelve a "por verificar". */
  foto: { cantidad: number; lote: string; vence: string }
  /** 0070: el movimiento INGRESO que dejó esta línea en Recepción, y qué dejó (para corregirlo con una reversa vinculada). */
  movimientoId?: string
  enRecepcion?: { posicionId: string; loteId: string; cantidad: number }
}

export interface RecepcionDemo {
  id: string
  confirmado: boolean
  confirmadoEn?: string
  facturaNumero?: string
  temperaturaC?: number
  bultos?: number
  paletas?: number
  placa?: string
  marcaVehiculo?: string
  tipoConteo?: 'MUESTREO' | 'TOTAL' | 'OTROS'
  horaInicio?: string
  horaFin?: string
  verificaciones: Record<string, boolean>
  observaciones?: string
  lotes: LoteRecepcionDemo[]
  /** 0070: posición de Cuarentena prevista. */
  posicionCuarentenaId?: string
  /** 0075: posición de Recepción elegida al registrar la llegada. */
  posicionRecepcionId?: string
}

export interface SolicitudDemo {
  id: string
  numero: string
  tipo: TipoIngreso
  estado: EstadoSolicitud
  propietarioId: string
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
  lineas: LineaSolicitudDemo[]
  versiones: VersionSolicitud[]
  cambios: CambioVista[]
  recepcion?: RecepcionDemo
  expedienteId?: string
  /** OS-5: si es el retorno de una Orden de Salida (recepción tipo devolución). */
  retorno?: import('@/domain/entradas-vistas').RetornoDeSalida
}

export interface ActaDemo extends Omit<ActaRecepcionVista, 'faltan' | 'reemplazaANumero' | 'reemplazadaPorNumero'> {
  solicitudId: string
  /** 0075: firmas de rondas anteriores (la solicitud se corrigió con el acta en borrador). Quedan guardadas pero no cuentan. */
  firmasAnteriores?: ActaDemo['firmas']
}

/** Una OC de Compras (solo lectura en el WMS). `recibida` = lo que Compras tiene registrado hoy; se copia a mano. */
export interface OcDemo extends Omit<OcPendiente, 'items'> {
  items: { ocItemId: string; productoId: string; pedida: number; recibida: number; facturada: number }[]
}

export interface EstadoDemo {
  panorama: Panorama
  auditoria: EventoAuditoria[]
  contador: number
  cambiosRegulatorios: CambioRegulatorio[]
  /** Batch 3: libro mayor, movimientos internos, conteos, ajustes y cargas iniciales. */
  inv: InvDemo
  /** Batch 3b: revisión diaria y programación de conteos (se crea al primer uso). */
  op?: import('./operacion-demo').OpDemo
  /** S3: la bandeja de pedidos (se crea al primer uso). */
  pedidos?: import('./pedidos-demo').PedidosDemoEstado
  /** S4: rutas, salidas por pedido y reservas (se crea al primer uso). */
  desp?: import('./despacho-demo').DespachoDemoEstado
  /** S6a: documentos regulatorios (se crea al primer uso). */
  docs?: import('./documentos-demo').DocsDemoEstado
  /** OS-5: productos con antecedentes de calidad (se evalúan al 100 %). */
  antecedentes?: import('@/domain/muestreo').AntecedenteCalidadVista[]
  /** OS-5: la Orden de Salida ya despachada de la demostración (para probar el retorno) se creó. */
  os5Sembrado?: boolean
  solicitudes: SolicitudDemo[]
  actas: ActaDemo[]
  organolepticas: OrganolepticaVista[]
  alertas: AlertaVista[]
  expedientes: (Omit<ExpedienteVista, 'ingresos'> & { clave: string })[]
  compras: OcDemo[]
  correlativos: Record<string, number>
  /** Desde cuándo está Aprobado cada entrega (para el plazo de "por trasladar"). */
  aprobadoEn: Record<string, string>
  plazoPorTrasladarHoras: number
  /** 0073: tareas «Mover a su ubicación definitiva» (nacen al aprobarse un lote; se cierran con lo verificado). */
  tareasTraslado?: import('@/domain/traslado').RegistroTareaTraslado[]
  /** 0073: firmas guardadas en el perfil (una vigente por persona; el historial queda). */
  firmasUsuario?: { userId: string; imagenRef: string; imagenHash: string; vigente: boolean; creadaEn: string }[]
  /** 0070: horas en Recepción antes de avisar (parámetro `plazo_en_recepcion_horas`). */
  plazoEnRecepcionHoras?: number
  /** Horas sin verificar un movimiento ejecutado antes de avisar al Jefe (`movimiento_sin_verificar_horas`). */
  plazoMovSinVerificarHoras: number
  /** Horas desde el cierre de una solicitud para ver su cantidad física registrada en Compras. */
  plazoRegistroComprasHoras: number
  /** Días antes del vencimiento de un lote en que se alerta (D-30). */
  diasAlertaVencimiento: number
  /** Piloto F1: proveedores con la marca «vencimiento solo mes y año» (por RUC). */
  proveedoresVencimiento: Record<string, { ruc: string; nombre?: string; soloMesAnio: boolean }>
  /** Piloto F1: correcciones auditadas de la fecha de un lote (historial inmutable). */
  cambiosVencimiento: import('@/domain/vencimiento').CambioVencimientoLote[]
  /** Piloto F3: versiones de los formatos controlados. */
  formatos: import('@/domain/formatos').VersionFormatoVista[]
  sembrado?: boolean
  /** SA-1: las órdenes de ejemplo ya se sembraron (o se empezó a sembrarlas). */
  ejemplosSembrados?: boolean
}

export type { FirmaVista }

/** Estado en memoria, por instancia del servidor. En Vercel puede reiniciarse: es una DEMO. */
const g = globalThis as unknown as { __wmsDemo?: EstadoDemo }

export function estado(): EstadoDemo {
  const hoy = hoyLima()
  if (!g.__wmsDemo || g.__wmsDemo.panorama.hoy !== hoy) {
    const panorama = construirPanoramaDemo(hoy)
    const ts = (dias: number, h: string) => `${sumarDias(hoy, dias)}T${h}:00Z`
    g.__wmsDemo = {
      panorama,
      contador: 6,
      cambiosRegulatorios: [],
      inv: iniciarInventario(panorama),
      solicitudes: [], actas: [], organolepticas: [], alertas: [], expedientes: [], compras: [], correlativos: {},
      proveedoresVencimiento: {}, cambiosVencimiento: [],
      formatos: VERSIONES_ORGANOLEPTICA_INICIALES.map((v) => ({ formato: 'ACTA_ORGANOLEPTICA' as const, ...v, ...(v.estado === 'APROBADA' ? { aprobadaEn: new Date().toISOString() } : { propuestaEn: new Date().toISOString() }) })),
      aprobadoEn: {}, plazoPorTrasladarHoras: 24, plazoMovSinVerificarHoras: 24, plazoRegistroComprasHoras: 24, diasAlertaVencimiento: 90,
      auditoria: [
        { id: 6, ts: ts(0, '08:12'), actor: 'Dirección Técnica (demo)', evento: 'regulatorio_editado', entidad: 'producto_regulatorio', entidadId: 'DEMO-019', detalle: 'Registro sanitario actualizado', motivo: 'Renovación del registro' },
        { id: 5, ts: ts(0, '07:40'), actor: 'Asistente DT (demo)', evento: 'producto_creado', entidad: 'productos', entidadId: 'DEMO-020', detalle: 'Alta de producto' },
        { id: 4, ts: ts(-1, '16:05'), actor: 'Administración (demo)', evento: 'update', entidad: 'asignaciones_posicion', entidadId: 'G-7.1', detalle: 'Asignación de AJR Labs registrada desde la adenda (por confirmar firma)' },
        { id: 3, ts: ts(-1, '15:50'), actor: 'Administración (demo)', evento: 'insert', entidad: 'posiciones', entidadId: 'A-27.1', detalle: 'Posición creada: el rack A llega a A-27' },
        { id: 2, ts: ts(-2, '11:20'), actor: 'Administración (demo)', evento: 'insert', entidad: 'propietarios', entidadId: 'AJR_LABS', detalle: 'Propietario creado' },
        { id: 1, ts: ts(-2, '11:00'), actor: 'Administración (demo)', evento: 'insert', entidad: 'usuario_roles', entidadId: 'direccion_tecnica', detalle: 'Rol asignado' },
      ],
    }
  }
  return g.__wmsDemo
}

export function registrar(e: EstadoDemo, actor: Actor, evento: string, entidad: string, entidadId: string, detalle: string, motivo?: string) {
  e.contador += 1
  e.auditoria.unshift({ id: e.contador, ts: new Date().toISOString(), actor: actor.nombre, evento, entidad, entidadId, detalle, motivo })
}


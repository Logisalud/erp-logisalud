import type { SolicitudDetalle } from '@/domain/entradas-vistas'
import type { EleccionTransportista, EmpresaTransportista, EntradaConductor, EntradaEmpresa, EntradaVehiculo } from '@/domain/transportistas'
import type { Actor, ResultadoAccion } from './repositorio'

/** Firma del transportista en el acta: lo escrito (o autocompletado del maestro) y la firma dibujada. */
export interface FirmaTransportista { nombre: string; dni: string; placa: string; imagen: string }

export interface DatosAgregarDesdeActa { transportistaId?: string; empresa?: EntradaEmpresa; vehiculo?: EntradaVehiculo; conductor?: EntradaConductor }

/** Maestro de transportistas de proveedores (0072) y las listas de actas del menú Entradas. */
export interface RepositorioTransportistas {
  /** Todo el maestro (también lo desactivado: la pantalla lo muestra apagado). */
  listarTransportistas(): Promise<EmpresaTransportista[]>
  // Del Jefe de Transporte y el Administrador. Sin `id` es un alta; con `id`, un cambio. Nada se borra: se desactiva.
  guardarTransportista(id: string | undefined, e: EntradaEmpresa, activo: boolean, actor: Actor): Promise<ResultadoAccion<{ id: string }>>
  guardarVehiculoTransportista(transportistaId: string, id: string | undefined, v: EntradaVehiculo, activo: boolean, actor: Actor): Promise<ResultadoAccion<{ id: string }>>
  guardarConductorTransportista(transportistaId: string, id: string | undefined, c: EntradaConductor, activo: boolean, actor: Actor): Promise<ResultadoAccion<{ id: string }>>
  asociarProveedorTransportista(transportistaId: string, ruc: string, nombre: string | undefined, activo: boolean, actor: Actor): Promise<ResultadoAccion>
  /** Desde el acta (quien registra la firma): agrega lo que falta; si ya existe, lo reutiliza. La empresa queda asociada al proveedor de la solicitud. */
  agregarTransportistaDesdeActa(actaId: string, datos: DatosAgregarDesdeActa, actor: Actor): Promise<ResultadoAccion<{ transportistaId: string; vehiculoId?: string; conductorId?: string }>>
  /** La firma del transportista de siempre y, si se eligió del maestro, de qué empresa, vehículo y conductor salió. */
  firmarActaTransportista(actaId: string, firma: FirmaTransportista, eleccion: EleccionTransportista, actor: Actor): Promise<ResultadoAccion<{ completa: boolean }>>
  /** Todas las solicitudes como en su detalle (actas y organolépticas incluidas): de aquí salen las listas de actas. */
  expedientesDeIngreso(): Promise<SolicitudDetalle[]>
}

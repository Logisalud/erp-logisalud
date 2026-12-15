import type { EventoParada, RutaMia, TipoDiferenciaEntrega } from '@/domain/mis-rutas'
import type { Actor, ResultadoAccion } from './repositorio'
import type { ArchivoGuardado } from './repositorio-cierre-ruta'

export interface DatosEventoParada { motivo?: string; recibioNombre?: string; recibioDocumento?: string; foto?: ArchivoGuardado; conforme?: boolean; tipoDiferencia?: TipoDiferenciaEntrega; detalleDiferencia?: string }

/** «Mis rutas» (Fase 4 · P4): las rutas del día de quien conduce o ayuda, y lo que marca en cada parada. Solo ve lo suyo; no lee el inventario. */
export interface RepositorioMisRutas {
  misRutas(actor: Actor, fecha?: string): Promise<RutaMia[]>
  /** El Jefe de Transporte (y quien ve las rutas) revisa la ruta tal como le aparecerá al transportista: solo lectura, sin marcar nada. */
  rutaComoLaVeElTransportista(rutaId: string): Promise<RutaMia | null>
  registrarEventoParada(paradaId: string, evento: EventoParada, datos: DatosEventoParada, actor: Actor): Promise<ResultadoAccion<{ retornoPorOriginar: boolean; rutaPendienteDeCierre: boolean }>>
  /** El cliente ya aceptó: quien conduce deshace el «Rechazado por el cliente» con un motivo (0089). Solo con la ruta sin cerrar y sin caso de devolución abierto. */
  deshacerRechazoParada(paradaId: string, motivo: string, actor: Actor): Promise<ResultadoAccion<object>>
  /** Una foto general de la unidad antes de salir de ruta (0080). No bloquea nada; puede haber más de una. */
  registrarFotoUnidad(rutaId: string, foto: ArchivoGuardado, actor: Actor): Promise<ResultadoAccion<object>>
}

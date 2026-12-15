// Estado en memoria de las devoluciones de la demo, aparte de la clase para que «Mis rutas» lo use sin importar la cadena de repositorios (0089).
import type { AvisoDevolucion, CasoDevolucion } from '@/domain/devoluciones'
import { ahora, nuevoId } from './entradas-demo'
import type { EstadoDemo } from './estado'

export interface EnlaceDemo { id: string; casoId: string; hash: string; creadoEn: number; venceEn: number; revocadoEn?: number; usadoEn?: number }
interface IntentoDemo { ip: string; clave: string; ok: boolean; en: number }
interface DevolucionesDemoEstado { casos: CasoDevolucion[]; avisos: AvisoDevolucion[]; ultimo: Record<number, number>; sembrado: boolean; enlaces: EnlaceDemo[]; intentos: IntentoDemo[] }
export const dev = (e: EstadoDemo): DevolucionesDemoEstado => {
  const d = ((e as EstadoDemo & { devoluciones?: DevolucionesDemoEstado }).devoluciones ??= { casos: [], avisos: [], ultimo: {}, sembrado: false, enlaces: [], intentos: [] })
  d.enlaces ??= []; d.intentos ??= []
  return d
}
/** Aviso a la bandeja de devoluciones que sale de la ruta, sin caso todavía (0089: rechazo en ruta o rechazo deshecho). Lo usa «Mis rutas». */
export function avisarDesdeLaRuta(e: EstadoDemo, tipo: 'RECHAZO_EN_RUTA' | 'RECHAZO_DESHECHO', mensaje: string) {
  dev(e).avisos.push({ id: nuevoId(), tipo, destino: 'aprobador_devoluciones', mensaje, creadoEn: ahora(), leido: false })
}
/** ¿Ya se abrió un caso de devolución de esa orden desde tal momento? (0089: entonces el rechazo ya no se deshace). */
export const casoDeLaOrdenDesde = (e: EstadoDemo, salidaId: string, desde: string) => dev(e).casos.find((c) => c.salidaId === salidaId && c.creadoEn >= desde)

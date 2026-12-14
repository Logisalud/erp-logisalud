import type { AvisoDevolucion, CasoDevolucion, ConteoLinea, EntradaCaso, FacturaCandidata, MotivoDevolucion, ParametrosDevolucion } from '@/domain/devoluciones'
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

export interface ResultadoCasoNuevo { id: string; numero: string; resultado: 'AUTOMATICA' | 'EXCEPCION'; fuera72h: boolean; rechazoTotal: boolean }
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
  crearCasoDevolucion(e: EntradaCaso, actor: Actor): Promise<ResultadoAccion<ResultadoCasoNuevo>>
  decidirExcepcionDevolucion(id: string, aprobar: boolean, motivo: string, actor: Actor): Promise<ResultadoAccion>
  registrarConteoDevolucion(id: string, conteo: ConteoLinea[], actor: Actor): Promise<ResultadoAccion>
  verificarConteoDevolucion(id: string, actor: Actor): Promise<ResultadoAccion>
  registrarNotaDevolucion(id: string, nota: NotaDevolucion, actor: Actor): Promise<ResultadoAccion>
  cerrarTareaBajaGuia(id: string, fecha: string, actor: Actor): Promise<ResultadoAccion>
  /** La bandeja interna: los avisos para los roles de la persona (el Administrador ve todos). */
  avisosDevolucion(actor: Actor): Promise<AvisoDevolucion[]>
  marcarAvisoDevolucion(id: string, actor: Actor): Promise<ResultadoAccion>
  /** Facturas del cliente para sugerir dónde aplicar la nota (solo pista: sin guía ni factura). Las del WMS; el saldo de Cobranzas puede faltar (null). */
  facturasCandidatasDevolucion(ruc: string, actor: Actor): Promise<FacturaCandidata[]>
}

import type { BorradorFactura, ComprobanteManual, GuiaPendienteAnular, ComprobanteVista, ContextoFactura, LineaComprobante, CausaNotaCredito, MotivoNotaCredito, PorFacturarVista, PreciosPedido, TotalesComprobante } from '@/domain/facturacion'
import type { ModoNubefact } from '@/domain/guia-electronica'
import type { Actor, ResultadoAccion } from './repositorio'

/** Facturación desde la pre-guía (0085): Facturación arma la factura con lo despachado y los precios de Pedidos; la nota de crédito sale de una factura emitida. */
export interface RepositorioFacturacion {
  ordenesPorFacturar(actor: Actor): Promise<PorFacturarVista[]>
  /** 0086: guías (o pre-guías) de pedidos que se dejaron fuera de la salida: se anulan y no se facturan. */
  guiasPendientesDeAnular(actor: Actor): Promise<GuiaPendienteAnular[]>
  contextoFactura(salidaId: string, actor: Actor): Promise<ContextoFactura | null>
  /** Los precios de Pedidos al momento de facturar (en la demo, precios de ejemplo). */
  preciosDelPedido(pedidoId: string): Promise<{ ok: true; precios: PreciosPedido } | { ok: false; mensaje: string }>
  comprobantes(actor: Actor): Promise<ComprobanteVista[]>
  comprobante(id: string, actor: Actor): Promise<ComprobanteVista | null>
  crearFactura(b: BorradorFactura, actor: Actor): Promise<ResultadoAccion<{ id: string }>>
  crearNotaCredito(facturaId: string, motivo: MotivoNotaCredito, causa: CausaNotaCredito, sustento: string, lineas: LineaComprobante[], totales: TotalesComprobante, actor: Actor): Promise<ResultadoAccion<{ id: string }>>
  /** 0090: lo fijo de una factura nueva (el texto de las observaciones y el valor referencial de las bonificaciones). */
  parametrosFacturacion(actor: Actor): Promise<{ observaciones: string; referencial: number }>
  /** 0090: «Nueva factura» sin orden (no mueve stock) o «Nueva nota de crédito» de una factura que no está en el WMS. */
  crearComprobanteManual(c: ComprobanteManual, actor: Actor): Promise<ResultadoAccion<{ id: string }>>
  reservarNumeroComprobante(id: string, entorno: ModoNubefact, actor: Actor): Promise<ResultadoAccion<{ serie: string; numero: number; reintento: boolean }>>
  registrarEmisionComprobante(id: string, r: { enlacePdf?: string; enlaceXml?: string; enlaceCdr?: string; hash?: string; aceptada: boolean }, actor: Actor): Promise<ResultadoAccion>
  devolverNumeroComprobante(id: string, error: string, actor: Actor): Promise<ResultadoAccion>
  descartarComprobante(id: string, motivo: string, actor: Actor): Promise<ResultadoAccion>
}

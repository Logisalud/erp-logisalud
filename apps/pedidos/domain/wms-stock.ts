/**
 * Stock del almacén leído del WMS (0087 del WMS). APAGADO hasta el go-live:
 * se enciende con `STOCK_DESDE_WMS=1` cuando Sebas lo diga (el 1-ene-2027,
 * con el stock inicial ya cargado en el WMS). Mientras tanto sigue mandando
 * el archivo diario del almacén (`stock_levels`).
 *
 * Reglas (Sebas, 14-dic-2026):
 * - Cantidad EXACTA: el WMS ya manda solo lo APROBADO en Aprobados, de
 *   Logisalud, menos lo reservado.
 * - Los lotes que vencen en menos de 90 días se cuentan, pero se MARCAN.
 * - Se resta lo que el WMS todavía no asignó (`sin_reservar`) y los pedidos
 *   pendientes de Pedidos que el WMS aún no tomó (los que sí tomó ya están
 *   reservados allá: restarlos acá sería restar dos veces).
 */

export type LoteWms = { codigo: string; lote: string; vence: string | null; cantidad: number; vence_pronto: boolean };
export type RespuestaStockWms = {
  estado: "OK";
  lotes: LoteWms[];
  sin_reservar: { codigo: string; cantidad: number }[];
  pedidos_considerados: string[];
  dias_vence_pronto?: number;
};

/** Pedidos enviados que todavía no salieron: su mercadería ya está prometida. */
export const ESTADOS_PENDIENTES = ["NEW_CUSTOMER_VALIDATION", "COMMERCIAL_EXCEPTION", "ADMINISTRATIVE_EXCEPTION", "READY_FOR_OPERATIONS"] as const;

export type LineaPendiente = { order_id: string; product_id: string; cantidad: number };
export type StockProducto = { disponible: number; vencePronto: number };

export function esRespuestaStockWms(x: unknown): x is RespuestaStockWms {
  const r = x as Partial<RespuestaStockWms> | null;
  return !!r && r.estado === "OK" && Array.isArray(r.lotes) && Array.isArray(r.sin_reservar) && Array.isArray(r.pedidos_considerados);
}

/**
 * Lo que puede vender Pedidos por producto. `vencePronto` son las unidades
 * de lotes que vencen en menos de 90 días (ya incluidas en `disponible`,
 * hasta donde alcance lo que queda). Nunca baja de cero.
 */
export function stockDesdeWms(
  r: RespuestaStockWms,
  productos: readonly { id: string; codigo_interno: string }[],
  pendientes: readonly LineaPendiente[],
): Map<string, StockProducto> {
  const porCodigo = new Map(productos.map((p) => [p.codigo_interno.trim().toUpperCase(), p.id]));
  const total = new Map<string, number>();
  const pronto = new Map<string, number>();
  for (const l of r.lotes) {
    const id = porCodigo.get(l.codigo.trim().toUpperCase());
    if (!id) continue;
    total.set(id, (total.get(id) ?? 0) + Number(l.cantidad));
    if (l.vence_pronto) pronto.set(id, (pronto.get(id) ?? 0) + Number(l.cantidad));
  }
  for (const s of r.sin_reservar) {
    const id = porCodigo.get(s.codigo.trim().toUpperCase());
    if (id) total.set(id, (total.get(id) ?? 0) - Number(s.cantidad));
  }
  const tomados = new Set(r.pedidos_considerados.map(String));
  for (const p of pendientes) {
    if (tomados.has(p.order_id)) continue;
    total.set(p.product_id, (total.get(p.product_id) ?? 0) - Number(p.cantidad));
  }
  const out = new Map<string, StockProducto>();
  for (const [id, t] of Array.from(total)) {
    const disponible = Math.max(0, t);
    out.set(id, { disponible, vencePronto: Math.min(pronto.get(id) ?? 0, disponible) });
  }
  return out;
}

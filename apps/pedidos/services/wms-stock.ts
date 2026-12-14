import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { cleanEnv } from "@/lib/env";
import { ENCABEZADO_FIRMA, ENCABEZADO_HORA, firmar } from "@/lib/wms-firma";
import { ESTADOS_PENDIENTES, esRespuestaStockWms, stockDesdeWms, type LineaPendiente, type StockProducto } from "@/domain/wms-stock";

/** La ruta que se firma: la del WMS SIN su basePath `/wms` (la misma cadena firma el WMS). */
export const RUTA_STOCK_WMS = "/api/integracion/stock-pedidos";

/** Apagado hasta que Sebas lo diga: `STOCK_DESDE_WMS=1` en Vercel. */
export const stockDesdeWmsActivo = () => cleanEnv(process.env.STOCK_DESDE_WMS) === "1";

export type LecturaStockWms = { ok: true; stock: Map<string, StockProducto> } | { ok: false; motivo: string };

/**
 * GET firmado al WMS (`WMS_URL`, la base pública del WMS con su `/wms`, y
 * el mismo `WMS_PEDIDOS_SECRETO`). Nunca imprime el secreto.
 */
export async function leerStockWms(o: { fetchFn?: typeof fetch; ahora?: Date; base?: string; secreto?: string } = {}): Promise<LecturaStockWms> {
  const base = o.base ?? cleanEnv(process.env.WMS_URL);
  const secreto = o.secreto ?? cleanEnv(process.env.WMS_PEDIDOS_SECRETO);
  if (!base || !secreto) return { ok: false, motivo: "La conexión con el WMS no está configurada." };
  const hora = String(Math.floor((o.ahora ?? new Date()).getTime() / 1000));
  const control = new AbortController();
  const t = setTimeout(() => control.abort(), 8_000);
  try {
    const r = await (o.fetchFn ?? fetch)(`${base.replace(/\/$/, "")}${RUTA_STOCK_WMS}`, {
      method: "GET",
      cache: "no-store",
      signal: control.signal,
      headers: { accept: "application/json", [ENCABEZADO_HORA]: hora, [ENCABEZADO_FIRMA]: firmar(secreto, "GET", RUTA_STOCK_WMS, "", hora) },
    });
    if (!r.ok) return { ok: false, motivo: `El WMS respondió ${r.status}.` };
    const j: unknown = await r.json();
    if (!esRespuestaStockWms(j)) return { ok: false, motivo: "La respuesta del WMS no trae el stock." };
    const [productos, pendientes] = await Promise.all([productosPorCodigo(), lineasPendientes()]);
    return { ok: true, stock: stockDesdeWms(j, productos, pendientes) };
  } catch {
    return { ok: false, motivo: "El WMS no respondió." };
  } finally {
    clearTimeout(t);
  }
}

const PAGINA = 1000;

async function productosPorCodigo(): Promise<{ id: string; codigo_interno: string }[]> {
  const db = createAdminClient();
  const out: { id: string; codigo_interno: string }[] = [];
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await db.from("products").select("id, codigo_interno").order("id").range(desde, desde + PAGINA - 1);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as { id: string; codigo_interno: string }[]));
    if ((data ?? []).length < PAGINA) return out;
  }
}

/** Las líneas de los pedidos enviados que todavía no salieron (de todos los vendedores: por eso el cliente admin). */
async function lineasPendientes(): Promise<LineaPendiente[]> {
  const db = createAdminClient();
  const out: LineaPendiente[] = [];
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await db
      .from("order_items")
      .select("id, order_id, product_id, cantidad, orders!inner(estado)")
      .in("orders.estado", [...ESTADOS_PENDIENTES])
      .order("id")
      .range(desde, desde + PAGINA - 1);
    if (error) throw new Error(error.message);
    const filas = (data ?? []) as unknown as { order_id: string; product_id: string; cantidad: number | string }[];
    out.push(...filas.map((f) => ({ order_id: f.order_id, product_id: f.product_id, cantidad: Number(f.cantidad) })));
    if (filas.length < PAGINA) return out;
  }
}

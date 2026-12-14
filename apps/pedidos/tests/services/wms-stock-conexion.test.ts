import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => {
  const filas: Record<string, unknown[]> = {
    products: [{ id: "p1", codigo_interno: "DHP001" }],
    order_items: [{ order_id: "o1", product_id: "p1", cantidad: 3 }],
  };
  const consulta = (tabla: string) => {
    const q: Record<string, unknown> = {};
    for (const m of ["select", "in", "order"]) q[m] = () => q;
    q.range = async () => ({ data: filas[tabla], error: null });
    return q;
  };
  return { createAdminClient: () => ({ from: consulta }) };
});

import { ENCABEZADO_FIRMA, ENCABEZADO_HORA, verificar } from "@/lib/wms-firma";
import { leerStockWms, RUTA_STOCK_WMS } from "@/services/wms-stock";

const SECRETO = "secreto-de-prueba";
const ahora = new Date("2027-01-02T15:00:00Z");

describe("conexión firmada Pedidos → WMS para el stock", () => {
  it("firma la ruta del WMS sin su basePath y calcula el stock con la respuesta", async () => {
    const fetchFn = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
      expect(String(url)).toBe("https://wms.example/wms/api/integracion/stock-pedidos");
      const h = init!.headers as Record<string, string>;
      // lo mismo que verifica el WMS (services/pedidos/stock-hacia-pedidos.ts)
      expect(verificar(SECRETO, "GET", RUTA_STOCK_WMS, "", h[ENCABEZADO_HORA], h[ENCABEZADO_FIRMA], ahora)).toEqual({ ok: true });
      return new Response(JSON.stringify({ estado: "OK", lotes: [{ codigo: "DHP001", lote: "A", vence: "2027-02-10", cantidad: 10, vence_pronto: true }], sin_reservar: [], pedidos_considerados: [] }), { status: 200 });
    });
    const r = await leerStockWms({ fetchFn: fetchFn as unknown as typeof fetch, ahora, base: "https://wms.example/wms/", secreto: SECRETO });
    expect(r.ok && r.stock.get("p1")).toEqual({ disponible: 7, vencePronto: 7 });
  });

  it("apagado en el WMS o sin configurar: no inventa stock", async () => {
    const apagado = vi.fn(async () => new Response(JSON.stringify({ estado: "APAGADO" }), { status: 503 }));
    expect(await leerStockWms({ fetchFn: apagado as unknown as typeof fetch, ahora, base: "https://wms.example/wms", secreto: SECRETO })).toEqual({ ok: false, motivo: "El WMS respondió 503." });
    expect((await leerStockWms({ base: "", secreto: "" })).ok).toBe(false);
  });
});

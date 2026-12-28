import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { firmar } from "@/lib/wms-firma";

const stock = vi.fn();
const productos = vi.fn();
vi.mock("@/services/stock", () => ({ stockParaVender: () => stock() }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({ select: () => ({ in: (_c: string, codigos: string[]) => productos(codigos) }) }),
  }),
}));

import { GET } from "@/app/api/integracion/estrella/stock/route";

// Secreto FICTICIO: solo para estas pruebas.
const SECRETO = "secreto-de-prueba-no-real";
const RUTA = "/api/integracion/estrella/stock";

function pedir(query: string, o: { firma?: string; hora?: string; sinFirma?: boolean; firmada?: string } = {}) {
  const hora = o.hora ?? String(Math.floor(Date.now() / 1000));
  const headers: Record<string, string> = { "x-wms-timestamp": hora };
  if (!o.sinFirma) headers["x-wms-firma"] = o.firma ?? firmar(SECRETO, "GET", RUTA + (o.firmada ?? query), "", hora);
  return new NextRequest("https://pedidos.example.test" + RUTA + query, { headers });
}

describe("GET /api/integracion/estrella/stock", () => {
  beforeEach(() => {
    stock.mockReset().mockResolvedValue(new Map([["a", { disponible: 14, vencePronto: 0 }]]));
    productos.mockReset().mockResolvedValue({
      data: [{ id: "a", codigo_interno: "DRN002" }, { id: "b", codigo_interno: "PLGS09" }],
      error: null,
    });
    vi.stubEnv("ESTRELLA_STOCK_SECRETO", SECRETO);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("devuelve cantidad, cero sin fila de stock, y aparta los desconocidos", async () => {
    const r = await GET(pedir("?codigos=DRN002,PLGS09,NOEXISTE"));
    expect(r.status).toBe(200);
    expect(r.headers.get("cache-control")).toBe("no-store");
    expect(await r.json()).toMatchObject({
      productos: [{ codigo: "DRN002", disponible: 14 }, { codigo: "PLGS09", disponible: 0 }],
      desconocidos: ["NOEXISTE"],
    });
  });

  it("firma falsa o de otra lista: 403 y no lee nada", async () => {
    expect((await GET(pedir("?codigos=DRN002", { firma: "sha256=" + "0".repeat(64) }))).status).toBe(403);
    expect((await GET(pedir("?codigos=DRN002", { firmada: "?codigos=OTRO" }))).status).toBe(403);
    expect(stock).not.toHaveBeenCalled();
  });

  it("sin firma 401; vencida 403; sin secreto 503", async () => {
    expect((await GET(pedir("?codigos=DRN002", { sinFirma: true }))).status).toBe(401);
    expect((await GET(pedir("?codigos=DRN002", { hora: String(Math.floor(Date.now() / 1000) - 400) }))).status).toBe(403);
    vi.stubEnv("ESTRELLA_STOCK_SECRETO", "");
    expect((await GET(pedir("?codigos=DRN002"))).status).toBe(503);
    expect(stock).not.toHaveBeenCalled();
  });

  it("el secreto del WMS no abre esta ruta", async () => {
    vi.stubEnv("ESTRELLA_STOCK_SECRETO", "otro-secreto");
    vi.stubEnv("WMS_PEDIDOS_SECRETO", SECRETO);
    expect((await GET(pedir("?codigos=DRN002"))).status).toBe(403);
  });

  it("lista vacía o con caracteres raros: 400", async () => {
    expect((await GET(pedir(""))).status).toBe(400);
    expect((await GET(pedir("?codigos=A;B"))).status).toBe(400);
  });

  it("stock vacío no se toma como almacén vacío: 500", async () => {
    stock.mockResolvedValue(new Map());
    expect((await GET(pedir("?codigos=DRN002"))).status).toBe(500);
  });
});

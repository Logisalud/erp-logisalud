import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { firmar } from "@/lib/wms-firma";

const recibir = vi.fn();
vi.mock("@/services/wms-eventos", () => ({ recibirEventoWms: (c: unknown) => recibir(c) }));

import { POST } from "@/app/api/integracion/wms/eventos/route";

// Secreto FICTICIO: solo para estas pruebas.
const SECRETO = "secreto-de-prueba-no-real";
const RUTA = "/api/integracion/wms/eventos";
const EVENTO_ID = "3f2504e0-4f89-11d3-9a0c-0305e82c3301";

const CUERPO = JSON.stringify({
  evento_id: EVENTO_ID,
  tipo: "GUIA_EMITIDA",
  guia: "TTT1-00000002",
  entorno: "PRODUCCION",
  pedido_numero: "642",
});

function pedir(opts: { cuerpo?: string; hora?: string; firma?: string | null; sinHora?: boolean; sinFirma?: boolean } = {}) {
  const cuerpo = opts.cuerpo ?? CUERPO;
  const hora = opts.hora ?? String(Math.floor(Date.now() / 1000));
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (!opts.sinHora) headers["x-wms-timestamp"] = hora;
  if (!opts.sinFirma) headers["x-wms-firma"] = opts.firma ?? firmar(SECRETO, "POST", RUTA, cuerpo, hora);
  return new NextRequest("https://pedidos.example.test" + RUTA, { method: "POST", headers, body: cuerpo });
}

describe("POST /api/integracion/wms/eventos", () => {
  beforeEach(() => {
    recibir.mockReset();
    recibir.mockResolvedValue({ estado: "GUARDADO", eventoId: EVENTO_ID, aplicado: false, motivo: null });
    vi.stubEnv("WMS_PEDIDOS_SECRETO", SECRETO);
  });
  afterEach(() => vi.unstubAllEnvs());

  it("con firma válida guarda el aviso y responde 200", async () => {
    const r = await POST(pedir());
    expect(r.status).toBe(200);
    await expect(r.json()).resolves.toMatchObject({ recibido: true, duplicado: false, evento_id: EVENTO_ID });
    expect(recibir).toHaveBeenCalledOnce();
  });

  it("la firma cubre el CUERPO: cambiarlo invalida la firma", async () => {
    const hora = String(Math.floor(Date.now() / 1000));
    const firmaDeOtroCuerpo = firmar(SECRETO, "POST", RUTA, JSON.stringify({ otra: "cosa" }), hora);
    const r = await POST(pedir({ hora, firma: firmaDeOtroCuerpo }));
    expect(r.status).toBe(403);
    expect(recibir).not.toHaveBeenCalled();
  });

  it("sin encabezados de firma responde 401 y no toca la base", async () => {
    const r = await POST(pedir({ sinHora: true, sinFirma: true }));
    expect(r.status).toBe(401);
    expect(recibir).not.toHaveBeenCalled();
  });

  it("una firma vieja no se puede repetir (fuera de la ventana de 5 minutos)", async () => {
    const vieja = String(Math.floor(Date.now() / 1000) - 600);
    const r = await POST(pedir({ hora: vieja, firma: firmar(SECRETO, "POST", RUTA, CUERPO, vieja) }));
    expect(r.status).toBe(403);
    expect(recibir).not.toHaveBeenCalled();
  });

  it("sin el secreto configurado rechaza todo con 503 (falla cerrada)", async () => {
    vi.stubEnv("WMS_PEDIDOS_SECRETO", "");
    const r = await POST(pedir());
    expect(r.status).toBe(503);
    expect(recibir).not.toHaveBeenCalled();
  });

  it("un reintento del mismo aviso responde 200: así el WMS deja de reintentar", async () => {
    recibir.mockResolvedValue({ estado: "DUPLICADO", eventoId: EVENTO_ID });
    const r = await POST(pedir());
    expect(r.status).toBe(200);
    await expect(r.json()).resolves.toMatchObject({ recibido: true, duplicado: true });
  });

  it("un JSON roto se acepta con 200 y motivo, en vez de dejar al WMS en un bucle", async () => {
    const roto = "{ esto no es json";
    const hora = String(Math.floor(Date.now() / 1000));
    const r = await POST(pedir({ cuerpo: roto, hora, firma: firmar(SECRETO, "POST", RUTA, roto, hora) }));
    expect(r.status).toBe(200);
    await expect(r.json()).resolves.toMatchObject({ recibido: false, motivo: "CUERPO_INVALIDO" });
    expect(recibir).not.toHaveBeenCalled();
  });

  it("si la base falla responde 500: ahí sí vale la pena reintentar", async () => {
    recibir.mockResolvedValue({ estado: "ERROR", motivo: "boom" });
    const r = await POST(pedir());
    expect(r.status).toBe(500);
    // El error de la base no se filtra hacia afuera.
    await expect(r.json()).resolves.not.toMatchObject({ motivo: "boom" });
  });
});

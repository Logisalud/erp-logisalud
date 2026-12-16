import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Qué se hace con un aviso del WMS: cuándo cierra el pedido y cuándo no.
 * La regla de negocio vive en `pedidos.despachar_desde_wms`; acá se fija
 * cuándo se la llama y qué se guarda en la bandeja.
 */

const rpc = vi.fn();
const insert = vi.fn();
const update = vi.fn();
const eq = vi.fn();
const maybeSingle = vi.fn();

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      insert,
      update: (v: unknown) => { update(v); return { eq }; },
      select: () => ({ eq: () => ({ maybeSingle }) }),
    }),
    rpc: (n: string, a: unknown) => rpc(n, a),
  }),
}));

import { recibirEventoWms } from "@/services/wms-eventos";

const EVENTO_ID = "3f2504e0-4f89-11d3-9a0c-0305e82c3301";
const PEDIDO_ID = "4f017e4d-3ad7-43ca-8fc9-d1e383578a8f";

const aviso = (extra: Record<string, unknown> = {}) => ({
  evento_id: EVENTO_ID,
  tipo: "GUIA_EMITIDA",
  guia: "TTT1-00000002",
  entorno: "PRODUCCION",
  pedido_id: PEDIDO_ID,
  pedido_numero: "642",
  lineas: [{ producto_codigo: "DHP202", lote: "NESG152", vence: "2027-04-30", cantidad: 8 }],
  ...extra,
});

describe("recibirEventoWms", () => {
  beforeEach(() => {
    for (const f of [rpc, insert, update, eq, maybeSingle]) f.mockReset();
    insert.mockResolvedValue({ error: null });
    eq.mockResolvedValue({ error: null });
    rpc.mockResolvedValue({ data: { resultado: "DESPACHADO" }, error: null });
  });

  it("un GUIA_EMITIDA de producción cierra el pedido", async () => {
    const r = await recibirEventoWms(aviso());
    expect(r).toMatchObject({ estado: "GUARDADO", aplicado: true });
    expect(rpc).toHaveBeenCalledWith("despachar_desde_wms", expect.objectContaining({
      p_order_id: PEDIDO_ID,
      p_guia: "TTT1-00000002",
    }));
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ aplicado: true }));
  });

  it("un aviso de PRUEBA se guarda pero NO toca el pedido", async () => {
    const r = await recibirEventoWms(aviso({ entorno: "PRUEBA" }));
    expect(r).toMatchObject({ estado: "GUARDADO", aplicado: false });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("un aviso del SIMULADOR tampoco toca el pedido", async () => {
    await recibirEventoWms(aviso({ entorno: "SIMULADOR" }));
    expect(rpc).not.toHaveBeenCalled();
  });

  it("un GUIA_ANULADA limpia la guía del pedido", async () => {
    rpc.mockResolvedValue({ data: { resultado: "GUIA_ANULADA" }, error: null });
    const r = await recibirEventoWms(aviso({ tipo: "GUIA_ANULADA", caso: 2, motivo: "Error en la dirección" }));
    expect(r).toMatchObject({ aplicado: true });
    expect(rpc).toHaveBeenCalledWith("anular_guia_del_pedido", expect.objectContaining({
      p_order_id: PEDIDO_ID,
      p_guia: "TTT1-00000002",
      p_caso: "2",
      p_motivo: "Error en la dirección",
    }));
  });

  it("anular una guía que el pedido ya había reemplazado no es un error", async () => {
    rpc.mockResolvedValue({ data: { resultado: "NO_ERA_LA_VIGENTE", guia_vigente: "TTT1-12" }, error: null });
    const r = await recibirEventoWms(aviso({ tipo: "GUIA_ANULADA" }));
    expect(r).toMatchObject({ aplicado: true });
    if (r.estado === "GUARDADO") expect(r.motivo).toContain("TTT1-12");
  });

  it("la guía de reemplazo se registra sobre un despacho ya hecho", async () => {
    rpc.mockResolvedValue({ data: { resultado: "GUIA_REEMPLAZADA" }, error: null });
    const r = await recibirEventoWms(aviso());
    expect(r).toMatchObject({ aplicado: true });
    if (r.estado === "GUARDADO") expect(r.motivo).toContain("reemplazo");
  });

  it("un tipo que todavía no se aplica se guarda y no llama a nada", async () => {
    const r = await recibirEventoWms(aviso({ tipo: "ESTADO_LOGISTICO" }));
    expect(r).toMatchObject({ aplicado: false });
    expect(rpc).not.toHaveBeenCalled();
  });

  it("si la base rechaza el despacho, el aviso queda guardado con el motivo", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "La guía trae productos que no están en el pedido: XYZ" } });
    const r = await recibirEventoWms(aviso());
    expect(r).toMatchObject({ estado: "GUARDADO", aplicado: false });
    if (r.estado === "GUARDADO") expect(r.motivo).toContain("no están en el pedido");
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ aplicado: false }));
  });

  it("un pedido que ya estaba despachado cuenta como aplicado, no como error", async () => {
    rpc.mockResolvedValue({ data: { resultado: "YA_DESPACHADO" }, error: null });
    const r = await recibirEventoWms(aviso());
    expect(r).toMatchObject({ aplicado: true });
  });

  it("sin pedido_id lo busca por número", async () => {
    maybeSingle.mockResolvedValue({ data: { id: PEDIDO_ID } });
    await recibirEventoWms(aviso({ pedido_id: null }));
    expect(rpc).toHaveBeenCalledWith("despachar_desde_wms", expect.objectContaining({ p_order_id: PEDIDO_ID }));
  });

  it("un reintento (clave duplicada) no vuelve a despachar", async () => {
    insert.mockResolvedValue({ error: { code: "23505" } });
    const r = await recibirEventoWms(aviso());
    expect(r).toMatchObject({ estado: "DUPLICADO" });
    expect(rpc).not.toHaveBeenCalled();
  });
});

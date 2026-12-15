import { describe, expect, it } from "vitest";
import {
  esEntornoDePrueba,
  esTipoConocido,
  interpretarEvento,
  motivoParaNoAplicar,
} from "@/domain/wms-eventos";

const EVENTO_ID = "3f2504e0-4f89-11d3-9a0c-0305e82c3301";

const guiaEmitida = (extra: Record<string, unknown> = {}) => ({
  evento_id: EVENTO_ID,
  tipo: "GUIA_EMITIDA",
  creado_en: "2026-12-11T10:00:00Z",
  guia: "TTT1-00000002",
  origen: "NUBEFACT",
  entorno: "PRODUCCION",
  pedido_id: "4f017e4d-3ad7-43ca-8fc9-d1e383578a8f",
  pedido_numero: "642",
  lineas: [{ producto_codigo: "DHP202", lote: "NESG152", vence: "2027-04-30", cantidad: 8 }],
  ...extra,
});

describe("interpretarEvento", () => {
  it("lee un GUIA_EMITIDA real del WMS", () => {
    const r = interpretarEvento(guiaEmitida());
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.evento.eventoId).toBe(EVENTO_ID);
    expect(r.evento.tipo).toBe("GUIA_EMITIDA");
    expect(r.evento.guia).toBe("TTT1-00000002");
    expect(r.evento.pedidoNumero).toBe("642");
    // El payload se guarda entero: lo que hoy no se mira, mañana se mira.
    expect(r.evento.payload.lineas).toHaveLength(1);
  });

  it("acepta un pedido_numero numérico y lo guarda como texto", () => {
    const r = interpretarEvento(guiaEmitida({ pedido_numero: 642 }));
    expect(r.ok && r.evento.pedidoNumero).toBe("642");
  });

  it("descarta un cuerpo que no es un objeto", () => {
    for (const malo of [null, "texto", 42, [], undefined]) {
      const r = interpretarEvento(malo);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.motivo).toBe("CUERPO_INVALIDO");
    }
  });

  it("descarta un aviso sin evento_id, o con uno que no es uuid", () => {
    for (const malo of [{ tipo: "GUIA_EMITIDA" }, { evento_id: "123", tipo: "GUIA_EMITIDA" }]) {
      const r = interpretarEvento(malo);
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.motivo).toBe("SIN_EVENTO_ID");
    }
  });

  it("descarta un aviso sin tipo", () => {
    const r = interpretarEvento({ evento_id: EVENTO_ID });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.motivo).toBe("SIN_TIPO");
  });

  it("acepta un tipo que todavía no conoce, en vez de rechazarlo", () => {
    // El contrato ya anticipa SEGUIMIENTO, ESTADO_LOGISTICO y
    // ENCUESTA_ENTREGA. Rechazarlos haría que el WMS los reintente para
    // siempre; se guardan sin aplicar.
    const r = interpretarEvento(guiaEmitida({ tipo: "ESTADO_LOGISTICO" }));
    expect(r.ok).toBe(true);
    if (r.ok) expect(esTipoConocido(r.evento.tipo)).toBe(false);
  });
});

describe("entorno de prueba", () => {
  it("reconoce SIMULADOR y PRUEBA, en cualquier caja", () => {
    expect(esEntornoDePrueba("SIMULADOR")).toBe(true);
    expect(esEntornoDePrueba("PRUEBA")).toBe(true);
    expect(esEntornoDePrueba("prueba")).toBe(true);
  });

  it("no confunde PRODUCCION ni un entorno vacío", () => {
    expect(esEntornoDePrueba("PRODUCCION")).toBe(false);
    expect(esEntornoDePrueba(null)).toBe(false);
  });
});

describe("motivoParaNoAplicar", () => {
  it("un aviso de PRUEBA nunca se aplica — es la regla del contrato", () => {
    const r = interpretarEvento(guiaEmitida({ entorno: "PRUEBA" }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(motivoParaNoAplicar(r.evento)).toContain("PRUEBA");
  });

  it("un aviso del SIMULADOR tampoco", () => {
    const r = interpretarEvento(guiaEmitida({ entorno: "SIMULADOR" }));
    if (r.ok) expect(motivoParaNoAplicar(r.evento)).toContain("SIMULADOR");
  });

  it("un tipo desconocido queda guardado con su motivo", () => {
    const r = interpretarEvento(guiaEmitida({ tipo: "ESTADO_LOGISTICO" }));
    if (r.ok) expect(motivoParaNoAplicar(r.evento)).toContain("desconocido");
  });

  it("un aviso que no dice a qué pedido va queda sin aplicar", () => {
    const r = interpretarEvento(guiaEmitida({ pedido_id: null, pedido_numero: null }));
    if (r.ok) expect(motivoParaNoAplicar(r.evento)).toContain("pedido");
  });

  it("un GUIA_EMITIDA de producción con su pedido no tiene nada que lo frene", () => {
    const r = interpretarEvento(guiaEmitida());
    if (r.ok) expect(motivoParaNoAplicar(r.evento)).toBeNull();
  });
});

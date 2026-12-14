import { describe, expect, it } from "vitest";
import { stockDesdeWms, type RespuestaStockWms } from "@/domain/wms-stock";
import { etiquetaDeStock } from "@/domain/products";

const productos = [
  { id: "p1", codigo_interno: "DHP001" },
  { id: "p2", codigo_interno: "DHP002" },
];
const r: RespuestaStockWms = {
  estado: "OK",
  lotes: [
    { codigo: "DHP001", lote: "A", vence: "2027-02-10", cantidad: 20, vence_pronto: true },
    { codigo: "dhp001", lote: "B", vence: "2028-01-01", cantidad: 100, vence_pronto: false },
    { codigo: "DHP002", lote: "C", vence: "2028-01-01", cantidad: 5, vence_pronto: false },
    { codigo: "NO-EXISTE", lote: "X", vence: null, cantidad: 9, vence_pronto: false },
  ],
  sin_reservar: [{ codigo: "DHP001", cantidad: 8 }],
  pedidos_considerados: ["ya-en-wms"],
};

describe("stock desde el WMS (apagado hasta el go-live)", () => {
  it("cantidad exacta: lotes menos lo no asignado y los pedidos pendientes que el WMS no tomó", () => {
    const s = stockDesdeWms(r, productos, [
      { order_id: "pendiente", product_id: "p1", cantidad: 10 },
      { order_id: "ya-en-wms", product_id: "p1", cantidad: 50 },   // ya reservado en el WMS: no se resta dos veces
      { order_id: "pendiente", product_id: "p2", cantidad: 9 },    // pide más de lo que hay: queda en 0, no negativo
    ]);
    expect(s.get("p1")).toEqual({ disponible: 102, vencePronto: 20 });
    expect(s.get("p2")).toEqual({ disponible: 0, vencePronto: 0 });
  });

  it("los que vencen pronto se cuentan pero se marcan", () => {
    expect(etiquetaDeStock(102, 20)).toBe("Stock: 102 (20 vencen en menos de 90 días)");
    expect(etiquetaDeStock(102)).toBe("Stock: 102");
    expect(etiquetaDeStock(0, 5)).toBe("Sin stock");
  });
});

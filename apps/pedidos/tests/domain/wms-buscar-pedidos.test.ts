import { describe, expect, it } from "vitest";
import { armarPedidoEncontrado, interpretarConsulta } from "@/domain/wms-buscar-pedidos";

describe("búsqueda de pedidos para la orden tipo A del WMS", () => {
  it("reconoce número, RUC y nombre", () => {
    expect(interpretarConsulta("3611")).toEqual({ tipo: "NUMERO", numero: 3611, texto: "3611" });
    expect(interpretarConsulta("PED-3611")).toMatchObject({ tipo: "NUMERO", numero: 3611 });
    expect(interpretarConsulta("PED-2026-0412")).toMatchObject({ tipo: "NUMERO", numero: 412 });
    expect(interpretarConsulta("20512345671")).toEqual({ tipo: "RUC", texto: "20512345671" });
    expect(interpretarConsulta("  botica  salud ")).toEqual({ tipo: "TEXTO", texto: "botica salud" });
  });
  it("no busca con menos de 3 letras ni deja pasar comodines o comas", () => {
    expect(interpretarConsulta("ab")).toBeNull();
    expect(interpretarConsulta("%%%")).toBeNull();
    expect(interpretarConsulta("sal%ud, sa")).toEqual({ tipo: "TEXTO", texto: "sal ud  sa" });
  });
  it("arma el resultado con lo del pedido primero y lo del cliente de respaldo", () => {
    const r = armarPedidoEncontrado({
      id: "x", numero: 3611, estado: "ADMINISTRATIVE_EXCEPTION", fecha_creacion: "2026-12-14T10:00:00Z",
      razon_social_snapshot: null, direccion_snapshot: "", ubigeo_snapshot: "15011", vendedor_snapshot: null,
      customer: { ruc_o_documento: "10428778184", razon_social: "DIAZ PEREZ MARIA FLOR", direccion_fiscal: "AV. PACHACUTEC 3201" },
      seller: { nombre_completo: "Vendedora Uno" },
    });
    expect(r).toEqual({
      pedidoId: "x", numero: "3611", estado: "ADMINISTRATIVE_EXCEPTION", fecha: "2026-12-14",
      cliente: { ruc: "10428778184", razonSocial: "DIAZ PEREZ MARIA FLOR", direccion: "AV. PACHACUTEC 3201", ubigeo: "" },
      vendedor: "Vendedora Uno",
    });
  });
});

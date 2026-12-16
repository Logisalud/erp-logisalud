import { describe, expect, it } from "vitest";
import { armarClienteParaFactura, armarProductoParaFactura, limpiarBusqueda } from "@/domain/wms-facturar-sin-pedido";

describe("factura sin pedido del WMS", () => {
  it("cliente: RUC, dirección fiscal, vendedora y días de la condición de pago", () => {
    expect(armarClienteParaFactura({
      id: "c1", razon_social: " BOTICA UNO SAC ", ruc_o_documento: "20100000029", direccion_fiscal: "AV. UNO 123", tipo_comprobante_permitido: "FACTURA",
      seller: { nombre_completo: "Vendedora Uno", codigo_representante: "CRP1013" }, payment_term: { nombre: "CRÉDITO 30 DÍAS" },
    })).toEqual({
      clienteId: "c1", nombre: "BOTICA UNO SAC", documento: "20100000029", direccion: "AV. UNO 123", tipoComprobante: "FACTURA",
      vendedor: { nombre: "Vendedora Uno", codigo: "CRP1013" }, condicionPago: { nombre: "CRÉDITO 30 DÍAS", dias: 30 },
    })
    expect(armarClienteParaFactura({ id: "c2", razon_social: "X", ruc_o_documento: "1", direccion_fiscal: " ", tipo_comprobante_permitido: "BOLETA", seller: null, payment_term: null }))
      .toEqual({ clienteId: "c2", nombre: "X", documento: "1", tipoComprobante: "BOLETA" });
  });
  it("producto: precio de la lista o null; inafecto sin IGV; sin perfil, gravado al 18", () => {
    const p = { id: "p", codigo_interno: "P-1", descripcion: "Paracetamol", unidad_medida: null };
    expect(armarProductoParaFactura(p, "12.5", { afectacion_tributaria: "GRAVADO", tasa_aplicable: "18" })).toEqual({ productoCodigo: "P-1", descripcion: "Paracetamol", unidad: "UND", precioUnitario: 12.5, afectacion: "GRAVADO", tasaIgv: 18 });
    expect(armarProductoParaFactura(p, null, { afectacion_tributaria: "INAFECTO", tasa_aplicable: 18 })).toMatchObject({ precioUnitario: null, afectacion: "INAFECTO", tasaIgv: 0 });
    expect(armarProductoParaFactura(p, undefined, null)).toMatchObject({ afectacion: "GRAVADO", tasaIgv: 18 });
  });
  it("búsqueda sin comodines ni comas", () => {
    expect(limpiarBusqueda("a")).toBeNull();
    expect(limpiarBusqueda(" para%ce,tamol ")).toBe("para ce tamol");
  });
});

import { describe, expect, it } from "vitest";
import { armarPreciosPedido, diasDeCondicion, type FilaPrecios } from "@/domain/wms-precios-pedido";

const fila: FilaPrecios = {
  id: "11111111-1111-1111-1111-111111111111",
  numero: 3611,
  razon_social_snapshot: "DIAZ PEREZ MARIA FLOR",
  direccion_snapshot: "AV. ENTREGA 1",
  customer: { razon_social: "DIAZ PEREZ MARIA FLOR", ruc_o_documento: "10428778184", direccion: "AV. PACHACUTEC 3201", tipo_comprobante_permitido: "FACTURA" },
  seller: { nombre_completo: "Vendedora Uno", codigo_representante: "CRP1013" },
  payment_term: { nombre: "CRÉDITO 30 DÍAS" },
  items: [
    { id: "b", cantidad: "3", precio_unitario: "56.43", afectacion_tributaria: "GRAVADO", tasa_igv: "18", product: { codigo_interno: "DHP026", descripcion: "DIPHADIC LONG 100", unidad_medida: "BX" } },
    { id: "a", cantidad: 6, precio_unitario: 0, afectacion_tributaria: "INAFECTO", tasa_igv: 0, product: { codigo_interno: "BOJAM105", descripcion: "DOXAZIN 4MG", unidad_medida: null } },
  ],
};

describe("precios del pedido para el WMS", () => {
  it("arma el contrato con precios con IGV, afectación, vendedora y condición de pago", () => {
    const c = armarPreciosPedido(fila);
    expect(c.numero).toBe("3611");
    expect(c.cliente).toEqual({ nombre: "DIAZ PEREZ MARIA FLOR", documento: "10428778184", direccion: "AV. PACHACUTEC 3201", tipoComprobante: "FACTURA" });
    expect(c.vendedor).toEqual({ nombre: "Vendedora Uno", codigo: "CRP1013" });
    expect(c.condicionPago).toEqual({ nombre: "CRÉDITO 30 DÍAS", dias: 30 });
    expect(c.lineas.map((l) => l.productoCodigo)).toEqual(["BOJAM105", "DHP026"]);
    expect(c.lineas[0]).toMatchObject({ unidad: "UND", precioUnitario: 0, afectacion: "INAFECTO" });
    expect(c.lineas[1]).toMatchObject({ unidad: "BX", cantidad: 3, precioUnitario: 56.43, afectacion: "GRAVADO", tasaIgv: 18 });
  });

  it("contado es cero días", () => {
    expect(diasDeCondicion("CONTADO")).toBe(0);
    expect(diasDeCondicion("Factura a 45 días")).toBe(45);
  });

  it("sin ficha de cliente usa la copia del pedido", () => {
    const c = armarPreciosPedido({ ...fila, customer: null, seller: null, payment_term: null });
    expect(c.cliente.nombre).toBe("DIAZ PEREZ MARIA FLOR");
    expect(c.cliente.direccion).toBe("AV. ENTREGA 1");
    expect(c.vendedor).toBeUndefined();
    expect(c.condicionPago).toBeUndefined();
  });
});

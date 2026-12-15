import { describe, expect, it } from "vitest";
import { armarPedidoContrato, type DatosAuxiliares, type FilaPedido } from "@/domain/wms-pedidos-listos";

/**
 * La versión que el WMS recibe sale de la columna del pedido, no de contar
 * el historial. Es la diferencia entre que el WMS se entere de una edición
 * y que siga preparando lo viejo.
 */

const PEDIDO = "4f017e4d-3ad7-43ca-8fc9-d1e383578a8f";

const fila = (extra: Partial<FilaPedido> = {}): FilaPedido => ({
  id: PEDIDO,
  numero: 642,
  estado: "READY_FOR_OPERATIONS",
  version: 1,
  fecha_envio: "2026-12-11T10:00:00Z",
  fecha_creacion: "2026-12-10",
  updated_at: "2026-12-11T10:00:00Z",
  ubigeo_snapshot: null,
  direccion_snapshot: "Av. Siempre Viva 123",
  razon_social_snapshot: "BOTICA DE PRUEBA",
  vendedor_snapshot: "Vendedora",
  customer: { id: "c1", razon_social: "BOTICA DE PRUEBA", ruc_o_documento: "20512345671" },
  payment_term: { nombre: "Contado" },
  items: [{ id: "i1", cantidad: 8, product: { codigo_interno: "DHP202", descripcion: "Producto", presentacion: null } }],
  ...extra,
}) as FilaPedido;

const aux = (historial: DatosAuxiliares["historial"] = []): DatosAuxiliares =>
  ({ historial, observaciones: [], facturas: [], distritos: {} }) as DatosAuxiliares;

describe("versión del pedido en el contrato con el WMS", () => {
  it("toma la versión de la columna", () => {
    const p = armarPedidoContrato(fila({ version: 4 }), aux());
    expect(p?.version).toBe(4);
  });

  it("una edición sube la versión aunque el historial no se mueva — el agujero que esto cierra", () => {
    // Mismo historial (una sola entrada a «listo»), versión distinta: antes
    // los dos daban 1 y el WMS nunca se enteraba de la edición.
    const historial = [
      { order_id: PEDIDO, estado_nuevo: "READY_FOR_OPERATIONS", motivo: null, fecha: "2026-12-11T09:00:00Z" },
    ] as DatosAuxiliares["historial"];

    expect(armarPedidoContrato(fila({ version: 1 }), aux(historial))?.version).toBe(1);
    expect(armarPedidoContrato(fila({ version: 2 }), aux(historial))?.version).toBe(2);
  });

  it("una fila sin versión cae en 1, no en 0 ni en nulo", () => {
    expect(armarPedidoContrato(fila({ version: null }), aux())?.version).toBe(1);
    expect(armarPedidoContrato(fila({ version: undefined }), aux())?.version).toBe(1);
  });

  it("nunca devuelve una versión menor que 1", () => {
    expect(armarPedidoContrato(fila({ version: 0 }), aux())?.version).toBe(1);
  });
});

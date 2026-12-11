/**
 * Contrato «precios del pedido» con el WMS (aditivo, solo lectura).
 *
 * El WMS arma la factura y la nota de crédito desde la pre-guía (lotes y
 * cantidades despachadas) y necesita los precios, la afectación del IGV, la
 * condición de pago y el código de la vendedora tal como están en Pedidos al
 * momento de facturar. Pedidos sigue siendo el dueño de los precios: el WMS
 * los lee en el momento, no los copia en la bandeja.
 */

export type LineaPrecioContrato = {
  productoCodigo: string;
  descripcion: string;
  unidad: string;
  cantidad: number;
  /** Precio unitario CON IGV incluido (lo que grabó `submit_order`). */
  precioUnitario: number;
  afectacion: "GRAVADO" | "INAFECTO";
  tasaIgv: number;
};

export type PreciosPedidoContrato = {
  pedidoId: string;
  numero: string;
  cliente: {
    nombre: string;
    documento: string;
    direccion?: string;
    tipoComprobante: "FACTURA" | "BOLETA" | "FACTURA_O_BOLETA";
  };
  vendedor?: { nombre?: string; codigo?: string };
  condicionPago?: { nombre: string; dias: number };
  lineas: LineaPrecioContrato[];
};

export type FilaPrecios = {
  id: string;
  numero: number | null;
  razon_social_snapshot: string | null;
  direccion_snapshot: string | null;
  customer: { razon_social: string; ruc_o_documento: string; direccion: string | null; tipo_comprobante_permitido: string } | null;
  seller: { nombre_completo: string | null; codigo_representante: string | null } | null;
  payment_term: { nombre: string } | null;
  items: Array<{
    id: string;
    cantidad: number | string;
    precio_unitario: number | string;
    afectacion_tributaria: string;
    tasa_igv: number | string;
    product: { codigo_interno: string; descripcion: string; unidad_medida: string | null } | null;
  }>;
};

/** «CONTADO» = 0 días; «CRÉDITO 30 DÍAS», «30 días», «Factura a 45» = el primer número que aparezca. */
export function diasDeCondicion(nombre: string): number {
  const m = /(\d{1,3})/.exec(nombre);
  return m ? Number(m[1]) : 0;
}

export function armarPreciosPedido(p: FilaPrecios): PreciosPedidoContrato {
  const tipo = p.customer?.tipo_comprobante_permitido;
  const out: PreciosPedidoContrato = {
    pedidoId: p.id,
    numero: p.numero == null ? "" : String(p.numero),
    cliente: {
      nombre: p.customer?.razon_social ?? p.razon_social_snapshot ?? "",
      documento: p.customer?.ruc_o_documento ?? "",
      tipoComprobante: tipo === "BOLETA" || tipo === "FACTURA_O_BOLETA" ? tipo : "FACTURA",
    },
    lineas: [...p.items]
      .sort((a, b) => a.id.localeCompare(b.id))
      .map((i) => ({
        productoCodigo: i.product?.codigo_interno ?? "",
        descripcion: i.product?.descripcion ?? "",
        unidad: (i.product?.unidad_medida ?? "").trim() || "UND",
        cantidad: Number(i.cantidad),
        precioUnitario: Number(i.precio_unitario),
        afectacion: i.afectacion_tributaria === "INAFECTO" ? "INAFECTO" : "GRAVADO",
        tasaIgv: Number(i.tasa_igv),
      })),
  };
  const direccion = p.customer?.direccion?.trim() || p.direccion_snapshot?.trim();
  if (direccion) out.cliente.direccion = direccion;
  const nombre = p.seller?.nombre_completo?.trim();
  const codigo = p.seller?.codigo_representante?.trim();
  if (nombre || codigo) out.vendedor = { ...(nombre ? { nombre } : {}), ...(codigo ? { codigo } : {}) };
  if (p.payment_term?.nombre) out.condicionPago = { nombre: p.payment_term.nombre, dias: diasDeCondicion(p.payment_term.nombre) };
  return out;
}

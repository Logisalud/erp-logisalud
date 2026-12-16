/**
 * Factura y nota de crédito «sin pedido» del WMS (0090): Facturación busca al cliente y los productos de Pedidos, y el precio sale de la lista
 * del canal del cliente (se puede cambiar en el WMS). SOLO LECTURA; no crea pedidos ni toca stock.
 */
import { diasDeCondicion } from "./wms-precios-pedido";

export const LIMITE_CLIENTES = 8;
export const LIMITE_PRODUCTOS = 15;

export interface FilaClienteFactura {
  id: string;
  razon_social: string | null;
  ruc_o_documento: string | null;
  direccion_fiscal: string | null;
  tipo_comprobante_permitido: string | null;
  seller: { nombre_completo: string | null; codigo_representante: string | null } | null;
  payment_term: { nombre: string | null } | null;
}

export interface ClienteParaFactura {
  clienteId: string;
  nombre: string;
  documento: string;
  direccion?: string;
  tipoComprobante: "FACTURA" | "BOLETA" | "FACTURA_O_BOLETA";
  vendedor?: { nombre?: string; codigo?: string };
  condicionPago?: { nombre: string; dias: number };
}

export function armarClienteParaFactura(f: FilaClienteFactura): ClienteParaFactura {
  const tipo = f.tipo_comprobante_permitido;
  const out: ClienteParaFactura = {
    clienteId: f.id,
    nombre: (f.razon_social ?? "").trim(),
    documento: (f.ruc_o_documento ?? "").trim(),
    tipoComprobante: tipo === "BOLETA" || tipo === "FACTURA_O_BOLETA" ? tipo : "FACTURA",
  };
  const direccion = f.direccion_fiscal?.trim();
  if (direccion) out.direccion = direccion;
  const nombre = f.seller?.nombre_completo?.trim();
  const codigo = f.seller?.codigo_representante?.trim();
  if (nombre || codigo) out.vendedor = { ...(nombre ? { nombre } : {}), ...(codigo ? { codigo } : {}) };
  if (f.payment_term?.nombre) out.condicionPago = { nombre: f.payment_term.nombre, dias: diasDeCondicion(f.payment_term.nombre) };
  return out;
}

export interface FilaProductoFactura {
  id: string;
  codigo_interno: string | null;
  descripcion: string | null;
  unidad_medida: string | null;
}

export interface ProductoParaFactura {
  productoCodigo: string;
  descripcion: string;
  unidad: string;
  /** El precio de la lista del canal del cliente (con IGV). `null`: no está en su lista (se escribe a mano en el WMS). */
  precioUnitario: number | null;
  afectacion: "GRAVADO" | "INAFECTO";
  tasaIgv: number;
}

export function armarProductoParaFactura(
  p: FilaProductoFactura,
  precio: number | string | null | undefined,
  impuesto: { afectacion_tributaria: string; tasa_aplicable: number | string } | null | undefined,
): ProductoParaFactura {
  const inafecto = impuesto?.afectacion_tributaria === "INAFECTO";
  return {
    productoCodigo: (p.codigo_interno ?? "").trim(),
    descripcion: (p.descripcion ?? "").trim(),
    unidad: (p.unidad_medida ?? "").trim() || "UND",
    precioUnitario: precio == null || precio === "" || !Number.isFinite(Number(precio)) ? null : Number(precio),
    afectacion: inafecto ? "INAFECTO" : "GRAVADO",
    tasaIgv: inafecto ? 0 : impuesto ? Number(impuesto.tasa_aplicable) : 18,
  };
}

/** Lo que se busca: sin comodines ni comas (las comas rompen el filtro `or` de PostgREST). `null` si es muy corto. */
export function limpiarBusqueda(q: string): string | null {
  const t = q.trim().replace(/\s+/g, " ").replace(/[%_,()*\\]/g, " ").trim();
  return t.length >= 2 && t.length <= 80 ? t : null;
}

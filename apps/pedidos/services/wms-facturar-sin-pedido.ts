import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { ESTADOS_PARA_PEDIR } from "@/services/customers";
import {
  LIMITE_CLIENTES, LIMITE_PRODUCTOS, armarClienteParaFactura, armarProductoParaFactura,
  type ClienteParaFactura, type FilaClienteFactura, type FilaProductoFactura, type ProductoParaFactura,
} from "@/domain/wms-facturar-sin-pedido";
import {
  ambitoDeDepartamento,
  preciosSegunAmbito,
  type FilaPrecioConAmbito,
} from "@/domain/precio-ambito";

const COLUMNAS_CLIENTE = `id, razon_social, ruc_o_documento, direccion_fiscal, tipo_comprobante_permitido,
  seller:sellers!vendedor_id(nombre_completo, codigo_representante),
  payment_term:payment_terms!condicion_pago_habitual_id(nombre)`;

/** Clientes por RUC (exacto) o razón social, para la factura o nota de crédito sin pedido del WMS. Solo lectura. */
export async function buscarClientesParaWms(texto: string): Promise<ClienteParaFactura[]> {
  const db = createAdminClient();
  let q = db.from("customers").select(COLUMNAS_CLIENTE).in("estado", ESTADOS_PARA_PEDIR);
  q = /^\d{8,11}$/.test(texto) ? q.eq("ruc_o_documento", texto) : q.or(`razon_social.ilike.%${texto}%,nombre_comercial.ilike.%${texto}%`);
  const { data, error } = await q.order("razon_social").limit(LIMITE_CLIENTES);
  if (error) {
    console.error("[wms-buscar-clientes]", error.code, error.message);
    throw new Error(error.message);
  }
  return ((data ?? []) as unknown as FilaClienteFactura[]).map(armarClienteParaFactura);
}

/** Productos activos por código o descripción con el precio de la lista del canal del cliente. `null` si el cliente no existe. */
export async function preciosClienteParaWms(clienteId: string, texto: string): Promise<ProductoParaFactura[] | null> {
  const db = createAdminClient();
  const { data: cliente, error: e1 } = await db.from("customers").select("canal_id").eq("id", clienteId).maybeSingle();
  if (e1) throw new Error(e1.message);
  if (!cliente) return null;
  // El precio puede depender del destino: la dirección activa del cliente
  // decide si le toca el precio general o el de provincia.
  const { data: direccion } = await db
    .from("customer_addresses")
    .select("ubigeo")
    .eq("customer_id", clienteId)
    .eq("estado", "activo")
    .limit(1)
    .maybeSingle();
  const { data: ubigeo } = direccion?.ubigeo
    ? await db.from("ubigeos").select("departamento").eq("codigo_inei", direccion.ubigeo).maybeSingle()
    : { data: null };
  const ambito = ambitoDeDepartamento(ubigeo?.departamento);
  const { data: productos, error: e2 } = await db
    .from("products")
    .select("id, codigo_interno, descripcion, unidad_medida")
    .eq("estado", "activo")
    .or(`codigo_interno.ilike.%${texto}%,descripcion.ilike.%${texto}%`)
    .order("descripcion")
    .limit(LIMITE_PRODUCTOS);
  if (e2) throw new Error(e2.message);
  const filas = (productos ?? []) as FilaProductoFactura[];
  if (!filas.length) return [];
  const ids = filas.map((p) => p.id);
  const [precios, impuestos] = await Promise.all([
    cliente.canal_id == null
      ? Promise.resolve({ data: [] as FilaPrecioConAmbito[], error: null })
      : db.from("price_list_items").select("product_id, precio, ambito").in("product_id", ids).eq("sales_channel_id", cliente.canal_id).is("vigente_hasta", null),
    db.from("product_tax_profiles").select("product_id, afectacion_tributaria, tasa_aplicable").in("product_id", ids).is("vigente_hasta", null),
  ]);
  if (precios.error) throw new Error(precios.error.message);
  if (impuestos.error) throw new Error(impuestos.error.message);
  const precio = preciosSegunAmbito((precios.data ?? []) as FilaPrecioConAmbito[], ambito);
  const impuesto = new Map((impuestos.data ?? []).map((x) => [x.product_id as string, x as { afectacion_tributaria: string; tasa_aplicable: number }]));
  return filas.map((p) => armarProductoParaFactura(p, precio.get(p.id), impuesto.get(p.id)));
}

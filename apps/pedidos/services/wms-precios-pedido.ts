import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { armarPreciosPedido, type FilaPrecios, type PreciosPedidoContrato } from "@/domain/wms-precios-pedido";

/** Los precios de UN pedido para la factura del WMS. Solo lectura; `null` si el pedido no existe. */
export async function cargarPreciosPedidoParaWms(pedidoId: string): Promise<PreciosPedidoContrato | null> {
  const db = createAdminClient();
  const { data, error } = await db
    .from("orders")
    .select(
      `id, numero, razon_social_snapshot, direccion_snapshot,
       customer:customers(razon_social, ruc_o_documento, direccion:direccion_fiscal, tipo_comprobante_permitido),
       seller:sellers(nombre_completo, codigo_representante),
       payment_term:payment_terms(nombre),
       items:order_items(id, cantidad, precio_unitario, afectacion_tributaria, tasa_igv, product:products(codigo_interno, descripcion, unidad_medida))`,
    )
    .eq("id", pedidoId)
    .maybeSingle();
  if (error) {
    console.error("[wms-precios-pedido]", error.code, error.message);
    throw new Error(error.message);
  }
  if (!data) return null;
  return armarPreciosPedido(data as unknown as FilaPrecios);
}

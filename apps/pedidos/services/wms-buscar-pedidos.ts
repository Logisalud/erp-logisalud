import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { armarPedidoEncontrado, LIMITE_RESULTADOS, type ConsultaPedidos, type FilaBusqueda, type PedidoEncontrado } from "@/domain/wms-buscar-pedidos";

const COLUMNAS = `id, numero, estado, fecha_creacion, razon_social_snapshot, direccion_snapshot, ubigeo_snapshot, vendedor_snapshot,
  customer:customers(ruc_o_documento, razon_social, direccion_fiscal),
  seller:sellers(nombre_completo)`;

/** Los pedidos que coinciden, los más recientes primero. Solo lectura; nunca borradores. */
export async function buscarPedidosParaWms(c: ConsultaPedidos): Promise<PedidoEncontrado[]> {
  const db = createAdminClient();
  let q = db.from("orders").select(COLUMNAS).neq("estado", "DRAFT");
  if (c.tipo === "NUMERO") q = q.eq("numero", c.numero);
  else if (c.tipo === "RUC") {
    const { data: clientes, error: e } = await db.from("customers").select("id").eq("ruc_o_documento", c.texto).limit(5);
    if (e) throw new Error(e.message);
    if (!clientes?.length) return [];
    q = q.in("customer_id", clientes.map((x) => x.id));
  }
  else q = q.ilike("razon_social_snapshot", `%${c.texto}%`);
  const { data, error } = await q.order("fecha_creacion", { ascending: false }).order("id").limit(LIMITE_RESULTADOS);
  if (error) {
    console.error("[wms-buscar-pedidos]", error.code, error.message);
    throw new Error(error.message);
  }
  return ((data ?? []) as unknown as FilaBusqueda[]).map(armarPedidoEncontrado);
}

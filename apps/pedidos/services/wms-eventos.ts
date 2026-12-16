import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { interpretarEvento, motivoParaNoAplicar, type EventoWms } from "@/domain/wms-eventos";

/**
 * Guarda en la bandeja de entrada los avisos que manda el WMS.
 *
 * El WMS reintenta hasta que Pedidos responda 2xx, así que lo único que no
 * puede pasar es guardar el mismo aviso dos veces. La garantía está en la
 * clave primaria (`evento_id`), no en un `select` previo: dos reintentos
 * simultáneos pasarían los dos por un chequeo de existencia y escribirían
 * los dos. El conflicto lo resuelve Postgres.
 */

export type ResultadoRecepcion =
  | { estado: "GUARDADO"; eventoId: string; aplicado: boolean; motivo: string | null }
  | { estado: "DUPLICADO"; eventoId: string }
  | { estado: "DESCARTADO"; motivo: string }
  | { estado: "ERROR"; motivo: string };

/**
 * Dado el aviso, el pedido al que se refiere. Puede venir por id o sólo por
 * número.
 */
async function pedidoDelAviso(
  db: ReturnType<typeof createAdminClient>,
  e: EventoWms,
): Promise<string | null> {
  if (e.pedidoId) return e.pedidoId;
  if (!e.pedidoNumero) return null;
  const { data } = await db.from("orders").select("id").eq("numero", Number(e.pedidoNumero)).maybeSingle();
  return (data?.id as string | undefined) ?? null;
}

/**
 * Guía dada de baja. Limpia la guía del pedido para que la de reemplazo
 * —que el contrato dice que va a llegar— se pueda registrar.
 *
 * NO reabre el pedido: volver de DISPATCHED a READY_FOR_OPERATIONS es
 * «anulación de despacho», que `workflows.md` deja fuera de alcance. Y en
 * el caso 3 del contrato la mercadería YA SALIÓ, así que reabrir sería
 * mentir. Lo que decide Pedidos sobre la factura (anularla dentro de los 7
 * días o emitir una nota de crédito) es una decisión de personas, no de
 * esto: el aviso queda guardado con su caso y su motivo.
 */
async function aplicarGuiaAnulada(
  db: ReturnType<typeof createAdminClient>,
  e: EventoWms,
): Promise<{ aplicado: boolean; motivo: string | null }> {
  const orderId = await pedidoDelAviso(db, e);
  if (!orderId) return { aplicado: false, motivo: `No se encontró el pedido ${e.pedidoNumero ?? ""}.`.trim() };

  const p = e.payload as { caso?: unknown; motivo?: unknown };
  const { data, error } = await db.rpc("anular_guia_del_pedido", {
    p_order_id: orderId,
    p_guia: e.guia,
    p_caso: p.caso == null ? null : String(p.caso),
    p_motivo: typeof p.motivo === "string" ? p.motivo : null,
  });
  if (error) return { aplicado: false, motivo: error.message };

  const r = data as { resultado?: string; guia_vigente?: string | null } | null;
  if (r?.resultado === "GUIA_ANULADA") return { aplicado: true, motivo: null };
  if (r?.resultado === "NO_ERA_LA_VIGENTE") {
    // El WMS dio de baja una guía que el pedido ya había reemplazado. Está
    // bien: se deja dicho y no se toca nada.
    return { aplicado: true, motivo: `La guía ${e.guia} ya no era la vigente del pedido (hoy tiene ${r.guia_vigente ?? "ninguna"}).` };
  }
  return { aplicado: false, motivo: `Respuesta inesperada al anular la guía: ${JSON.stringify(data)}` };
}

/** Las líneas de la guía, tal como las manda el WMS. */
type LineaGuia = { producto_codigo?: unknown; lote?: unknown; vence?: unknown; cantidad?: unknown };

/**
 * Cierra el pedido con la guía. Toda la regla está en
 * `pedidos.despachar_desde_wms`: acá sólo se la llama y se traduce lo que
 * conteste. Si la base dice que no, el aviso queda guardado con el motivo y
 * alguien lo mira — nunca se pierde y nunca se cierra a medias.
 */
async function aplicarGuiaEmitida(
  db: ReturnType<typeof createAdminClient>,
  e: EventoWms,
): Promise<{ aplicado: boolean; motivo: string | null }> {
  const lineas = Array.isArray(e.payload.lineas) ? (e.payload.lineas as LineaGuia[]) : [];
  if (lineas.length === 0) return { aplicado: false, motivo: "El aviso no trae líneas de la guía." };

  const orderId = await pedidoDelAviso(db, e);
  if (!orderId) return { aplicado: false, motivo: `No se encontró el pedido ${e.pedidoNumero ?? ""}.`.trim() };

  const { data, error } = await db.rpc("despachar_desde_wms", {
    p_order_id: orderId,
    p_guia: e.guia,
    p_lineas: lineas,
  });

  if (error) return { aplicado: false, motivo: error.message };

  const r = data as { resultado?: string } | null;
  // YA_DESPACHADO también cuenta como aplicado: el pedido está cerrado, que
  // es lo que el aviso pedía. Reintentarlo no va a cambiar nada.
  // GUIA_REEMPLAZADA es el caso de una guía dada de baja y reemitida.
  if (r?.resultado === "DESPACHADO" || r?.resultado === "YA_DESPACHADO" || r?.resultado === "GUIA_REEMPLAZADA") {
    const nota =
      r.resultado === "YA_DESPACHADO" ? "El pedido ya estaba despachado."
      : r.resultado === "GUIA_REEMPLAZADA" ? `Guía de reemplazo ${e.guia} registrada sobre un despacho ya hecho.`
      : null;
    return { aplicado: true, motivo: nota };
  }
  return { aplicado: false, motivo: `Respuesta inesperada al despachar: ${JSON.stringify(data)}` };
}

export async function recibirEventoWms(cuerpo: unknown): Promise<ResultadoRecepcion> {
  const leido = interpretarEvento(cuerpo);
  if (!leido.ok) return { estado: "DESCARTADO", motivo: leido.motivo };

  const e: EventoWms = leido.evento;
  const motivo = motivoParaNoAplicar(e);

  const db = createAdminClient();

  // Se guarda PRIMERO y se aplica después, en dos pasos: si aplicar falla,
  // el aviso ya quedó registrado con su motivo. Al revés se perdería.
  const { error } = await db.from("wms_eventos").insert({
    evento_id: e.eventoId,
    tipo: e.tipo,
    pedido_id: e.pedidoId,
    pedido_numero: e.pedidoNumero,
    guia: e.guia,
    entorno: e.entorno,
    creado_en_wms: e.creadoEn,
    payload: e.payload,
    aplicado: false,
    motivo_no_aplicado: motivo ?? "Recibido, pendiente de aplicar.",
  });

  if (error) {
    // 23505 = clave duplicada. Es un reintento del WMS, no un problema:
    // responder 2xx es lo que corta el reintento.
    if (error.code === "23505") return { estado: "DUPLICADO", eventoId: e.eventoId };
    return { estado: "ERROR", motivo: error.message };
  }

  // Si algo lo frena (entorno de prueba, tipo desconocido, sin pedido), el
  // motivo ya quedó escrito y no se toca el pedido.
  if (motivo !== null) return { estado: "GUARDADO", eventoId: e.eventoId, aplicado: false, motivo };

  if (e.tipo !== "GUIA_EMITIDA" && e.tipo !== "GUIA_ANULADA") {
    return { estado: "GUARDADO", eventoId: e.eventoId, aplicado: false, motivo: `${e.tipo}: todavía no se aplica.` };
  }

  const r = e.tipo === "GUIA_ANULADA" ? await aplicarGuiaAnulada(db, e) : await aplicarGuiaEmitida(db, e);
  await db
    .from("wms_eventos")
    .update({
      aplicado: r.aplicado,
      aplicado_en: r.aplicado ? new Date().toISOString() : null,
      motivo_no_aplicado: r.motivo,
    })
    .eq("evento_id", e.eventoId);

  return { estado: "GUARDADO", eventoId: e.eventoId, aplicado: r.aplicado, motivo: r.motivo };
}

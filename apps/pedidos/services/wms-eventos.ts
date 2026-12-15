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
  | { estado: "GUARDADO"; eventoId: string; aplicado: false; motivo: string | null }
  | { estado: "DUPLICADO"; eventoId: string }
  | { estado: "DESCARTADO"; motivo: string }
  | { estado: "ERROR"; motivo: string };

export async function recibirEventoWms(cuerpo: unknown): Promise<ResultadoRecepcion> {
  const leido = interpretarEvento(cuerpo);
  if (!leido.ok) return { estado: "DESCARTADO", motivo: leido.motivo };

  const e: EventoWms = leido.evento;
  const motivo = motivoParaNoAplicar(e);

  const db = createAdminClient();
  const { error } = await db.from("wms_eventos").insert({
    evento_id: e.eventoId,
    tipo: e.tipo,
    pedido_id: e.pedidoId,
    pedido_numero: e.pedidoNumero,
    guia: e.guia,
    entorno: e.entorno,
    creado_en_wms: e.creadoEn,
    payload: e.payload,
    // Esta pieza solo recibe y guarda. Aplicar el aviso sobre el pedido es
    // la pieza siguiente; hasta entonces el motivo dice por qué no se hizo.
    aplicado: false,
    motivo_no_aplicado: motivo ?? "Recibido. Todavía no se aplica sobre el pedido.",
  });

  if (error) {
    // 23505 = clave duplicada. Es un reintento del WMS, no un problema:
    // responder 2xx es lo que corta el reintento.
    if (error.code === "23505") return { estado: "DUPLICADO", eventoId: e.eventoId };
    return { estado: "ERROR", motivo: error.message };
  }

  return { estado: "GUARDADO", eventoId: e.eventoId, aplicado: false, motivo };
}

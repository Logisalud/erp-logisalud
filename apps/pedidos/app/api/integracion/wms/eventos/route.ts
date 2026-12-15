import { NextRequest, NextResponse } from "next/server";
import { cleanEnv } from "@/lib/env";
import { ENCABEZADO_FIRMA, ENCABEZADO_HORA, verificar } from "@/lib/wms-firma";
import { recibirEventoWms } from "@/services/wms-eventos";

export const dynamic = "force-dynamic";

/**
 * POST /api/integracion/wms/eventos
 *
 * La contraparte de la bandeja de salida del WMS (contrato OS-3:
 * docs/wms/contrato-pedidos-guia.md). El WMS avisa acá cuando emite o anula
 * una guía; su emisor (`apps/wms/services/pedidos/notificar.ts`) ya apunta a
 * esta ruta y venía fallando porque no existía.
 *
 * Misma firma HMAC que `pedidos-listos`, con el mismo secreto
 * (`WMS_PEDIDOS_SECRETO`) — sólo que acá el cuerpo del POST entra en el
 * texto firmado, así que se lee CRUDO y se firma ese texto exacto: volver a
 * serializar el JSON cambiaría un espacio y la firma no daría.
 *
 * Qué responde, y por qué:
 * - 2xx corta el reintento del WMS. Se responde 2xx en todo lo que ya no va
 *   a mejorar reintentando: guardado, duplicado, o un aviso mal formado.
 * - 5xx solo cuando reintentar tiene sentido (la base falló).
 */
export async function POST(req: NextRequest) {
  const cuerpoCrudo = await req.text();

  const resultado = verificar(
    cleanEnv(process.env.WMS_PEDIDOS_SECRETO),
    "POST",
    req.nextUrl.pathname + req.nextUrl.search,
    cuerpoCrudo,
    req.headers.get(ENCABEZADO_HORA),
    req.headers.get(ENCABEZADO_FIRMA),
  );

  if (!resultado.ok) {
    const estado =
      resultado.motivo === "SIN_SECRETO"
        ? 503
        : resultado.motivo === "FALTA_FIRMA" || resultado.motivo === "HORA_INVALIDA"
          ? 401
          : 403;
    const error =
      resultado.motivo === "SIN_SECRETO"
        ? "La integración con el WMS no está configurada."
        : "Firma no válida.";
    return NextResponse.json({ error }, { status: estado, headers: { "Cache-Control": "no-store" } });
  }

  let cuerpo: unknown;
  try {
    cuerpo = JSON.parse(cuerpoCrudo);
  } catch {
    // El JSON está roto: reintentarlo lo va a romper igual. Se acepta para
    // que el WMS no quede en un bucle, diciendo que no se guardó.
    return NextResponse.json(
      { recibido: false, motivo: "CUERPO_INVALIDO" },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  const r = await recibirEventoWms(cuerpo);

  if (r.estado === "ERROR") {
    return NextResponse.json(
      { recibido: false, motivo: "No se pudo guardar el aviso." },
      { status: 500, headers: { "Cache-Control": "no-store" } },
    );
  }

  const cuerpoRespuesta =
    r.estado === "DUPLICADO"
      ? { recibido: true, duplicado: true, evento_id: r.eventoId }
      : r.estado === "DESCARTADO"
        ? { recibido: false, motivo: r.motivo }
        : { recibido: true, duplicado: false, evento_id: r.eventoId, aplicado: r.aplicado };

  return NextResponse.json(cuerpoRespuesta, { status: 200, headers: { "Cache-Control": "no-store" } });
}

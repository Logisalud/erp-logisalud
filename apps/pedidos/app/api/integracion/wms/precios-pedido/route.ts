import { NextRequest, NextResponse } from "next/server";
import { cleanEnv } from "@/lib/env";
import { ENCABEZADO_FIRMA, ENCABEZADO_HORA, verificar } from "@/lib/wms-firma";
import { cargarPreciosPedidoParaWms } from "@/services/wms-precios-pedido";

export const dynamic = "force-dynamic";

const sinCache = { "Cache-Control": "no-store" };

/**
 * GET /api/integracion/wms/precios-pedido?pedido=<id>
 *
 * Precios, afectación del IGV, condición de pago y vendedora de UN pedido,
 * para que el WMS arme la factura desde la pre-guía. SOLO LECTURA, firmada
 * con HMAC con el mismo secreto que `pedidos-listos` (`WMS_PEDIDOS_SECRETO`).
 * Sin el secreto la ruta rechaza todo.
 */
export async function GET(req: NextRequest) {
  const secreto = cleanEnv(process.env.WMS_PEDIDOS_SECRETO);
  const resultado = verificar(
    secreto,
    "GET",
    req.nextUrl.pathname + req.nextUrl.search,
    "",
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
    const error = resultado.motivo === "SIN_SECRETO" ? "La integración con el WMS no está configurada." : "Firma no válida.";
    return NextResponse.json({ error }, { status: estado, headers: sinCache });
  }
  const pedido = (req.nextUrl.searchParams.get("pedido") ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(pedido)) {
    return NextResponse.json({ error: "Falta el pedido." }, { status: 400, headers: sinCache });
  }
  try {
    const cuerpo = await cargarPreciosPedidoParaWms(pedido);
    if (!cuerpo) return NextResponse.json({ error: "No existe ese pedido." }, { status: 404, headers: sinCache });
    return NextResponse.json(cuerpo, { headers: sinCache });
  } catch {
    return NextResponse.json({ error: "No se pudieron leer los precios." }, { status: 500, headers: sinCache });
  }
}

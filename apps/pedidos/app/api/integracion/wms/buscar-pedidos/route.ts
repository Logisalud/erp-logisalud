import { NextRequest, NextResponse } from "next/server";
import { cleanEnv } from "@/lib/env";
import { ENCABEZADO_FIRMA, ENCABEZADO_HORA, verificar } from "@/lib/wms-firma";
import { interpretarConsulta } from "@/domain/wms-buscar-pedidos";
import { buscarPedidosParaWms } from "@/services/wms-buscar-pedidos";

export const dynamic = "force-dynamic";

const sinCache = { "Cache-Control": "no-store" };

/**
 * GET /api/integracion/wms/buscar-pedidos?q=<número, RUC o razón social>
 *
 * Para la Orden de Salida tipo A del WMS: hasta 8 pedidos (sin borradores) con su cliente, dirección y vendedor.
 * SOLO LECTURA, firmada con HMAC con el mismo secreto que `pedidos-listos` (`WMS_PEDIDOS_SECRETO`). Sin el secreto, rechaza todo.
 */
export async function GET(req: NextRequest) {
  const secreto = cleanEnv(process.env.WMS_PEDIDOS_SECRETO);
  const resultado = verificar(secreto, "GET", req.nextUrl.pathname + req.nextUrl.search, "", req.headers.get(ENCABEZADO_HORA), req.headers.get(ENCABEZADO_FIRMA));
  if (!resultado.ok) {
    const estado = resultado.motivo === "SIN_SECRETO" ? 503 : resultado.motivo === "FALTA_FIRMA" || resultado.motivo === "HORA_INVALIDA" ? 401 : 403;
    const error = resultado.motivo === "SIN_SECRETO" ? "La integración con el WMS no está configurada." : "Firma no válida.";
    return NextResponse.json({ error }, { status: estado, headers: sinCache });
  }
  const consulta = interpretarConsulta(req.nextUrl.searchParams.get("q") ?? "");
  if (!consulta) return NextResponse.json({ pedidos: [] }, { headers: sinCache });
  try {
    return NextResponse.json({ pedidos: await buscarPedidosParaWms(consulta) }, { headers: sinCache });
  } catch {
    return NextResponse.json({ error: "No se pudo buscar en Pedidos." }, { status: 500, headers: sinCache });
  }
}

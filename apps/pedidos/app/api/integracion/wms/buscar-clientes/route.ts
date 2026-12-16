import { NextRequest, NextResponse } from "next/server";
import { cleanEnv } from "@/lib/env";
import { ENCABEZADO_FIRMA, ENCABEZADO_HORA, verificar } from "@/lib/wms-firma";
import { limpiarBusqueda } from "@/domain/wms-facturar-sin-pedido";
import { buscarClientesParaWms } from "@/services/wms-facturar-sin-pedido";

export const dynamic = "force-dynamic";

const sinCache = { "Cache-Control": "no-store" };

/**
 * GET /api/integracion/wms/buscar-clientes?q=<RUC o razón social>
 *
 * Para la factura o nota de crédito «sin pedido» del WMS: hasta 8 clientes con RUC, dirección fiscal, vendedora y condición de pago.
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
  const texto = limpiarBusqueda(req.nextUrl.searchParams.get("q") ?? "");
  if (!texto) return NextResponse.json({ clientes: [] }, { headers: sinCache });
  try {
    return NextResponse.json({ clientes: await buscarClientesParaWms(texto) }, { headers: sinCache });
  } catch {
    return NextResponse.json({ error: "No se pudo buscar en Pedidos." }, { status: 500, headers: sinCache });
  }
}

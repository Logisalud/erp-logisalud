import { NextRequest, NextResponse } from "next/server";
import { cleanEnv } from "@/lib/env";
import { ENCABEZADO_FIRMA, ENCABEZADO_HORA, verificar } from "@/lib/wms-firma";
import { limpiarBusqueda } from "@/domain/wms-facturar-sin-pedido";
import { preciosClienteParaWms } from "@/services/wms-facturar-sin-pedido";

export const dynamic = "force-dynamic";

const sinCache = { "Cache-Control": "no-store" };

/**
 * GET /api/integracion/wms/precios-cliente?cliente=<id>&q=<código o descripción>
 *
 * Para la factura o nota de crédito «sin pedido» del WMS: hasta 15 productos activos con el precio de la lista del canal del cliente
 * (`null` si no está en su lista), la afectación y la tasa del IGV. SOLO LECTURA, firmada como `pedidos-listos`.
 */
export async function GET(req: NextRequest) {
  const secreto = cleanEnv(process.env.WMS_PEDIDOS_SECRETO);
  const resultado = verificar(secreto, "GET", req.nextUrl.pathname + req.nextUrl.search, "", req.headers.get(ENCABEZADO_HORA), req.headers.get(ENCABEZADO_FIRMA));
  if (!resultado.ok) {
    const estado = resultado.motivo === "SIN_SECRETO" ? 503 : resultado.motivo === "FALTA_FIRMA" || resultado.motivo === "HORA_INVALIDA" ? 401 : 403;
    const error = resultado.motivo === "SIN_SECRETO" ? "La integración con el WMS no está configurada." : "Firma no válida.";
    return NextResponse.json({ error }, { status: estado, headers: sinCache });
  }
  const cliente = (req.nextUrl.searchParams.get("cliente") ?? "").trim();
  if (!/^[0-9a-f-]{36}$/i.test(cliente)) return NextResponse.json({ error: "Falta el cliente." }, { status: 400, headers: sinCache });
  const texto = limpiarBusqueda(req.nextUrl.searchParams.get("q") ?? "");
  if (!texto) return NextResponse.json({ productos: [] }, { headers: sinCache });
  try {
    const productos = await preciosClienteParaWms(cliente, texto);
    if (!productos) return NextResponse.json({ error: "No existe ese cliente." }, { status: 404, headers: sinCache });
    return NextResponse.json({ productos }, { headers: sinCache });
  } catch {
    return NextResponse.json({ error: "No se pudieron leer los precios." }, { status: 500, headers: sinCache });
  }
}

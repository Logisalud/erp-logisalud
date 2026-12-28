import { NextRequest, NextResponse } from "next/server";
import { cleanEnv } from "@/lib/env";
import { ENCABEZADO_FIRMA, ENCABEZADO_HORA, verificar } from "@/lib/wms-firma";
import { cargarStockEstrella, leerCodigos } from "@/services/estrella-stock";

export const dynamic = "force-dynamic";

const responder = (cuerpo: unknown, status = 200) =>
  NextResponse.json(cuerpo, { status, headers: { "Cache-Control": "no-store" } });

/**
 * GET /api/integracion/estrella/stock?codigos=DRN002,PLGS18
 *
 * Le dice a estrella.pe cuánto hay de los productos que vende. SOLO
 * LECTURA, con la misma firma HMAC que la integración del WMS pero con su
 * PROPIO secreto (`ESTRELLA_STOCK_SECRETO`): quien tenga el de la web no
 * puede leer pedidos ni precios.
 *
 * Sin el secreto configurado rechaza todo (falla cerrada), y los rechazos
 * no dicen por qué la firma no sirve.
 */
export async function GET(req: NextRequest) {
  const resultado = verificar(
    cleanEnv(process.env.ESTRELLA_STOCK_SECRETO),
    "GET",
    req.nextUrl.pathname + req.nextUrl.search,
    "",
    req.headers.get(ENCABEZADO_HORA),
    req.headers.get(ENCABEZADO_FIRMA),
  );
  if (!resultado.ok) {
    if (resultado.motivo === "SIN_SECRETO") {
      return responder({ error: "La integración con estrella no está configurada." }, 503);
    }
    const faltaDato = resultado.motivo === "FALTA_FIRMA" || resultado.motivo === "HORA_INVALIDA";
    return responder({ error: "Firma no válida." }, faltaDato ? 401 : 403);
  }

  const codigos = leerCodigos(req.nextUrl.searchParams.get("codigos"));
  if (!codigos) return responder({ error: "Lista de códigos no válida." }, 400);

  try {
    return responder(await cargarStockEstrella(codigos));
  } catch (e) {
    console.error("[estrella-stock]", e instanceof Error ? e.message : e);
    return responder({ error: "No se pudo leer el stock." }, 500);
  }
}

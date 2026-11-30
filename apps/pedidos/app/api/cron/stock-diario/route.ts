import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { cleanEnv } from "@/lib/env";
import { enviarStockDiario } from "@/services/stock-correo";

export const dynamic = "force-dynamic";

/**
 * El stock del almacén a la FFVV, todas las mañanas.
 *
 * Ruta aparte de `/api/cron/diario` y no una cuarta tarea adentro, aunque
 * aquella junte tres: las tres de allá son el puente con cobranzas y
 * tienen que correr antes de que el vendedor abra el primer pedido (4 de
 * la mañana en Lima). Este correo es para que una persona lo LEA, y a esa
 * hora nadie lo lee: sale a las 10 (15:00 UTC), pedido del usuario el
 * 2026-11-30.
 *
 * A las 10 el correo lleva, casi siempre, el stock del día ANTERIOR: de 43
 * días con carga, el almacén subió el archivo antes de las 10 sólo 5
 * veces, y la hora va de 09:30 a 18:20. Mover el horario no arregla eso
 * —no hay hora fija que gane a una carga que varía nueve horas—; lo que lo
 * arreglaría es disparar el correo CUANDO entra la carga, no a una hora
 * fija. Queda anotado, no implementado.
 *
 * Armar los adjuntos lleva más que una request normal —el PDF se renderiza
 * entero— así que la función pide más tiempo del que Vercel da por defecto.
 *
 * El disparo a MANO no le manda a la FFVV: le manda solo a quien lo
 * dispara. Es la única forma honesta de probar un correo que sale a
 * veinte personas —hay que verlo llegar a una bandeja de verdad, con los
 * adjuntos de verdad— sin usar a los veinte de conejillo de Indias. Para
 * mandárselo igual a todos desde el navegador hay que pedirlo:
 * `?todos=1`. El cron sí le manda siempre a la FFVV entera.
 *
 * Tres puertas, las mismas que `/api/cron/diario`: el cron de Vercel
 * (`Authorization: Bearer <CRON_SECRET>`), un programador externo
 * (`x-cron-secret`) o un administrador con sesión, para dispararlo a mano
 * sin esperar a la hora. Sin `CRON_SECRET` configurado las dos puertas del
 * cron quedan cerradas: comparar contra una cadena vacía dejaría pasar a
 * cualquiera que mandara la cabecera vacía.
 */
export const maxDuration = 60;

async function ejecutar(req: NextRequest) {
  const secreto = cleanEnv(process.env.CRON_SECRET ?? "");
  const bearer = req.headers.get("authorization") ?? "";
  const cabecera = req.headers.get("x-cron-secret") ?? "";
  const esCron = secreto !== "" && (bearer === `Bearer ${secreto}` || cabecera === secreto);

  let soloA: string[] | undefined;
  if (!esCron) {
    const user = await getCurrentUser();
    if (!user || !user.roles.includes("administrador")) {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }
    const aTodos = new URL(req.url).searchParams.get("todos") === "1";
    if (!aTodos) {
      if (!user.email) {
        return NextResponse.json(
          { error: "Tu cuenta no tiene correo, así que no hay dónde mandarte la prueba." },
          { status: 400 },
        );
      }
      soloA = [user.email];
    }
  }

  try {
    const resultado = await enviarStockDiario(new Date(), { soloA });
    if (!resultado.enviado) console.warn(`[stock-diario] No se envió: ${resultado.motivo}`);
    return NextResponse.json(resultado, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    console.error(`[stock-diario] Falló el envío: ${error}`);
    // 502 y no 200: el log del cron tiene que mostrar en rojo la mañana
    // que la FFVV se quedó sin su correo.
    return NextResponse.json({ enviado: false, error }, { status: 502 });
  }
}

/** El cron de Vercel dispara con GET. */
export async function GET(req: NextRequest) {
  return ejecutar(req);
}

/** Un programador externo o el disparo a mano usan POST. */
export async function POST(req: NextRequest) {
  return ejecutar(req);
}

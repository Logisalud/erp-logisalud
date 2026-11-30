import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth/session";
import { cleanEnv } from "@/lib/env";
import { enviarStockDiario } from "@/services/stock-correo";

export const dynamic = "force-dynamic";

/**
 * El stock del almacén a la FFVV, todas las mañanas.
 *
 * Esta ruta es el RESPALDO, no el camino normal.
 *
 * Desde el 2026-11-30 el correo sale cuando Administración sube el archivo
 * de stock (ver `app/admin/maestros/stock/actions.ts`), que es el único
 * momento en que el dato es el más fresco que existe. El motivo está en
 * los números: de 43 días con carga, el almacén subió el archivo antes de
 * las 10 sólo 5 veces, y la hora va de 09:30 a 18:20. Ninguna hora fija le
 * gana a eso.
 *
 * Entonces, ¿para qué sigue existiendo el cron? Para el día en que nadie
 * carga nada. Ahí no hay carga que dispare el correo, y el vendedor se
 * quedaría sin saber con qué cuenta. A las 10 sale igual, con el stock de
 * la última carga y diciendo de cuándo es.
 *
 * Si la carga YA mandó el correo ese día, esta ruta no manda nada: lo
 * comprueba contra `pedidos.stock_envios`. Un segundo correo con el mismo
 * stock no agrega nada y entrena a no abrirlo.
 *
 * Ruta aparte de `/api/cron/diario` y no una cuarta tarea adentro: las
 * tres de allá son el puente con cobranzas y corren a las 4 de la mañana,
 * antes de que el vendedor abra el primer pedido. Este correo es para que
 * una persona lo LEA, y a esa hora nadie lo lee.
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
    // A mano es una prueba —sale sólo a quien la dispara y no cuenta como
    // el envío del día—; el cron de verdad es el respaldo.
    const resultado = await enviarStockDiario(new Date(), {
      soloA,
      origen: soloA ? "prueba" : "cron",
    });
    // Se registra TAMBIÉN el envío que sale bien, y no sólo el que falla.
    // Sin esta línea, un correo que salió no deja ninguna huella: el
    // 2026-11-30 llegaron cuatro correos en una tarde y no hubo forma de
    // reconstruir desde acá quién los disparó ni a cuántos fueron. Un
    // envío a veinte personas tiene que ser auditable.
    if (resultado.enviado) {
      console.log(
        `[stock-diario] Enviado por ${soloA ? "prueba" : "cron"} a ${resultado.destinatarios} destinatario(s): ${resultado.correos.join(", ")}`,
      );
    } else {
      console.warn(`[stock-diario] No se envió: ${resultado.motivo}`);
    }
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

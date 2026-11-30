"use server";

import { revalidatePath } from "next/cache";
import { requireUserId } from "@/lib/auth/session";
import {
  previewStockImport,
  publishStockImport,
  type ModoStockImport,
  type StockImportPreview,
  type StockImportResult,
} from "@/services/stock-import";
import { enviarStockDiario } from "@/services/stock-correo";

function extraerArchivo(formData: FormData): File {
  const file = formData.get("archivo");
  if (!(file instanceof File) || file.size === 0) {
    throw new Error("Elegí un archivo CSV o Excel con el stock.");
  }
  return file;
}

export async function previewImport(formData: FormData): Promise<StockImportPreview> {
  await requireUserId();
  return previewStockImport(extraerArchivo(formData));
}

/**
 * Qué pasó con el correo a la FFVV, para mostrárselo a quien cargó.
 *
 * Va en el resultado y no sólo al log: quien sube el archivo es la única
 * persona que está mirando en ese momento, y si el correo no salió, es la
 * única que puede avisar. Un fallo que sólo queda en el log de Vercel no
 * se entera nadie hasta que un vendedor pregunta por qué no le llegó.
 */
export type ResultadoCorreoStock =
  | { estado: "enviado"; destinatarios: number }
  | { estado: "omitido"; motivo: string }
  | { estado: "fallo"; error: string };

export type PublishImportResult = StockImportResult & { correo: ResultadoCorreoStock };

export async function publishImport(formData: FormData): Promise<PublishImportResult> {
  const userId = await requireUserId();
  // El modo lo elige quien carga, en el formulario. Ante cualquier valor
  // raro se cae al conservador: no dar de baja nada.
  const modo: ModoStockImport =
    String(formData.get("modo") ?? "") === "reemplazar" ? "reemplazar" : "solo_actualizar";
  const result = await publishStockImport(extraerArchivo(formData), userId, modo);
  revalidatePath("/admin/maestros/stock");

  /*
    El correo a la FFVV sale ACÁ, con la carga, y no a una hora fija.

    El motivo está en los datos: de 43 días con carga, el almacén subió el
    archivo antes de las 10 sólo 5 veces, y la hora va de 09:30 a 18:20.
    Ninguna hora fija le gana a eso, así que a cualquier hora que se
    eligiera el correo llevaría casi siempre el stock de ayer. Acá, en
    cambio, lleva el que se acaba de cargar — que es el dato más fresco
    que existe, por definición.

    Se espera a que termine (no es "disparar y olvidarse") porque en una
    función serverless una promesa suelta se muere cuando la respuesta se
    va: el correo saldría a veces sí y a veces no, que es peor que no
    tenerlo. Por eso la ruta pide más tiempo del que Vercel da por
    defecto, en `page.tsx`.

    Y por eso también va en try/catch: la carga del stock YA ocurrió y es
    lo importante. Que el correo falle no puede deshacerla ni mostrarle un
    error a quien cargó bien.
  */
  let correo: ResultadoCorreoStock;
  try {
    const envio = await enviarStockDiario(new Date(), { origen: "carga" });
    if (envio.enviado) {
      // Igual que en la ruta del cron: un envío a veinte personas tiene
      // que quedar registrado aunque salga bien, para poder reconstruir
      // después quién recibió qué.
      console.log(
        `[stock] Carga de stock: correo enviado a ${envio.destinatarios} destinatario(s): ${envio.correos.join(", ")}`,
      );
      correo = { estado: "enviado", destinatarios: envio.destinatarios };
    } else {
      console.warn(`[stock] Carga de stock: no se mandó correo — ${envio.motivo}`);
      correo = { estado: "omitido", motivo: envio.motivo };
    }
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    console.error(`[stock] La carga anduvo pero el correo a la FFVV falló: ${error}`);
    correo = { estado: "fallo", error };
  }

  return { ...result, correo };
}

"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser, requireUserId } from "@/lib/auth/session";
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

export async function publishImport(formData: FormData): Promise<StockImportResult> {
  const userId = await requireUserId();
  // El modo lo elige quien carga, en el formulario. Ante cualquier valor
  // raro se cae al conservador: no dar de baja nada.
  const modo: ModoStockImport =
    String(formData.get("modo") ?? "") === "reemplazar" ? "reemplazar" : "solo_actualizar";
  const result = await publishStockImport(extraerArchivo(formData), userId, modo);
  revalidatePath("/admin/maestros/stock");
  return result;
}

/**
 * El correo con el stock, a la FFVV o sólo a quien lo manda.
 *
 * **No hay ningún camino automático: esto se ejecuta porque alguien
 * apretó un botón.** El 2026-11-30 el correo salía de un cron, de la
 * carga del archivo y de una URL que mandaba uno por cada visita, y
 * terminó saliendo cuatro veces en una tarde sin que nadie lo pidiera.
 * Los tres caminos se sacaron; queda éste.
 *
 * Exige administrador y no sólo sesión: mandarle un correo a los veinte
 * vendedores no es una lectura, y cualquiera con sesión no debería poder
 * hacerlo. La prueba a uno mismo va con la misma exigencia, porque usa el
 * mismo código y el mismo stock.
 */
export type ResultadoEnvioStock =
  | { estado: "enviado"; destinatarios: number; correos: string[] }
  | { estado: "omitido"; motivo: string }
  | { estado: "fallo"; error: string };

export async function enviarStockPorCorreo(soloAMi: boolean): Promise<ResultadoEnvioStock> {
  const user = await getCurrentUser();
  if (!user || !user.roles.includes("administrador")) {
    return { estado: "fallo", error: "No tenés permiso para mandar este correo." };
  }
  if (soloAMi && !user.email) {
    return { estado: "fallo", error: "Tu cuenta no tiene correo, así que no hay dónde mandarla." };
  }

  try {
    const envio = await enviarStockDiario(new Date(), {
      soloA: soloAMi && user.email ? [user.email] : undefined,
    });
    if (!envio.enviado) {
      console.warn(`[stock] No se mandó el correo — ${envio.motivo}`);
      return { estado: "omitido", motivo: envio.motivo };
    }
    // Un correo que sale a veinte personas tiene que quedar registrado
    // aunque salga bien: el 2026-11-30 no hubo forma de reconstruir desde
    // los logs quién había disparado qué.
    console.log(
      `[stock] Correo enviado por ${user.email ?? user.userId} (${
        soloAMi ? "prueba" : "a la FFVV"
      }) a ${envio.destinatarios} destinatario(s): ${envio.correos.join(", ")}`,
    );
    revalidatePath("/admin/maestros/stock");
    return { estado: "enviado", destinatarios: envio.destinatarios, correos: envio.correos };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    console.error(`[stock] Falló el envío del correo: ${error}`);
    return { estado: "fallo", error };
  }
}

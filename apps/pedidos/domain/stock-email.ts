import { COLOR_VERDE, COLOR_TEAL } from "./order-email";

/**
 * El correo de la mañana con el stock del almacén.
 *
 * Lo pidió la FFVV: querían el stock sin tener que entrar al ERP, "en
 * automático a WSP o correo". Correo, porque es lo que se puede mandar sin
 * depender de que alguien tenga un teléfono conectado a un servicio de
 * WhatsApp, y porque es lo único que admite adjuntos de verdad.
 *
 * Acá vive lo que se puede decidir sin tocar la base: de cuándo es el
 * stock, si hay que avisar que está viejo, y el cuerpo del correo. El
 * envío y la lista de destinatarios están en `services/stock-correo.ts`.
 */

export type ResumenStockCorreo = {
  productos: number;
  lotes: number;
  unidades: number;
  /** ISO de la carga más reciente del almacén, o null si nunca cargaron. */
  ultimaCarga: string | null;
};

const FECHA_LIMA_ISO = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Lima",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

const FECHA_LIMA_LARGA = new Intl.DateTimeFormat("es-PE", {
  timeZone: "America/Lima",
  weekday: "long",
  day: "numeric",
  month: "long",
});

const MILES = new Intl.NumberFormat("es-PE", { maximumFractionDigits: 0 });

/** La fecha de Lima, en ISO, de un instante. */
export function diaLima(instante: Date): string | null {
  return Number.isNaN(instante.getTime()) ? null : FECHA_LIMA_ISO.format(instante);
}

/** Días calendario de Lima entre la carga y hoy. null si no hay carga. */
export function diasDesdeLaCarga(ultimaCarga: string | null, ahora: Date): number | null {
  if (!ultimaCarga) return null;
  const carga = diaLima(new Date(ultimaCarga));
  const hoy = diaLima(ahora);
  if (!carga || !hoy) return null;
  const ms = Date.parse(`${hoy}T00:00:00Z`) - Date.parse(`${carga}T00:00:00Z`);
  return Math.round(ms / 86_400_000);
}

/**
 * El aviso de que el stock no es de hoy, o null si está al día.
 *
 * El correo sale igual aunque el almacén no haya cargado: un vendedor con
 * el stock de anteayer vende mejor que uno sin ningún stock. Pero tiene
 * que saber de cuándo es, porque si no ofrece mercadería que ya salió.
 *
 * El umbral es de dos días y no de uno a propósito. Cuando el correo sale
 * con la carga, el stock es de hoy y el aviso no aparece nunca — que es lo
 * que corresponde. Cuando sale el respaldo de las 10, es porque nadie
 * cargó todavía, así que el stock es de ayer: eso es lo NORMAL, no una
 * anomalía, y avisar todos los días de algo normal entrena a no leer el
 * aviso. Recién a los dos días hay algo que mirar.
 */
export function avisoDeStockViejo(ultimaCarga: string | null, ahora: Date): string | null {
  if (!ultimaCarga) {
    return "No hay registro de ninguna carga de stock. Lo que sigue puede estar desactualizado.";
  }
  const dias = diasDesdeLaCarga(ultimaCarga, ahora);
  if (dias === null || dias < 2) return null;
  const cuando = FECHA_LIMA_LARGA.format(new Date(ultimaCarga));
  return `Atención: el almacén no carga stock desde el ${cuando} (hace ${dias} días). Esto es lo último que se cargó.`;
}

export function asuntoStock(ahora: Date): string {
  const hoy = diaLima(ahora);
  if (!hoy) return "Stock disponible — LOGISALUD";
  const [anio, mes, dia] = hoy.split("-");
  return `Stock disponible — ${dia}/${mes}/${anio}`;
}

const FONT = "Arial, Helvetica, sans-serif";

function tarjeta(valor: string, etiqueta: string): string {
  return `<td style="padding:10px 6px;text-align:center;">
    <div style="font:700 22px ${FONT};color:${COLOR_VERDE};">${valor}</div>
    <div style="font:400 11px ${FONT};color:#6b7280;text-transform:uppercase;letter-spacing:0.5px;margin-top:2px;">${etiqueta}</div>
  </td>`;
}

export function cuerpoStockHtml(resumen: ResumenStockCorreo, aviso: string | null): string {
  const cargado = resumen.ultimaCarga
    ? FECHA_LIMA_LARGA.format(new Date(resumen.ultimaCarga))
    : "sin registro";

  return `<!doctype html>
<html lang="es"><body style="margin:0;padding:0;background-color:#f3f4f6;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f3f4f6;padding:24px 12px;">
  <tr><td align="center">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background-color:#ffffff;border-radius:12px;overflow:hidden;">
      <tr><td style="padding:20px 24px;border-top:4px solid ${COLOR_TEAL};">
        <p style="margin:0;font:400 22px ${FONT};letter-spacing:0.5px;color:${COLOR_VERDE};text-transform:uppercase;font-weight:700;">LOGISALUD</p>
        <p style="margin:4px 0 0;font:700 17px ${FONT};color:#111827;">Stock disponible</p>
        <p style="margin:4px 0 0;font:400 13px ${FONT};color:#6b7280;">Última carga del almacén: ${cargado}</p>
      </td></tr>
      ${
        aviso
          ? `<tr><td style="padding:0 24px;">
        <p style="margin:0 0 4px;padding:10px 12px;background-color:#fef3c7;border-left:3px solid #d97706;border-radius:0 8px 8px 0;font:600 13px ${FONT};color:#92400e;">${aviso}</p>
      </td></tr>`
          : ""
      }
      <tr><td style="padding:8px 12px 0;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
          ${tarjeta(MILES.format(resumen.productos), "Productos")}
          ${tarjeta(MILES.format(resumen.lotes), "Lotes")}
          ${tarjeta(MILES.format(resumen.unidades), "Unidades")}
        </tr></table>
      </td></tr>
      <tr><td style="padding:12px 24px 22px;">
        <p style="margin:0 0 10px;font:400 14px ${FONT};color:#374151;line-height:1.5;">Adjuntos van el stock completo en dos formatos, los dos con el mismo contenido:</p>
        <p style="margin:0 0 6px;font:400 14px ${FONT};color:#374151;line-height:1.5;">📊 <strong>Excel</strong> — para filtrar, ordenar y buscar. Tiene el filtro puesto en la fila de títulos.</p>
        <p style="margin:0 0 14px;font:400 14px ${FONT};color:#374151;line-height:1.5;">📄 <strong>PDF</strong> — para mirarlo de una, sobre todo desde el celular.</p>
        <p style="margin:0;font:400 13px ${FONT};color:#6b7280;line-height:1.5;">Es una fila por lote: el mismo producto aparece varias veces, cada vez con su lote y su vencimiento. Lo que vence primero va arriba.</p>
      </td></tr>
      <tr><td style="padding:14px 24px;background-color:#f9fafb;border-top:1px solid #e5e7eb;">
        <p style="margin:0;font:400 12px ${FONT};color:#9ca3af;line-height:1.5;">Este correo sale solo, todas las mañanas. El stock también está siempre al día en el ERP, en la pantalla de Stock.</p>
      </td></tr>
    </table>
  </td></tr>
</table>
</body></html>`;
}

export function cuerpoStockTexto(resumen: ResumenStockCorreo, aviso: string | null): string {
  const cargado = resumen.ultimaCarga
    ? FECHA_LIMA_LARGA.format(new Date(resumen.ultimaCarga))
    : "sin registro";
  return [
    "LOGISALUD — Stock disponible",
    `Última carga del almacén: ${cargado}`,
    ...(aviso ? ["", aviso] : []),
    "",
    `${MILES.format(resumen.productos)} productos · ${MILES.format(resumen.lotes)} lotes · ${MILES.format(resumen.unidades)} unidades`,
    "",
    "Adjuntos van el stock completo en Excel (para filtrar y ordenar) y en PDF (para mirarlo desde el celular). Los dos tienen el mismo contenido: una fila por lote, lo que vence primero arriba.",
    "",
    "Este correo sale solo, todas las mañanas. El stock también está siempre al día en el ERP, en la pantalla de Stock.",
  ].join("\n");
}

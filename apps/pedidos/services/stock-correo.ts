import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  asuntoStock,
  avisoDeStockViejo,
  cuerpoStockHtml,
  cuerpoStockTexto,
} from "@/domain/stock-email";
import { sendEmail } from "./email";
import { buildStockExcel, buildStockExcelFilename } from "./stock-excel";
import { buildStockPdf, buildStockPdfFilename } from "./stock-pdf";
import {
  getStockResumen,
  listStockLotesCompleto,
  type ClienteStock,
} from "./stock";

/**
 * El stock del almacén, a la FFVV, todas las mañanas.
 *
 * Lo dispara el cron (`/api/cron/stock-diario`), que no tiene sesión: por
 * eso todo lo de acá lee con el cliente admin y no con el de la sesión.
 *
 * Va un solo correo a todos y no uno por vendedor. Son veinte personas del
 * mismo equipo mirando el mismo archivo —la decisión fue "el stock
 * completo, igual para todos"—, así que veinte envíos serían veinte formas
 * de que uno falle sin que nadie se entere. Con uno solo, o llegó o no
 * llegó.
 */

export type DestinatarioFFVV = { email: string; nombre: string };

type FilaVendedor = { nombre_completo: string; user_id: string | null };

/**
 * A quién le llega: los vendedores ACTIVOS que tienen cuenta y no están
 * bloqueados.
 *
 * Sale de `sellers.estado`, que es donde Maestros da de alta y de baja a un
 * vendedor, y no de una lista en una variable de entorno. Así, cuando entra
 * alguien nuevo o se va alguien, el correo se acomoda solo: nadie tiene que
 * acordarse de editar la lista, que es exactamente la clase de cosa que
 * nadie se acuerda de hacer.
 *
 * Un vendedor activo SIN cuenta en el sistema queda afuera y no es un
 * error: no tenemos su correo. Al 2026-11-30 son 3 de 23.
 */
export async function destinatariosFFVV(cliente?: ClienteStock): Promise<DestinatarioFFVV[]> {
  const supabase = cliente ?? createAdminClient();

  const { data, error } = await supabase
    .from("sellers")
    .select("nombre_completo, user_id")
    .eq("estado", "activo")
    .order("nombre_completo");
  if (error) throw new Error(error.message);

  const vendedores = (data ?? []) as unknown as FilaVendedor[];
  const porUsuario = new Map<string, string>();
  for (const v of vendedores) if (v.user_id) porUsuario.set(v.user_id, v.nombre_completo);
  if (porUsuario.size === 0) return [];

  // El correo vive en `auth.users`, que no se lee por PostgREST: se pide
  // por la API de admin de Supabase. Se trae de a 1.000, que hoy sobra —
  // son unas 40 cuentas— pero el bucle existe igual porque un tope
  // silencioso dejaría a alguien sin su correo sin que nadie lo note.
  const admin = createAdminClient();
  const correos: DestinatarioFFVV[] = [];
  const vistos = new Set<string>();
  for (let pagina = 1; ; pagina++) {
    const { data: usuarios, error: errorUsuarios } = await admin.auth.admin.listUsers({
      page: pagina,
      perPage: 1000,
    });
    if (errorUsuarios) throw new Error(errorUsuarios.message);

    const lote = usuarios?.users ?? [];
    for (const u of lote) {
      const nombre = porUsuario.get(u.id);
      const email = (u.email ?? "").trim();
      if (!nombre || !email || vistos.has(email)) continue;

      // Una cuenta bloqueada es alguien que ya no trabaja acá. Supabase
      // guarda la fecha hasta la que dura el bloqueo, así que se compara:
      // un `banned_until` que ya pasó no bloquea a nadie.
      const bloqueado = (u as { banned_until?: string | null }).banned_until;
      if (bloqueado && Date.parse(bloqueado) > Date.now()) continue;

      vistos.add(email);
      correos.push({ email, nombre });
    }
    if (lote.length < 1000) break;
  }

  return correos.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

export type ResultadoStockDiario =
  | {
      enviado: true;
      destinatarios: number;
      /** A quiénes se les mandó. Va en la respuesta del disparo a mano:
       *  quien prueba tiene que poder ver que no le llegó a los veinte. */
      correos: string[];
      lotes: number;
      productos: number;
      aviso: string | null;
    }
  | { enviado: false; motivo: string; lotes: number; destinatarios: number };

export type OpcionesStockDiario = {
  /**
   * Mandárselo SOLO a estas direcciones, en vez de a la FFVV entera.
   *
   * Es para la prueba: antes de que un correo nuevo salga a veinte
   * personas, alguien tiene que poder verlo llegar a su bandeja, con los
   * adjuntos de verdad y el stock de verdad. Sin esto, la única forma de
   * probarlo es mandárselo a los veinte y pedir perdón.
   */
  soloA?: string[];
};

/**
 * Arma los dos adjuntos y manda el correo.
 *
 * Dos frenos, y los dos devuelven `enviado: false` en vez de lanzar: sin
 * stock que mandar y sin nadie a quien mandárselo. Un correo con la
 * planilla vacía todas las mañanas no es un aviso, es ruido —y además
 * suele querer decir que la carga del almacén falló, que es un problema
 * distinto y que se ve en el log del cron.
 */
export async function enviarStockDiario(
  ahora: Date = new Date(),
  opciones: OpcionesStockDiario = {},
): Promise<ResultadoStockDiario> {
  const admin = createAdminClient() as unknown as ClienteStock;
  const prueba = (opciones.soloA ?? []).map((c) => c.trim()).filter(Boolean);

  // Con `soloA` ni se consulta quiénes son los vendedores: no hace falta,
  // y así no hay forma de que una prueba termine saliendo a la lista
  // entera por un error de a quién se le pasa la lista.
  const [filas, resumen, destinatarios] = await Promise.all([
    listStockLotesCompleto({ orden: "producto" }, admin),
    getStockResumen(admin),
    prueba.length > 0
      ? Promise.resolve(prueba.map((email) => ({ email, nombre: email })))
      : destinatariosFFVV(admin),
  ]);

  if (filas.length === 0) {
    return { enviado: false, motivo: "No hay stock cargado.", lotes: 0, destinatarios: destinatarios.length };
  }
  if (destinatarios.length === 0) {
    return {
      enviado: false,
      motivo: "Ningún vendedor activo tiene cuenta con correo.",
      lotes: filas.length,
      destinatarios: 0,
    };
  }

  const correos = destinatarios.map((d) => d.email);

  const aviso = avisoDeStockViejo(resumen.ultimaActualizacion, ahora);
  const resumenCorreo = {
    productos: resumen.productos,
    lotes: filas.length,
    unidades: resumen.unidades,
    ultimaCarga: resumen.ultimaActualizacion,
  };

  const [excel, pdf] = await Promise.all([
    buildStockExcel(filas, { orden: "producto", ultimaCarga: resumen.ultimaActualizacion }),
    buildStockPdf(filas, { ultimaCarga: resumen.ultimaActualizacion, aviso }),
  ]);

  const envio = await sendEmail({
    to: correos,
    subject: asuntoStock(ahora),
    html: cuerpoStockHtml(resumenCorreo, aviso),
    text: cuerpoStockTexto(resumenCorreo, aviso),
    attachments: [
      { filename: buildStockExcelFilename(ahora), content: excel },
      { filename: buildStockPdfFilename(ahora), content: pdf },
    ],
    // Dos adjuntos en base64 son bastante más que el aviso de un pedido, y
    // acá no hay nadie esperando en una pantalla: el cron puede aguantar.
    timeoutMs: 30_000,
  });

  if (!envio.ok) throw new Error(envio.error);

  return {
    enviado: true,
    destinatarios: correos.length,
    correos,
    lotes: filas.length,
    productos: resumen.productos,
    aviso,
  };
}

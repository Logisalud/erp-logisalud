import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  asuntoStock,
  avisoDeStockViejo,
  cuerpoStockHtml,
  cuerpoStockTexto,
  diaLima,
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

/** Los frenos que no son un error: ya salió, o salió recién. */
function yaSalio(motivo: string): ResultadoStockDiario {
  return { enviado: false, motivo, lotes: 0, destinatarios: 0 };
}

/**
 * Quién disparó el envío.
 *
 * `carga` es el camino normal desde el 2026-11-30: el correo sale cuando
 * Administración sube el archivo de stock, que es el único momento en que
 * el dato es el más fresco que existe. `cron` es el respaldo de las 10
 * para el día en que nadie carga nada. `prueba` es un disparo a mano, que
 * no se registra ni cuenta como "ya salió hoy".
 */
export type OrigenEnvio = "carga" | "cron" | "prueba";

/** Minutos que tienen que pasar para que una carga vuelva a mandar correo. */
const MINUTOS_ENTRE_ENVIOS = 60;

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
  /** Quién lo disparó. Por defecto, una prueba: el caso que no registra nada. */
  origen?: OrigenEnvio;
};

type EnvioDelDia = { dia: string; enviado_en: string; envios: number };

/**
 * Si ya salió hoy, y cuándo.
 *
 * Se consulta por el DÍA DE LIMA y no por "las últimas 24 horas": el
 * correo es el stock de una jornada, y la jornada la define el calendario
 * de Lima, no un reloj corrido.
 */
async function envioDeHoy(dia: string): Promise<EnvioDelDia | null> {
  const { data, error } = await createAdminClient()
    .from("stock_envios")
    .select("dia, enviado_en, envios")
    .eq("dia", dia)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data as EnvioDelDia | null) ?? null;
}

/**
 * Deja registrado que salió, o suma uno si ya había salido hoy.
 *
 * Nunca lanza: el correo YA se mandó cuando esto corre, y hacer fallar la
 * carga del almacén porque no se pudo escribir una fila de registro sería
 * cambiar un problema chico por uno grande. Lo peor que pasa si falla es
 * que el cron de las 10 mande un segundo correo.
 */
async function registrarEnvio(
  dia: string,
  origen: "carga" | "cron",
  destinatarios: number,
  lotes: number,
  previo: EnvioDelDia | null,
): Promise<void> {
  try {
    const { error } = await createAdminClient()
      .from("stock_envios")
      .upsert(
        {
          dia,
          enviado_en: new Date().toISOString(),
          origen,
          destinatarios,
          lotes,
          envios: (previo?.envios ?? 0) + 1,
        },
        { onConflict: "dia" },
      );
    if (error) throw new Error(error.message);
  } catch (err) {
    console.error(
      `[stock-correo] El correo salió pero no se pudo registrar: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }
}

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
  const origen: OrigenEnvio = opciones.origen ?? "prueba";
  const dia = diaLima(ahora);

  // Los dos frenos, antes de armar nada: construir un PDF de doce páginas
  // para después descubrir que no había que mandarlo es trabajo tirado en
  // la carga del almacén, que es justo donde alguien está esperando.
  const previo = origen === "prueba" || !dia ? null : await envioDeHoy(dia);
  if (previo) {
    if (origen === "cron") {
      // El cron es el respaldo del día en que nadie carga. Si la carga ya
      // mandó el correo, el de las 10 sería un duplicado con el MISMO
      // stock: no agrega nada y entrena a no abrirlo.
      return yaSalio("Ya salió hoy con la carga del almacén.");
    }
    const minutos = (ahora.getTime() - Date.parse(previo.enviado_en)) / 60_000;
    if (minutos < MINUTOS_ENTRE_ENVIOS) {
      // Dos cargas seguidas son alguien corrigiendo el archivo en el acto,
      // no dos stocks distintos. Una corrección de verdad —horas después—
      // sí vuelve a salir: la FFVV tiene que recibir el bueno.
      return yaSalio(
        `Ya salió hace ${Math.round(minutos)} minutos; se reenvía recién pasada una hora.`,
      );
    }
  }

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

  // Sólo lo que de verdad es el correo de la FFVV deja huella. Una prueba
  // a mano no puede hacer que el envío real del día se saltee.
  if (dia && (origen === "carga" || origen === "cron")) {
    await registrarEnvio(dia, origen, correos.length, filas.length, previo);
  }

  return {
    enviado: true,
    destinatarios: correos.length,
    correos,
    lotes: filas.length,
    productos: resumen.productos,
    aviso,
  };
}

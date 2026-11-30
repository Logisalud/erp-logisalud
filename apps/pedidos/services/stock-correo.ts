import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  asuntoStock,
  avisoDeStockViejo,
  cuerpoStockHtml,
  cuerpoStockTexto,
  diaLima,
} from "@/domain/stock-email";
import { normalizarCorreo } from "@/domain/correo";
import { sendEmail } from "./email";
import { buildStockExcel, buildStockExcelFilename } from "./stock-excel";
import { buildStockPdf, buildStockPdfFilename } from "./stock-pdf";
import {
  getStockResumen,
  listStockLotesCompleto,
  type ClienteStock,
} from "./stock";

/**
 * El stock del almacén, a la FFVV, por correo.
 *
 * **El correo sale cuando una persona lo manda. Nunca solo.** Esa es toda
 * la regla, y vale la pena que sea así de corta.
 *
 * Llegar a esa regla costó una tarde. El 2026-11-30 esto salía de tres
 * lugares a la vez —un cron a una hora fija, la carga del archivo, y una
 * URL que mandaba un correo por cada visita— y el resultado fue que el
 * stock salió cuatro veces en una tarde sin que nadie lo pidiera. El
 * problema no era ninguno de los tres por separado: era que había cosas
 * que mandaban correo solas, y cuando algo sale solo, nadie sabe por qué
 * salió ni cómo pararlo.
 *
 * Así que ahora hay un botón en Maestros → Stock, y nada más. Quien carga
 * el archivo lo aprieta cuando quiere que la FFVV lo reciba.
 *
 * Se lee todo con el cliente admin: la pantalla corre con sesión, pero la
 * lista de vendedores sale de `auth.users`, que sólo la service role ve.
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
 *
 * Además de los vendedores van los correos de `stock_correo_extra`: gente
 * que necesita el stock y no es vendedora. Se suman al final y sin
 * repetir, así que agregar a mano a alguien que ya es vendedor no le
 * manda dos copias.
 */
export async function destinatariosFFVV(): Promise<DestinatarioFFVV[]> {
  const admin = createAdminClient();

  const { data, error } = await admin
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

  const extra = await listarCorreosExtra();
  for (const e of extra) {
    // Un correo de más que ADEMÁS es vendedor no recibe dos copias. Pasa
    // de verdad: se agrega a alguien a mano sin saber que ya estaba en la
    // lista por ser vendedor activo.
    if (vistos.has(e.correo)) continue;
    vistos.add(e.correo);
    correos.push({ email: e.correo, nombre: e.nota?.trim() || e.correo });
  }

  return correos.sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

// ---------------------------------------------------------------------
// Los correos de más
// ---------------------------------------------------------------------

export type CorreoExtra = { correo: string; nota: string | null; agregadoEn: string };

/**
 * Gente que necesita el stock y NO es vendedora: gerencia, almacén, un
 * distribuidor.
 *
 * Van en una tabla aparte y no como vendedores de mentira: meterlos en
 * `sellers` para que les llegue el correo los haría aparecer en zonas, en
 * reportes y en el ranking, que es un precio absurdo por estar en una
 * lista de correo.
 *
 * Nunca lanza: si esta lista no se puede leer, el correo tiene que salir
 * igual a los vendedores. Quedarse sin mandarle a veinte personas porque
 * falló una tabla accesoria sería el peor intercambio posible.
 */
export async function listarCorreosExtra(): Promise<CorreoExtra[]> {
  try {
    const { data, error } = await createAdminClient()
      .from("stock_correo_extra")
      .select("correo, nota, agregado_en")
      .order("correo");
    if (error) throw new Error(error.message);
    return ((data ?? []) as Array<{ correo: string; nota: string | null; agregado_en: string }>).map(
      (f) => ({ correo: f.correo, nota: f.nota, agregadoEn: f.agregado_en }),
    );
  } catch (err) {
    console.error(
      `[stock-correo] No se pudo leer la lista de correos extra: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
    return [];
  }
}

/** Agrega (o actualiza la nota de) un correo. Devuelve el error si falla. */
export async function agregarCorreoExtra(
  correo: string,
  nota: string | null,
  agregadoPor: string,
): Promise<string | null> {
  const normal = normalizarCorreo(correo);
  const { error } = await createAdminClient()
    .from("stock_correo_extra")
    .upsert(
      { correo: normal, nota: nota?.trim() || null, agregado_por: agregadoPor },
      { onConflict: "correo" },
    );
  return error ? error.message : null;
}

export async function quitarCorreoExtra(correo: string): Promise<string | null> {
  const { error } = await createAdminClient()
    .from("stock_correo_extra")
    .delete()
    .eq("correo", normalizarCorreo(correo));
  return error ? error.message : null;
}

// ---------------------------------------------------------------------
// El registro de envíos
// ---------------------------------------------------------------------

export type UltimoEnvio = {
  /** Día de Lima, en ISO. */
  dia: string;
  enviadoEn: string;
  destinatarios: number;
  /** Cuántas veces salió ese día. */
  envios: number;
};

/**
 * Cuándo salió por última vez, para mostrarlo al lado del botón.
 *
 * No frena nada, y eso es a propósito: un botón que se bloquea solo deja
 * a la persona sin saber por qué; uno que dice "ya salió hoy 10:38 a 20
 * vendedores" la deja decidir, que es lo que corresponde cuando la acción
 * es suya.
 *
 * Nunca lanza: si no se puede leer el registro, el botón tiene que seguir
 * funcionando igual.
 */
export async function ultimoEnvioDeStock(): Promise<UltimoEnvio | null> {
  try {
    const { data, error } = await createAdminClient()
      .from("stock_envios")
      .select("dia, enviado_en, destinatarios, envios")
      .order("dia", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return null;
    const f = data as {
      dia: string;
      enviado_en: string;
      destinatarios: number;
      envios: number;
    };
    return {
      dia: f.dia,
      enviadoEn: f.enviado_en,
      destinatarios: f.destinatarios,
      envios: f.envios,
    };
  } catch (err) {
    console.error(
      `[stock-correo] No se pudo leer el último envío: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
    return null;
  }
}

/**
 * Deja registrado que salió, o suma uno si ya había salido ese día.
 *
 * Nunca lanza: el correo YA se mandó cuando esto corre, y hacer fallar la
 * acción porque no se pudo escribir una fila de registro sería cambiar un
 * problema chico por uno grande.
 */
async function registrarEnvio(
  dia: string,
  destinatarios: number,
  lotes: number,
  enviosPrevios: number,
): Promise<void> {
  try {
    const { error } = await createAdminClient()
      .from("stock_envios")
      .upsert(
        {
          dia,
          enviado_en: new Date().toISOString(),
          origen: "manual",
          destinatarios,
          lotes,
          envios: enviosPrevios + 1,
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

async function enviosDeHoy(dia: string): Promise<number> {
  try {
    const { data, error } = await createAdminClient()
      .from("stock_envios")
      .select("envios")
      .eq("dia", dia)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return (data as { envios: number } | null)?.envios ?? 0;
  } catch {
    return 0;
  }
}

// ---------------------------------------------------------------------
// El envío
// ---------------------------------------------------------------------

export type ResultadoStockDiario =
  | {
      enviado: true;
      destinatarios: number;
      /** A quiénes se les mandó, para mostrarlo y para el log. */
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
   * Es el botón de prueba: antes de mandarle el stock a veinte personas,
   * quien carga puede verlo llegar a su propia bandeja. Una prueba no se
   * registra: no es el correo de la FFVV.
   */
  soloA?: string[];
};

/**
 * Arma los dos adjuntos y manda el correo. Lo llama el botón, siempre.
 *
 * Dos frenos, y los dos devuelven `enviado: false` en vez de lanzar: sin
 * stock que mandar y sin nadie a quien mandárselo. No hay ningún freno por
 * tiempo ni por "ya salió hoy": si una persona aprieta el botón es porque
 * quiere mandarlo, y discutirle a una acción explícita es tratarla como si
 * se hubiera equivocado. Lo que sí hace la pantalla es DECIRLE que ya
 * salió hoy, antes de que apriete.
 */
export async function enviarStockDiario(
  ahora: Date = new Date(),
  opciones: OpcionesStockDiario = {},
): Promise<ResultadoStockDiario> {
  const admin = createAdminClient() as unknown as ClienteStock;
  const prueba = (opciones.soloA ?? []).map((c) => c.trim()).filter(Boolean);
  const esPrueba = prueba.length > 0;
  const dia = diaLima(ahora);

  // Con `soloA` ni se consulta quiénes son los vendedores: no hace falta,
  // y así no hay forma de que una prueba termine saliendo a la lista
  // entera por un error de a quién se le pasa la lista.
  const [filas, resumen, destinatarios] = await Promise.all([
    listStockLotesCompleto({ orden: "producto" }, admin),
    getStockResumen(admin),
    esPrueba
      ? Promise.resolve(prueba.map((email) => ({ email, nombre: email })))
      : destinatariosFFVV(),
  ]);

  if (filas.length === 0) {
    return {
      enviado: false,
      motivo: "No hay stock cargado.",
      lotes: 0,
      destinatarios: destinatarios.length,
    };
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

  const enviosPrevios = esPrueba || !dia ? 0 : await enviosDeHoy(dia);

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
    // Dos adjuntos en base64 son bastante más que el aviso de un pedido.
    timeoutMs: 30_000,
  });

  if (!envio.ok) throw new Error(envio.error);

  // Sólo el correo de verdad deja huella. Una prueba a mano no es el
  // envío del día y no tiene por qué figurar como tal.
  if (dia && !esPrueba) {
    await registrarEnvio(dia, correos.length, filas.length, enviosPrevios);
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

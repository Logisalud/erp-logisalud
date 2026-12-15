/**
 * Avisos que el WMS le manda a Pedidos cuando emite o anula una guía
 * (contrato OS-3: docs/wms/contrato-pedidos-guia.md).
 *
 * Esto es dominio puro: interpreta y valida el cuerpo del aviso, sin tocar
 * la base ni la red. La regla que más importa vive acá y no en la ruta,
 * para que una prueba la pueda fijar: **un aviso de un entorno que no es
 * producción nunca se aplica**.
 */

export const TIPOS_CONOCIDOS = ["GUIA_EMITIDA", "GUIA_ANULADA"] as const;
export type TipoEvento = (typeof TIPOS_CONOCIDOS)[number];

/**
 * Entornos sobre los que NO se actúa. El contrato es tajante: «En el
 * simulador y en pruebas el `entorno` es `SIMULADOR` o `PRUEBA`: Pedidos no
 * debe facturar con ellos». Hoy los 3 avisos que el WMS tiene retenidos son
 * exactamente eso, de `PRUEBA`.
 */
export const ENTORNOS_DE_PRUEBA = ["SIMULADOR", "PRUEBA"] as const;

export type EventoWms = {
  eventoId: string;
  tipo: string;
  pedidoId: string | null;
  pedidoNumero: string | null;
  guia: string | null;
  entorno: string | null;
  creadoEn: string | null;
  payload: Record<string, unknown>;
};

export type MotivoDescarte =
  | "CUERPO_INVALIDO"
  | "SIN_EVENTO_ID"
  | "SIN_TIPO";

export type Interpretacion =
  | { ok: true; evento: EventoWms }
  | { ok: false; motivo: MotivoDescarte };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const texto = (v: unknown): string | null => {
  if (typeof v === "string" && v.trim()) return v.trim();
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return null;
};

/**
 * Interpreta el cuerpo del POST. Es deliberadamente permisivo con los
 * campos que no conoce: el WMS puede sumar eventos nuevos (el contrato ya
 * anticipa `SEGUIMIENTO`, `ESTADO_LOGISTICO` y `ENCUESTA_ENTREGA`) y un
 * aviso que no entendemos se guarda igual, sin aplicar. Rechazarlo haría
 * que el WMS lo reintentara para siempre.
 */
export function interpretarEvento(cuerpo: unknown): Interpretacion {
  if (!cuerpo || typeof cuerpo !== "object" || Array.isArray(cuerpo)) {
    return { ok: false, motivo: "CUERPO_INVALIDO" };
  }
  const o = cuerpo as Record<string, unknown>;

  const eventoId = texto(o.evento_id);
  if (!eventoId || !UUID.test(eventoId)) return { ok: false, motivo: "SIN_EVENTO_ID" };

  const tipo = texto(o.tipo);
  if (!tipo) return { ok: false, motivo: "SIN_TIPO" };

  return {
    ok: true,
    evento: {
      eventoId,
      tipo,
      pedidoId: texto(o.pedido_id),
      pedidoNumero: texto(o.pedido_numero),
      guia: texto(o.guia),
      entorno: texto(o.entorno),
      creadoEn: texto(o.creado_en),
      payload: o,
    },
  };
}

export const esEntornoDePrueba = (entorno: string | null): boolean =>
  entorno !== null && (ENTORNOS_DE_PRUEBA as readonly string[]).includes(entorno.toUpperCase());

export const esTipoConocido = (tipo: string): tipo is TipoEvento =>
  (TIPOS_CONOCIDOS as readonly string[]).includes(tipo);

/**
 * Por qué un aviso recibido queda sin aplicar. Devuelve `null` cuando no hay
 * nada que lo impida — hoy eso igual no lo aplica, porque esta pieza solo
 * recibe; es la pieza siguiente la que va a actuar sobre el pedido.
 */
export function motivoParaNoAplicar(e: EventoWms): string | null {
  if (esEntornoDePrueba(e.entorno)) {
    return `Aviso del entorno ${e.entorno}: no es producción, no se aplica sobre el pedido.`;
  }
  if (!esTipoConocido(e.tipo)) {
    return `Tipo de aviso desconocido (${e.tipo}): se guarda para revisarlo.`;
  }
  if (!e.pedidoId && !e.pedidoNumero) {
    return "El aviso no dice a qué pedido corresponde.";
  }
  return null;
}

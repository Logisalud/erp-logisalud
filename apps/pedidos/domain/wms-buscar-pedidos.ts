/**
 * Búsqueda de pedidos para la Orden de Salida tipo A del WMS: quien arma la orden no se sabe el número de memoria, así que busca por
 * número, RUC o razón social y elige. SOLO LECTURA. Los borradores no salen (todavía no son un pedido enviado).
 */

export const LIMITE_RESULTADOS = 8;
export const MINIMO_CARACTERES = 3;

export type ConsultaPedidos =
  | { tipo: "NUMERO"; numero: number; texto: string }
  | { tipo: "RUC"; texto: string }
  | { tipo: "TEXTO"; texto: string };

/** Interpreta lo que escribió la persona: «3611» o «PED-3611» es un número; 8 a 11 dígitos, un RUC o DNI; lo demás, el nombre del cliente. */
export function interpretarConsulta(q: string): ConsultaPedidos | null {
  const t = q.trim().replace(/\s+/g, " ");
  if (t.length < MINIMO_CARACTERES || t.length > 80) return null;
  const digitos = t.replace(/^[A-Za-z]+-?(\d{4}-)?/, "");
  if (/^\d{8,11}$/.test(t)) return { tipo: "RUC", texto: t };
  if (/^\d{1,7}$/.test(digitos)) return { tipo: "NUMERO", numero: Number(digitos), texto: t };
  // Lo que va a un ilike: sin comodines ni comas (las comas rompen el filtro `or` de PostgREST)
  const limpio = t.replace(/[%_,()*\\]/g, " ").trim();
  return limpio.length >= MINIMO_CARACTERES ? { tipo: "TEXTO", texto: limpio } : null;
}

export interface FilaBusqueda {
  id: string;
  numero: number | string;
  estado: string;
  fecha_creacion: string | null;
  razon_social_snapshot: string | null;
  direccion_snapshot: string | null;
  ubigeo_snapshot: string | null;
  vendedor_snapshot: string | null;
  customer: { ruc_o_documento: string | null; razon_social: string | null; direccion_fiscal: string | null } | null;
  seller: { nombre_completo: string | null } | null;
}

export interface PedidoEncontrado {
  pedidoId: string;
  numero: string;
  estado: string;
  fecha: string | null;
  cliente: { ruc: string; razonSocial: string; direccion: string; ubigeo: string };
  vendedor: string;
}

const t = (x: string | null | undefined) => (x ?? "").trim();

export function armarPedidoEncontrado(f: FilaBusqueda): PedidoEncontrado {
  return {
    pedidoId: f.id,
    numero: String(f.numero),
    estado: f.estado,
    fecha: f.fecha_creacion ? f.fecha_creacion.slice(0, 10) : null,
    cliente: {
      ruc: t(f.customer?.ruc_o_documento),
      razonSocial: t(f.razon_social_snapshot) || t(f.customer?.razon_social),
      direccion: t(f.direccion_snapshot) || t(f.customer?.direccion_fiscal),
      ubigeo: /^\d{6}$/.test(t(f.ubigeo_snapshot)) ? t(f.ubigeo_snapshot) : "",
    },
    vendedor: t(f.vendedor_snapshot) || t(f.seller?.nombre_completo),
  };
}

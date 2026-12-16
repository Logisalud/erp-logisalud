/**
 * Los pedidos listos para despacho, con la forma exacta del contrato con el
 * WMS (docs/wms/salidas/contrato-pedidos-wms.md). Dominio puro: recibe filas
 * ya leídas y arma el JSON. No toca la base ni Next.
 *
 * Lo que Pedidos NO tiene hoy y por eso no se manda (el contrato lo marca
 * como opcional): coordenadas y ventana de cita del cliente. Tampoco hay una
 * columna de "versión" ni un estado CANCELLED: la versión se deriva del
 * historial de estados y la cancelación queda lista para cuando exista (ver
 * docs/wms-pedidos-listos-reversa.md).
 */

import { hoyEnLima, type PlanSemanal } from "@/domain/ruteo";

export type EstadoContrato = "READY_FOR_OPERATIONS" | "CANCELLED";

export const ESTADOS_PARA_WMS: EstadoContrato[] = ["READY_FOR_OPERATIONS", "CANCELLED"];

export type FilaPedido = {
  id: string;
  numero: number | null;
  estado: string;
  /**
   * La versión que lleva el pedido. Opcional sólo para no romper a quien
   * arme una fila a mano en una prueba: en la base es NOT NULL con default 1
   * desde la migración 1082.
   */
  version?: number | null;
  fecha_envio: string | null;
  fecha_creacion: string | null;
  updated_at: string;
  ubigeo_snapshot: string | null;
  direccion_snapshot: string | null;
  razon_social_snapshot: string | null;
  vendedor_snapshot: string | null;
  customer: { id: string; razon_social: string; ruc_o_documento: string | null; whatsapp?: string | null } | null;
  payment_term: { nombre: string } | null;
  items: Array<{
    id: string;
    cantidad: number | string;
    product: { codigo_interno: string; descripcion: string; presentacion: string | null } | null;
  }>;
};

export type FilaHistorial = {
  order_id: string;
  estado_nuevo: string;
  motivo: string | null;
  fecha: string;
};

export type FilaObservacion = { order_id: string; comentario: string; fecha: string };

export type FilaFactura = { pedido_id: string; serie: string; numero: number };

export type DatosAuxiliares = {
  historial: FilaHistorial[];
  observaciones: FilaObservacion[];
  facturas: FilaFactura[];
  /** codigo_inei -> nombre del distrito */
  distritos: Record<string, string>;
  /** Ruteo de Pedidos (zonas de reparto y plan semanal). Opcional: sin esto los cuatro campos salen null. */
  ruteo?: DatosRuteo;
  /** customer_id -> teléfono del contacto principal (el que el transportista llama al llegar). Opcional: sin esto el pedido sale sin teléfono. */
  telefonos?: Record<string, string>;
};

export type DatosRuteo = {
  /** Solo zonas activas. */
  zonas: Array<{ id: number; codigo: string; nombre: string; orden_ruta: number }>;
  /** codigo_inei -> zona y orden del distrito dentro de la zona */
  ubigeoZona: Record<string, { zona_reparto_id: number; orden_distrito: number }>;
  plan: PlanSemanal;
};

/** `dias`: los días ISO (1 = lunes … 7 = domingo) en que el plan semanal visita la zona: el WMS arma la ruta de cada día con sus zonas. */
export type ZonaRepartoContrato = { codigo: string; nombre: string; orden_ruta: number; dias: number[] };

export type RuteoContrato = {
  zona_reparto: ZonaRepartoContrato | null;
  orden_distrito: number | null;
  /** Día ISO (1 = lunes … 7 = domingo) en que toca esa zona. */
  dia_planificado: number | null;
  /** Fecha concreta AAAA-MM-DD de ese día, desde hoy en Lima. */
  fecha_planificada: string | null;
};

export type LineaContrato = {
  lineaId: string;
  productoCodigo: string;
  descripcion: string;
  cantidad: number;
};

export type PedidoContrato = RuteoContrato & {
  pedidoId: string;
  numero: string;
  version: number;
  estado: EstadoContrato;
  fecha: string;
  modificadoEn: string;
  cliente: {
    id: string;
    nombre: string;
    ruc?: string;
    direccion?: string;
    distrito?: string;
    /** Ubigeo INEI (6 dígitos) de la dirección de entrega: el WMS lo usa para la guía (llegada) y para saber si va a Lima o a provincia. */
    ubigeo?: string;
    telefono?: string;
  };
  vendedor?: string;
  condicionPago?: string;
  factura?: string;
  observaciones?: string;
  motivoCancelacion?: string;
  lineas: LineaContrato[];
};

/** `total_listos`: cuántos pedidos listos (o cancelados) cuenta la base AL MOMENTO de responder, aparte de los que se arman: si no coincide con `pedidos.length`, el WMS avisa que algo se cortó. */
export type RespuestaContrato = { generado_en: string; pedidos: PedidoContrato[]; total_listos?: number };

/** YYYY-MM-DD del día de Lima (UTC-5, sin horario de verano). */
export function diaEnLima(instante: string): string {
  const t = new Date(instante);
  if (Number.isNaN(t.getTime())) return instante.slice(0, 10);
  return new Date(t.getTime() - 5 * 3600 * 1000).toISOString().slice(0, 10);
}

export function numeroDeFactura(f: FilaFactura): string {
  return `${f.serie}-${String(f.numero).padStart(5, "0")}`;
}

const SIN_RUTEO: RuteoContrato = {
  zona_reparto: null,
  orden_distrito: null,
  dia_planificado: null,
  fecha_planificada: null,
};

/**
 * A qué zona de reparto pertenece el destino y qué día le toca.
 *
 * Mismo criterio que la hoja de ruta de Operaciones (`repartirEnLaSemana`):
 * el próximo día del plan en que se visita la zona, contando desde hoy en
 * Lima (hoy cuenta) y dando la vuelta a la semana. Sin ubigeo o sin zona,
 * todo null: no se inventa nada. Una zona fuera del plan lleva zona y orden
 * pero sin día.
 */
export function ruteoDelPedido(
  ubigeo: string | null,
  ruteo: DatosRuteo | undefined,
  ahora: Date,
): RuteoContrato {
  if (!ubigeo || !ruteo) return { ...SIN_RUTEO };
  const u = ruteo.ubigeoZona[ubigeo];
  const zona = u ? ruteo.zonas.find((z) => z.id === u.zona_reparto_id) : undefined;
  if (!u || !zona) return { ...SIN_RUTEO };

  const hoy = hoyEnLima(ahora); // YYYY-MM-DD
  const [a, m, d] = hoy.split("-").map(Number);
  const hoyUtc = Date.UTC(a, m - 1, d);
  const diaHoy = new Date(hoyUtc).getUTCDay() || 7;

  const distancias = ruteo.plan
    .filter((p) => p.zonaIds.includes(zona.id))
    .map((p) => ({ dia: p.dia, distancia: (p.dia - diaHoy + 7) % 7 }))
    .sort((x, y) => x.distancia - y.distancia);
  const proximo = distancias[0];

  return {
    zona_reparto: { codigo: zona.codigo, nombre: zona.nombre, orden_ruta: zona.orden_ruta, dias: ruteo.plan.filter((p) => p.zonaIds.includes(zona.id)).map((p) => p.dia).sort((a, b) => a - b) },
    orden_distrito: u.orden_distrito,
    dia_planificado: proximo ? proximo.dia : null,
    fecha_planificada: proximo
      ? new Date(hoyUtc + proximo.distancia * 86400000).toISOString().slice(0, 10)
      : null,
  };
}

const masReciente = (a: string, b: string) => (new Date(a).getTime() >= new Date(b).getTime() ? a : b);

export function armarPedidoContrato(
  p: FilaPedido,
  aux: DatosAuxiliares,
  ahora: Date = new Date(),
): PedidoContrato | null {
  if (p.estado !== "READY_FOR_OPERATIONS" && p.estado !== "CANCELLED") return null;
  const estado: EstadoContrato = p.estado;

  const historial = aux.historial
    .filter((h) => h.order_id === p.id)
    .sort((a, b) => new Date(a.fecha).getTime() - new Date(b.fecha).getTime());
  /*
    La versión sale de la columna (migración 1082), no de contar el
    historial.

    Antes se deducía: «cada vez que el pedido entra a listo o a cancelado
    cuenta una versión». El problema es que EDITAR un pedido ya listo no
    cambia esa cuenta — le quitabas una línea y el WMS seguía viendo la
    versión 1, así que preparaba lo viejo sin enterarse. El contrato apoya
    todo su mecanismo de «Cambió: revisar» en este número.

    El `??` cubre una fila vieja o armada a mano; en la base nunca es nulo.
  */
  const version = Math.max(1, Number(p.version ?? 1));
  const modificadoEn = historial.reduce((m, h) => masReciente(m, h.fecha), p.updated_at);

  const observaciones = aux.observaciones
    .filter((o) => o.order_id === p.id)
    .sort((a, b) => new Date(a.fecha).getTime() - new Date(b.fecha).getTime())
    .map((o) => o.comentario.trim())
    .filter(Boolean)
    .join(" / ");

  const factura = aux.facturas.find((f) => f.pedido_id === p.id);
  const distrito = p.ubigeo_snapshot ? aux.distritos[p.ubigeo_snapshot] : undefined;
  const nombre = p.customer?.razon_social ?? p.razon_social_snapshot ?? "";
  const ruc = p.customer?.ruc_o_documento ?? undefined;

  const lineas: LineaContrato[] = [...p.items]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((i) => ({
      lineaId: i.id,
      productoCodigo: i.product?.codigo_interno ?? "",
      descripcion: i.product?.descripcion ?? "",
      cantidad: Number(i.cantidad),
    }));

  const pedido: PedidoContrato = {
    pedidoId: p.id,
    numero: p.numero == null ? "" : String(p.numero),
    version,
    estado,
    fecha: diaEnLima(p.fecha_envio ?? p.fecha_creacion ?? p.updated_at),
    modificadoEn,
    cliente: { id: p.customer?.id ?? "", nombre },
    lineas,
    ...ruteoDelPedido(p.ubigeo_snapshot, aux.ruteo, ahora),
  };
  if (ruc) pedido.cliente.ruc = ruc;
  if (p.direccion_snapshot) pedido.cliente.direccion = p.direccion_snapshot;
  if (distrito) pedido.cliente.distrito = distrito;
  if (p.ubigeo_snapshot?.trim()) pedido.cliente.ubigeo = p.ubigeo_snapshot.trim();
  // el teléfono del contacto principal; si no hay, el celular (WhatsApp) de la ficha del cliente
  const telefono = (p.customer?.id ? aux.telefonos?.[p.customer.id]?.trim() : undefined) || p.customer?.whatsapp?.trim() || undefined;
  if (telefono) pedido.cliente.telefono = telefono;
  if (p.vendedor_snapshot) pedido.vendedor = p.vendedor_snapshot;
  if (p.payment_term?.nombre) pedido.condicionPago = p.payment_term.nombre;
  if (factura) pedido.factura = numeroDeFactura(factura);
  if (observaciones) pedido.observaciones = observaciones;
  if (estado === "CANCELLED") {
    const motivo = [...historial].reverse().find((h) => h.estado_nuevo === "CANCELLED")?.motivo?.trim();
    if (motivo) pedido.motivoCancelacion = motivo;
  }
  return pedido;
}

export function armarRespuestaContrato(
  filas: FilaPedido[],
  aux: DatosAuxiliares,
  ahora: Date = new Date(),
  totalListos?: number,
): RespuestaContrato {
  const pedidos = filas
    .map((f) => armarPedidoContrato(f, aux, ahora))
    .filter((p): p is PedidoContrato => p !== null);
  return { generado_en: ahora.toISOString(), pedidos, ...(totalListos !== undefined ? { total_listos: totalListos } : {}) };
}

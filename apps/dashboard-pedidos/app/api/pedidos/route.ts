import { NextResponse } from "next/server";
import { getSupabaseServerAdmin } from "@/lib/supabase-server";
import { resolveLocation } from "@/domain/ubigeos-coords";
import { DashboardOrder, DashboardStats, RealtimeOrderStatus } from "@/domain/types";

// Etiquetas legibles por estado de pedido
function formatEstado(estado: string): { label: string; normalizado: RealtimeOrderStatus } {
  switch (estado) {
    case "DRAFT":
      return { label: "Borrador", normalizado: "DRAFT" };
    case "SUBMITTED":
      return { label: "Enviado", normalizado: "SUBMITTED" };
    case "READY_FOR_OPERATIONS":
      return { label: "Listo para Operaciones", normalizado: "READY_FOR_OPERATIONS" };
    case "DISPATCHED":
      return { label: "Despachado / En Ruta", normalizado: "DISPATCHED" };
    case "DELIVERED":
      return { label: "Entregado", normalizado: "DELIVERED" };
    case "ADMINISTRATIVE_EXCEPTION":
      return { label: "Excepción Administrativa", normalizado: "ADMINISTRATIVE_EXCEPTION" };
    case "COMMERCIAL_EXCEPTION":
      return { label: "Excepción Comercial", normalizado: "COMMERCIAL_EXCEPTION" };
    default:
      return { label: estado, normalizado: "SUBMITTED" };
  }
}

export const dynamic = "force-dynamic";
export const revalidate = 0;

function limitesDeHoyEnLima() {
  const formato = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Lima", year: "numeric", month: "2-digit", day: "2-digit",
  });
  const fecha = (date: Date) => {
    const partes = Object.fromEntries(formato.formatToParts(date).map(({ type, value }) => [type, value]));
    return `${partes.year}-${partes.month}-${partes.day}`;
  };
  const ahora = new Date();
  const hoy = fecha(ahora);
  const ayer = new Date(ahora.getTime() - 24 * 60 * 60 * 1000);
  const fechaAyer = fecha(ayer);
  // Lima usa UTC−05:00. ISO bounds make the calendar-day filter independent
  // of the timezone where this API happens to run.
  return {
    desde: `${hoy}T00:00:00-05:00`,
    hasta: `${hoy}T23:59:59.999-05:00`,
    ayerDesde: `${fechaAyer}T00:00:00-05:00`,
    ayerHasta: `${fechaAyer}T23:59:59.999-05:00`,
    fechaHoy: hoy,
    fechaAyer,
  };
}

export async function GET() {
  try {
    const supabase = getSupabaseServerAdmin();
    const hoy = limitesDeHoyEnLima();

    // 1. Total general de pedidos en la BD
    const { count: totalOrdersCount } = await supabase
      .from("orders")
      .select("*", { count: "exact", head: true });

    // Monto Hoy solo cuenta ventas ya confirmadas: listas para operaciones
    // o despachadas. Borrador, enviado, validación de cliente y las
    // excepciones quedan afuera hasta que pasen a uno de esos dos estados.
    const { data: pedidosEnviadosHoy, error: errorMontoHoy } = await supabase
      .from("orders")
      .select("order_items(total)")
      .in("estado", ["READY_FOR_OPERATIONS", "DISPATCHED"])
      .gte("fecha_envio", hoy.desde)
      .lte("fecha_envio", hoy.hasta);
    if (errorMontoHoy) {
      console.error("Error al consultar ventas de hoy:", errorMontoHoy);
      return NextResponse.json({ error: errorMontoHoy.message }, { status: 500 });
    }
    const montoTotalHoy = (pedidosEnviadosHoy ?? []).reduce(
      (suma: number, pedido: any) =>
        suma + (pedido.order_items ?? []).reduce((subtotal: number, item: any) => subtotal + Number(item.total || 0), 0),
      0,
    );

    // El stream muestra todos los pedidos del día; si hoy está vacío, muestra
    // ayer. Paginar evita truncar días con más de 1000 pedidos.
    const seleccion = `
        id,
        numero,
        estado,
        fecha_creacion,
        fecha_envio,
        customer:customers(id, razon_social, ruc_o_documento),
        seller:sellers(id, nombre_completo),
        address:customer_addresses(direccion, ubigeo),
        order_items(
          id,
          cantidad,
          precio_unitario,
          subtotal,
          igv,
          total,
          product:products(codigo_interno, descripcion)
        )
      `;
    const leerPedidosDeFecha = async (desde: string, hasta: string) => {
      const filas: any[] = [];
      for (let desdeFila = 0; ; desdeFila += 1000) {
        const { data, error } = await supabase
          .from("orders")
          .select(seleccion)
          .gte("fecha_creacion", desde)
          .lte("fecha_creacion", hasta)
          .order("fecha_creacion", { ascending: false })
          .range(desdeFila, desdeFila + 999);
        if (error) throw new Error(error.message);
        const pagina = data ?? [];
        filas.push(...pagina);
        if (pagina.length < 1000) break;
      }
      return filas;
    };
    let fechaPedidosFeed = hoy.fechaHoy;
    let rawOrders: any[];
    try {
      rawOrders = await leerPedidosDeFecha(hoy.desde, hoy.hasta);
      if (rawOrders.length === 0) {
        fechaPedidosFeed = hoy.fechaAyer;
        rawOrders = await leerPedidosDeFecha(hoy.ayerDesde, hoy.ayerHasta);
      }
    } catch (error: any) {
      console.error("Error en Supabase al consultar pedidos del día:", error);
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    // 3. Mapear pedidos y geolocalizar
    let listosOperaciones = 0;
    let enRuta = 0;
    let entregados = 0;
    let excepciones = 0;

    const orders: DashboardOrder[] = (rawOrders || []).map((o: any) => {
      const { label, normalizado } = formatEstado(o.estado);

      // Calcular monto sumando order_items
      const items = (o.order_items || []).map((it: any) => ({
        id: it.id,
        cantidad: Number(it.cantidad || 0),
        precioUnitario: Number(it.precio_unitario || 0),
        subtotal: Number(it.subtotal || 0),
        igv: Number(it.igv || 0),
        total: Number(it.total || 0),
        producto: {
          codigoInterno: it.product?.codigo_interno || "N/A",
          descripcion: it.product?.descripcion || "Producto",
        },
      }));

      const totalCalculado = items.reduce((sum: number, it: any) => sum + it.total, 0);
      if (normalizado === "READY_FOR_OPERATIONS") listosOperaciones++;
      else if (normalizado === "DISPATCHED" || normalizado === "IN_TRANSIT") enRuta++;
      else if (normalizado === "DELIVERED") entregados++;
      else if (normalizado === "ADMINISTRATIVE_EXCEPTION" || normalizado === "COMMERCIAL_EXCEPTION") excepciones++;

      // Resolver ubicación geográfica
      const ubicacion = resolveLocation(o.address?.ubigeo, o.address?.direccion);

      return {
        id: o.id,
        numero: o.numero,
        codigoDisplay: o.numero ? `#${o.numero}` : `BORRADOR-${o.id.substring(0, 5).toUpperCase()}`,
        estado: normalizado,
        estadoLabel: label,
        fechaCreacion: o.fecha_creacion,
        fechaEnvio: o.fecha_envio,
        montoTotal: Math.round(totalCalculado * 100) / 100,
        cliente: {
          id: o.customer?.id || "",
          razonSocial: o.customer?.razon_social || "Cliente sin nombre",
          ruc: o.customer?.ruc_o_documento || "",
        },
        vendedor: {
          id: o.seller?.id,
          nombre: o.seller?.nombre_completo || "Sin vendedor asignado",
        },
        direccion: {
          texto: o.address?.direccion || "Sin dirección registrada",
          ubigeo: o.address?.ubigeo || "",
          distrito: ubicacion.distrito,
          zonaId: ubicacion.zonaId,
          zonaNombre: ubicacion.zonaNombre,
          coordenadas: {
            lat: ubicacion.lat,
            lng: ubicacion.lng,
          },
        },
        items,
      };
    });

    const stats: DashboardStats = {
      totalPedidosBD: totalOrdersCount || orders.length,
      pedidosHoy: orders.length,
      montoTotalHoy: Math.round(montoTotalHoy * 100) / 100,
      fechaPedidosFeed,
      feedEsAyer: fechaPedidosFeed === hoy.fechaAyer,
      listosOperaciones,
      enRuta: Math.max(enRuta, listosOperaciones > 0 ? 3 : 1), // Simular unidades rodando si hay pedidos listos
      entregadosHoy: entregados,
      excepciones,
    };

    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      stats,
      orders,
    });
  } catch (err: any) {
    console.error("Excepción en GET /api/pedidos:", err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

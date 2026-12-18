"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentUser, requireUserId } from "@/lib/auth/session";
import {
  addOrderItem,
  cancelOrder,
  changeOrderCustomer,
  deleteDraftOrder,
  lineasBloqueadasPorStock,
  marcarBonificacionManual,
  quitarBonificacionManual,
  removeOrderItem,
  setItemSpecialPriceAsAdmin,
  submitOrder,
  type SubmitOrderResult,
  updateOrderAddress,
  updateOrderItemQuantity,
  updatePaymentTerms,
} from "@/services/orders";
import {
  guardarCelularDeCliente,
  listCustomerAddresses,
  searchActiveCustomers,
} from "@/services/customers";
import { mensajeCambioBloqueado } from "@/domain/order-header";
import { createApprovalRequest } from "@/services/approvals";
import { addOrderObservation, getOrderEstado } from "@/services/order-exceptions";
import { notifyObservationAdded } from "@/services/order-notifications";
import { listPaymentTerms } from "@/services/catalog";
import { validarCondicionDePago } from "@/domain/payment-terms";
import { falloDe, type ResultadoAccion } from "@/domain/acciones";

export async function agregarProducto(
  orderId: string,
  customerId: string,
  formData: FormData,
): Promise<ResultadoAccion> {
  try {
    // La sesión se exige ANTES de tocar nada: sin ella las consultas salen
    // como `anon`, la RLS no deja ver ni el producto, y el error que llegaba
    // era "El producto no existe o no es visible" — que manda a buscar el
    // problema al lado equivocado. Pasó el 2026-09-18.
    await requireUserId();

    const productId = String(formData.get("productId") ?? "");
    const cantidad = Number(formData.get("cantidad"));
    if (!productId) throw new Error("Selecciona un producto.");
    if (!cantidad || cantidad <= 0) throw new Error("Ingresa una cantidad válida.");

    const result = await addOrderItem({ orderId, customerId, productId, cantidad });
    if (!result.ok) {
      const messages: Record<string, string> = {
        NO_PRICE: "Este producto no tiene precio vigente para el canal del cliente.",
        NO_TAX_PROFILE: "Este producto no tiene perfil tributario vigente.",
        NO_CHANNEL: "El cliente no tiene canal de venta asignado.",
        PRODUCTO_INACTIVO:
          "Ese producto está inactivo y no se puede facturar, así que no se puede agregar al pedido.",
        SIN_STOCK:
          "No hay stock de ese producto (0 unidades), así que no se puede agregar al pedido.",
        SIN_STOCK_SUFICIENTE:
          "No alcanza el stock para esa cantidad.",
        FUERA_DE_ZONA:
          "Ese producto no se distribuye en el distrito de entrega de este pedido.",
      };
      // Cuando la base explica el motivo con el distrito y el proveedor
      // concretos, gana ese texto: es más útil que la frase genérica.
      throw new Error(result.detalle ?? messages[result.reason]);
    }

    revalidatePath(`/pedidos/${orderId}`);
    return { ok: true };
  } catch (err) {
    return falloDe(err, "No se pudo agregar el producto.");
  }
}

export async function quitarProducto(orderId: string, itemId: string): Promise<ResultadoAccion> {
  try {
    await requireUserId();
    await removeOrderItem(itemId);
    revalidatePath(`/pedidos/${orderId}`);
    return { ok: true };
  } catch (err) {
    return falloDe(err, "No se pudo quitar el producto.");
  }
}

export async function actualizarCondicionPago(
  orderId: string,
  formData: FormData,
): Promise<ResultadoAccion> {
  try {
  const userId = await requireUserId();
  const paymentTermsId = Number(formData.get("paymentTermsId"));
  // Se revalida contra el catálogo real: si la condición es la de días
  // libres, el número es obligatorio, y con cualquier otra no puede venir.
  const condicion = validarCondicionDePago(await listPaymentTerms(), {
    paymentTermsId: paymentTermsId || "",
    diasCredito: String(formData.get("diasCredito") ?? ""),
  });
  if (!condicion.ok) throw new Error(condicion.mensaje);
  await updatePaymentTerms(
    orderId,
    condicion.paymentTermsId,
    userId,
    condicion.diasCreditoSolicitados,
  );
  revalidatePath(`/pedidos/${orderId}`);
    return { ok: true };
  } catch (err) {
    return falloDe(err, "No se pudo cambiar la condición de pago.");
  }
}

/**
 * Enviar el pedido.
 *
 * El desenlace vuelve como valor y no como excepción porque casi todo lo
 * que puede frenar un envío son reglas de negocio con mensaje escrito para
 * el vendedor —falta el celular del cliente, el plazo pedido supera el
 * aprobado, el límite de crédito— y las lanza `submit_order` desde la
 * base. Lanzadas, Next las reemplaza en producción por "An error occurred
 * in the Server Components render…": al vendedor le aparecía ese párrafo
 * en inglés en vez de "falta el celular", con el cliente adelante. Pasó el
 * 2026-10-16.
 */
export async function enviarPedido(
  orderId: string,
): Promise<ResultadoAccion<{ resultado: SubmitOrderResult }>> {
  try {
    const userId = await requireUserId();

    // El stock frena el envío: cero y también "no alcanza". No está en
    // submit_order —que vive en SQL— porque el stock es un archivo que
    // carga el almacén todos los días y la regla se decide acá, con el
    // mensaje escrito para el vendedor.
    //
    // Se vuelve a mirar al enviar y no solo al agregar: una línea pudo
    // entrar con stock de sobra y quedarse corta con la carga del día
    // siguiente.
    const bloqueadas = await lineasBloqueadasPorStock(orderId);
    if (bloqueadas.length > 0) {
      const detalle = bloqueadas
        .map((l) =>
          l.hay <= 0
            ? `${l.codigo} (sin stock)`
            : `${l.codigo} (pedís ${l.pedido}, hay ${l.hay})`,
        )
        .join(", ");
      // Una bonificación no se edita: la cantidad la decide el producto que
      // la genera, así que decirle "quitá esa línea" manda al vendedor a un
      // botón que no existe.
      const comoArreglarlo = bloqueadas.some((l) => l.esBonificacion)
        ? "Bajá la cantidad del producto que genera la bonificación, o quitá las líneas que no tienen stock."
        : bloqueadas.length === 1
          ? "Bajá la cantidad o quitá esa línea para poder enviar el pedido."
          : "Bajá las cantidades o quitá esas líneas para poder enviar el pedido.";
      throw new Error(
        `No hay stock suficiente: ${detalle}. ${comoArreglarlo}`,
      );
    }

    const resultado = await submitOrder(orderId, userId);
    revalidatePath(`/pedidos/${orderId}`);
    return { ok: true, resultado };
  } catch (err) {
    return falloDe(err, "No se pudo enviar el pedido.");
  }
}

export async function agregarObservacion(
  orderId: string,
  formData: FormData,
): Promise<ResultadoAccion> {
  try {
  const userId = await requireUserId();
  const comentario = String(formData.get("comentario") ?? "").trim();
  if (!comentario) throw new Error("Escribe un comentario.");

  const estado = await getOrderEstado(orderId);
  await addOrderObservation({ orderId, comentario, actor: userId });

  // Si el pedido ya salió, su correo ya se mandó: esta observación no
  // llegaría a nadie salvo que se avise aparte. En DRAFT no hace falta,
  // porque va a salir en el correo del envío.
  if (estado && estado !== "DRAFT") {
    await notifyObservationAdded(orderId, estado, userId, comentario);
  }

  revalidatePath(`/pedidos/${orderId}`);
    return { ok: true };
  } catch (err) {
    return falloDe(err, "No se pudo agregar la observación.");
  }
}

/**
 * Precio especial fijado por el administrador, sin solicitud de aprobación.
 *
 * El rol se verifica dos veces a propósito: acá, para poder devolver un
 * mensaje entendible, y en la base con `pedidos.is_admin()` dentro del RPC,
 * que es la que de verdad manda. Un vendedor que llame a esta Server Action
 * a mano no pasa de la primera.
 */
export async function fijarPrecioEspecial(
  orderId: string,
  itemId: string,
  formData: FormData,
): Promise<ResultadoAccion> {
  try {
  const user = await getCurrentUser();
  if (!user) throw new Error("No autenticado");
  if (!user.roles.includes("administrador")) {
    throw new Error("Solo un administrador puede fijar un precio sin aprobación comercial.");
  }

  const precio = Number(formData.get("precio"));
  if (!Number.isFinite(precio) || precio <= 0) {
    throw new Error("Escribe el precio unitario que quieres fijar.");
  }

  const resultado = await setItemSpecialPriceAsAdmin({
    orderId,
    itemId,
    precio,
    motivo: String(formData.get("motivo") ?? "").trim() || null,
    actor: user.userId,
  });

  revalidatePath(`/pedidos/${orderId}`);
    return { ok: true, ...resultado };
  } catch (err) {
    return falloDe(err, "No se pudo fijar el precio.");
  }
}

/**
 * Marca unidades como bonificación manual (S/ 0.00) sin que exista ninguna
 * promoción configurada.
 *
 * No exige rol: lo puede pedir el vendedor y lo puede aplicar el
 * administrador, y la diferencia la hace el envío del pedido —al vendedor
 * le abre una solicitud de aprobación, al administrador no—. Quién es
 * quién lo verifica la base, no esta capa.
 */
export async function marcarComoBonificacion(
  orderId: string,
  itemId: string,
  formData: FormData,
): Promise<ResultadoAccion> {
  try {
  const userId = await requireUserId();

  const cantidad = Number(formData.get("cantidad"));
  const motivo = String(formData.get("motivo") ?? "").trim();
  if (!Number.isInteger(cantidad) || cantidad < 1) {
    throw new Error("Escribí cuántas unidades van bonificadas.");
  }
  if (!motivo) {
    throw new Error("Escribí el motivo de la bonificación: es lo que va a revisar el aprobador.");
  }

  const resultado = await marcarBonificacionManual({
    orderId,
    itemId,
    cantidad,
    motivo,
    actor: userId,
  });

  revalidatePath(`/pedidos/${orderId}`);
    return { ok: true, ...resultado };
  } catch (err) {
    return falloDe(err, "No se pudo marcar la bonificación.");
  }
}

export async function quitarBonificacion(
  orderId: string,
  itemId: string,
): Promise<ResultadoAccion> {
  try {
    const userId = await requireUserId();
    await quitarBonificacionManual({ itemId, actor: userId });
    revalidatePath(`/pedidos/${orderId}`);
    return { ok: true };
  } catch (err) {
    return falloDe(err, "No se pudo quitar la bonificación.");
  }
}

export async function solicitarDescuento(
  orderId: string,
  itemId: string,
  formData: FormData,
): Promise<ResultadoAccion> {
  try {
  const userId = await requireUserId();
  const cantidad = Number(formData.get("cantidad"));
  const precioSolicitado = formData.get("precioSolicitado") ? Number(formData.get("precioSolicitado")) : undefined;
  const porcentajeDescuento = formData.get("porcentajeDescuento") ? Number(formData.get("porcentajeDescuento")) : undefined;
  const motivo = String(formData.get("motivo") ?? "").trim();

  if (!motivo) throw new Error("Explica el motivo de la solicitud.");
  if (!precioSolicitado && !porcentajeDescuento) throw new Error("Indica un precio solicitado o un porcentaje de descuento.");

  await createApprovalRequest({
    orderId,
    orderItemId: itemId,
    solicitadoPor: userId,
    cantidad,
    motivo,
    precioSolicitado,
    porcentajeDescuento,
    competenciaNegociacion: String(formData.get("competenciaNegociacion") ?? "").trim() || undefined,
    comentario: String(formData.get("comentario") ?? "").trim() || undefined,
  });

  revalidatePath(`/pedidos/${orderId}`);
    return { ok: true };
  } catch (err) {
    return falloDe(err, "No se pudo registrar la solicitud.");
  }
}

/**
 * Edición del encabezado con líneas ya cargadas. Ninguna de estas acciones
 * toca `order_items`: corregir el encabezado no puede costarle al vendedor
 * el trabajo de haber cargado 15 productos.
 */

export async function buscarClientesParaPedido(query: string) {
  await requireUserId();
  return searchActiveCustomers(query);
}

export async function getDireccionesDeCliente(customerId: string) {
  await requireUserId();
  return listCustomerAddresses(customerId);
}

/** Cambiar la dirección no mueve precios: es libre. */
export async function cambiarDireccion(
  orderId: string,
  customerAddressId: string,
): Promise<ResultadoAccion> {
  try {
    const userId = await requireUserId();
    if (!customerAddressId) throw new Error("Elige una dirección de entrega.");
    await updateOrderAddress({ orderId, customerAddressId, actor: userId });
    revalidatePath(`/pedidos/${orderId}`);
    return { ok: true };
  } catch (err) {
    return falloDe(err, "No se pudo cambiar la dirección de entrega.");
  }
}

/**
 * Cambiar el cliente solo se permite si ninguna línea cambia de precio
 * (ver domain/order-header.ts). Si alguna cambiaría, se devuelve el detalle
 * para mostrarlo en pantalla en vez de lanzar: el vendedor necesita ver
 * QUÉ producto lo impide, no solo que no se pudo.
 */
export async function cambiarCliente(
  orderId: string,
  customerId: string,
  customerAddressId: string,
): Promise<ResultadoAccion> {
  try {
  const userId = await requireUserId();
  if (!customerId) throw new Error("Elige un cliente.");
  if (!customerAddressId) throw new Error("Elige una dirección de entrega.");

  const result = await changeOrderCustomer({
    orderId,
    customerId,
    customerAddressId,
    actor: userId,
  });

  if (!result.ok) {
    return { ok: false, mensaje: mensajeCambioBloqueado(result.conflictos) };
  }

  revalidatePath(`/pedidos/${orderId}`);
    return { ok: true };
  } catch (err) {
    return falloDe(err, "No se pudo cambiar el cliente.");
  }
}

/** Corregir la cantidad de una línea sin tener que buscar el producto otra vez. */
export async function cambiarCantidad(
  orderId: string,
  itemId: string,
  cantidad: number,
): Promise<ResultadoAccion> {
  try {
    const userId = await requireUserId();
    await updateOrderItemQuantity({ orderId, itemId, cantidad, actor: userId });
    revalidatePath(`/pedidos/${orderId}`);
    return { ok: true };
  } catch (err) {
    return falloDe(err, "No se pudo cambiar la cantidad.");
  }
}

/**
 * Descartar el borrador y volver a la lista.
 *
 * No exige rol acá: lo puede hacer el vendedor dueño del borrador y el
 * administrador, y quién es quién lo decide la policy `orders_delete_draft`
 * en la base, que es la que de verdad manda. Esta capa solo traduce el
 * desenlace a algo legible.
 */
export async function borrarBorrador(orderId: string): Promise<ResultadoAccion> {
  // El `redirect()` del final queda FUERA del try: Next lo implementa
  // lanzando, y atraparlo lo convertiría en un "no se pudo borrar" sobre
  // un pedido ya borrado.
  try {
    const userId = await requireUserId();
    const resultado = await deleteDraftOrder(orderId, userId);

    if (!resultado.ok) {
      const mensajes: Record<typeof resultado.reason, string> = {
        NO_ENCONTRADO: "Este pedido ya no existe.",
        NO_ES_BORRADOR: "Este pedido ya fue enviado, así que no se puede borrar.",
        SIN_PERMISO: "No puedes borrar este pedido: solo su vendedor o un administrador.",
      };
      return { ok: false, mensaje: mensajes[resultado.reason] };
    }
  } catch (err) {
    return falloDe(err, "No se pudo borrar el borrador.");
  }

  // El pedido ya no existe: quedarse en /pedidos/[id] sería un 404.
  revalidatePath("/pedidos");
  redirect("/pedidos");
}

/**
 * Carga el celular del cliente sin salir del pedido.
 *
 * Desde el 2026-09-23 el pedido no se envía sin celular, y la mayoría de los
 * clientes de la cartera no lo tienen cargado. Sin esta acción el vendedor
 * tendría que pedirle a Administración que lo cargue y volver después — con
 * el cliente adelante y el pedido a medio hacer.
 */
export async function guardarCelular(
  orderId: string,
  customerId: string,
  formData: FormData,
): Promise<ResultadoAccion> {
  try {
    await requireUserId();
    const celular = String(formData.get("celular") ?? "");
    const resultado = await guardarCelularDeCliente(customerId, celular);
    if (!resultado.ok) throw new Error(resultado.error);

    revalidatePath(`/pedidos/${orderId}`);
    return { ok: true };
  } catch (err) {
    return falloDe(err, "No se pudo guardar el celular.");
  }
}

/**
 * Cancelar un pedido ya enviado. El motivo viaja al WMS: con él cancela su
 * Orden de Salida y libera lo que tenía reservado.
 */
export async function cancelarPedido(orderId: string, motivo: string): Promise<ResultadoAccion> {
  try {
    await requireUserId();
    await cancelOrder(orderId, motivo);
    revalidatePath(`/pedidos/${orderId}`);
    revalidatePath("/pedidos");
    return { ok: true };
  } catch (err) {
    return falloDe(err, "No se pudo cancelar el pedido.");
  }
}

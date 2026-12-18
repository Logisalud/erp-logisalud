/**
 * Reglas de presentación de productos.
 *
 * Los códigos que empiezan con `BO` son la versión de BONIFICACIÓN de su par
 * regular: `BOBSA207` es la bonificación de `BSA207`, y ambos traen la
 * **misma descripción exacta**. En pantalla se ven idénticos, así que un
 * vendedor puede agregar el equivocado sin darse cuenta.
 *
 * La solución es de presentación, no de datos: se marca visualmente, sin
 * tocar `products.descripcion`.
 */

/**
 * ¿Es la versión de bonificación?
 *
 * OJO — la regla es el prefijo `BO` y nada más, que es como lo confirmó el
 * usuario. Eso significa que **un producto regular cuyo código empiece con
 * `BO` se marcaría como bonificación por error**. Hoy no hay ninguno, pero
 * si el catálogo crece con un código así, esto hay que endurecerlo
 * (por ejemplo, exigiendo que exista el par sin el prefijo).
 */
export function esBonificacion(codigoInterno: string): boolean {
  const codigo = codigoInterno.trim().toUpperCase();
  return codigo.startsWith("BO") && codigo.length > 2;
}

/** El código del producto regular del que esto es bonificación. */
export function codigoRegularDeBonificacion(codigoInterno: string): string | null {
  const codigo = codigoInterno.trim().toUpperCase();
  return esBonificacion(codigo) ? codigo.slice(2) : null;
}

export const SUFIJO_BONIFICACION = " (Bonificación)";

/**
 * El código que se MUESTRA para una línea bonificada.
 *
 * El motor de promociones entrega la bonificación como una línea del mismo
 * producto a S/ 0.00 (`es_linea_gratis`), así que en el papel el código es
 * el del producto regular: "DHP200" cobrado y "DHP200" gratis, dos veces el
 * mismo código. Quien prepara el despacho separa el bonificado por su
 * código `BO`, así que acá se le antepone.
 *
 * **Sólo visualización**: no toca `products.codigo_interno` ni supone que
 * exista una fila con ese código. Si el producto ya es una bonificación
 * —el día que una promo bonifique con el par `BO` real— se devuelve tal
 * cual, para no terminar en "BOBODHP200".
 */
export function codigoVisibleDeLineaGratis(codigoInterno: string): string {
  const codigo = codigoInterno.trim().toUpperCase();
  if (codigo === "" || esBonificacion(codigo)) return codigoInterno;
  return `BO${codigo}`;
}

/**
 * Nombre a mostrar. Agrega "(Bonificación)" cuando corresponde, para que sea
 * imposible confundir el producto con su par regular.
 *
 * **No se usa en los documentos fiscales**: la descripción del comprobante y
 * de la guía tiene que ser la del producto, y marcar una bonificación ahí es
 * una decisión tributaria (transferencia gratuita), no de interfaz.
 */
export function displayNombreProducto(descripcion: string, codigoInterno: string): string {
  const nombre = descripcion.trim();
  if (!esBonificacion(codigoInterno)) return nombre;
  // Si ya viene marcada desde el origen, no se marca dos veces.
  if (nombre.toLowerCase().includes("bonificaci")) return nombre;
  return `${nombre}${SUFIJO_BONIFICACION}`;
}

/**
 * El nombre con su presentación, para poder ELEGIR entre productos que se
 * llaman igual.
 *
 * La descripción sola no alcanza: hoy **72 de los 240 productos ofrecibles
 * comparten nombre con otro** (36 nombres repetidos). "DIPHADIC LONG" son
 * dos productos distintos —la caja de 100 cápsulas y la ampolla— y en el
 * buscador se veían idénticos, con el código como única diferencia. El
 * vendedor no tiene por qué saberse los códigos.
 *
 * La presentación no se agrega si la descripción ya la dice: varios
 * productos traen todo en el nombre ("... CJA X 50 AMP") y repetirlo sólo
 * alarga la línea.
 */
export function displayProductoConPresentacion(
  descripcion: string,
  codigoInterno: string,
  presentacion?: string | null,
): string {
  const nombre = displayNombreProducto(descripcion, codigoInterno);
  const detalle = presentacion?.trim();
  if (!detalle) return nombre;

  // Comparación tolerante: los mismos datos escritos distinto ("CJA X 50" y
  // "CAJA x 50") no cuentan como repetición, pero un calce literal sí.
  const normalizar = (t: string) =>
    t
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "");
  if (normalizar(nombre).includes(normalizar(detalle))) return nombre;

  return `${nombre} — ${detalle}`;
}

/**
 * ¿Este producto se le puede ofrecer al vendedor al armar un pedido?
 *
 * - **Activo.** Un producto inactivo no se puede facturar. Desde `0052` eso
 *   incluye a los que no existen en el catálogo de NubeFact.
 * - **Con precio vigente** en algún canal, o no hay con qué valorizar la
 *   línea… **salvo las bonificaciones**: se entregan gratis y la mayoría no
 *   tiene precio propio en ninguna lista, así que exigirles precio era lo
 *   que las dejaba fuera del buscador. Entran a S/ 0.00 explícito.
 *
 * Vive acá y no dentro de la pantalla para que la regla se pueda probar y
 * para que no se desincronice entre los lugares que la aplican. La garantía
 * fuerte igual está en el servidor: `addOrderItem` rechaza un producto
 * inactivo aunque la petición venga armada a mano.
 */
export function esOfrecibleEnPedido(producto: {
  estado: string;
  hasCurrentPrice: boolean;
  /** Hace falta para reconocer una bonificación. Sin él se exige precio. */
  codigo_interno?: string;
}): boolean {
  if (producto.estado !== "activo") return false;
  if (producto.hasCurrentPrice) return true;
  return producto.codigo_interno !== undefined && esBonificacion(producto.codigo_interno);
}

/**
 * ¿Esta línea puede ir sin precio de lista, a S/ 0.00?
 *
 * Sólo las bonificaciones. Es una excepción angosta y explícita: para
 * cualquier otro producto, "no tiene precio" es un dato que falta y la
 * línea se bloquea en vez de valorizarse en cero por accidente.
 *
 * NO es el motor de promociones (escalas, "3+1" automático): eso sigue
 * pendiente de diseño. Esto sólo permite cargar a mano una bonificación
 * que ya se acordó con el cliente.
 */
/**
 * Un producto que existe y está activo pero que el vendedor NO puede pedir.
 *
 * Es el complemento exacto de `esOfrecibleEnPedido`, y existe para poder
 * DECIRLO en pantalla. Antes estos productos simplemente no aparecían en el
 * buscador: el vendedor veía el producto en Stock, lo escribía acá y no salía
 * nada, sin ninguna explicación. Pasó con `PLGS24` (ASHWCALMEX) el
 * 2026-09-16, con 121 unidades en almacén.
 */
export function faltaPrecioParaPedir(producto: {
  estado: string;
  hasCurrentPrice: boolean;
  codigo_interno?: string;
}): boolean {
  return producto.estado === "activo" && !esOfrecibleEnPedido(producto);
}

export function admitePrecioCero(codigoInterno: string): boolean {
  return esBonificacion(codigoInterno);
}

/**
 * ¿Se puede ofrecer este producto, mirando el stock?
 *
 * Regla de negocio (2026-10-22): **stock 0 bloquea**. Lo que el almacén no
 * tiene no se vende: el vendedor lo ofrecía igual, el pedido entraba, y el
 * problema aparecía recién en el despacho, con el cliente esperando.
 */
export function hayStockParaPedir(stock: number): boolean {
  return stock > 0;
}

/**
 * ¿La cantidad pedida supera lo que hay?
 *
 * Regla de negocio (2026-12-18): **pedir de más bloquea igual que pedir
 * sobre cero**. Hasta esta fecha solo avisaba, con el argumento de que el
 * archivo del almacén es la foto del día y frenar costaría ventas. En la
 * práctica el aviso se pasaba por alto —salía al lado de la línea, arriba
 * en la lista, y abajo el botón de enviar no decía nada— y el pedido
 * llegaba a despacho con más de lo que había. El pedido 737 pidió 100
 * cajas de LIXAVAN 20MG habiendo 86.
 *
 * El costo de la regla nueva es real y conocido: si el archivo está
 * atrasado respecto de lo que entró hoy a almacén, se frena una venta que
 * se podía hacer. Se eligió ese costo antes que el de prometerle al
 * cliente mercadería que no existe.
 *
 * Cero entra acá por sí solo: cualquier cantidad supera a cero. Se deja
 * igual `hayStockParaPedir` porque el catálogo lo usa para otra pregunta
 * —si el producto se puede ofrecer— y ahí no hay cantidad todavía.
 */
export function excedeElStock(cantidad: number, stock: number): boolean {
  return cantidad > stock;
}

/** Cómo se escribe el stock en pantalla, con su unidad. */
export function etiquetaDeStock(stock: number, vencePronto = 0): string {
  if (stock <= 0) return "Sin stock";
  const base = `Stock: ${stock.toLocaleString("es-PE")}`;
  // Con el stock del WMS (apagado hasta el go-live): los lotes que vencen en
  // menos de 90 días se cuentan, pero el vendedor tiene que saberlo.
  if (vencePronto > 0) return `${base} (${vencePronto.toLocaleString("es-PE")} vencen en menos de 90 días)`;
  return base;
}

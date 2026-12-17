/**
 * El precio de un producto puede depender de a dónde se entrega.
 *
 * Prades manda dos listas, una de Lima y otra de regiones, y la segunda
 * sube el precio sólo en el canal Horizontal. En la base eso vive como
 * una columna `ambito` en `price_list_items`:
 *
 *   'general'  — vale para todo el país. Es lo que tienen todas las filas
 *                viejas y todos los proveedores con una sola lista.
 *   'regiones' — pisa al general cuando la entrega es fuera de Lima y
 *                Callao.
 *
 * Quien pregunta por un precio trae las filas de los dos ámbitos y usa
 * esto para quedarse con la que corresponde. La regla es una sola y vive
 * acá para que la pantalla, el pedido y la factura del WMS no la
 * escriban cada una a su manera.
 */

export const AMBITO_GENERAL = "general";
export const AMBITO_REGIONES = "regiones";

export type Ambito = typeof AMBITO_GENERAL | typeof AMBITO_REGIONES;

export type FilaPrecioConAmbito = {
  product_id: string;
  precio: number | string;
  ambito: string | null;
};

/**
 * Arma el mapa producto → precio quedándose, para cada producto, con la
 * fila del ámbito pedido y cayendo a la general si no hay.
 *
 * Cae a la general a propósito: un proveedor sin lista de provincia tiene
 * que seguir vendiendo en todo el país con su precio único. Si esto
 * devolviera null, cargar la lista de Prades habría dejado sin precio a
 * los otros diez proveedores.
 */
export function preciosSegunAmbito(
  filas: FilaPrecioConAmbito[],
  ambito: string,
): Map<string, number> {
  const precios = new Map<string, number>();
  const especificas = new Set<string>();

  for (const fila of filas) {
    const esDelAmbito = fila.ambito === ambito && ambito !== AMBITO_GENERAL;
    const esGeneral = (fila.ambito ?? AMBITO_GENERAL) === AMBITO_GENERAL;

    // Una fila de otro ámbito (p. ej. 'regiones' mirando un pedido de
    // Lima) no se mira nunca.
    if (!esDelAmbito && !esGeneral) continue;

    // La específica gana siempre, sin importar en qué orden lleguen.
    if (especificas.has(fila.product_id) && !esDelAmbito) continue;
    if (esDelAmbito) especificas.add(fila.product_id);

    precios.set(fila.product_id, Number(fila.precio));
  }

  return precios;
}

/**
 * Los dos departamentos que se consideran "Lima" a efectos de precio.
 * Callao va con Lima porque el reparto es el mismo camión.
 */
export const DEPARTAMENTOS_DE_LIMA = ["LIMA", "CALLAO"];

/**
 * El ámbito que le toca a un departamento. Un departamento vacío o
 * desconocido cae en 'general': se cobra el precio de Lima, que es el más
 * barato, en vez de recargarle a alguien por un dato que falta.
 *
 * Es la misma regla que `pedidos.ambito_de_ubigeo()` en la base. Existe
 * acá para los lugares que no pueden llamar a una función de Postgres —
 * la ruta de facturación del WMS, por ejemplo, tiene prohibido usar
 * `.rpc()` porque es de solo lectura.
 */
export function ambitoDeDepartamento(departamento: string | null | undefined): Ambito {
  const nombre = (departamento ?? "").trim().toUpperCase();
  if (!nombre) return AMBITO_GENERAL;
  return DEPARTAMENTOS_DE_LIMA.includes(nombre) ? AMBITO_GENERAL : AMBITO_REGIONES;
}

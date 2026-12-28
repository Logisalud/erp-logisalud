import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { stockParaVender, type ClienteStock } from "@/services/stock";

/** Tope de códigos por consulta: estrella.pe vende poco más de cien presentaciones. */
export const MAX_CODIGOS = 300;

export type StockEstrella = {
  generado_en: string;
  /** Solo los códigos pedidos que existen en el maestro. Sin stock = 0. */
  productos: { codigo: string; disponible: number }[];
  /** Códigos pedidos que el maestro no conoce: la web no los toca. */
  desconocidos: string[];
};

/**
 * Lee la lista de códigos de la URL. Devuelve null si está vacía, tiene
 * algo que no parece un código, o pasa el tope.
 */
export function leerCodigos(valor: string | null): string[] | null {
  const codigos = Array.from(new Set((valor ?? "").split(",").map((c) => c.trim().toUpperCase()).filter(Boolean)));
  if (codigos.length === 0 || codigos.length > MAX_CODIGOS) return null;
  return codigos.every((c) => /^[A-Z0-9-]{1,30}$/.test(c)) ? codigos : null;
}

/**
 * El stock de los productos que vende estrella.pe. Usa `stockParaVender()`,
 * la misma fuente que ven los vendedores al armar el pedido: hoy el archivo
 * diario y, cuando se encienda `STOCK_DESDE_WMS`, el WMS. La web no se
 * entera del cambio.
 *
 * Va con el cliente admin porque quien pide es un servidor sin sesión; por
 * eso devuelve solo código y cantidad de lo que se pidió: ni lotes, ni
 * proveedores, ni precios.
 */
export async function cargarStockEstrella(codigos: string[]): Promise<StockEstrella> {
  const db = createAdminClient();
  const [{ data, error }, stock] = await Promise.all([
    db.from("products").select("id, codigo_interno").in("codigo_interno", codigos),
    stockParaVender(db as unknown as ClienteStock),
  ]);
  if (error) throw new Error(error.message);
  // Un mapa vacío es una lectura fallida o una carga a medias, no un
  // almacén vacío: mejor no responder que apagar toda la tienda.
  if (stock.size === 0) throw new Error("El stock llegó vacío.");

  const productos = ((data ?? []) as { id: string; codigo_interno: string }[]).map((p) => ({
    codigo: p.codigo_interno.trim().toUpperCase(),
    disponible: Math.max(0, Math.floor(stock.get(p.id)?.disponible ?? 0)),
  }));
  const conocidos = new Set(productos.map((p) => p.codigo));
  return {
    generado_en: new Date().toISOString(),
    productos,
    desconocidos: codigos.filter((c) => !conocidos.has(c)),
  };
}

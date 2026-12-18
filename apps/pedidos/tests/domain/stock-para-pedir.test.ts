import { describe, expect, it } from "vitest";
import { etiquetaDeStock, excedeElStock, hayStockParaPedir } from "@/domain/products";

/**
 * Lo que el almacén no tiene no se vende.
 *
 * Hasta ahora el vendedor armaba el pedido sin ver el stock: lo ofrecía,
 * el pedido entraba, y el problema aparecía recién en el despacho con el
 * cliente esperando.
 *
 * Pedir de MÁS avisaba sin frenar, hasta el 18-dic-2026: el aviso salía al
 * lado de la línea y se pasaba por alto (el pedido 737 pidió 100 cajas
 * habiendo 86). Desde esa fecha frena igual que el cero.
 */
describe("stock al armar el pedido", () => {
  it("cero bloquea", () => {
    expect(hayStockParaPedir(0)).toBe(false);
    expect(hayStockParaPedir(1)).toBe(true);
  });

  it("un producto que no está en el archivo del almacén cuenta como cero", () => {
    // La pantalla resuelve el faltante con `?? 0`: no tener fila y tener
    // cero son lo mismo para quien vende.
    const sinFila: Record<string, number> = {};
    expect(hayStockParaPedir(sinFila["PRODUCTO-QUE-NO-ESTA"] ?? 0)).toBe(false);
  });

  it("un stock negativo —dato sucio— se trata como sin stock, no como disponible", () => {
    expect(hayStockParaPedir(-3)).toBe(false);
  });

  it("pedir más de lo que hay frena", () => {
    expect(excedeElStock(20, 5)).toBe(true);
    expect(excedeElStock(6, 5)).toBe(true);
  });

  it("pedir justo lo que hay se puede", () => {
    expect(excedeElStock(5, 5)).toBe(false);
    expect(excedeElStock(1, 5)).toBe(false);
  });

  it("sobre cero cualquier cantidad frena, sin necesidad de un caso aparte", () => {
    expect(excedeElStock(1, 0)).toBe(true);
    expect(excedeElStock(100, 0)).toBe(true);
  });

  it("un stock negativo —dato sucio— frena cualquier cantidad", () => {
    expect(excedeElStock(1, -3)).toBe(true);
  });

  it("escribe el stock con su número, y «Sin stock» cuando no hay", () => {
    expect(etiquetaDeStock(0)).toBe("Sin stock");
    expect(etiquetaDeStock(-1)).toBe("Sin stock");
    expect(etiquetaDeStock(12)).toBe("Stock: 12");
    expect(etiquetaDeStock(13286)).toBe("Stock: 13,286");
  });
});

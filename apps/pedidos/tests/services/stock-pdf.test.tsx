import { describe, expect, it } from "vitest";
import { buildStockPdf, buildStockPdfFilename } from "@/services/stock-pdf";
import type { StockLoteRow } from "@/services/stock";

function lote(sobre: Partial<StockLoteRow> = {}): StockLoteRow {
  return {
    id: "1",
    codigo: "PLGS05",
    descripcion: "COLLAGEN PRETTY VITALS LATA X 300 GR",
    principioActivo: "COLAGENO HIDROLIZADO, ACIDO HIALURONICO",
    lote: "L-2601",
    fechaVencimiento: "2028-03-01",
    cantidad: 240,
    fuente: "Almacén Lima",
    proveedor: "Prades",
    fechaActualizacion: "2026-11-29T22:10:00Z",
    ...sobre,
  };
}

describe("buildStockPdfFilename", () => {
  it("lleva la fecha de Lima, no la UTC", () => {
    // 02:00 UTC del 1 de diciembre son las 21:00 del 30 en Lima.
    expect(buildStockPdfFilename(new Date("2026-12-01T02:00:00Z"))).toBe("stock-2026-11-30.pdf");
  });

  it("una fecha inválida no rompe el nombre del archivo", () => {
    expect(buildStockPdfFilename(new Date("no es una fecha"))).toBe("stock-sin-fecha.pdf");
  });
});

describe("buildStockPdf", () => {
  it("devuelve un PDF de verdad", async () => {
    const pdf = await buildStockPdf([lote(), lote({ id: "2", lote: "L-2602" })], {
      ultimaCarga: "2026-11-29T22:10:00Z",
    });
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(pdf.length).toBeGreaterThan(1_000);
  }, 30_000);

  it("se arma igual sin stock y sin fecha de carga", async () => {
    // El cron no llega acá con cero filas, pero un PDF que explota con la
    // lista vacía es una bomba esperando a la mañana que el almacén no
    // cargue nada.
    const pdf = await buildStockPdf([], {});
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  }, 30_000);

  it("se arma con un producto sin principio activo ni proveedor", async () => {
    const pdf = await buildStockPdf(
      [lote({ principioActivo: null, proveedor: null, fechaVencimiento: null })],
      {},
    );
    expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  }, 30_000);
});

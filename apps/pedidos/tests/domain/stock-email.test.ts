import { describe, expect, it } from "vitest";
import {
  asuntoStock,
  avisoDeStockViejo,
  cuerpoStockHtml,
  cuerpoStockTexto,
  diasDesdeLaCarga,
} from "@/domain/stock-email";

/** 7 de la mañana de Lima = 12:00 UTC, que es cuando corre el cron. */
const MANANA_DEL_30 = new Date("2026-11-30T12:00:00Z");

const RESUMEN = {
  productos: 221,
  lotes: 257,
  unidades: 48_300,
  ultimaCarga: "2026-11-29T22:10:00Z",
};

describe("diasDesdeLaCarga", () => {
  it("cuenta días calendario de Lima, no múltiplos de 24 horas", () => {
    // 22:10 UTC del 29 son las 17:10 del 29 en Lima: un día, no cero.
    expect(diasDesdeLaCarga("2026-11-29T22:10:00Z", MANANA_DEL_30)).toBe(1);
  });

  it("una carga de esta madrugada es del mismo día", () => {
    expect(diasDesdeLaCarga("2026-11-30T08:00:00Z", MANANA_DEL_30)).toBe(0);
  });

  it("sin carga no hay días que contar", () => {
    expect(diasDesdeLaCarga(null, MANANA_DEL_30)).toBeNull();
  });
});

describe("avisoDeStockViejo", () => {
  it("no avisa nada cuando el stock es de ayer: a esa hora es lo normal", () => {
    // El correo sale antes de la carga del día, así que el stock de ayer
    // es el caso correcto. Avisar acá entrenaría a no leer el aviso.
    expect(avisoDeStockViejo("2026-11-29T22:10:00Z", MANANA_DEL_30)).toBeNull();
  });

  it("tampoco avisa si cargaron hoy", () => {
    expect(avisoDeStockViejo("2026-11-30T08:00:00Z", MANANA_DEL_30)).toBeNull();
  });

  it("avisa a partir de dos días, diciendo cuántos", () => {
    const aviso = avisoDeStockViejo("2026-11-28T15:00:00Z", MANANA_DEL_30);
    expect(aviso).toContain("hace 2 días");
  });

  it("avisa también cuando no hay ninguna carga registrada", () => {
    expect(avisoDeStockViejo(null, MANANA_DEL_30)).toContain("No hay registro");
  });
});

describe("asuntoStock", () => {
  it("lleva la fecha de Lima, no la UTC", () => {
    // 02:00 UTC del 1 de diciembre son las 21:00 del 30 de noviembre en
    // Lima. El asunto tiene que decir 30, que es el día del que habla.
    expect(asuntoStock(new Date("2026-12-01T02:00:00Z"))).toBe("Stock disponible — 30/11/2026");
  });
});

describe("el cuerpo del correo", () => {
  it("muestra los tres números con separador de miles", () => {
    const html = cuerpoStockHtml(RESUMEN, null);
    expect(html).toContain("221");
    expect(html).toContain("257");
    expect(html).toContain("48,300");
  });

  it("sin aviso no deja el bloque amarillo vacío", () => {
    expect(cuerpoStockHtml(RESUMEN, null)).not.toContain("#fef3c7");
  });

  it("con aviso lo pone arriba de todo, antes de los números", () => {
    const html = cuerpoStockHtml(RESUMEN, "El almacén no carga stock desde el lunes.");
    expect(html).toContain("El almacén no carga stock desde el lunes.");
    expect(html.indexOf("no carga stock")).toBeLessThan(html.indexOf("221"));
  });

  it("la versión en texto también lleva el aviso", () => {
    expect(cuerpoStockTexto(RESUMEN, "Atención: pasaron 3 días.")).toContain("Atención: pasaron 3 días.");
  });

  it("nombra los dos adjuntos, porque el correo no sirve sin ellos", () => {
    const html = cuerpoStockHtml(RESUMEN, null);
    expect(html).toContain("Excel");
    expect(html).toContain("PDF");
  });
});

describe("el asunto no deja dudas de qué día es", () => {
  it("un correo de prueba y uno real tienen el mismo asunto", () => {
    // A propósito: la prueba tiene que ser idéntica a lo que va a salir.
    // Un "[PRUEBA]" en el asunto haría que lo que se revisa no sea lo que
    // después llega.
    expect(asuntoStock(MANANA_DEL_30)).toBe("Stock disponible — 30/11/2026");
  });
});

import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Los dos frenos que impiden mandar correo de más.
 *
 * Se prueban acá y no sólo "a ojo" porque el costo de que fallen no es un
 * error en pantalla: son veinte vendedores recibiendo dos correos con el
 * mismo stock, todos los días, hasta que alguien se queja.
 */

const lotes = [{ id: "1", codigo: "A", descripcion: "X", principioActivo: null, lote: "L1",
  fechaVencimiento: "2028-01-01", cantidad: 10, fuente: "Lima", proveedor: "P",
  fechaActualizacion: "2026-11-30T15:38:00Z" }];

const envioDelDia = vi.hoisted(() => ({ fila: null as null | Record<string, unknown> }));
const enviados = vi.hoisted(() => ({ veces: 0 }));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (tabla: string) => {
      if (tabla === "stock_envios") {
        return {
          select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: envioDelDia.fila, error: null }) }) }),
          upsert: async () => ({ error: null }),
        };
      }
      return { select: () => ({ eq: () => ({ order: async () => ({ data: [{ nombre_completo: "V", user_id: "u1" }], error: null }) }) }) };
    },
    auth: { admin: { listUsers: async () => ({ data: { users: [{ id: "u1", email: "v@x.com" }] }, error: null }) } },
  }),
}));

vi.mock("@/services/stock", async (original) => ({
  ...(await original<typeof import("@/services/stock")>()),
  listStockLotesCompleto: async () => lotes,
  getStockResumen: async () => ({ lotes: 1, productos: 1, unidades: 10, ultimaActualizacion: "2026-11-30T15:38:00Z" }),
}));

vi.mock("@/services/email", () => ({
  sendEmail: async () => { enviados.veces += 1; return { ok: true, proveedor: "resend", messageId: "x" }; },
}));

vi.mock("@/services/stock-pdf", () => ({
  buildStockPdf: async () => Buffer.from("%PDF-"),
  buildStockPdfFilename: () => "stock.pdf",
}));

const { enviarStockDiario } = await import("@/services/stock-correo");

const AHORA = new Date("2026-11-30T16:00:00Z"); // 11:00 de Lima

beforeEach(() => {
  envioDelDia.fila = null;
  enviados.veces = 0;
});

describe("sin envío previo en el día", () => {
  it("la carga manda el correo", async () => {
    const r = await enviarStockDiario(AHORA, { origen: "carga" });
    expect(r.enviado).toBe(true);
    expect(enviados.veces).toBe(1);
  });

  it("el cron de respaldo también", async () => {
    const r = await enviarStockDiario(AHORA, { origen: "cron" });
    expect(r.enviado).toBe(true);
  });
});

describe("cuando la carga ya mandó el correo hoy", () => {
  beforeEach(() => {
    // 15:38 UTC = 10:38 de Lima, la carga de hoy.
    envioDelDia.fila = { dia: "2026-11-30", enviado_en: "2026-11-30T15:38:00Z", envios: 1 };
  });

  it("el cron NO manda un segundo correo con el mismo stock", async () => {
    const r = await enviarStockDiario(AHORA, { origen: "cron" });
    expect(r.enviado).toBe(false);
    expect(enviados.veces).toBe(0);
    if (!r.enviado) expect(r.motivo).toContain("carga del almacén");
  });

  it("una segunda carga enseguida tampoco: es alguien corrigiendo el archivo", async () => {
    const r = await enviarStockDiario(AHORA, { origen: "carga" });
    expect(r.enviado).toBe(false);
    expect(enviados.veces).toBe(0);
  });

  it("pero una corrección HORAS después sí vuelve a salir", async () => {
    // 18:00 UTC = 13:00 de Lima, más de una hora después de la carga.
    const r = await enviarStockDiario(new Date("2026-11-30T18:00:00Z"), { origen: "carga" });
    expect(r.enviado).toBe(true);
    expect(enviados.veces).toBe(1);
  });
});

describe("una prueba a mano", () => {
  it("no cuenta como el envío del día: no bloquea al de verdad", async () => {
    envioDelDia.fila = { dia: "2026-11-30", enviado_en: "2026-11-30T15:59:00Z", envios: 1 };
    const r = await enviarStockDiario(AHORA, { soloA: ["yo@logisalud.com"], origen: "prueba" });
    expect(r.enviado).toBe(true);
    if (r.enviado) expect(r.correos).toEqual(["yo@logisalud.com"]);
  });
});

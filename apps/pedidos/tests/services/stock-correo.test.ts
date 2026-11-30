import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Lo que no puede fallar nunca: que una PRUEBA salga a los veinte.
 *
 * El 2026-11-30 el correo de stock salió cuatro veces en una tarde sin
 * que nadie lo pidiera. Lo único que evitó que fuera un problema de
 * verdad es que esos cuatro eran pruebas y salieron a una sola dirección.
 * Esa separación es la que se prueba acá: con `soloA`, la lista de
 * vendedores ni siquiera se consulta.
 */

const lotes = [
  {
    id: "1", codigo: "A", descripcion: "X", principioActivo: null, lote: "L1",
    fechaVencimiento: "2028-01-01", cantidad: 10, fuente: "Lima", proveedor: "P",
    fechaActualizacion: "2026-11-30T15:38:00Z",
  },
];

const espias = vi.hoisted(() => ({
  vendedoresConsultados: 0,
  enviadoA: [] as string[][],
  registros: 0,
  extra: [] as Array<{ correo: string; nota: string | null; agregado_en: string }>,
}));

vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: (tabla: string) => {
      if (tabla === "stock_envios") {
        return {
          select: () => ({
            eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }),
            order: () => ({ limit: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }),
          }),
          upsert: async () => { espias.registros += 1; return { error: null }; },
        };
      }
      if (tabla === "stock_correo_extra") {
        return { select: () => ({ order: async () => ({ data: espias.extra, error: null }) }) };
      }
      // `sellers`: si esto se toca en una prueba, la prueba podría salir
      // a toda la fuerza de ventas.
      espias.vendedoresConsultados += 1;
      return {
        select: () => ({
          eq: () => ({ order: async () => ({ data: [{ nombre_completo: "V", user_id: "u1" }], error: null }) }),
        }),
      };
    },
    auth: {
      admin: {
        listUsers: async () => ({
          data: { users: [{ id: "u1", email: "vendedor@logisaludventas.com" }] },
          error: null,
        }),
      },
    },
  }),
}));

vi.mock("@/services/stock", async (original) => ({
  ...(await original<typeof import("@/services/stock")>()),
  listStockLotesCompleto: async () => lotes,
  getStockResumen: async () => ({
    lotes: 1, productos: 1, unidades: 10, ultimaActualizacion: "2026-11-30T15:38:00Z",
  }),
}));

vi.mock("@/services/email", () => ({
  sendEmail: async (input: { to: string[] }) => {
    espias.enviadoA.push(input.to);
    return { ok: true, proveedor: "resend", messageId: "x" };
  },
}));

vi.mock("@/services/stock-pdf", () => ({
  buildStockPdf: async () => Buffer.from("%PDF-"),
  buildStockPdfFilename: () => "stock.pdf",
}));

const { enviarStockDiario } = await import("@/services/stock-correo");

const AHORA = new Date("2026-11-30T16:00:00Z");

beforeEach(() => {
  espias.vendedoresConsultados = 0;
  espias.enviadoA = [];
  espias.registros = 0;
  espias.extra = [];
});

describe("una prueba a uno mismo", () => {
  it("sale SÓLO a esa dirección", async () => {
    const r = await enviarStockDiario(AHORA, { soloA: ["yo@logisalud.com"] });
    expect(r.enviado).toBe(true);
    expect(espias.enviadoA).toEqual([["yo@logisalud.com"]]);
  });

  it("ni siquiera consulta quiénes son los vendedores", async () => {
    await enviarStockDiario(AHORA, { soloA: ["yo@logisalud.com"] });
    expect(espias.vendedoresConsultados).toBe(0);
  });

  it("no se registra: no es el envío del día", async () => {
    await enviarStockDiario(AHORA, { soloA: ["yo@logisalud.com"] });
    expect(espias.registros).toBe(0);
  });
});

describe("el envío a la fuerza de ventas", () => {
  it("sale a los vendedores activos y queda registrado", async () => {
    const r = await enviarStockDiario(AHORA);
    expect(r.enviado).toBe(true);
    expect(espias.enviadoA).toEqual([["vendedor@logisaludventas.com"]]);
    expect(espias.registros).toBe(1);
  });
});

describe("los correos de más", () => {
  it("se suman a los vendedores", async () => {
    espias.extra = [{ correo: "gerencia@logisalud.com", nota: null, agregado_en: "2026-11-30T20:00:00Z" }];
    await enviarStockDiario(AHORA);
    expect(espias.enviadoA[0]).toContain("gerencia@logisalud.com");
    expect(espias.enviadoA[0]).toContain("vendedor@logisaludventas.com");
  });

  it("uno que YA es vendedor no recibe dos copias", async () => {
    // Pasa de verdad: se agrega a alguien a mano sin saber que ya estaba
    // en la lista por ser vendedor activo.
    espias.extra = [{ correo: "vendedor@logisaludventas.com", nota: null, agregado_en: "2026-11-30T20:00:00Z" }];
    await enviarStockDiario(AHORA);
    expect(espias.enviadoA[0]).toEqual(["vendedor@logisaludventas.com"]);
  });

  it("una prueba a uno mismo no arrastra la lista de extras", async () => {
    espias.extra = [{ correo: "gerencia@logisalud.com", nota: null, agregado_en: "2026-11-30T20:00:00Z" }];
    await enviarStockDiario(AHORA, { soloA: ["yo@logisalud.com"] });
    expect(espias.enviadoA).toEqual([["yo@logisalud.com"]]);
  });
});

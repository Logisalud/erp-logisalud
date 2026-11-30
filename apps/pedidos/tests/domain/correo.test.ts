import { describe, expect, it } from "vitest";
import { esCorreoValido, normalizarCorreo, separarCorreos } from "@/domain/correo";

describe("normalizarCorreo", () => {
  it("baja a minúsculas y saca espacios: dos filas que sólo difieren en mayúsculas serían la misma persona recibiendo dos copias", () => {
    expect(normalizarCorreo("  Gerencia@Logisalud.COM ")).toBe("gerencia@logisalud.com");
  });
});

describe("esCorreoValido", () => {
  it("acepta uno normal", () => {
    expect(esCorreoValido("gerencia@logisalud.com")).toBe(true);
  });

  it.each([
    ["sin arroba", "gerencia.logisalud.com"],
    ["dominio sin punto", "gerencia@logisalud"],
    ["con espacio en el medio", "geren cia@logisalud.com"],
    ["dos arrobas", "a@b@logisalud.com"],
    ["vacío", ""],
  ])("rechaza %s", (_caso, valor) => {
    expect(esCorreoValido(valor)).toBe(false);
  });
});

describe("separarCorreos", () => {
  it("parte una lista pegada con comas, puntos y comas y saltos de línea", () => {
    const { validos } = separarCorreos("a@x.com, b@x.com;c@x.com\nd@x.com");
    expect(validos).toEqual(["a@x.com", "b@x.com", "c@x.com", "d@x.com"]);
  });

  it("no repite, aunque vengan con distinta mayúscula", () => {
    expect(separarCorreos("A@x.com, a@x.com").validos).toEqual(["a@x.com"]);
  });

  it("devuelve los inválidos tal cual se escribieron, para poder mostrarlos", () => {
    const { validos, invalidos } = separarCorreos("bueno@x.com, malo");
    expect(validos).toEqual(["bueno@x.com"]);
    expect(invalidos).toEqual(["malo"]);
  });

  it("un campo vacío no es un error, es una lista vacía", () => {
    expect(separarCorreos("   ")).toEqual({ validos: [], invalidos: [] });
  });
});

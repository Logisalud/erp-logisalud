import { describe, expect, it } from "vitest";
import {
  AMBITO_GENERAL,
  AMBITO_REGIONES,
  ambitoDeDepartamento,
  preciosSegunAmbito,
  type FilaPrecioConAmbito,
} from "@/domain/precio-ambito";

const COLAGENO = "colageno";
const NUTRIVIDA = "nutrivida";

// Prades: el colágeno sube en provincia, el Nutrivida no.
const FILAS: FilaPrecioConAmbito[] = [
  { product_id: COLAGENO, precio: 83, ambito: AMBITO_GENERAL },
  { product_id: COLAGENO, precio: 86, ambito: AMBITO_REGIONES },
  { product_id: NUTRIVIDA, precio: 74, ambito: AMBITO_GENERAL },
];

describe("preciosSegunAmbito", () => {
  it("un pedido de Lima paga el precio general aunque exista el de provincia", () => {
    const precios = preciosSegunAmbito(FILAS, AMBITO_GENERAL);
    expect(precios.get(COLAGENO)).toBe(83);
    expect(precios.get(NUTRIVIDA)).toBe(74);
  });

  it("un pedido de provincia paga el de provincia cuando existe", () => {
    const precios = preciosSegunAmbito(FILAS, AMBITO_REGIONES);
    expect(precios.get(COLAGENO)).toBe(86);
  });

  it("y cae al general cuando el proveedor no tiene lista de provincia", () => {
    const precios = preciosSegunAmbito(FILAS, AMBITO_REGIONES);
    expect(precios.get(NUTRIVIDA)).toBe(74);
  });

  it("la fila de provincia gana aunque llegue antes que la general", () => {
    const alReves = [...FILAS].reverse();
    expect(preciosSegunAmbito(alReves, AMBITO_REGIONES).get(COLAGENO)).toBe(86);
  });

  it("una fila sin ámbito cuenta como general", () => {
    const sinAmbito: FilaPrecioConAmbito[] = [
      { product_id: COLAGENO, precio: 83, ambito: null },
    ];
    expect(preciosSegunAmbito(sinAmbito, AMBITO_REGIONES).get(COLAGENO)).toBe(83);
  });

  it("el precio puede venir como texto desde PostgREST", () => {
    const comoTexto: FilaPrecioConAmbito[] = [
      { product_id: COLAGENO, precio: "39.5000", ambito: AMBITO_REGIONES },
    ];
    expect(preciosSegunAmbito(comoTexto, AMBITO_REGIONES).get(COLAGENO)).toBe(39.5);
  });

  it("sin filas no inventa precios", () => {
    expect(preciosSegunAmbito([], AMBITO_REGIONES).size).toBe(0);
  });
});

describe("ambitoDeDepartamento", () => {
  it("Lima y Callao pagan el precio general", () => {
    expect(ambitoDeDepartamento("LIMA")).toBe(AMBITO_GENERAL);
    expect(ambitoDeDepartamento("CALLAO")).toBe(AMBITO_GENERAL);
  });

  it("cualquier otro departamento paga el de provincia", () => {
    expect(ambitoDeDepartamento("LA LIBERTAD")).toBe(AMBITO_REGIONES);
    expect(ambitoDeDepartamento("PIURA")).toBe(AMBITO_REGIONES);
  });

  it("no se come un espacio ni una minúscula", () => {
    expect(ambitoDeDepartamento(" lima ")).toBe(AMBITO_GENERAL);
  });

  it("sin departamento cobra el precio de Lima, que es el más barato", () => {
    expect(ambitoDeDepartamento(null)).toBe(AMBITO_GENERAL);
    expect(ambitoDeDepartamento("")).toBe(AMBITO_GENERAL);
  });
});

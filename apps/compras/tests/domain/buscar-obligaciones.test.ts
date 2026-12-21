import { describe, expect, it } from 'vitest'
import { filtrarObligaciones, normalizar } from '@/domain/buscar-obligaciones'

const FILAS = [
  { codigo: 'C-0071', numero_factura: null, concepto: 'Cuota PAGADO de un pago en cuotas',
    proveedor: { razon_social: 'CORGRAPHIC E.I.R.L.' }, beneficiario: null },
  { codigo: 'C-0112', numero_factura: 'F015-00412299', concepto: 'Otros gastos autorizados — Servicio',
    proveedor: { razon_social: 'América Móvil Perú S.A.C.' }, beneficiario: null },
  { codigo: 'C-0170', numero_factura: null, concepto: null,
    proveedor: null, beneficiario: { nombre: 'Milagritos Minaya' } },
]

describe('buscar dentro de las candidatas de una propuesta', () => {
  it('encuentra por proveedor', () => {
    expect(filtrarObligaciones(FILAS, 'corgraphic').map((o) => o.codigo)).toEqual(['C-0071'])
  })

  it('encuentra por beneficiario, que no es proveedor', () => {
    expect(filtrarObligaciones(FILAS, 'milagritos').map((o) => o.codigo)).toEqual(['C-0170'])
  })

  it('encuentra por código y por número de factura', () => {
    expect(filtrarObligaciones(FILAS, 'C-0112').map((o) => o.codigo)).toEqual(['C-0112'])
    expect(filtrarObligaciones(FILAS, '412299').map((o) => o.codigo)).toEqual(['C-0112'])
  })

  it('no le importan las tildes ni las mayúsculas', () => {
    expect(filtrarObligaciones(FILAS, 'america movil').map((o) => o.codigo)).toEqual(['C-0112'])
    expect(filtrarObligaciones(FILAS, 'AMÉRICA').map((o) => o.codigo)).toEqual(['C-0112'])
  })

  it('exige todos los términos, en cualquier orden', () => {
    expect(filtrarObligaciones(FILAS, 'cuota corgraphic').map((o) => o.codigo)).toEqual(['C-0071'])
    expect(filtrarObligaciones(FILAS, 'corgraphic movil')).toEqual([])
  })

  it('con menos de dos letras no filtra: una letra deja casi todo', () => {
    expect(filtrarObligaciones(FILAS, 'c')).toHaveLength(3)
    expect(filtrarObligaciones(FILAS, '')).toHaveLength(3)
    expect(filtrarObligaciones(FILAS, '   ')).toHaveLength(3)
  })

  it('sin coincidencias devuelve vacío, no todo', () => {
    expect(filtrarObligaciones(FILAS, 'zzz')).toEqual([])
  })

  it('mantiene el orden en que vinieron', () => {
    expect(filtrarObligaciones(FILAS, 'c-01').map((o) => o.codigo)).toEqual(['C-0112', 'C-0170'])
  })

  it('normalizar saca tildes, mayúsculas y espacios de más', () => {
    expect(normalizar('  ÁMÉRICA   Móvil ')).toBe('america movil')
  })
})

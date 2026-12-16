import { describe, expect, it } from 'vitest'
import { datosFaltantes, datosVacios, productoCompleto, puedeAprobarse, rsNoAplica, situacionRS, camposFichaDesdeTexto } from '@/domain/regulatorio'
import { validarEdicionRegulatoria } from '@/domain/productos'
import type { Regulatorio } from '@/domain/tipos'

const reg = (over: Partial<Regulatorio> = {}): Regulatorio => ({
  productoId: 'p', registroSanitario: 'EG-1234', rsVence: '2030-01-01', fabricante: 'Lab', formaPresentacion: 'Tableta', concentracion: '10 mg', condicionAlmacenamiento: 'Menos de 30 C', ...over,
})

describe('registro sanitario', () => {
  it('clasifica vigente, por vencer, vencido y sin dato', () => {
    expect(situacionRS('2027-06-01', '2026-10-07')).toBe('VIGENTE')
    expect(situacionRS('2026-12-01', '2026-10-07')).toBe('POR_VENCER')
    expect(situacionRS('2026-10-06', '2026-10-07')).toBe('VENCIDO')
    expect(situacionRS('2026-10-07', '2026-10-07')).toBe('POR_VENCER') // vence hoy: todavía vale
    expect(situacionRS(undefined, '2026-10-07')).toBe('SIN_DATO')
  })
  it('un RS vencido bloquea la aprobación', () => {
    const r = puedeAprobarse(reg({ rsVence: '2026-01-01' }), '2026-10-07')
    expect(r.puede).toBe(false)
    if (!r.puede) expect(r.motivo).toBe('RS_VENCIDO')
  })
  it('sin vencimiento del registro no se aprueba', () => {
    const r = puedeAprobarse(reg({ rsVence: undefined }), '2026-10-07')
    expect(r.puede).toBe(false)
    if (!r.puede) expect(r.motivo).toBe('SIN_REGISTRO')
  })
  it('un producto sin registro cargado no se aprueba', () => {
    expect(puedeAprobarse(reg({ registroSanitario: undefined }), '2026-10-07').puede).toBe(false)
  })
  it('con registro y vencimiento cargados y vigente sí se aprueba, sin segunda validación', () => {
    expect(puedeAprobarse(reg(), '2026-10-07').puede).toBe(true)
  })
  it('PIL-8 (con los seis datos en ficha_campos_obligatorios): un producto con datos incompletos está pendiente de Dirección Técnica y no se aprueba; dice qué falta', () => {
    const seis = camposFichaDesdeTexto('fabricante,forma_presentacion,concentracion,condicion_almacenamiento')
    const r = puedeAprobarse(reg({ fabricante: undefined, concentracion: ' ' }), '2026-10-07', seis)
    expect(r.puede).toBe(false)
    if (!r.puede) { expect(r.motivo).toBe('INCOMPLETO'); expect(r.mensaje).toMatch(/pendiente de Dirección Técnica/) }
    expect(datosFaltantes(reg({ fabricante: undefined, concentracion: ' ' }), seis)).toEqual(['Fabricante', 'Concentración'])
    expect(productoCompleto(reg(), seis)).toBe(true)
    expect(productoCompleto(undefined, seis)).toBe(false)
    expect(datosFaltantes(undefined, seis)).toHaveLength(6)
    // 0071: por defecto solo bloquean el registro y su vencimiento
    expect(puedeAprobarse(reg({ fabricante: undefined, concentracion: ' ' }), '2026-10-07').puede).toBe(true)
    expect(datosFaltantes(undefined)).toHaveLength(2)
  })
})

describe('«NO APLICA» = el producto no lleva registro sanitario (Gerencia, 16-dic-2026)', () => {
  const sinRS = reg({ registroSanitario: ' no  aplica ', rsVence: undefined })
  it('se reconoce sin importar mayúsculas ni espacios', () => {
    expect(rsNoAplica('NO APLICA')).toBe(true)
    expect(rsNoAplica(' no  aplica ')).toBe(true)
    expect(rsNoAplica('EG-1234')).toBe(false)
    expect(rsNoAplica(undefined)).toBe(false)
  })
  it('no pide vencimiento: la ficha está completa y el lote se aprueba', () => {
    expect(situacionRS(undefined, '2026-12-16', sinRS.registroSanitario)).toBe('NO_APLICA')
    expect(datosFaltantes(sinRS)).toEqual([])
    expect(datosVacios(sinRS)).toEqual([])
    expect(productoCompleto(sinRS)).toBe(true)
    expect(puedeAprobarse(sinRS, '2026-12-16').puede).toBe(true)
  })
  it('guardar «NO APLICA» sin vencimiento no da error; otro registro sin vencimiento sí', () => {
    expect(validarEdicionRegulatoria({ registroSanitario: 'NO APLICA', rsVence: '' }, undefined).ok).toBe(true)
    expect(validarEdicionRegulatoria({ registroSanitario: 'EG-1', rsVence: '' }, undefined).ok).toBe(false)
  })
})

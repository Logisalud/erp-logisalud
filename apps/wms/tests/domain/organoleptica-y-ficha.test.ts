// 0071 · Reglas 8 a 11 de Gerencia en el dominio: qué datos de la ficha bloquean aprobar, cuándo pide motivo la ficha y quién cambia el nombre del producto.
import { describe, expect, it } from 'vitest'
import { camposFichaATexto, camposFichaDesdeTexto, datosFaltantes, productoCompleto, puedeAprobarse } from '@/domain/regulatorio'
import { corrigeDatoExistente, puedeRenombrarProducto, validarMotivoRegulatorio, validarNombreProducto, MENSAJE_MOTIVO_CORREGIR } from '@/domain/productos'
import type { Regulatorio } from '@/domain/tipos'

const soloRs: Regulatorio = { productoId: 'p', creadoPor: 'u', registroSanitario: 'EG-1', rsVence: '2031-01-01', estadoValidacion: 'VALIDADO' }

describe('campos de la ficha que bloquean aprobar (parámetro ficha_campos_obligatorios)', () => {
  it('por defecto bastan el registro sanitario y su vencimiento: los otros vacíos no bloquean', () => {
    expect(productoCompleto(soloRs)).toBe(true)
    expect(puedeAprobarse(soloRs, '2026-11-27')).toEqual({ puede: true })
    expect(datosFaltantes({ ...soloRs, registroSanitario: undefined })).toEqual(['Registro sanitario'])
  })
  it('el registro y su vencimiento van siempre; un nombre desconocido se ignora; el orden es fijo', () => {
    expect(camposFichaDesdeTexto('')).toEqual(['registro_sanitario', 'rs_vence'])
    expect(camposFichaDesdeTexto(' Concentracion , fabricante, color')).toEqual(['registro_sanitario', 'rs_vence', 'fabricante', 'concentracion'])
    expect(camposFichaATexto(['fabricante'])).toBe('registro_sanitario,rs_vence,fabricante')
  })
  it('con más campos en el parámetro, esos también bloquean', () => {
    const campos = camposFichaDesdeTexto('fabricante')
    expect(productoCompleto(soloRs, campos)).toBe(false)
    expect(datosFaltantes(soloRs, campos)).toEqual(['Fabricante'])
    expect(puedeAprobarse(soloRs, '2026-11-27', campos)).toMatchObject({ puede: false, motivo: 'INCOMPLETO' })
  })
})

describe('motivo de la ficha: completar un vacío no lo pide; corregir un dato con valor, sí', () => {
  it('completar datos vacíos sin motivo vale', () => {
    expect(validarMotivoRegulatorio('', { registroSanitario: undefined }, { registroSanitario: 'EG-2', rsVence: '2030-01-01' })).toBeNull()
    expect(corrigeDatoExistente(soloRs, { fabricante: 'Lab' })).toBe(false)
    expect(corrigeDatoExistente(soloRs, { registroSanitario: 'EG-1' })).toBe(false)   // mismo valor
  })
  it('corregir un dato con valor pide un motivo corto', () => {
    expect(validarMotivoRegulatorio('  ', soloRs, { registroSanitario: 'EG-9' })).toBe(MENSAJE_MOTIVO_CORREGIR)
    expect(validarMotivoRegulatorio('Error de tipeo', soloRs, { registroSanitario: 'EG-9' })).toBeNull()
    expect(corrigeDatoExistente(soloRs, { registroSanitario: '' })).toBe(true)   // borrar un dato también es corregir
  })
  it('sin los datos de la edición (llamada antigua) el motivo sigue siendo obligatorio', () => {
    expect(validarMotivoRegulatorio(undefined)).toMatch(/obligatorio/)
  })
})

describe('nombre del producto (excepción PIL-8): solo Katia y Sandra, con nombre y motivo', () => {
  it('solo direccion_tecnica y asistente_dt', () => {
    expect(puedeRenombrarProducto(['direccion_tecnica'])).toBe(true)
    expect(puedeRenombrarProducto(['asistente_dt'])).toBe(true)
    for (const r of ['admin_wms', 'jefe_almacen', 'auxiliar'] as const) expect(puedeRenombrarProducto([r])).toBe(false)
  })
  it('normaliza espacios y pide nombre y motivo', () => {
    expect(validarNombreProducto('  Paracetamol   500 mg ', 'Registro', ['asistente_dt'])).toEqual({ ok: true, nombre: 'Paracetamol 500 mg' })
    expect(validarNombreProducto('X', '', ['direccion_tecnica'])).toMatchObject({ ok: false, errores: { motivo: expect.any(String) } })
    expect(validarNombreProducto(' ', 'm', ['direccion_tecnica'])).toMatchObject({ ok: false, errores: { nombre: expect.any(String) } })
    expect(validarNombreProducto('X', 'm', ['admin_wms'])).toMatchObject({ ok: false, mensaje: expect.stringMatching(/Solo Dirección Técnica/) })
  })
})

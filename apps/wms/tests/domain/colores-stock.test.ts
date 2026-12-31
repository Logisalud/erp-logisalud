import { describe, expect, it } from 'vitest'
import { accesoColoresPorRol, filasPorColor, filtrarPorColor, filtroColorDeUrl } from '@/domain/colores-stock'
import { construirMenu } from '@/domain/menu'
import { fichaPermiteAprobar, rsBloqueaDesdeTexto } from '@/domain/regulatorio'
import { erroresDeFilaCarga, estadoDeArchivo, resumenCarga } from '@/domain/carga-inicial'
import type { FilaStock } from '@/domain/panorama'

const fila = (lote: string, pos: string, cantidad: number, estado = 'APROBADO') => ({
  saldo: { cantidad, estado }, posicion: { codigo: pos }, producto: { codigo: 'P1', descripcion: 'Ibuprofeno' }, lote: { id: lote, codigo: lote, vence: '2028-01-31' }, propietario: { codigo: 'LOGISSA' },
}) as unknown as FilaStock

describe('colores del stock', () => {
  const filas = filasPorColor([fila('L1', 'F-1', 3), fila('L1', 'F-2', 4), fila('L1', 'A-6', 1, 'CUARENTENA'), fila('L2', 'F-1', 9)], [{ loteId: 'L1', estado: 'APROBADO', color: 'AMARILLO' }])
  it('junta un lote en todas sus ubicaciones y no mezcla estados', () => {
    expect(filas).toHaveLength(3)
    expect(filas.find((f) => f.color)).toMatchObject({ loteId: 'L1', estado: 'APROBADO', unidades: 7, color: 'AMARILLO' })
  })
  it('filtra por color, por «sin color» y por texto', () => {
    expect(filtrarPorColor(filas, '', 'AMARILLO')).toHaveLength(1)
    expect(filtrarPorColor(filas, '', 'SIN_COLOR')).toHaveLength(2)
    expect(filtrarPorColor(filas, 'ibup f-2', '')).toHaveLength(1)
    expect(filtroColorDeUrl('cualquiera')).toBe('')
  })
  it('el menú solo aparece con acceso, también para quien solo factura', () => {
    const tiene = (roles: Parameters<typeof construirMenu>[0], ve: boolean) => construirMenu(roles, 0, true, ve).flatMap((s) => s.items).some((i) => i.href === '/stock-colores')
    for (const r of ['jefe_transporte', 'facturacion', 'direccion_tecnica', 'asistente_dt'] as const) { expect(tiene([r], true)).toBe(true); expect(tiene([r], false)).toBe(false) }
    expect(accesoColoresPorRol(['jefe_transporte'])).toBe('CAMBIAR'); expect(accesoColoresPorRol(['facturacion'])).toBe('VER'); expect(accesoColoresPorRol(['auxiliar'])).toBe('NO')
  })
})

describe('registro sanitario que avisa y no frena', () => {
  it('solo un «no» explícito quita el freno, y los otros datos obligatorios siguen contando', () => {
    expect([rsBloqueaDesdeTexto('no'), rsBloqueaDesdeTexto('si'), rsBloqueaDesdeTexto(undefined)]).toEqual([false, true, true])
    expect(fichaPermiteAprobar(undefined, undefined, true)).toBe(false)
    expect(fichaPermiteAprobar(undefined, undefined, false)).toBe(true)
    expect(fichaPermiteAprobar(undefined, ['registro_sanitario', 'rs_vence', 'concentracion'], false)).toBe(false)
  })
  it('la carga acepta Devoluciones y las suma aparte', () => {
    const f = { producto: 'P', lote: 'L', vence: '2028-01-31', propietario: 'LOGISSA', posicion: 'E-8.1.1', estado: 'DEVOLUCIONES', cantidad: 4 }
    expect(estadoDeArchivo('Devolución')).toBe('DEVOLUCIONES')
    expect(erroresDeFilaCarga(f as never)).toEqual([])
    expect(resumenCarga([f as never])).toEqual({ aprobado: 0, cuarentena: 0, bajas: 0, devoluciones: 4, total: 4 })
  })
})

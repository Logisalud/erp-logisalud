// V/U a mano (Sebas, 18-dic-2026): solo Facturación (Arlette y Marycielo) lo cambia, al facturar y en la nota de crédito; queda el de lista y el motivo.
import { describe, expect, it } from 'vitest'
import { aplicarValoresUnitarios, calcularLinea, calcularTotales, puedeCambiarValorUnitario, type LineaComprobante } from '@/domain/facturacion'

const linea = (item: number, precio: number, extra: Partial<LineaComprobante> = {}): LineaComprobante =>
  calcularLinea({ item, productoCodigo: `P${item}`, descripcion: `Producto ${item}`, unidad: 'NIU', cantidad: 10, afectacion: 'GRAVADO', bonificacion: false, tasaIgv: 18, precioUnitario: precio, ...extra })

describe('cambiar el V/U', () => {
  it('solo el rol Facturación; el Administrador no', () => {
    expect(puedeCambiarValorUnitario(['facturacion'])).toBe(true)
    expect(puedeCambiarValorUnitario(['facturacion', 'jefe_transporte'])).toBe(true)
    expect(puedeCambiarValorUnitario(['admin_wms'])).toBe(false)
    expect(puedeCambiarValorUnitario(['gestor_devoluciones'])).toBe(false)
  })

  it('recalcula la línea desde el V/U (P/U con IGV) y guarda el de lista y el motivo', () => {
    const r = aplicarValoresUnitarios([linea(1, 11.8), linea(2, 23.6)], { 1: 8 }, 'Precio pactado con el cliente')
    if (!r.ok) throw new Error(r.errores.join())
    expect(r.cambiadas).toBe(1)
    expect(r.lineas[0]).toMatchObject({ valorUnitario: 8, precioUnitario: 9.44, total: 94.4, subtotal: 80, igv: 14.4, valorLista: 10, motivoPrecio: 'Precio pactado con el cliente' })
    expect(r.lineas[1].valorLista).toBeUndefined()
    expect(calcularTotales(r.lineas).total).toBe(330.4)
  })

  it('el mismo V/U de lista no cuenta como cambio y no pide motivo', () => {
    const r = aplicarValoresUnitarios([linea(1, 11.8)], { 1: 10 }, '')
    expect(r).toMatchObject({ ok: true, cambiadas: 0 })
  })

  it('pide el motivo, un V/U mayor que 0 y no toca una bonificación', () => {
    expect(aplicarValoresUnitarios([linea(1, 11.8)], { 1: 9 }, '')).toMatchObject({ ok: false, errores: [expect.stringMatching(/por qué cambias el precio/)] })
    expect(aplicarValoresUnitarios([linea(1, 11.8)], { 1: 0 }, 'motivo largo')).toMatchObject({ ok: false, errores: [expect.stringMatching(/mayor que 0/)] })
    const bonif = linea(3, 0, { bonificacion: true })
    expect(aplicarValoresUnitarios([bonif], { 3: 5 }, 'motivo largo')).toMatchObject({ ok: false, errores: [expect.stringMatching(/bonificación/)] })
  })

  it('en la nota de crédito el V/U no pasa el de la factura', () => {
    expect(aplicarValoresUnitarios([linea(1, 11.8)], { 1: 12 }, 'motivo largo', { tope: true })).toMatchObject({ ok: false, errores: [expect.stringMatching(/no puede pasar/)] })
    expect(aplicarValoresUnitarios([linea(1, 11.8)], { 1: 5 }, 'Descuento por volumen', { tope: true })).toMatchObject({ ok: true, cambiadas: 1 })
  })
})

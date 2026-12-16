import { describe, expect, it } from 'vitest'
import { armarComprobanteManual, normalizarReferenciaFactura, payloadComprobante, precioCambiado, type DatosComprobanteManual } from '@/domain/facturacion'

const HOY = '2026-12-15'
const d = (x: Partial<DatosComprobanteManual> = {}): DatosComprobanteManual => ({
  tipo: 'FACTURA', cliente: { nombre: 'BOTICA SAC', documento: '20512345671', direccion: 'AV. X 1' }, vendedorCodigo: 'CRP1', diasCredito: 30, fechaEmision: HOY,
  lineas: [
    { productoCodigo: 'DHP101', descripcion: 'GUANTES', unidad: 'BX', cantidad: 2, precioUnitario: 11.8, afectacion: 'GRAVADO', tasaIgv: 18, precioLista: 11.8 },
    { productoCodigo: 'DHP104', descripcion: 'PARACETAMOL', unidad: 'BX', cantidad: 1, precioUnitario: 5, afectacion: 'INAFECTO', tasaIgv: 0 },
    { productoCodigo: 'BO-DHP101', descripcion: 'GUANTES BONIF', unidad: 'BX', cantidad: 1, precioUnitario: 0, afectacion: 'GRAVADO', tasaIgv: 18 },
  ], ...x,
})
const armar = (x: DatosComprobanteManual) => armarComprobanteManual(x, { hoy: HOY, textoObservaciones: 'BCP 123', referencial: 0.1 })

describe('«Nueva factura» sin pedido', () => {
  it('calcula como la factura de una orden: gravada, inafecta, bonificación gratuita, crédito y observaciones', () => {
    const r = armar(d())
    if (!r.ok) throw new Error(r.errores.join())
    expect(r.comprobante.totales).toEqual({ gravada: 20, inafecta: 5, gratuita: 0.1, igv: 3.6, total: 28.6 })
    expect(r.comprobante).toMatchObject({ formaPago: 'CREDITO', diasCredito: 30, fechaVencimiento: '2027-01-14', observaciones: 'COD RP: CRP1\nBCP 123' })
    expect(r.comprobante.lineas.map((l) => l.bonificacion)).toEqual([false, false, true])
  })

  it('dice todo lo que falta', () => {
    const r = armar(d({ cliente: { nombre: ' ', documento: '123', direccion: '' }, fechaEmision: '2026-12-16', lineas: [{ productoCodigo: 'X', descripcion: 'Y', unidad: '', cantidad: 0, precioUnitario: 1, afectacion: 'GRAVADO', tasaIgv: 18 }] }))
    expect(r.ok).toBe(false)
    expect(!r.ok && r.errores).toEqual(expect.arrayContaining([
      'Falta la razón social del cliente', 'El RUC del cliente no es válido (11 dígitos)', 'Falta la dirección fiscal del cliente', 'La fecha de emisión no puede ser futura',
      'Ítem 1 (X): la cantidad debe ser mayor que cero',
    ]))
    expect(armar(d({ lineas: [] }))).toMatchObject({ ok: false, errores: ['Agrega al menos un producto'] })
  })

  it('el precio se puede cambiar y se avisa', () => {
    expect(precioCambiado({ precioUnitario: 10, precioLista: 11.8 })).toBe(true)
    expect(precioCambiado({ precioUnitario: 11.8, precioLista: 11.8 })).toBe(false)
    expect(precioCambiado({ precioUnitario: 10, precioLista: null })).toBe(false)
  })
})

describe('«Nueva nota de crédito» de una factura externa', () => {
  const nota = (x: Partial<DatosComprobanteManual> = {}) => d({ tipo: 'NOTA_CREDITO', referencia: { numero: 'f001-00012', fecha: '2026-12-01' }, motivo: '07', causa: 'PRODUCTO_DANADO', detalle: 'caja mojada', ...x })

  it('normaliza la factura, va al contado sin observaciones de cuentas y el sustento sale de la causa', () => {
    const r = armarComprobanteManual(nota(), { hoy: HOY, textoObservaciones: '', referencial: 0.1 })
    if (!r.ok) throw new Error(r.errores.join())
    expect(r.comprobante).toMatchObject({ referencia: { numero: 'F001-12', fecha: '2026-12-01' }, formaPago: 'CONTADO', diasCredito: 0, motivo: '07', causa: 'PRODUCTO_DANADO', sustento: 'Producto dañado o deteriorado: caja mojada' })
    const p = payloadComprobante({ ...r.comprobante, serie: 'FC01', referenciaNumero: r.comprobante.referencia!.numero }, 5)
    expect(p).toMatchObject({ tipo_de_comprobante: 3, documento_que_se_modifica_serie: 'F001', documento_que_se_modifica_numero: 12, tipo_de_nota_de_credito: 7 })
  })

  it('pide la factura, su fecha, el motivo SUNAT y la causa («Otro motivo» escrito)', () => {
    const r = armar(nota({ referencia: { numero: 'B001-1', fecha: '2026-12-20' }, motivo: undefined, causa: 'OTRO', detalle: 'x' }))
    expect(!r.ok && r.errores).toEqual(expect.arrayContaining([
      'Escribe la serie y número de la factura (por ejemplo, F001-1234)', 'Escribe la fecha de la factura (no puede ser futura)', 'Elige el motivo SUNAT de la nota de crédito',
      'Con «Otro motivo», escribe cuál es (al menos 5 letras)',
    ]))
    expect(normalizarReferenciaFactura(' fff1 - 0003315 ')).toBe('FFF1-3315')
    expect(normalizarReferenciaFactura('F001-')).toBeNull()
  })
})

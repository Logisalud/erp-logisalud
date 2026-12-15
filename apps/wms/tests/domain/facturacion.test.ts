import { describe, expect, it } from 'vitest'
import { armarFactura, armarNotaCredito, calcularTotales, descripcionConLote, payloadComprobante, type PreciosPedido } from '@/domain/facturacion'

const precios: PreciosPedido = {
  pedidoId: 'p1', numero: '3611',
  cliente: { nombre: 'DIAZ PEREZ MARIA FLOR', documento: '10428778184', direccion: 'AV. PACHACUTEC 3201', tipoComprobante: 'FACTURA' },
  vendedor: { codigo: 'CRP1013' }, condicionPago: { nombre: 'CONTADO', dias: 0 },
  lineas: [
    { productoCodigo: 'DHP026', descripcion: 'DIPHADIC LONG 100', unidad: 'BX', cantidad: 3, precioUnitario: 56.43, afectacion: 'GRAVADO', tasaIgv: 18 },
    { productoCodigo: 'PLGS21', descripcion: 'ZINC + L-ARGININA', unidad: 'BX', cantidad: 3, precioUnitario: 67, afectacion: 'GRAVADO', tasaIgv: 18 },
    { productoCodigo: 'PLGS15', descripcion: 'BLACKY FE', unidad: 'BX', cantidad: 6, precioUnitario: 24.5, afectacion: 'GRAVADO', tasaIgv: 18 },
    { productoCodigo: 'JAM205', descripcion: 'JAMSUPRAL', unidad: 'BX', cantidad: 3, precioUnitario: 14, afectacion: 'GRAVADO', tasaIgv: 18 },
    { productoCodigo: 'BOJAM105', descripcion: 'DOXAZIN', unidad: 'BX', cantidad: 6, precioUnitario: 0, afectacion: 'GRAVADO', tasaIgv: 18 },
  ],
}
const guia = (codigo: string, cantidad: number, lote = 'L1') => ({ productoCodigo: codigo, producto: codigo, lote, vence: '2028-07-31', cantidad })

describe('factura desde la pre-guía', () => {
  it('reproduce la factura FFF1-3315 (gravada 473.97, IGV 85.32, total 559.29)', () => {
    const r = armarFactura({ salidaId: 's', guia: 'TTT1-3611', hoy: '2026-12-04', textoObservaciones: 'Cuenta BCP', precios, lineasGuia: [guia('DHP026', 3), guia('PLGS21', 3), guia('PLGS15', 6), guia('JAM205', 3)] })
    if (!r.ok) throw new Error(r.errores.join())
    expect(r.borrador.totales).toEqual({ gravada: 473.97, inafecta: 0, gratuita: 0, igv: 85.32, total: 559.29 })
    expect(r.borrador.lineas[0]).toMatchObject({ valorUnitario: 47.822, precioUnitario: 56.43, total: 169.29 })
    expect(r.borrador.formaPago).toBe('CONTADO')
    expect(r.borrador.observaciones).toBe('COD RP: CRP1013\nCuenta BCP')
  })

  it('la bonificación va gratuita con valor referencial (como la FC01-370: gratuita 0.60)', () => {
    const r = armarFactura({ salidaId: 's', guia: 'TTT1-1', hoy: '2026-12-10', textoObservaciones: '', precios, lineasGuia: [guia('BOJAM105', 6)] })
    if (!r.ok) throw new Error(r.errores.join())
    expect(r.borrador.totales.gratuita).toBe(0.6)
    expect(r.borrador.totales.total).toBe(0)
  })

  it('a crédito: vence a los días de la condición y lleva la cuota', () => {
    const r = armarFactura({ salidaId: 's', guia: 'TTT1-1', hoy: '2026-12-04', textoObservaciones: '', precios: { ...precios, condicionPago: { nombre: 'CRÉDITO 30 DÍAS', dias: 30 } }, lineasGuia: [guia('JAM205', 3)] })
    if (!r.ok) throw new Error(r.errores.join())
    expect(r.borrador.fechaVencimiento).toBe('2027-01-03')
    const p = payloadComprobante({ ...r.borrador, tipo: 'FACTURA', serie: 'FFF1' }, 7)
    expect(p.venta_al_credito).toEqual([{ cuota: 1, fecha_de_pago: '03-01-2027', importe: 42 }])
    expect(p.guias).toEqual([{ guia_tipo: 1, guia_serie_numero: 'TTT1-1' }])
  })

  it('no adivina: código fuera del pedido, RUC inválido o boleta', () => {
    const r = armarFactura({ salidaId: 's', guia: 'T', hoy: '2026-12-04', textoObservaciones: '', precios: { ...precios, cliente: { ...precios.cliente, documento: '123' } }, lineasGuia: [guia('XXX1', 1)] })
    expect(r.ok).toBe(false)
    if (!r.ok) expect(r.errores.join(' | ')).toMatch(/RUC válido.*XXX1 no está/)
  })

  it('descripción con lote y vencimiento', () => {
    expect(descripcionConLote('JAMSUPRAL 1G', 'JAAA502', '2027-05-30')).toBe('JAMSUPRAL 1G LT: JAAA502 FV: 30/05/2027')
  })
})

describe('nota de crédito', () => {
  const r = armarFactura({ salidaId: 's', guia: 'T', hoy: '2026-12-04', textoObservaciones: '', precios, lineasGuia: [guia('DHP026', 3), guia('JAM205', 3)] })
  if (!r.ok) throw new Error('x')
  const factura = { estado: 'EMITIDO' as const, lineas: r.borrador.lineas }

  it('anulación: toda la factura', () => {
    const nc = armarNotaCredito({ factura, notasPrevias: [], motivo: '01', cantidades: {}, sustento: 'Anulación' })
    if (!nc.ok) throw new Error(nc.errores.join())
    expect(nc.totales.total).toBe(211.29)
  })

  it('devolución por ítem: no deja devolver más de lo que queda', () => {
    const previa = { estado: 'EMITIDO' as const, lineas: [{ ...r.borrador.lineas[1], cantidad: 2 }] }
    const nc = armarNotaCredito({ factura, notasPrevias: [previa], motivo: '07', cantidades: { 2: 2 }, sustento: 'Devolución' })
    expect(nc.ok).toBe(false)
    const ok = armarNotaCredito({ factura, notasPrevias: [previa], motivo: '07', cantidades: { 2: 1 }, sustento: 'Devolución' })
    if (!ok.ok) throw new Error(ok.errores.join())
    expect(ok.totales.total).toBe(14)
    expect(calcularTotales(ok.lineas).igv).toBe(2.14)
    const p = payloadComprobante({ tipo: 'NOTA_CREDITO', serie: 'FC01', cliente: r.borrador.cliente, fechaEmision: '2026-12-10', fechaVencimiento: '2026-12-10', formaPago: 'CONTADO', diasCredito: 0, observaciones: '', lineas: ok.lineas, totales: ok.totales, guia: 'T', motivo: '07', referenciaNumero: 'FFF1-3310' }, 370)
    expect(p).toMatchObject({ tipo_de_comprobante: 3, documento_que_se_modifica_serie: 'FFF1', documento_que_se_modifica_numero: 3310, tipo_de_nota_de_credito: 7 })
  })

  it('pide sustento y no repite una anulación total', () => {
    expect(armarNotaCredito({ factura, notasPrevias: [], motivo: '01', cantidades: {}, sustento: ' ' }).ok).toBe(false)
    expect(armarNotaCredito({ factura, notasPrevias: [{ estado: 'EMITIDO', lineas: [] }], motivo: '06', cantidades: {}, sustento: 'x' }).ok).toBe(false)
  })
})

describe('unidad de medida para Nubefact', () => {
  it('se factura siempre por unidad (NIU), aunque el producto diga «CÁPSULA BLANDA» o «UND»', () => {
    const r = armarFactura({ salidaId: 's', guia: 'TTT1-1', hoy: '2026-12-04', textoObservaciones: '', precios, lineasGuia: [guia('JAM205', 3)] })
    if (!r.ok) throw new Error(r.errores.join())
    const p = payloadComprobante({ ...r.borrador, tipo: 'FACTURA', serie: 'FFF1', lineas: r.borrador.lineas.map((l) => ({ ...l, unidad: 'CÁPSULA BLANDA' })) }, 7)
    expect((p.items as { unidad_de_medida: string }[]).map((i) => i.unidad_de_medida)).toEqual(['NIU'])
  })
})

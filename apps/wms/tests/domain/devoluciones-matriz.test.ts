import { describe, expect, it } from 'vitest'
import {
  diferenciasConteo, esRechazoTotal, evaluarMatriz, notaDemorada, pendienteDeNota, puedeVerificarConteo, siguienteDelCaso, validarCaso, validarConteo,
  type CasoDevolucion, type EntradaCaso, type LineaCaso,
} from '@/domain/devoluciones'

const linea = (extra: Partial<LineaCaso> = {}): LineaCaso =>
  ({ id: 'l1', productoCodigo: 'P-001', producto: 'Paracetamol 500 mg', lote: 'L1', vence: '2028-06-30', despachada: 10, aDevolver: 4, motivo: 'ERROR_PEDIDO', ...extra })
const caso = (extra: Partial<CasoDevolucion> = {}): CasoDevolucion => ({
  id: 'c1', numero: 'DEV-2026-00001', origen: 'RECOJO_POSTERIOR', estado: 'APROBADO', ambito: 'LIMA', resolucion: 'NOTA_CREDITO', guia: 'TTT1-00000100',
  cliente: { ruc: '20100000029', nombre: 'Botica San Juan' }, creadoEn: '2026-12-10T10:00:00Z', hitosGreen: [], tareas: [], eventos: [],
  lineas: [linea()], entregadoEn: '2026-12-13T10:00:00Z', ...extra,
})
const AHORA = '2026-12-14T10:00:00Z'

describe('matriz de aprobación', () => {
  it('aprueba sola un recojo dentro de 72 h, con guía y cantidad dentro de lo despachado', () => {
    const e = evaluarMatriz(caso(), AHORA)
    expect(e.resultado).toBe('AUTOMATICA')
    expect(e.fuera72h).toBe(false)
  })
  it('fuera de 72 h no rechaza: lo manda a excepción con la alerta', () => {
    const e = evaluarMatriz(caso({ entregadoEn: '2026-12-09T10:00:00Z' }), AHORA)
    expect(e.resultado).toBe('EXCEPCION')
    expect(e.fuera72h).toBe(true)
    expect(e.reglas.find((r) => r.regla === 'PLAZO')?.detalle).toMatch(/Fuera de 72 h/)
  })
  it('Vencido y Otros siempre son excepción; el canje también', () => {
    expect(evaluarMatriz(caso({ lineas: [linea({ motivo: 'VENCIDO' })] }), AHORA).resultado).toBe('EXCEPCION')
    expect(evaluarMatriz(caso({ lineas: [linea({ motivo: 'OTROS', motivoTexto: 'x' })] }), AHORA).resultado).toBe('EXCEPCION')
    expect(evaluarMatriz(caso({ resolucion: 'CANJE' }), AHORA).resultado).toBe('EXCEPCION')
  })
  it('Error de despacho solo se aprueba solo en el rechazo en la entrega', () => {
    const l = [linea({ motivo: 'ERROR_DESPACHO' })]
    expect(evaluarMatriz(caso({ lineas: l }), AHORA).resultado).toBe('EXCEPCION')
    expect(evaluarMatriz(caso({ lineas: l, origen: 'RECHAZO_ENTREGA' }), AHORA).resultado).toBe('AUTOMATICA')
  })
  it('Próximo vencimiento: con 90 días o más se aprueba solo; con menos, excepción', () => {
    expect(evaluarMatriz(caso({ lineas: [linea({ motivo: 'PROXIMO_VENCIMIENTO', vence: '2027-06-30' })] }), AHORA).resultado).toBe('AUTOMATICA')
    expect(evaluarMatriz(caso({ lineas: [linea({ motivo: 'PROXIMO_VENCIMIENTO', vence: '2027-01-30' })] }), AHORA).resultado).toBe('EXCEPCION')
  })
  it('sin guía de origen o devolviendo más de lo despachado, excepción', () => {
    expect(evaluarMatriz(caso({ guia: undefined }), AHORA).resultado).toBe('EXCEPCION')
    expect(evaluarMatriz(caso({ lineas: [linea({ aDevolver: 11 })] }), AHORA).resultado).toBe('EXCEPCION')
  })
})

describe('caso nuevo y rechazo total', () => {
  const entrada = (extra: Partial<EntradaCaso> = {}): EntradaCaso => ({
    origen: 'RECHAZO_ENTREGA', ambito: 'LIMA', resolucion: 'NOTA_CREDITO', cliente: { ruc: '20100000029', nombre: 'Botica San Juan' }, salidaId: 's1', guia: 'TTT1-1',
    lineas: [{ productoCodigo: 'P-001', producto: 'Paracetamol', lote: 'L1', despachada: 10, aDevolver: 4, motivo: 'ERROR_PEDIDO' }], ...extra,
  })
  it('el rechazo no pasa de lo despachado, «Otros» pide texto y sale de una orden', () => {
    expect(validarCaso(entrada())).toEqual([])
    expect(validarCaso(entrada({ lineas: [{ productoCodigo: 'P', producto: 'P', lote: 'L', despachada: 10, aDevolver: 11, motivo: 'ERROR_PEDIDO' }] })).join()).toMatch(/más de lo despachado \(10\)/)
    expect(validarCaso(entrada({ lineas: [{ productoCodigo: 'P', producto: 'P', lote: 'L', despachada: 10, aDevolver: 1, motivo: 'OTROS' }] })).join()).toMatch(/obliga a escribir el motivo/)
    expect(validarCaso(entrada({ salidaId: undefined })).join()).toMatch(/búscala por guía/)
    expect(validarCaso(entrada({ lineas: [] })).join()).toMatch(/al menos un producto/)
  })
  it('rechazo total solo si se devuelve todo lo despachado en la entrega (un recojo de todo no lo es)', () => {
    const todo = [linea({ aDevolver: 10 })]
    expect(esRechazoTotal({ origen: 'RECHAZO_ENTREGA', lineas: todo })).toBe(true)
    expect(esRechazoTotal({ origen: 'RECHAZO_ENTREGA', lineas: [linea({ aDevolver: 9 })] })).toBe(false)
    expect(esRechazoTotal({ origen: 'RECOJO_POSTERIOR', lineas: todo })).toBe(false)
  })
})

describe('conteo y verificación por otra persona', () => {
  it('cada línea con cantidad se cuenta con su estado exterior; las diferencias salen de lo recibido', () => {
    const c = caso()
    expect(validarConteo(c, [])).toEqual(['Paracetamol 500 mg (lote L1): falta contar.'])
    expect(validarConteo(c, [{ lineaId: 'l1', recibida: 3, estadoExterior: 'BUEN_ESTADO' }])).toEqual([])
    expect(diferenciasConteo(caso({ lineas: [linea({ recibida: 3 })] }))).toEqual([{ lineaId: 'l1', producto: 'Paracetamol 500 mg', lote: 'L1', esperado: 4, recibido: 3 }])
  })
  it('quien contó no verifica', () => {
    const c = caso({ estado: 'CONTADO', conteo: { por: { id: 'u1', nombre: 'Ana' }, en: AHORA } })
    expect(puedeVerificarConteo(c, 'u1')).toBe(false)
    expect(puedeVerificarConteo(c, 'u2')).toBe(true)
    const sig = siguienteDelCaso(c, ['auxiliar'], 'u1')
    expect(sig.accion).toBe('VERIFICAR')
    expect(sig.puedeYo).toBe(false)
    expect(siguienteDelCaso(c, ['auxiliar'], 'u2').puedeYo).toBe(true)
  })
})

describe('qué sigue', () => {
  it('por aprobar lo ve Natalia; la baja de la guía va antes del conteo; luego la nota para Facturación', () => {
    expect(siguienteDelCaso(caso({ estado: 'POR_APROBAR' }), ['aprobador_devoluciones'])).toMatchObject({ accion: 'APROBAR', puedeYo: true })
    const baja = caso({ origen: 'RECHAZO_ENTREGA', tareas: [{ id: 't1', tipo: 'BAJA_GUIA', creadaEn: AHORA }] })
    expect(siguienteDelCaso(baja, ['gestor_devoluciones'])).toMatchObject({ accion: 'BAJA_GUIA', puedeYo: true })
    expect(siguienteDelCaso(caso({ origen: 'RECHAZO_ENTREGA' }), ['gestor_devoluciones']).accion).toBe('CONTAR')
    const verificado = caso({ estado: 'VERIFICADO', verificacion: { por: { nombre: 'B' }, en: '2026-12-01T10:00:00Z' } })
    expect(siguienteDelCaso(verificado, ['facturacion'])).toMatchObject({ accion: 'NOTA', puedeYo: true })
    expect(pendienteDeNota(verificado)).toBe(true)
    expect(notaDemorada(verificado, '2026-12-14')).toBe(true)
    expect(pendienteDeNota({ ...verificado, cierreComercial: { tipo: 'NOTA', en: AHORA } })).toBe(false)
  })
})

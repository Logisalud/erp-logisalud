import { describe, expect, it } from 'vitest'
import { filtrarCasos, rankearFacturas, sugerirFactura, type CasoDevolucion, type FacturaCandidata } from '@/domain/devoluciones'

const caso = (extra: Partial<CasoDevolucion> = {}): CasoDevolucion => ({
  id: 'c1', numero: 'DEV-2026-00001', origen: 'RECOJO_POSTERIOR', estado: 'POR_APROBAR', ambito: 'LIMA', resolucion: 'NOTA_CREDITO',
  cliente: { ruc: '20100000029', nombre: 'Botica San Juan' }, creadoEn: '2026-12-10T10:00:00Z', hitosGreen: [], tareas: [], eventos: [],
  lineas: [{ id: 'l1', productoCodigo: 'P-001', producto: 'Paracetamol 500 mg', lote: 'L1', aDevolver: 10, motivo: 'ERROR_PEDIDO' }],
  ...extra,
})
const f = (numero: string, fecha: string, saldo: number | null, productos: FacturaCandidata['productos'] = [{ codigo: 'P-001', pendiente: 10 }], ruc = '20100000029'): FacturaCandidata =>
  ({ numero, fecha, clienteRuc: ruc, saldo, productos })
const HOY = '2026-12-14'

describe('factura para la nota de crédito (Mariela, 14-dic-2026)', () => {
  it('con guía o factura no sugiere nada: la factura sale de la guía', () => {
    expect(sugerirFactura(caso({ guia: 'TTT1-00000012' }), [f('F001-1', '2026-11-01', 500)], 100, HOY)).toBeNull()
    expect(sugerirFactura(caso({ factura: { numero: 'F001-9', origen: 'WMS', fuente: 'GUIA' } }), [f('F001-1', '2026-11-01', 500)], 100, HOY)).toBeNull()
  })
  it('prefiere una factura del último año, luego con saldo, luego con saldo que cubre la nota', () => {
    const r = rankearFacturas(caso(), [
      f('F001-ANTIGUA', '2025-06-01', 900),
      f('F001-POCO', '2026-03-01', 50),
      f('F001-CUBRE', '2026-08-01', 300),
      f('F001-CUBRE2', '2026-05-01', 1000),
    ], 200, HOY)
    expect(r.map((x) => x.numero)).toEqual(['F001-CUBRE2', 'F001-CUBRE', 'F001-POCO', 'F001-ANTIGUA'])
    expect(r[0]).toMatchObject({ enElAnio: true, conSaldo: true, cubreNota: true, conProducto: true })
    expect(r[2]).toMatchObject({ enElAnio: true, cubreNota: false })
  })
  it('descarta las de saldo cero, las de otro cliente y las que seguro no tienen el producto', () => {
    const r = rankearFacturas(caso(), [
      f('F001-CERO', '2026-10-01', 0),
      f('F001-OTRO', '2026-10-01', 500, undefined, '20999999999'),
      f('F001-SIN', '2026-10-01', 500, [{ codigo: 'P-999', pendiente: 5 }]),
      f('F001-OK', '2026-10-01', 500),
    ], 100, HOY)
    expect(r.map((x) => x.numero)).toEqual(['F001-OK'])
  })
  it('las antiguas del panel de Nubefact (sin detalle) entran, marcadas «producto por confirmar», después de las que sí lo tienen', () => {
    const r = rankearFacturas(caso(), [f('F001-PANEL', '2026-09-01', 500, null), f('F001-WMS', '2026-11-01', 500)], 100, HOY)
    expect(r.map((x) => [x.numero, x.conProducto])).toEqual([['F001-WMS', true], ['F001-PANEL', null]])
  })
  it('la sugerencia es la primera del ranking y nunca se aplica sola (solo se devuelve)', () => {
    expect(sugerirFactura(caso(), [f('F001-A', '2026-02-01', 100), f('F001-B', '2026-04-01', 900)], 500, HOY)?.numero).toBe('F001-B')
    expect(sugerirFactura(caso(), [], 500, HOY)).toBeNull()
  })
})

describe('búsqueda en los casos por tipo', () => {
  const casos = [
    caso({ id: 'a', numero: 'DEV-2026-00001', pedidoNumero: 'PED-100', guia: 'TTT1-00000012', salidaNumero: 'OS-55', factura: { numero: 'F001-77', origen: 'WMS', fuente: 'GUIA' } }),
    caso({ id: 'b', numero: 'DEV-2026-00002', pedidoNumero: 'PED-200', cliente: { ruc: '20555555555', nombre: 'Clínica Norte' },
      lineas: [{ id: 'l', productoCodigo: 'P-2', producto: 'Ibuprofeno', lote: 'L', aDevolver: 1, motivo: 'OTROS', guia: 'TTT1-00000099', factura: 'F001-100' }] }),
  ]
  const ids = (buscarPor: Parameters<typeof filtrarCasos>[1]['buscarPor'], q: string) => filtrarCasos(casos, { buscarPor, q }).map((c) => c.id)
  it('por pedido, guía (también la de cada línea), factura, orden, caso y cliente o RUC', () => {
    expect(ids('PEDIDO', 'ped-2')).toEqual(['b'])
    expect(ids('GUIA', '00000012')).toEqual(['a'])
    expect(ids('GUIA', '99')).toEqual(['b'])
    expect(ids('FACTURA', 'F001-1')).toEqual(['b'])
    expect(ids('ORDEN', 'OS-55')).toEqual(['a'])
    expect(ids('CASO', '00002')).toEqual(['b'])
    expect(ids('CLIENTE', '20555')).toEqual(['b'])
  })
  it('un tipo no busca en los demás campos: «PED» por guía no encuentra nada', () => {
    expect(ids('GUIA', 'PED')).toEqual([])
    expect(ids('TODO', 'PED')).toEqual(['a', 'b'])
  })
})

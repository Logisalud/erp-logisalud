import { describe, expect, it } from 'vitest'
import type { CasoDevolucion } from '@/domain/devoluciones'
import { ahoraDelCaso, enFiltro, etapaDeCaso, etiquetaTipo, ordenarCasos, pasosDelCaso, puedeRegistrarDevolucion, tipoDeCaso } from '@/domain/devoluciones-flujo'

const caso = (extra: Partial<CasoDevolucion> = {}): CasoDevolucion => ({
  id: 'c1', numero: 'DEV-2026-00001', origen: 'RECHAZO_ENTREGA', estado: 'APROBADO', ambito: 'LIMA', resolucion: 'NOTA_CREDITO',
  cliente: { ruc: '20100000029', nombre: 'Botica San Juan' }, creadoEn: '2026-12-10T10:00:00Z', hitosGreen: [], tareas: [], eventos: [],
  lineas: [{ id: 'l1', productoCodigo: 'P-001', producto: 'Paracetamol', lote: 'L1', despachada: 10, aDevolver: 10, motivo: 'NO_ENTREGADO' }],
  ...extra,
})

describe('devoluciones en un solo módulo (0092)', () => {
  it('tres tipos con palabras directas; «Volvió en el camión» dice si no lo aceptó o no se pudo entregar', () => {
    expect(etiquetaTipo(caso())).toBe('Volvió en el camión · No se pudo entregar')
    expect(etiquetaTipo(caso({ lineas: [{ ...caso().lineas[0], motivo: 'ERROR_PEDIDO' }] }))).toBe('Volvió en el camión · El cliente no lo aceptó')
    expect(etiquetaTipo(caso({ origen: 'RECOJO_POSTERIOR', ambito: 'PROVINCIA' }))).toBe('Recojo posterior · Provincia')
    expect(tipoDeCaso(caso({ resolucion: 'CANJE' }))).toBe('CAMBIO')
    expect(etiquetaTipo(caso({ resolucion: 'CANJE' }))).not.toMatch(/canje/i)
  })

  it('la etapa sigue a la solicitud de ingreso: por llegar, por contar, falta la factura', () => {
    expect(etapaDeCaso(caso({ estado: 'POR_APROBAR' }))).toBe('POR_APROBAR')
    expect(etapaDeCaso(caso({ solicitudId: 's1', solicitudEstado: 'ENVIADA' }))).toBe('POR_LLEGAR')
    expect(etapaDeCaso(caso({ solicitudId: 's1', solicitudEstado: 'EN_RECEPCION' }))).toBe('POR_CONTAR')
    expect(etapaDeCaso(caso({ ingresoAMano: 'Falta la factura' }))).toBe('FALTA_DOCUMENTO')
    expect(etapaDeCaso(caso({ estado: 'VERIFICADO' }))).toBe('NOTA_POR_EMITIR')
    expect(etapaDeCaso(caso({ estado: 'VERIFICADO', resolucion: 'CANJE' }))).toBe('REEMPLAZO_POR_ENTREGAR')
    expect(enFiltro(caso({ ingresoAMano: 'x' }), 'POR_LLEGAR')).toBe(true)
  })

  it('la lista pone arriba lo que alguien tiene que hacer ya y lo cerrado al final', () => {
    const lista = ordenarCasos([
      caso({ id: 'a', numero: 'A', estado: 'CERRADO', cierreComercial: { tipo: 'NOTA', en: 'x' }, cierreSanitario: { en: 'x' } as CasoDevolucion['cierreSanitario'] }),
      caso({ id: 'b', numero: 'B', solicitudId: 's', solicitudEstado: 'ENVIADA' }),
      caso({ id: 'c', numero: 'C', estado: 'VERIFICADO' }),
      caso({ id: 'd', numero: 'D', estado: 'POR_APROBAR' }),
    ])
    expect(lista.map((c) => c.numero)).toEqual(['D', 'C', 'B', 'A'])
  })

  it('línea de pasos: con la solicitud por llegar, «Llega al almacén» es el de ahora; el cambio mano a mano no tiene nota', () => {
    const p = pasosDelCaso(caso({ solicitudId: 's1', solicitudEstado: 'PROGRAMADA' }))
    expect(p.map((x) => `${x.id}:${x.estado}`)).toEqual(['REGISTRADO:HECHO', 'APROBADO:HECHO', 'LLEGA:AHORA', 'CONTEO:FALTA', 'NOTA:FALTA', 'CALIDAD:FALTA'])
    expect(pasosDelCaso(caso({ resolucion: 'CANJE' })).map((x) => x.id)).toContain('REEMPLAZO')
  })

  it('«Ahora» dice qué sigue, quién y si me toca', () => {
    const porAutorizar = ahoraDelCaso(caso({ solicitudId: 's1', solicitudNumero: 'SI-2026-0009', solicitudEstado: 'ENVIADA' }), ['asistente_dt'])
    expect(porAutorizar).toMatchObject({ titulo: 'Autorizar la solicitud', accion: 'VER_SOLICITUD', quien: 'Sandra', puedeYo: true })
    expect(ahoraDelCaso(caso({ solicitudId: 's1', solicitudEstado: 'EN_RECEPCION' }), ['auxiliar'])).toMatchObject({ titulo: 'Contar y firmar el acta', puedeYo: true })
    expect(ahoraDelCaso(caso({ ingresoAMano: 'Falta' }), ['gestor_devoluciones'])).toMatchObject({ accion: 'INGRESO', boton: 'Escribir la factura', puedeYo: true })
    expect(ahoraDelCaso(caso({ estado: 'VERIFICADO' }), ['facturacion'])).toMatchObject({ titulo: 'Emitir la nota de crédito', puedeYo: true })
    expect(ahoraDelCaso(caso({ estado: 'VERIFICADO' }), ['auxiliar']).puedeYo).toBe(false)
  })

  it('registran devoluciones los gestores y quienes originaban retornos; Facturación no', () => {
    expect(puedeRegistrarDevolucion(['gestor_devoluciones'])).toBe(true)
    expect(puedeRegistrarDevolucion(['jefe_transporte'])).toBe(true)
    expect(puedeRegistrarDevolucion(['asistente_dt'])).toBe(true)
    expect(puedeRegistrarDevolucion(['facturacion'])).toBe(false)
    expect(puedeRegistrarDevolucion(['auxiliar'])).toBe(false)
  })
})

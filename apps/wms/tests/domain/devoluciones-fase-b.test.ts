// DEV-01 fase B: recojo en Lima (programar y retirar), cuándo se puede contar, canje, formato LS-POE.57.01, enlace de provincia y reporte.
import { describe, expect, it } from 'vitest'
import {
  LINEAS_POR_HOJA, casosDelPeriodo, direccionEnlaceDevolucion, listoParaContar, mensajeEnlace, paginarFormato, reporteDevoluciones, siguienteDelCaso, validarCanje,
  validarEnvioCliente, validarProgramarRecojo, validarRetiro,
  type CasoDevolucion, type LineaCaso,
} from '@/domain/devoluciones'

const linea = (extra: Partial<LineaCaso> = {}): LineaCaso =>
  ({ id: 'l1', productoCodigo: 'P-001', producto: 'Paracetamol 500 mg', lote: 'L1', vence: '2028-06-30', despachada: 10, aDevolver: 4, motivo: 'ERROR_PEDIDO', ...extra })
const caso = (extra: Partial<CasoDevolucion> = {}): CasoDevolucion => ({
  id: 'c1', numero: 'DEV-2026-00001', origen: 'RECOJO_POSTERIOR', estado: 'APROBADO', ambito: 'LIMA', resolucion: 'NOTA_CREDITO', guia: 'TTT1-00000100',
  cliente: { ruc: '20100000029', nombre: 'Botica San Juan' }, creadoEn: '2026-12-10T10:00:00Z', hitosGreen: [], tareas: [], eventos: [], lineas: [linea()], ...extra,
})
const HOY = '2026-12-14'
const GESTOR = ['gestor_devoluciones'] as const

describe('recojo en Lima', () => {
  it('se programa con el caso aprobado y desde hoy; luego se anota el retiro (no futuro ni antes del caso)', () => {
    expect(validarProgramarRecojo(caso({ estado: 'POR_APROBAR' }), HOY, HOY)).toMatch(/aprobado/)
    expect(validarProgramarRecojo(caso({ ambito: 'PROVINCIA' }), HOY, HOY)).toMatch(/Lima/)
    expect(validarProgramarRecojo(caso(), '2026-12-13', HOY)).toMatch(/pasada/)
    expect(validarProgramarRecojo(caso(), '2026-12-16', HOY)).toBeNull()
    expect(validarRetiro(caso(), HOY, HOY)).toMatch(/Primero programa/)
    const programado = caso({ recojoProgramado: { fecha: '2026-12-14' } })
    expect(validarRetiro(programado, '2026-12-15', HOY)).toMatch(/futura/)
    expect(validarRetiro(programado, '2026-12-01', HOY)).toMatch(/anterior al caso/)
    expect(validarRetiro(programado, HOY, HOY)).toBeNull()
    expect(validarRetiro({ ...programado, retiradoEn: `${HOY}T10:00:00Z` }, HOY, HOY)).toMatch(/ya está registrado/)
  })
  it('«qué sigue» pasa de programar a retirar y a contar; recién con el retiro está listo para contar', () => {
    expect(siguienteDelCaso(caso(), [...GESTOR]).accion).toBe('PROGRAMAR_RECOJO')
    const programado = caso({ recojoProgramado: { fecha: HOY } })
    expect(siguienteDelCaso(programado, [...GESTOR]).accion).toBe('REGISTRAR_RETIRO')
    expect(listoParaContar(programado)).toBe(false)
    const retirado = { ...programado, retiradoEn: `${HOY}T10:00:00Z` }
    expect(siguienteDelCaso(retirado, [...GESTOR]).accion).toBe('CONTAR')
    expect(listoParaContar(retirado)).toBe(true)
  })
  it('provincia: listo para contar con todos los hitos; el rechazo en la entrega, salvo con la baja de guía pendiente', () => {
    const hitos = (['SOLICITUD', 'RECOJO', 'LLEGADA_AGENCIA_LIMA'] as const).map((hito) => ({ hito, fecha: HOY, ticket: 'G' }))
    expect(listoParaContar(caso({ ambito: 'PROVINCIA', hitosGreen: hitos }))).toBe(false)
    expect(listoParaContar(caso({ ambito: 'PROVINCIA', hitosGreen: [...hitos, { hito: 'ENTREGA_LURIN', fecha: HOY, ticket: 'G' }] }))).toBe(true)
    expect(listoParaContar(caso({ origen: 'RECHAZO_ENTREGA' }))).toBe(true)
    expect(listoParaContar(caso({ origen: 'RECHAZO_ENTREGA', tareas: [{ id: 't', tipo: 'BAJA_GUIA', creadaEn: HOY }] }))).toBe(false)
  })
})

describe('canje', () => {
  it('después del conteo verificado, con lo recogido, lo entregado y el documento', () => {
    const e = { recogido: 'Paracetamol L1', entregado: 'Paracetamol L9', documento: 'TTT1-00000200' }
    expect(validarCanje(caso({ estado: 'VERIFICADO' }), e)).toMatch(/nota de crédito/)
    expect(validarCanje(caso({ resolucion: 'CANJE' }), e)).toMatch(/después del conteo/)
    expect(validarCanje(caso({ resolucion: 'CANJE', estado: 'VERIFICADO' }), { ...e, documento: ' ' })).toMatch(/documento/)
    expect(validarCanje(caso({ resolucion: 'CANJE', estado: 'VERIFICADO' }), e)).toBeNull()
    expect(siguienteDelCaso(caso({ resolucion: 'CANJE', estado: 'VERIFICADO' }), [...GESTOR]).accion).toBe('CANJE')
  })
})

describe('formato LS-POE.57.01', () => {
  it('12 líneas por hoja; con más, continúa en otra hoja; «Vencido» se imprime «6 Otros (vencido)»', () => {
    const lineas = Array.from({ length: 13 }, (_, i) => linea({ id: `l${i}`, lote: `L${i}`, motivo: i === 12 ? 'VENCIDO' : 'ERROR_PEDIDO' }))
    const hojas = paginarFormato(lineas, true)
    expect(hojas).toHaveLength(2)
    expect(hojas.every((h) => h.filas.length === LINEAS_POR_HOJA && h.de === 2)).toBe(true)
    expect(hojas[1].filas[0]).toMatchObject({ n: 13, motivo: '6 Otros (vencido)', cantidad: '4', vence: '30/06/2028' })
    expect(hojas[1].filas[1]).toMatchObject({ n: 14, descripcion: '' })
    expect(paginarFormato(lineas.slice(0, 2), false)[0].filas[0]).toMatchObject({ cantidad: '', motivo: '', lote: 'L0' })
  })
})

describe('enlace de provincia', () => {
  it('la dirección lleva el prefijo de la app y el mensaje el vencimiento y el correo de devoluciones', () => {
    const url = direccionEnlaceDevolucion('https://wms.example', '/wms', 'abc')
    expect(url).toBe('https://wms.example/wms/devolucion/abc')
    expect(mensajeEnlace(caso(), url, '2026-12-21T10:00:00Z')).toMatch(/vence el 2026-12-21[\s\S]*devoluciones@logisalud\.com/)
  })
  it('valida lo que envía el cliente: condiciones, contacto, recojo, cantidades, lote y motivo', () => {
    const base = { ruc: '20100000029', aceptaCondiciones: true, contacto: { nombre: 'Rosa', celular: '987654321' }, recojo: { direccion: 'Jr. Lima 1', distrito: 'Tarapoto', provincia: 'San Martín' },
      lineas: [{ lineaId: 'l1', cantidad: 2, lote: 'L1', vence: '2028-06-30', motivo: 'ERROR_PEDIDO' }] }
    const desp = [{ id: 'l1', despachada: 10 }]
    expect(validarEnvioCliente(base, desp)).toEqual([])
    expect(validarEnvioCliente({ ...base, aceptaCondiciones: false }, desp)).toContain('Acepta las condiciones para enviar.')
    expect(validarEnvioCliente({ ...base, lineas: [{ ...base.lineas[0], cantidad: 11 }] }, desp)[0]).toMatch(/mayor que la despachada/)
    expect(validarEnvioCliente({ ...base, lineas: [{ ...base.lineas[0], motivo: 'OTROS' }] }, desp)[0]).toMatch(/cuéntanos el motivo/)
  })
})

describe('reporte de devoluciones', () => {
  it('cuenta por estado y motivo, automáticas y excepciones, fuera de 72 h, días a la nota y notas demoradas; sin los «Ejemplo»', () => {
    const casos: CasoDevolucion[] = [
      caso({ id: 'a', estado: 'APROBADO', decision: { resultado: 'AUTOMATICA', en: HOY }, evaluacion: { resultado: 'AUTOMATICA', reglas: [], fuera72h: false, parametros: { diasMinimosVencimiento: 90, horasPlazo: 72 } } }),
      caso({ id: 'b', estado: 'POR_APROBAR', lineas: [linea({ motivo: 'VENCIDO' })], evaluacion: { resultado: 'EXCEPCION', reglas: [], fuera72h: true, parametros: { diasMinimosVencimiento: 90, horasPlazo: 72 } } }),
      caso({ id: 'c', estado: 'VERIFICADO', creadoEn: '2026-11-02T10:00:00Z', verificacion: { por: { nombre: 'X' }, en: '2026-12-01T10:00:00Z' }, nota: { numero: 'FC01-1', fecha: '2026-12-04', origen: 'REGISTRADA' },
        decision: { resultado: 'EXCEPCION_APROBADA', en: HOY }, evaluacion: { resultado: 'EXCEPCION', reglas: [], fuera72h: false, parametros: { diasMinimosVencimiento: 90, horasPlazo: 72 } } }),
      caso({ id: 'd', ejemplo: true }),
    ]
    const r = reporteDevoluciones(casos, undefined, HOY)
    expect(r.total).toBe(3)
    expect(r.porEstado).toEqual([{ estado: 'POR_APROBAR', casos: 1 }, { estado: 'APROBADO', casos: 1 }, { estado: 'VERIFICADO', casos: 1 }])
    expect(r.automaticas).toBe(1)
    expect(r.excepciones).toEqual({ total: 2, aprobadas: 1, rechazadas: 0, porAprobar: 1 })
    expect(r.fuera72h).toBe(1)
    expect(r.diasANc).toMatchObject({ casos: 1, promedioDias: 3 })
    expect(r.notasDemoradas).toBe(1)
    expect(r.porMotivo.map((m) => m.motivo)).toContain('Vencido')
    expect(casosDelPeriodo(casos, '2026-12-01', '2026-12-31').map((c) => c.id)).toEqual(['a', 'b', 'd'])
  })
})

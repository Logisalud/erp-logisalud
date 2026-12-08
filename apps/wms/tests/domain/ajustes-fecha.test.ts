// 0081 · Corrección de fecha y hora de las actas: quién corrige qué, validación y cómo se muestra el acta.
import { describe, expect, it } from 'vitest'
import { actaRecepcionConAjustes, camposQuePuedeCorregir, isoALima, limaAIso, organolepticaConAjustes, validarAjusteFecha, vigentes, type AjusteFechaVista } from '@/domain/ajustes-fecha'
import type { ActaRecepcionVista, OrganolepticaVista } from '@/domain/entradas-vistas'

const aj = (campo: AjusteFechaVista['campo'], valor: string, creadoEn: string): AjusteFechaVista => ({ campo, valor, motivo: 'Se firmó en papel', por: 'Charlie', creadoEn })

describe('quién corrige qué', () => {
  it('0082: solo DT (y el Administrador, que cuenta como DT): la fecha, las horas y todas las firmas', () => {
    expect(camposQuePuedeCorregir('RECEPCION', ['direccion_tecnica'])).toEqual(['FECHA_ACTA', 'HORA_INICIO', 'HORA_FIN', 'FIRMA_TRANSPORTISTA', 'FIRMA_RESPONSABLE_CONTEO', 'FIRMA_JEFE_ALMACEN', 'FIRMA_DIRECCION_TECNICA'])
    expect(camposQuePuedeCorregir('RECEPCION', ['jefe_almacen'])).toEqual([])
    expect(camposQuePuedeCorregir('RECEPCION', ['admin_wms'])).toHaveLength(7)
    expect(camposQuePuedeCorregir('ORGANOLEPTICA', ['jefe_almacen'])).toEqual([])
    expect(camposQuePuedeCorregir('ORGANOLEPTICA', ['direccion_tecnica'])).toEqual(['FIRMA_DIRECCION_TECNICA'])
    expect(camposQuePuedeCorregir('RECEPCION', ['auxiliar', 'asistente_dt'])).toEqual([])
  })
})

describe('validación', () => {
  const ahora = new Date('2026-12-08T15:00:00Z')
  it('pide motivo y una fecha válida, no futura ni de hace más de un año', () => {
    expect(validarAjusteFecha('2026-12-08T10:00:00Z', 'ok', ahora)).toMatch(/por qué/)
    expect(validarAjusteFecha('', 'Se firmó en papel', ahora)).toMatch(/fecha y la hora/)
    expect(validarAjusteFecha('2026-12-09T10:00:00Z', 'Se firmó en papel', ahora)).toMatch(/futuras/)
    expect(validarAjusteFecha('2025-11-01T10:00:00Z', 'Se firmó en papel', ahora)).toMatch(/más de un año/)
    expect(validarAjusteFecha('2026-12-08T10:00:00Z', 'Se firmó en papel', ahora)).toBeNull()
  })
  it('la hora de Lima va y vuelve (−05:00)', () => {
    expect(limaAIso('2026-12-08T09:30')).toBe('2026-12-08T14:30:00.000Z')
    expect(isoALima('2026-12-08T14:30:00.000Z')).toBe('2026-12-08T09:30')
    expect(limaAIso('8/12/2026')).toBeNull()
  })
})

describe('cómo se muestra el acta', () => {
  const acta = {
    id: 'a1', numero: 'I-202612-0001', estado: 'FIRMADA', hash: 'h', generadaEn: '2026-12-08T13:00:00Z', firmadaEn: '2026-12-08T16:00:00Z',
    contenido: { numero: 'I-202612-0001', ingreso: { tipo: 'COMPRA_LOCAL', propietario: 'LOGISSA', horaInicio: '2026-12-08T13:00:00Z', horaFin: '2026-12-08T14:00:00Z', verificaciones: {} }, lineas: [] },
    firmas: [{ rol: 'JEFE_ALMACEN', nombre: 'Charlie', firmadoEn: '2026-12-08T15:00:00Z', hash: 'h' }, { rol: 'DIRECCION_TECNICA', nombre: 'Katia', firmadoEn: '2026-12-08T16:00:00Z', hash: 'h' }],
    faltan: [],
  } as unknown as ActaRecepcionVista
  it('sin correcciones, queda igual', () => { expect(actaRecepcionConAjustes(acta)).toBe(acta) })
  it('aplica la última corrección de cada dato y guarda la hora original de la firma', () => {
    const v = actaRecepcionConAjustes({ ...acta, ajustesFecha: [
      aj('FIRMA_DIRECCION_TECNICA', '2026-12-08T14:30:00Z', '2026-12-08T17:00:00Z'), aj('FIRMA_DIRECCION_TECNICA', '2026-12-08T14:45:00Z', '2026-12-08T18:00:00Z'),
      aj('FECHA_ACTA', '2026-12-07T15:00:00Z', '2026-12-08T17:00:00Z'), aj('HORA_FIN', '2026-12-08T13:50:00Z', '2026-12-08T17:00:00Z'),
    ] })
    const dt = v.firmas.find((f) => f.rol === 'DIRECCION_TECNICA')!
    expect(dt).toMatchObject({ firmadoEn: '2026-12-08T14:45:00Z', firmadoEnOriginal: '2026-12-08T16:00:00Z' })
    expect(v.firmas.find((f) => f.rol === 'JEFE_ALMACEN')!.firmadoEnOriginal).toBeUndefined()
    const jefe = actaRecepcionConAjustes({ ...acta, ajustesFecha: [aj('FIRMA_JEFE_ALMACEN', '2026-12-08T14:20:00Z', '2026-12-08T17:00:00Z')] })
    expect(jefe.firmas.find((f) => f.rol === 'JEFE_ALMACEN')!.firmadoEn).toBe('2026-12-08T14:20:00Z')
    expect(v.fechaActa).toBe('2026-12-07T15:00:00Z')
    expect(v.contenido.ingreso).toMatchObject({ horaInicio: '2026-12-08T13:00:00Z', horaFin: '2026-12-08T13:50:00Z' })
    expect(acta.firmas[1].firmadoEn).toBe('2026-12-08T16:00:00Z')   // no toca el original
  })
  it('una corrección de una firma anterior (el acta se volvió a firmar) ya no cuenta', () => {
    expect(vigentes([aj('FIRMA_JEFE_ALMACEN', '2026-12-08T10:00:00Z', '2026-12-08T11:00:00Z')], { FIRMA_JEFE_ALMACEN: '2026-12-08T15:00:00Z' }).FIRMA_JEFE_ALMACEN).toBeUndefined()
  })
  it('organoléptica: la hora de la firma de DT', () => {
    const o = { decididoEn: '2026-12-08T16:00:00Z', ajustesFecha: [aj('FIRMA_DIRECCION_TECNICA', '2026-12-08T15:10:00Z', '2026-12-08T17:00:00Z')] } as unknown as OrganolepticaVista
    expect(organolepticaConAjustes(o)).toMatchObject({ decididoEn: '2026-12-08T15:10:00Z', decididoEnOriginal: '2026-12-08T16:00:00Z' })
  })
})

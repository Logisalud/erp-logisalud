// Fase 4 · P4: reglas puras de «Mis rutas» (espejo de wms.registrar_evento_parada, migración 0043).
import { describe, expect, it } from 'vitest'
import { construirMenu } from '@/domain/menu'
import { datosParaLsFr, quedoSinEntregar, estadoDeParada, eventosPosibles, motivoNoSePuede, puedeFotografiarUnidad, armarMotivo, etiquetaDeParada, inicioEsMisRutas, puedeVerMisRutas, soloMisRutas, todasResueltas, validarEventoParada, validarFoto, type EventoParadaVista } from '@/domain/mis-rutas'
import { puede } from '@/domain/permisos'

const ev = (evento: EventoParadaVista['evento'], extra: Partial<EventoParadaVista> = {}): EventoParadaVista => ({ id: evento, evento, hora: '2026-11-05T15:30:00Z', ...extra })

describe('permisos y menú', () => {
  it('solo el conductor y el auxiliar de transporte tienen «Mis rutas»; lo suyo no incluye leer el inventario', () => {
    expect(puedeVerMisRutas(['conductor'])).toBe(true); expect(puedeVerMisRutas(['auxiliar_transporte'])).toBe(true)
    for (const r of ['auxiliar', 'jefe_transporte', 'jefe_almacen', 'admin_wms', 'direccion_tecnica', 'usuario_cliente'] as const) expect(puedeVerMisRutas([r]), r).toBe(false)
    expect(puede(['conductor'], 'ver')).toBe(false)
    expect(soloMisRutas(['conductor'])).toBe(true); expect(soloMisRutas(['conductor', 'jefe_transporte'])).toBe(false)
  })
  it('el conductor que también pica como auxiliar: su Inicio es «Mis rutas» y el menú trae «Mis rutas» y el picking', () => {
    const roles = ['conductor', 'auxiliar'] as const
    expect(soloMisRutas(roles)).toBe(false)
    expect(inicioEsMisRutas(roles)).toBe(true)
    expect(inicioEsMisRutas(['auxiliar_transporte', 'auxiliar'])).toBe(true)
    expect(inicioEsMisRutas(['conductor', 'jefe_transporte'])).toBe(false)      // un jefe conserva el Inicio general
    expect(inicioEsMisRutas(['auxiliar'])).toBe(false)                          // quien solo pica no tiene «Mis rutas»
    // su menú es solo lo que usa: Mis rutas, picking, conformidad, cargar la unidad e inspección (sin mapa, kardex, reportes ni el resto del almacén)
    const hrefs = construirMenu(roles, 0, false).flatMap((s) => s.items.map((i) => i.href))
    expect(hrefs).toEqual(['/mis-rutas', '/picking', '/conformidad', '/carga', '/inspecciones'])
    expect(construirMenu(roles, 0, true).flatMap((s) => s.items.map((i) => i.href))).toContain('/embalaje')      // si algún día se activa el embalaje, lo ve
    expect(construirMenu(['auxiliar']).flatMap((s) => s.items.map((i) => i.href))).not.toContain('/mis-rutas')   // quien solo pica conserva su menú de siempre
    expect(construirMenu(['conductor', 'jefe_transporte']).flatMap((s) => s.items.map((i) => i.href))).toEqual(expect.arrayContaining(['/', '/mis-rutas', '/rutas']))
  })
  it('su menú es Inicio y Mis rutas; el de los demás no la trae', () => {
    expect(construirMenu(['conductor']).flatMap((s) => s.items.map((i) => i.href))).toEqual(['/', '/mis-rutas', '/inspecciones'])
    expect(construirMenu(['auxiliar_transporte']).flatMap((s) => s.items.map((i) => i.href))).toContain('/mis-rutas')
    expect(construirMenu(['jefe_transporte']).flatMap((s) => s.items.map((i) => i.href))).not.toContain('/mis-rutas')
  })
})

describe('estado de la parada y qué se puede marcar', () => {
  it('sale de los eventos: el resultado manda; si no, llegué; si no, por visitar', () => {
    expect(estadoDeParada([])).toBe('PENDIENTE')
    expect(estadoDeParada([ev('LLEGUE')])).toBe('LLEGUE')
    expect(estadoDeParada([ev('LLEGUE'), ev('INCIDENCIA', { motivo: 'tráfico' })])).toBe('LLEGUE')
    expect(estadoDeParada([ev('LLEGUE'), ev('ENTREGADO')])).toBe('ENTREGADO')
    expect(estadoDeParada([ev('NO_ENTREGADO', { motivo: 'cerrado' })])).toBe('NO_ENTREGADO')
  })
  it('botones: sin llegar no hay «Entregado» ni «Rechazado»; con resultado solo incidencia; con la ruta sin salir, ninguno', () => {
    expect(eventosPosibles('PENDIENTE', true)).toEqual(['LLEGUE', 'NO_ENTREGADO', 'INCIDENCIA'])
    expect(eventosPosibles('LLEGUE', true)).toEqual(['ENTREGADO', 'RECHAZADO', 'NO_ENTREGADO', 'INCIDENCIA'])
    expect(eventosPosibles('ENTREGADO', true)).toEqual(['INCIDENCIA'])
    expect(eventosPosibles('PENDIENTE', false)).toEqual([])
  })
  it('por qué no se puede, con los mismos textos que la base', () => {
    expect(motivoNoSePuede('ENTREGADO', 'PENDIENTE', true)).toMatch(/Primero marca «Llegué»/)
    expect(motivoNoSePuede('RECHAZADO', 'PENDIENTE', true)).toMatch(/Primero marca «Llegué»/)
    expect(motivoNoSePuede('LLEGUE', 'LLEGUE', true)).toMatch(/Ya marcaste/)
    expect(motivoNoSePuede('NO_ENTREGADO', 'ENTREGADO', true)).toMatch(/ya tiene su resultado/)
    expect(motivoNoSePuede('INCIDENCIA', 'ENTREGADO', true)).toBeNull()
    expect(motivoNoSePuede('LLEGUE', 'PENDIENTE', false)).toMatch(/todavía no salió/)
    expect(motivoNoSePuede('LLEGUE', 'PENDIENTE', true)).toBeNull()
  })
  it('todasResueltas: la ruta queda pendiente de cierre cuando cada parada tiene su resultado', () => {
    expect(todasResueltas([])).toBe(false)
    expect(todasResueltas([{ estado: 'ENTREGADO' }, { estado: 'LLEGUE' }])).toBe(false)
    expect(todasResueltas([{ estado: 'ENTREGADO' }, { estado: 'RECHAZADO' }, { estado: 'NO_ENTREGADO' }])).toBe(true)
  })
})

describe('validaciones', () => {
  it('entregado pide nombre y DNI de 8 números (sin foto, 0080); los demás, el motivo', () => {
    expect(validarEventoParada('ENTREGADO', {})).toEqual({ recibioNombre: expect.any(String), recibioDocumento: expect.any(String) })
    expect(validarEventoParada('ENTREGADO', { recibioNombre: 'María Pérez', recibioDocumento: '1234567' })).toEqual({ recibioDocumento: 'El DNI de quien recibió tiene 8 números' })
    // ya no hay foto por pedido; una sola foto de la unidad, con la ruta liberada o recién en ruta
    expect(validarEventoParada('FOTO_PEDIDO', {})).toMatchObject({ foto: expect.stringContaining('foto de la unidad') })
    expect(puedeFotografiarUnidad('LIBERADA')).toBe(true); expect(puedeFotografiarUnidad('EN_RUTA')).toBe(true)
    expect(puedeFotografiarUnidad('PLANIFICADA')).toBe(false); expect(puedeFotografiarUnidad('PENDIENTE_CIERRE')).toBe(false); expect(puedeFotografiarUnidad('CERRADA')).toBe(false)
    // conformidad del cliente: sin marcar o «sí» no pide nada más; «no» pide el tipo de diferencia
    const base = { recibioNombre: 'María Pérez', recibioDocumento: '12345678' }
    expect(validarEventoParada('ENTREGADO', base)).toEqual({})
    expect(validarEventoParada('ENTREGADO', { ...base, conforme: true })).toEqual({})
    expect(validarEventoParada('ENTREGADO', { ...base, conforme: false })).toMatchObject({ tipoDiferencia: expect.stringContaining('Elige qué no coincidió') })
    expect(validarEventoParada('ENTREGADO', { ...base, conforme: false, tipoDiferencia: 'LOTE' })).toEqual({})
    expect(validarEventoParada('ENTREGADO', { recibioNombre: 'María Pérez', recibioDocumento: '12345678' })).toEqual({})
    for (const e of ['NO_ENTREGADO', 'RECHAZADO', 'INCIDENCIA'] as const) { expect(validarEventoParada(e, { motivo: 'no' }).motivo).toBeTruthy(); expect(validarEventoParada(e, { motivo: 'Cliente ausente' })).toEqual({}) }
    expect(validarEventoParada('LLEGUE', {})).toEqual({})
  })
  it('motivo de rechazo o de no entrega: se elige de la lista; «Otro» pide escribirlo', () => {
    expect(armarMotivo('NO_ENTREGADO', '', '')).toEqual({ error: 'Elige el motivo' })
    expect(armarMotivo('NO_ENTREGADO', 'Vencimiento corto', '')).toEqual({ error: 'Elige el motivo' })
    expect(armarMotivo('NO_ENTREGADO', 'Local cerrado', '')).toEqual({ motivo: 'Local cerrado' })
    expect(armarMotivo('NO_ENTREGADO', 'Local cerrado', 'volver el lunes')).toEqual({ motivo: 'Local cerrado: volver el lunes' })
    expect(armarMotivo('RECHAZADO', 'Otro', 'no')).toEqual({ error: expect.stringContaining('al menos 5') })
    expect(armarMotivo('RECHAZADO', 'Otro', 'Pidió otra marca')).toEqual({ motivo: 'Pidió otra marca' })
    expect(armarMotivo('INCIDENCIA', '', 'Tráfico en la Panamericana')).toEqual({ motivo: 'Tráfico en la Panamericana' })
  })
  it('la etiqueta dice «Entregado con diferencia» si el cliente no quedó conforme', () => {
    expect(etiquetaDeParada({ estado: 'ENTREGADO', eventos: [ev('ENTREGADO', { conforme: false })] })).toBe('Entregado con diferencia')
    expect(etiquetaDeParada({ estado: 'ENTREGADO', eventos: [ev('ENTREGADO')] })).toBe('Entregado')
    expect(etiquetaDeParada({ estado: 'RECHAZADO', eventos: [] })).toBe('Rechazado por el cliente')
    expect(etiquetaDeParada({ estado: 'NO_ENTREGADO', eventos: [] })).toBe('No se pudo entregar')
  })
  it('la foto es una imagen de hasta 10 MB', () => {
    expect(validarFoto('', 0)).toMatch(/Toma o elige/)
    expect(validarFoto('doc.pdf', 1000, 'application/pdf')).toMatch(/imagen/)
    expect(validarFoto('f.jpg', 11 * 1024 * 1024, 'image/jpeg')).toMatch(/10 MB/)
    expect(validarFoto('f.jpg', 2000, 'image/jpeg')).toBeNull()
  })
})

describe('lo que alimenta el LS-FR.43.03', () => {
  it('entregado: hora de entrega y quién recibió; no entregado: el motivo; las incidencias se suman', () => {
    expect(datosParaLsFr([ev('LLEGUE'), ev('ENTREGADO', { recibioNombre: 'María Pérez', recibioDocumento: '12345678', hora: '2026-11-05T16:00:00Z' })])).toEqual({ horaEntrega: '2026-11-05T16:00:00Z', observaciones: 'Recibió María Pérez (DNI 12345678)' })
    expect(datosParaLsFr([ev('NO_ENTREGADO', { motivo: 'Local cerrado' }), ev('INCIDENCIA', { motivo: 'Tráfico' })])).toEqual({ horaEntrega: undefined, observaciones: 'No se pudo entregar: Local cerrado · Incidencia: Tráfico' })
    expect(datosParaLsFr([])).toEqual({ horaEntrega: undefined, observaciones: undefined })
  })
})

describe('lo que no se entregó no va en la hoja de DIGEMID', () => {
  it('queda sin entregar quien terminó en «no entregado» o «rechazado»; entregado, en curso o sin eventos, no', () => {
    const e = (evento: EventoParadaVista['evento']) => ({ id: evento, evento, hora: '2026-11-05T16:00:00Z' }) as EventoParadaVista
    expect(quedoSinEntregar([e('LLEGUE'), e('NO_ENTREGADO')])).toBe(true)
    expect(quedoSinEntregar([e('RECHAZADO')])).toBe(true)
    expect(quedoSinEntregar([e('LLEGUE'), e('ENTREGADO')])).toBe(false)
    expect(quedoSinEntregar([e('LLEGUE')])).toBe(false)
    expect(quedoSinEntregar([])).toBe(false)
  })
})

describe('rechazo deshecho (0089)', () => {
  const ev = (id: string, evento: import('@/domain/mis-rutas').EventoParada) => ({ id, evento, hora: `2026-12-15T10:0${id}:00Z` })
  it('un «Rechazo deshecho» anula el rechazo: la parada vuelve a «Llegué» y luego se puede entregar', async () => {
    const m = await import('@/domain/mis-rutas')
    const base = [ev('1', 'LLEGUE'), ev('2', 'RECHAZADO')]
    expect(m.estadoDeParada(base)).toBe('RECHAZADO')
    expect(m.puedeDeshacerRechazo('RECHAZADO', true)).toBe(true)
    expect(m.puedeDeshacerRechazo('RECHAZADO', false)).toBe(false)
    const deshecho = [...base, ev('3', 'RECHAZO_DESHECHO')]
    expect(m.estadoDeParada(deshecho)).toBe('LLEGUE')
    expect(m.quedoSinEntregar(deshecho)).toBe(false)
    expect(m.estadoDeParada([...deshecho, ev('4', 'ENTREGADO')])).toBe('ENTREGADO')
    expect(m.validarDeshacerRechazo('ok')).toMatch(/al menos 5 letras/)
    expect(m.validarDeshacerRechazo('Natalia habló con el cliente')).toBeNull()
  })
})


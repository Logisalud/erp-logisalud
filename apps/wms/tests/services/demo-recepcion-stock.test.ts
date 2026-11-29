// 0070 en la demo (mismas reglas que la base): stock en Recepción desde la llegada, acta de 4 firmas que lo pasa a Cuarentena, reversa al
// anular, alerta de 24 horas, líneas quitadas con saldo pendiente y lotes de relleno. Y las reglas puras de domain/recepcion.ts.
import { beforeEach, describe, expect, it } from 'vitest'
import { FIRMA_PNG_EJEMPLO } from '@/services/firma-imagen'
import { RepositorioDemo } from '@/services/demo/repositorio-demo'
import { antiguedad, cuarentenaPorDefecto, enRecepcionVencido, saldoPendienteOc, textoEnRecepcion, textoQuitar, validarQuitar } from '@/domain/recepcion'
import { loteDeRelleno, validarLineaSolicitud } from '@/domain/entradas'
import { parsearVencimiento } from '@/domain/fechas'
import type { Actor } from '@/services/repositorio'

const actor = (rol: Actor['roles'][number], nombre: string = rol): Actor => ({ id: `demo:${rol}`, nombre, roles: [rol] })
const CHARLIE = actor('jefe_almacen', 'Charlie'); const KATIA = actor('direccion_tecnica', 'Katia'); const SANDRA = actor('asistente_dt', 'Sandra'); const AUX = actor('auxiliar', 'Christians')
let repo: RepositorioDemo
beforeEach(() => { ;(globalThis as { __wmsDemo?: unknown }).__wmsDemo = undefined; repo = new RepositorioDemo() })
const exito = <T extends { ok: boolean }>(r: T) => { expect(r, JSON.stringify(r)).toMatchObject({ ok: true }); return r as Extract<T, { ok: true }> }
const stock = async (lote: string) => {
  const p = await repo.panorama()
  return p.saldos.filter((s) => s.cantidad > 0 && p.lotes.find((l) => l.id === s.loteId)?.codigo === lote).map((s) => [p.posiciones.find((x) => x.id === s.posicionId)!.codigo, s.estado, s.cantidad])
}
async function nueva(cantidad: number, lote: string) {
  const oc = (await repo.ocsPendientes()).find((o) => o.codigo === 'OC-DEMO-0004')!
  const logissa = (await repo.panorama()).propietarios.find((p) => p.codigo === 'LOGISSA')!.id
  const r = exito(await repo.crearSolicitud({ tipo: 'COMPRA_LOCAL', propietarioId: logissa, ocId: oc.ocId, guiaNumero: 'T1', lineas: [{ ocItemId: oc.items[0].ocItemId, lote, vence: '30/06/2029', cantidad }] }, true, SANDRA))
  return { id: r.id, linea: (await repo.obtenerSolicitud(r.id))!.lineas[0], oc }
}
async function firmar(actaId: string, n: 3 | 4) {
  exito(await repo.firmarActa(actaId, { rol: 'TRANSPORTISTA', nombre: 'Pedro', dni: '45678912', placa: 'ABC-123', imagen: FIRMA_PNG_EJEMPLO }, CHARLIE))
  exito(await repo.firmarActa(actaId, { rol: 'RESPONSABLE_CONTEO' }, AUX))
  exito(await repo.firmarActa(actaId, { rol: 'JEFE_ALMACEN' }, CHARLIE))
  if (n === 4) exito(await repo.firmarActa(actaId, { rol: 'DIRECCION_TECNICA' }, KATIA))
}

describe('reglas puras', () => {
  it('saldo pendiente, Cuarentena por defecto, antigüedad, motivo de quitar y lotes de relleno', () => {
    expect(saldoPendienteOc({ pedida: 100, recibidaCompras: 0, recibidaWms: 30, comprometidaWms: 20 })).toBe(50)
    expect(saldoPendienteOc({ pedida: 100, recibidaCompras: 30, recibidaWms: 30, comprometidaWms: 0 })).toBe(70)
    expect(cuarentenaPorDefecto([{ id: '6', codigo: 'A-6', ocupadas: 5 }, { id: '7', codigo: 'A-7', ocupadas: 0, prevista: true }, { id: '8', codigo: 'A-8', ocupadas: 0 }])).toBe('8')
    expect(textoEnRecepcion('A-3', '2026-11-27T10:00:00Z', '2026-11-27T15:30:00Z')).toBe('En recepción · A-3 · hace 5 h')
    expect(antiguedad('2026-11-25T10:00:00Z', '2026-11-27T12:00:00Z')).toBe('hace 2 d')
    expect(enRecepcionVencido('2026-11-26T10:00:00Z', '2026-11-27T10:00:01Z')).toBe(true)
    expect(enRecepcionVencido('2026-11-26T10:00:00Z', '2026-11-27T09:00:00Z')).toBe(false)
    expect(validarQuitar({ motivo: 'OTRO' })).toMatch(/Otro/)
    expect(validarQuitar({ motivo: 'NO_FACTURADO' })).toBeNull()
    expect(textoQuitar({ motivo: 'PENDIENTE_LLEGADA', fechaEstimada: '2026-12-05' })).toBe('Pendiente de llegada · llegaría el 05/12/2026')
    for (const l of ['', ' ', '0', '-', 'N/A', 'n/a', 'S/L', 's l', 'SL', 'NA']) expect(loteDeRelleno(l), l).toBe(true)
    expect(loteDeRelleno('L24071')).toBe(false)
    const r = validarLineaSolicitud({ ocItemId: 'x', lote: 'N/A', vence: '30/06/2029', cantidad: 3 }, 'COMPRA_LOCAL', parsearVencimiento)
    expect(r).toMatchObject({ ok: false, errores: { lote: expect.stringMatching(/«N\/A» o «-» no son lotes/) } })
    expect(validarLineaSolicitud({ ocItemId: 'x', lote: '', vence: '', cantidad: 0, quitar: { motivo: 'NO_FACTURADO' } }, 'COMPRA_LOCAL', parsearVencimiento)).toMatchObject({ ok: true, cantidad: 0 })
  })
})

describe('demo', () => {
  it('quitar una línea: motivo y fecha, la OC no cambia y el saldo queda pendiente', async () => {
    const x = await nueva(100, 'Q-1')
    expect((await repo.ocsPendientes()).find((o) => o.codigo === 'OC-DEMO-0004')!.items[0].saldo).toBe(200)
    exito(await repo.ajustarSolicitud(x.id, [{ op: 'QUITAR', lineaId: x.linea.id, motivo: 'NO_FACTURADO', fechaEstimada: '2026-12-10' }], 'No facturado', SANDRA))
    const l = (await repo.obtenerSolicitud(x.id))!.lineas[0]
    expect(l).toMatchObject({ cantidad: 0, estadoLinea: 'RETIRADA', retiro: { motivo: 'NO_FACTURADO', fechaEstimada: '2026-12-10' } })
    expect((await repo.ocsPendientes()).find((o) => o.codigo === 'OC-DEMO-0004')!.items[0]).toMatchObject({ pedida: 590, saldo: 300 })
  })

  it('stock en Recepción → 3 firmas no lo mueven → la 4ª lo pasa a la Cuarentena prevista → anular lo devuelve; alerta de 24 h', async () => {
    const x = await nueva(20, 'RC-1')
    exito(await repo.iniciarRecepcion(x.id, CHARLIE, 'pos:A-9'))
    expect(await repo.verificarLinea(x.id, x.linea.id, { coincide: true, posicionId: 'pos:A-6' }, CHARLIE)).toMatchObject({ ok: false })
    exito(await repo.verificarLinea(x.id, x.linea.id, { coincide: true, posicionId: 'pos:A-2' }, CHARLIE))
    expect(await stock('RC-1')).toEqual([['A-2', 'CUARENTENA', 20]])
    expect((await repo.obtenerSolicitud(x.id))!.lineas[0].enRecepcion).toMatchObject({ posicionCodigo: 'A-2', cantidad: 20 })
    exito(await repo.verificarLinea(x.id, x.linea.id, { coincide: false, cantidad: 18, motivo: 'Faltaron 2', posicionId: 'pos:A-2' }, CHARLIE))
    expect(await stock('RC-1')).toEqual([['A-2', 'CUARENTENA', 18]])
    exito(await repo.editarRecepcion(x.id, { temperaturaC: 20, bultos: 1, paletas: 1, placa: 'ABC-123', tipoConteo: 'TOTAL' }, CHARLIE))
    const acta = exito(await repo.generarActa(x.id, CHARLIE)).actaId
    await firmar(acta, 3)
    expect(await stock('RC-1')).toEqual([['A-2', 'CUARENTENA', 18]])
    exito(await repo.firmarActa(acta, { rol: 'DIRECCION_TECNICA' }, KATIA))
    expect(await stock('RC-1')).toEqual([['A-9', 'CUARENTENA', 18]])
    expect((await repo.obtenerSolicitud(x.id))!.estado).toBe('CERRADA')
    exito(await repo.anularActa(acta, 'Placa mal escrita', KATIA))
    expect(await stock('RC-1')).toEqual([['A-2', 'CUARENTENA', 18]])
    ;(globalThis as { __wmsDemo?: { plazoEnRecepcionHoras?: number } }).__wmsDemo!.plazoEnRecepcionHoras = -1
    const al = (await repo.listarAlertas()).filter((a) => a.tipo === 'STOCK_EN_RECEPCION' && a.loteCodigo === 'RC-1')
    expect(al.map((a) => a.destinatario).sort()).toEqual(['direccion_tecnica', 'jefe_almacen'])
  })
})

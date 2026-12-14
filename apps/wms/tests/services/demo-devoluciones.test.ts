// Devoluciones DEV-01 fase A en la demostración (espejo de tests/db/devoluciones.test.ts): matriz, excepción, conteo con segunda persona, aviso a Facturación,
// nota de crédito y baja de guía; los datos de ejemplo llevan la marca «Ejemplo» y tienen ids fijos.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { RepositorioDemo } from '@/services/demo/repositorio-demo'
import { ordenesEjemplo } from '@/services/demo/devoluciones-demo'
import { hoyEnLima } from '@/domain/fechas'
import type { EntradaCaso } from '@/domain/devoluciones'
import type { Actor } from '@/services/repositorio'

const actor = (id: string, ...roles: Actor['roles']): Actor => ({ id: `demo:${id}`, nombre: `${id} (demo)`, roles })
const MARY = actor('gestor_devoluciones', 'gestor_devoluciones'); const ROBERTO = actor('gestor2', 'gestor_devoluciones')
const NATALIA = actor('aprobador_devoluciones', 'aprobador_devoluciones'); const ARLETTE = actor('facturacion', 'facturacion'); const AUX = actor('auxiliar', 'auxiliar')
const exito = <T extends { ok: boolean }>(r: T) => { expect(r, JSON.stringify(r)).toMatchObject({ ok: true }); return r as Extract<T, { ok: true }> }
const error = (r: { ok: boolean; mensaje?: string }) => { expect(r.ok).toBe(false); return r.mensaje ?? '' }

let repo: RepositorioDemo
const antes = process.env.WMS_DEMO_EJEMPLOS
beforeEach(() => { ;(globalThis as { __wmsDemo?: unknown }).__wmsDemo = undefined; repo = new RepositorioDemo() })
afterEach(() => { if (antes === undefined) delete process.env.WMS_DEMO_EJEMPLOS; else process.env.WMS_DEMO_EJEMPLOS = antes })

const [O1, O2, O3] = ordenesEjemplo()
const entrada = (o: typeof O1, x: Partial<EntradaCaso> & { aDevolver: number; motivo: string }): EntradaCaso => ({
  origen: x.origen ?? 'RECHAZO_ENTREGA', ambito: 'LIMA', resolucion: 'NOTA_CREDITO', cliente: { ruc: o.ruc!, nombre: o.cliente }, salidaId: o.salidaId, entregadoEn: x.entregadoEn,
  lineas: [{ productoCodigo: o.lineas[0].productoCodigo, producto: o.lineas[0].producto, lote: o.lineas[0].lote, vence: o.lineas[0].vence, aDevolver: x.aDevolver, motivo: x.motivo }],
})

describe('devoluciones (demo)', () => {
  it('busca la orden de origen por guía o pedido; solo los gestores', async () => {
    expect(await repo.ordenesParaDevolucion('TTT1-00090001', ARLETTE)).toEqual([])
    const r = await repo.ordenesParaDevolucion('ped-ej-0102', MARY)
    expect(r.map((o) => o.guia)).toEqual(['TTT1-00090002'])
  })

  it('rechazo parcial aprobado solo; vencido va a Natalia; nadie más que un gestor abre casos', async () => {
    expect(error(await repo.crearCasoDevolucion(entrada(O1, { aDevolver: 1, motivo: 'ERROR_DESPACHO' }), NATALIA))).toMatch(/permiso/)
    const a = exito(await repo.crearCasoDevolucion(entrada(O1, { aDevolver: 3, motivo: 'ERROR_DESPACHO' }), MARY))
    expect(a).toMatchObject({ resultado: 'AUTOMATICA', rechazoTotal: false })
    const ca = (await repo.casoDevolucion(a.id, MARY))!
    expect(ca).toMatchObject({ estado: 'APROBADO', guia: 'TTT1-00090001', ejemplo: true })
    expect(ca.lineas[0]).toMatchObject({ despachada: 10, aceptada: 7 })
    expect(error(await repo.crearCasoDevolucion(entrada(O1, { aDevolver: 11, motivo: 'ERROR_DESPACHO' }), MARY))).toMatch(/más de lo despachado/)

    const v = exito(await repo.crearCasoDevolucion(entrada(O1, { aDevolver: 1, motivo: 'VENCIDO' }), MARY))
    expect(v.resultado).toBe('EXCEPCION')
    const avisos = await repo.avisosDevolucion(NATALIA)
    expect(avisos[0]).toMatchObject({ tipo: 'POR_APROBAR', casoId: v.id, leido: false })
    expect(await repo.avisosDevolucion(ARLETTE)).toEqual([])
    expect(error(await repo.decidirExcepcionDevolucion(v.id, false, ' ', NATALIA))).toMatch(/por qué no procede/)
    exito(await repo.decidirExcepcionDevolucion(v.id, false, 'Producto vencido en el local del cliente', NATALIA))
    expect((await repo.casoDevolucion(v.id, MARY))).toMatchObject({ estado: 'RECHAZADO', decision: { resultado: 'RECHAZADA', motivo: 'Producto vencido en el local del cliente' } })
  })

  it('«Fuera de 72 h» va a excepción y se aprueba; conteo, verificación por otra persona, aviso a Facturación y nota', async () => {
    const r = exito(await repo.crearCasoDevolucion(entrada(O2, { origen: 'RECOJO_POSTERIOR', aDevolver: 4, motivo: 'ERROR_PEDIDO', entregadoEn: new Date(Date.now() - 100 * 3_600_000).toISOString() }), MARY))
    expect(r).toMatchObject({ resultado: 'EXCEPCION', fuera72h: true })
    exito(await repo.decidirExcepcionDevolucion(r.id, true, '', ROBERTO))
    const c = (await repo.casoDevolucion(r.id, MARY))!
    expect(error(await repo.registrarConteoDevolucion(r.id, [], MARY))).toMatch(/falta contar/)
    exito(await repo.registrarConteoDevolucion(r.id, [{ lineaId: c.lineas[0].id, recibida: 3, estadoExterior: 'BUEN_ESTADO' }], MARY))
    expect(error(await repo.verificarConteoDevolucion(r.id, MARY))).toMatch(/Verifica otra persona/)
    exito(await repo.verificarConteoDevolucion(r.id, AUX))
    const [aviso] = await repo.avisosDevolucion(ARLETTE)
    expect(aviso).toMatchObject({ tipo: 'CONTEO_VERIFICADO', destino: 'facturacion', casoId: r.id })
    expect(aviso.mensaje).toMatch(/esperado 4, recibido 3/)
    const hoy = hoyEnLima()
    expect(error(await repo.registrarNotaDevolucion(r.id, { numero: 'FC01-5', fecha: hoy }, MARY))).toMatch(/permiso/)
    exito(await repo.registrarNotaDevolucion(r.id, { numero: 'fc01-5', fecha: hoy, enviadaEn: `${hoy}T15:00:00-05:00` }, ARLETTE))
    expect(await repo.casoDevolucion(r.id, ARLETTE)).toMatchObject({ nota: { numero: 'FC01-5' }, cierreComercial: { tipo: 'NOTA' } })
    expect((await repo.avisosDevolucion(ARLETTE))[0].leido).toBe(true)
  })

  it('rechazo total: tarea de baja de guía que cierra un gestor con fecha no futura', async () => {
    const r = exito(await repo.crearCasoDevolucion(entrada(O3, { aDevolver: 4, motivo: 'DETERIORADO' }), MARY))
    expect(r.rechazoTotal).toBe(true)
    expect(error(await repo.cerrarTareaBajaGuia(r.id, '2999-01-01', MARY))).toMatch(/futura/)
    expect(error(await repo.cerrarTareaBajaGuia(r.id, hoyEnLima(), NATALIA))).toMatch(/permiso/)
    exito(await repo.cerrarTareaBajaGuia(r.id, hoyEnLima(), ROBERTO))
    expect((await repo.casoDevolucion(r.id, MARY))!.tareas[0]).toMatchObject({ fechaBaja: hoyEnLima() })
    const parcial = exito(await repo.crearCasoDevolucion(entrada(O3, { aDevolver: 2, motivo: 'DETERIORADO' }), MARY))
    expect(error(await repo.cerrarTareaBajaGuia(parcial.id, hoyEnLima(), MARY))).toMatch(/solo el rechazo total/)
  })

  it('con los ejemplos encendidos siembra un caso en cada etapa, todos «Ejemplo» y con id fijo; apagados no hay casos', async () => {
    expect(await repo.casosDevolucion(MARY)).toEqual([])
    process.env.WMS_DEMO_EJEMPLOS = 'si'
    ;(globalThis as { __wmsDemo?: unknown }).__wmsDemo = undefined
    const casos = await new RepositorioDemo().casosDevolucion(MARY)
    expect(casos.map((c) => c.estado).sort()).toEqual(['APROBADO', 'APROBADO', 'POR_APROBAR', 'VERIFICADO'])
    expect(casos.every((c) => c.ejemplo && /^00000000-0000-4000-8000-\d{12}$/.test(c.id))).toBe(true)
    expect(casos.some((c) => c.tareas.some((t) => t.tipo === 'BAJA_GUIA'))).toBe(true)
    const candidatas = await new RepositorioDemo().facturasCandidatasDevolucion('20100000029', ARLETTE)
    expect(candidatas.every((f) => f.numero.includes('ejemplo'))).toBe(true)
  })
})

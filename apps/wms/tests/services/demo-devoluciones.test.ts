// Devoluciones DEV-01 fase A en la demostración (espejo de tests/db/devoluciones.test.ts): matriz, excepción, conteo con segunda persona, aviso a Facturación,
// nota de crédito y baja de guía; los datos de ejemplo llevan la marca «Ejemplo» y tienen ids fijos.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { RepositorioDemo } from '@/services/demo/repositorio-demo'
import { enlacesDevolucionDemo, ordenesEjemplo } from '@/services/demo/devoluciones-demo'
import { estadoE } from '@/services/demo/entradas-demo'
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

  it('0093: las últimas órdenes que salieron, sin las que ya tienen caso; sin permiso, ninguna', async () => {
    expect(await repo.ordenesRecientesParaDevolucion(ARLETTE)).toEqual([])
    const antes = await repo.ordenesRecientesParaDevolucion(MARY)
    expect(antes.length).toBeGreaterThan(0)
    const o = antes[0]
    exito(await repo.crearCasoDevolucion({ origen: 'RECOJO_POSTERIOR', ambito: 'LIMA', resolucion: 'NOTA_CREDITO', cliente: { ruc: o.ruc ?? '', nombre: o.cliente }, salidaId: o.salidaId,
      lineas: [{ productoCodigo: o.lineas[0].productoCodigo, producto: o.lineas[0].producto, lote: o.lineas[0].lote, vence: o.lineas[0].vence, despachada: o.lineas[0].cantidad, aDevolver: 1, motivo: 'ERROR_PEDIDO' }] }, MARY))
    expect((await repo.ordenesRecientesParaDevolucion(MARY)).some((x) => x.salidaId === o.salidaId)).toBe(false)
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
    // recojo en Lima: sin el retiro no se cuenta
    expect(error(await repo.registrarConteoDevolucion(r.id, [], MARY))).toMatch(/Primero registra el retiro/)
    expect(error(await repo.registrarRetiroDevolucion(r.id, hoyEnLima(), MARY))).toMatch(/Primero programa el recojo/)
    expect(error(await repo.programarRecojoDevolucion(r.id, '2000-01-01', MARY))).toMatch(/pasada/)
    exito(await repo.programarRecojoDevolucion(r.id, hoyEnLima(), ROBERTO))
    expect(error(await repo.registrarRetiroDevolucion(r.id, '2999-01-01', MARY))).toMatch(/futura/)
    exito(await repo.registrarRetiroDevolucion(r.id, hoyEnLima(), MARY))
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

describe('devoluciones fase B (demo)', () => {
  const provincia = (o: typeof O1): EntradaCaso => ({ origen: 'RECOJO_POSTERIOR', ambito: 'PROVINCIA', resolucion: 'NOTA_CREDITO', cliente: { ruc: o.ruc!, nombre: o.cliente }, salidaId: o.salidaId, esperarCliente: true, lineas: [] })
  const envio = (c: { lineas: { id: string }[] }, ruc: string, x: Partial<{ cantidad: number; motivo: string }> = {}) => ({
    ruc, aceptaCondiciones: true, contacto: { nombre: 'Rosa Quispe', cargo: 'Química farmacéutica', celular: '987 654 321' }, recojo: { direccion: 'Jr. Lima 123', distrito: 'Tarapoto', provincia: 'San Martín' },
    lineas: [{ lineaId: c.lineas[0].id, cantidad: x.cantidad ?? 2, lote: 'LEJ-001', vence: '2031-01-31', motivo: x.motivo ?? 'ERROR_PEDIDO' }],
  })

  it('provincia: el caso espera al cliente; el enlace guarda solo el hash, pide el RUC correcto y, al enviarse, la matriz decide', async () => {
    const r = exito(await repo.crearCasoDevolucion(provincia(O1), MARY))
    expect(r.resultado).toBe('ESPERANDO_CLIENTE')
    const c = (await repo.casoDevolucion(r.id, MARY))!
    expect(c).toMatchObject({ estado: 'ESPERANDO_CLIENTE', ambito: 'PROVINCIA' })
    expect(c.lineas.map((l) => [l.despachada, l.aDevolver])).toEqual([[10, 0], [6, 0]])
    expect(error(await repo.crearEnlaceDevolucion(r.id, NATALIA))).toMatch(/permiso/)
    const viejo = exito(await repo.crearEnlaceDevolucion(r.id, MARY))
    const e = exito(await repo.crearEnlaceDevolucion(r.id, MARY))
    expect(JSON.stringify(enlacesDevolucionDemo(estadoE()))).not.toContain(e.token)
    expect(await repo.devolucionPorEnlace(viejo.token, O1.ruc!, '1.1.1.1')).toEqual({ estado: 'NO_ENCONTRADO' })
    expect(await repo.devolucionPorEnlace(e.token, '20999999999', '1.1.1.1')).toEqual({ estado: 'NO_ENCONTRADO' })
    const ok = await repo.devolucionPorEnlace(e.token, O1.ruc!, '1.1.1.1')
    expect(ok).toMatchObject({ estado: 'OK', correo: 'devoluciones@logisalud.com', caso: { numero: c.numero, guia: 'TTT1-00090001' } })
    expect(await repo.enviarDevolucionPorEnlace(e.token, envio(c, O1.ruc!, { cantidad: 99 }), '1.1.1.1')).toMatchObject({ estado: 'INVALIDO', mensaje: expect.stringMatching(/mayor que la despachada/) })
    expect((await repo.casoDevolucion(r.id, MARY))!.lineas[0].aDevolver).toBe(0)
    expect(await repo.enviarDevolucionPorEnlace(e.token, envio(c, O1.ruc!), '1.1.1.1')).toMatchObject({ estado: 'OK', resultado: 'AUTOMATICA' })
    const despues = (await repo.casoDevolucion(r.id, MARY))!
    expect(despues).toMatchObject({ estado: 'APROBADO', contacto: { celular: '987654321' }, recojo: { distrito: 'Tarapoto' }, enlace: { usado: true } })
    expect((await repo.avisosDevolucion(MARY)).map((a) => a.tipo)).toContain('CLIENTE_ENVIO')
    expect(await repo.devolucionPorEnlace(e.token, O1.ruc!, '1.1.1.1')).toMatchObject({ estado: 'ENVIADO', numero: c.numero })
  })

  it('el enlace vencido responde como uno que no existe; cinco fallos con el mismo enlace piden esperar', async () => {
    const r = exito(await repo.crearCasoDevolucion(provincia(O1), MARY))
    const e = exito(await repo.crearEnlaceDevolucion(r.id, MARY))
    for (let i = 0; i < 5; i++) expect((await repo.devolucionPorEnlace(e.token, '20000000000', `10.0.0.${i}`)).estado).toBe('NO_ENCONTRADO')
    expect(await repo.devolucionPorEnlace(e.token, O1.ruc!, '10.0.0.9')).toMatchObject({ estado: 'ESPERA' })
    const otro = exito(await repo.crearEnlaceDevolucion(r.id, MARY))
    for (const x of enlacesDevolucionDemo(estadoE())) x.venceEn = Date.now() - 1
    expect(await repo.devolucionPorEnlace(otro.token, O1.ruc!, '10.0.1.1')).toEqual({ estado: 'NO_ENCONTRADO' })
  })

  it('hitos de Green en orden, con ticket; sin la entrega en Lurín no se cuenta', async () => {
    const r = exito(await repo.crearCasoDevolucion(provincia(O1), MARY))
    const e = exito(await repo.crearEnlaceDevolucion(r.id, MARY))
    const c = (await repo.casoDevolucion(r.id, MARY))!
    expect((await repo.enviarDevolucionPorEnlace(e.token, envio(c, O1.ruc!), '2.2.2.2')).estado).toBe('OK')
    const hoy = hoyEnLima()
    expect(error(await repo.registrarHitoDevolucion(r.id, 'RECOJO', hoy, 'G-1', MARY))).toMatch(/Primero va «Solicitud a Green»/)
    expect(error(await repo.registrarHitoDevolucion(r.id, 'SOLICITUD', hoy, ' ', MARY))).toMatch(/ticket/)
    for (const h of ['SOLICITUD', 'RECOJO', 'LLEGADA_AGENCIA_LIMA'] as const) exito(await repo.registrarHitoDevolucion(r.id, h, hoy, `G-${h}`, ROBERTO))
    expect(error(await repo.registrarConteoDevolucion(r.id, [], MARY))).toMatch(/entrega de Green en Lurín/)
    exito(await repo.registrarHitoDevolucion(r.id, 'ENTREGA_LURIN', hoy, 'G-4', MARY))
    expect((await repo.casoDevolucion(r.id, MARY))!.hitosGreen.map((h) => h.hito)).toEqual(['SOLICITUD', 'RECOJO', 'LLEGADA_AGENCIA_LIMA', 'ENTREGA_LURIN'])
  })

  it('canje: siempre excepción; con el conteo verificado se avisa al gestor y el canje cierra lo comercial sin nota', async () => {
    const r = exito(await repo.crearCasoDevolucion({ ...entrada(O1, { aDevolver: 2, motivo: 'ERROR_DESPACHO' }), resolucion: 'CANJE' }, MARY))
    expect(r.resultado).toBe('EXCEPCION')
    exito(await repo.decidirExcepcionDevolucion(r.id, true, '', NATALIA))
    const c = (await repo.casoDevolucion(r.id, MARY))!
    exito(await repo.registrarConteoDevolucion(r.id, [{ lineaId: c.lineas[0].id, recibida: 2, estadoExterior: 'BUEN_ESTADO' }], MARY))
    expect(error(await repo.registrarCanjeDevolucion(r.id, { recogido: 'x', entregado: 'y', documento: 'z' }, MARY))).toMatch(/después del conteo verificado/)
    exito(await repo.verificarConteoDevolucion(r.id, AUX))
    expect((await repo.avisosDevolucion(MARY)).find((a) => a.casoId === r.id && a.tipo === 'CONTEO_VERIFICADO')).toBeTruthy()
    expect(await repo.avisosDevolucion(ARLETTE)).toEqual([])
    expect(error(await repo.registrarCanjeDevolucion(r.id, { recogido: 'Paracetamol lote LEJ-001', entregado: 'Paracetamol lote LEJ-009', documento: ' ' }, MARY))).toMatch(/documento/)
    exito(await repo.registrarCanjeDevolucion(r.id, { recogido: 'Paracetamol lote LEJ-001', entregado: 'Paracetamol lote LEJ-009', documento: 'TTT1-00090099' }, ROBERTO))
    expect(await repo.casoDevolucion(r.id, MARY)).toMatchObject({ cierreComercial: { tipo: 'CANJE' }, canje: { documento: 'TTT1-00090099' } })
  })

  it('nota demorada: pasados los días hábiles avisa una vez a Natalia y a los gestores', async () => {
    const r = exito(await repo.crearCasoDevolucion(entrada(O1, { aDevolver: 2, motivo: 'ERROR_DESPACHO' }), MARY))
    const c = (await repo.casoDevolucion(r.id, MARY))!
    exito(await repo.registrarConteoDevolucion(r.id, [{ lineaId: c.lineas[0].id, recibida: 2, estadoExterior: 'BUEN_ESTADO' }], MARY))
    exito(await repo.verificarConteoDevolucion(r.id, AUX))
    expect(await repo.revisarNotasDemoradas(MARY)).toBe(0)
    const enEstado = (estadoE() as unknown as { devoluciones: { casos: { id: string; verificacion: { en: string } }[] } }).devoluciones.casos.find((x) => x.id === r.id)!
    enEstado.verificacion.en = new Date(Date.now() - 10 * 86_400_000).toISOString()
    expect(await repo.revisarNotasDemoradas(NATALIA)).toBe(1)
    expect(await repo.revisarNotasDemoradas(NATALIA)).toBe(0)
    expect((await repo.avisosDevolucion(NATALIA)).filter((a) => a.tipo === 'NOTA_DEMORADA')).toHaveLength(1)
    expect((await repo.avisosDevolucion(MARY)).filter((a) => a.tipo === 'NOTA_DEMORADA')).toHaveLength(1)
  })
})

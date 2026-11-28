import { reservadoPorCelda } from '@/domain/inventario'
// 0073 en la demostración (espejo de tests/db/traslado-y-firma.test.ts): la tarea de traslado nace al aprobar y se cierra con lo verificado por otra persona;
// mientras tanto no se asigna ni se pica; la firma guardada es de quien tiene la sesión y se reemplaza; «Faltan tus firmas» de Inicio.
import { beforeEach, describe, expect, it } from 'vitest'
import { RepositorioDemo } from '@/services/demo/repositorio-demo'
import { estadoE } from '@/services/demo/entradas-demo'
import { lotesDisponibles } from '@/services/demo/despacho-demo'
import { FIRMA_PNG_EJEMPLO } from '@/services/firma-imagen'
import { borradorDeTraslado, destinoSugerido, MOTIVO_TRASLADO, tareasDeTraslado } from '@/domain/traslado'
import { firmasPendientes } from '@/domain/firmas-pendientes'
import { misTareas } from '@/domain/pasos'
import { ETIQUETA_ETAPA } from '@/domain/despacho'
import type { Panorama } from '@/domain/panorama'
import type { Actor } from '@/services/repositorio'

const actor = (rol: Actor['roles'][number], nombre: string = rol): Actor => ({ id: `demo:${rol}`, nombre, roles: [rol] })
const KATIA = actor('direccion_tecnica', 'Katia'); const CHARLIE = actor('jefe_almacen', 'Charlie'); const AUX = actor('auxiliar', 'Christians')
const exito = <T extends { ok: boolean }>(r: T) => { expect(r, JSON.stringify(r)).toMatchObject({ ok: true }); return r as Extract<T, { ok: true }> }
// Otro PNG válido (2×1) para el reemplazo de la firma.
const OTRA_FIRMA = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAABCAYAAAD0In+KAAAAEUlEQVR42mNkYPhfz8DAwMAAAA0BAQDZ0bU1AAAAAElFTkSuQmCC'

let repo: RepositorioDemo
beforeEach(() => { ;(globalThis as { __wmsDemo?: unknown }).__wmsDemo = undefined; repo = new RepositorioDemo() })

async function aprobarL24071() {
  const o = (await repo.colaDireccionTecnica()).organolepticas.find((x) => x.lote === 'L24071')!
  exito(await repo.firmarOrganoleptica(o.id, 'APROBADO', undefined, KATIA))
  const p = await repo.panorama()
  const t = tareasDeTraslado(p, await repo.tareasTraslado()).find((x) => x.lote === 'L24071')!
  return { o, p, t }
}

describe('regla 3 · tarea «Mover a su ubicación definitiva»', () => {
  it('nace al aprobar, con aviso inmediato al Jefe de Almacén, y está en «Mis tareas» de jefes y auxiliares (no de DT)', async () => {
    const { t } = await aprobarL24071()
    expect(t).toMatchObject({ cantidad: 80, vencida: false })
    expect(t.origenes[0].enCuarentena).toBe(true)
    const avisos = (await repo.listarAlertas()).filter((a) => a.tipo === 'TRASLADO_POR_HACER' && a.estado === 'ABIERTA')
    expect(avisos.some((a) => a.destinatario === 'jefe_almacen' && a.loteCodigo === 'L24071')).toBe(true)
    const datos = [{ id: t.id, producto: t.producto, lote: t.lote, cantidad: t.cantidad, origen: t.origenes[0].codigo }]
    for (const roles of [['jefe_almacen'], ['auxiliar']] as const) expect(misTareas(roles, [], [], ETIQUETA_ETAPA, datos).find((x) => x.tipo === 'TRASLADO')?.siguiente.href).toBe(`/movimientos/nuevo?traslado=${t.id}`)
    expect(misTareas(['direccion_tecnica'], [], [], ETIQUETA_ETAPA, datos).some((x) => x.tipo === 'TRASLADO')).toBe(false)
    // El lote sembrado del Batch 1 lleva más de 24 h: su tarea ya está vencida (recordatorio D-28b)
    expect(tareasDeTraslado(await repo.panorama(), await repo.tareasTraslado()).some((x) => x.vencida)).toBe(true)
  })

  it('no se asigna ni se pica lo «por trasladar»; lo mueve un auxiliar, lo verifica otra persona y la tarea se cierra', async () => {
    const { t } = await aprobarL24071()
    const e = estadoE()
    expect(lotesDisponibles(e, t.productoId, t.propietarioId).some((l) => l.loteId === t.loteId)).toBe(false)
    const b = borradorDeTraslado(t, 'tok-1')
    expect(b).toMatchObject({ motivo: MOTIVO_TRASLADO, lineas: [{ productoId: t.productoId, celdaClave: t.origenes[0].celdaClave, destinoId: t.destino!.posicionId, cantidad: '80' }] })
    const mov = exito(await repo.ejecutarMovimiento([{ desdePosicionId: t.origenes[0].posicionId, haciaPosicionId: t.destino!.posicionId, loteId: t.loteId, estado: 'APROBADO', procedenciaId: t.origenes[0].celdaClave.split('|')[3], cantidad: 80 }], MOTIVO_TRASLADO, AUX))
    // Ejecutado sin verificar: sigue abierta
    expect((await repo.tareasTraslado()).some((x) => x.id === t.id)).toBe(true)
    // …y figura «en movimiento»: lo reservado no se vuelve a ofrecer en Mover
    const enMov = tareasDeTraslado(await repo.panorama(), await repo.tareasTraslado(), undefined, undefined, {}, reservadoPorCelda(await repo.listarMovimientos())).find((x) => x.id === t.id)!
    expect(enMov.enMovimiento).toBe(true)
    expect(misTareas(['jefe_almacen'], [], [], ETIQUETA_ETAPA, [{ id: t.id, producto: t.producto, lote: t.lote, cantidad: 80, origen: 'A-6', enMovimiento: true }]).find((x) => x.tipo === 'TRASLADO')?.siguiente.href).toBe('/movimientos')
    expect(await repo.confirmarMovimiento(mov.id, AUX)).toMatchObject({ ok: false })
    exito(await repo.confirmarMovimiento(mov.id, CHARLIE))
    expect((await repo.tareasTraslado()).some((x) => x.id === t.id)).toBe(false)
    expect((await repo.listarAlertas()).find((a) => a.tipo === 'TRASLADO_POR_HACER' && a.loteCodigo === 'L24071')?.estado).toBe('ATENDIDA')
    expect(lotesDisponibles(estadoE(), t.productoId, t.propietarioId).find((l) => l.loteId === t.loteId)?.disponible).toBe(80)
  })
})

describe('destino sugerido', () => {
  const pos = (id: string, codigo: string, tipoArea: 'APROBADOS' | 'CUARENTENA' = 'APROBADOS') => ({ id, codigo, rack: codigo[0], posicion: 1, nivel: 1, subnivel: null, forma: 'RACK', tipoArea, activa: true, porVerificar: false })
  const base = (): Panorama => ({
    hoy: '2026-11-28', propietarios: [], documentos: [], productos: [], lotes: [],
    posiciones: [pos('q', 'A-6', 'CUARENTENA'), pos('a1', 'G-1'), pos('a2', 'G-2'), pos('a3', 'G-3'), pos('x', 'H-1')],
    asignaciones: ['a1', 'a2', 'a3'].map((p) => ({ id: p, posicionId: p, propietarioId: 'L', desde: '2026-01-01' })).concat([{ id: 'x', posicionId: 'x', propietarioId: 'OTRO', desde: '2026-01-01' }]),
    saldos: [],
  } as unknown as Panorama)
  const s = (posicionId: string, productoId: string, loteId: string) => ({ posicionId, productoId, loteId, propietarioId: 'L', estado: 'APROBADO' as const, procedenciaId: 'p', cantidad: 5 })
  const t = { productoId: 'P', loteId: 'L1', propietarioId: 'L' }
  it('primero donde ya está ese lote, después ese producto, después la primera libre de su área (nunca la de otro propietario)', () => {
    const p = base()
    expect(destinoSugerido(p, t)).toMatchObject({ codigo: 'G-1', razon: 'LIBRE' })
    p.saldos = [s('a1', 'Q', 'Z')]
    expect(destinoSugerido(p, t)).toMatchObject({ codigo: 'G-2', razon: 'LIBRE' })
    p.saldos = [s('a1', 'Q', 'Z'), s('a3', 'P', 'L0')]
    expect(destinoSugerido(p, t)).toMatchObject({ codigo: 'G-3', razon: 'MISMO_PRODUCTO' })
    p.saldos = [s('a1', 'Q', 'Z'), s('a3', 'P', 'L0'), s('a2', 'P', 'L1')]
    expect(destinoSugerido(p, t)).toMatchObject({ codigo: 'G-2', razon: 'MISMO_LOTE' })
    expect(destinoSugerido({ ...p, saldos: [s('a1', 'Q', 'Z'), s('a2', 'Q', 'Z'), s('a3', 'Q', 'Z')] }, t)).toBeUndefined()
  })
})

describe('regla 6 · firma guardada', () => {
  it('es de quien tiene la sesión: otra persona no la ve ni la aplica; se reemplaza y queda en el acta con usuario, hora y huella', async () => {
    expect(await repo.miFirma(CHARLIE)).toBeNull()
    expect(await repo.guardarMiFirma('no-es-png', CHARLIE)).toMatchObject({ ok: false })
    exito(await repo.guardarMiFirma(FIRMA_PNG_EJEMPLO, CHARLIE))
    const primera = (await repo.miFirma(CHARLIE))!
    expect(primera.imagenRef).toMatch(/^firmas\/[0-9a-f]{16}-[0-9a-f]{64}\.png$/)
    expect(await repo.miFirma(AUX)).toBeNull()                      // otra persona no la ve
    exito(await repo.guardarMiFirma(OTRA_FIRMA, CHARLIE))
    const segunda = (await repo.miFirma(CHARLIE))!
    expect(segunda.imagenHash).not.toBe(primera.imagenHash)
    expect(estadoE().firmasUsuario!.filter((f) => f.userId === CHARLIE.id)).toHaveLength(2)
    // La devolución sembrada espera la firma del Jefe de Almacén: queda SU firma guardada (la del auxiliar, que no guardó, no se usa)
    const sol = (await repo.listarSolicitudes()).find((x) => x.actaEnFirmas?.firmas.length === 2)!
    exito(await repo.firmarActa(sol.actaEnFirmas!.id, { rol: 'JEFE_ALMACEN' }, CHARLIE))
    const f = (await repo.obtenerSolicitud(sol.id))!.actas.find((a) => a.id === sol.actaEnFirmas!.id)!.firmas.find((x) => x.rol === 'JEFE_ALMACEN')!
    expect(f).toMatchObject({ nombre: 'Charlie', imagenHash: segunda.imagenHash })
    expect(f.firmadoEn).toBeTruthy(); expect(f.hash).toBeTruthy()
  })
})

describe('regla 7 · «Faltan tus firmas»', () => {
  const actas = [
    { solicitudId: 's1', solicitudNumero: 'SI-1', actaId: 'a1', actaNumero: 'I-1', generadaEn: '2026-11-20T10:00:00Z', firmas: ['TRANSPORTISTA', 'RESPONSABLE_CONTEO', 'JEFE_ALMACEN'] as const },
    { solicitudId: 's2', solicitudNumero: 'SI-2', actaId: 'a2', actaNumero: 'I-2', generadaEn: '2026-11-21T10:00:00Z', firmas: ['TRANSPORTISTA', 'RESPONSABLE_CONTEO'] as const },
    { solicitudId: 's3', solicitudNumero: 'SI-3', actaId: 'a3', actaNumero: 'I-3', generadaEn: '2026-11-19T10:00:00Z', firmas: [] as const },
  ]
  const orgs = [{ id: 'o1', numero: 'O-1', producto: 'Dapa', lote: 'L1', creadaEn: '2026-11-18T10:00:00Z' }]
  it('DT ve sus actas de recepción y las organolépticas listas para su firma, de la más antigua a la más nueva, con enlace directo', () => {
    const r = firmasPendientes(['direccion_tecnica'], actas, orgs)
    expect(r.map((x) => x.clave)).toEqual(['o-o1', 'r-a1'])
    expect(r[0].href).toBe('/calidad/o1'); expect(r[1].href).toBe('/entradas/s1#acta-recepcion')
  })
  it('el Jefe de Almacén ve solo donde le toca a él; el auxiliar, donde le toca al responsable de conteo; el transportista no es una persona', () => {
    expect(firmasPendientes(['jefe_almacen'], actas, orgs).map((x) => x.clave)).toEqual(['r-a2'])
    expect(firmasPendientes(['auxiliar'], actas, orgs)).toEqual([])
    expect(firmasPendientes(['auditoria_lectura'], actas, orgs)).toEqual([])
  })
  it('en la demo, la devolución sembrada espera al Jefe de Almacén', async () => {
    const ingresos = await repo.listarSolicitudes()
    const lista = ingresos.filter((i) => i.actaEnFirmas).map((i) => ({ solicitudId: i.id, solicitudNumero: i.numero, actaId: i.actaEnFirmas!.id, actaNumero: i.actaEnFirmas!.numero, generadaEn: i.actaEnFirmas!.generadaEn, firmas: i.actaEnFirmas!.firmas }))
    expect(firmasPendientes(['jefe_almacen'], lista, []).length).toBeGreaterThan(0)
    const cola = await repo.colaDireccionTecnica()
    expect(firmasPendientes(['direccion_tecnica'], lista, cola.organolepticas.map((o) => ({ id: o.id, numero: o.numero, producto: o.producto, lote: o.lote, creadaEn: o.creadaEn }))).some((x) => x.tipo === 'ORGANOLEPTICA')).toBe(true)
  })
})

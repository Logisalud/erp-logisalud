// Facturación desde la pre-guía en la demostración (espejo de tests/db/facturacion.test.ts): por facturar → borrador → número con candado → emitida → nota de crédito.
import { beforeEach, describe, expect, it } from 'vitest'
import { RepositorioDemo } from '@/services/demo/repositorio-demo'
import { reiniciarSimuladorNubefact } from '@/services/nubefact/simulador'
import { armarFactura, armarNotaCredito } from '@/domain/facturacion'
import type { Actor } from '@/services/repositorio'
import { imprimirYConformar } from './ayudas-orden'

const actor = (id: string, ...roles: Actor['roles']): Actor => ({ id: `demo:${id}`, nombre: `${id} (demo)`, roles })
const JT = actor('jefe_transporte', 'jefe_transporte', 'jefe_almacen'); const AUX = actor('auxiliar', 'auxiliar'); const SANDRA = actor('asistente_dt', 'asistente_dt', 'conformidad_despacho')
const FACT = actor('facturacion', 'facturacion')
const exito = <T extends { ok: boolean }>(r: T) => { expect(r, JSON.stringify(r)).toMatchObject({ ok: true }); return r as Extract<T, { ok: true }> }

let repo: RepositorioDemo
beforeEach(() => { ;(globalThis as { __wmsDemo?: unknown }).__wmsDemo = undefined; reiniciarSimuladorNubefact(); repo = new RepositorioDemo() })

async function borrador() {
  const salidas = await repo.listarSalidas()
  const s = salidas[0]
  await imprimirYConformar(repo, s.id, { jt: JT, picker: AUX, conforme: SANDRA, bultos: 1 })
  exito(await repo.crearPreGuia(s.id, 'TTT1', 'SIMULADOR'))
  const ctx = (await repo.contextoFactura(s.id, FACT))!
  const p = exito(await repo.preciosDelPedido(ctx.pedidoId!))
  const r = armarFactura({ salidaId: s.id, guia: ctx.guia!, hoy: '2026-12-11', lineasGuia: ctx.lineas, precios: p.precios, textoObservaciones: ctx.observaciones, referencial: ctx.referencial })
  if (!r.ok) throw new Error(r.errores.join('; '))
  return { salidaId: s.id, b: r.borrador }
}

describe('facturación (demo)', () => {
  it('solo Facturación y el Administrador ven lo que falta facturar', async () => {
    const { salidaId } = await borrador()
    expect((await repo.ordenesPorFacturar(FACT)).map((o) => o.salidaId)).toContain(salidaId)
    expect(await repo.ordenesPorFacturar(JT)).toEqual([])
  })

  it('borrador → emitida con número FFF1; una sola factura viva por orden; la NC no devuelve más de lo facturado', async () => {
    const { salidaId, b } = await borrador()
    const { id } = exito(await repo.crearFactura(b, FACT))
    expect(await repo.crearFactura(b, FACT)).toMatchObject({ ok: false })
    expect((await repo.ordenesPorFacturar(FACT)).map((o) => o.salidaId)).not.toContain(salidaId)
    const n = exito(await repo.reservarNumeroComprobante(id, 'SIMULADOR', FACT))
    expect(n.serie).toBe('FFF1')
    exito(await repo.registrarEmisionComprobante(id, { aceptada: true }, FACT))
    const f = (await repo.comprobante(id, FACT))!
    expect(f).toMatchObject({ estado: 'EMITIDO', numeroCompleto: `FFF1-${n.numero}` })

    const nc = armarNotaCredito({ factura: f, notasPrevias: [], motivo: '06', cantidades: {}, sustento: 'Devolución total' })
    if (!nc.ok) throw new Error(nc.errores.join('; '))
    exito(await repo.crearNotaCredito(id, '06', 'PRODUCTO_DANADO', 'Devolución total', nc.lineas, nc.totales, FACT))
    expect(await repo.crearNotaCredito(id, '06', 'PRODUCTO_DANADO', 'Otra vez', nc.lineas, nc.totales, FACT)).toMatchObject({ ok: false })
  })

  it('un rechazo devuelve el número; descartar pide motivo', async () => {
    const { b } = await borrador()
    const { id } = exito(await repo.crearFactura(b, FACT))
    const n = exito(await repo.reservarNumeroComprobante(id, 'SIMULADOR', FACT))
    exito(await repo.devolverNumeroComprobante(id, 'RUC no habido', FACT))
    expect(await repo.comprobante(id, FACT)).toMatchObject({ estado: 'BORRADOR', error: 'RUC no habido' })
    expect(exito(await repo.reservarNumeroComprobante(id, 'SIMULADOR', FACT)).numero).toBe(n.numero)
    exito(await repo.devolverNumeroComprobante(id, 'otra vez', FACT))
    expect(await repo.descartarComprobante(id, '', FACT)).toMatchObject({ ok: false })
    exito(await repo.descartarComprobante(id, 'Razón social equivocada', FACT))
  })
})

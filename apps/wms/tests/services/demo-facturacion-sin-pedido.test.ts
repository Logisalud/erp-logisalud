// 0090 en la demostración (espejo de tests/db/facturacion.test.ts): «Nueva factura» sin orden y «Nueva nota de crédito» de una factura externa.
import { beforeEach, describe, expect, it } from 'vitest'
import { RepositorioDemo } from '@/services/demo/repositorio-demo'
import { reiniciarSimuladorNubefact } from '@/services/nubefact/simulador'
import { armarComprobanteManual, type DatosComprobanteManual } from '@/domain/facturacion'
import { hoyEnLima } from '@/domain/fechas'
import type { Actor } from '@/services/repositorio'

const FACT: Actor = { id: 'demo:facturacion', nombre: 'Facturación (demo)', roles: ['facturacion'] }
const JT: Actor = { id: 'demo:jt', nombre: 'JT (demo)', roles: ['jefe_transporte'] }
let repo: RepositorioDemo
beforeEach(() => { ;(globalThis as { __wmsDemo?: unknown }).__wmsDemo = undefined; reiniciarSimuladorNubefact(); repo = new RepositorioDemo() })

const base = (extra: Partial<DatosComprobanteManual> = {}): DatosComprobanteManual => ({
  tipo: 'FACTURA', cliente: { nombre: 'BOTICA SALUD TOTAL SAC', documento: '20512345671', direccion: 'AV. GIRALDEZ 480' }, vendedorCodigo: 'CRP1001', diasCredito: 30, fechaEmision: hoyEnLima(),
  lineas: [{ productoCodigo: 'DHP101', descripcion: 'GUANTES', unidad: 'BX', cantidad: 2, precioUnitario: 11.8, afectacion: 'GRAVADO', tasaIgv: 18 }], ...extra,
})
const armar = (d: DatosComprobanteManual) => { const r = armarComprobanteManual(d, { hoy: hoyEnLima(), textoObservaciones: 'Cuentas', referencial: 0.1 }); if (!r.ok) throw new Error(r.errores.join('; ')); return r.comprobante }

describe('factura y nota de crédito sin pedido (demo)', () => {
  it('la factura sin orden va a FFF1, marcada «sin pedido», y se emite', async () => {
    const stock = JSON.stringify((globalThis as { __wmsDemo?: { movimientos?: unknown } }).__wmsDemo?.movimientos ?? null)
    expect(await repo.crearComprobanteManual(armar(base()), JT)).toMatchObject({ ok: false })
    const r = await repo.crearComprobanteManual(armar(base()), FACT)
    if (!r.ok) throw new Error(r.mensaje)
    const c = (await repo.comprobante(r.id, FACT))!
    expect(c).toMatchObject({ tipo: 'FACTURA', serie: 'FFF1', sinPedido: true, formaPago: 'CREDITO', diasCredito: 30, observaciones: 'COD RP: CRP1001\nCuentas' })
    expect(c.salidaId).toBeUndefined()
    expect(await repo.reservarNumeroComprobante(r.id, 'SIMULADOR', FACT)).toMatchObject({ ok: true, serie: 'FFF1' })
    expect(JSON.stringify((globalThis as { __wmsDemo?: { movimientos?: unknown } }).__wmsDemo?.movimientos ?? null)).toBe(stock)
  })

  it('la nota de crédito externa va a FC01, cita la factura y no necesita una factura del WMS para emitirse', async () => {
    const d = base({ tipo: 'NOTA_CREDITO', referencia: { numero: 'f001-00012', fecha: '2026-12-01' }, motivo: '07', causa: 'ERROR_PRECIO', detalle: 'precio de lista viejo' })
    const r = await repo.crearComprobanteManual(armar(d), FACT)
    if (!r.ok) throw new Error(r.mensaje)
    const c = (await repo.comprobante(r.id, FACT))!
    expect(c).toMatchObject({ tipo: 'NOTA_CREDITO', serie: 'FC01', referenciaNumero: 'F001-12', referenciaFecha: '2026-12-01', causa: 'ERROR_PRECIO', sustento: 'Error de precio o descuento: precio de lista viejo', formaPago: 'CONTADO' })
    expect(await repo.reservarNumeroComprobante(r.id, 'SIMULADOR', FACT)).toMatchObject({ ok: true, serie: 'FC01' })
  })

  it('si la factura está en el WMS, la nota se hace desde esa factura', async () => {
    const f = await repo.crearComprobanteManual(armar(base()), FACT)
    if (!f.ok) throw new Error(f.mensaje)
    const n = await repo.reservarNumeroComprobante(f.id, 'SIMULADOR', FACT)
    if (!n.ok) throw new Error(n.mensaje)
    const d = base({ tipo: 'NOTA_CREDITO', referencia: { numero: `FFF1-${n.numero}`, fecha: '2026-12-01' }, motivo: '01', causa: 'DUPLICADO' })
    const r = await repo.crearComprobanteManual(armar(d), FACT)
    expect(r).toMatchObject({ ok: false })
    expect(!r.ok && r.mensaje).toMatch(/está en el WMS/)
  })
})

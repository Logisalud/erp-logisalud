// 0071 en la demostración (espejo de tests/db/organoleptica-y-ficha.test.ts): el acta de Sandra queda «Lista para firma de DT» sin firma; Katia decide el destino al
// firmar; aprobar exige solo el registro sanitario (se completa ahí mismo); la ficha pide motivo solo al corregir; el nombre lo cambian solo Katia y Sandra, con historial.
import { beforeEach, describe, expect, it } from 'vitest'
import { RepositorioDemo } from '@/services/demo/repositorio-demo'
import { checklistConforme } from '@/services/demo/entradas-demo'
import type { Actor } from '@/services/repositorio'

const actor = (rol: Actor['roles'][number], nombre: string = rol): Actor => ({ id: `demo:${rol}`, nombre, roles: [rol] })
const KATIA = actor('direccion_tecnica', 'Katia'); const SANDRA = actor('asistente_dt', 'Sandra'); const ADMIN = actor('admin_wms', 'Sebastián'); const CHARLIE = actor('jefe_almacen', 'Charlie')
const exito = <T extends { ok: boolean }>(r: T) => { expect(r, JSON.stringify(r)).toMatchObject({ ok: true }); return r }

let repo: RepositorioDemo
beforeEach(() => { ;(globalThis as { __wmsDemo?: unknown }).__wmsDemo = undefined; repo = new RepositorioDemo() })
const llenado = { certAnalisis: true, checklist: checklistConforme(), destinoSugerido: 'DEVOLUCION' as const, conclusion: 'CONFORME' as const }

describe('regla 8 · Sandra: Borrador → Lista para firma de DT, sin firmar; Katia decide el destino', () => {
  it('Sandra guarda el borrador y la deja lista; no puede firmar; Katia cambia el destino al firmar', async () => {
    const bor = (await repo.colaDireccionTecnica()).borradores[0]
    exito(await repo.guardarOrganoleptica(bor.id, { observacion: 'A medias' }, false, SANDRA))
    expect((await repo.obtenerOrganoleptica(bor.id))!.estado).toBe('BORRADOR')
    exito(await repo.guardarOrganoleptica(bor.id, { ...llenado, guiaDam: 'DAM 118-2026-10-1' }, true, SANDRA))
    const lista = (await repo.obtenerOrganoleptica(bor.id))!
    expect(lista.estado).toBe('PENDIENTE_DT'); expect(lista.decididoPor).toBeUndefined(); expect(lista.decision).toBeUndefined()
    expect(lista.guiaDam).toBe('DAM 118-2026-10-1')
    expect(await repo.firmarOrganoleptica(bor.id, 'DEVOLUCION', undefined, SANDRA)).toMatchObject({ ok: false, mensaje: expect.stringMatching(/Solo Dirección Técnica/) })
    exito(await repo.firmarOrganoleptica(bor.id, 'APROBADO', undefined, KATIA))
    const firmada = (await repo.obtenerOrganoleptica(bor.id))!
    expect(firmada).toMatchObject({ estado: 'FIRMADA', decision: 'APROBADO', destinoFinal: 'APROBADO', datos: { destinoSugerido: 'DEVOLUCION' } })
  })
  it('la vista trae la OC, la guía del proveedor y el proveedor (no «Propietario»)', async () => {
    const o = (await repo.colaDireccionTecnica()).organolepticas.find((x) => x.ingresoTipo === 'COMPRA_LOCAL')!
    expect(o.ocCodigo).toMatch(/^OC-/)
    expect(o.proveedor).toBeTruthy()
    expect(o.proveedor).not.toMatch(/LOGISSA/i)
  })
})

describe('regla 11 · aprobar sin registro sanitario se bloquea; se completa en el acta y se aprueba', () => {
  it('Katia completa el registro sin motivo (estaba vacío) y firma', async () => {
    const o = (await repo.colaDireccionTecnica()).organolepticas.find((x) => x.producto.includes('Atorvastatina'))!
    const p = (await repo.panorama()).productos.find((x) => x.id === o.productoId)!
    // dejamos el registro vacío (como un producto recién creado en Compras)
    ;(globalThis as unknown as { __wmsDemo: { panorama: { productos: typeof p[] } } }).__wmsDemo.panorama.productos.find((x) => x.id === p.id)!.reg = { productoId: p.id, creadoPor: 'x', estadoValidacion: 'VALIDADO' }
    expect((await repo.obtenerOrganoleptica(o.id))!.faltanFicha).toEqual(['Registro sanitario', 'Vencimiento del registro'])
    expect(await repo.firmarOrganoleptica(o.id, 'APROBADO', undefined, KATIA)).toMatchObject({ ok: false, mensaje: expect.stringMatching(/pendiente de Dirección Técnica/) })
    exito(await repo.editarRegulatorio(p.id, { registroSanitario: 'EG-77', rsVence: '31/12/2030' }, '', KATIA))
    expect((await repo.obtenerOrganoleptica(o.id))!.faltanFicha).toEqual([])
    exito(await repo.firmarOrganoleptica(o.id, 'APROBADO', undefined, KATIA))
  })
})

describe('regla 11 · la ficha: motivo solo al corregir; parámetro de campos', () => {
  it('completar sin motivo, corregir con motivo', async () => {
    const p = (await repo.panorama()).productos.find((x) => x.reg?.registroSanitario)!
    expect(await repo.editarRegulatorio(p.id, { registroSanitario: 'EG-OTRO' }, '', SANDRA)).toMatchObject({ ok: false, errores: { motivo: expect.stringMatching(/motivo corto/) } })
    exito(await repo.editarRegulatorio(p.id, { registroSanitario: 'EG-OTRO' }, 'Error de tipeo', SANDRA))
    const h = await repo.historialRegulatorio(p.id)
    expect(h[0]).toMatchObject({ campo: 'registro_sanitario', despues: 'EG-OTRO', motivo: 'Error de tipeo' })
  })
  it('Dirección Técnica o el Administrador cambian los campos que bloquean; el registro va siempre', async () => {
    expect(await repo.cambiarCamposFichaObligatorios(['fabricante'], SANDRA)).toMatchObject({ ok: false })
    exito(await repo.cambiarCamposFichaObligatorios(['fabricante'], ADMIN))
    expect((await repo.panorama()).camposFichaObligatorios).toEqual(['registro_sanitario', 'rs_vence', 'fabricante'])
  })
})

describe('regla 10 · el nombre del producto: solo Katia y Sandra, con motivo e historial', () => {
  it('cambia solo el nombre y queda en el historial; se puede volver al anterior', async () => {
    const p = (await repo.panorama()).productos[0]
    for (const a of [ADMIN, CHARLIE]) expect(await repo.renombrarProducto(p.id, 'Otro', 'x', a)).toMatchObject({ ok: false })
    expect(await repo.renombrarProducto(p.id, 'Otro', ' ', KATIA)).toMatchObject({ ok: false, errores: { motivo: expect.any(String) } })
    exito(await repo.renombrarProducto(p.id, 'Nombre corregido', 'Como figura en el registro', KATIA))
    const d = (await repo.panorama()).productos.find((x) => x.id === p.id)!
    expect(d).toMatchObject({ descripcion: 'Nombre corregido', codigo: p.codigo, presentacion: p.presentacion, principioActivo: p.principioActivo })
    expect((await repo.historialNombre(p.id))[0]).toMatchObject({ anterior: p.descripcion, nuevo: 'Nombre corregido', usuario: 'Katia', motivo: 'Como figura en el registro' })
    exito(await repo.renombrarProducto(p.id, p.descripcion, 'Volver al anterior', SANDRA))
    expect((await repo.panorama()).productos.find((x) => x.id === p.id)!.descripcion).toBe(p.descripcion)
    expect(await repo.historialNombre(p.id)).toHaveLength(2)
  })
})

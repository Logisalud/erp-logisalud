// 0091 (Gerencia, 16-dic-2026): «NO APLICA» en el registro sanitario = el producto no lleva registro. No pide vencimiento y no bloquea aprobar sus lotes;
// un registro de verdad sin vencimiento sigue bloqueando.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type BaseDePrueba, SQL, crearBaseDePrueba, falla } from './helpers'
import { ayudasDeIngreso } from './ingreso-ayudas'

describe.each([['ventana del piloto', false], ['con la 0008 al final (go-live)', true]] as const)('0091 · %s', (_n, con0008) => {
let base: BaseDePrueba
beforeAll(async () => {
  base = await crearBaseDePrueba({ piloto: true, con0008 })
  await base.admin.query(SQL.m0091())   // re-ejecutable
}, 180_000)
afterAll(async () => { await base?.cerrar() })
const P = () => base.personas
const completo = async (id: string) => (await base.admin.query('select wms.producto_completo($1) c', [id])).rows[0].c as boolean
const editar = (quien: string, id: string, datos: object, motivo = 'Gerencia: no lleva registro') =>
  base.como(quien, (c) => c.query('select wms.editar_regulatorio($1, $2::jsonb, $3) n', [id, JSON.stringify(datos), motivo]))

describe('0091 · registro sanitario «NO APLICA»', () => {
  it('Dirección Técnica guarda «no aplica» sin vencimiento, la ficha queda completa y el lote se aprueba', async () => {
    const id = base.productos.dapa
    await base.admin.query('update wms.producto_regulatorio set rs_vence = null where producto_id = $1', [id])
    expect(await completo(id)).toBe(false)
    expect((await falla(editar(P().katia.id, id, { registro_sanitario: 'EG-77' }))).message).toMatch(/Falta el vencimiento del registro sanitario/)
    await editar(P().katia.id, id, { registro_sanitario: ' no  aplica ' })
    expect(await completo(id)).toBe(true)
    const a = ayudasDeIngreso(base)
    const x = await a.compra({ producto: id, cantidad: 2, lote: 'L-NOAPLICA' })
    await a.llenar(x.org)
    await a.decidir(x.org, 'APROBADO')
    expect((await a.saldosDe(x.ing)).some((s) => s.estado === 'APROBADO')).toBe(true)
  })

  it('con un registro de verdad y sin vencimiento el lote no se aprueba', async () => {
    const id = base.productos.dapa
    await base.admin.query(`update wms.producto_regulatorio set registro_sanitario = 'EG-78', rs_vence = null where producto_id = $1`, [id])
    expect(await completo(id)).toBe(false)
    const a = ayudasDeIngreso(base)
    const x = await a.compra({ producto: id, cantidad: 2, lote: 'L-CONRS' })
    await a.llenar(x.org)
    expect((await falla(a.decidir(x.org, 'APROBADO'))).message).toMatch(/pendiente de Dirección Técnica|registro sanitario/)
  })
})
})

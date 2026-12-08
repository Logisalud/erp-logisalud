// 0081 · Corregir la fecha y la hora de un acta ya firmada sin tocar lo firmado: cada corrección es una fila aparte, con el valor anterior y el motivo.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type BaseDePrueba, crearBaseDePrueba, falla } from './helpers'
import { ayudasDeIngreso } from './ingreso-ayudas'

let base: BaseDePrueba
beforeAll(async () => { base = await crearBaseDePrueba({ piloto: true }) }, 180_000)
afterAll(async () => { await base?.cerrar() })
const P = () => base.personas
const ajustar = (quien: string, tipo: string, acta: string, campo: string, valor: string, motivo = 'Se firmó en papel antes') =>
  base.como(quien, async (c) => (await c.query('select wms.ajustar_fecha_acta($1, $2, $3, $4::timestamptz, $5) id', [tipo, acta, campo, valor, motivo])).rows[0].id as string)
const hace = (horas: number) => new Date(Date.now() - horas * 3_600_000).toISOString()

describe('corrección de fecha y hora de las actas (0081)', () => {
  it('el Jefe de Almacén corrige la fecha del acta, las horas y su firma; DT, solo su firma; se guarda el valor anterior', async () => {
    const a = ayudasDeIngreso(base)
    const x = await a.compra({ producto: base.productos.dapa, cantidad: 4, lote: 'L-AJ-1' })
    const firmaJefe = (await base.admin.query(`select firmado_en from wms.acta_firmas where acta_tipo = 'RECEPCION' and acta_id = $1 and rol_firma = 'JEFE_ALMACEN'`, [x.acta])).rows[0].firmado_en as Date
    for (const campo of ['FECHA_ACTA', 'HORA_INICIO', 'HORA_FIN', 'FIRMA_JEFE_ALMACEN']) await ajustar(P().charlie.id, 'RECEPCION', x.acta, campo, hace(30))
    await ajustar(P().katia.id, 'RECEPCION', x.acta, 'FIRMA_DIRECCION_TECNICA', hace(29))
    expect((await falla(ajustar(P().katia.id, 'RECEPCION', x.acta, 'FECHA_ACTA', hace(5)))).code).toBe('42501')
    expect((await falla(ajustar(P().charlie.id, 'RECEPCION', x.acta, 'FIRMA_DIRECCION_TECNICA', hace(5)))).code).toBe('42501')
    expect((await falla(ajustar(P().sandra.id, 'RECEPCION', x.acta, 'HORA_FIN', hace(5)))).code).toBe('42501')
    const filas = (await base.admin.query(`select campo, anterior from wms.actas_ajustes_fecha where acta_id = $1 order by creado_en`, [x.acta])).rows
    expect(filas.map((f) => f.campo)).toEqual(['FECHA_ACTA', 'HORA_INICIO', 'HORA_FIN', 'FIRMA_JEFE_ALMACEN', 'FIRMA_DIRECCION_TECNICA'])
    expect(new Date(filas[3].anterior).getTime()).toBe(new Date(firmaJefe).getTime())
    // una segunda corrección guarda como «anterior» la primera
    const v1 = hace(30)
    await ajustar(P().charlie.id, 'RECEPCION', x.acta, 'HORA_FIN', v1)
    await ajustar(P().charlie.id, 'RECEPCION', x.acta, 'HORA_FIN', hace(28))
    const ult = (await base.admin.query(`select anterior from wms.actas_ajustes_fecha where acta_id = $1 and campo = 'HORA_FIN' order by creado_en desc limit 1`, [x.acta])).rows[0]
    expect(new Date(ult.anterior).toISOString()).toBe(v1)
    // lo firmado no cambia y las correcciones no se borran
    expect((await falla(base.admin.query('delete from wms.actas_ajustes_fecha where acta_id = $1', [x.acta])))).toBeTruthy()
  })

  it('pide motivo, no acepta fechas futuras ni campos que no van en el acta', async () => {
    const a = ayudasDeIngreso(base)
    const x = await a.compra({ producto: base.productos.dapa, cantidad: 2, lote: 'L-AJ-2' })
    expect((await falla(ajustar(P().charlie.id, 'RECEPCION', x.acta, 'HORA_FIN', hace(2), 'ok'))).message).toMatch(/por qué se corrige/)
    expect((await falla(ajustar(P().charlie.id, 'RECEPCION', x.acta, 'HORA_FIN', new Date(Date.now() + 86_400_000).toISOString()))).message).toMatch(/futuras/)
    expect((await falla(ajustar(P().charlie.id, 'ORGANOLEPTICA', x.org, 'FECHA_ACTA', hace(2)))).message).toMatch(/no se corrige en esta acta/)
  })

  it('DT corrige la fecha y hora de su firma en el acta organoléptica, solo cuando ya la firmó', async () => {
    const a = ayudasDeIngreso(base)
    const x = await a.compra({ producto: base.productos.dapa, cantidad: 3, lote: 'L-AJ-3' })
    expect((await falla(ajustar(P().katia.id, 'ORGANOLEPTICA', x.org, 'FIRMA_DIRECCION_TECNICA', hace(2)))).message).toMatch(/todavía no está firmada/)
    await base.como(P().sandra.id, (c) => c.query('select wms.guardar_acta_organoleptica($1, $2::jsonb, true)', [x.org, JSON.stringify({ cert_analisis: true, checklist: { embalaje_cerrado: 'C' }, destino_sugerido: 'DEVOLUCION', conclusion: 'CONFORME' })]))
    await base.como(P().katia.id, (c) => c.query(`select wms.firmar_acta_organoleptica($1, 'DEVOLUCION')`, [x.org]))
    await ajustar(P().katia.id, 'ORGANOLEPTICA', x.org, 'FIRMA_DIRECCION_TECNICA', hace(3))
    expect((await falla(ajustar(P().charlie.id, 'ORGANOLEPTICA', x.org, 'FIRMA_DIRECCION_TECNICA', hace(3)))).code).toBe('42501')
    expect((await base.admin.query(`select count(*)::int n from wms.audit_events where evento = 'ajuste_fecha_acta' and entidad_id = $1`, [x.org])).rows[0].n).toBe(1)
  })
})

// 0094: el registro sanitario avisa pero no frena, la carga inicial acepta Devoluciones y los colores del stock solo los ve quien tiene acceso.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { crearBaseDePrueba, falla, idPropietario, SQL, type BaseDePrueba } from './helpers'

let b: BaseDePrueba
let aprob: string, devol: string
const P = () => b.personas
const uno = async (sql: string, v: unknown[] = []) => (await b.admin.query(sql, v)).rows[0]
const f = (x: Record<string, unknown>) => ({ producto: 'T-DAPA', lote: 'C-1', vence: '2029-05-31', propietario: 'LOGISSA', posicion: aprob, estado: 'APROBADO', cantidad: 5, ...x })
const validar = (filas: object[]) => b.como(P().katia.id, async (c) => (await c.query('select * from wms.validar_carga_inicial($1::jsonb)', [JSON.stringify(filas)])).rows)
const cargar = (filas: object[]) => b.como(P().katia.id, async (c) => {
  const j = JSON.stringify(filas)
  await c.query(`select wms.registrar_informe_carga($1::jsonb, 'LISTA')`, [j])
  const id = (await c.query('select wms.crear_carga_ensayo($1::jsonb, null) id', [j])).rows[0].id
  await c.query('select wms.confirmar_carga_inicial($1)', [id])
})
const bloquea = (v: 'si' | 'no') => b.admin.query(`update wms.parametros set valor = $1 where clave = 'registro_sanitario_bloquea'`, [v])
const loteId = async (l: string) => (await uno('select id from wms.lotes where codigo = $1', [l])).id as string
const acceso = (id: string) => b.como(id, async (c) => (await c.query('select wms.acceso_colores_stock() a')).rows[0].a)
const visibles = (id: string) => b.como(id, async (c) => (await c.query('select color from wms.stock_colores')).rows.map((r) => r.color))
const marcar = (id: string, l: string, color: string | null, estado = 'APROBADO') => b.como(id, (c) => c.query('select wms.marcar_color_stock($1, $2, $3)', [l, estado, color]))

beforeAll(async () => {
  b = await crearBaseDePrueba()
  const log = await idPropietario(b.admin, 'LOGISSA')
  const pos = async (a: string) => (await uno(`select codigo from wms.posiciones p where tipo_area = $1 and activa and wms.posicion_acepta(id, $2, current_date) order by codigo limit 1`, [a, log])).codigo
  aprob = await pos('APROBADOS'); devol = await pos('DEVOLUCIONES')
  await b.admin.query(`insert into catalogo.productos (codigo, descripcion, unidad_medida) values ('T-SINRS', 'Sin RS (prueba)', 'CAJA')`)
}, 120_000)
afterAll(async () => { await b?.cerrar() })

describe('el registro sanitario avisa pero no frena', () => {
  it('la migración lo deja en «no» y se puede volver a aplicar sin pisar lo que se haya elegido', async () => {
    await b.admin.query(`delete from wms.parametros where clave = 'registro_sanitario_bloquea'`)
    await b.admin.query(await SQL.m0094())
    expect((await uno(`select valor from wms.parametros where clave = 'registro_sanitario_bloquea'`)).valor).toBe('no')
    const cuerpos = async () => (await b.admin.query(`select md5(string_agg(pg_get_functiondef(p.oid), '' order by p.oid)) h from pg_proc p where p.pronamespace = 'wms'::regnamespace and p.prokind = 'f'`)).rows[0].h
    const antes = await cuerpos()
    await bloquea('si'); await b.admin.query(await SQL.m0094())
    expect(await cuerpos()).toBe(antes)   // repetirla no vuelve a parchar nada
    expect((await uno(`select valor from wms.parametros where clave = 'registro_sanitario_bloquea'`)).valor).toBe('si')
  })

  it('con el freno puesto, sin registro o vencido no entra; con «no», entra Aprobado', async () => {
    const filas = [f({ producto: 'T-SINRS', lote: 'R-1' }), f({ producto: 'T-LIZI', lote: 'R-2' })]
    await bloquea('si')
    expect((await validar(filas)).map((x) => x.fila)).toEqual([1, 2])
    await bloquea('no')
    expect(await validar(filas)).toEqual([])
    await cargar(filas)
    expect((await uno(`select sum(s.cantidad)::int n from wms.saldos s join wms.lotes l on l.id = s.lote_id where l.codigo in ('R-1','R-2') and s.estado = 'APROBADO'`)).n).toBe(10)
  })

  it('un producto por validar tampoco frena, pero los demás datos obligatorios de la ficha sí', async () => {
    await b.admin.query(`update wms.producto_regulatorio set por_validar = true where producto_id = $1`, [b.productos.dapa])
    await cargar([f({ lote: 'R-3' })])
    await b.admin.query(`update wms.parametros set valor = 'registro_sanitario,rs_vence,concentracion' where clave = 'ficha_campos_obligatorios'`)
    expect((await falla(cargar([f({ producto: 'T-SINRS', lote: 'R-4' })]))).message).toMatch(/faltan sus datos regulatorios/)
    await b.admin.query(`update wms.parametros set valor = 'registro_sanitario,rs_vence' where clave = 'ficha_campos_obligatorios'`)
  })
})

describe('la carga inicial acepta Devoluciones', () => {
  it('entra a su zona, en su estado, y no a otra', async () => {
    expect((await validar([f({ lote: 'D-0', estado: 'DEVOLUCIONES' })]))[0].error).toMatch(/no admite unidades en estado DEVOLUCIONES/)
    await cargar([f({ lote: 'D-1', estado: 'DEVOLUCIONES', posicion: devol })])
    const s = await uno(`select s.estado, s.cantidad, p.codigo from wms.saldos s join wms.lotes l on l.id = s.lote_id join wms.posiciones p on p.id = s.posicion_id where l.codigo = 'D-1'`)
    expect(s).toMatchObject({ estado: 'DEVOLUCIONES', cantidad: 5, codigo: devol })
    expect((await b.admin.query('select * from wms.verificar_saldos()')).rows).toEqual([])
  })
})

describe('los colores del stock', () => {
  it('nadie los ve por su rol: hace falta estar en la lista (el Administrador siempre puede)', async () => {
    const l = await loteId('R-1')
    await marcar(P().admin.id, l, 'AMARILLO')
    expect(await acceso(P().admin.id)).toBe('CAMBIAR')
    for (const p of [P().katia, P().charlie, P().sandra, P().sinRol]) { expect(await acceso(p.id)).toBe('NO'); expect(await visibles(p.id)).toEqual([]) }
    await b.admin.query('insert into wms.stock_colores_acceso (user_id, puede_cambiar) values ($1, false), ($2, true)', [P().katia.id, P().charlie.id])
    expect(await acceso(P().katia.id)).toBe('VER'); expect(await visibles(P().katia.id)).toEqual(['AMARILLO'])
    expect((await falla(marcar(P().katia.id, l, 'ROJO'))).code).toBe('42501')
    expect((await falla(b.como(P().katia.id, (c) => c.query('select * from wms.stock_colores_acceso')))).code).toBe('42501')
    expect((await falla(b.como(P().charlie.id, (c) => c.query(`update wms.stock_colores set color = 'ROJO'`)))).code).toBe('42501')
  })

  it('quien puede cambia y quita el color; queda en la auditoría y el stock no se mueve', async () => {
    const l = await loteId('R-1')
    await marcar(P().charlie.id, l, 'rojo'); expect(await visibles(P().katia.id)).toEqual(['ROJO'])
    await marcar(P().charlie.id, l, null); expect(await visibles(P().katia.id)).toEqual([])
    expect((await uno(`select count(*)::int n from wms.audit_events where evento = 'color_stock_cambiado'`)).n).toBe(3)
    expect((await uno('select sum(cantidad)::int n from wms.saldos where lote_id = $1', [l])).n).toBe(5)
    expect((await falla(marcar(P().charlie.id, l, 'FUCSIA'))).message).toMatch(/no está en la lista/)
    expect((await falla(marcar(P().charlie.id, l, 'ROJO', 'CUARENTENA'))).message).toMatch(/ya no tiene stock/)
  })
})

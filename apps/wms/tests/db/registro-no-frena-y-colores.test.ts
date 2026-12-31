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

describe('aprobar el stock de la carga inicial', () => {
  const posId = async (c: string) => (await uno('select id from wms.posiciones where codigo = $1', [c])).id as string
  const aprobar = async (quien: string, lote: string, desde: string, estado: string, cantidad: number, hasta = aprob) => {
    const v = [await loteId(lote), await posId(desde), estado, await posId(hasta), cantidad]
    return b.como(quien, (c) => c.query('select wms.aprobar_stock_de_carga($1, $2, $3, $4, $5)', v))
  }
  const lista = (quien: string) => b.como(quien, async (c) => (await c.query('select lote, estado, cantidad from wms.stock_de_carga_por_aprobar()')).rows)
  let cuar: string
  beforeAll(async () => {
    cuar = (await uno(`select codigo from wms.posiciones where tipo_area = 'CUARENTENA' and activa order by codigo limit 1`)).codigo
    await cargar([f({ lote: 'A-1', estado: 'CUARENTENA', posicion: cuar }), f({ lote: 'A-2', estado: 'CUARENTENA', posicion: cuar }), f({ lote: 'A-3', vence: '2020-01-31', estado: 'CUARENTENA', posicion: cuar })])
  })

  it('Katia aprueba una parte de una Devolución y el resto sigue esperando; el libro cuadra', async () => {
    await aprobar(P().katia.id, 'D-1', devol, 'DEVOLUCIONES', 2)
    const s = (await b.admin.query(`select s.estado, p.codigo pos, s.cantidad from wms.saldos s join wms.lotes l on l.id = s.lote_id join wms.posiciones p on p.id = s.posicion_id where l.codigo = 'D-1' and s.cantidad > 0 order by s.estado`)).rows
    expect(s).toEqual([{ estado: 'APROBADO', pos: aprob, cantidad: 2 }, { estado: 'DEVOLUCIONES', pos: devol, cantidad: 3 }])
    expect((await b.admin.query('select * from wms.verificar_saldos()')).rows).toEqual([])
    expect(await lista(P().katia.id)).toContainEqual({ lote: 'D-1', estado: 'DEVOLUCIONES', cantidad: 3 })
  })

  it('Charlie (Jefe de Almacén) también, solo hasta la fecha del parámetro; los demás no', async () => {
    await b.admin.query(`update wms.parametros set valor = '2999-12-31' where clave = 'carga_inicial_almacen_aprueba_hasta'`)
    await aprobar(P().charlie.id, 'A-1', cuar, 'CUARENTENA', 5)
    for (const p of [P().sandra, P().aux, P().sinRol]) { expect((await falla(aprobar(p.id, 'A-2', cuar, 'CUARENTENA', 5))).code).toBe('42501'); expect(await lista(p.id)).toEqual([]) }
    for (const v of ['2020-01-01', 'cualquiera']) {
      await b.admin.query(`update wms.parametros set valor = $1 where clave = 'carga_inicial_almacen_aprueba_hasta'`, [v])
      expect((await falla(aprobar(P().charlie.id, 'A-2', cuar, 'CUARENTENA', 5))).code).toBe('42501')
    }
    expect((await uno(`select aprobado_por from wms.carga_aprobaciones a join wms.lotes l on l.id = a.lote_id where l.codigo = 'A-1'`)).aprobado_por).toBe(P().charlie.id)
  })

  it('no abre otra puerta: Charlie sigue sin poder cambiar estados por su cuenta', async () => {
    await b.admin.query(`update wms.parametros set valor = '2999-12-31' where clave = 'carga_inicial_almacen_aprueba_hasta'`)
    const id = (await uno('select id from wms.carga_aprobaciones limit 1')).id
    const l = await uno(`select l.id, l.producto_id, l.propietario_id, s.procedencia_id, s.posicion_id from wms.lotes l join wms.saldos s on s.lote_id = l.id where l.codigo = 'A-2'`)
    const p = (estado: string, delta: number) => ({ posicion_id: l.posicion_id, producto_id: l.producto_id, lote_id: l.id, propietario_id: l.propietario_id, procedencia_id: l.procedencia_id, origen: 'CARGA_INICIAL', estado, delta })
    expect((await falla(b.como(P().charlie.id, async (c) => {
      await c.query(`select set_config('wms.aprobacion_carga_ctx', $1, true)`, [id])
      await c.query(`select wms.postear_movimiento('CAMBIO_ESTADO', 'x', $1::jsonb, 'x', 'x', 'x', 'x')`, [JSON.stringify([p('CUARENTENA', -5), p('APROBADO', 5)])])
    }))).code).toBe('42501')
  })

  it('explica por qué no: más unidades de las que hay, lote vencido o rack que no es de Aprobados', async () => {
    expect((await falla(aprobar(P().katia.id, 'A-2', cuar, 'CUARENTENA', 6))).message).toMatch(/quedan 5 disponibles/)
    expect((await falla(aprobar(P().katia.id, 'A-3', cuar, 'CUARENTENA', 5))).message).toMatch(/está vencido/)
    expect((await falla(aprobar(P().katia.id, 'A-2', cuar, 'CUARENTENA', 5, devol))).message).toMatch(/rack de Aprobados/)
  })
})

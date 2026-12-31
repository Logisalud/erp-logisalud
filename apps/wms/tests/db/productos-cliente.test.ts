// 0095: los productos de los clientes de almacenamiento se registran en el WMS, también en modo piloto; los del dueño del almacén, nunca.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { crearBaseDePrueba, falla, type BaseDePrueba } from './helpers'

let b: BaseDePrueba; let cliente: string; let dueno: string; let prov: string
const uno = async (sql: string, v: unknown[] = []) => (await b.admin.query(sql, v)).rows[0]
const crear = (quien: string, prop: string, filas: object[]) => b.como(quien, async (c) => (await c.query('select wms.crear_productos_cliente($1, $2::jsonb) n', [prop, JSON.stringify(filas)])).rows[0].n)
beforeAll(async () => {
  b = await crearBaseDePrueba({ piloto: true })
  await b.admin.query(`alter table catalogo.productos add constraint productos_proveedor_obligatorio check (proveedor_id is not null) not valid`)   // como en Compras (su 0094)
  cliente = (await uno(`select id from wms.propietarios where codigo = 'MEDIC_PHARMA_LAB'`)).id
  dueno = (await uno('select id from wms.propietarios where es_dueno_almacen')).id
  await b.admin.query(`update wms.propietarios set ruc = '20999999991', proveedor_id = null where id = $1`, [cliente])
}, 180_000)
afterAll(async () => { await b?.cerrar() })

describe('crear_productos_cliente', () => {
  it('si el cliente no está como proveedor en Compras lo dice y no crea nada', async () => {
    expect((await falla(crear(b.personas.sandra.id, cliente, [{ codigo: 'CL-1', descripcion: 'Uno' }]))).message).toMatch(/no está registrado como proveedor/)
    prov = (await uno(`insert into compras.proveedores (ruc, razon_social) values ('20999999991', 'Medic') returning id`)).id
  })
  it('Sandra y Katia registran varios: quedan con el cliente como proveedor y ligados a él', async () => {
    expect(await crear(b.personas.sandra.id, cliente, [{ codigo: 'CL-1', descripcion: 'Uno', registro_sanitario: 'EG-1', rs_vence: '2030-06-30' }, { codigo: 'CL-2', descripcion: 'Dos', registro_sanitario: 'EG-2' }])).toBe(2)
    expect(await crear(b.personas.katia.id, cliente, [{ codigo: 'CL-3', descripcion: 'Tres' }])).toBe(1)
    const r = await uno(`select p.proveedor_id, p.unidad_medida, r.estado_validacion, r.rs_vence::text vence, k.propietario_id from catalogo.productos p join wms.producto_regulatorio r on r.producto_id = p.id join wms.producto_codigos k on k.producto_id = p.id where p.codigo = 'CL-1'`)
    expect(r).toEqual({ proveedor_id: prov, unidad_medida: 'UND', estado_validacion: 'VALIDADO', vence: '2030-06-30', propietario_id: cliente })
  })
  it('todo o nada: un código que ya existe no deja la mitad del archivo adentro', async () => {
    expect((await falla(crear(b.personas.sandra.id, cliente, [{ codigo: 'CL-9', descripcion: 'Nuevo' }, { codigo: 'cl-1', descripcion: 'Repetido' }]))).message).toMatch(/Ya existe un producto con el código cl-1/)
    expect((await uno(`select count(*)::int n from catalogo.productos where codigo = 'CL-9'`)).n).toBe(0)
  })
  it('los de Logissa siguen en Compras, y nadie más los registra', async () => {
    expect((await falla(crear(b.personas.katia.id, dueno, [{ codigo: 'X', descripcion: 'X' }]))).message).toMatch(/se crean en Compras/)
    for (const p of [b.personas.charlie, b.personas.aux, b.personas.sinRol]) expect((await falla(crear(p.id, cliente, [{ codigo: 'X', descripcion: 'X' }]))).code).toBe('42501')
  })
})

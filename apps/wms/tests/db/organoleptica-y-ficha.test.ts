// 0071 · Reglas 8 a 11 de Gerencia (27-nov-2026): el acta organoléptica de Sandra llega a la firma de Katia, la ficha se completa sin trámites y el nombre del producto
// se cambia con UNA función (excepción expresa a PIL-8), con historial.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type BaseDePrueba, SQL, crearBaseDePrueba, falla } from './helpers'
import { ayudasDeIngreso } from './ingreso-ayudas'

const j = JSON.stringify
let base: BaseDePrueba
beforeAll(async () => { base = await crearBaseDePrueba({ piloto: true }) }, 180_000)
afterAll(async () => { await base?.cerrar() })
const P = () => base.personas
const llenado = { cert_analisis: true, checklist: { embalaje_cerrado: 'C' }, destino_sugerido: 'DEVOLUCION', conclusion: 'CONFORME' }

describe('regla 8 · el acta de Sandra: Borrador → Lista para firma de DT, sin firma', () => {
  it('Sandra guarda el borrador y la deja lista para la firma de DT; no la firma ni la decide', async () => {
    const a = ayudasDeIngreso(base)
    const x = await a.compra({ producto: base.productos.dapa, cantidad: 4, lote: 'L-ORG-1' })
    await base.como(P().sandra.id, (c) => c.query('select wms.guardar_acta_organoleptica($1, $2::jsonb, false)', [x.org, j({ observacion: 'A medio llenar' })]))
    expect((await a.acta(x.org)).estado).toBe('BORRADOR')
    await base.como(P().sandra.id, (c) => c.query('select wms.guardar_acta_organoleptica($1, $2::jsonb, true)', [x.org, j(llenado)]))
    const o = await a.acta(x.org)
    expect(o.estado).toBe('PENDIENTE_DT')
    expect(o.decidido_por).toBeNull()
    expect(o.hash_contenido).toBeNull()
    expect(Number((await base.admin.query(`select count(*) n from wms.acta_firmas where acta_tipo = 'ORGANOLEPTICA' and acta_id = $1`, [x.org])).rows[0].n)).toBe(0)
    for (const sql of ['select wms.firmar_acta_organoleptica($1, \'DEVOLUCION\')', 'select wms.decidir_acta_organoleptica($1, \'BAJAS_RECHAZADOS\')']) {
      expect((await falla(base.como(P().sandra.id, (c) => c.query(sql, [x.org])))).message).toMatch(/Solo Dirección Técnica/)
    }
  })

  it('un acta incompleta no queda lista para la firma y lo dice', async () => {
    const a = ayudasDeIngreso(base)
    const x = await a.compra({ producto: base.productos.dapa, cantidad: 2, lote: 'L-ORG-2' })
    expect((await falla(base.como(P().sandra.id, (c) => c.query(`select wms.guardar_acta_organoleptica($1, '{}'::jsonb, true)`, [x.org])))).message).toMatch(/lista para la firma de DT/)
  })

  it('Katia cambia el destino que propuso Sandra al firmar: el contenido congelado guarda los dos y la guía/DAM', async () => {
    const a = ayudasDeIngreso(base)
    const x = await a.compra({ producto: base.productos.dapa, cantidad: 3, lote: 'L-ORG-3' })
    await base.como(P().sandra.id, (c) => c.query('select wms.guardar_acta_organoleptica($1, $2::jsonb, true)', [x.org, j({ ...llenado, guia_dam: 'DAM 118-2026-10-000123' })]))
    expect((await falla(base.como(P().katia.id, (c) => c.query(`select wms.firmar_acta_organoleptica($1, 'OTRO')`, [x.org])))).message).toMatch(/Elige el destino/)
    await base.como(P().katia.id, (c) => c.query(`select wms.firmar_acta_organoleptica($1, 'APROBADO', null)`, [x.org]))
    const o = await a.acta(x.org)
    expect(o).toMatchObject({ estado: 'FIRMADA', decision: 'APROBADO', destino_sugerido: 'DEVOLUCION', destino_final: 'APROBADO', guia_dam: 'DAM 118-2026-10-000123' })
    expect(o.contenido).toMatchObject({ destino_sugerido: 'DEVOLUCION', destino_final: 'APROBADO', guia_dam: 'DAM 118-2026-10-000123' })
    expect((await base.admin.query(`select count(*)::int n from wms.audit_events where evento = 'acta_organoleptica_destino_cambiado' and entidad_id = $1`, [x.org])).rows[0].n).toBe(1)
  })

  it('Baja o Devolución firman Bajas/Rechazados', async () => {
    const a = ayudasDeIngreso(base)
    const x = await a.compra({ producto: base.productos.dapa, cantidad: 2, lote: 'L-ORG-4' })
    await a.llenar(x.org)
    await base.como(P().katia.id, (c) => c.query(`select wms.firmar_acta_organoleptica($1, 'BAJA', 'Envase roto')`, [x.org]))
    expect(await a.acta(x.org)).toMatchObject({ decision: 'BAJAS_RECHAZADOS', destino_final: 'BAJA' })
  })
})

describe('regla 11 · aprobar exige solo el registro sanitario vigente y su vencimiento (parámetro ficha_campos_obligatorios)', () => {
  it('por defecto, los otros datos vacíos no bloquean; sin registro sanitario se bloquea, se completa ahí mismo y se aprueba', async () => {
    const a = ayudasDeIngreso(base)
    const prod = await a.productoNuevo({ rs: false })
    await base.admin.query(`insert into wms.producto_regulatorio (producto_id, estado_validacion, creado_por, validado_por, validado_en) values ($1, 'VALIDADO', $2, $2, now())`, [prod, P().katia.id])
    await base.admin.query(`update wms.producto_regulatorio set fabricante = null, forma_presentacion = null, concentracion = null, condicion_almacenamiento = null where producto_id = $1`, [prod])
    const x = await a.compra({ producto: prod, cantidad: 5, lote: 'L-SIN-RS' })
    await a.llenar(x.org)
    expect((await falla(base.como(P().katia.id, (c) => c.query(`select wms.firmar_acta_organoleptica($1, 'APROBADO')`, [x.org])))).message).toMatch(/pendiente de Dirección Técnica|registro sanitario/)
    expect((await a.acta(x.org)).estado).toBe('PENDIENTE_DT')
    // Katia completa el registro en la misma pantalla de firma (dato vacío: sin motivo) y firma
    await base.como(P().katia.id, (c) => c.query('select wms.editar_regulatorio($1, $2::jsonb, null)', [prod, j({ registro_sanitario: 'EG-NUEVO-1', rs_vence: '2030-12-31' })]))
    expect((await base.admin.query('select wms.producto_completo($1) c', [prod])).rows[0].c).toBe(true)
    await base.como(P().katia.id, (c) => c.query(`select wms.firmar_acta_organoleptica($1, 'APROBADO')`, [x.org]))
    expect((await a.saldosDe(x.ing)).some((s) => s.estado === 'APROBADO')).toBe(true)
  })

  it('rechazar o dar de baja no exige la ficha', async () => {
    const a = ayudasDeIngreso(base)
    const prod = await a.productoNuevo({ rs: false })
    const x = await a.compra({ producto: prod, cantidad: 2, lote: 'L-SIN-FICHA' })
    await a.llenar(x.org)
    await base.como(P().katia.id, (c) => c.query(`select wms.firmar_acta_organoleptica($1, 'DEVOLUCION')`, [x.org]))
    expect((await a.acta(x.org)).decision).toBe('BAJAS_RECHAZADOS')
  })

  it('Dirección Técnica o el Administrador cambian los campos que bloquean; Sandra no. El registro y su vencimiento van siempre', async () => {
    const cambiar = (quien: string, v: string) => base.como(quien, async (c) => (await c.query('select wms.cambiar_campos_ficha_obligatorios($1) v', [v])).rows[0].v as string)
    expect((await falla(cambiar(P().sandra.id, 'fabricante'))).message).toMatch(/Solo Dirección Técnica o el Administrador/)
    expect((await falla(cambiar(P().katia.id, 'color'))).message).toMatch(/no es de la ficha/)
    expect(await cambiar(P().admin.id, 'fabricante')).toBe('registro_sanitario,rs_vence,fabricante')
    await base.admin.query(`update wms.producto_regulatorio set fabricante = null where producto_id = $1`, [base.productos.dapa])
    expect((await base.admin.query('select wms.producto_completo($1) c', [base.productos.dapa])).rows[0].c).toBe(false)
    expect(await cambiar(P().katia.id, '')).toBe('registro_sanitario,rs_vence')
    expect((await base.admin.query('select wms.producto_completo($1) c', [base.productos.dapa])).rows[0].c).toBe(true)
    await base.admin.query(`update wms.producto_regulatorio set fabricante = 'Laboratorio de prueba' where producto_id = $1`, [base.productos.dapa])
  })
})

describe('regla 11 · la ficha: completar un vacío sin motivo, corregir con motivo; sin validación adicional', () => {
  it('completar un dato vacío no pide motivo y queda en el historial', async () => {
    await base.admin.query(`update wms.producto_regulatorio set concentracion = null where producto_id = $1`, [base.productos.lizi])
    const n = await base.como(P().sandra.id, async (c) => (await c.query('select wms.editar_regulatorio($1, $2::jsonb, $3) n', [base.productos.lizi, j({ concentracion: '20 mg' }), ''])).rows[0].n)
    expect(n).toBe(1)
    const h = (await base.admin.query(`select antes, despues, motivo from wms.producto_regulatorio_cambios where producto_id = $1 and campo = 'concentracion' order by id desc limit 1`, [base.productos.lizi])).rows[0]
    expect(h).toEqual({ antes: null, despues: '20 mg', motivo: 'Dato completado (estaba vacío)' })
    const r = (await base.admin.query('select estado_validacion, por_validar from wms.producto_regulatorio where producto_id = $1', [base.productos.lizi])).rows[0]
    expect(r).toEqual({ estado_validacion: 'VALIDADO', por_validar: false })
  })

  it('corregir un dato que ya tenía valor pide un motivo corto; con motivo, se guarda', async () => {
    const editar = (motivo: string | null) => base.como(P().katia.id, (c) => c.query('select wms.editar_regulatorio($1, $2::jsonb, $3) n', [base.productos.lizi, j({ concentracion: '40 mg' }), motivo]))
    expect((await falla(editar(null))).message).toMatch(/motivo corto/)
    expect((await editar('Error de tipeo')).rows[0].n).toBe(1)
    const h = (await base.admin.query(`select antes, despues, motivo from wms.producto_regulatorio_cambios where producto_id = $1 and campo = 'concentracion' order by id desc limit 1`, [base.productos.lizi])).rows[0]
    expect(h).toEqual({ antes: '20 mg', despues: '40 mg', motivo: 'Error de tipeo' })
  })
})

describe('regla 10 · el nombre del producto (excepción PIL-8): una función, solo la descripción, con historial', () => {
  const foto = async () => (await base.admin.query(`select id, codigo, presentacion, marca, principio_activo, unidad_medida, proveedor_id, controla_lote, controla_vencimiento, estado, codigo_bonificacion
    from catalogo.productos order by id`)).rows
  const nombre = async (id: string) => (await base.admin.query('select descripcion from catalogo.productos where id = $1', [id])).rows[0].descripcion as string
  const renombrar = (quien: string, id: string, n: string, m: string | null) => base.como(quien, async (c) => (await c.query('select wms.renombrar_producto($1, $2, $3) r', [id, n, m])).rows[0].r as boolean)

  it('Katia cambia el nombre en modo piloto: cambia SOLO la descripción y deja historial; Sandra lo revierte con el nombre anterior', async () => {
    const antes = await foto()
    const original = await nombre(base.productos.dapa)
    expect(await renombrar(P().katia.id, base.productos.dapa, '  Dapagliflozina   10 mg x 30  ', 'Nombre como figura en el registro')).toBe(true)
    expect(await nombre(base.productos.dapa)).toBe('Dapagliflozina 10 mg x 30')
    expect(await foto()).toEqual(antes)   // ni código ni ninguna otra columna
    const h = (await base.admin.query('select producto_id, nombre_anterior, nombre_nuevo, usuario, motivo from wms.producto_nombre_cambios where producto_id = $1 order by id', [base.productos.dapa])).rows
    expect(h).toEqual([{ producto_id: base.productos.dapa, nombre_anterior: original, nombre_nuevo: 'Dapagliflozina 10 mg x 30', usuario: P().katia.id, motivo: 'Nombre como figura en el registro' }])
    expect(await renombrar(P().sandra.id, base.productos.dapa, original, 'Revertir el cambio anterior')).toBe(true)
    expect(await nombre(base.productos.dapa)).toBe(original)
    expect(await renombrar(P().sandra.id, base.productos.dapa, original, 'Igual')).toBe(false)   // sin cambio, sin historial
    expect(Number((await base.admin.query('select count(*) n from wms.producto_nombre_cambios where producto_id = $1', [base.productos.dapa])).rows[0].n)).toBe(2)
    expect(Number((await base.admin.query(`select count(*) n from wms.audit_events where evento = 'producto_renombrado'`)).rows[0].n)).toBe(2)
  })

  it('solo Dirección Técnica y su asistente (y en el piloto el Administrador, 0074): el jefe de almacén y quien no tiene rol no pueden', async () => {
    const original = await nombre(base.productos.lizi)
    await base.admin.query(`update wms.parametros set valor = 'no' where clave = 'modo_piloto'`)
    try {
      expect((await falla(renombrar(P().admin.id, base.productos.lizi, 'Otro nombre', 'x'))).message).toMatch(/Solo Dirección Técnica/)
    } finally { await base.admin.query(`update wms.parametros set valor = 'si' where clave = 'modo_piloto'`) }
    for (const q of [ P().charlie.id, P().aux.id, P().auditor.id, P().sinRol.id]) {
      expect((await falla(renombrar(q, base.productos.lizi, 'Otro nombre', 'x'))).message).toMatch(/Solo Dirección Técnica/)
    }
    expect(await nombre(base.productos.lizi)).toBe(original)
  })

  it('pide motivo y un nombre; el historial no se edita ni se borra', async () => {
    expect((await falla(renombrar(P().katia.id, base.productos.lizi, 'Nuevo', ' '))).message).toMatch(/motivo/)
    expect((await falla(renombrar(P().katia.id, base.productos.lizi, '   ', 'x'))).message).toMatch(/nombre nuevo/)
    await renombrar(P().katia.id, base.productos.lizi, 'Lisinopril 10 mg', 'Corrección')
    expect((await falla(base.admin.query('update wms.producto_nombre_cambios set motivo = $1', ['otro'])))).toBeTruthy()
    expect((await falla(base.admin.query('delete from wms.producto_nombre_cambios')))).toBeTruthy()
    // la aplicación no escribe la tabla directamente
    expect((await falla(base.como(P().katia.id, (c) => c.query(`insert into wms.producto_nombre_cambios (producto_id, nombre_anterior, nombre_nuevo, usuario, motivo) values ($1, 'a', 'b', $2, 'c')`, [base.productos.lizi, P().katia.id])))).message).toMatch(/permission denied|row-level/)
  })
})

it('la 0071 es re-ejecutable', async () => {
  await base.admin.query(SQL.m0071())
  await base.admin.query(SQL.m0071())
  const def = (await base.admin.query(`select pg_get_functiondef('wms.editar_regulatorio(uuid, jsonb, text)'::regprocedure) d`)).rows[0].d as string
  expect(def.match(/v_sin_motivo boolean/g)).toHaveLength(1)
  const dec = (await base.admin.query(`select pg_get_functiondef('wms.decidir_acta_organoleptica(uuid, text, text)'::regprocedure) d`)).rows[0].d as string
  expect(dec.match(/'destino_final'/g)).toHaveLength(1)
})

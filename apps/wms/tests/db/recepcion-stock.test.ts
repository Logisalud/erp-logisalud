// Migración 0070: recepción con stock desde la llegada (en Recepción, estado Cuarentena), acta de cuatro firmas que lo pasa sola a la
// Cuarentena prevista, reversa al anularla, alerta de 24 horas, líneas quitadas con saldo pendiente y lotes de relleno.
import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type BaseDePrueba, crearBaseDePrueba, falla, idPosicion, idPropietario } from './helpers'
import { ayudasDeIngreso } from './ingreso-ayudas'

let base: BaseDePrueba
let a: ReturnType<typeof ayudasDeIngreso>
beforeAll(async () => { base = await crearBaseDePrueba(); a = ayudasDeIngreso(base) }, 60_000)
afterAll(async () => { await base?.cerrar() })
const IMG = 'firmas/' + 'a'.repeat(16) + '-' + 'b'.repeat(64) + '.png'
const j = JSON.stringify

/** Una OC (stub de Compras) de `pedida` unidades y una solicitud de compra autorizada con las líneas dadas. */
async function ocYSolicitud(pedida: number, lineas: { lote: string; cantidad: number; quitar?: Record<string, unknown> }[], recibidaCompras = 0) {
  const logissa = await idPropietario(base.admin, 'LOGISSA')
  const prov = (await a.uno(`insert into compras.proveedores (ruc, razon_social) values ($1, 'Proveedor 0070') returning id`, [String(Math.floor(Math.random() * 1e10)).padStart(11, '4')])).id
  const oc = (await a.uno(`insert into compras.ordenes_compra (codigo, proveedor_id) values ($1, $2) returning id`, ['OC-70-' + randomUUID().slice(0, 6), prov])).id as string
  const oi = (await a.uno(`insert into compras.ordenes_compra_items (oc_id, producto_id, cantidad_pedida, cantidad_recibida) values ($1, $2, $3, $4) returning id`, [oc, base.productos.dapa, pedida, recibidaCompras])).id as string
  const sol = await base.como(a.P().sandra.id, async (c) => (await c.query(`select wms.crear_solicitud('COMPRA_LOCAL', $1, $2::jsonb, $3::jsonb, true) id`,
    [logissa, j({ oc_id: oc, guia_numero: 'T001-70' }), j(lineas.map((l) => ({ oc_item_id: oi, lote: l.lote, vence: l.quitar ? null : '2029-03-31', cantidad: l.cantidad, ...(l.quitar ? { quitar: l.quitar } : {}) })))])).rows[0].id as string)
  const ls = await a.q('select id, lote, cantidad from wms.solicitud_ingreso_lineas where solicitud_id = $1 order by creado_en, lote', [sol])
  return { oc, oi, sol, lineas: ls }
}
const saldoPendiente = async (oi: string) => Number((await a.uno('select saldo_pendiente from wms.v_oc_saldo_pendiente where oc_item_id = $1', [oi])).saldo_pendiente)
const stock = (sol: string) => a.q(`select ps.codigo as posicion, ps.tipo_area as area, s.estado, s.cantidad::int from wms.saldos s
    join wms.ingreso_lotes il on il.id = s.procedencia_id join wms.ingresos i on i.id = il.ingreso_id join wms.posiciones ps on ps.id = s.posicion_id
   where i.solicitud_id = $1 and s.cantidad > 0 order by ps.codigo`, [sol])
const quitar = (sol: string, linea: string, motivo: string, extra: Record<string, unknown> = {}) =>
  base.como(a.P().sandra.id, (c) => c.query('select wms.ajustar_solicitud($1, $2::jsonb, $3)', [sol, j([{ op: 'QUITAR', linea_id: linea, motivo, ...extra }]), 'Quitada: ' + motivo]))
const verificarEn = (linea: string, posicion: string, o: { coincide?: boolean; cantidad?: number; motivo?: string; lote?: string } = {}) => base.como(a.P().charlie.id, async (c) =>
  c.query('select wms.verificar_linea($1, $2, $3, $4, null, null, $5, $6)', [linea, o.coincide ?? true, o.cantidad ?? null, o.lote ?? null, await idPosicion(c, posicion), o.motivo ?? null]))
async function firmar(acta: string, hasta: 3 | 4) {
  await base.como(a.P().charlie.id, (c) => c.query(`select wms.firmar_acta_recepcion($1, 'TRANSPORTISTA', 'Pedro Quispe', '45678912', 'ABC-123', $2)`, [acta, IMG]))
  await base.como(a.P().aux.id, (c) => c.query(`select wms.firmar_acta_recepcion($1, 'RESPONSABLE_CONTEO', 'Christians')`, [acta]))
  await base.como(a.P().charlie.id, (c) => c.query(`select wms.firmar_acta_recepcion($1, 'JEFE_ALMACEN', 'Charlie Chancco')`, [acta]))
  if (hasta === 4) await base.como(a.P().katia.id, (c) => c.query(`select wms.firmar_acta_recepcion($1, 'DIRECCION_TECNICA', 'Katia Zapata')`, [acta]))
}
const recibirEn = (sol: string, recepcion: string, cuarentena?: string) => base.como(a.P().charlie.id, async (c) =>
  (await c.query('select wms.iniciar_recepcion($1, $2, $3) id', [sol, await idPosicion(c, recepcion), cuarentena ? await idPosicion(c, cuarentena) : null])).rows[0].id as string)
const generarActa = (ing: string) => base.como(a.P().charlie.id, async (c) => (await c.query('select wms.generar_acta_recepcion($1) id', [ing])).rows[0].id as string)

describe('solicitud con una línea que no llega: «Quitar de esta solicitud»', () => {
  it('queda en cero con su motivo y fecha estimada, la OC no se toca y su saldo queda pendiente para otra solicitud', async () => {
    const x = await ocYSolicitud(100, [{ lote: 'Q-A', cantidad: 60 }, { lote: 'Q-B', cantidad: 40 }])
    expect(await saldoPendiente(x.oi)).toBe(0)                       // 100 pedidas, todo comprometido en esta solicitud
    const b = x.lineas.find((l) => l.lote === 'Q-B')!
    await quitar(x.sol, b.id, 'NO_FACTURADO', { fecha_estimada: '2026-12-15' })
    const l = await a.uno('select cantidad, estado_linea, retiro_motivo, retiro_fecha_estimada::text f from wms.solicitud_ingreso_lineas where id = $1', [b.id])
    expect(l).toMatchObject({ cantidad: 0, estado_linea: 'RETIRADA', retiro_motivo: 'NO_FACTURADO', f: '2026-12-15' })
    expect((await a.q(`select campo, despues from wms.solicitud_ingreso_cambios where linea_id = $1 order by id`, [b.id])).map((r) => r.campo)).toEqual(['cantidad', 'línea quitada'])
    expect(Number((await a.uno('select cantidad_pedida from compras.ordenes_compra_items where id = $1', [x.oi])).cantidad_pedida)).toBe(100)   // Compras no cambia
    expect(await saldoPendiente(x.oi)).toBe(40)                      // la línea quitada no compromete nada
    // Otra solicitud por lo que falta (40) entra limpia y no alerta exceso
    const logissa = await idPropietario(base.admin, 'LOGISSA')
    const otra = await base.como(a.P().sandra.id, async (c) => (await c.query(`select wms.crear_solicitud('COMPRA_LOCAL', $1, $2::jsonb, $3::jsonb, true) id`,
      [logissa, j({ oc_id: x.oc }), j([{ oc_item_id: x.oi, lote: 'Q-B', vence: '2029-03-31', cantidad: 40 }])])).rows[0].id as string)
    expect(Number((await a.uno('select cantidad_oc_saldo from wms.solicitud_ingreso_lineas where solicitud_id = $1', [otra])).cantidad_oc_saldo)).toBe(40)
    expect(await a.q(`select 1 from wms.alertas where tipo = 'EXCEDE_OC' and solicitud_id = $1`, [otra])).toHaveLength(0)
    expect(await saldoPendiente(x.oi)).toBe(0)
  })

  it('«Otro» exige el texto; la cantidad 0 de siempre («Ya no llega») sigue valiendo; lo recibido en el WMS que Compras no copió cuenta', async () => {
    const x = await ocYSolicitud(50, [{ lote: 'Q-C', cantidad: 20 }, { lote: 'Q-D', cantidad: 30 }])
    expect((await falla(quitar(x.sol, x.lineas[0].id, 'OTRO'))).message).toMatch(/Otro/)
    expect((await falla(quitar(x.sol, x.lineas[0].id, 'X'))).message).toMatch(/Elige por qué se quita/)
    await quitar(x.sol, x.lineas[0].id, 'OTRO', { detalle: 'Llega en el siguiente camión' })
    await base.como(a.P().charlie.id, (c) => c.query('select wms.ajustar_solicitud($1, $2::jsonb, $3)', [x.sol, j([{ op: 'LINEA', linea_id: x.lineas[1].id, campo: 'cantidad', valor: '0' }]), 'Ya no llega']))
    expect(await saldoPendiente(x.oi)).toBe(50)
    // Una compra cerrada de 10 que Compras todavía no registró descuenta igual (lo mayor entre Compras y el WMS)
    const y = await ocYSolicitud(30, [{ lote: 'Q-E', cantidad: 10 }])
    await a.recepcionCompleta(y.sol, 'A-6')
    expect(await saldoPendiente(y.oi)).toBe(20)
    await base.admin.query('update compras.ordenes_compra_items set cantidad_recibida = 10 where id = $1', [y.oi])
    expect(await saldoPendiente(y.oi)).toBe(20)                      // Compras lo copió: no se cuenta dos veces
  })

  it('se puede crear la solicitud con una línea ya quitada (sin lote ni vencimiento) y no se acepta una sin líneas activas', async () => {
    const x = await ocYSolicitud(40, [{ lote: 'Q-F', cantidad: 25 }, { lote: '', cantidad: 0, quitar: { motivo: 'PENDIENTE_LLEGADA', fecha_estimada: '2026-12-20' } }])
    const q = await a.uno(`select lote, vence, estado_linea, retiro_motivo from wms.solicitud_ingreso_lineas where solicitud_id = $1 and cantidad = 0`, [x.sol])
    expect(q).toMatchObject({ lote: '', vence: null, estado_linea: 'RETIRADA', retiro_motivo: 'PENDIENTE_LLEGADA' })
    expect(await saldoPendiente(x.oi)).toBe(15)
    expect((await falla(ocYSolicitud(10, [{ lote: '', cantidad: 0, quitar: { motivo: 'NO_FACTURADO' } }]))).message).toMatch(/al menos un producto/)
  })
})

describe('lotes de relleno', () => {
  it('«N/A», «-», «0», «S/L», «SL», «NA» o vacío no son lotes en una línea activa (al crear, al ajustar y al verificar)', async () => {
    for (const lote of ['N/A', ' n/a ', '-', '0', 's/l', 'SL', 'na']) {
      expect((await falla(ocYSolicitud(10, [{ lote, cantidad: 5 }]))).message, lote).toMatch(/Escribe el lote que figura en el producto; «N\/A» o «-» no son lotes/)
    }
    const x = await ocYSolicitud(10, [{ lote: 'R-OK', cantidad: 5 }])
    expect((await falla(base.como(a.P().sandra.id, (c) => c.query('select wms.ajustar_solicitud($1, $2::jsonb, $3)', [x.sol, j([{ op: 'LINEA', linea_id: x.lineas[0].id, campo: 'lote', valor: '-' }]), 'x'])))).message).toMatch(/no son lotes/)
    await a.recibir(x.sol)
    expect((await falla(verificarEn(x.lineas[0].id, 'A-1', { coincide: false, lote: 'S/L', motivo: 'La caja no trae lote' }))).message).toMatch(/no son lotes/)
  })
})

describe('el stock existe desde la llegada: en Recepción, estado Cuarentena', () => {
  it('al registrar la llegada se fija la Cuarentena prevista (la primera libre por defecto, editable hasta emitir el acta)', async () => {
    const x = await ocYSolicitud(20, [{ lote: 'P-1', cantidad: 20 }])
    const ing = await a.recibir(x.sol)
    const prevista = (await a.uno('select ps.codigo from wms.ingresos i join wms.posiciones ps on ps.id = i.posicion_cuarentena_id where i.id = $1', [ing])).codigo
    expect(['A-6', 'A-7', 'A-8', 'A-9']).toContain(prevista)
    await base.como(a.P().aux.id, async (c) => c.query('select wms.elegir_cuarentena_prevista($1, $2)', [ing, await idPosicion(c, 'A-9')]))
    expect((await a.uno('select ps.codigo from wms.ingresos i join wms.posiciones ps on ps.id = i.posicion_cuarentena_id where i.id = $1', [ing])).codigo).toBe('A-9')
    expect((await falla(base.como(a.P().aux.id, async (c) => c.query('select wms.elegir_cuarentena_prevista($1, $2)', [ing, await idPosicion(c, 'A-2')])))).message).toMatch(/Cuarentena/)
    expect((await falla(base.como(a.P().katia.id, async (c) => c.query('select wms.elegir_cuarentena_prevista($1, $2)', [ing, await idPosicion(c, 'A-8')])))).message).toMatch(/permiso/)
  })

  it('al verificar nace el saldo en Recepción con estado Cuarentena (la entrada del Kardex); Recepción no admite otro estado ni se mueve a mano', async () => {
    const x = await ocYSolicitud(30, [{ lote: 'S-1', cantidad: 30 }])
    await recibirEn(x.sol, 'A-2', 'A-7')
    expect(await stock(x.sol)).toEqual([{ posicion: 'A-2', area: 'RECEPCION', estado: 'CUARENTENA', cantidad: 30 }])
    const mov = await a.uno(`select m.tipo, m.referencia_tipo from wms.movimientos m join wms.ingreso_lotes il on il.movimiento_recepcion_id = m.id where il.solicitud_linea_id = $1`, [x.lineas[0].id])
    expect(mov).toMatchObject({ tipo: 'INGRESO', referencia_tipo: 'ingreso' })
    const k = await a.q(`select tipo_documento, entrada from wms.kardex_filas($1, null, null, null, null) where lote = 'S-1'`, [base.productos.dapa])
    expect(k).toEqual([expect.objectContaining({ tipo_documento: 'Acta de Recepción', entrada: 30 })])   // la entrada es de hoy, de la recepción física
    // Nunca Aprobado en Recepción, ni un movimiento manual desde o hacia ella
    const s = await a.uno(`select s.* from wms.saldos s join wms.ingreso_lotes il on il.id = s.procedencia_id where il.solicitud_linea_id = $1 and s.cantidad > 0`, [x.lineas[0].id])
    const p = (posicion: string, estado: string, delta: number) => ({ posicion_id: posicion, producto_id: s.producto_id, lote_id: s.lote_id, propietario_id: s.propietario_id, estado, origen: 'COMPRA_LOCAL', procedencia_id: s.procedencia_id, delta })
    expect((await falla(base.como(a.P().katia.id, (c) => c.query(`select wms.postear_movimiento('CAMBIO_ESTADO', 'x', $1::jsonb, null, null, 'ACTA', 'X', null)`,
      [j([p(s.posicion_id, 'CUARENTENA', -30), p(s.posicion_id, 'APROBADO', 30)])])))).message).toMatch(/Recepción no es un estado|lo mueve solo el acta de recepción/)
    const a6 = await idPosicion(base.admin, 'A-6')
    expect((await falla(base.como(a.P().charlie.id, (c) => c.query(`select wms.postear_movimiento('MOVIMIENTO', 'x', $1::jsonb)`,
      [j([p(s.posicion_id, 'CUARENTENA', -30), p(a6, 'CUARENTENA', 30)])])))).message).toMatch(/lo mueve solo el acta de recepción/)
    expect((await base.admin.query('select * from wms.verificar_saldos()')).rows).toHaveLength(0)
  })

  it('volver a verificar con una diferencia corrige el saldo de Recepción con una reversa vinculada (nada se borra)', async () => {
    const x = await ocYSolicitud(30, [{ lote: 'S-2', cantidad: 30 }])
    await a.recibir(x.sol)
    await verificarEn(x.lineas[0].id, 'A-3')
    const primero = (await a.uno('select movimiento_recepcion_id m from wms.ingreso_lotes where solicitud_linea_id = $1', [x.lineas[0].id])).m
    await verificarEn(x.lineas[0].id, 'A-3', { coincide: false, cantidad: 28, motivo: 'Faltaron 2' })
    expect(await stock(x.sol)).toEqual([{ posicion: 'A-3', area: 'RECEPCION', estado: 'CUARENTENA', cantidad: 28 }])
    const rev = await a.uno(`select tipo, motivo from wms.movimientos where reversa_de = $1`, [primero])
    expect(rev.tipo).toBe('REVERSA')
    expect(await a.q('select 1 from wms.movimientos where id = $1', [primero])).toHaveLength(1)
    // Quitar la línea antes de las firmas revierte todo su saldo
    await quitar(x.sol, x.lineas[0].id, 'PENDIENTE_LLEGADA')
    expect(await stock(x.sol)).toEqual([])
    // Anular una solicitud en recepción también revierte lo que esperaba en Recepción
    const y = await ocYSolicitud(5, [{ lote: 'S-3', cantidad: 5 }])
    await a.recibir(y.sol)
    await verificarEn(y.lineas[0].id, 'A-4')
    await base.como(a.P().sandra.id, (c) => c.query('select wms.anular_solicitud($1, $2)', [y.sol, 'El proveedor no envió']))
    expect(await stock(y.sol)).toEqual([])
    expect((await base.admin.query('select * from wms.verificar_saldos()')).rows).toHaveLength(0)
  })
})

describe('acta de cuatro firmas: al emitirse el stock pasa solo a Cuarentena', () => {
  it('con tres firmas no se emite (el stock sigue en Recepción); con la cuarta pasa a la Cuarentena prevista y el ingreso se cierra solo', async () => {
    const x = await ocYSolicitud(12, [{ lote: 'F-1', cantidad: 12 }])
    const ing = await recibirEn(x.sol, 'A-5', 'A-8')
    await a.datosRecepcion(ing)
    const acta = await generarActa(ing)
    await firmar(acta, 3)
    expect((await a.uno('select estado from wms.actas_recepcion where id = $1', [acta])).estado).toBe('BORRADOR')
    expect((await a.uno('select estado from wms.ingresos where id = $1', [ing])).estado).toBe('EN_RECEPCION')
    expect(await stock(x.sol)).toEqual([{ posicion: 'A-5', area: 'RECEPCION', estado: 'CUARENTENA', cantidad: 12 }])
    await base.como(a.P().katia.id, (c) => c.query(`select wms.firmar_acta_recepcion($1, 'DIRECCION_TECNICA', 'Katia Zapata')`, [acta]))
    expect((await a.uno('select estado from wms.actas_recepcion where id = $1', [acta])).estado).toBe('FIRMADA')
    expect(await stock(x.sol)).toEqual([{ posicion: 'A-8', area: 'CUARENTENA', estado: 'CUARENTENA', cantidad: 12 }])
    expect((await a.uno('select estado from wms.ingresos where id = $1', [ing])).estado).toBe('CONFIRMADO')
    expect((await a.uno('select estado from wms.solicitudes_ingreso where id = $1', [x.sol])).estado).toBe('CERRADA')
    expect(await a.q('select 1 from wms.actas_organolepticas where ingreso_id = $1', [ing])).toHaveLength(1)
    const mov = await a.uno(`select tipo from wms.movimientos where referencia_tipo = 'acta_recepcion' and referencia_id = $1`, [acta])
    expect(mov.tipo).toBe('MOVIMIENTO')                              // interno: no es otra entrada del Kardex
    expect((await a.q(`select entrada from wms.kardex_filas($1, null, null, null, null) where lote = 'F-1'`, [base.productos.dapa])).map((r) => r.entrada)).toEqual([12])
    expect((await falla(base.como(a.P().charlie.id, (c) => c.query('select wms.confirmar_ingreso($1)', [ing])))).message).toMatch(/ya está confirmado/)
  })

  it('si el acta se anula, la reversa devuelve a Recepción lo que sigue en Cuarentena; el acta reemitida, al firmarse, lo vuelve a pasar', async () => {
    const x = await ocYSolicitud(9, [{ lote: 'F-2', cantidad: 9 }])
    const ing = await a.recibir(x.sol, await idPosicion(base.admin, 'A-6'))
    await verificarEn(x.lineas[0].id, 'A-M1')
    await a.datosRecepcion(ing)
    const acta = await generarActa(ing)
    await firmar(acta, 4)
    expect(await stock(x.sol)).toEqual([{ posicion: 'A-6', area: 'CUARENTENA', estado: 'CUARENTENA', cantidad: 9 }])
    await base.como(a.P().katia.id, (c) => c.query('select wms.anular_acta_recepcion($1, $2)', [acta, 'Placa mal escrita']))
    expect(await stock(x.sol)).toEqual([{ posicion: 'A-M1', area: 'RECEPCION', estado: 'CUARENTENA', cantidad: 9 }])
    const nueva = await base.como(a.P().charlie.id, async (c) => (await c.query('select wms.reemitir_acta_recepcion($1) id', [acta])).rows[0].id as string)
    await firmar(nueva, 4)
    expect(await stock(x.sol)).toEqual([{ posicion: 'A-6', area: 'CUARENTENA', estado: 'CUARENTENA', cantidad: 9 }])
    expect((await base.admin.query('select * from wms.verificar_saldos()')).rows).toHaveLength(0)
  })

  it('si Dirección Técnica ya decidió un lote, el acta no se anula', async () => {
    const x = await ocYSolicitud(4, [{ lote: 'F-3', cantidad: 4 }])
    const r = await a.recepcionCompleta(x.sol, 'A-7')
    await a.llenar(r.org)
    await a.decidir(r.org, 'APROBADO')
    expect((await falla(base.como(a.P().katia.id, (c) => c.query('select wms.anular_acta_recepcion($1, $2)', [r.acta, 'Error'])))).message).toMatch(/ya decidió un lote/)
    expect((await a.uno('select estado from wms.actas_recepcion where id = $1', [r.acta])).estado).toBe('FIRMADA')
  })

  it('una devolución sigue como antes: nada en Recepción; su stock nace al emitirse el acta, directo en Devoluciones', async () => {
    const dip = await idPropietario(base.admin, 'DIPHASAC')
    const r = await a.ingresoDirecto({ tipo: 'DEVOLUCION', propietario: dip, producto: base.productos.dapa, lote: 'DV-70', cantidad: 3, posicion: 'A-10.1' })
    expect((await stock(r.sol)).map((s) => [s.area, s.estado, s.cantidad])).toEqual([['DEVOLUCIONES', 'DEVOLUCIONES', 3]])
  })
})

describe('alerta: más de 24 horas en Recepción', () => {
  it('avisa a Dirección Técnica y al Jefe de Almacén (una alerta para cada uno, sin repetirse)', async () => {
    const x = await ocYSolicitud(7, [{ lote: 'T-24', cantidad: 7 }])
    await a.recibir(x.sol)
    await verificarEn(x.lineas[0].id, 'A-1')
    const revisar = () => base.como(a.P().aux.id, async (c) => Number((await c.query('select wms.revisar_stock_en_recepcion() n')).rows[0].n))
    const alertas = () => a.q(`select destinatario_rol, mensaje from wms.alertas where tipo = 'STOCK_EN_RECEPCION' and estado = 'ABIERTA' and lote_codigo = 'T-24' order by destinatario_rol`)
    await revisar()
    expect(await alertas()).toHaveLength(0)                          // recién llegado: dentro del plazo
    await base.admin.query(`update wms.parametros set valor = '0' where clave = 'plazo_en_recepcion_horas'`)
    try {
      expect(await revisar()).toBeGreaterThanOrEqual(1)
      await revisar()
      const al = await alertas()
      expect(al.map((r) => r.destinatario_rol)).toEqual(['direccion_tecnica', 'jefe_almacen'])
      expect(al[0].mensaje).toMatch(/en Recepción \(A-1\)/)
    } finally {
      await base.admin.query(`update wms.parametros set valor = '24' where clave = 'plazo_en_recepcion_horas'`)
    }
    expect(Number((await a.uno(`select valor from wms.parametros where clave = 'plazo_en_recepcion_horas'`)).valor)).toBe(24)
  })
})

describe('0075: recepción simple — llegada con stock, corregir hasta emitir, firmas que se reinician', () => {
  const ajustar = (sol: string, ops: unknown[], motivo = 'Según la guía') => base.como(a.P().charlie.id, (c) => c.query('select wms.ajustar_solicitud($1, $2::jsonb, $3)', [sol, j(ops), motivo]))
  const firmasVigentes = async (acta: string) => Number((await a.uno(`select count(*)::int n from wms.acta_firmas f join wms.actas_recepcion ar on ar.id = f.acta_id and f.ronda = ar.ronda where ar.id = $1`, [acta])).n)

  it('al registrar la llegada el stock aparece en la posición de Recepción elegida, con lo que dice la solicitud', async () => {
    const x = await ocYSolicitud(50, [{ lote: 'S-A', cantidad: 30 }, { lote: 'S-B', cantidad: 20 }])
    await base.como(a.P().charlie.id, async (c) => c.query('select wms.iniciar_recepcion($1, $2)', [x.sol, await idPosicion(c, 'A-2')]))
    expect(await stock(x.sol)).toEqual([{ posicion: 'A-2', area: 'RECEPCION', estado: 'CUARENTENA', cantidad: 30 }, { posicion: 'A-2', area: 'RECEPCION', estado: 'CUARENTENA', cantidad: 20 }])
    expect(Number((await a.uno(`select count(*)::int n from wms.ingreso_lotes il join wms.ingresos i on i.id = il.ingreso_id where i.solicitud_id = $1 and il.verificacion = 'PENDIENTE'`, [x.sol])).n)).toBe(0)
    expect((await a.uno('select posicion_cuarentena_id is not null as tiene from wms.ingresos where solicitud_id = $1', [x.sol])).tiene).toBe(true)
  })

  it('corregir la solicitud con el acta en borrador y firmas: el acta conserva su número, se actualiza y las firmas se reinician', async () => {
    const x = await ocYSolicitud(40, [{ lote: 'S-C', cantidad: 40 }])
    const ing = await a.recibir(x.sol)
    await a.datosRecepcion(ing)
    const acta = await generarActa(ing)
    const numero = (await a.uno('select numero from wms.actas_recepcion where id = $1', [acta])).numero
    await firmar(acta, 3)
    expect(await firmasVigentes(acta)).toBe(3)
    await ajustar(x.sol, [{ op: 'LINEA', linea_id: x.lineas[0].id, campo: 'cantidad', valor: '35' }])
    expect(await stock(x.sol)).toEqual([expect.objectContaining({ area: 'RECEPCION', cantidad: 35 })])
    const ar = await a.uno('select numero, ronda, estado, contenido from wms.actas_recepcion where id = $1', [acta])
    expect(ar).toMatchObject({ numero, ronda: 2, estado: 'BORRADOR' })
    expect(JSON.stringify(ar.contenido)).toContain('35')
    expect(await firmasVigentes(acta)).toBe(0)
    expect(Number((await a.uno('select count(*)::int n from wms.acta_firmas where acta_id = $1', [acta])).n)).toBe(3)   // las anteriores quedan guardadas
    await firmar(acta, 4)
    expect(await stock(x.sol)).toEqual([expect.objectContaining({ area: 'CUARENTENA', cantidad: 35 })])
    // Emitida: ni el acta ni la solicitud cambian
    expect((await falla(ajustar(x.sol, [{ op: 'LINEA', linea_id: x.lineas[0].id, campo: 'cantidad', valor: '30' }]))).message).toMatch(/ya se emitió/)
  })

  it('tras anular el acta emitida: se corrige la solicitud (no se quita), el stock de Recepción se ajusta y el acta nueva pone al día la organoléptica', async () => {
    const x = await ocYSolicitud(40, [{ lote: 'S-D', cantidad: 40 }])
    const ing = await a.recibir(x.sol)
    await a.datosRecepcion(ing)
    const acta = await generarActa(ing)
    await firmar(acta, 4)
    await base.como(a.P().charlie.id, (c) => c.query('select wms.anular_acta_recepcion($1, $2)', [acta, 'La guía decía 38']))
    expect(await stock(x.sol)).toEqual([expect.objectContaining({ area: 'RECEPCION', cantidad: 40 })])
    await ajustar(x.sol, [{ op: 'LINEA', linea_id: x.lineas[0].id, campo: 'cantidad', valor: '38' }])
    expect(await stock(x.sol)).toEqual([expect.objectContaining({ area: 'RECEPCION', cantidad: 38 })])
    const nueva = await base.como(a.P().charlie.id, async (c) => (await c.query('select wms.reemitir_acta_recepcion($1) id', [acta])).rows[0].id as string)
    expect((await a.uno('select numero <> (select numero from wms.actas_recepcion where id = $2) as otro from wms.actas_recepcion where id = $1', [nueva, acta])).otro).toBe(true)
    await firmar(nueva, 4)
    expect(await stock(x.sol)).toEqual([expect.objectContaining({ area: 'CUARENTENA', cantidad: 38 })])
    expect((await a.uno('select cantidad_lote::int as n from wms.actas_organolepticas where ingreso_id = $1', [ing])).n).toBe(38)
  })

  it('tras anular el acta emitida también se quita una línea: su stock sale de Recepción y su organoléptica sin decidir se elimina (queda en la auditoría)', async () => {
    const x = await ocYSolicitud(50, [{ lote: 'S-E', cantidad: 30 }, { lote: 'S-F', cantidad: 20 }])
    const ing = await a.recibir(x.sol)
    await a.datosRecepcion(ing)
    const acta = await generarActa(ing)
    await firmar(acta, 4)
    expect(await a.q('select 1 from wms.actas_organolepticas where ingreso_id = $1', [ing])).toHaveLength(2)
    await base.como(a.P().charlie.id, (c) => c.query('select wms.anular_acta_recepcion($1, $2)', [acta, 'La factura trae un solo lote']))
    const linea = x.lineas.find((l) => l.lote === 'S-F')!
    await base.como(a.P().charlie.id, (c) => c.query('select wms.ajustar_solicitud($1, $2::jsonb, $3)', [x.sol, j([{ op: 'QUITAR', linea_id: linea.id, motivo: 'NO_FACTURADO' }]), 'Quitada: no facturado']))
    expect(await stock(x.sol)).toEqual([expect.objectContaining({ area: 'RECEPCION', cantidad: 30 })])
    expect(await a.q('select 1 from wms.actas_organolepticas where ingreso_id = $1', [ing])).toHaveLength(1)
    expect(await a.q(`select 1 from wms.audit_events where evento = 'acta_organoleptica_eliminada'`)).not.toHaveLength(0)
    const nueva = await base.como(a.P().charlie.id, async (c) => (await c.query('select wms.reemitir_acta_recepcion($1) id', [acta])).rows[0].id as string)
    await firmar(nueva, 4)
    expect(await stock(x.sol)).toEqual([expect.objectContaining({ area: 'CUARENTENA', cantidad: 30 })])
  })
})

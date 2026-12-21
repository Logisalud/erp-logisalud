// 0088 · devoluciones DEV-01 fase A: la matriz aprueba sola o manda a excepción (nunca rechaza sola), Natalia o un gestor deciden la excepción, el conteo
// lo verifica OTRA persona y eso avisa a Facturación en la bandeja interna, Arlette registra la nota de crédito y la tarea de baja de guía nace solo del
// rechazo total.
import { createHash, randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type BaseDePrueba, crearBaseDePrueba, falla, idPosicion, idPropietario, postear } from './helpers'

let base: BaseDePrueba
let logissa: string
let jt: string
let aux1: string
let sandra: string
let dt: string
let gestor: string
let gestor2: string
let natalia: string
let arlette: string
let n = 0

const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' })
const en = (dias: number) => { const d = new Date(`${hoy}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + dias); return d.toISOString().slice(0, 10) }
const q = (sql: string, args: unknown[] = []) => base.admin.query(sql, args).then((r) => r.rows)
const uno = async (sql: string, args: unknown[] = []) => (await q(sql, args))[0]
const como = <T>(id: string, fn: (c: import('pg').Client) => Promise<T>) => base.como(id, fn)
const sha = (s: string) => createHash('sha256').update(s).digest('hex')

async function persona(rol: string | string[]): Promise<string> {
  const id = randomUUID()
  await base.admin.query('insert into auth.users (id) values ($1)', [id])
  for (const r of Array.isArray(rol) ? rol : [rol]) await base.admin.query('insert into wms.usuario_roles (user_id, rol) values ($1, $2)', [id, r])
  return id
}
const subir = (quien: string, tipo: string, alcance: string) =>
  como(quien, async (c) => (await c.query('select wms.subir_documento_regulatorio($1, $2, $3, $4, $5, $6, $7, $8, null, null) id', [tipo, alcance, 'doc.pdf', `docs/${randomUUID()}.pdf`, sha(randomUUID()), 1234, null, null])).rows[0].id as string)

/** Un producto con su registro sanitario, stock en un lote y una salida con todo conforme y su guía registrada. */
async function salidaConGuia(cantidad: number): Promise<{ salida: string; codigo: string; producto: string; lote: string; guia: string }> {
  n += 1
  const codigo = `DV-${n}-${randomUUID().slice(0, 4)}`
  const producto = `Producto devolución ${n}`
  const prod = (await uno(`insert into catalogo.productos (codigo, descripcion, unidad_medida) values ($1, $2, 'TABLETA') returning id`, [codigo, producto])).id as string
  await base.admin.query(`insert into wms.producto_regulatorio (producto_id, registro_sanitario, rs_vence, estado_validacion, creado_por, validado_por, validado_en) values ($1, 'EG-9', '2031-01-01', 'VALIDADO', $2, $2, now())`, [prod, dt])
  await subir(dt, 'REGISTRO_SANITARIO', prod)
  const lote = `LDV-${n}`
  const loteId = (await uno(`insert into wms.lotes (producto_id, codigo, vence, propietario_id) values ($1, $2, $3, $4) returning id`, [prod, lote, en(300), logissa])).id as string
  const pos = (await uno(`select codigo from wms.posiciones where codigo ~ '^F-[23]\\.' and activa order by codigo offset ($1::int % (select count(*) from wms.posiciones where codigo ~ '^F-[23]\\.' and activa)::int) limit 1`, [n - 1])).codigo as string
  const posId = await idPosicion(base.admin, pos)
  await como(base.personas.admin.id, (c) => postear(c, 'CARGA_INICIAL', [{ posicion_id: posId, producto_id: prod, lote_id: loteId, propietario_id: logissa, estado: 'APROBADO', origen: 'CARGA_INICIAL', procedencia_id: randomUUID(), delta: cantidad }]))
  const salida = await como(jt, async (c) => (await c.query(`select wms.crear_salida('DISTRIBUCION', 'VENTA', $1, $2::jsonb) id`, [logissa, JSON.stringify([{ producto_id: prod, cantidad }])])).rows[0].id as string)
  await como(jt, (c) => c.query('select * from wms.asignar_salida($1)', [salida]))
  const orden = await como(jt, async (c) => (await c.query('select wms.generar_orden_picking($1) id', [salida])).rows[0].id as string)
  const lineas = await q('select id, cantidad from wms.ordenes_picking_lineas where orden_id = $1 order by id', [orden])
  for (const l of lineas) await como(aux1, (c) => c.query('select wms.registrar_picking($1, $2, $3, $4)', [l.id, 'PICKEADA', l.cantidad, null]))
  for (const l of lineas) await como(sandra, (c) => c.query('select wms.dar_conformidad($1, $2, $3, null, $4)', [l.id, 'CONFORME', null, null]))
  const guia = `T009-${String(1000 + n).padStart(8, '0')}`
  await como(jt, (c) => c.query('select wms.registrar_gre($1, $2, $3)', [salida, guia, null]))
  return { salida, codigo, producto, lote, guia }
}

type Origen = Awaited<ReturnType<typeof salidaConGuia>>
const caso = (o: Origen, extra: { origen?: string; aDevolver: number; motivo: string; motivoTexto?: string; entregadoEn?: string; resolucion?: string }) => ({
  origen: extra.origen ?? 'RECHAZO_ENTREGA', ambito: 'LIMA', resolucion: extra.resolucion ?? 'NOTA_CREDITO', cliente: { ruc: '20610629793', nombre: 'BOTICA DE PRUEBA SAC' },
  salida_id: o.salida, entregado_en: extra.entregadoEn ?? null,
  lineas: [{ producto_codigo: o.codigo, producto: o.producto, lote: o.lote, vence: en(300), a_devolver: extra.aDevolver, motivo: extra.motivo, motivo_texto: extra.motivoTexto ?? null }],
})
const crear = (quien: string, p: object) => como(quien, async (c) => (await c.query('select wms.crear_caso_devolucion($1) r', [p])).rows[0].r as { id: string; numero: string; resultado: string; fuera72h: boolean; rechazo_total: boolean })
const leerCaso = (id: string) => uno('select * from wms.devolucion_casos where id = $1', [id])
// 0092: sin factura de origen, el caso aprobado avisa «complétala desde el caso» (INGRESO_A_MANO); esas pruebas lo dejan aparte
const avisos = (id: string) => q("select tipo, destino, mensaje, leido_en from wms.devolucion_avisos where caso_id = $1 and tipo <> 'INGRESO_A_MANO' order by creado_en", [id])
const lineasDe = (id: string) => q('select * from wms.devolucion_lineas where caso_id = $1 order by orden', [id])

beforeAll(async () => {
  base = await crearBaseDePrueba()
  logissa = await idPropietario(base.admin, 'LOGISSA')
  dt = base.personas.katia.id
  jt = await persona('jefe_transporte'); aux1 = await persona('auxiliar'); sandra = await persona(['asistente_dt', 'conformidad_despacho'])
  gestor = await persona('gestor_devoluciones'); gestor2 = await persona('gestor_devoluciones'); natalia = await persona('aprobador_devoluciones'); arlette = await persona('facturacion')
  await base.admin.query(`insert into wms.posiciones (codigo, rack, forma, tipo_area) values ('STG-8', 'S', 'PISO', 'DESPACHO') on conflict do nothing`)
  await base.admin.query(`update wms.parametros set valor = 'STG-8' where clave = 'posicion_despacho_defecto'`)
}, 120_000)
afterAll(async () => { await base?.cerrar() })

describe('0088 · casos de devolución', () => {
  it('sin el rol no se abre un caso; la búsqueda de la orden de origen trae la guía y lo despachado por lote', async () => {
    const o = await salidaConGuia(10)
    expect((await falla(crear(base.personas.sinRol.id, caso(o, { aDevolver: 1, motivo: 'ERROR_DESPACHO' })))).message).toMatch(/permiso/)
    expect((await falla(crear(natalia, caso(o, { aDevolver: 1, motivo: 'ERROR_DESPACHO' })))).message).toMatch(/permiso/)
    const ordenes = await como(gestor, async (c) => (await c.query('select wms.orden_para_devolucion($1) r', [o.guia])).rows[0].r as { salida_id: string; guia: string; lineas: { lote: string; cantidad: number }[] }[])
    expect(ordenes.find((x) => x.salida_id === o.salida)).toMatchObject({ guia: o.guia, lineas: [expect.objectContaining({ lote: o.lote, cantidad: 10 })] })
  })

  it('rechazo parcial en la entrega con «Error de despacho»: la matriz lo aprueba sola, toma lo despachado de la guía y no crea tarea de baja', async () => {
    const o = await salidaConGuia(10)
    const r = await crear(gestor, caso(o, { aDevolver: 4, motivo: 'ERROR_DESPACHO' }))
    expect(r).toMatchObject({ resultado: 'AUTOMATICA', fuera72h: false, rechazo_total: false })
    expect(r.numero).toMatch(/^DEV-\d{4}-\d{5}$/)
    const c = await leerCaso(r.id)
    expect(c).toMatchObject({ estado: 'APROBADO', decision_resultado: 'AUTOMATICA', guia: o.guia, salida_id: o.salida })
    expect((await lineasDe(r.id))[0]).toMatchObject({ despachada: 10, aceptada: 6, a_devolver: 4, guia: o.guia })
    expect(await avisos(r.id)).toEqual([])
    expect((await q('select * from wms.devolucion_tareas where caso_id = $1', [r.id]))).toHaveLength(0)
    expect((await falla(crear(gestor, caso(o, { aDevolver: 11, motivo: 'ERROR_DESPACHO' })))).message).toMatch(/más de lo despachado \(10\)/)
    expect((await falla(crear(gestor, caso(o, { aDevolver: 1, motivo: 'OTROS' })))).message).toMatch(/obliga a escribir el motivo/)
  })

  it('excepción por «Vencido»: va a Natalia (aviso en la bandeja) y ella la aprueba; el aviso queda leído y se avisa a los gestores', async () => {
    const o = await salidaConGuia(8)
    const r = await crear(gestor, caso(o, { aDevolver: 2, motivo: 'VENCIDO' }))
    expect(r.resultado).toBe('EXCEPCION')
    expect(await leerCaso(r.id)).toMatchObject({ estado: 'POR_APROBAR', decision_resultado: null })
    const ev = (await leerCaso(r.id)).evaluacion as { reglas: { regla: string; cumple: boolean }[] }
    expect(ev.reglas.find((x) => x.regla === 'MOTIVO')).toMatchObject({ cumple: false })
    expect(await avisos(r.id)).toEqual([expect.objectContaining({ tipo: 'POR_APROBAR', destino: 'aprobador_devoluciones', leido_en: null })])
    expect((await falla(como(aux1, (c) => c.query('select wms.decidir_excepcion_devolucion($1, true, null)', [r.id])))).message).toMatch(/permiso/)
    await como(natalia, (c) => c.query('select wms.decidir_excepcion_devolucion($1, true, null)', [r.id]))
    expect(await leerCaso(r.id)).toMatchObject({ estado: 'APROBADO', decision_resultado: 'EXCEPCION_APROBADA', decision_por: natalia })
    const a = await avisos(r.id)
    expect(a[0].leido_en).not.toBeNull()
    expect(a[1]).toMatchObject({ tipo: 'APROBADO', destino: 'gestor_devoluciones' })
    expect((await falla(como(natalia, (c) => c.query('select wms.decidir_excepcion_devolucion($1, true, null)', [r.id])))).message).toMatch(/no está por aprobar/)
  })

  it('recojo posterior «Fuera de 72 h»: va a excepción, nunca se rechaza sola; rechazarla exige motivo y lo guarda', async () => {
    const o = await salidaConGuia(6)
    const hace4dias = new Date(Date.now() - 4 * 86_400_000).toISOString()
    const r = await crear(gestor, caso(o, { origen: 'RECOJO_POSTERIOR', aDevolver: 2, motivo: 'ERROR_PEDIDO', entregadoEn: hace4dias }))
    expect(r).toMatchObject({ resultado: 'EXCEPCION', fuera72h: true })
    expect(await leerCaso(r.id)).toMatchObject({ estado: 'POR_APROBAR', fuera_72h: true })
    expect((await avisos(r.id))[0].mensaje).toMatch(/Fuera de 72 h/)
    // el mismo recojo dentro de las 72 h se aprueba solo
    const dentro = await crear(gestor, caso(o, { origen: 'RECOJO_POSTERIOR', aDevolver: 1, motivo: 'ERROR_PEDIDO', entregadoEn: new Date(Date.now() - 3_600_000).toISOString() }))
    expect(dentro).toMatchObject({ resultado: 'AUTOMATICA', fuera72h: false })
    expect((await falla(como(gestor2, (c) => c.query('select wms.decidir_excepcion_devolucion($1, false, $2)', [r.id, '  '])))).message).toMatch(/por qué no procede/)
    await como(gestor2, (c) => c.query('select wms.decidir_excepcion_devolucion($1, false, $2)', [r.id, 'El cliente pidió fuera de plazo sin sustento']))
    expect(await leerCaso(r.id)).toMatchObject({ estado: 'RECHAZADO', decision_resultado: 'RECHAZADA', decision_motivo: 'El cliente pidió fuera de plazo sin sustento' })
    expect((await falla(como(gestor, (c) => c.query('select wms.registrar_conteo_devolucion($1, $2)', [r.id, '[]'])))).message).toMatch(/caso aprobado/)
  })

  it('conteo y verificación por OTRA persona: quien contó no verifica; al verificar se avisa a Facturación; luego Arlette registra la nota', async () => {
    const o = await salidaConGuia(10)
    const r = await crear(gestor, caso(o, { aDevolver: 5, motivo: 'ERROR_DESPACHO' }))
    const [l] = await lineasDe(r.id)
    expect((await falla(como(gestor, (c) => c.query('select wms.registrar_conteo_devolucion($1, $2)', [r.id, JSON.stringify([{ linea_id: l.id, recibida: 4 }])])))).message).toMatch(/estado exterior/)
    await como(gestor, (c) => c.query('select wms.registrar_conteo_devolucion($1, $2)', [r.id, JSON.stringify([{ linea_id: l.id, recibida: 4, estado_exterior: 'EMPAQUE_DANADO' }])]))
    expect(await leerCaso(r.id)).toMatchObject({ estado: 'CONTADO', conteo_por: gestor })
    expect((await lineasDe(r.id))[0]).toMatchObject({ recibida: 4, estado_exterior: 'EMPAQUE_DANADO' })
    // la nota no va antes de la verificación
    expect((await falla(como(arlette, (c) => c.query('select wms.registrar_nota_devolucion($1, $2, $3, null)', [r.id, 'FC01-1', hoy])))).message).toMatch(/después del conteo verificado/)
    expect((await falla(como(gestor, (c) => c.query('select wms.verificar_conteo_devolucion($1)', [r.id])))).message).toMatch(/Verifica otra persona/)
    expect(await avisos(r.id)).toEqual([])
    // el almacén también puede verificar (no es quien contó)
    await como(aux1, (c) => c.query('select wms.verificar_conteo_devolucion($1)', [r.id]))
    expect(await leerCaso(r.id)).toMatchObject({ estado: 'VERIFICADO', verificado_por: aux1 })
    const [aviso] = await avisos(r.id)
    expect(aviso).toMatchObject({ tipo: 'CONTEO_VERIFICADO', destino: 'facturacion', leido_en: null })
    expect(aviso.mensaje).toMatch(/esperado 5, recibido 4/)
    // la base tampoco acepta que la misma persona cuente y verifique
    await expect(q('update wms.devolucion_casos set verificado_por = conteo_por where id = $1', [r.id])).rejects.toThrow()

    // nota de crédito: solo Facturación; número con serie; el envío no antes de la fecha; con el envío cierra lo comercial y el aviso queda leído
    expect((await falla(como(gestor, (c) => c.query('select wms.registrar_nota_devolucion($1, $2, $3, null)', [r.id, 'FC01-1', hoy])))).message).toMatch(/permiso/)
    expect((await falla(como(arlette, (c) => c.query('select wms.registrar_nota_devolucion($1, $2, $3, null)', [r.id, '123', hoy])))).message).toMatch(/serie y el número/)
    expect((await falla(como(arlette, (c) => c.query('select wms.registrar_nota_devolucion($1, $2, $3, $4)', [r.id, 'FC01-77', hoy, `${en(-1)}T10:00:00-05:00`])))).message).toMatch(/anterior a la fecha/)
    await como(arlette, (c) => c.query('select wms.registrar_nota_devolucion($1, $2, $3, null)', [r.id, 'fc01-77', hoy]))
    expect(await leerCaso(r.id)).toMatchObject({ nota_numero: 'FC01-77', cierre_comercial_tipo: null, nota_enviada_en: null })
    await como(arlette, (c) => c.query('select wms.registrar_nota_devolucion($1, $2, $3, $4)', [r.id, 'FC01-77', hoy, new Date().toISOString()]))
    expect(await leerCaso(r.id)).toMatchObject({ nota_numero: 'FC01-77', cierre_comercial_tipo: 'NOTA' })
    expect((await avisos(r.id))[0].leido_en).not.toBeNull()
    expect((await falla(como(arlette, (c) => c.query('select wms.registrar_nota_devolucion($1, $2, $3, null)', [r.id, 'FC01-78', hoy])))).message).toMatch(/ya está registrada y enviada/)
    const tipos = (await q('select tipo from wms.devolucion_eventos where caso_id = $1 order by en, tipo', [r.id])).map((x) => x.tipo)
    expect(tipos).toEqual(expect.arrayContaining(['CREADO', 'APROBADO_AUTOMATICO', 'CONTADO', 'VERIFICADO', 'NOTA_REGISTRADA', 'NOTA_ENVIADA']))
    // el historial no se cambia ni se borra
    await expect(q('update wms.devolucion_eventos set detalle = $2 where caso_id = $1', [r.id, 'x'])).rejects.toThrow(/no se cambia/)
    await expect(q('delete from wms.devolucion_casos where id = $1', [r.id])).rejects.toThrow(/nada se borra/)
  })

  it('bandeja: el aviso lo marca leído quien tiene el rol de destino, no otro', async () => {
    const o = await salidaConGuia(3)
    const r = await crear(gestor, caso(o, { aDevolver: 1, motivo: 'VENCIDO' }))
    const id = (await uno("select id from wms.devolucion_avisos where caso_id = $1 and tipo <> 'INGRESO_A_MANO'", [r.id])).id as string
    expect((await falla(como(arlette, (c) => c.query('select wms.marcar_aviso_devolucion($1)', [id])))).message).toMatch(/no es para ti/)
    await como(natalia, (c) => c.query('select wms.marcar_aviso_devolucion($1)', [id]))
    expect((await uno('select leido_por from wms.devolucion_avisos where id = $1', [id])).leido_por).toBe(natalia)
  })

  it('tarea «Dar de baja la guía»: solo en el rechazo total; la cierra un gestor con fecha no futura', async () => {
    const parcial = await salidaConGuia(5)
    const rp = await crear(gestor, caso(parcial, { aDevolver: 4, motivo: 'DETERIORADO' }))
    expect(rp.rechazo_total).toBe(false)
    expect((await falla(como(gestor, (c) => c.query('select wms.cerrar_tarea_baja_guia($1, $2)', [rp.id, hoy])))).message).toMatch(/solo el rechazo total/)
    // un recojo posterior de todo lo despachado no es rechazo total
    const recojo = await crear(gestor, caso(parcial, { origen: 'RECOJO_POSTERIOR', aDevolver: 5, motivo: 'ERROR_PEDIDO', entregadoEn: new Date().toISOString() }))
    expect(recojo.rechazo_total).toBe(false)

    const total = await salidaConGuia(5)
    const rt = await crear(gestor, caso(total, { aDevolver: 5, motivo: 'DETERIORADO' }))
    expect(rt).toMatchObject({ rechazo_total: true, resultado: 'AUTOMATICA' })
    expect(await q('select tipo, cerrada_en from wms.devolucion_tareas where caso_id = $1', [rt.id])).toEqual([{ tipo: 'BAJA_GUIA', cerrada_en: null }])
    expect((await lineasDe(rt.id))[0]).toMatchObject({ despachada: 5, aceptada: 0 })
    expect((await falla(como(natalia, (c) => c.query('select wms.cerrar_tarea_baja_guia($1, $2)', [rt.id, hoy])))).message).toMatch(/permiso/)
    expect((await falla(como(gestor, (c) => c.query('select wms.cerrar_tarea_baja_guia($1, $2)', [rt.id, en(1)])))).message).toMatch(/no puede ser futura/)
    await como(gestor2, (c) => c.query('select wms.cerrar_tarea_baja_guia($1, $2)', [rt.id, hoy]))
    const t = await uno('select fecha_baja, cerrada_por from wms.devolucion_tareas where caso_id = $1', [rt.id])
    expect(t.cerrada_por).toBe(gestor2)
    expect(new Date(t.fecha_baja).toLocaleDateString('en-CA')).toBe(hoy)
    expect((await falla(como(gestor, (c) => c.query('select wms.cerrar_tarea_baja_guia($1, $2)', [rt.id, hoy])))).message).toMatch(/ya está registrada/)
  })
})

// ── Fase B (misma 0088): recojo en Lima, enlace de provincia (anon), hitos de Green, canje y nota demorada ──────────────────────────────────────────
async function anon<T>(fn: () => Promise<T>): Promise<T> { await base.admin.query('set role anon'); try { return await fn() } finally { await base.admin.query('reset role') } }
type RespEnlace = { estado: string; numero?: string; resultado?: string; mensaje?: string; espera_segundos?: number; caso?: { numero: string; lineas: { id: string; despachada: number; lote: string }[] } }
const porEnlace = (token: string, ruc: string, ip: string) => anon(async () => (await base.admin.query('select wms.devolucion_por_enlace($1, $2, $3) r', [token, ruc, ip])).rows[0].r as RespEnlace)
const enviar = (token: string, ruc: string, p: object, ip: string) => anon(async () => (await base.admin.query('select wms.enviar_devolucion_por_enlace($1, $2, $3, $4) r', [token, ruc, p, ip])).rows[0].r as RespEnlace)
const RUC = '20610629793'

describe('0088 fase B · recojo posterior en Lima', () => {
  it('no se cuenta sin el retiro: primero «Programar el recojo» (no en el pasado, se puede reprogramar) y luego «Registrar el retiro» (no futuro)', async () => {
    const o = await salidaConGuia(6)
    const r = await crear(gestor, caso(o, { origen: 'RECOJO_POSTERIOR', aDevolver: 2, motivo: 'ERROR_PEDIDO', entregadoEn: new Date(Date.now() - 3_600_000).toISOString() }))
    expect(r.resultado).toBe('AUTOMATICA')
    const [l] = await lineasDe(r.id)
    const conteo = JSON.stringify([{ linea_id: l.id, recibida: 2, estado_exterior: 'BUEN_ESTADO' }])
    expect((await falla(como(gestor, (c) => c.query('select wms.registrar_conteo_devolucion($1, $2)', [r.id, conteo])))).message).toMatch(/Primero registra el retiro/)
    expect((await falla(como(gestor, (c) => c.query('select wms.registrar_retiro_devolucion($1, $2)', [r.id, hoy])))).message).toMatch(/Primero programa el recojo/)
    expect((await falla(como(natalia, (c) => c.query('select wms.programar_recojo_devolucion($1, $2)', [r.id, en(1)])))).message).toMatch(/permiso/)
    expect((await falla(como(gestor, (c) => c.query('select wms.programar_recojo_devolucion($1, $2)', [r.id, en(-1)])))).message).toMatch(/no puede ser pasada/)
    await como(gestor, (c) => c.query('select wms.programar_recojo_devolucion($1, $2)', [r.id, en(2)]))
    await como(gestor2, (c) => c.query('select wms.programar_recojo_devolucion($1, $2)', [r.id, en(1)]))
    expect(new Date((await leerCaso(r.id)).recojo_fecha).toISOString().slice(0, 10)).toBe(en(1))
    expect((await falla(como(gestor, (c) => c.query('select wms.registrar_retiro_devolucion($1, $2)', [r.id, en(1)])))).message).toMatch(/no puede ser futura/)
    await como(gestor, (c) => c.query('select wms.registrar_retiro_devolucion($1, $2)', [r.id, hoy]))
    expect((await leerCaso(r.id)).retirado_en).not.toBeNull()
    expect((await falla(como(gestor, (c) => c.query('select wms.programar_recojo_devolucion($1, $2)', [r.id, en(3)])))).message).toMatch(/ya se retiró/)
    await como(gestor, (c) => c.query('select wms.registrar_conteo_devolucion($1, $2)', [r.id, conteo]))
    expect(await leerCaso(r.id)).toMatchObject({ estado: 'CONTADO' })
    const tipos = (await q('select tipo from wms.devolucion_eventos where caso_id = $1 order by en', [r.id])).map((x) => x.tipo)
    expect(tipos).toEqual(expect.arrayContaining(['RECOJO_PROGRAMADO', 'RECOJO_REPROGRAMADO', 'RETIRADO', 'CONTADO']))
    // un rechazo en la entrega no tiene recojo
    const rr = await crear(gestor, caso(o, { aDevolver: 1, motivo: 'ERROR_DESPACHO' }))
    expect((await falla(como(gestor, (c) => c.query('select wms.programar_recojo_devolucion($1, $2)', [rr.id, en(1)])))).message).toMatch(/recojo posterior en Lima/)
  })
})

describe('0088 fase B · provincia: enlace público, hitos de Green', () => {
  it('el caso nace esperando al cliente con las líneas de la guía en 0; el enlace solo lo genera un gestor y en la base queda el hash', async () => {
    const o = await salidaConGuia(8)
    const p = { origen: 'RECOJO_POSTERIOR', ambito: 'PROVINCIA', resolucion: 'NOTA_CREDITO', cliente: { ruc: RUC, nombre: 'BOTICA DE PROVINCIA SAC' }, salida_id: o.salida, esperar_cliente: true, lineas: [] }
    expect((await falla(crear(gestor, { ...p, ambito: 'LIMA' }))).message).toMatch(/recojo de provincia/)
    const r = await crear(gestor, p)
    expect(r.resultado).toBe('ESPERANDO_CLIENTE')
    expect(await leerCaso(r.id)).toMatchObject({ estado: 'ESPERANDO_CLIENTE', guia: o.guia })
    expect(await lineasDe(r.id)).toEqual([expect.objectContaining({ despachada: 8, a_devolver: 0, motivo: null, lote: o.lote })])
    expect((await falla(como(natalia, (c) => c.query('select wms.crear_enlace_devolucion($1)', [r.id])))).message).toMatch(/permiso/)
    const e1 = await como(gestor, async (c) => (await c.query('select wms.crear_enlace_devolucion($1) r', [r.id])).rows[0].r as { token: string })
    const e2 = await como(gestor, async (c) => (await c.query('select wms.crear_enlace_devolucion($1) r', [r.id])).rows[0].r as { token: string; vence_en: string })
    const guardados = await q('select token_hash, revocado_en from wms.devolucion_enlaces where caso_id = $1 order by creado_en', [r.id])
    expect(guardados).toHaveLength(2)
    expect(guardados.map((x) => x.token_hash)).toEqual(expect.arrayContaining([sha(e1.token), sha(e2.token)]))
    expect(guardados.some((x) => x.revocado_en !== null)).toBe(true) // el anterior queda revocado
    expect(Date.parse(e2.vence_en) - Date.now()).toBeGreaterThan(6 * 86_400_000) // 7 días por parámetro
    const ip = '10.9.0.1'
    expect(await porEnlace(e1.token, RUC, ip)).toEqual({ estado: 'NO_ENCONTRADO' }) // revocado: la misma respuesta
    expect(await porEnlace(e2.token, '20100000029', ip)).toEqual({ estado: 'NO_ENCONTRADO' }) // RUC de otro
    const ok = await porEnlace(e2.token, RUC, ip)
    expect(ok).toMatchObject({ estado: 'OK', caso: { numero: r.numero, lineas: [expect.objectContaining({ despachada: 8, lote: o.lote })] } })
    expect(JSON.stringify(ok)).not.toMatch(/creado_por|salida_id|precio/)

    // envío inválido: no deja nada a medias ni cuenta como intento fallido
    const linea = ok.caso!.lineas[0].id
    const envio = (cantidad: number, extra: object = {}) => ({ acepta_condiciones: true, contacto: { nombre: 'Ana Torres', celular: '987 654 321' }, recojo: { direccion: 'Jr. Lima 123', distrito: 'Cercado', provincia: 'Arequipa' },
      lineas: [{ linea_id: linea, cantidad, lote: o.lote, vence: en(200), motivo: 'ERROR_PEDIDO' }], ...extra })
    expect(await enviar(e2.token, RUC, envio(9), ip)).toMatchObject({ estado: 'INVALIDO', mensaje: expect.stringMatching(/mayor que la despachada \(8\)/) })
    expect(await enviar(e2.token, RUC, envio(2, { acepta_condiciones: false }), ip)).toMatchObject({ estado: 'INVALIDO', mensaje: expect.stringMatching(/condiciones/) })
    expect(await enviar(e2.token, RUC, envio(2, { contacto: { nombre: 'Ana', celular: '123' } }), ip)).toMatchObject({ estado: 'INVALIDO', mensaje: expect.stringMatching(/celular de 9/) })
    expect((await lineasDe(r.id))[0]).toMatchObject({ a_devolver: 0, motivo: null })
    const enviado = await enviar(e2.token, RUC, envio(3), ip)
    expect(enviado).toMatchObject({ estado: 'OK', numero: r.numero, resultado: 'AUTOMATICA', correo: 'devoluciones@logisalud.com' })
    expect(await leerCaso(r.id)).toMatchObject({ estado: 'APROBADO', decision_resultado: 'AUTOMATICA', contacto: expect.objectContaining({ celular: '987654321' }), recojo: expect.objectContaining({ provincia: 'Arequipa' }) })
    expect((await lineasDe(r.id))[0]).toMatchObject({ a_devolver: 3, motivo: 'ERROR_PEDIDO' })
    expect((await avisos(r.id)).map((a) => `${a.tipo}:${a.destino}`)).toEqual(['CLIENTE_ENVIO:gestor_devoluciones'])
    // ya enviado: el enlace dice que ya llegó y no deja reenviar
    expect(await porEnlace(e2.token, RUC, ip)).toMatchObject({ estado: 'ENVIADO', numero: r.numero })
    expect(await enviar(e2.token, RUC, envio(1), ip)).toMatchObject({ estado: 'ENVIADO' })
    expect((await falla(como(gestor, (c) => c.query('select wms.crear_enlace_devolucion($1)', [r.id])))).message).toMatch(/espera al cliente/)

    // hitos de Green en orden, con ticket; el conteo espera la entrega en Lurín
    const hito = (h: string, fecha: string, ticket = 'GR-100', quien = gestor) => como(quien, (c) => c.query('select wms.registrar_hito_devolucion($1, $2, $3, $4)', [r.id, h, fecha, ticket]))
    expect((await falla(hito('RECOJO', hoy))).message).toMatch(/Primero va «Solicitud a Green»/)
    expect((await falla(hito('SOLICITUD', hoy, ' '))).message).toMatch(/ticket/)
    expect((await falla(hito('SOLICITUD', en(1)))).message).toMatch(/futura/)
    expect((await falla(hito('SOLICITUD', hoy, 'GR-1', arlette))).message).toMatch(/permiso/)
    await hito('SOLICITUD', en(-3)); await hito('RECOJO', en(-2))
    expect((await falla(hito('LLEGADA_AGENCIA_LIMA', en(-4)))).message).toMatch(/anterior al hito previo/)
    await hito('LLEGADA_AGENCIA_LIMA', en(-1))
    const [l] = await lineasDe(r.id)
    const conteo = JSON.stringify([{ linea_id: l.id, recibida: 3, estado_exterior: 'BUEN_ESTADO' }])
    expect((await falla(como(gestor, (c) => c.query('select wms.registrar_conteo_devolucion($1, $2)', [r.id, conteo])))).message).toMatch(/entrega de Green en Lurín/)
    await hito('ENTREGA_LURIN', hoy)
    expect((await falla(hito('ENTREGA_LURIN', hoy))).message).toMatch(/Ya están todos/)
    await expect(q('update wms.devolucion_hitos set ticket = $2 where caso_id = $1', [r.id, 'x'])).rejects.toThrow(/no se cambia/)
    await como(gestor, (c) => c.query('select wms.registrar_conteo_devolucion($1, $2)', [r.id, conteo]))
    expect(await leerCaso(r.id)).toMatchObject({ estado: 'CONTADO' })
  })

  it('el enlace vencido responde igual que uno que no existe; demasiados fallos con el mismo enlace piden esperar', async () => {
    const o = await salidaConGuia(4)
    const r = await crear(gestor, { origen: 'RECOJO_POSTERIOR', ambito: 'PROVINCIA', resolucion: 'NOTA_CREDITO', cliente: { ruc: RUC, nombre: 'BOTICA DE PROVINCIA SAC' }, salida_id: o.salida, esperar_cliente: true, lineas: [] })
    const { token } = await como(gestor, async (c) => (await c.query('select wms.crear_enlace_devolucion($1) r', [r.id])).rows[0].r as { token: string })
    for (let i = 0; i < 5; i++) expect(await porEnlace(token, '20100000029', `10.9.1.${i}`)).toEqual({ estado: 'NO_ENCONTRADO' })
    expect(await porEnlace(token, RUC, '10.9.1.99')).toMatchObject({ estado: 'ESPERA', espera_segundos: expect.any(Number) })
    await q(`delete from wms.seguimiento_intentos where clave like 'devolucion:%'`)
    await q(`update wms.devolucion_enlaces set creado_en = now() - interval '9 days', vence_en = now() - interval '1 day' where caso_id = $1`, [r.id])
    expect(await porEnlace(token, RUC, '10.9.2.1')).toEqual({ estado: 'NO_ENCONTRADO' })
  })
})

describe('0088 fase B · canje y nota demorada', () => {
  it('canje: siempre excepción; con el conteo verificado se avisa al gestor, no se registra nota y el canje cierra lo comercial', async () => {
    const o = await salidaConGuia(6)
    const r = await crear(gestor, caso(o, { aDevolver: 2, motivo: 'ERROR_DESPACHO', resolucion: 'CANJE' }))
    expect(r.resultado).toBe('EXCEPCION')
    await como(natalia, (c) => c.query('select wms.decidir_excepcion_devolucion($1, true, null)', [r.id]))
    const [l] = await lineasDe(r.id)
    await como(gestor, (c) => c.query('select wms.registrar_conteo_devolucion($1, $2)', [r.id, JSON.stringify([{ linea_id: l.id, recibida: 2, estado_exterior: 'BUEN_ESTADO' }])]))
    expect((await falla(como(gestor, (c) => c.query('select wms.registrar_canje_devolucion($1, $2, $3, $4)', [r.id, 'a', 'b', 'c'])))).message).toMatch(/después del conteo verificado/)
    await como(aux1, (c) => c.query('select wms.verificar_conteo_devolucion($1)', [r.id]))
    expect((await avisos(r.id)).filter((a) => a.tipo === 'CONTEO_VERIFICADO').map((a) => a.destino)).toEqual(['gestor_devoluciones'])
    expect((await falla(como(arlette, (c) => c.query('select wms.registrar_nota_devolucion($1, $2, $3, null)', [r.id, 'FC01-9', hoy])))).message).toMatch(/canje/)
    expect((await falla(como(gestor, (c) => c.query('select wms.registrar_canje_devolucion($1, $2, $3, $4)', [r.id, 'Producto X lote 1', 'Producto X lote 2', ' '])))).message).toMatch(/documento/)
    await como(gestor, (c) => c.query('select wms.registrar_canje_devolucion($1, $2, $3, $4)', [r.id, 'Producto X lote 1', 'Producto X lote 2', 'TTT1-00000999']))
    expect(await leerCaso(r.id)).toMatchObject({ cierre_comercial_tipo: 'CANJE', canje: expect.objectContaining({ documento: 'TTT1-00000999' }) })
    expect((await falla(como(gestor, (c) => c.query('select wms.registrar_canje_devolucion($1, $2, $3, $4)', [r.id, 'a', 'b', 'c'])))).message).toMatch(/ya está cerrado/)
  })

  it('nota demorada: pasados 2 días hábiles del conteo verificado sin enviar la nota, un aviso a Natalia y a los gestores (una sola vez)', async () => {
    expect((await uno(`select valor from wms.parametros where clave = 'devolucion_dias_alerta_nc'`)).valor).toBe('2')
    expect((await uno(`select valor from wms.parametros where clave = 'devolucion_correo'`)).valor).toBe('devoluciones@logisalud.com')
    expect((await uno(`select nota from wms.parametros where clave = 'devolucion_formato_codigo_poe'`)).nota).toMatch(/por confirmar con Katia/)
    const o = await salidaConGuia(4)
    const r = await crear(gestor, caso(o, { aDevolver: 1, motivo: 'ERROR_DESPACHO' }))
    const [l] = await lineasDe(r.id)
    await como(gestor, (c) => c.query('select wms.registrar_conteo_devolucion($1, $2)', [r.id, JSON.stringify([{ linea_id: l.id, recibida: 1, estado_exterior: 'BUEN_ESTADO' }])]))
    await como(aux1, (c) => c.query('select wms.verificar_conteo_devolucion($1)', [r.id]))
    expect((await falla(como(aux1, (c) => c.query('select wms.revisar_notas_demoradas()')))).message).toMatch(/permiso/)
    await como(natalia, (c) => c.query('select wms.revisar_notas_demoradas()'))
    expect((await avisos(r.id)).filter((a) => a.tipo === 'NOTA_DEMORADA')).toHaveLength(0) // recién verificado
    await q(`update wms.devolucion_casos set verificado_en = now() - interval '10 days' where id = $1`, [r.id])
    const n = await como(arlette, async (c) => Number((await c.query('select wms.revisar_notas_demoradas() n')).rows[0].n))
    expect(n).toBeGreaterThanOrEqual(1)
    expect((await avisos(r.id)).filter((a) => a.tipo === 'NOTA_DEMORADA').map((a) => a.destino).sort()).toEqual(['aprobador_devoluciones', 'gestor_devoluciones'])
    await como(natalia, (c) => c.query('select wms.revisar_notas_demoradas()'))
    expect((await avisos(r.id)).filter((a) => a.tipo === 'NOTA_DEMORADA')).toHaveLength(2)
  })
})

// 0073 · Reglas 3 y 6 de Gerencia (28-nov-2026): la tarea de traslado a Aprobados nace al aprobar el lote y se cierra con lo verificado;
// la firma guardada solo la aplica su dueño con su sesión (auth.uid()) y se puede reemplazar.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { type BaseDePrueba, crearBaseDePrueba, falla, idPosicion } from './helpers'
import { ayudasDeIngreso } from './ingreso-ayudas'

const j = JSON.stringify
const firma = (c: string) => `firmas/${c.repeat(16)}-${c.repeat(64)}.png`
let base: BaseDePrueba
beforeAll(async () => { base = await crearBaseDePrueba({ piloto: true }) }, 180_000)
afterAll(async () => { await base?.cerrar() })
const P = () => base.personas

async function aprobado(lote: string, cantidad = 6) {
  const a = ayudasDeIngreso(base)
  const x = await a.compra({ producto: base.productos.dapa, cantidad, lote })
  await a.llenar(x.org)
  await base.como(P().katia.id, (c) => c.query(`select wms.firmar_acta_organoleptica($1, 'APROBADO', null)`, [x.org]))
  const tarea = (await base.admin.query('select * from wms.tareas_traslado where acta_organoleptica_id = $1', [x.org])).rows[0]
  return { a, x, tarea }
}

describe('regla 3 · tarea «Mover a su ubicación definitiva»', () => {
  it('al aprobar nace una tarea por lote con su hora, y el Jefe de Almacén recibe el aviso al instante', async () => {
    const { tarea } = await aprobado('L-TR-1', 6)
    expect(tarea).toMatchObject({ cantidad: 6, cerrada_en: null })
    expect(tarea.creada_en).toBeTruthy()
    const alerta = (await base.admin.query(`select * from wms.alertas where clave = $1`, [`traslado-tarea:${tarea.id}`])).rows[0]
    expect(alerta).toMatchObject({ tipo: 'TRASLADO_POR_HACER', destinatario_rol: 'jefe_almacen', estado: 'ABIERTA' })
    // Los jefes y auxiliares la leen (RLS: personal del WMS)
    expect((await base.como(P().aux.id, async (c) => (await c.query('select count(*)::int n from wms.tareas_traslado where id = $1', [tarea.id])).rows[0].n))).toBe(1)
  })

  it('rechazar no crea tarea', async () => {
    const a = ayudasDeIngreso(base)
    const x = await a.compra({ producto: base.productos.dapa, cantidad: 2, lote: 'L-TR-NO' })
    await a.llenar(x.org)
    await base.como(P().katia.id, (c) => c.query(`select wms.firmar_acta_organoleptica($1, 'BAJA', 'Envase roto')`, [x.org]))
    expect((await base.admin.query('select count(*)::int n from wms.tareas_traslado where acta_organoleptica_id = $1', [x.org])).rows[0].n).toBe(0)
  })

  it('mientras no se traslade no se puede reservar ni picar; lo ejecuta un auxiliar, lo verifica otra persona y la tarea se cierra', async () => {
    const { tarea } = await aprobado('L-TR-2', 5)
    const logissa = tarea.propietario_id
    const disp = async () => (await base.como(P().charlie.id, (c) => c.query('select * from wms.disponibilidad_por_lote($1, $2) where lote_id = $3', [logissa, tarea.producto_id, tarea.lote_id]))).rows
    const candidatos = async () => (await base.admin.query('select * from wms._candidatos($1, $2) where lote_id = $3', [logissa, tarea.producto_id, tarea.lote_id])).rows
    expect(await candidatos()).toHaveLength(0)
    expect(await disp()).toHaveLength(0)

    const origen = (await base.admin.query(`select s.posicion_id from wms.saldos s where s.procedencia_id = $1 and s.estado = 'APROBADO' and s.cantidad > 0`, [tarea.procedencia_id])).rows[0].posicion_id
    const destino = (await base.admin.query(`select p.id from wms.posiciones p where p.tipo_area = 'APROBADOS' and p.activa and wms.posicion_acepta(p.id, $1, current_date)
       and not exists (select 1 from wms.saldos s where s.posicion_id = p.id and s.cantidad > 0) order by p.codigo limit 1`, [logissa])).rows[0].id
    const linea = { desde_posicion_id: origen, hasta_posicion_id: destino, lote_id: tarea.lote_id, estado: 'APROBADO', procedencia_id: tarea.procedencia_id, cantidad: 5 }
    const orden = await base.como(P().aux.id, async (c) => (await c.query(`select wms.ejecutar_movimiento($1::jsonb, 'Salida de Cuarentena') id`, [j([linea])])).rows[0].id as string)
    // Ejecutado pero sin verificar: la tarea sigue abierta
    expect((await base.admin.query('select cerrada_en from wms.tareas_traslado where id = $1', [tarea.id])).rows[0].cerrada_en).toBeNull()
    // Quien ejecutó no verifica lo suyo
    expect((await falla(base.como(P().aux.id, (c) => c.query('select wms.confirmar_movimiento($1)', [orden])))).message).toMatch(/no puede ser quien ejecutó/)
    await base.como(P().charlie.id, (c) => c.query('select wms.confirmar_movimiento($1)', [orden]))
    const cerrada = (await base.admin.query('select * from wms.tareas_traslado where id = $1', [tarea.id])).rows[0]
    expect(cerrada.cerrada_en).not.toBeNull()
    expect(cerrada.orden_movimiento_id).toBe(orden)
    expect((await base.admin.query(`select estado from wms.alertas where clave = $1`, [`traslado-tarea:${tarea.id}`])).rows[0].estado).toBe('ATENDIDA')
    // Ya en Aprobados: ahora sí se puede reservar y picar
    expect((await candidatos())[0]).toMatchObject({ disponible: 5 })
  })

  it('un traslado parcial deja la tarea abierta', async () => {
    const { tarea } = await aprobado('L-TR-3', 8)
    const origen = (await base.admin.query(`select s.posicion_id from wms.saldos s where s.procedencia_id = $1 and s.estado = 'APROBADO' and s.cantidad > 0`, [tarea.procedencia_id])).rows[0].posicion_id
    const destino = await idPosicion(base.admin, (await base.admin.query(`select p.codigo from wms.posiciones p where p.tipo_area = 'APROBADOS' and p.activa and wms.posicion_acepta(p.id, $1, current_date) order by p.codigo limit 1`, [tarea.propietario_id])).rows[0].codigo)
    const orden = await base.como(P().aux.id, async (c) => (await c.query(`select wms.ejecutar_movimiento($1::jsonb, 'Salida de Cuarentena') id`,
      [j([{ desde_posicion_id: origen, hasta_posicion_id: destino, lote_id: tarea.lote_id, estado: 'APROBADO', procedencia_id: tarea.procedencia_id, cantidad: 3 }])])).rows[0].id as string)
    await base.como(P().charlie.id, (c) => c.query('select wms.confirmar_movimiento($1)', [orden]))
    expect((await base.admin.query('select cerrada_en from wms.tareas_traslado where id = $1', [tarea.id])).rows[0].cerrada_en).toBeNull()
  })

  it('nadie escribe la tabla de tareas directamente ni llama a sus ayudantes', async () => {
    expect((await falla(base.como(P().charlie.id, (c) => c.query(`update wms.tareas_traslado set cerrada_en = now()`)))).message).toMatch(/permission denied/)
    expect((await falla(base.como(P().charlie.id, (c) => c.query(`select wms._cerrar_tareas_traslado(null)`)))).message).toMatch(/permission denied/)
  })
})

describe('regla 6 · firma guardada en el perfil', () => {
  it('cada persona guarda su firma (auth.uid()) y solo ella la lee', async () => {
    await base.como(P().charlie.id, (c) => c.query('select wms.guardar_mi_firma($1)', [firma('c')]))
    const propia = await base.como(P().charlie.id, async (c) => (await c.query('select user_id, imagen_hash, vigente from wms.firmas_usuario')).rows)
    expect(propia).toEqual([{ user_id: P().charlie.id, imagen_hash: 'c'.repeat(64), vigente: true }])
    // Otra persona no ve la firma ajena
    expect(await base.como(P().aux.id, async (c) => (await c.query('select * from wms.firmas_usuario')).rows)).toEqual([])
    // Nadie escribe directo (ni siquiera su propia fila): solo por la función
    expect((await falla(base.como(P().aux.id, (c) => c.query(`insert into wms.firmas_usuario (user_id, imagen_ref, imagen_hash) values ($1, $2, $3)`, [P().charlie.id, firma('d'), 'd'.repeat(64)])))).message).toMatch(/permission denied/)
    expect((await falla(base.como(P().charlie.id, (c) => c.query('select wms.guardar_mi_firma($1)', ['no-es-una-firma'])))).message).toMatch(/Dibuja tu firma/)
    // La función no acepta el id de otra persona: solo tiene el parámetro de la imagen
    expect((await base.admin.query(`select pg_get_function_identity_arguments('wms.guardar_mi_firma(text)'::regprocedure) a`)).rows[0].a).toBe('p_imagen text')
  })

  it('se reemplaza: queda una sola vigente y el historial', async () => {
    await base.como(P().charlie.id, (c) => c.query('select wms.guardar_mi_firma($1)', [firma('e')]))
    const filas = (await base.admin.query('select imagen_hash, vigente from wms.firmas_usuario where user_id = $1 order by creada_en, vigente', [P().charlie.id])).rows
    expect(filas.filter((f) => f.vigente)).toEqual([{ imagen_hash: 'e'.repeat(64), vigente: true }])
    expect(filas).toHaveLength(2)
    expect((await base.admin.query(`select count(*)::int n from wms.audit_events where evento = 'firma_reemplazada'`)).rows[0].n).toBe(1)
  })

  it('al firmar el acta, queda la firma guardada de QUIEN TIENE LA SESIÓN (otra persona no puede aplicarla), con usuario, hora y huella del documento', async () => {
    await base.como(P().aux.id, (c) => c.query('select wms.guardar_mi_firma($1)', [firma('a')]))
    await base.como(P().katia.id, (c) => c.query('select wms.guardar_mi_firma($1)', [firma('f')]))
    const a = ayudasDeIngreso(base)
    const x = await a.compra({ producto: base.productos.dapa, cantidad: 2, lote: 'L-FIRMA-1' })
    const filas = (await base.admin.query(`select rol_firma, user_id, imagen_ref, imagen_hash, hash_contenido, firmado_en from wms.acta_firmas where acta_tipo = 'RECEPCION' and acta_id = $1`, [x.acta])).rows
    const de = (r: string) => filas.find((f) => f.rol_firma === r)!
    expect(de('RESPONSABLE_CONTEO')).toMatchObject({ user_id: P().aux.id, imagen_hash: 'a'.repeat(64) })
    expect(de('JEFE_ALMACEN')).toMatchObject({ user_id: P().charlie.id, imagen_hash: 'e'.repeat(64) })
    expect(de('DIRECCION_TECNICA')).toMatchObject({ user_id: P().katia.id, imagen_ref: firma('f') })
    expect(de('DIRECCION_TECNICA').hash_contenido).toBeTruthy()
    expect(de('DIRECCION_TECNICA').firmado_en).toBeTruthy()
    // El transportista sigue dibujando la suya
    expect(de('TRANSPORTISTA').imagen_hash).toBe('b'.repeat(64))
    // Katia firma el acta organoléptica con su firma guardada
    await a.llenar(x.org)
    await base.como(P().katia.id, (c) => c.query(`select wms.firmar_acta_organoleptica($1, 'APROBADO', null)`, [x.org]))
    expect((await base.admin.query(`select imagen_hash from wms.acta_firmas where acta_tipo = 'ORGANOLEPTICA' and acta_id = $1`, [x.org])).rows[0].imagen_hash).toBe('f'.repeat(64))
    // Cada firma lleva la de quien firmó, nunca la de otra persona
    const y = await a.compra({ producto: base.productos.dapa, cantidad: 1, lote: 'L-FIRMA-2' })
    const rc = (await base.admin.query(`select imagen_hash from wms.acta_firmas where acta_tipo = 'RECEPCION' and acta_id = $1 and rol_firma = 'RESPONSABLE_CONTEO'`, [y.acta])).rows[0]
    expect(rc.imagen_hash).toBe('a'.repeat(64))   // la del auxiliar que firmó, no la de otra persona
  })
})

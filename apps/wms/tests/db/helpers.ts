// Ayudas para los tests de base de datos: crean una base NUEVA por archivo de
// prueba (stubs de Supabase + migraciones + seed de topología) y simulan a una
// persona logueada (rol `authenticated` + auth.uid()).
//
// Qué NO cubre esta simulación: ver docs/wms/gate-0.md §G.1 (PostgREST, GoTrue,
// Storage, claims reales del JWT, RLS real de Compras).

import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { Client } from 'pg'

const RAIZ = resolve(__dirname, '../..')
const url = process.env.WMS_TEST_DATABASE_URL ?? 'postgres://wms_test:wms_test@127.0.0.1:5432/postgres'

const leer = (ruta: string) => readFileSync(resolve(RAIZ, ruta), 'utf8')
export const SQL = {
  stubs: () => leer('tests/db/stubs.sql'),
  m0001: () => leer('supabase/migrations/0001_wms_base.sql'),
  m0002: () => leer('supabase/migrations/0002_wms_ledger.sql'),
  m0003: () => leer('supabase/migrations/0003_wms_productos.sql'),
  m0004: () => leer('supabase/migrations/0004_wms_entradas.sql'),
  m0005: () => leer('supabase/migrations/0005_wms_flujo_ingreso.sql'),
  m0006: () => leer('supabase/migrations/0006_wms_regulatorio_y_verificacion.sql'),
  m0007: () => leer('supabase/migrations/0007_wms_inventario.sql'),
  m0008: () => leer('supabase/migrations/0008_wms_presentacion_principio_activo.sql'),
  m0009: () => leer('supabase/migrations/0009_wms_operacion_diaria_y_reportes.sql'),
  m0011: () => leer('supabase/migrations/0011_wms_salidas_cimientos.sql'),
  m0012: () => leer('supabase/migrations/0012_wms_salidas_nucleo_de_stock.sql'),
  m0013: () => leer('supabase/migrations/0013_wms_salidas_edicion_libre_de_lotes.sql'),
  m0014: () => leer('supabase/migrations/0014_wms_salidas_bandeja_de_pedidos.sql'),
  m0015: () => leer('supabase/migrations/0015_wms_roles_jefes_y_cargos.sql'),
  m0016: () => leer('supabase/migrations/0016_wms_documentos_regulatorios.sql'),
  m0017: () => leer('supabase/migrations/0017_wms_rutas.sql'),
  m0018: () => leer('supabase/migrations/0018_wms_picking_y_conformidad.sql'),
  m0019: () => leer('supabase/migrations/0019_wms_documentacion_final.sql'),
  m0020: () => leer('supabase/migrations/0020_wms_embalaje_y_bultos.sql'),
  m0021: () => leer('supabase/migrations/0021_wms_carga_y_salida_confirmada.sql'),
  m0022: () => leer('supabase/migrations/0022_wms_areas_estados_y_reserva.sql'),
  m0023: () => leer('supabase/migrations/0023_wms_orden_de_salida.sql'),
  m0024: () => leer('supabase/migrations/0024_wms_guia_electronica_y_anulacion.sql'),
  m0026: () => leer('supabase/migrations/0026_wms_bajas_y_orden_de_baja.sql'),
  m0027: () => leer('supabase/migrations/0027_wms_ls_fr_43_03_y_carga_inicial.sql'),
  m0025: () => leer('supabase/migrations/0025_wms_retornos_liberacion_muestreo.sql'),
  m0028: () => leer('supabase/migrations/0028_wms_orden_de_salida_manual.sql'),
  m0029: () => leer('supabase/migrations/0029_wms_falta_de_stock_y_cambio_de_pedido.sql'),
  m0030: () => leer('supabase/migrations/0030_wms_rutas_para_ordenes_sin_pedido.sql'),
  m0031: () => leer('supabase/migrations/0031_wms_vehiculo_calificado_y_conductor_en_documentos.sql'),
  m0032: () => leer('supabase/migrations/0032_wms_devolucion_proveedor_numeracion_de_guias_y_muestras.sql'),
  m0033: () => leer('supabase/migrations/0033_wms_dictamen_baja_producto_nuevo_y_temperatura.sql'),
  m0034: () => leer('supabase/migrations/0034_wms_baja_de_guia_tras_la_salida_motivos_y_administrador.sql'),
  m0035: () => leer('supabase/migrations/0035_wms_administrador_todo_lo_operativo.sql'),
  m0036: () => leer('supabase/migrations/0036_wms_guia_emitida_en_el_panel.sql'),
  m0037: () => leer('supabase/migrations/0037_wms_reglas_de_integridad_del_piloto.sql'),
  m0038: () => leer('supabase/migrations/0038_wms_seguridad_del_piloto.sql'),
  m0039: () => leer('supabase/migrations/0039_wms_firma_del_acta_en_orden_y_firma_dibujada.sql'),
  m0041: () => leer('supabase/migrations/0041_wms_productos_los_crea_compras_y_el_wms_los_completa.sql'),
  m0042: () => leer('supabase/migrations/0042_wms_carga_de_ensayo_del_piloto.sql'),
  m0043: () => leer('supabase/migrations/0043_wms_mis_rutas_del_piloto.sql'),
  m0044: () => leer('supabase/migrations/0044_wms_reinicios_del_piloto.sql'),
  m0047: () => leer('supabase/migrations/0047_wms_seguimiento_para_el_cliente.sql'),
  m0048: () => leer('supabase/migrations/0048_wms_sincronizacion_oc_sin_update_sin_where.sql'),
  m0049: () => leer('supabase/migrations/0049_wms_corte_de_planificacion_informativo.sql'),
  m0050: () => leer('supabase/migrations/0050_wms_bonificacion_una_sola_ficha.sql'),
  m0051: () => leer('supabase/migrations/0051_wms_oc_con_fecha_de_emision.sql'),
  m0052: () => leer('supabase/migrations/0052_wms_auxiliares_de_transporte_en_el_desplegable.sql'),
  m0069: () => leer('supabase/migrations/0069_wms_seguimiento_de_pedidos_para_el_cliente.sql'),
  m0070: () => leer('supabase/migrations/0070_wms_recepcion_stock_en_recepcion.sql'),
  m0071: () => leer('supabase/migrations/0071_wms_organoleptica_y_ficha.sql'),
  m0072: () => leer('supabase/migrations/0072_wms_transportistas_y_listas.sql'),
  m0073: () => leer('supabase/migrations/0073_wms_traslado_firma_inicio.sql'),
  m0074: () => leer('supabase/migrations/0074_wms_administrador_como_dt_en_el_piloto.sql'),
  m0075: () => leer('supabase/migrations/0075_wms_recepcion_simple.sql'),
  m0076: () => leer('supabase/migrations/0076_wms_corregir_llegada_de_la_guia.sql'),
  m0077: () => leer('supabase/migrations/0077_wms_paquete_documental_no_bloquea_la_carga.sql'),
  m0078: () => leer('supabase/migrations/0078_wms_cierre_de_ruta_sin_archivo_del_data_logger.sql'),
  m0079: () => leer('supabase/migrations/0079_wms_mis_rutas_muestra_las_rutas_en_curso.sql'),
  m0080: () => leer('supabase/migrations/0080_wms_mis_rutas_estados_claros_y_foto_de_la_unidad.sql'),
  m0081: () => leer('supabase/migrations/0081_wms_correccion_de_fechas_en_actas_y_fotos_de_conformidad.sql'),
  m0082: () => leer('supabase/migrations/0082_wms_solo_dt_cambia_fecha_y_hora_de_actas.sql'),
  m0083: () => leer('supabase/migrations/0083_wms_en_el_piloto_no_se_confirma_el_correlativo_real.sql'),
  m0084: () => leer('supabase/migrations/0084_wms_el_stock_sale_al_emitir_la_guia.sql'),
  m0085: () => leer('supabase/migrations/0085_wms_facturacion_desde_la_pre_guia.sql'),
  m0086: () => leer('supabase/migrations/0086_wms_pendiente_anular_guia_al_dejar_fuera.sql'),
  m0087: () => leer('supabase/migrations/0087_wms_stock_hacia_pedidos_apagado.sql'),
  m0088: () => leer('supabase/migrations/0088_wms_devoluciones.sql'),
  m0089: () => leer('supabase/migrations/0089_wms_rechazo_en_ruta_aviso_y_deshacer.sql'),
  m0090: () => leer('supabase/migrations/0090_wms_nota_credito_causa.sql'),
  m0091: () => leer('supabase/migrations/0091_wms_registro_sanitario_no_aplica.sql'),
  m0092: () => leer('supabase/migrations/0092_wms_devoluciones_unificadas.sql'),
  m0093: () => leer('supabase/migrations/0093_wms_devoluciones_ordenes_recientes.sql'),
  m0095: () => leer('supabase/migrations/0095_wms_productos_de_clientes.sql'),
  m0094: () => leer('supabase/migrations/0094_wms_registro_no_frena_y_colores_de_stock.sql'),
  m0068: () => leer('supabase/migrations/0068_wms_seguimiento_estado_de_pagos_del_cliente.sql'),
  m0067: () => leer('supabase/migrations/0067_wms_stock_para_el_cliente_de_almacenamiento.sql'),
  m0066: () => leer('supabase/migrations/0066_wms_numero_de_pre_guia_cancelada_se_reutiliza.sql'),
  m0065: () => leer('supabase/migrations/0065_wms_correcciones_de_la_auditoria_de_salidas.sql'),
  m0064: () => leer('supabase/migrations/0064_wms_ya_no_sale_y_pedido_anulado_o_reprogramado.sql'),
  m0063: () => leer('supabase/migrations/0063_wms_ruta_como_la_ve_el_transportista.sql'),
  m0062: () => leer('supabase/migrations/0062_wms_mis_rutas_con_los_datos_de_la_ruta_interna.sql'),
  m0061: () => leer('supabase/migrations/0061_wms_sin_embalaje_y_carga_por_conteo.sql'),
  m0060: () => leer('supabase/migrations/0060_wms_tomar_para_conformidad.sql'),
  m0059: () => leer('supabase/migrations/0059_wms_editar_orden_de_salida.sql'),
  m0058: () => leer('supabase/migrations/0058_wms_inspecciones_de_la_unidad.sql'),
  m0057: () => leer('supabase/migrations/0057_wms_vehiculo_de_contingencia.sql'),
  m0056: () => leer('supabase/migrations/0056_wms_conformidad_del_cliente_en_la_entrega.sql'),
  m0055: () => leer('supabase/migrations/0055_wms_pre_guia_numero_reservado_tras_la_conformidad.sql'),
  m0054: () => leer('supabase/migrations/0054_wms_seguimiento_del_cliente_en_el_piloto.sql'),
  m0053: () => leer('supabase/migrations/0053_wms_ranking_y_diferencia_detectada_en_la_carga.sql'),
  m0046: () => leer('supabase/migrations/0046_wms_ruteo_de_pedidos_en_la_copia.sql'),
  m0045: () => leer('supabase/migrations/0045_wms_sincronizacion_automatica_de_oc.sql'),
  m0040: () => leer('supabase/migrations/0040_wms_vencimiento_vida_util_y_formato_organoleptico.sql'),
  seed: () => leer('supabase/seeds/0001_topologia.sql'),
  seedTransporte: () => leer('supabase/seeds/0002_transporte_inicial.sql'),
}

export interface Persona {
  id: string
  rol: string | null
}

export interface BaseDePrueba {
  nombre: string
  /** Conexión de superusuario (para armar datos y para verificar cosas que la app no puede ver). */
  admin: Client
  /** Conexión nueva (para pruebas de concurrencia). Se cierra sola al final. */
  nuevaConexion: () => Promise<Client>
  /** Ejecuta `fn` como una persona logueada, en una transacción que se confirma al terminar. */
  como: <T>(personaId: string | null, fn: (c: Client) => Promise<T>) => Promise<T>
  /** Abre una transacción como persona y la deja abierta (devuelve cliente + commit/rollback). */
  transaccionComo: (personaId: string) => Promise<{
    cliente: Client
    commit: () => Promise<void>
    rollback: () => Promise<void>
  }>
  personas: Record<'katia' | 'sandra' | 'charlie' | 'aux' | 'admin' | 'auditor' | 'sinRol', Persona>
  productos: { dapa: string; lizi: string }
  cerrar: () => Promise<void>
}

export async function crearBaseDePrueba(opciones: { conSeed?: boolean; sinMigracion0012?: boolean; sinMigracion0015?: boolean; piloto?: boolean; con0008?: boolean } = {}): Promise<BaseDePrueba> {
  const nombre = `wms_test_${randomUUID().slice(0, 8).replace(/-/g, '')}`
  const raiz = new Client({ connectionString: url })
  await raiz.connect()
  await raiz.query(`create database ${nombre}`)
  await raiz.end()

  const u = new URL(url)
  u.pathname = `/${nombre}`
  const conexiones: Client[] = []
  const abrir = async () => {
    const c = new Client({ connectionString: u.toString() })
    await c.connect()
    conexiones.push(c)
    return c
  }
  const admin = await abrir()
  await admin.query(SQL.stubs())
  await admin.query(SQL.m0001())
  await admin.query(SQL.m0002())
  await admin.query(SQL.m0003())
  await admin.query(SQL.m0004())
  await admin.query(SQL.m0005())
  await admin.query(SQL.m0006())
  await admin.query(SQL.m0007())
  // La 0008 (D-38) NO va en la ventana del piloto: se aplica al final, en el go-live (`con0008: true` la aplica al final, como en esa ruta).
  await admin.query(SQL.m0009())
  await admin.query(SQL.m0011())
  if (!opciones.sinMigracion0012) { await admin.query(SQL.m0012()); await admin.query(SQL.m0013()); await admin.query(SQL.m0014()); await admin.query(SQL.m0016()); await admin.query(SQL.m0017()); await admin.query(SQL.m0018()); await admin.query(SQL.m0019()); await admin.query(SQL.m0020()); await admin.query(SQL.m0021()); await admin.query(SQL.m0022()); await admin.query(SQL.m0023()); await admin.query(SQL.m0024()) }
  if (!opciones.sinMigracion0015) await admin.query(SQL.m0015())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0025())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0026())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0027())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0028())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0029())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0030())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0031())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0032())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0033())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0034())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0035())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0036())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0037())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0038())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0039())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0040())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0041())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0042())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0043())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0044())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0045())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0046())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0047())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0048())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0049())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0050())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0051())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0052())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0053())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0054())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0055())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0056())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0057())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0058())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0059())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0060())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0061())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0062())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0063())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0064())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0065())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0066())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0067())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0068())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0069())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0070())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0071())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0072())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0073())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0074())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0075())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0076())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0077())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0078())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0079())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0080())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0081())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0082())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0083())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0084())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0085())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0086())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0087())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0088())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0089())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0090())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0091())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0092())
  if (!opciones.sinMigracion0012) await admin.query(SQL.m0093())
  if (!opciones.sinMigracion0012) { await admin.query(SQL.m0094()); await admin.query(SQL.m0095()) }
  // La 0094 apaga el freno del registro sanitario (decisión de producción); las pruebas de siempre corren con el freno y las de la 0094 lo apagan a propósito.
  if (!opciones.sinMigracion0012) await admin.query(`update wms.parametros set valor = 'si' where clave = 'registro_sanitario_bloquea'`)
  // La 0061 apaga el embalaje y el escaneo del QR (decisión de producción); las pruebas de siempre corren con el flujo anterior y las de la 0061 los apagan a propósito.
  if (!opciones.sinMigracion0012) await admin.query(`update wms.parametros set valor = 'SI' where clave in ('embalaje_activo', 'carga_escaneo_qr'); update wms.parametros set valor = '1501,0701' where clave = 'ubigeos_lima_metropolitana'`)
  // Solo para las pruebas: los datos de prueba de producto_regulatorio nacen COMPLETOS (los seis datos que pide la 0041); las pruebas de «incompleto» los vacían con un UPDATE.
  await admin.query(`create or replace function public.zz_completar_regulatorio_prueba() returns trigger language plpgsql as $f$ begin
      new.fabricante := coalesce(new.fabricante, 'Laboratorio de prueba'); new.forma_presentacion := coalesce(new.forma_presentacion, 'Tableta');
      new.concentracion := coalesce(new.concentracion, '10 mg'); new.condicion_almacenamiento := coalesce(new.condicion_almacenamiento, 'Menos de 30 C'); return new; end $f$;
    create trigger zz_completar_regulatorio_prueba before insert on wms.producto_regulatorio for each row execute function public.zz_completar_regulatorio_prueba()`)
  // La 0038 siembra modo_piloto = si (retiene los avisos a Pedidos). Las pruebas de siempre corren como go-live; las del piloto lo encienden con `piloto: true`.
  if (!opciones.sinMigracion0012 && !opciones.piloto) await admin.query(`update wms.parametros set valor = 'no' where clave = 'modo_piloto'`)
  if (opciones.conSeed !== false) await admin.query(SQL.seed())
  if (opciones.con0008) await admin.query(SQL.m0008())   // ruta del go-live: la 0008 va DESPUÉS de todas las demás y no debe borrar lo posterior

  const personas = {
    katia: { id: randomUUID(), rol: 'direccion_tecnica' },
    sandra: { id: randomUUID(), rol: 'asistente_dt' },
    charlie: { id: randomUUID(), rol: 'jefe_almacen' },
    aux: { id: randomUUID(), rol: 'auxiliar' },
    admin: { id: randomUUID(), rol: 'admin_wms' },
    auditor: { id: randomUUID(), rol: 'auditoria_lectura' },
    sinRol: { id: randomUUID(), rol: null },
  } as const
  for (const p of Object.values(personas)) {
    await admin.query('insert into auth.users (id) values ($1)', [p.id])
    if (p.rol) await admin.query('insert into wms.usuario_roles (user_id, rol) values ($1, $2)', [p.id, p.rol])
  }
  const dapa = randomUUID()
  const lizi = randomUUID()
  await admin.query(
    `insert into catalogo.productos (id, codigo, descripcion, presentacion, unidad_medida)
     values ($1, 'T-DAPA', 'Dapagliflozina 10 mg (prueba)', 'Caja x 30', 'TABLETA'),
            ($2, 'T-LIZI', 'Lisinopril 10 mg (prueba)', 'Caja x 30', 'TABLETA')`,
    [dapa, lizi],
  )
  // Dapa: registro sanitario validado y vigente. Lizi: validado pero VENCIDO.
  await admin.query(
    `insert into wms.producto_regulatorio (producto_id, registro_sanitario, rs_vence, estado_validacion,
                                           creado_por, validado_por, validado_en)
     values ($1, 'EG-0001', '2031-01-01', 'VALIDADO', $3, $3, now()),
            ($2, 'EG-0002', '2020-01-01', 'VALIDADO', $3, $3, now())`,
    [dapa, lizi, personas.katia.id],
  )

  const como: BaseDePrueba['como'] = async (personaId, fn) => {
    const c = await abrir()
    try {
      await c.query('begin')
      await c.query('set local role authenticated')
      if (personaId) await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [personaId])
      const r = await fn(c)
      await c.query('commit')
      return r
    } catch (e) {
      await c.query('rollback').catch(() => {})
      throw e
    } finally {
      // Cada llamada abre su conexión: se cierra al terminar (Postgres limita los clientes simultáneos).
      conexiones.splice(conexiones.indexOf(c), 1)
      await c.end().catch(() => {})
    }
  }

  const transaccionComo: BaseDePrueba['transaccionComo'] = async (personaId) => {
    const c = await abrir()
    await c.query('begin')
    await c.query('set local role authenticated')
    await c.query(`select set_config('request.jwt.claim.sub', $1, true)`, [personaId])
    return {
      cliente: c,
      commit: async () => void (await c.query('commit')),
      rollback: async () => void (await c.query('rollback')),
    }
  }

  return {
    nombre,
    admin,
    nuevaConexion: abrir,
    como,
    transaccionComo,
    personas,
    productos: { dapa, lizi },
    cerrar: async () => {
      for (const c of conexiones) await c.end().catch(() => {})
      const r = new Client({ connectionString: url })
      await r.connect()
      await r.query(`drop database if exists ${nombre} with (force)`)
      await r.end()
    },
  }
}

// ── Datos de apoyo ─────────────────────────────────────────────────────────

export async function idPosicion(c: Client, codigo: string): Promise<string> {
  const r = await c.query('select id from wms.posiciones where codigo = $1', [codigo])
  if (!r.rows[0]) throw new Error(`Posición inexistente: ${codigo}`)
  return r.rows[0].id
}

export async function idPropietario(c: Client, codigo: string): Promise<string> {
  const r = await c.query('select id from wms.propietarios where codigo = $1', [codigo])
  if (!r.rows[0]) throw new Error(`Propietario inexistente: ${codigo}`)
  return r.rows[0].id
}

export interface PartidaIn {
  posicion_id: string
  producto_id: string
  lote_id: string
  propietario_id: string
  estado: 'CUARENTENA' | 'DEVOLUCIONES' | 'APROBADO' | 'BAJAS_RECHAZADOS'
  origen: string
  procedencia_id: string
  delta: number
}

export async function postear(
  c: Client,
  tipo: string,
  partidas: PartidaIn[],
  extra: { motivo?: string; sustentoId?: string | null; sustentoTipo?: string } = {},
): Promise<string> {
  const r = await c.query('select wms.postear_movimiento($1, $2, $3::jsonb, null, null, $4, $5, null) as id', [
    tipo,
    extra.motivo ?? 'prueba',
    JSON.stringify(partidas),
    extra.sustentoId ? (extra.sustentoTipo ?? 'ACTA') : null,
    extra.sustentoId ?? null,
  ])
  return r.rows[0].id
}

/** Crea un lote como superusuario (sin pasar por la función, para armar datos). */
export async function crearLote(
  c: Client, producto: string, codigo: string, vence: string, propietario: string,
): Promise<string> {
  const r = await c.query(
    'insert into wms.lotes (producto_id, codigo, vence, propietario_id) values ($1,$2,$3,$4) returning id',
    [producto, codigo, vence, propietario],
  )
  return r.rows[0].id
}

/** Deja `cantidad` unidades de un lote ya Aprobadas en una posición (carga inicial como admin). */
export async function sembrarStock(
  base: BaseDePrueba,
  opciones: {
    posicion: string; producto: string; lote: string; propietario: string
    estado?: PartidaIn['estado']; cantidad: number; procedencia?: string; origen?: string; vence?: string
  },
): Promise<{ procedencia: string; posicionId: string; propietarioId: string; loteId: string }> {
  const posicionId = await idPosicion(base.admin, opciones.posicion)
  const propietarioId = await idPropietario(base.admin, opciones.propietario)
  const loteId = await crearLote(base.admin, opciones.producto, opciones.lote, opciones.vence ?? '2028-12-31', propietarioId)
  const procedencia = opciones.procedencia ?? randomUUID()
  await base.como(base.personas.admin.id, (c) =>
    postear(c, 'CARGA_INICIAL', [{
      posicion_id: posicionId, producto_id: opciones.producto, lote_id: loteId, propietario_id: propietarioId,
      estado: opciones.estado ?? 'APROBADO', origen: opciones.origen ?? 'CARGA_INICIAL',
      procedencia_id: procedencia, delta: opciones.cantidad,
    }]),
  )
  return { procedencia, posicionId, propietarioId, loteId }
}

export async function saldoDe(c: Client, filtro: Record<string, string>): Promise<number> {
  const claves = Object.keys(filtro)
  const where = claves.map((k, i) => `${k} = $${i + 1}`).join(' and ')
  const r = await c.query(`select coalesce(sum(cantidad), 0)::int as n from wms.saldos where ${where}`, Object.values(filtro))
  return r.rows[0].n
}

/** Mensaje y código de un error de Postgres (para afirmar sobre el texto humano). */
export async function falla(promesa: Promise<unknown>): Promise<{ code?: string; message: string }> {
  try {
    await promesa
  } catch (e) {
    const err = e as { code?: string; message: string }
    return { code: err.code, message: err.message }
  }
  throw new Error('Se esperaba un error y la operación terminó bien')
}

import 'server-only'

import { crearClienteServidor } from '@/lib/supabase-servidor'
import { heredarBonificacion } from '@/domain/bonificacion'
import type {
  Asignacion, CambioRegulatorio, CampoRegulatorio, DocumentoSustento, EventoAuditoria, Lote, Posicion, Propietario, Regulatorio, Saldo,
} from '@/domain/tipos'
import type { Panorama, ProductoConReg } from '@/domain/panorama'
import { resolverModoPiloto } from '@/domain/modo-piloto'
import { autorizarEscrituraCatalogo, autorizarMarcaSinMaterialEnvase, esSi, validarEdicionRegulatoria, validarEntradaProducto, validarMotivoRegulatorio, validarNombreProducto, type CambioNombreProducto, type DatosRegulatorios, type EntradaProducto } from '@/domain/productos'
import type { Actor, Repositorio, ResultadoAccion } from '../repositorio'
import { mensajeHumano, n, rpc, s, traerTodo, type Fila } from './util'
import { guardarArchivo } from '../archivos'
import { procesarFirmaPng } from '../firma-imagen'
import type { RegistroTareaTraslado } from '@/domain/traslado'
import type { FirmaGuardada } from '@/domain/firmas-pendientes'
import { DevolucionesSupabase } from './devoluciones-supabase'
import type { AprobarStockDeCarga, StockPorAprobar } from '@/domain/stock-de-carga'
import type { ProductoCliente } from '@/domain/productos-cliente'
import type { AccesoColores, ColorDeStock, ColorStock } from '@/domain/colores-stock'
import type { Estado } from '@/domain/tipos'
import { hoyLima } from '@/lib/hoy-lima'
import { camposFichaATexto, camposFichaDesdeTexto, rsBloqueaDesdeTexto, type CampoFicha } from '@/domain/regulatorio'

export function mapearPosicion(r: Fila): Posicion {
  return {
    id: String(r.id), codigo: String(r.codigo), rack: String(r.rack), posicion: n(r.posicion), nivel: n(r.nivel),
    subnivel: n(r.subnivel), forma: r.forma as Posicion['forma'], tipoArea: r.tipo_area as Posicion['tipoArea'],
    activa: Boolean(r.activa), porVerificar: Boolean(r.por_verificar), notaVerificacion: s(r.nota_verificacion),
  }
}

export function mapearRegulatorio(r: Fila): Regulatorio {
  return {
    productoId: String(r.producto_id), registroSanitario: s(r.registro_sanitario), rsVence: s(r.rs_vence),
    formaPresentacion: s(r.forma_presentacion), concentracion: s(r.concentracion), fabricante: s(r.fabricante),
    condicionAlmacenamiento: s(r.condicion_almacenamiento), sinMaterialEnvase: r.sin_material_envase === true, creadoPor: s(r.creado_por),
    estadoValidacion: r.por_validar === true ? 'PENDIENTE' : 'VALIDADO',
  }
}

export class RepositorioSupabase extends DevolucionesSupabase implements Repositorio {
  async panorama(): Promise<Panorama> {
    const [props, poss, asigs, docs, prods, regs, lotes, saldos, ficha, provs] = await Promise.all([
      traerTodo('propietarios', 'wms'),
      traerTodo('posiciones', 'wms'),
      traerTodo('asignaciones_posicion', 'wms'),
      traerTodo('documentos_sustento', 'wms'),
      traerTodo('productos', 'catalogo', 'id, codigo, codigo_bonificacion, descripcion, presentacion, marca, principio_activo, unidad_medida, estado, proveedor_id'),
      traerTodo('producto_regulatorio', 'wms'),
      traerTodo('lotes', 'wms'),
      traerTodo('saldos', 'wms'),
      crearClienteServidor().schema('wms').from('parametros').select('clave, valor').in('clave', ['ficha_campos_obligatorios', 'registro_sanitario_bloquea']),
      // El nombre del proveedor sale de Compras (solo lectura). Si la vista no está, la lista sigue sin proveedor.
      traerTodo('v_proveedores', 'wms', 'proveedor_id, nombre').catch(() => [] as Record<string, unknown>[]),
    ])
    const param = new Map(((ficha as { data: Fila[] | null }).data ?? []).map((r) => [String(r.clave), s(r.valor)]))
    const provPorId = new Map(provs.map((r) => [String(r.proveedor_id), String(r.nombre)]))
    const regPorProducto = new Map(regs.map((r) => [String(r.producto_id), mapearRegulatorio(r)]))
    const productos: ProductoConReg[] = prods.map((r) => ({
      id: String(r.id), codigo: String(r.codigo), descripcion: String(r.descripcion), presentacion: s(r.presentacion),
      marca: s(r.marca), principioActivo: s(r.principio_activo), unidadMedida: String(r.unidad_medida ?? 'UND'), codigoBonificacion: s(r.codigo_bonificacion),
      proveedorId: s(r.proveedor_id), proveedor: r.proveedor_id ? provPorId.get(String(r.proveedor_id)) : undefined,
      estado: r.estado === 'inactivo' ? 'inactivo' : 'activo', reg: regPorProducto.get(String(r.id)),
    }))
    return {
      hoy: hoyLima(),
      propietarios: props.map((r): Propietario => ({
        id: String(r.id), codigo: String(r.codigo), razonSocial: String(r.razon_social), ruc: s(r.ruc),
        esDuenoAlmacen: Boolean(r.es_dueno_almacen),
      })),
      posiciones: poss.map(mapearPosicion),
      asignaciones: asigs.map((r): Asignacion => ({
        id: String(r.id), posicionId: String(r.posicion_id), propietarioId: String(r.propietario_id),
        desde: String(r.desde), hasta: s(r.hasta), documentoId: s(r.documento_id),
      })),
      documentos: docs.map((r): DocumentoSustento => ({
        id: String(r.id), codigo: String(r.titulo), tipo: r.tipo as DocumentoSustento['tipo'], titulo: String(r.titulo),
        vigenteDesde: s(r.vigente_desde), archivoRef: s(r.archivo_ref),
        estadoConfirmacion: r.estado_confirmacion as DocumentoSustento['estadoConfirmacion'], nota: s(r.nota),
      })),
      productos: heredarBonificacion(productos),
      lotes: lotes.map((r): Lote => ({
        id: String(r.id), productoId: String(r.producto_id), codigo: String(r.codigo), vence: s(r.vence), venceTexto: s(r.vence_texto_original),
        propietarioId: String(r.propietario_id),
      })),
      saldos: saldos.map((r): Saldo => ({
        posicionId: String(r.posicion_id), productoId: String(r.producto_id), loteId: String(r.lote_id),
        propietarioId: String(r.propietario_id), estado: r.estado as Saldo['estado'],
        procedenciaId: String(r.procedencia_id), cantidad: Number(r.cantidad), desde: s(r.actualizado_en),
      })),
      camposFichaObligatorios: camposFichaDesdeTexto(param.get('ficha_campos_obligatorios')),
      rsBloquea: rsBloqueaDesdeTexto(param.get('registro_sanitario_bloquea')),
    }
  }

  // ── 0094: colores internos del stock (RLS: solo los lee quien tiene acceso) ─────────────────────────
  async accesoColoresStock(_actor: Actor): Promise<AccesoColores> {
    // Falla cerrada: si no se puede preguntar (por ejemplo, antes de aplicar la 0094), nadie ve los colores.
    const { data, error } = await rpc('acceso_colores_stock', {})
    return !error && (data === 'VER' || data === 'CAMBIAR') ? data : 'NO'
  }
  async coloresStock(_actor: Actor): Promise<ColorDeStock[]> {
    return (await traerTodo('stock_colores', 'wms', 'lote_id, estado, color', ['lote_id', 'estado'])).map((r) => ({ loteId: String(r.lote_id), estado: r.estado as Estado, color: r.color as ColorStock }))
  }
  async marcarColorStock(loteId: string, estado: Estado, color: ColorStock | null, _actor: Actor): Promise<ResultadoAccion> {
    const { error } = await rpc('marcar_color_stock', { p_lote: loteId, p_estado: estado, p_color: color })
    return error ? { ok: false, mensaje: mensajeHumano(error) } : { ok: true }
  }

  // ── 0094: aprobar el stock que entró por carga inicial ──────────────────────────────────────────────
  async stockDeCargaPorAprobar(_actor: Actor): Promise<{ puede: boolean; filas: StockPorAprobar[] }> {
    const { data: puede, error: e1 } = await rpc('puede_aprobar_stock_de_carga', {})
    if (e1) throw new Error(e1.message)
    if (puede !== true) return { puede: false, filas: [] }
    const { data, error } = await rpc('stock_de_carga_por_aprobar', {})
    if (error) throw new Error(error.message)
    return { puede: true, filas: ((data ?? []) as Fila[]).map((r) => ({
      loteId: String(r.lote_id), posicionId: String(r.posicion_id), estado: r.estado as StockPorAprobar['estado'], codigo: String(r.producto_codigo), producto: String(r.producto),
      lote: String(r.lote), vence: s(r.vence), propietarioId: String(r.propietario_id), propietario: String(r.propietario), posicion: String(r.posicion), cantidad: Number(r.cantidad),
    })) }
  }
  async aprobarStockDeCarga(d: AprobarStockDeCarga, _actor: Actor): Promise<ResultadoAccion> {
    const { error } = await rpc('aprobar_stock_de_carga', { p_lote: d.loteId, p_desde: d.desdeId, p_estado: d.estado, p_hasta: d.hastaId, p_cantidad: d.cantidad, p_nota: d.nota ?? null })
    return error ? { ok: false, mensaje: mensajeHumano(error) } : { ok: true }
  }

  // ── 0073: traslado a Aprobados y firma guardada ─────────────────────────
  async tareasTraslado(): Promise<RegistroTareaTraslado[]> {
    // Las abiertas son pocas (una por lote aprobado y no trasladado): no pasan de 1.000 filas.
    const db = crearClienteServidor().schema('wms')
    const { data, error } = await db.from('tareas_traslado').select('id, acta_organoleptica_id, producto_id, lote_id, propietario_id, procedencia_id, creada_en').is('cerrada_en', null).order('creada_en').order('id')
    if (error || !data) return []
    const actas = new Map<string, string>()
    const ids = (data as Fila[]).map((r) => String(r.acta_organoleptica_id))
    if (ids.length) {
      const { data: o } = await db.from('actas_organolepticas').select('id, numero').in('id', ids)
      for (const r of (o ?? []) as Fila[]) actas.set(String(r.id), String(r.numero))
    }
    return (data as Fila[]).map((r) => ({ id: String(r.id), actaNumero: actas.get(String(r.acta_organoleptica_id)), productoId: String(r.producto_id), loteId: String(r.lote_id), propietarioId: String(r.propietario_id), procedenciaId: String(r.procedencia_id), creadaEn: String(r.creada_en) }))
  }

  async miFirma(_actor: Actor): Promise<FirmaGuardada | null> {
    // RLS: cada persona solo lee su propia fila (user_id = auth.uid()); nunca se filtra por un id que venga del cliente.
    const { data } = await crearClienteServidor().schema('wms').from('firmas_usuario').select('imagen_ref, imagen_hash, creada_en').eq('vigente', true).maybeSingle()
    return data ? { imagenRef: String(data.imagen_ref), imagenHash: String(data.imagen_hash), creadaEn: String(data.creada_en) } : null
  }

  async guardarMiFirma(imagen: string, _actor: Actor): Promise<ResultadoAccion> {
    const png = procesarFirmaPng(imagen)
    if ('error' in png) return { ok: false, mensaje: 'Dibuja tu firma y pulsa «Listo» antes de guardarla', errores: { imagen: 'Dibuja tu firma y pulsa «Listo».' } }
    let ref: string
    try { ref = (await guardarArchivo('firmas', `${png.hash}.png`, png.bytes, 'image/png')).ref } catch (e) { return { ok: false, mensaje: e instanceof Error ? e.message : 'No se pudo guardar la firma.' } }
    const { error } = await rpc('guardar_mi_firma', { p_imagen: ref })
    return error ? { ok: false, mensaje: mensajeHumano(error) } : { ok: true }
  }

  async auditoria(limite = 100): Promise<EventoAuditoria[]> {
    const supabase = crearClienteServidor()
    const { data, error } = await supabase.schema('wms').from('audit_events').select('*').order('id', { ascending: false }).limit(limite)
    if (error) throw new Error(`No se pudo leer la auditoría: ${error.message}`)
    return (data ?? []).map((r: Fila) => ({
      id: Number(r.id), ts: String(r.ts), actor: s(r.actor) ?? 'Sistema', evento: String(r.evento), entidad: String(r.entidad),
      entidadId: s(r.entidad_id), motivo: s(r.motivo),
    }))
  }

  /** PIL-8: ¿está encendido el modo piloto? (entorno + parámetro; falla cerrada). La base también rechaza las escrituras del catálogo. */
  private async enPiloto(): Promise<boolean> {
    let parametro
    try { parametro = await this.modoPiloto() } catch { parametro = undefined }
    return resolverModoPiloto(parametro, { WMS_MODO_PILOTO: process.env.WMS_MODO_PILOTO, WMS_GO_LIVE: process.env.WMS_GO_LIVE })
  }

  /** 0095: excepción a PIL-8 aprobada por Gerencia, solo para clientes de almacenamiento (la base lo vuelve a comprobar). */
  async crearProductosCliente(propietarioId: string, productos: ProductoCliente[], _actor: Actor): Promise<ResultadoAccion> {
    const { error } = await rpc('crear_productos_cliente', { p_propietario: propietarioId, p_productos: productos.map((p) => ({
      codigo: p.codigo, descripcion: p.descripcion, presentacion: p.presentacion, marca: p.marca, principio_activo: p.principioActivo, unidad_medida: p.unidadMedida,
      registro_sanitario: p.registroSanitario, rs_vence: p.rsVence, fabricante: p.fabricante, forma_presentacion: p.formaPresentacion, concentracion: p.concentracion, condicion_almacenamiento: p.condicionAlmacenamiento,
    })) })
    return error ? { ok: false, mensaje: mensajeHumano(error) } : { ok: true }
  }

  async crearProducto(entrada: EntradaProducto, _actor: Actor): Promise<ResultadoAccion<{ id: string }>> {
    const enPiloto = autorizarEscrituraCatalogo(await this.enPiloto())
    if (enPiloto) return { ok: false, mensaje: enPiloto }
    const v = validarEntradaProducto(entrada)
    if (!v.ok) return { ok: false, mensaje: 'Revisa los campos marcados.', errores: v.errores as Record<string, string> }
    const supabase = crearClienteServidor()
    const { data, error } = await supabase.schema('wms').rpc('crear_producto', {
      p_codigo: entrada.codigo, p_descripcion: entrada.descripcion, p_presentacion: entrada.presentacion ?? null,
      p_marca: entrada.marca ?? null, p_principio_activo: entrada.principioActivo ?? null,
      p_unidad_medida: entrada.unidadMedida ?? 'UND', p_registro_sanitario: entrada.registroSanitario ?? null,
      p_rs_vence: v.rsVence ?? null, p_fabricante: entrada.fabricante ?? null,
      p_forma_presentacion: entrada.formaPresentacion ?? null, p_concentracion: entrada.concentracion ?? null,
      p_condicion_almacenamiento: entrada.condicionAlmacenamiento ?? null,
    })
    if (error) return { ok: false, mensaje: mensajeHumano(error) }
    return { ok: true, id: String(data) }
  }

  async validarProducto(id: string, _actor: Actor): Promise<ResultadoAccion> {
    const supabase = crearClienteServidor()
    const { error } = await supabase.schema('wms').rpc('validar_producto', { p_producto: id })
    return error ? { ok: false, mensaje: mensajeHumano(error) } : { ok: true }
  }

  async editarRegulatorio(id: string, datos: DatosRegulatorios, motivo: string, _actor: Actor): Promise<ResultadoAccion<{ cambios: number }>> {
    if ((datos.presentacion !== undefined || datos.principioActivo !== undefined) && (await this.enPiloto())) {
      return { ok: false, mensaje: 'En el piloto presentación y principio activo se corrigen en Compras: el WMS no escribe en el catálogo.' }
    }
    if (datos.sinMaterialEnvase !== undefined) {
      const permisoMarca = autorizarMarcaSinMaterialEnvase(_actor.roles)
      if (permisoMarca) return { ok: false, mensaje: permisoMarca }
    }
    const supabase = crearClienteServidor()
    const { data: act } = await supabase.schema('wms').from('producto_regulatorio').select('*').eq('producto_id', id).maybeSingle()
    const v = validarEdicionRegulatoria(datos, act ? { registroSanitario: s(act.registro_sanitario), rsVence: s(act.rs_vence) } : undefined)
    if (!v.ok) return { ok: false, mensaje: 'Revisa los campos marcados.', errores: v.errores as Record<string, string> }
    // 0071: completar un dato vacío no pide motivo; corregir uno que ya tenía valor, sí (la base exige lo mismo)
    const errMotivo = validarMotivoRegulatorio(motivo, act ? mapearRegulatorio(act) : undefined, v.datos)
    if (errMotivo) return { ok: false, mensaje: errMotivo, errores: { motivo: errMotivo } }
    const columnas: Record<keyof DatosRegulatorios, string> = {
      registroSanitario: 'registro_sanitario', rsVence: 'rs_vence', formaPresentacion: 'forma_presentacion',
      concentracion: 'concentracion', fabricante: 'fabricante', condicionAlmacenamiento: 'condicion_almacenamiento',
      presentacion: 'presentacion', principioActivo: 'principio_activo', sinMaterialEnvase: 'sin_material_envase',
    }
    const json: Record<string, string> = {}
    for (const [k, col] of Object.entries(columnas)) {
      const x = v.datos[k as keyof DatosRegulatorios]
      if (x === undefined) continue
      json[col] = k === 'sinMaterialEnvase' ? String(esSi(x)) : x
    }
    const { data, error } = await supabase.schema('wms').rpc('editar_regulatorio', { p_producto: id, p_datos: json, p_motivo: motivo?.trim() || null })
    return error ? { ok: false, mensaje: mensajeHumano(error) } : { ok: true, cambios: Number(data ?? 0) }
  }

  /** 0071 (excepción PIL-8): Katia o Sandra cambian SOLO el nombre (descripcion) del producto en el catálogo de Compras, con motivo e historial. */
  async renombrarProducto(id: string, nombre: string, motivo: string, actor: Actor): Promise<ResultadoAccion<{ cambio: boolean }>> {
    const v = validarNombreProducto(nombre, motivo, actor.roles)
    if (!v.ok) return { ok: false, mensaje: v.mensaje, errores: v.errores }
    const { data, error } = await crearClienteServidor().schema('wms').rpc('renombrar_producto', { p_producto: id, p_nombre: v.nombre, p_motivo: motivo.trim() })
    return error ? { ok: false, mensaje: mensajeHumano(error) } : { ok: true, cambio: data === true }
  }

  async historialNombre(id: string): Promise<CambioNombreProducto[]> {
    const supabase = crearClienteServidor()
    const { data, error } = await supabase.schema('wms').from('producto_nombre_cambios').select('*').eq('producto_id', id).order('id', { ascending: false })
    if (error) throw new Error(`No se pudo leer el historial del nombre: ${error.message}`)
    const ids = [...new Set((data ?? []).map((r: Fila) => String(r.usuario)))]
    const nombres = new Map<string, string>()
    if (ids.length) {
      const { data: perfiles } = await supabase.from('perfiles').select('id, nombre').in('id', ids)
      for (const r of (perfiles ?? []) as Fila[]) nombres.set(String(r.id), String(r.nombre ?? r.id))
    }
    return (data ?? []).map((r: Fila) => ({
      id: String(r.id), productoId: String(r.producto_id), anterior: String(r.nombre_anterior), nuevo: String(r.nombre_nuevo),
      usuario: nombres.get(String(r.usuario)) ?? 'Usuario', ts: String(r.ts), motivo: String(r.motivo),
    }))
  }

  async cambiarCamposFichaObligatorios(campos: CampoFicha[], _actor: Actor): Promise<ResultadoAccion> {
    const { error } = await crearClienteServidor().schema('wms').rpc('cambiar_campos_ficha_obligatorios', { p_campos: camposFichaATexto(campos) })
    return error ? { ok: false, mensaje: mensajeHumano(error) } : { ok: true }
  }

  async historialRegulatorio(id: string): Promise<CambioRegulatorio[]> {
    const supabase = crearClienteServidor()
    const { data, error } = await supabase.schema('wms').from('producto_regulatorio_cambios').select('*').eq('producto_id', id).order('id', { ascending: false })
    if (error) throw new Error(`No se pudo leer el historial: ${error.message}`)
    const ids = [...new Set((data ?? []).map((r: Fila) => String(r.usuario)))]
    const nombres = new Map<string, string>()
    if (ids.length) {
      const { data: perfiles } = await supabase.from('perfiles').select('id, nombre').in('id', ids)
      for (const r of (perfiles ?? []) as Fila[]) nombres.set(String(r.id), String(r.nombre ?? r.id))
    }
    return (data ?? []).map((r: Fila) => ({
      id: String(r.id), productoId: String(r.producto_id), campo: r.campo as CampoRegulatorio, antes: s(r.antes), despues: s(r.despues),
      usuario: nombres.get(String(r.usuario)) ?? 'Usuario', ts: String(r.ts), motivo: String(r.motivo),
    }))
  }
}

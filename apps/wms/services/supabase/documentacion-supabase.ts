import 'server-only'

import {
  faltantesDelPaquete, paqueteDeItemsCompleto, validarNumeroGre, normalizarNumeroGre,
  type GuiaVista, type ItemPaquete, type LineaGuia, type PaqueteSalida,
} from '@/domain/documentacion'
import {
  motivoDeTraslado, normalizarGuiaModo, validarLlegadaCorregida, validarRegistroGuiaPanel, parametroDescripcionOtros, parametroMotivoDeTipo, type CasoAnulacion, type DatosGuia, type EventoPedidos, type EstadoSunat, type RespuestaConsulta, type ModoNubefact, type OrigenGuia, type RegistroGuiaPanel, type RespuestaEmision, type TrasladoGuia,
} from '@/domain/guia-electronica'
import type { GuiaFila } from '@/domain/guias-busqueda'
import { estadoDePreGuia, numeroDePreGuia, type PreGuiaVista } from '@/domain/pre-guia'
import type { EstadoCorrelativo } from '@/domain/numeracion-guias'
import { etapaConAvance, type SalidaResumen, type SalidaVista } from '@/domain/despacho'
import type { EstadoRequisito, TipoDocumento } from '@/domain/documentos'
import type { ExtrasLsFr } from '@/domain/ls-fr-43-03'
import type { Actor, ResultadoAccion } from '../repositorio'
import type { IntercambioNumero, RepositorioDocumentacion } from '../repositorio-documentacion'
import { crearClienteServidor } from '@/lib/supabase-servidor'
import { nombresDe } from './entradas-supabase'
import { DocumentosSupabase } from './documentos-supabase'
import { mensajeHumano, rpc, s, traerTodo, type Fila } from './util'

// ESTE ADAPTADOR NO SE EJECUTÓ CONTRA UNA BASE REAL (misma limitación que los demás). Está verificado contra el contrato de las funciones SQL de la migración
// 0019 (probada en Postgres local: tests/db/documentacion.test.ts) y por tipos.

const dia = (v: unknown) => String(v).slice(0, 10)
const mal = (error: { code?: string; message: string }) => ({ ok: false as const, mensaje: mensajeHumano(error) })
const sch = () => crearClienteServidor().schema('wms')

function guiaVista(g: Fila, nombres: Map<string, string>): GuiaVista {
  return {
    id: String(g.id), numero: String(g.numero), estado: g.estado === 'ANULADA' ? 'ANULADA' : 'VIGENTE',
    lineas: ((Array.isArray(g.lineas) ? g.lineas : []) as { producto_codigo: string; producto: string; lote: string; vence: string | null; cantidad: number }[])
      .map((l): LineaGuia => ({ productoCodigo: l.producto_codigo, producto: l.producto, lote: l.lote, vence: l.vence ? dia(l.vence) : null, cantidad: Number(l.cantidad) })),
    placa: s(g.placa), fechaTraslado: g.fecha_traslado ? dia(g.fecha_traslado) : undefined, nota: s(g.nota), registradaPor: nombres.get(String(g.registrada_por)) ?? 'Usuario', registradaEn: String(g.registrada_en),
    anuladaMotivo: s(g.motivo_anulacion), anuladaEn: g.anulada_en ? String(g.anulada_en) : undefined,
    origen: (s(g.origen) ?? 'MANUAL') as OrigenGuia, entorno: s(g.entorno) as ModoNubefact | undefined, enlace: s(g.enlace), enlaceXml: s(g.enlace_xml), estadoSunat: s(g.estado_sunat) as EstadoSunat | undefined,
    bultos: g.bultos == null ? undefined : Number(g.bultos), pesoKg: g.peso_kg == null ? undefined : Number(g.peso_kg), fechaInicio: g.fecha_inicio_traslado ? dia(g.fecha_inicio_traslado) : undefined,
    fechaEmision: g.fecha_emision ? dia(g.fecha_emision) : undefined,
    casoAnulacion: g.caso_anulacion == null ? undefined : (Number(g.caso_anulacion) as CasoAnulacion), bajaSunat: s(g.baja_sunat) as GuiaVista['bajaSunat'],
  }
}

export class DocumentacionSupabase extends DocumentosSupabase implements RepositorioDocumentacion {
  /** El buscador de guías: todas las guías (vigentes y anuladas) unidas a su orden de salida (cliente o proveedor, pedido, ruta). */
  async listarGuias(): Promise<GuiaFila[]> {
    const [gs, salidas, rutas, personal, vehiculos] = await Promise.all([
      traerTodo('guias_remision', 'wms', '*', ['registrada_en']), this.listarSalidas(),
      traerTodo('rutas', 'wms', 'id, numero, conductor_id, vehiculo_id'), traerTodo('personal_transporte', 'wms', 'id, nombre'), traerTodo('vehiculos', 'wms', 'id, placa'),
    ])
    const nombres = await nombresDe(gs.map((g) => s(g.registrada_por)).filter(Boolean) as string[])
    const porSalida = new Map(salidas.map((x) => [x.id, x]))
    const rutaPorNumero = new Map(rutas.map((r) => [String(r.numero), r]))
    const nombrePersona = new Map(personal.map((p) => [String(p.id), String(p.nombre)]))
    const placaDe = new Map(vehiculos.map((v) => [String(v.id), String(v.placa)]))
    const { data: pg } = await sch().from('guia_numeros').select('serie, numero, estado, detalle, salida_id, reservado_en').eq('pre_guia', true).eq('archivado', false).in('estado', ['RESERVADO', 'SIN_USAR'])
    const prefilas: GuiaFila[] = ((pg ?? []) as Fila[]).map((f) => {
      const so = porSalida.get(String(f.salida_id))
      const ruta = so?.rutaNumero ? rutaPorNumero.get(so.rutaNumero) : undefined
      const placa = ruta?.vehiculo_id ? placaDe.get(String(ruta.vehiculo_id)) : undefined
      const conductor = ruta?.conductor_id ? nombrePersona.get(String(ruta.conductor_id)) : undefined
      const estado = estadoDePreGuia({ cancelada: f.estado === 'SIN_USAR', placa, conductor })
      return {
        id: `pre-${f.serie}-${f.numero}`, numero: numeroDePreGuia(String(f.serie), Number(f.numero)), salidaId: String(f.salida_id), salidaNumero: so?.numero ?? '—', pedidoNumero: so?.pedidoNumero, tipoOrden: so?.tipo,
        rolDestinatario: so?.tipo === 'PROVEEDOR' ? 'PROVEEDOR' : 'CLIENTE', destinatario: so?.cliente, rutaNumero: so?.rutaNumero, placa, conductor, fecha: String(f.reservado_en).slice(0, 10),
        origen: 'NUBEFACT', anulada: false, preGuia: estado === 'ENVIADA' ? undefined : estado, motivoAnulacion: f.estado === 'SIN_USAR' ? s(f.detalle) : undefined,
      }
    })
    const enviadas = gs.map((g): GuiaFila => {
      const v = guiaVista(g, nombres)
      const so = porSalida.get(String(g.salida_id))
      const ruta = so?.rutaNumero ? rutaPorNumero.get(so.rutaNumero) : undefined
      return {
        id: v.id, numero: v.numero, salidaId: String(g.salida_id), salidaNumero: so?.numero ?? '—', pedidoNumero: so?.pedidoNumero, tipoOrden: so?.tipo, rolDestinatario: so?.tipo === 'PROVEEDOR' ? 'PROVEEDOR' : 'CLIENTE',
        destinatario: so?.cliente, rutaNumero: so?.rutaNumero, placa: v.placa ?? (ruta?.vehiculo_id ? placaDe.get(String(ruta.vehiculo_id)) : undefined),
        conductor: ruta?.conductor_id ? nombrePersona.get(String(ruta.conductor_id)) : undefined,
        fecha: v.fechaEmision ?? v.registradaEn.slice(0, 10), fechaTraslado: v.fechaInicio ?? v.fechaTraslado, bultos: v.bultos, pesoKg: v.pesoKg, unidades: v.lineas.reduce((t, l) => t + l.cantidad, 0),
        origen: v.origen, entorno: v.entorno, estadoSunat: v.estadoSunat, anulada: v.estado === 'ANULADA', motivoAnulacion: v.anuladaMotivo, enlace: v.enlace, registradaPor: v.registradaPor,
      }
    })
    return [...prefilas, ...enviadas].sort((a, b) => b.fecha.localeCompare(a.fecha) || b.numero.localeCompare(a.numero))
  }

  async paqueteSalida(salidaId: string): Promise<PaqueteSalida | null> {
    const salida = await this.obtenerSalida(salidaId)
    if (!salida) return null
    const [pq, gs, ped, orden] = await Promise.all([
      sch().rpc('paquete_documental', { p_salida: salidaId }), sch().from('guias_remision').select('*').eq('salida_id', salidaId).order('registrada_en'),
      sch().from('pedidos_despacho').select('cliente_ruc').eq('salida_id', salidaId).eq('vigente', true).maybeSingle(),
      sch().from('ordenes_picking').select('id, ordenes_picking_lineas(conformidad)').eq('salida_id', salidaId).neq('estado', 'CANCELADA').maybeSingle(),
    ])
    if (pq.error) throw new Error(mensajeHumano(pq.error))
    const ruc = s((ped.data as Fila | null)?.cliente_ruc)
    const items = new Map<string, ItemPaquete>()
    for (const f of (pq.data ?? []) as Fila[]) {
      const k = `${f.linea_id}|${f.lote_id}`
      const it = items.get(k) ?? { lineaId: String(f.linea_id), productoId: String(f.producto_id), productoCodigo: String(f.producto_codigo), producto: String(f.producto), loteId: String(f.lote_id), lote: String(f.lote), cantidad: Number(f.cantidad), requisitos: [] }
      it.requisitos.push({ tipo: f.tipo as TipoDocumento, exigido: Boolean(f.exigido), estado: f.estado as EstadoRequisito, documentoId: s(f.documento_id), nombreArchivo: s(f.nombre_archivo), vigenteHasta: f.vigente_hasta ? dia(f.vigente_hasta) : undefined })
      items.set(k, it)
    }
    const filas = ((gs.data ?? []) as Fila[])
    const nombres = await nombresDe(filas.map((g) => String(g.registrada_por)))
    const todas = filas.map((g) => guiaVista(g, nombres))
    const lineasOrden = ((orden.data as { ordenes_picking_lineas?: { conformidad: string }[] } | null)?.ordenes_picking_lineas ?? [])
    let copias = 1
    if (ruc) { const { data } = await sch().from('perfil_documental_cliente').select('copias').eq('ruc', ruc).maybeSingle(); copias = Number((data as Fila | null)?.copias ?? 1) }
    const lista = [...items.values()]
    return {
      salidaId, salidaNumero: salida.numero, pedidoNumero: salida.pedidoNumero, cliente: salida.cliente, ruc, conforme: lineasOrden.length > 0 && lineasOrden.every((l) => l.conformidad === 'CONFORME'),
      guia: todas.find((g) => g.estado === 'VIGENTE'), guiasAnuladas: todas.filter((g) => g.estado === 'ANULADA'), items: lista, completo: paqueteDeItemsCompleto(lista), faltantes: faltantesDelPaquete(lista), copias,
    }
  }

  async registrarGre(salidaId: string, numero: string, nota: string | undefined, _actor: Actor, archivoRef?: string): Promise<ResultadoAccion<{ id: string }>> {
    const bloqueo = validarNumeroGre(numero)
    if (bloqueo) return { ok: false, mensaje: bloqueo, errores: { numero: bloqueo } }
    // SA-2: la GRE de un cliente de almacenamiento ya vino con su PDF al crear la orden: se guarda junto al número
    if (!archivoRef) {
      const { data: sal } = await sch().from('salidas').select('tipo, gre_archivo').eq('id', salidaId).maybeSingle()
      if ((sal as Fila | null)?.tipo === 'CLIENTE') archivoRef = s((sal as Fila).gre_archivo)
    }
    const { data, error } = await rpc('registrar_gre', { p_salida: salidaId, p_numero: normalizarNumeroGre(numero), p_nota: nota?.trim() || null, p_archivo_ref: archivoRef ?? null })
    return error ? mal(error) : { ok: true, id: String(data) }
  }

  async registrarGuiaPanel(salidaId: string, r: RegistroGuiaPanel, _actor: Actor): Promise<ResultadoAccion<{ id: string; numero: string }>> {
    const errores = validarRegistroGuiaPanel(r, new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' }))
    const [campo, mensaje] = Object.entries(errores)[0] ?? []
    if (campo) return { ok: false, mensaje: mensaje!, errores }
    const numero = normalizarNumeroGre(r.numero)
    const { data, error } = await rpc('registrar_guia_panel', {
      p_salida: salidaId, p_numero: numero, p_fecha_emision: r.fechaEmision, p_estado: r.estado, p_enlace: r.enlace?.trim() || null, p_archivo_ref: r.archivoRef ?? null, p_nota: r.nota?.trim() || null,
    })
    return error ? mal(error) : { ok: true, id: String(data), numero }
  }

  async anularGre(guiaId: string, motivo: string, _actor: Actor): Promise<ResultadoAccion> {
    const { error } = await rpc('anular_gre', { p_guia: guiaId, p_motivo: motivo })
    return error ? mal(error) : { ok: true }
  }

  async datosGuia(salidaId: string): Promise<DatosGuia | null> {
    const { data, error } = await rpc('contexto_guia', { p_salida: salidaId })
    if (error || !data) return null
    const c = data as Record<string, any>
    // SA-2: en una venta manual todavía sin pedido en la bandeja, el cliente es el que se escribió en la orden
    const { data: sal } = await sch().from('salidas').select('cliente_manual, pedido_numero, llegada_corregida').eq('id', salidaId).maybeSingle()
    const cm = ((sal as Fila | null)?.cliente_manual ?? null) as Record<string, unknown> | null
    const cli = (c.pedido?.snapshot?.cliente ?? (cm ? { nombre: cm.razon_social, ruc: cm.ruc, direccion: cm.direccion, ubigeo: cm.ubigeo } : {})) as Record<string, unknown>
    const tipoDocumento = !c.pedido?.snapshot?.cliente && cm?.tipo_documento === 'DNI' ? ('DNI' as const) : undefined
    const par = (c.parametros ?? {}) as Record<string, string>
    const lc = ((sal as Fila | null)?.llegada_corregida ?? null) as Record<string, unknown> | null
    const llegadaCorregida = lc && s(lc.direccion) && s(lc.ubigeo) ? { direccion: s(lc.direccion)!, ubigeo: s(lc.ubigeo)!, motivo: s(lc.motivo) ?? '' } : undefined
    return {
      salidaId, salidaNumero: String(c.salida.numero), tipo: c.salida.tipo, conforme: Boolean(c.salida.conforme), pedidoNumero: s(c.pedido?.numero) ?? s((sal as Fila | null)?.pedido_numero),
      destinatario: { nombre: s(c.pedido?.cliente) ?? s(cli.nombre), ruc: s(c.pedido?.ruc) ?? s(cli.ruc), direccion: llegadaCorregida?.direccion ?? s(cli.direccion), ubigeo: llegadaCorregida?.ubigeo ?? s(cli.ubigeo), distrito: s(cli.distrito), tipoDocumento },
      llegadaCorregida,
      lineas: ((c.lineas ?? []) as { producto_codigo: string; producto: string; lote: string; vence: string | null; cantidad: number }[])
        .map((l): LineaGuia => ({ productoCodigo: l.producto_codigo, producto: l.producto, lote: l.lote, vence: l.vence ? dia(l.vence) : null, cantidad: Number(l.cantidad) })),
      bultos: Number(c.bultos ?? 0),
      ruta: c.ruta ? { id: String(c.ruta.id), numero: String(c.ruta.numero), fecha: dia(c.ruta.fecha), placa: s(c.ruta.placa), conductor: s(c.ruta.conductor), conductorDni: s(c.ruta.conductor_dni), conductorDocumentoTipo: c.ruta.conductor_documento_tipo === 'CE' || c.ruta.conductor_documento_tipo === 'PASAPORTE' ? c.ruta.conductor_documento_tipo : 'DNI',
        conductorLicencia: s(c.ruta.conductor_licencia), auxiliar: s(c.ruta.auxiliar), conductorReal: s(c.ruta.conductor_real) } : undefined,
      partida: { ubigeo: par.guia_partida_ubigeo ?? '', direccion: par.guia_partida_direccion ?? '' },
      motivoTraslado: c.salida.tipo === 'DISTRIBUCION' ? (par.guia_motivo_traslado ?? 'VENTA') : motivoDeTraslado(c.salida.tipo).texto, modalidad: par.guia_modalidad_transporte ?? 'TRANSPORTE PRIVADO', serie: par.guia_serie ?? 'TTT1',
      guiaModo: normalizarGuiaModo(par.guia_modo),
      motivoCodigo: s(par[parametroMotivoDeTipo(c.salida.tipo)]), motivoOtrosDescripcion: s(par[parametroDescripcionOtros(c.salida.tipo)]), correlativoConfirmado: Boolean(c.correlativo?.confirmado),
      reglasBaja: { plazoHoras: par.sunat_baja_plazo_horas ?? 'PENDIENTE', trasInicioTraslado: par.sunat_baja_tras_inicio_traslado ?? 'PENDIENTE', soportadaPorApi: par.nubefact_baja_soportada ?? 'PENDIENTE' },
    }
  }

  async corregirLlegadaGuia(salidaId: string, c: { direccion: string; ubigeo: string; motivo: string }, _actor: Actor): Promise<ResultadoAccion> {
    const errores = validarLlegadaCorregida(c)
    const [campo, mensaje] = Object.entries(errores)[0] ?? []
    if (campo) return { ok: false, mensaje: mensaje!, errores }
    const { error } = await rpc('corregir_llegada_guia', { p_salida: salidaId, p_direccion: c.direccion.trim(), p_ubigeo: c.ubigeo.trim(), p_motivo: c.motivo.trim() })
    return error ? mal(error) : { ok: true }
  }

  async registrarGuiaElectronica(salidaId: string, r: Extract<RespuestaEmision, { ok: true }>, t: TrasladoGuia, payload: unknown, _actor: Actor): Promise<ResultadoAccion<{ id: string; numero: string }>> {
    const { data, error } = await rpc('registrar_guia_electronica', {
      p_salida: salidaId, p_numero: r.numero, p_entorno: r.entorno, p_fecha_inicio: t.fechaInicio, p_peso: t.pesoKg,
      p_payload: payload ?? null, p_respuesta: r.cruda ?? null, p_estado_sunat: r.estadoSunat, p_enlace: r.enlace ?? null, p_enlace_xml: r.enlaceXml ?? null,
      p_enlace_cdr: r.enlaceCdr ?? null, p_hash: r.hash || null,
    })
    return error ? mal(error) : { ok: true, id: String(data), numero: r.numero }
  }

  async reservarNumeroGuia(serie: string, entorno: ModoNubefact, salidaId: string): Promise<ResultadoAccion<{ numero: number; reintento: boolean; intercambio?: IntercambioNumero }>> {
    const { data, error } = await rpc('reservar_numero_guia', { p_serie: serie, p_entorno: entorno, p_salida: salidaId })
    if (error) return mal(error)
    const r = (data ?? {}) as { numero?: number; reintento?: boolean; intercambio?: { salida: string; numero_anterior: number; numero_nuevo: number; mi_numero_anterior: number; mi_numero_nuevo: number } | null }
    const x = r.intercambio
    return { ok: true, numero: Number(r.numero), reintento: Boolean(r.reintento), intercambio: x ? { salidaIdOtra: String(x.salida), numeroAnteriorOtra: Number(x.numero_anterior), numeroNuevoOtra: Number(x.numero_nuevo), miNumeroAnterior: Number(x.mi_numero_anterior), miNumeroNuevo: Number(x.mi_numero_nuevo) } : undefined }
  }

  async liberarNumeroGuia(serie: string, numero: number, motivo?: string): Promise<ResultadoAccion> {
    const { error } = await rpc('liberar_numero_guia', { p_serie: serie, p_numero: numero, p_motivo: motivo ?? null })
    return error ? mal(error) : { ok: true }
  }

  async marcarNumeroGuiaOcupado(serie: string, numero: number, detalle?: string): Promise<ResultadoAccion> {
    const { error } = await rpc('marcar_numero_guia_ocupado', { p_serie: serie, p_numero: numero, p_detalle: detalle ?? null })
    return error ? mal(error) : { ok: true }
  }

  async crearPreGuia(salidaId: string, serie: string, entorno: ModoNubefact): Promise<ResultadoAccion<{ serie: string; numero: number; nueva: boolean }>> {
    const { data, error } = await rpc('crear_pre_guia', { p_serie: serie, p_entorno: entorno, p_salida: salidaId })
    if (error) return mal(error)
    const r = (data ?? {}) as { serie?: string; numero?: number; nueva?: boolean }
    return { ok: true, serie: String(r.serie ?? serie), numero: Number(r.numero), nueva: Boolean(r.nueva) }
  }

  async cancelarPreGuia(salidaId: string, motivo: string): Promise<ResultadoAccion<{ cancelada: boolean }>> {
    const { data, error } = await rpc('cancelar_pre_guia', { p_salida: salidaId, p_motivo: motivo })
    return error ? mal(error) : { ok: true, cancelada: Boolean(data) }
  }

  async preGuiaDe(salidaId: string): Promise<PreGuiaVista | null> {
    const { data } = await sch().from('guia_numeros').select('serie, numero, estado, entorno, detalle').eq('salida_id', salidaId).eq('pre_guia', true).eq('archivado', false).in('estado', ['RESERVADO', 'USADO', 'SIN_USAR']).order('reservado_en', { ascending: false })
    const filas = (data ?? []) as Fila[]
    const f = filas.find((x) => x.estado === 'RESERVADO') ?? filas.find((x) => x.estado === 'USADO') ?? filas[0]
    if (!f) return null
    const datos = await this.datosGuia(salidaId)
    const placa = datos?.ruta?.placa ?? undefined; const conductor = datos?.ruta?.conductor ?? undefined
    const estado = estadoDePreGuia({ cancelada: f.estado === 'SIN_USAR', guiaEnviada: f.estado === 'USADO', placa, conductor })
    return { salidaId, serie: String(f.serie), numero: Number(f.numero), numeroCompleto: numeroDePreGuia(String(f.serie), Number(f.numero)), estado, rutaNumero: datos?.ruta?.numero, placa, conductor, entorno: s(f.entorno), motivoCancelacion: f.estado === 'SIN_USAR' ? s(f.detalle) : undefined }
  }

  async numerosSinUsar(serie: string): Promise<{ numero: number; numeroCompleto: string; motivo?: string; salidaNumero?: string }[]> {
    const k = serie.toUpperCase()
    const { data } = await sch().from('guia_numeros').select('numero, detalle, salida_id').eq('serie', k).eq('estado', 'SIN_USAR').eq('archivado', false).not('enviado_en', 'is', null).order('numero')
    const filas = (data ?? []) as Fila[]
    const ids = [...new Set(filas.map((f) => s(f.salida_id)).filter(Boolean) as string[])]
    const nums = new Map<string, string>()
    if (ids.length) for (const r of (((await sch().from('salidas').select('id, numero').in('id', ids)).data ?? []) as Fila[])) nums.set(String(r.id), String(r.numero))
    return filas.map((f) => ({ numero: Number(f.numero), numeroCompleto: numeroDePreGuia(k, Number(f.numero)), motivo: s(f.detalle), salidaNumero: f.salida_id ? nums.get(String(f.salida_id)) : undefined }))
  }

  async estadoNumeracionGuia(serie: string): Promise<EstadoCorrelativo | null> {
    const { data: c } = await sch().from('guia_correlativos').select('serie, ultimo, confirmado').eq('serie', serie.toUpperCase()).maybeSingle()
    if (!c) return null
    const { data: r } = await sch().from('guia_numeros').select('numero, salida_id').eq('serie', serie.toUpperCase()).eq('estado', 'RESERVADO').eq('pre_guia', false).eq('archivado', false).order('numero').limit(1).maybeSingle()
    let salidaNumero: string | undefined
    if (r && (r as Fila).salida_id) salidaNumero = s(((await sch().from('salidas').select('numero').eq('id', String((r as Fila).salida_id)).maybeSingle()).data as Fila | null)?.numero)
    const { data: libre } = await sch().from('guia_numeros').select('numero').eq('serie', serie.toUpperCase()).or('estado.eq.LIBERADO,and(estado.eq.SIN_USAR,enviado_en.is.null)').eq('archivado', false).order('numero').limit(1).maybeSingle()
    const { count: preGuias } = await sch().from('guia_numeros').select('numero', { count: 'exact', head: true }).eq('serie', serie.toUpperCase()).eq('estado', 'RESERVADO').eq('pre_guia', true).eq('archivado', false)
    const sinUsar = (await this.numerosSinUsar(serie)).map((x) => ({ numero: x.numero, motivo: x.motivo }))
    const fila = c as Fila
    return {
      preGuias: preGuias ?? 0, sinUsar,
      serie: String(fila.serie), ultimo: Number(fila.ultimo), confirmado: Boolean(fila.confirmado),
      proximo: libre ? Number((libre as Fila).numero) : r ? Number((r as Fila).numero) : Number(fila.ultimo) + 1,
      enCurso: r ? { numero: Number((r as Fila).numero), salidaNumero, incierta: true } : undefined,
    }
  }

  async confirmarCorrelativoGuia(serie: string, inicial: number, nota: string | undefined, _actor: Actor): Promise<ResultadoAccion> {
    const { error } = await rpc('confirmar_correlativo_guia', { p_serie: serie, p_inicial: inicial, p_nota: nota?.trim() || null })
    return error ? mal(error) : { ok: true }
  }

  async corregirCorrelativoGuia(serie: string, ultimo: number, motivo: string, _actor: Actor): Promise<ResultadoAccion> {
    const { error } = await rpc('corregir_correlativo_guia', { p_serie: serie, p_ultimo: ultimo, p_motivo: motivo })
    return error ? mal(error) : { ok: true }
  }

  async actualizarEstadoGuia(guiaId: string, c: Extract<RespuestaConsulta, { ok: true }>, _actor: Actor): Promise<ResultadoAccion<{ estadoSunat: EstadoSunat | 'ANULADA' }>> {
    const { data, error } = await rpc('actualizar_estado_guia', {
      p_guia: guiaId, p_estado: c.anuladaEnNubefact ? 'ANULADA' : c.estadoSunat, p_enlace: c.enlace ?? null, p_enlace_xml: c.enlaceXml ?? null, p_enlace_cdr: c.enlaceCdr ?? null, p_hash: c.hash ?? null,
      p_respuesta: c.cruda ?? null, p_error: c.error ?? null,
    })
    return error ? mal(error) : { ok: true, estadoSunat: String(data) as EstadoSunat | 'ANULADA' }
  }

  async anularGuia(guiaId: string, caso: CasoAnulacion, motivo: string, _actor: Actor): Promise<ResultadoAccion<{ caso: CasoAnulacion; conformidadReabierta: boolean; bajaSunat: 'PENDIENTE' | 'NO_APLICA' }>> {
    const { data, error } = await rpc('anular_guia', { p_guia: guiaId, p_caso: caso, p_motivo: motivo })
    if (error) return mal(error)
    const r = (data ?? {}) as { conformidad_reabierta?: boolean; baja_sunat?: string }
    return { ok: true, caso, conformidadReabierta: Boolean(r.conformidad_reabierta), bajaSunat: r.baja_sunat === 'PENDIENTE' ? 'PENDIENTE' : 'NO_APLICA' }
  }

  async eventosPedidos(filtro?: { salidaId?: string; soloPendientes?: boolean }): Promise<EventoPedidos[]> {
    let q = sch().from('eventos_pedidos').select('*').order('creado_en', { ascending: false }).limit(200)
    if (filtro?.salidaId) q = q.eq('salida_id', filtro.salidaId)
    if (filtro?.soloPendientes) q = q.eq('estado', 'PENDIENTE')
    const { data } = await q
    return ((data ?? []) as Fila[]).map((f): EventoPedidos => ({
      id: String(f.id), tipo: f.tipo === 'GUIA_ANULADA' ? 'GUIA_ANULADA' : 'GUIA_EMITIDA', estado: f.estado === 'ENVIADO' ? 'ENVIADO' : 'PENDIENTE', intentos: Number(f.intentos ?? 0),
      ultimoError: s(f.ultimo_error), creadoEn: String(f.creado_en), salidaId: String(f.salida_id), guiaId: String(f.guia_id), payload: (f.payload ?? {}) as Record<string, unknown>,
    }))
  }

  async marcarEventoPedidos(id: string, enviado: boolean, error: string | undefined, _actor: Actor): Promise<ResultadoAccion> {
    const r = await rpc('marcar_evento_pedidos', { p_evento: id, p_enviado: enviado, p_error: error ?? null })
    return r.error ? mal(r.error) : { ok: true }
  }

  async salidasDeRuta(rutaId: string): Promise<string[]> {
    const { data } = await sch().from('ruta_paradas').select('salida_id, secuencia').eq('ruta_id', rutaId).eq('activa', true).order('secuencia')
    return ((data ?? []) as Fila[]).filter((p) => p.salida_id).map((p) => String(p.salida_id))
  }

  /** El formato LS-FR.43.03 toma el N.° de guía de lo registrado. */
  protected override async extrasLsFr(rutaId: string): Promise<ExtrasLsFr> {
    const [base, { data: paradas }] = await Promise.all([super.extrasLsFr(rutaId), sch().from('ruta_paradas').select('pedido_id, salida_id').eq('ruta_id', rutaId).eq('activa', true)])
    const salidas = ((paradas ?? []) as Fila[]).filter((p) => p.salida_id)
    const { data: gs } = await sch().from('guias_remision').select('salida_id, numero').eq('estado', 'VIGENTE').in('salida_id', salidas.length ? salidas.map((p) => String(p.salida_id)) : ['00000000-0000-0000-0000-000000000000'])
    const numero = new Map(((gs ?? []) as Fila[]).map((g) => [String(g.salida_id), String(g.numero)]))
    const guias: Record<string, string> = {}
    for (const p of salidas) { const n = numero.get(String(p.salida_id)); if (n) guias[String(p.pedido_id ?? `orden:${p.salida_id}`)] = n }
    return { ...base, guias }
  }

  /** Gancho para S7 y S8: lo que ya pasó con cada salida después de la conformidad (embalada, cargada). */
  protected async avancePorSalida(): Promise<Map<string, { embalada?: boolean; cargada?: boolean; sinEmbalaje?: boolean }>> { return new Map() }

  /** La lista de salidas suma lo de la documentación: la guía vigente y cuántos documentos exigidos faltan. */
  private async conDocumentacion<T extends SalidaResumen>(salidas: T[]): Promise<T[]> {
    if (salidas.length === 0) return salidas
    const [res, gs, extra, anuladas, pres, pars, evs] = await Promise.all([sch().rpc('documentacion_resumen'), sch().from('guias_remision').select('salida_id, numero').eq('estado', 'VIGENTE'), this.avancePorSalida(), sch().from('guias_remision').select('salida_id').eq('estado', 'ANULADA'), sch().from('guia_numeros').select('salida_id, serie, numero').eq('pre_guia', true).eq('estado', 'RESERVADO').eq('archivado', false), traerTodo('ruta_paradas', 'wms', 'id, salida_id, activa'), traerTodo('ruta_paradas_eventos', 'wms', 'id, parada_id, evento, creado_en, deshace_evento')])
    // Resultado de la entrega marcado por el conductor: alimenta «Entregada» / «No entregada».
    const salidaDeParada = new Map(pars.filter((p) => p.activa && p.salida_id).map((p) => [String(p.id), String(p.salida_id)]))
    const resultado = new Map<string, 'ENTREGADA' | 'NO_ENTREGADA'>()
    const deshechos = new Set(evs.filter((ev) => ev.deshace_evento).map((ev) => String(ev.deshace_evento)))   // 0089: un rechazo deshecho ya no cuenta
    const finales = evs.filter((ev) => ['ENTREGADO', 'NO_ENTREGADO', 'RECHAZADO'].includes(String(ev.evento)) && !deshechos.has(String(ev.id)) && salidaDeParada.has(String(ev.parada_id))).sort((a, b) => String(a.creado_en).localeCompare(String(b.creado_en)))
    for (const ev of finales) resultado.set(salidaDeParada.get(String(ev.parada_id))!, ev.evento === 'ENTREGADO' ? 'ENTREGADA' : 'NO_ENTREGADA')   // vale el último
    const falta = new Map(((res.data ?? []) as Fila[]).map((r) => [String(r.salida_id), Number(r.faltantes)]))
    const guia = new Map(((gs.data ?? []) as Fila[]).map((g) => [String(g.salida_id), String(g.numero)]))
    const conAnulada = new Set(((anuladas.data ?? []) as Fila[]).map((g) => String(g.salida_id)))
    const preGuia = new Map(((pres.data ?? []) as Fila[]).map((g) => [String(g.salida_id), numeroDePreGuia(String(g.serie), Number(g.numero))]))
    return salidas.map((x) => {
      const conforme = x.etapa === 'CONFORME'
      const faltantes = conforme ? falta.get(x.id) : undefined
      const numero = guia.get(x.id)
      return { ...x, resultadoEntrega: x.etapa === 'CONFIRMADA' ? resultado.get(x.id) : undefined, guia: numero, preGuia: numero ? undefined : preGuia.get(x.id), documentosFaltantes: faltantes, faltaGuiaVigente: (x.etapa === 'CONFIRMADA' || x.etapa === 'ENTREGADA_AL_TRANSPORTISTA') && !numero && conAnulada.has(x.id) ? true : undefined, etapa: etapaConAvance(x.etapa, { guia: !!numero, paquete: faltantes === 0, ...extra.get(x.id) }) }
    })
  }

  override async listarSalidas(): Promise<SalidaResumen[]> { return this.conDocumentacion(await super.listarSalidas()) }

  override async obtenerSalida(id: string): Promise<SalidaVista | null> {
    const v = await super.obtenerSalida(id)
    return v ? (await this.conDocumentacion([v]))[0] : null
  }
}

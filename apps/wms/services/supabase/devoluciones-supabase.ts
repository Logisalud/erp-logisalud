import type { AvisadaPorConductor } from '@/domain/devoluciones-flujo'
import 'server-only'

import { crearClienteServidor } from '@/lib/supabase-servidor'
import {
  MOTIVOS_DE_FABRICA, PARAMETROS_DE_FABRICA, destinosDe,
  type AvisoDevolucion, type CasoDevolucion, type CodigoMotivo, type ConteoLinea, type EntradaCaso, type EstadoCaso, type EstadoExterior, type Evaluacion, type FacturaCandidata,
  type FacturaOrigen, type LineaCaso, type MotivoDevolucion, type ParametrosDevolucion, type TipoAviso, type DestinoAviso,
  type EntradaCanje, type EnvioCliente, type HitoGreen, type RespuestaEnlaceDevolucion, type RespuestaEnvioDevolucion,
} from '@/domain/devoluciones'
import { numeroComprobante, type LineaComprobante } from '@/domain/facturacion'
import type { Actor, ResultadoAccion } from '../repositorio'
import type { NotaDevolucion, OrdenOrigenDevolucion, RepositorioDevoluciones, ResultadoCasoNuevo } from '../repositorio-devoluciones'
import { nombresDe } from './entradas-supabase'
import { FacturacionSupabase } from './facturacion-supabase'
import { mensajeHumano, rpc, s, traerTodo, type Fila } from './util'

// Verificado contra las funciones de la migración 0088 (Postgres local, tests/db/devoluciones.test.ts) y por tipos.
const dia = (v: unknown) => String(v ?? '').slice(0, 10)
const persona = (id: unknown, nombres: Map<string, string>) => ({ id: String(id), nombre: nombres.get(String(id)) ?? 'Usuario' })
const db = () => crearClienteServidor().schema('wms')

/** Las órdenes que devuelven `orden_para_devolucion` y `ordenes_recientes_para_devolucion` (mismo formato). */
function aOrdenes(data: unknown): OrdenOrigenDevolucion[] {
  return ((data ?? []) as Fila[]).map((o) => ({
    salidaId: String(o.salida_id), salidaNumero: String(o.salida_numero), guia: String(o.guia), pedidoNumero: s(o.pedido_numero), cliente: String(o.cliente ?? ''), ruc: s(o.ruc), entrega: o.entrega ? dia(o.entrega) : null,
    lineas: ((o.lineas ?? []) as Fila[]).map((l) => ({ productoCodigo: String(l.producto_codigo), producto: String(l.producto), lote: String(l.lote), vence: l.vence ? dia(l.vence) : null, cantidad: Number(l.cantidad) })),
  }))
}

function aLinea(f: Fila): LineaCaso {
  return {
    id: String(f.id), productoId: s(f.producto_id), productoCodigo: String(f.producto_codigo), producto: String(f.producto), lote: String(f.lote), vence: f.vence ? dia(f.vence) : null,
    despachada: f.despachada == null ? null : Number(f.despachada), aceptada: f.aceptada == null ? null : Number(f.aceptada), aDevolver: Number(f.a_devolver),
    recibida: f.recibida == null ? null : Number(f.recibida), estadoExterior: (s(f.estado_exterior) ?? null) as EstadoExterior | null, guia: s(f.guia) ?? null, factura: s(f.factura) ?? null,
    motivo: String(f.motivo ?? '') as CodigoMotivo, motivoTexto: s(f.motivo_texto) ?? null,
  }
}

function aCaso(f: Fila, lineas: Fila[], eventos: Fila[], tareas: Fila[], nombres: Map<string, string>, hitos: Fila[] = [], enlaces: Fila[] = []): CasoDevolucion {
  const canje = f.canje as Fila | null
  const enlace = enlaces.filter((x) => !x.revocado_en).sort((a, b) => String(b.creado_en).localeCompare(String(a.creado_en)))[0]
  const decision = f.decision_resultado
    ? { resultado: f.decision_resultado as 'AUTOMATICA' | 'EXCEPCION_APROBADA' | 'RECHAZADA', por: f.decision_por ? persona(f.decision_por, nombres) : undefined, en: String(f.decision_en ?? f.creado_en), motivo: s(f.decision_motivo) }
    : undefined
  return {
    id: String(f.id), numero: String(f.numero), origen: f.origen as CasoDevolucion['origen'], estado: f.estado as EstadoCaso, ambito: f.ambito as CasoDevolucion['ambito'], resolucion: f.resolucion as CasoDevolucion['resolucion'],
    cliente: { ruc: String(f.cliente_ruc), nombre: String(f.cliente_nombre), direccion: s(f.cliente_direccion) }, vendedor: s(f.vendedor),
    salidaId: s(f.salida_id), salidaNumero: s(f.salida_numero), pedidoNumero: s(f.pedido_numero), guia: s(f.guia), factura: (f.factura ?? undefined) as FacturaOrigen | undefined,
    contacto: (f.contacto ?? undefined) as CasoDevolucion['contacto'], recojo: (f.recojo ?? undefined) as CasoDevolucion['recojo'], entregadoEn: s(f.entregado_en) ?? null,
    creadoEn: String(f.creado_en), creadoPor: persona(f.creado_por, nombres), observaciones: s(f.observaciones),
    lineas: lineas.sort((a, b) => Number(a.orden) - Number(b.orden)).map(aLinea), evaluacion: f.evaluacion as Evaluacion, decision,
    conteo: f.conteo_por ? { por: persona(f.conteo_por, nombres), en: String(f.conteo_en) } : null,
    verificacion: f.verificado_por ? { por: persona(f.verificado_por, nombres), en: String(f.verificado_en) } : null,
    nota: f.nota_numero ? { numero: String(f.nota_numero), fecha: dia(f.nota_fecha), enviadaEn: s(f.nota_enviada_en) ?? null, origen: 'REGISTRADA' } : null,
    cierreComercial: f.cierre_comercial_tipo ? { tipo: f.cierre_comercial_tipo as 'NOTA' | 'EXCEPCIONAL' | 'CANJE', en: String(f.cierre_comercial_en) } : null,
    recojoProgramado: f.recojo_fecha ? { fecha: dia(f.recojo_fecha), por: f.recojo_programado_por ? persona(f.recojo_programado_por, nombres) : undefined } : null,
    retiradoEn: f.retirado_en ? String(f.retirado_en) : null,
    canje: canje ? { recogido: String(canje.recogido ?? ''), entregado: String(canje.entregado ?? ''), documento: String(canje.documento ?? ''), en: String(canje.en ?? '') } : null,
    enlace: enlace ? { venceEn: String(enlace.vence_en), usado: enlace.usado_en != null } : null,
    hitosGreen: hitos.map((h) => ({ hito: h.hito as HitoGreen, fecha: dia(h.fecha), ticket: String(h.ticket), por: h.por ? persona(h.por, nombres).nombre : undefined }))
      .sort((a, b) => HITOS.indexOf(a.hito) - HITOS.indexOf(b.hito)),
    tareas: tareas.map((t) => ({ id: String(t.id), tipo: 'BAJA_GUIA' as const, creadaEn: String(t.creada_en), cerradaEn: s(t.cerrada_en) ?? null, fechaBaja: t.fecha_baja ? dia(t.fecha_baja) : null, cerradaPor: t.cerrada_por ? persona(t.cerrada_por, nombres).nombre : null })),
    eventos: eventos.sort((a, b) => String(a.en).localeCompare(String(b.en))).map((x) => ({ tipo: String(x.tipo), en: String(x.en), por: x.por ? persona(x.por, nombres).nombre : undefined, detalle: s(x.detalle) })),
    // 0092: la solicitud de ingreso del caso; sin ella, por qué no se pudo crear sola.
    solicitudId: s(f.solicitud_id), reprogramar: Boolean(f.reprogramar),
    ingresoAMano: !f.solicitud_id && f.estado === 'APROBADO' ? (s(eventos.filter((x) => x.tipo === 'INGRESO_A_MANO').pop()?.detalle) ?? null) : null,
  }
}

/** 0092: número y estado de la solicitud de ingreso de cada caso. */
async function conSolicitudes(casos: CasoDevolucion[]): Promise<CasoDevolucion[]> {
  const ids = [...new Set(casos.map((c) => c.solicitudId).filter((x): x is string => !!x))]
  if (!ids.length) return casos
  const filas: Fila[] = []
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await db().from('solicitudes').select('id, numero, estado').in('id', ids.slice(i, i + 200))
    filas.push(...((data ?? []) as Fila[]))
  }
  const m = new Map(filas.map((f) => [String(f.id), f]))
  return casos.map((c) => { const f = c.solicitudId ? m.get(c.solicitudId) : undefined; return f ? { ...c, solicitudNumero: String(f.numero), solicitudEstado: String(f.estado) } : c })
}

const HITOS: readonly string[] = ['SOLICITUD', 'RECOJO', 'LLEGADA_AGENCIA_LIMA', 'ENTREGA_LURIN']
const agrupar = (filas: Fila[]) => { const m = new Map<string, Fila[]>(); for (const f of filas) { const k = String(f.caso_id); m.set(k, [...(m.get(k) ?? []), f]) } return m }
const idsPersonas = (casos: Fila[], eventos: Fila[], tareas: Fila[], hitos: Fila[] = []) =>
  [...casos.flatMap((c) => [s(c.creado_por), s(c.decision_por), s(c.conteo_por), s(c.verificado_por), s(c.recojo_programado_por)]), ...eventos.map((x) => s(x.por)), ...tareas.map((t) => s(t.cerrada_por)), ...hitos.map((h) => s(h.por))]
const fallo = (error: unknown): ResultadoAccion => (error ? { ok: false, mensaje: mensajeHumano(error as Parameters<typeof mensajeHumano>[0]) } : { ok: true })

export class DevolucionesSupabase extends FacturacionSupabase implements RepositorioDevoluciones {
  async casosDevolucion(_actor: Actor): Promise<CasoDevolucion[]> {
    const [casos, lineas, eventos, tareas, hitos, enlaces] = await Promise.all([
      traerTodo('devolucion_casos', 'wms', '*', ['creado_en']), traerTodo('devolucion_lineas', 'wms'), traerTodo('devolucion_eventos', 'wms'), traerTodo('devolucion_tareas', 'wms'),
      traerTodo('devolucion_hitos', 'wms'), traerTodo('devolucion_enlaces', 'wms', 'id, caso_id, creado_en, vence_en, revocado_en, usado_en'),
    ])
    const nombres = await nombresDe(idsPersonas(casos, eventos, tareas, hitos))
    const [l, e, t, h, en] = [agrupar(lineas), agrupar(eventos), agrupar(tareas), agrupar(hitos), agrupar(enlaces)]
    const de = (m: Map<string, Fila[]>, c: Fila) => m.get(String(c.id)) ?? []
    return conSolicitudes(casos.reverse().map((c) => aCaso(c, de(l, c), de(e, c), de(t, c), nombres, de(h, c), de(en, c))))
  }

  async casoDevolucion(id: string, _actor: Actor): Promise<CasoDevolucion | null> {
    const { data: c } = await db().from('devolucion_casos').select('*').eq('id', id).maybeSingle()
    if (!c) return null
    const [l, e, t, h, en] = await Promise.all([
      db().from('devolucion_lineas').select('*').eq('caso_id', id), db().from('devolucion_eventos').select('*').eq('caso_id', id), db().from('devolucion_tareas').select('*').eq('caso_id', id),
      db().from('devolucion_hitos').select('*').eq('caso_id', id), db().from('devolucion_enlaces').select('id, caso_id, creado_en, vence_en, revocado_en, usado_en').eq('caso_id', id),
    ])
    const [lineas, eventos, tareas, hitos, enlaces] = [(l.data ?? []) as Fila[], (e.data ?? []) as Fila[], (t.data ?? []) as Fila[], (h.data ?? []) as Fila[], (en.data ?? []) as Fila[]]
    const [caso] = await conSolicitudes([aCaso(c as Fila, lineas, eventos, tareas, await nombresDe(idsPersonas([c as Fila], eventos, tareas, hitos)), hitos, enlaces)])
    return caso
  }

  async motivosDevolucion(): Promise<MotivoDevolucion[]> {
    const { data, error } = await db().from('devolucion_motivos').select('*').order('orden')
    if (error || !data?.length) return [...MOTIVOS_DE_FABRICA]
    return (data as Fila[]).map((m) => ({
      codigo: String(m.codigo) as CodigoMotivo, nombre: String(m.nombre), codigoFormato: Number(m.codigo_formato) as MotivoDevolucion['codigoFormato'], requiereTexto: Boolean(m.requiere_texto),
      permiteAutomatica: Boolean(m.permite_automatica), soloRechazoEntrega: Boolean(m.solo_rechazo_entrega), activo: Boolean(m.activo),
    }))
  }

  async parametrosDevolucion(): Promise<ParametrosDevolucion> {
    const { data } = await db().from('parametros').select('clave, valor')
      .in('clave', ['devolucion_dias_minimos_vencimiento', 'devolucion_horas_plazo', 'devolucion_dias_alerta_nc', 'devolucion_correo', 'devolucion_dias_vigencia_enlace',
        'devolucion_formato_codigo_poe', 'devolucion_formato_codigo', 'devolucion_formato_vigencia'])
    const v = new Map(((data ?? []) as Fila[]).map((f) => [String(f.clave), String(f.valor ?? '')]))
    const numero = (k: string, d: number) => (Number.isFinite(Number(v.get(k))) && v.get(k) !== '' && v.has(k) ? Number(v.get(k)) : d)
    return {
      ...PARAMETROS_DE_FABRICA, diasMinimosVencimiento: numero('devolucion_dias_minimos_vencimiento', PARAMETROS_DE_FABRICA.diasMinimosVencimiento),
      horasPlazo: numero('devolucion_horas_plazo', PARAMETROS_DE_FABRICA.horasPlazo), diasAlertaNc: numero('devolucion_dias_alerta_nc', PARAMETROS_DE_FABRICA.diasAlertaNc),
      correoDevoluciones: v.get('devolucion_correo') || PARAMETROS_DE_FABRICA.correoDevoluciones,
      diasVigenciaEnlace: numero('devolucion_dias_vigencia_enlace', PARAMETROS_DE_FABRICA.diasVigenciaEnlace),
      codigoPoeFormato: v.get('devolucion_formato_codigo_poe') || PARAMETROS_DE_FABRICA.codigoPoeFormato,
      codigoFormato: v.get('devolucion_formato_codigo') || PARAMETROS_DE_FABRICA.codigoFormato,
      vigenciaFormato: v.get('devolucion_formato_vigencia') || PARAMETROS_DE_FABRICA.vigenciaFormato,
    }
  }

  async ordenesParaDevolucion(texto: string, _actor: Actor): Promise<OrdenOrigenDevolucion[]> {
    const { data, error } = await rpc('orden_para_devolucion', { p_texto: texto })
    if (error) return []
    return aOrdenes(data)
  }

  async ordenesRecientesParaDevolucion(_actor: Actor): Promise<OrdenOrigenDevolucion[]> {
    const { data, error } = await rpc('ordenes_recientes_para_devolucion', {})
    if (error) return []
    return aOrdenes(data)
  }

  async crearCasoDevolucion(e: EntradaCaso, _actor: Actor): Promise<ResultadoAccion<ResultadoCasoNuevo>> {
    const { data, error } = await rpc('crear_caso_devolucion', {
      p: {
        origen: e.origen, ambito: e.ambito, resolucion: e.resolucion, cliente: e.cliente, vendedor: e.vendedor ?? null, salida_id: e.salidaId ?? null, guia: e.guia ?? null,
        factura: e.factura ?? null, entregado_en: e.entregadoEn ?? null, contacto: e.contacto ?? null, recojo: e.recojo ?? null, observaciones: e.observaciones ?? null,
        esperar_cliente: e.esperarCliente ?? false, reprogramar: e.reprogramar ?? false,
        lineas: e.lineas.map((l) => ({
          producto_id: l.productoId ?? null, producto_codigo: l.productoCodigo, producto: l.producto, lote: l.lote, vence: l.vence ?? null, a_devolver: l.aDevolver,
          guia: l.guia ?? null, factura: l.factura ?? null, motivo: l.motivo, motivo_texto: l.motivoTexto ?? null,
        })),
      },
    })
    if (error) return { ok: false, mensaje: mensajeHumano(error) }
    const r = data as Fila
    return { ok: true, id: String(r.id), numero: String(r.numero), resultado: r.resultado as ResultadoCasoNuevo['resultado'], fuera72h: Boolean(r.fuera72h), rechazoTotal: Boolean(r.rechazo_total) }
  }

  async decidirExcepcionDevolucion(id: string, aprobar: boolean, motivo: string, _actor: Actor): Promise<ResultadoAccion> {
    const { error } = await rpc('decidir_excepcion_devolucion', { p_caso: id, p_aprobar: aprobar, p_motivo: motivo })
    return error ? { ok: false, mensaje: mensajeHumano(error) } : { ok: true }
  }

  async registrarConteoDevolucion(id: string, conteo: ConteoLinea[], _actor: Actor): Promise<ResultadoAccion> {
    const { error } = await rpc('registrar_conteo_devolucion', { p_caso: id, p_conteo: conteo.map((c) => ({ linea_id: c.lineaId, recibida: c.recibida, estado_exterior: c.estadoExterior })) })
    return error ? { ok: false, mensaje: mensajeHumano(error) } : { ok: true }
  }

  async verificarConteoDevolucion(id: string, _actor: Actor): Promise<ResultadoAccion> {
    const { error } = await rpc('verificar_conteo_devolucion', { p_caso: id })
    return error ? { ok: false, mensaje: mensajeHumano(error) } : { ok: true }
  }

  async registrarNotaDevolucion(id: string, n: NotaDevolucion, _actor: Actor): Promise<ResultadoAccion> {
    const { error } = await rpc('registrar_nota_devolucion', { p_caso: id, p_numero: n.numero, p_fecha: n.fecha || null, p_enviada_en: n.enviadaEn || null })
    return error ? { ok: false, mensaje: mensajeHumano(error) } : { ok: true }
  }

  async crearIngresoDeDevolucion(id: string, docTipo: 'FACTURA' | 'BOLETA', docNumero: string, _actor: Actor): Promise<ResultadoAccion<{ id: string }>> {
    const { data, error } = await rpc('crear_ingreso_de_devolucion', { p_caso: id, p_doc_tipo: docTipo, p_doc_numero: docNumero })
    return error ? { ok: false, mensaje: mensajeHumano(error) } : { ok: true, id: String(data) }
  }

  async avisadasPorConductor(_actor: Actor): Promise<AvisadaPorConductor[]> {
    const { data, error } = await rpc('devoluciones_avisadas_por_conductor', {})
    if (error) return []
    return ((data ?? []) as Fila[]).map((a) => ({
      paradaId: String(a.parada_id), evento: a.evento as AvisadaPorConductor['evento'], motivo: s(a.motivo), hora: String(a.hora), ruta: String(a.ruta ?? ''), conductor: s(a.conductor),
      salidaId: String(a.salida_id), salidaNumero: s(a.salida_numero), pedidoNumero: s(a.pedido_numero), cliente: String(a.cliente ?? 'Cliente'), ruc: s(a.ruc),
    }))
  }

  async cerrarTareaBajaGuia(id: string, fecha: string, _actor: Actor): Promise<ResultadoAccion> {
    const { error } = await rpc('cerrar_tarea_baja_guia', { p_caso: id, p_fecha: fecha || null })
    return error ? { ok: false, mensaje: mensajeHumano(error) } : { ok: true }
  }

  async avisosDevolucion(actor: Actor): Promise<AvisoDevolucion[]> {
    const filas = await traerTodo('devolucion_avisos', 'wms', '*, caso:devolucion_casos(numero)', ['creado_en'])
    const todos = actor.roles.includes('admin_wms')
    const mios = new Set(destinosDe(actor.roles))
    return filas.reverse().filter((a) => todos || mios.has(a.destino as DestinoAviso)).map((a) => ({
      id: String(a.id), casoId: a.caso_id ? String(a.caso_id) : undefined, casoNumero: (a.caso as Fila | null)?.numero ? String((a.caso as Fila).numero) : undefined, tipo: a.tipo as TipoAviso, destino: a.destino as DestinoAviso,
      mensaje: String(a.mensaje), creadoEn: String(a.creado_en), leido: a.leido_en != null,
    }))
  }

  async marcarAvisoDevolucion(id: string, _actor: Actor): Promise<ResultadoAccion> {
    const { error } = await rpc('marcar_aviso_devolucion', { p_aviso: id })
    return error ? { ok: false, mensaje: mensajeHumano(error) } : { ok: true }
  }

  /** Las facturas emitidas en el WMS para ese cliente. El saldo de Cobranzas no se lee todavía (null): la sugerencia queda como pista. */
  async facturasCandidatasDevolucion(ruc: string, _actor: Actor): Promise<FacturaCandidata[]> {
    const { data, error } = await db().from('comprobantes').select('id, serie, numero, fecha_emision, cliente_documento, lineas')
      .eq('tipo', 'FACTURA').eq('estado', 'EMITIDO').eq('cliente_documento', ruc).order('fecha_emision').order('id').limit(200)
    if (error) return []
    return ((data ?? []) as Fila[]).map((f) => ({
      numero: numeroComprobante(String(f.serie), f.numero as number | null), fecha: dia(f.fecha_emision), clienteRuc: ruc, comprobanteId: String(f.id), saldo: null,
      productos: ((f.lineas ?? []) as LineaComprobante[]).map((l) => ({ codigo: l.productoCodigo, pendiente: l.cantidad })),
    }))
  }

  // ── Fase B ──
  async programarRecojoDevolucion(id: string, fecha: string, _actor: Actor): Promise<ResultadoAccion> {
    return fallo((await rpc('programar_recojo_devolucion', { p_caso: id, p_fecha: fecha || null })).error)
  }

  async registrarRetiroDevolucion(id: string, fecha: string, _actor: Actor): Promise<ResultadoAccion> {
    return fallo((await rpc('registrar_retiro_devolucion', { p_caso: id, p_fecha: fecha || null })).error)
  }

  async registrarHitoDevolucion(id: string, hito: HitoGreen, fecha: string, ticket: string, _actor: Actor): Promise<ResultadoAccion> {
    return fallo((await rpc('registrar_hito_devolucion', { p_caso: id, p_hito: hito, p_fecha: fecha || null, p_ticket: ticket })).error)
  }

  async registrarCanjeDevolucion(id: string, c: EntradaCanje, _actor: Actor): Promise<ResultadoAccion> {
    return fallo((await rpc('registrar_canje_devolucion', { p_caso: id, p_recogido: c.recogido, p_entregado: c.entregado, p_documento: c.documento })).error)
  }

  async revisarNotasDemoradas(_actor: Actor): Promise<number> {
    const { data, error } = await rpc('revisar_notas_demoradas', {})
    return error ? 0 : Number(data ?? 0)
  }

  async crearEnlaceDevolucion(id: string, _actor: Actor): Promise<ResultadoAccion<{ token: string; venceEn: string }>> {
    const { data, error } = await rpc('crear_enlace_devolucion', { p_caso: id })
    if (error) return { ok: false, mensaje: mensajeHumano(error) }
    const r = data as Fila
    return { ok: true, token: String(r.token), venceEn: String(r.vence_en) }
  }

  /** Sin sesión: la página pública llama, como anon, a las dos funciones concedidas a anon (0088). */
  async devolucionPorEnlace(token: string, ruc: string, ip: string): Promise<RespuestaEnlaceDevolucion> {
    try { return await this.leerEnlace(token, ruc, ip) } catch { return { estado: 'ERROR' } }
  }

  private async leerEnlace(token: string, ruc: string, ip: string): Promise<RespuestaEnlaceDevolucion> {
    const { data, error } = await rpc('devolucion_por_enlace', { p_token: token, p_ruc: ruc, p_ip: ip })
    if (error || !data) return { estado: 'ERROR' }
    const r = data as Fila
    if (r.estado === 'ESPERA') return { estado: 'ESPERA', esperaSegundos: Number(r.espera_segundos ?? 60) }
    if (r.estado === 'NO_ENCONTRADO') return { estado: 'NO_ENCONTRADO' }
    if (r.estado === 'ENVIADO') return { estado: 'ENVIADO', numero: String(r.numero), correo: String(r.correo) }
    const c = r.caso as Fila
    return {
      estado: 'OK', correo: String(r.correo),
      caso: {
        numero: String(c.numero), cliente: String(c.cliente), guia: s(c.guia),
        lineas: ((c.lineas ?? []) as Fila[]).map((l) => ({ id: String(l.id), productoCodigo: String(l.producto_codigo), producto: String(l.producto), lote: String(l.lote ?? ''), vence: l.vence ? dia(l.vence) : null, despachada: Number(l.despachada ?? 0) })),
      },
    }
  }

  async enviarDevolucionPorEnlace(token: string, e: EnvioCliente, ip: string): Promise<RespuestaEnvioDevolucion> {
    try { return await this.enviarEnlace(token, e, ip) } catch { return { estado: 'ERROR' } }
  }

  private async enviarEnlace(token: string, e: EnvioCliente, ip: string): Promise<RespuestaEnvioDevolucion> {
    const { data, error } = await rpc('enviar_devolucion_por_enlace', {
      p_token: token, p_ruc: e.ruc, p_ip: ip,
      p: {
        acepta_condiciones: e.aceptaCondiciones, contacto: e.contacto, recojo: e.recojo,
        lineas: e.lineas.map((l) => ({ linea_id: l.lineaId, cantidad: l.cantidad, lote: l.lote, vence: l.vence, motivo: l.motivo, motivo_texto: l.motivoTexto ?? null })),
      },
    })
    if (error || !data) return { estado: 'ERROR' }
    const r = data as Fila
    if (r.estado === 'ESPERA') return { estado: 'ESPERA', esperaSegundos: Number(r.espera_segundos ?? 60) }
    if (r.estado === 'NO_ENCONTRADO') return { estado: 'NO_ENCONTRADO' }
    if (r.estado === 'INVALIDO') return { estado: 'INVALIDO', mensaje: String(r.mensaje) }
    if (r.estado === 'ENVIADO') return { estado: 'ENVIADO', numero: String(r.numero), correo: String(r.correo) }
    if (r.estado === 'OK') return { estado: 'OK', numero: String(r.numero), resultado: r.resultado as 'AUTOMATICA' | 'EXCEPCION', correo: String(r.correo) }
    return { estado: 'ERROR' }
  }
}

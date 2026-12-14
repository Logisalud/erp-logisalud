import 'server-only'

import { crearClienteServidor } from '@logisalud/auth/server'
import {
  MOTIVOS_DE_FABRICA, PARAMETROS_DE_FABRICA, destinosDe,
  type AvisoDevolucion, type CasoDevolucion, type CodigoMotivo, type ConteoLinea, type EntradaCaso, type EstadoCaso, type EstadoExterior, type Evaluacion, type FacturaCandidata,
  type FacturaOrigen, type LineaCaso, type MotivoDevolucion, type ParametrosDevolucion, type TipoAviso, type DestinoAviso,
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

function aLinea(f: Fila): LineaCaso {
  return {
    id: String(f.id), productoId: s(f.producto_id), productoCodigo: String(f.producto_codigo), producto: String(f.producto), lote: String(f.lote), vence: f.vence ? dia(f.vence) : null,
    despachada: f.despachada == null ? null : Number(f.despachada), aceptada: f.aceptada == null ? null : Number(f.aceptada), aDevolver: Number(f.a_devolver),
    recibida: f.recibida == null ? null : Number(f.recibida), estadoExterior: (s(f.estado_exterior) ?? null) as EstadoExterior | null, guia: s(f.guia) ?? null, factura: s(f.factura) ?? null,
    motivo: String(f.motivo) as CodigoMotivo, motivoTexto: s(f.motivo_texto) ?? null,
  }
}

function aCaso(f: Fila, lineas: Fila[], eventos: Fila[], tareas: Fila[], nombres: Map<string, string>): CasoDevolucion {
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
    hitosGreen: [],
    tareas: tareas.map((t) => ({ id: String(t.id), tipo: 'BAJA_GUIA' as const, creadaEn: String(t.creada_en), cerradaEn: s(t.cerrada_en) ?? null, fechaBaja: t.fecha_baja ? dia(t.fecha_baja) : null, cerradaPor: t.cerrada_por ? persona(t.cerrada_por, nombres).nombre : null })),
    eventos: eventos.sort((a, b) => String(a.en).localeCompare(String(b.en))).map((x) => ({ tipo: String(x.tipo), en: String(x.en), por: x.por ? persona(x.por, nombres).nombre : undefined, detalle: s(x.detalle) })),
  }
}

const agrupar = (filas: Fila[]) => { const m = new Map<string, Fila[]>(); for (const f of filas) { const k = String(f.caso_id); m.set(k, [...(m.get(k) ?? []), f]) } return m }
const idsPersonas = (casos: Fila[], eventos: Fila[], tareas: Fila[]) =>
  [...casos.flatMap((c) => [s(c.creado_por), s(c.decision_por), s(c.conteo_por), s(c.verificado_por)]), ...eventos.map((x) => s(x.por)), ...tareas.map((t) => s(t.cerrada_por))]

export class DevolucionesSupabase extends FacturacionSupabase implements RepositorioDevoluciones {
  async casosDevolucion(_actor: Actor): Promise<CasoDevolucion[]> {
    const [casos, lineas, eventos, tareas] = await Promise.all([
      traerTodo('devolucion_casos', 'wms', '*', ['creado_en']), traerTodo('devolucion_lineas', 'wms'), traerTodo('devolucion_eventos', 'wms'), traerTodo('devolucion_tareas', 'wms'),
    ])
    const nombres = await nombresDe(idsPersonas(casos, eventos, tareas))
    const [l, e, t] = [agrupar(lineas), agrupar(eventos), agrupar(tareas)]
    return casos.reverse().map((c) => aCaso(c, l.get(String(c.id)) ?? [], e.get(String(c.id)) ?? [], t.get(String(c.id)) ?? [], nombres))
  }

  async casoDevolucion(id: string, _actor: Actor): Promise<CasoDevolucion | null> {
    const { data: c } = await db().from('devolucion_casos').select('*').eq('id', id).maybeSingle()
    if (!c) return null
    const [l, e, t] = await Promise.all([
      db().from('devolucion_lineas').select('*').eq('caso_id', id), db().from('devolucion_eventos').select('*').eq('caso_id', id), db().from('devolucion_tareas').select('*').eq('caso_id', id),
    ])
    const [lineas, eventos, tareas] = [(l.data ?? []) as Fila[], (e.data ?? []) as Fila[], (t.data ?? []) as Fila[]]
    return aCaso(c as Fila, lineas, eventos, tareas, await nombresDe(idsPersonas([c as Fila], eventos, tareas)))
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
      .in('clave', ['devolucion_dias_minimos_vencimiento', 'devolucion_horas_plazo', 'devolucion_dias_alerta_nc', 'devolucion_correo'])
    const v = new Map(((data ?? []) as Fila[]).map((f) => [String(f.clave), String(f.valor ?? '')]))
    const numero = (k: string, d: number) => (Number.isFinite(Number(v.get(k))) && v.get(k) !== '' && v.has(k) ? Number(v.get(k)) : d)
    return {
      ...PARAMETROS_DE_FABRICA, diasMinimosVencimiento: numero('devolucion_dias_minimos_vencimiento', PARAMETROS_DE_FABRICA.diasMinimosVencimiento),
      horasPlazo: numero('devolucion_horas_plazo', PARAMETROS_DE_FABRICA.horasPlazo), diasAlertaNc: numero('devolucion_dias_alerta_nc', PARAMETROS_DE_FABRICA.diasAlertaNc),
      correoDevoluciones: v.get('devolucion_correo') || PARAMETROS_DE_FABRICA.correoDevoluciones,
    }
  }

  async ordenesParaDevolucion(texto: string, _actor: Actor): Promise<OrdenOrigenDevolucion[]> {
    const { data, error } = await rpc('orden_para_devolucion', { p_texto: texto })
    if (error) return []
    return ((data ?? []) as Fila[]).map((o) => ({
      salidaId: String(o.salida_id), salidaNumero: String(o.salida_numero), guia: String(o.guia), pedidoNumero: s(o.pedido_numero), cliente: String(o.cliente ?? ''), ruc: s(o.ruc), entrega: o.entrega ? dia(o.entrega) : null,
      lineas: ((o.lineas ?? []) as Fila[]).map((l) => ({ productoCodigo: String(l.producto_codigo), producto: String(l.producto), lote: String(l.lote), vence: l.vence ? dia(l.vence) : null, cantidad: Number(l.cantidad) })),
    }))
  }

  async crearCasoDevolucion(e: EntradaCaso, _actor: Actor): Promise<ResultadoAccion<ResultadoCasoNuevo>> {
    const { data, error } = await rpc('crear_caso_devolucion', {
      p: {
        origen: e.origen, ambito: e.ambito, resolucion: e.resolucion, cliente: e.cliente, vendedor: e.vendedor ?? null, salida_id: e.salidaId ?? null, guia: e.guia ?? null,
        factura: e.factura ?? null, entregado_en: e.entregadoEn ?? null, contacto: e.contacto ?? null, recojo: e.recojo ?? null, observaciones: e.observaciones ?? null,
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

  async cerrarTareaBajaGuia(id: string, fecha: string, _actor: Actor): Promise<ResultadoAccion> {
    const { error } = await rpc('cerrar_tarea_baja_guia', { p_caso: id, p_fecha: fecha || null })
    return error ? { ok: false, mensaje: mensajeHumano(error) } : { ok: true }
  }

  async avisosDevolucion(actor: Actor): Promise<AvisoDevolucion[]> {
    const filas = await traerTodo('devolucion_avisos', 'wms', '*, caso:devolucion_casos(numero)', ['creado_en'])
    const todos = actor.roles.includes('admin_wms')
    const mios = new Set(destinosDe(actor.roles))
    return filas.reverse().filter((a) => todos || mios.has(a.destino as DestinoAviso)).map((a) => ({
      id: String(a.id), casoId: String(a.caso_id), casoNumero: String((a.caso as Fila | null)?.numero ?? ''), tipo: a.tipo as TipoAviso, destino: a.destino as DestinoAviso,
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
}

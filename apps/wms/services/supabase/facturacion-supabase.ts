import 'server-only'

import { numeroComprobante, type BorradorFactura, type ComprobanteManual, type ComprobanteVista, type ContextoFactura, type EstadoComprobante, type GuiaPendienteAnular, type LineaComprobante, type CausaNotaCredito, type MotivoNotaCredito, type PorFacturarVista, type TipoComprobante, type TotalesComprobante } from '@/domain/facturacion'
import type { LineaGuia } from '@/domain/documentacion'
import type { ModoNubefact } from '@/domain/guia-electronica'
import { preciosDePedidos } from '../pedidos/precios-pedido'
import type { Actor, ResultadoAccion } from '../repositorio'
import type { RepositorioFacturacion } from '../repositorio-facturacion'
import { nombresDe } from './entradas-supabase'
import { TransportistasSupabase } from './transportistas-supabase'
import { mensajeHumano, rpc, s, traerTodo, type Fila } from './util'

// Verificado contra las funciones de la migración 0085 (Postgres local, tests/db/facturacion.test.ts) y por tipos.
const dia = (v: unknown) => String(v ?? '').slice(0, 10)
const totales = (f: Fila): TotalesComprobante => ({ gravada: Number(f.total_gravada ?? 0), inafecta: Number(f.total_inafecta ?? 0), gratuita: Number(f.total_gratuita ?? 0), igv: Number(f.total_igv ?? 0), total: Number(f.total ?? 0) })

export class FacturacionSupabase extends TransportistasSupabase implements RepositorioFacturacion {
  async ordenesPorFacturar(_actor: Actor): Promise<PorFacturarVista[]> {
    const [{ data, error }, pendientes] = await Promise.all([rpc('ordenes_por_facturar', {}), this.guiasPendientesDeAnular(_actor)])
    if (error) throw new Error(mensajeHumano(error))
    const porSalida = new Map(pendientes.map((p) => [p.salidaId, p]))
    return ((data ?? []) as Fila[]).map((f) => {
      const pa = porSalida.get(String(f.salida_id))
      return {
        salidaId: String(f.salida_id), salidaNumero: String(f.salida_numero), pedidoId: s(f.pedido_id), pedidoNumero: s(f.pedido_numero), cliente: String(f.cliente ?? ''), ruc: s(f.ruc),
        guia: String(f.guia), esPreGuia: Boolean(f.es_pre_guia), fecha: dia(f.fecha), unidades: Number(f.unidades ?? 0), lineas: Number(f.lineas ?? 0),
        ...(pa ? { pendienteAnular: { motivo: pa.motivo, tipo: pa.tipo } } : {}),
      }
    })
  }

  async guiasPendientesDeAnular(_actor: Actor): Promise<GuiaPendienteAnular[]> {
    // Sin la 0086 aplicada la función no existe: no hay pendientes que mostrar (no se frena la pantalla).
    const { data, error } = await rpc('guias_pendientes_de_anular', {})
    if (error) return []
    return ((data ?? []) as Fila[]).map((f) => ({
      salidaId: String(f.salida_id), salidaNumero: String(f.salida_numero), guia: String(f.guia), esPreGuia: Boolean(f.es_pre_guia), motivo: String(f.motivo ?? ''),
      tipo: (s(f.tipo) ?? 'FUERA') as GuiaPendienteAnular['tipo'], desde: String(f.desde),
    }))
  }

  async contextoFactura(salidaId: string, _actor: Actor): Promise<ContextoFactura | null> {
    const { data, error } = await rpc('contexto_factura', { p_salida: salidaId })
    if (error || !data) return null
    const c = data as Record<string, any>
    const par = (c.parametros ?? {}) as Record<string, string>
    return {
      salidaId, salidaNumero: String(c.salida?.numero ?? ''), pedidoId: s(c.pedido_id), pedidoNumero: s(c.pedido_numero), guia: s(c.guia), esPreGuia: Boolean(c.es_pre_guia),
      lineas: ((c.lineas ?? []) as Fila[]).map((l): LineaGuia => ({ productoCodigo: String(l.producto_codigo), producto: String(l.producto), lote: String(l.lote), vence: l.vence ? dia(l.vence) : null, cantidad: Number(l.cantidad) })),
      facturaSerie: par.factura_serie ?? 'FFF1', notaCreditoSerie: par.nota_credito_serie ?? 'FC01', observaciones: par.factura_observaciones ?? '', referencial: Number(par.factura_valor_referencial_bonificacion ?? 0.1) || 0.1,
    }
  }

  preciosDelPedido(pedidoId: string) { return preciosDePedidos(pedidoId) }

  async comprobantes(_actor: Actor): Promise<ComprobanteVista[]> {
    const filas = await traerTodo('comprobantes', 'wms', '*, salida:salidas(numero)', ['creado_en'])
    return this.aVistas(filas.reverse())
  }

  async comprobante(id: string, actor: Actor): Promise<ComprobanteVista | null> {
    const todas = await this.comprobantes(actor)
    const c = todas.find((x) => x.id === id)
    if (!c) return null
    if (c.tipo === 'FACTURA') c.notas = todas.filter((x) => x.referenciaId === id).map((x) => ({ id: x.id, numeroCompleto: x.numeroCompleto, estado: x.estado, total: x.totales.total }))
    return c
  }

  private async aVistas(filas: Fila[]): Promise<ComprobanteVista[]> {
    const nombres = await nombresDe(filas.flatMap((f) => [s(f.creado_por), s(f.emitido_por)]))
    const numeros = new Map(filas.map((f) => [String(f.id), numeroComprobante(String(f.serie), f.numero as number | null)]))
    return filas.map((f) => ({
      id: String(f.id), tipo: f.tipo as TipoComprobante, estado: f.estado as EstadoComprobante, serie: String(f.serie), numero: f.numero == null ? undefined : Number(f.numero),
      numeroCompleto: numeros.get(String(f.id))!, salidaId: s(f.salida_id), salidaNumero: s((f.salida as Fila | null)?.numero), pedidoNumero: s(f.pedido_numero), guia: s(f.guia),
      cliente: { nombre: String(f.cliente_nombre), documento: String(f.cliente_documento), direccion: String(f.cliente_direccion) }, vendedorCodigo: s(f.vendedor_codigo),
      formaPago: f.forma_pago as ComprobanteVista['formaPago'], diasCredito: Number(f.dias_credito ?? 0), fechaEmision: dia(f.fecha_emision), fechaVencimiento: dia(f.fecha_vencimiento),
      observaciones: String(f.observaciones ?? ''), lineas: (f.lineas ?? []) as LineaComprobante[], totales: totales(f),
      referenciaId: s(f.referencia_id), referenciaNumero: f.referencia_id ? numeros.get(String(f.referencia_id)) : s(f.referencia_externa), referenciaFecha: f.referencia_fecha ? dia(f.referencia_fecha) : undefined, sinPedido: Boolean(f.sin_pedido), motivo: s(f.motivo) as MotivoNotaCredito | undefined, causa: s(f.causa) as CausaNotaCredito | undefined, sustento: s(f.sustento),
      entorno: s(f.entorno), enlacePdf: s(f.enlace_pdf), enlaceXml: s(f.enlace_xml), enlaceCdr: s(f.enlace_cdr), aceptadaSunat: f.aceptada_sunat == null ? undefined : Boolean(f.aceptada_sunat), error: s(f.error),
      creadoPor: nombres.get(String(f.creado_por)) ?? 'Usuario', creadoEn: String(f.creado_en), emitidoPor: f.emitido_por ? (nombres.get(String(f.emitido_por)) ?? 'Usuario') : undefined, emitidoEn: s(f.emitido_en),
    }))
  }

  async crearFactura(b: BorradorFactura, _actor: Actor): Promise<ResultadoAccion<{ id: string }>> {
    const { data, error } = await rpc('crear_factura', {
      p_salida: b.salidaId,
      p_datos: {
        pedido_id: b.pedidoId, pedido_numero: b.pedidoNumero, cliente_documento: b.cliente.documento, cliente_nombre: b.cliente.nombre, cliente_direccion: b.cliente.direccion, vendedor_codigo: b.vendedorCodigo ?? null,
        forma_pago: b.formaPago, dias_credito: b.diasCredito, fecha_emision: b.fechaEmision, fecha_vencimiento: b.fechaVencimiento, observaciones: b.observaciones, lineas: b.lineas,
        total_gravada: b.totales.gravada, total_inafecta: b.totales.inafecta, total_gratuita: b.totales.gratuita, total_igv: b.totales.igv, total: b.totales.total,
      },
    })
    return error ? { ok: false, mensaje: mensajeHumano(error) } : { ok: true, id: String(data) }
  }

  async crearNotaCredito(facturaId: string, motivo: MotivoNotaCredito, causa: CausaNotaCredito, sustento: string, lineas: LineaComprobante[], t: TotalesComprobante, actor: Actor): Promise<ResultadoAccion<{ id: string }>> {
    const f = await this.comprobante(facturaId, actor)
    if (!f) return { ok: false, mensaje: 'No encontramos esa factura' }
    const { data, error } = await rpc('crear_nota_credito', {
      p_factura: facturaId, p_motivo: motivo, p_causa: causa, p_sustento: sustento,
      p_datos: { cliente_documento: f.cliente.documento, cliente_direccion: f.cliente.direccion, lineas, total_gravada: t.gravada, total_inafecta: t.inafecta, total_gratuita: t.gratuita, total_igv: t.igv, total: t.total },
    })
    return error ? { ok: false, mensaje: mensajeHumano(error) } : { ok: true, id: String(data) }
  }

  async parametrosFacturacion(_actor: Actor): Promise<{ observaciones: string; referencial: number }> {
    const filas = await traerTodo('parametros', 'wms', 'clave, valor')
    const par = new Map(filas.map((f) => [String(f.clave), String(f.valor ?? '')]))
    return { observaciones: par.get('factura_observaciones') ?? '', referencial: Number(par.get('factura_valor_referencial_bonificacion') ?? 0.1) || 0.1 }
  }

  async crearComprobanteManual(c: ComprobanteManual, _actor: Actor): Promise<ResultadoAccion<{ id: string }>> {
    const datos = {
      pedido_numero: c.pedidoNumero ?? null, guia: c.guia ?? null, cliente_documento: c.cliente.documento, cliente_nombre: c.cliente.nombre, cliente_direccion: c.cliente.direccion,
      vendedor_codigo: c.vendedorCodigo ?? null, forma_pago: c.formaPago, dias_credito: c.diasCredito, fecha_emision: c.fechaEmision, fecha_vencimiento: c.fechaVencimiento,
      observaciones: c.observaciones, lineas: c.lineas, total_gravada: c.totales.gravada, total_inafecta: c.totales.inafecta, total_gratuita: c.totales.gratuita, total_igv: c.totales.igv, total: c.totales.total,
    }
    const { data, error } = c.tipo === 'FACTURA'
      ? await rpc('crear_factura_sin_pedido', { p_datos: datos })
      : await rpc('crear_nota_credito_externa', { p_referencia: c.referencia?.numero ?? '', p_fecha: c.referencia?.fecha ?? null, p_motivo: c.motivo ?? null, p_causa: c.causa ?? null, p_sustento: c.sustento ?? '', p_datos: datos })
    return error ? { ok: false, mensaje: mensajeHumano(error) } : { ok: true, id: String(data) }
  }

  async reservarNumeroComprobante(id: string, entorno: ModoNubefact, _actor: Actor): Promise<ResultadoAccion<{ serie: string; numero: number; reintento: boolean }>> {
    const { data, error } = await rpc('reservar_numero_comprobante', { p_id: id, p_entorno: entorno })
    if (error) return { ok: false, mensaje: mensajeHumano(error) }
    const r = data as { serie: string; numero: number; reintento: boolean }
    return { ok: true, serie: r.serie, numero: Number(r.numero), reintento: Boolean(r.reintento) }
  }

  async registrarEmisionComprobante(id: string, r: { enlacePdf?: string; enlaceXml?: string; enlaceCdr?: string; hash?: string; aceptada: boolean }, _actor: Actor): Promise<ResultadoAccion> {
    const { error } = await rpc('registrar_emision_comprobante', { p_id: id, p_resultado: { enlace_pdf: r.enlacePdf ?? null, enlace_xml: r.enlaceXml ?? null, enlace_cdr: r.enlaceCdr ?? null, hash: r.hash ?? null, aceptada_sunat: r.aceptada } })
    return error ? { ok: false, mensaje: mensajeHumano(error) } : { ok: true }
  }

  async devolverNumeroComprobante(id: string, error: string, _actor: Actor): Promise<ResultadoAccion> {
    const r = await rpc('devolver_numero_comprobante', { p_id: id, p_error: error })
    return r.error ? { ok: false, mensaje: mensajeHumano(r.error) } : { ok: true }
  }

  async descartarComprobante(id: string, motivo: string, _actor: Actor): Promise<ResultadoAccion> {
    const { error } = await rpc('descartar_comprobante', { p_id: id, p_motivo: motivo })
    return error ? { ok: false, mensaje: mensajeHumano(error) } : { ok: true }
  }
}

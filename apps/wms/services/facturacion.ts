import 'server-only'

import { armarComprobanteManual, armarFactura, type DatosComprobanteManual, armarNotaCredito, faltantesParaEmitir, payloadComprobante, type BorradorFactura, type CausaNotaCredito, type MotivoNotaCredito, validarCausaNota } from '@/domain/facturacion'
import { modoPilotoActivo } from '@/lib/modo-piloto'
import { clienteNubefact, modoNubefactActual, NubefactNoConfigurado } from './nubefact/cliente'
import { repositorio } from './repositorio-actual'
import type { Actor, ResultadoAccion } from './repositorio'

const hoyLima = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' })
const falla = (mensaje: string): { ok: false; mensaje: string } => ({ ok: false, mensaje })

/** La vista previa de la factura de una orden: lo despachado por lote con los precios de Pedidos de este momento. No guarda nada. */
export async function vistaPreviaFactura(salidaId: string, actor: Actor): Promise<{ ok: true; borrador: BorradorFactura; esPreGuia: boolean } | { ok: false; mensaje: string; errores?: string[] }> {
  const repo = repositorio()
  const ctx = await repo.contextoFactura(salidaId, actor)
  if (!ctx) return falla('No encontramos esa orden o no tienes permiso para facturar')
  if (!ctx.guia) return falla('La orden todavía no tiene pre-guía')
  if (!ctx.pedidoId) return falla('La orden no está ligada a un pedido de Pedidos: no hay de dónde sacar los precios')
  const p = await repo.preciosDelPedido(ctx.pedidoId)
  if (!p.ok) return falla(p.mensaje)
  const r = armarFactura({ salidaId, guia: ctx.guia, hoy: hoyLima(), lineasGuia: ctx.lineas, precios: p.precios, textoObservaciones: ctx.observaciones, referencial: ctx.referencial })
  return r.ok ? { ok: true, borrador: r.borrador, esPreGuia: ctx.esPreGuia } : { ok: false, mensaje: 'No se puede armar la factura', errores: r.errores }
}

/** Guarda la factura como borrador (se vuelve a calcular en el servidor: lo que se ve es lo que se guarda). */
export async function crearFactura(salidaId: string, actor: Actor): Promise<ResultadoAccion<{ id: string }>> {
  const v = await vistaPreviaFactura(salidaId, actor)
  if (!v.ok) return falla(v.errores?.length ? v.errores.join('. ') : v.mensaje)
  return repositorio().crearFactura(v.borrador, actor)
}

export async function crearNotaCredito(facturaId: string, motivo: MotivoNotaCredito, causa: CausaNotaCredito, sustento: string, cantidades: Record<number, number>, actor: Actor): Promise<ResultadoAccion<{ id: string }>> {
  const malaCausa = validarCausaNota(causa, sustento)
  if (malaCausa) return falla(malaCausa)
  const repo = repositorio()
  const f = await repo.comprobante(facturaId, actor)
  if (!f || f.tipo !== 'FACTURA') return falla('No encontramos esa factura')
  const todas = await repo.comprobantes(actor)
  const previas = todas.filter((c) => c.referenciaId === facturaId)
  const r = armarNotaCredito({ factura: f, notasPrevias: previas, motivo, cantidades, sustento })
  if (!r.ok) return falla(r.errores.join('. '))
  return repo.crearNotaCredito(facturaId, motivo, causa, sustento.trim(), r.lineas, r.totales, actor)
}

/** 0090: «Nueva factura» (sin orden, no mueve stock) o «Nueva nota de crédito» de una factura externa. Se vuelve a calcular en el servidor. */
export async function crearComprobanteManual(d: DatosComprobanteManual, actor: Actor): Promise<ResultadoAccion<{ id: string }>> {
  const repo = repositorio()
  const par = await repo.parametrosFacturacion(actor)
  const r = armarComprobanteManual(d, { hoy: hoyLima(), textoObservaciones: d.tipo === 'FACTURA' ? par.observaciones : '', referencial: par.referencial })
  if (!r.ok) return falla(r.errores.join('. '))
  return repo.crearComprobanteManual(r.comprobante, actor)
}

/**
 * Emite en Nubefact: la base da el número (con candado), se envía y se anota. Rechazo → el borrador vuelve con el error y el número se devuelve.
 * Sin respuesta → queda «Enviando» con su número; reintentar repite el mismo número y, si Nubefact ya lo tiene, se consulta en vez de duplicar.
 */
export async function emitirComprobante(id: string, actor: Actor): Promise<ResultadoAccion<{ numero: string }>> {
  const repo = repositorio()
  const c = await repo.comprobante(id, actor)
  if (!c) return falla('No encontramos ese comprobante')
  const faltan = faltantesParaEmitir(c)
  if (faltan.length) return falla(faltan.join('. '))
  let cliente
  try { cliente = clienteNubefact(await modoPilotoActivo()) } catch (e) { return falla(e instanceof NubefactNoConfigurado ? e.message : 'No se pudo conectar con Nubefact') }
  const reserva = await repo.reservarNumeroComprobante(id, cliente.modo, actor)
  if (!reserva.ok) return reserva
  const tipo = c.tipo === 'FACTURA' ? 1 : 3
  let r = await cliente.emitirComprobante(payloadComprobante(c, reserva.numero))
  if (!r.ok && r.yaExiste && reserva.reintento) r = await cliente.consultarComprobante(tipo, reserva.serie, reserva.numero)
  const numero = `${reserva.serie}-${reserva.numero}`
  if (!r.ok) {
    if (r.reintentable) return falla(`${r.error} El comprobante quedó «Enviando» con el número ${numero}: vuelve a emitir para reintentar con el mismo número.`)
    await repo.devolverNumeroComprobante(id, r.error, actor)
    return falla(`Nubefact no lo aceptó: ${r.error}`)
  }
  const anotado = await repo.registrarEmisionComprobante(id, { enlacePdf: r.enlacePdf, enlaceXml: r.enlaceXml, enlaceCdr: r.enlaceCdr, hash: r.hash, aceptada: r.aceptada }, actor)
  if (!anotado.ok) return falla(`Nubefact emitió ${numero} pero no se pudo anotar: ${anotado.mensaje}. Vuelve a emitir para anotarlo (no se duplica).`)
  return { ok: true, numero }
}

export { modoNubefactActual }

// Facturación en la demostración (memoria): mismas reglas que la migración 0085 (`ordenes_por_facturar`, `crear_factura`, `crear_nota_credito`,
// `reservar_numero_comprobante`, `registrar_emision_comprobante`, `devolver_numero_comprobante`, `descartar_comprobante`). Los precios son de ejemplo.
import { hoyEnLima } from '@/domain/fechas'
import {
  devueltoPorItem, esCausaNotaCredito, normalizarReferenciaFactura, type ComprobanteManual, type CausaNotaCredito, numeroComprobante, puedeFacturar, type BorradorFactura, type ComprobanteVista, type ContextoFactura, type LineaComprobante, type MotivoNotaCredito,
  type GuiaPendienteAnular, type PorFacturarVista, type PreciosPedido, type TotalesComprobante,
} from '@/domain/facturacion'
import type { ModoNubefact } from '@/domain/guia-electronica'
import { ahora, estadoE, falla, nuevoId } from './entradas-demo'
import { desp } from './despacho-demo'
import { registrar, type EstadoDemo } from './estado'
import { modoPilotoDemo } from './piloto-estado'
import { TransportistasDemo } from './transportistas-demo'
import type { Actor, ResultadoAccion } from '../repositorio'
import type { RepositorioFacturacion } from '../repositorio-facturacion'

interface FacturacionDemoEstado { comprobantes: ComprobanteVista[]; ultimo: Record<string, number> }
const fact = (e: EstadoDemo): FacturacionDemoEstado => ((e as EstadoDemo & { facturacion?: FacturacionDemoEstado }).facturacion ??= { comprobantes: [], ultimo: {} })
const SIN_PERMISO = 'No tienes permiso para facturar'

/** Precio de ejemplo estable por código (S/ 8 a S/ 98); las bonificaciones (BO…) van a 0. */
export const precioDemo = (codigo: string) => (/^BO/i.test(codigo) ? 0 : 8 + ([...codigo].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9001, 7) % 9000) / 100)

export class FacturacionDemo extends TransportistasDemo implements RepositorioFacturacion {
  private async guiaDe(e: EstadoDemo, salidaId: string): Promise<{ guia: string; esPreGuia: boolean; fecha: string } | null> {
    const g = (desp(e).guias ?? []).find((x) => x.salidaId === salidaId && x.guia.estado === 'VIGENTE')
    if (g) return { guia: g.guia.numero, esPreGuia: false, fecha: (g.guia.registradaEn ?? ahora()).slice(0, 10) }
    const p = await this.preGuiaDe(salidaId)
    if (p && (p.estado === 'PRE_GUIA' || p.estado === 'LISTA_PARA_ENVIAR')) return { guia: `${p.serie}-${p.numero}`, esPreGuia: true, fecha: hoyEnLima() }
    return null
  }

  /** 0086 en la demo: la última exclusión de la carga hecha después de la guía (la pre-guía de la demo no guarda su hora: cuenta toda exclusión). */
  private async pendienteDe(e: EstadoDemo, salidaId: string): Promise<GuiaPendienteAnular | null> {
    const s = desp(e).salidas.find((x) => x.id === salidaId)
    if (!s || s.estado === 'CANCELADA') return null
    const g = await this.guiaDe(e, salidaId)
    if (!g) return null
    const vig = (desp(e).guias ?? []).find((x) => x.salidaId === salidaId && x.guia.estado === 'VIGENTE')
    const desde = vig?.guia.registradaEn ?? ''
    const ex = Object.values(desp(e).carga ?? {}).flatMap((c) => c.exclusiones).filter((x) => x.salidaId === salidaId && x.en >= desde).sort((a, b) => b.en.localeCompare(a.en))[0]
    return ex ? { salidaId, salidaNumero: s.numero, guia: g.guia, esPreGuia: g.esPreGuia, motivo: ex.motivo, tipo: ex.tipo ?? 'FUERA', desde: ex.en } : null
  }

  async guiasPendientesDeAnular(_actor: Actor): Promise<GuiaPendienteAnular[]> {
    const e = estadoE(); await this.sembrarDespacho(e)
    const out: GuiaPendienteAnular[] = []
    for (const s of desp(e).salidas) { const p = await this.pendienteDe(e, s.id); if (p) out.push(p) }
    return out.sort((a, b) => b.desde.localeCompare(a.desde))
  }

  private facturaViva(e: EstadoDemo, salidaId: string) { return fact(e).comprobantes.find((c) => c.tipo === 'FACTURA' && c.salidaId === salidaId && c.estado !== 'DESCARTADO') }

  async ordenesPorFacturar(actor: Actor): Promise<PorFacturarVista[]> {
    const e = estadoE(); await this.sembrarDespacho(e)
    if (!puedeFacturar(actor.roles)) return []
    const out: PorFacturarVista[] = []
    for (const s of desp(e).salidas) {
      if (s.estado === 'CANCELADA' || (s.motivo && s.motivo !== 'VENTA') || this.facturaViva(e, s.id)) continue
      const g = await this.guiaDe(e, s.id)
      if (!g) continue
      const d = await this.datosGuia(s.id)
      const lineas = d?.lineas ?? []
      out.push({ salidaId: s.id, salidaNumero: s.numero, pedidoId: s.pedidoId || undefined, pedidoNumero: d?.pedidoNumero ?? s.pedidoNumero, cliente: d?.destinatario.nombre ?? '', ruc: d?.destinatario.ruc,
        guia: g.guia, esPreGuia: g.esPreGuia, fecha: g.fecha, unidades: lineas.reduce((t, l) => t + l.cantidad, 0), lineas: lineas.length,
        ...await this.pendienteDe(e, s.id).then((pa) => (pa ? { pendienteAnular: { motivo: pa.motivo, tipo: pa.tipo } } : {})) })
    }
    return out.sort((a, b) => b.fecha.localeCompare(a.fecha) || b.salidaNumero.localeCompare(a.salidaNumero))
  }

  async contextoFactura(salidaId: string, actor: Actor): Promise<ContextoFactura | null> {
    const e = estadoE(); await this.sembrarDespacho(e)
    if (!puedeFacturar(actor.roles)) return null
    const s = desp(e).salidas.find((x) => x.id === salidaId)
    if (!s) return null
    const g = await this.guiaDe(e, salidaId); const d = await this.datosGuia(salidaId)
    return {
      salidaId, salidaNumero: s.numero, pedidoId: s.pedidoId || `demo-salida:${s.id}`, pedidoNumero: d?.pedidoNumero ?? s.pedidoNumero ?? s.numero, guia: g?.guia, esPreGuia: !!g?.esPreGuia, lineas: d?.lineas ?? [],
      facturaSerie: 'FFF1', notaCreditoSerie: 'FC01', observaciones: 'Mi número de cuenta BCP Soles es 1917315019079.\nMi número de cuenta interbancaria es 00219100731501907958.', referencial: 0.1,
    }
  }

  async preciosDelPedido(pedidoId: string): Promise<{ ok: true; precios: PreciosPedido } | { ok: false; mensaje: string }> {
    const e = estadoE(); await this.sembrarDespacho(e)
    const p = e.pedidos?.filas.find((f) => f.vigente && f.snapshot.pedidoId === pedidoId)?.snapshot
    if (!p) return this.preciosDesdeLaGuia(e, pedidoId)
    const dias = Number(/(\d{1,3})/.exec(p.condicionPago ?? '')?.[1] ?? 0)
    return {
      ok: true,
      precios: {
        pedidoId, numero: p.numero,
        cliente: { nombre: p.cliente.nombre, documento: p.cliente.ruc ?? '', direccion: p.cliente.direccion ?? 'AV. DEMOSTRACIÓN 123 - LIMA', tipoComprobante: 'FACTURA' },
        vendedor: { nombre: p.vendedor, codigo: 'CRP1001' }, condicionPago: p.condicionPago ? { nombre: p.condicionPago, dias } : undefined,
        lineas: p.lineas.map((l) => ({ productoCodigo: l.productoCodigo, descripcion: l.descripcion, unidad: 'BX', cantidad: l.cantidad, precioUnitario: Math.round(precioDemo(l.productoCodigo) * 100) / 100, afectacion: 'GRAVADO' as const, tasaIgv: 18 })),
      },
    }
  }

  /**
   * Solo en la demo: una orden de ejemplo sin pedido en la bandeja (orden manual o de apoyo) se factura con lo de su guía y precios de ejemplo, para que todas las
   * órdenes de «Por facturar» se puedan probar. En Supabase los precios salen siempre de Pedidos.
   */
  private async preciosDesdeLaGuia(e: EstadoDemo, pedidoId: string): Promise<{ ok: true; precios: PreciosPedido } | { ok: false; mensaje: string }> {
    const s = desp(e).salidas.find((x) => (x.pedidoId && x.pedidoId === pedidoId) || `demo-salida:${x.id}` === pedidoId)
    const d = s ? await this.datosGuia(s.id) : null
    if (!s || !d) return { ok: false, mensaje: 'Pedidos no encuentra ese pedido.' }
    return {
      ok: true,
      precios: {
        pedidoId, numero: d.pedidoNumero ?? s.pedidoNumero ?? s.numero,
        cliente: { nombre: d.destinatario.nombre ?? 'CLIENTE DE EJEMPLO', documento: d.destinatario.ruc ?? '20100000029', direccion: d.destinatario.direccion || 'AV. DEMOSTRACIÓN 123 - LIMA', tipoComprobante: 'FACTURA' },
        vendedor: { nombre: 'Vendedor de ejemplo', codigo: 'CRP1001' }, condicionPago: { nombre: 'Crédito 30 días', dias: 30 },
        lineas: d.lineas.map((l) => ({ productoCodigo: l.productoCodigo, descripcion: l.producto, unidad: 'BX', cantidad: l.cantidad, precioUnitario: Math.round(precioDemo(l.productoCodigo) * 100) / 100, afectacion: 'GRAVADO' as const, tasaIgv: 18 })),
      },
    }
  }

  async comprobantes(actor: Actor): Promise<ComprobanteVista[]> {
    const e = estadoE(); await this.sembrarDespacho(e)
    if (!puedeFacturar(actor.roles) && !actor.roles.includes('auditoria_lectura')) return []
    return structuredClone([...fact(e).comprobantes].reverse())
  }

  async comprobante(id: string, actor: Actor): Promise<ComprobanteVista | null> {
    const todas = await this.comprobantes(actor)
    const c = todas.find((x) => x.id === id)
    if (!c) return null
    if (c.tipo === 'FACTURA') c.notas = todas.filter((x) => x.referenciaId === id).map((x) => ({ id: x.id, numeroCompleto: x.numeroCompleto, estado: x.estado, total: x.totales.total }))
    return c
  }

  async crearFactura(b: BorradorFactura, actor: Actor): Promise<ResultadoAccion<{ id: string }>> {
    const e = estadoE(); await this.sembrarDespacho(e)
    if (!puedeFacturar(actor.roles)) return falla(SIN_PERMISO)
    const s = desp(e).salidas.find((x) => x.id === b.salidaId)
    if (!s) return falla('No encontramos esa orden')
    if (s.estado === 'CANCELADA') return falla('La orden está cancelada: no se factura')
    if (s.motivo && s.motivo !== 'VENTA') return falla('Solo se factura una orden de venta')
    const g = await this.guiaDe(e, s.id)
    if (!g) return falla('La orden todavía no tiene pre-guía')
    if (await this.pendienteDe(e, s.id)) return falla('Esta guía está pendiente de anular: el pedido se dejó fuera de la salida. Anúlala; no se factura')
    if (this.facturaViva(e, s.id)) return falla('Esta orden ya tiene su factura')
    const malo = validar(b.cliente.documento, b.cliente.direccion, b.lineas, b.totales.total); if (malo) return falla(malo)
    const id = nuevoId()
    fact(e).comprobantes.push({
      id, tipo: 'FACTURA', estado: 'BORRADOR', serie: 'FFF1', numeroCompleto: 'Borrador', salidaId: s.id, salidaNumero: s.numero, pedidoNumero: b.pedidoNumero, guia: g.guia, cliente: { ...b.cliente },
      vendedorCodigo: b.vendedorCodigo, formaPago: b.formaPago, diasCredito: b.diasCredito, fechaEmision: b.fechaEmision, fechaVencimiento: b.fechaVencimiento, observaciones: b.observaciones,
      lineas: structuredClone(b.lineas), totales: { ...b.totales }, creadoPor: actor.nombre, creadoEn: ahora(),
    })
    registrar(e, actor, 'factura_creada', 'comprobantes', id, `${s.numero} · ${g.guia}`)
    return { ok: true, id }
  }

  async crearNotaCredito(facturaId: string, motivo: MotivoNotaCredito, causa: CausaNotaCredito, sustento: string, lineas: LineaComprobante[], totales: TotalesComprobante, actor: Actor): Promise<ResultadoAccion<{ id: string }>> {
    const e = estadoE(); await this.sembrarDespacho(e)
    if (!puedeFacturar(actor.roles)) return falla('No tienes permiso para emitir notas de crédito')
    const f = fact(e).comprobantes.find((c) => c.id === facturaId && c.tipo === 'FACTURA')
    if (!f) return falla('No encontramos esa factura')
    if (f.estado !== 'EMITIDO') return falla('La nota de crédito sale de una factura emitida')
    if (!esCausaNotaCredito(causa)) return falla('Elige por qué se hace la nota de crédito')
    if (!sustento.trim()) return falla('Escribe el sustento de la nota de crédito')
    if (causa === 'OTRO' && sustento.trim().length < 5) return falla('Con «Otro motivo», escribe cuál es (al menos 5 letras)')
    const previas = fact(e).comprobantes.filter((c) => c.referenciaId === facturaId && c.estado !== 'DESCARTADO')
    if (motivo !== '07' && previas.length) return falla('Esta factura ya tiene notas de crédito: usa «Devolución por ítem» por lo que queda')
    const malo = validar(f.cliente.documento, f.cliente.direccion, lineas, totales.total); if (malo) return falla(malo)
    const devuelto = devueltoPorItem(previas)
    for (const l of lineas) {
      const facturado = f.lineas.filter((x) => x.item === l.item).reduce((t, x) => t + x.cantidad, 0)
      if (!facturado) return falla(`El ítem ${l.item} no está en la factura`)
      if ((devuelto.get(l.item) ?? 0) + l.cantidad > facturado) return falla(`Ítem ${l.item}: quedan ${facturado - (devuelto.get(l.item) ?? 0)} por devolver`)
    }
    const id = nuevoId(); const hoy = hoyEnLima()
    fact(e).comprobantes.push({
      id, tipo: 'NOTA_CREDITO', estado: 'BORRADOR', serie: 'FC01', numeroCompleto: 'Borrador', pedidoNumero: f.pedidoNumero, guia: f.guia, cliente: { ...f.cliente }, vendedorCodigo: f.vendedorCodigo,
      formaPago: 'CONTADO', diasCredito: 0, fechaEmision: hoy, fechaVencimiento: hoy, observaciones: f.observaciones, lineas: structuredClone(lineas), totales: { ...totales },
      referenciaId: f.id, referenciaNumero: f.numeroCompleto, motivo, causa, sustento: sustento.trim(), creadoPor: actor.nombre, creadoEn: ahora(),
    })
    registrar(e, actor, 'nota_credito_creada', 'comprobantes', id, `${f.numeroCompleto} · motivo ${motivo} · ${causa}`, sustento)
    return { ok: true, id }
  }

  async parametrosFacturacion(_actor: Actor): Promise<{ observaciones: string; referencial: number }> {
    return { observaciones: 'Mi número de cuenta BCP Soles es 1917315019079.\nMi número de cuenta interbancaria es 00219100731501907958.', referencial: 0.1 }
  }

  /** 0090 en la demo: mismas reglas que `crear_factura_sin_pedido` y `crear_nota_credito_externa`. No toca stock. */
  async crearComprobanteManual(c: ComprobanteManual, actor: Actor): Promise<ResultadoAccion<{ id: string }>> {
    const e = estadoE(); await this.sembrarDespacho(e)
    const nota = c.tipo === 'NOTA_CREDITO'
    if (!puedeFacturar(actor.roles)) return falla(nota ? 'No tienes permiso para emitir notas de crédito' : SIN_PERMISO)
    if (!c.cliente.nombre.trim()) return falla('Falta la razón social del cliente')
    const hoy = hoyEnLima()
    if (c.fechaEmision > hoy) return falla('La fecha de emisión no puede ser futura')
    let ref: string | null = null
    if (nota) {
      ref = normalizarReferenciaFactura(c.referencia?.numero ?? '')
      if (!ref) return falla('Escribe la serie y número de la factura (por ejemplo, F001-1234)')
      if (fact(e).comprobantes.some((f) => f.tipo === 'FACTURA' && f.numero && f.numeroCompleto === ref)) return falla(`La factura ${ref} está en el WMS: haz la nota de crédito desde esa factura`)
      if (!c.referencia?.fecha || c.referencia.fecha > hoy) return falla('Escribe la fecha de la factura (no puede ser futura)')
      if (!c.motivo) return falla('Elige el motivo de la nota de crédito')
      if (!c.causa || !esCausaNotaCredito(c.causa)) return falla('Elige por qué se hace la nota de crédito')
      if (!c.sustento?.trim()) return falla('Escribe el sustento de la nota de crédito')
      if (c.causa === 'OTRO' && c.sustento.trim().length < 5) return falla('Con «Otro motivo», escribe cuál es (al menos 5 letras)')
    }
    const malo = validar(c.cliente.documento, c.cliente.direccion, c.lineas, c.totales.total); if (malo) return falla(malo)
    const id = nuevoId()
    fact(e).comprobantes.push({
      id, tipo: c.tipo, estado: 'BORRADOR', serie: nota ? 'FC01' : 'FFF1', numeroCompleto: 'Borrador', sinPedido: true, pedidoNumero: c.pedidoNumero, guia: c.guia, cliente: { ...c.cliente },
      vendedorCodigo: c.vendedorCodigo, formaPago: nota ? 'CONTADO' : c.formaPago, diasCredito: nota ? 0 : c.diasCredito, fechaEmision: nota ? hoy : c.fechaEmision,
      fechaVencimiento: nota ? hoy : c.fechaVencimiento, observaciones: c.observaciones, lineas: structuredClone(c.lineas), totales: { ...c.totales },
      ...(nota ? { referenciaNumero: ref!, referenciaFecha: c.referencia!.fecha, motivo: c.motivo, causa: c.causa, sustento: c.sustento!.trim() } : {}),
      creadoPor: actor.nombre, creadoEn: ahora(),
    })
    registrar(e, actor, nota ? 'nota_credito_externa_creada' : 'factura_sin_pedido_creada', 'comprobantes', id, nota ? `${ref} · motivo ${c.motivo} · ${c.causa}` : c.cliente.documento, c.sustento)
    return { ok: true, id }
  }

  async reservarNumeroComprobante(id: string, entorno: ModoNubefact, actor: Actor): Promise<ResultadoAccion<{ serie: string; numero: number; reintento: boolean }>> {
    const e = estadoE(); await this.sembrarDespacho(e)
    if (!puedeFacturar(actor.roles)) return falla('No tienes permiso para emitir comprobantes')
    if (entorno === 'PRODUCCION' && modoPilotoDemo(e) === 'si') return falla('Estamos en el piloto: las facturas solo se emiten en la cuenta DEMO de Nubefact')
    const c = fact(e).comprobantes.find((x) => x.id === id)
    if (!c) return falla('No encontramos ese comprobante')
    if (c.estado === 'ENVIANDO') return { ok: true, serie: c.serie, numero: c.numero!, reintento: true }
    if (c.estado !== 'BORRADOR') return falla('Este comprobante ya no se puede emitir')
    if (c.tipo === 'NOTA_CREDITO' && c.referenciaId && fact(e).comprobantes.find((f) => f.id === c.referenciaId)?.estado !== 'EMITIDO') return falla('La factura de esta nota de crédito no está emitida')
    const u = fact(e).ultimo; u[c.serie] = (u[c.serie] ?? 0) + 1
    Object.assign(c, { estado: 'ENVIANDO', numero: u[c.serie], numeroCompleto: numeroComprobante(c.serie, u[c.serie]), entorno, error: undefined })
    return { ok: true, serie: c.serie, numero: c.numero!, reintento: false }
  }

  async registrarEmisionComprobante(id: string, r: { enlacePdf?: string; enlaceXml?: string; enlaceCdr?: string; hash?: string; aceptada: boolean }, actor: Actor): Promise<ResultadoAccion> {
    const e = estadoE()
    if (!puedeFacturar(actor.roles)) return falla('No tienes permiso para emitir comprobantes')
    const c = fact(e).comprobantes.find((x) => x.id === id)
    if (!c) return falla('No encontramos ese comprobante')
    if (c.estado === 'EMITIDO') { Object.assign(c, { enlacePdf: r.enlacePdf ?? c.enlacePdf, enlaceXml: r.enlaceXml ?? c.enlaceXml, enlaceCdr: r.enlaceCdr ?? c.enlaceCdr, aceptadaSunat: r.aceptada }); return { ok: true } }
    if (c.estado !== 'ENVIANDO') return falla('Este comprobante no estaba en envío')
    Object.assign(c, { estado: 'EMITIDO', emitidoPor: actor.nombre, emitidoEn: ahora(), error: undefined, enlacePdf: r.enlacePdf, enlaceXml: r.enlaceXml, enlaceCdr: r.enlaceCdr, aceptadaSunat: r.aceptada })
    // la nota de crédito muestra el número de su factura, que ya existe
    registrar(e, actor, c.tipo === 'FACTURA' ? 'factura_emitida' : 'nota_credito_emitida', 'comprobantes', id, c.numeroCompleto)
    return { ok: true }
  }

  async devolverNumeroComprobante(id: string, error: string, actor: Actor): Promise<ResultadoAccion> {
    const e = estadoE()
    if (!puedeFacturar(actor.roles)) return falla('No tienes permiso para emitir comprobantes')
    const c = fact(e).comprobantes.find((x) => x.id === id)
    if (!c) return falla('No encontramos ese comprobante')
    if (c.estado !== 'ENVIANDO') return { ok: true }
    const u = fact(e).ultimo
    if (u[c.serie] === c.numero) u[c.serie] -= 1
    Object.assign(c, { estado: 'BORRADOR', numero: undefined, numeroCompleto: 'Borrador', entorno: undefined, error: error.slice(0, 500) })
    registrar(e, actor, 'comprobante_rechazado', 'comprobantes', id, c.serie, error)
    return { ok: true }
  }

  async descartarComprobante(id: string, motivo: string, actor: Actor): Promise<ResultadoAccion> {
    const e = estadoE()
    if (!puedeFacturar(actor.roles)) return falla('No tienes permiso para descartar comprobantes')
    if (!motivo.trim()) return falla('Escribe por qué se descarta')
    const c = fact(e).comprobantes.find((x) => x.id === id)
    if (!c) return falla('No encontramos ese comprobante')
    if (c.estado !== 'BORRADOR') return falla('Solo se descarta un borrador')
    c.estado = 'DESCARTADO'
    registrar(e, actor, 'comprobante_descartado', 'comprobantes', id, c.serie, motivo)
    return { ok: true }
  }
}

function validar(documento: string, direccion: string, lineas: readonly LineaComprobante[], total: number): string | null {
  if (!/^(10|15|17|20)\d{9}$/.test(documento.trim())) return 'La factura necesita el RUC del cliente'
  if (!direccion.trim()) return 'Falta la dirección fiscal del cliente'
  if (lineas.length === 0) return 'El comprobante no tiene ítems'
  if (lineas.some((l) => !(l.cantidad > 0))) return 'Cada ítem necesita una cantidad mayor que cero'
  const suma = lineas.filter((l) => !l.bonificacion).reduce((t, l) => t + l.total, 0)
  if (Math.abs(suma - total) > 0.01) return 'El total no cuadra con los ítems'
  return null
}

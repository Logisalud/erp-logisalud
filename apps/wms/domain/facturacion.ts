// Facturación desde la pre-guía (0085, decisión de Sebas 2026-12-11): Facturación (Arlette y Marycielo) arma la factura con lo DESPACHADO (las líneas de la
// pre-guía, por lote) y los precios que Pedidos tiene en ese momento; la nota de crédito sale de una factura emitida. En el piloto se emite solo en la cuenta
// DEMO de Nubefact. Todo lo de aquí es puro: cálculo, validación y el payload de Nubefact.
import type { TipoExclusion } from './carga'
import type { LineaGuia } from './documentacion'

export type TipoComprobante = 'FACTURA' | 'NOTA_CREDITO'
export type EstadoComprobante = 'BORRADOR' | 'ENVIANDO' | 'EMITIDO' | 'DESCARTADO'
export type Afectacion = 'GRAVADO' | 'INAFECTO'
export type FormaPago = 'CONTADO' | 'CREDITO'
/** SUNAT, catálogo 09 (los que usa Logissa). */
export type MotivoNotaCredito = '01' | '06' | '07'

export const ETIQUETA_TIPO_COMPROBANTE: Record<TipoComprobante, string> = { FACTURA: 'Factura', NOTA_CREDITO: 'Nota de crédito' }
export const ETIQUETA_ESTADO_COMPROBANTE: Record<EstadoComprobante, string> = { BORRADOR: 'Borrador', ENVIANDO: 'Enviando', EMITIDO: 'Emitido', DESCARTADO: 'Descartado' }
export const MOTIVOS_NOTA_CREDITO: Record<MotivoNotaCredito, string> = {
  '01': 'Anulación de la operación',
  '06': 'Devolución total',
  '07': 'Devolución por ítem',
}
/** Por qué se hace la nota de crédito (lista cerrada, para medir; 0090). «Otro motivo» obliga a escribirlo. */
export type CausaNotaCredito = 'ERROR_DESPACHO' | 'ERROR_PEDIDO' | 'RECHAZO_ENTREGA' | 'PRODUCTO_DANADO' | 'DEFECTO_CALIDAD' | 'PROXIMO_VENCIMIENTO'
  | 'VENCIDO' | 'ERROR_PRECIO' | 'ERROR_DATOS' | 'DUPLICADO' | 'OTRO'
export const CAUSAS_NOTA_CREDITO: Record<CausaNotaCredito, string> = {
  ERROR_DESPACHO: 'Error de despacho (producto, lote o cantidad)',
  ERROR_PEDIDO: 'Error en el pedido (vendedor o cliente)',
  RECHAZO_ENTREGA: 'El cliente rechazó la entrega',
  PRODUCTO_DANADO: 'Producto dañado o deteriorado',
  DEFECTO_CALIDAD: 'Defecto de calidad',
  PROXIMO_VENCIMIENTO: 'Próximo a vencer',
  VENCIDO: 'Vencido',
  ERROR_PRECIO: 'Error de precio o descuento',
  ERROR_DATOS: 'Error en los datos de la factura (RUC, razón social, dirección)',
  DUPLICADO: 'Factura duplicada',
  OTRO: 'Otro motivo',
}
export const esCausaNotaCredito = (x: string): x is CausaNotaCredito => Object.prototype.hasOwnProperty.call(CAUSAS_NOTA_CREDITO, x)

/** El sustento que sale impreso: la causa y, si hay, el detalle; con «Otro motivo», lo que se escribió. */
export function sustentoDeNota(causa: CausaNotaCredito | '', detalle: string): string {
  const d = detalle.trim()
  if (!causa) return ''
  if (causa === 'OTRO') return d
  return d ? `${CAUSAS_NOTA_CREDITO[causa]}: ${d}` : CAUSAS_NOTA_CREDITO[causa]
}

/** Qué falta para la causa de la nota (vacío = está bien). */
export function validarCausaNota(causa: string, detalle: string): string | null {
  if (!esCausaNotaCredito(causa)) return 'Elige por qué se hace la nota de crédito'
  if (causa === 'OTRO' && detalle.trim().length < 5) return 'Con «Otro motivo», escribe cuál es (al menos 5 letras)'
  return null
}

/** Notas de crédito por causa (sin las descartadas), de más a menos: para ver por qué salen más notas. */
export function notasPorCausa(notas: readonly Pick<ComprobanteVista, 'estado' | 'causa' | 'totales'>[]): { causa: CausaNotaCredito | null; nombre: string; notas: number; total: number }[] {
  const m = new Map<CausaNotaCredito | null, { notas: number; total: number }>()
  for (const n of notas) {
    if (n.estado === 'DESCARTADO') continue
    const k = n.causa ?? null
    const x = m.get(k) ?? { notas: 0, total: 0 }
    x.notas += 1; x.total += n.totales.total
    m.set(k, x)
  }
  return [...m.entries()].map(([causa, x]) => ({ causa, nombre: causa ? CAUSAS_NOTA_CREDITO[causa] : 'Sin causa (antes de la lista)', notas: x.notas, total: Math.round(x.total * 100) / 100 }))
    .sort((a, b) => b.notas - a.notas || b.total - a.total || a.nombre.localeCompare(b.nombre))
}

/** El motivo de la nota de crédito toma toda la factura (01, 06) o solo lo que se elija (07). */
export const motivoEsTotal = (m: MotivoNotaCredito) => m !== '07'

/** Lo que Pedidos dice de los precios del pedido (contrato «precios-pedido»). */
export interface PreciosPedido {
  pedidoId: string
  numero: string
  cliente: { nombre: string; documento: string; direccion?: string; tipoComprobante: 'FACTURA' | 'BOLETA' | 'FACTURA_O_BOLETA' }
  vendedor?: { nombre?: string; codigo?: string }
  condicionPago?: { nombre: string; dias: number }
  lineas: { productoCodigo: string; descripcion: string; unidad: string; cantidad: number; precioUnitario: number; afectacion: Afectacion; tasaIgv: number }[]
}

export interface LineaComprobante {
  item: number
  productoCodigo: string
  descripcion: string
  unidad: string
  cantidad: number
  lote?: string
  vence?: string | null
  afectacion: Afectacion
  /** Bonificación: va gratuita (precio 0) con un valor referencial. */
  bonificacion: boolean
  tasaIgv: number
  /** Con IGV (P/U de la factura). En una bonificación, 0. */
  precioUnitario: number
  /** Sin IGV (V/U). En una bonificación, el valor referencial. */
  valorUnitario: number
  subtotal: number
  igv: number
  total: number
  /** V/U cambiado a mano (Arlette o Marycielo): el V/U de lista que tenía y por qué se cambió. Queda guardado en la línea. */
  valorLista?: number
  motivoPrecio?: string
}

export interface TotalesComprobante { gravada: number; inafecta: number; gratuita: number; igv: number; total: number }

export interface BorradorFactura {
  salidaId: string
  pedidoId: string
  pedidoNumero: string
  guia: string
  cliente: { nombre: string; documento: string; direccion: string }
  vendedorCodigo?: string
  vendedorNombre?: string
  formaPago: FormaPago
  diasCredito: number
  condicionPago?: string
  fechaEmision: string
  fechaVencimiento: string
  observaciones: string
  lineas: LineaComprobante[]
  totales: TotalesComprobante
}

export interface ComprobanteVista {
  id: string
  tipo: TipoComprobante
  estado: EstadoComprobante
  serie: string
  numero?: number
  /** «FFF1-3315»; sin número todavía: «Borrador». */
  numeroCompleto: string
  salidaId?: string
  salidaNumero?: string
  pedidoNumero?: string
  guia?: string
  cliente: { nombre: string; documento: string; direccion: string }
  vendedorCodigo?: string
  formaPago: FormaPago
  diasCredito: number
  fechaEmision: string
  fechaVencimiento: string
  observaciones: string
  lineas: LineaComprobante[]
  totales: TotalesComprobante
  /** Nota de crédito: la factura que modifica y el motivo. */
  referenciaId?: string
  referenciaNumero?: string
  motivo?: MotivoNotaCredito
  causa?: CausaNotaCredito
  sustento?: string
  /** 0090: factura emitida sin orden del WMS, o nota de crédito de una factura que no está en el WMS. */
  sinPedido?: boolean
  /** 0090: nota de crédito de una factura externa: su fecha. */
  referenciaFecha?: string
  entorno?: string
  enlacePdf?: string
  enlaceXml?: string
  enlaceCdr?: string
  aceptadaSunat?: boolean
  error?: string
  creadoPor: string
  creadoEn: string
  emitidoPor?: string
  emitidoEn?: string
  /** Nota de crédito: las notas emitidas o en curso de esta factura (para no devolver dos veces lo mismo). */
  notas?: { id: string; numeroCompleto: string; estado: EstadoComprobante; total: number }[]
}

/** Una orden con pre-guía (o guía) lista para facturar. */
export interface PorFacturarVista {
  salidaId: string
  salidaNumero: string
  pedidoId?: string
  pedidoNumero?: string
  cliente: string
  ruc?: string
  guia: string
  /** La pre-guía todavía no se envió a Nubefact. */
  esPreGuia: boolean
  fecha: string
  unidades: number
  lineas: number
  /** 0086: el pedido se dejó fuera de la salida después de hacer esta guía: se anula y no se factura. */
  pendienteAnular?: { motivo: string; tipo: TipoExclusion }
}

/** 0086: guía (o pre-guía) viva de un pedido que se dejó fuera de la salida en la carga: hay que anularla. */
export interface GuiaPendienteAnular {
  salidaId: string
  salidaNumero: string
  guia: string
  esPreGuia: boolean
  motivo: string
  tipo: TipoExclusion
  desde: string
}

export const TITULO_PENDIENTE_ANULAR = 'Pendiente anular esta guía'
/** Qué hacer con ella: la pre-guía se cancela (su número no llegó a Nubefact); la guía se anula. */
export const pasoPendienteAnular = (esPreGuia: boolean) =>
  esPreGuia ? 'Cancela la pre-guía en la orden: el pedido no salió con ella. No se factura.' : 'Anula la guía en la orden («me equivoqué en los datos»): el pedido no salió con ella. No se factura.'

export const BONIFICACION_REFERENCIAL = 0.1

const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100
const r4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000

export const esBonificacion = (codigo: string, precio: number) => /^BO/i.test(codigo.trim()) || precio === 0

/** dd/mm/aaaa */
export const fechaCorta = (iso: string | null | undefined) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '')
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ''
}

/** «DIPHADIC LONG 100 LT: TL457BC25001 FV: 31/07/2028», como en las facturas de Logissa. */
export function descripcionConLote(descripcion: string, lote?: string, vence?: string | null): string {
  let d = descripcion.trim()
  if (lote?.trim()) d += ` LT: ${lote.trim()}`
  if (vence) d += ` FV: ${fechaCorta(vence)}`
  return d.slice(0, 250)
}

/** Calcula una línea: el P/U ya trae el IGV (listas de precio final de Pedidos). */
export function calcularLinea(l: Omit<LineaComprobante, 'valorUnitario' | 'subtotal' | 'igv' | 'total'>, referencial = BONIFICACION_REFERENCIAL): LineaComprobante {
  const tasa = l.afectacion === 'GRAVADO' ? l.tasaIgv : 0
  if (l.bonificacion) {
    const subtotal = r2(referencial * l.cantidad)
    const igv = r2(subtotal * tasa / 100)
    return { ...l, precioUnitario: 0, valorUnitario: referencial, subtotal, igv, total: r2(subtotal + igv) }
  }
  const total = r2(l.precioUnitario * l.cantidad)
  const subtotal = r2(total / (1 + tasa / 100))
  return { ...l, valorUnitario: r4(l.precioUnitario / (1 + tasa / 100)), subtotal, igv: r2(total - subtotal), total }
}

/** Los totales como los imprime Nubefact: la gravada sale del total con IGV (no de sumar las líneas redondeadas); las bonificaciones van aparte, en «gratuita». */
export function calcularTotales(lineas: readonly LineaComprobante[]): TotalesComprobante {
  const cobradas = lineas.filter((l) => !l.bonificacion)
  const conIgv = r2(cobradas.filter((l) => l.afectacion === 'GRAVADO').reduce((s, l) => s + l.total, 0))
  const tasa = cobradas.find((l) => l.afectacion === 'GRAVADO')?.tasaIgv ?? 18
  const gravada = r2(conIgv / (1 + tasa / 100))
  const inafecta = r2(cobradas.filter((l) => l.afectacion === 'INAFECTO').reduce((s, l) => s + l.total, 0))
  const gratuita = r2(lineas.filter((l) => l.bonificacion).reduce((s, l) => s + l.subtotal, 0))
  return { gravada, inafecta, gratuita, igv: r2(conIgv - gravada), total: r2(conIgv + inafecta) }
}

export const sumarDias = (iso: string, dias: number) => {
  const d = new Date(`${iso}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + dias)
  return d.toISOString().slice(0, 10)
}

/** Observaciones de la factura: el código de la vendedora y el texto fijo (cuentas bancarias) del parámetro. */
export const observacionesDeFactura = (vendedorCodigo: string | undefined, textoFijo: string) =>
  [vendedorCodigo ? `COD RP: ${vendedorCodigo}` : '', textoFijo.trim()].filter(Boolean).join('\n')

export type ResultadoArmado = { ok: true; borrador: BorradorFactura } | { ok: false; errores: string[] }

/**
 * La factura de una pre-guía: una línea por lote despachado, con el precio que Pedidos tiene para ese código. Si un código de la guía no está en el pedido, o
 * el pedido lo tiene con dos precios distintos, no se adivina: se dice.
 */
export function armarFactura(d: {
  salidaId: string; guia: string; hoy: string; lineasGuia: readonly LineaGuia[]; precios: PreciosPedido; textoObservaciones: string; referencial?: number
}): ResultadoArmado {
  const errores: string[] = []
  const { precios } = d
  if (precios.cliente.tipoComprobante === 'BOLETA') errores.push('El cliente solo admite boleta: la boleta todavía no se emite desde el WMS')
  if (!/^(10|15|17|20)\d{9}$/.test(precios.cliente.documento.trim())) errores.push(`El documento del cliente (${precios.cliente.documento || 'vacío'}) no es un RUC válido: la factura necesita RUC`)
  if (!precios.cliente.direccion?.trim()) errores.push('El cliente no tiene dirección fiscal en Pedidos')
  if (d.lineasGuia.length === 0) errores.push('La pre-guía no tiene productos')
  const lineas: LineaComprobante[] = []
  d.lineasGuia.forEach((g) => {
    const delPedido = precios.lineas.filter((p) => p.productoCodigo.trim().toUpperCase() === g.productoCodigo.trim().toUpperCase())
    if (delPedido.length === 0) { errores.push(`${g.productoCodigo} no está en el pedido ${precios.numero} de Pedidos`); return }
    if (new Set(delPedido.map((p) => p.precioUnitario)).size > 1) { errores.push(`${g.productoCodigo} tiene dos precios distintos en el pedido: corrígelo en Pedidos`); return }
    const p = delPedido[0]
    lineas.push(calcularLinea({
      item: lineas.length + 1, productoCodigo: g.productoCodigo, descripcion: p.descripcion || g.producto, unidad: p.unidad || 'UND', cantidad: g.cantidad, lote: g.lote, vence: g.vence,
      afectacion: p.afectacion, bonificacion: esBonificacion(g.productoCodigo, p.precioUnitario), tasaIgv: p.tasaIgv, precioUnitario: p.precioUnitario,
    }, d.referencial))
  })
  if (errores.length) return { ok: false, errores }
  const dias = Math.max(0, precios.condicionPago?.dias ?? 0)
  return {
    ok: true,
    borrador: {
      salidaId: d.salidaId, pedidoId: precios.pedidoId, pedidoNumero: precios.numero, guia: d.guia,
      cliente: { nombre: precios.cliente.nombre.trim(), documento: precios.cliente.documento.trim(), direccion: precios.cliente.direccion!.trim() },
      vendedorCodigo: precios.vendedor?.codigo, vendedorNombre: precios.vendedor?.nombre,
      formaPago: dias > 0 ? 'CREDITO' : 'CONTADO', diasCredito: dias, condicionPago: precios.condicionPago?.nombre,
      fechaEmision: d.hoy, fechaVencimiento: sumarDias(d.hoy, dias),
      observaciones: observacionesDeFactura(precios.vendedor?.codigo, d.textoObservaciones),
      lineas, totales: calcularTotales(lineas),
    },
  }
}

/** Cuánto de cada ítem de la factura ya se devolvió con notas de crédito (no descartadas). */
export function devueltoPorItem(notas: readonly Pick<ComprobanteVista, 'estado' | 'lineas'>[]): Map<number, number> {
  const m = new Map<number, number>()
  notas.filter((n) => n.estado !== 'DESCARTADO').forEach((n) => n.lineas.forEach((l) => m.set(l.item, (m.get(l.item) ?? 0) + l.cantidad)))
  return m
}

/** Las líneas de la nota de crédito: todo lo que queda de la factura (01, 06) o lo elegido (07), con el mismo precio. */
export function armarNotaCredito(d: {
  factura: Pick<ComprobanteVista, 'estado' | 'lineas'>; notasPrevias: readonly Pick<ComprobanteVista, 'estado' | 'lineas'>[]; motivo: MotivoNotaCredito; cantidades: Record<number, number>; sustento: string
}): { ok: true; lineas: LineaComprobante[]; totales: TotalesComprobante } | { ok: false; errores: string[] } {
  const errores: string[] = []
  if (d.factura.estado !== 'EMITIDO') errores.push('La nota de crédito sale de una factura emitida')
  if (!d.sustento.trim()) errores.push('Escribe el sustento de la nota de crédito')
  const devuelto = devueltoPorItem(d.notasPrevias)
  const lineas: LineaComprobante[] = []
  d.factura.lineas.forEach((l) => {
    const queda = r4(l.cantidad - (devuelto.get(l.item) ?? 0))
    const pedida = motivoEsTotal(d.motivo) ? queda : Number(d.cantidades[l.item] ?? 0)
    if (!Number.isFinite(pedida) || pedida < 0) { errores.push(`Ítem ${l.item}: la cantidad no es válida`); return }
    if (pedida === 0) return
    if (pedida > queda) { errores.push(`Ítem ${l.item} (${l.productoCodigo}): quedan ${queda} por devolver`); return }
    lineas.push(calcularLinea({ ...l, cantidad: pedida }, l.bonificacion ? l.valorUnitario : undefined))
  })
  if (motivoEsTotal(d.motivo) && d.notasPrevias.some((n) => n.estado !== 'DESCARTADO')) errores.push('Esta factura ya tiene notas de crédito: usa «Devolución por ítem» por lo que queda')
  if (!errores.length && lineas.length === 0) errores.push('Elige al menos un ítem y su cantidad')
  return errores.length ? { ok: false, errores } : { ok: true, lineas, totales: calcularTotales(lineas) }
}

export const numeroComprobante = (serie: string, numero?: number | null) => (numero ? `${serie}-${numero}` : 'Borrador')

// ── Nubefact ─────────────────────────────────────────────────────────────────────────────────────────────────────
const TIPO_IGV = (l: LineaComprobante) => (l.bonificacion ? (l.afectacion === 'GRAVADO' ? 6 : 10) : l.afectacion === 'GRAVADO' ? 1 : 9)
const ddmmaaaa = (iso: string) => { const [a, m, dd] = iso.slice(0, 10).split('-'); return `${dd}-${m}-${a}` }

export interface PayloadComprobante {
  operacion: 'generar_comprobante'
  tipo_de_comprobante: 1 | 3
  serie: string
  numero: number
  [k: string]: unknown
}

/** El JSON de Nubefact (generar_comprobante) para una factura (1) o una nota de crédito (3). */
export function payloadComprobante(c: Pick<ComprobanteVista, 'tipo' | 'serie' | 'cliente' | 'fechaEmision' | 'fechaVencimiento' | 'formaPago' | 'diasCredito' | 'observaciones' | 'lineas' | 'totales' | 'guia' | 'motivo' | 'referenciaNumero'>, numero: number): PayloadComprobante {
  const t = c.totales
  const base: PayloadComprobante = {
    operacion: 'generar_comprobante',
    tipo_de_comprobante: c.tipo === 'FACTURA' ? 1 : 3,
    serie: c.serie,
    numero,
    sunat_transaction: 1,
    cliente_tipo_de_documento: 6,
    cliente_numero_de_documento: c.cliente.documento,
    cliente_denominacion: c.cliente.nombre,
    cliente_direccion: c.cliente.direccion,
    cliente_email: '',
    fecha_de_emision: ddmmaaaa(c.fechaEmision),
    fecha_de_vencimiento: ddmmaaaa(c.fechaVencimiento),
    moneda: 1,
    porcentaje_de_igv: c.lineas.find((l) => l.afectacion === 'GRAVADO')?.tasaIgv ?? 18,
    total_gravada: t.gravada || '',
    total_inafecta: t.inafecta || '',
    total_gratuita: t.gratuita || '',
    total_igv: t.igv,
    total: t.total,
    observaciones: c.observaciones,
    enviar_automaticamente_a_la_sunat: true,
    enviar_automaticamente_al_cliente: false,
    condiciones_de_pago: c.formaPago === 'CREDITO' ? `CRÉDITO ${c.diasCredito} DÍAS` : 'CONTADO',
    medio_de_pago: c.formaPago === 'CREDITO' ? 'CREDITO' : 'CONTADO',
    items: c.lineas.map((l) => ({
      unidad_de_medida: 'NIU', codigo: l.productoCodigo, descripcion: descripcionConLote(l.descripcion, l.lote, l.vence), cantidad: l.cantidad,
      valor_unitario: l.valorUnitario, precio_unitario: l.bonificacion ? r4(l.valorUnitario * (1 + (l.afectacion === 'GRAVADO' ? l.tasaIgv : 0) / 100)) : l.precioUnitario,
      subtotal: l.subtotal, tipo_de_igv: TIPO_IGV(l), igv: l.igv, total: l.total, anticipo_regularizacion: false,
    })),
  }
  if (c.guia) base.guias = [{ guia_tipo: 1, guia_serie_numero: c.guia }]
  if (c.tipo === 'FACTURA' && c.formaPago === 'CREDITO') base.venta_al_credito = [{ cuota: 1, fecha_de_pago: ddmmaaaa(c.fechaVencimiento), importe: t.total }]
  if (c.tipo === 'NOTA_CREDITO' && c.referenciaNumero && c.motivo) {
    const [serie, num] = c.referenciaNumero.split('-')
    Object.assign(base, { documento_que_se_modifica_tipo: 1, documento_que_se_modifica_serie: serie, documento_que_se_modifica_numero: Number(num), tipo_de_nota_de_credito: Number(c.motivo) })
  }
  return base
}

/** Lo que el WMS valida antes de pedirle el número a la base y mandar a Nubefact. */
export function faltantesParaEmitir(c: Pick<ComprobanteVista, 'tipo' | 'estado' | 'cliente' | 'lineas' | 'totales' | 'referenciaNumero' | 'motivo'>): string[] {
  const f: string[] = []
  if (c.estado !== 'BORRADOR' && c.estado !== 'ENVIANDO') f.push('Este comprobante ya no se puede emitir')
  if (!/^(10|15|17|20)\d{9}$/.test(c.cliente.documento)) f.push('El RUC del cliente no es válido')
  if (!c.cliente.direccion.trim()) f.push('Falta la dirección fiscal del cliente')
  if (c.lineas.length === 0) f.push('El comprobante no tiene ítems')
  if (c.totales.total <= 0 && c.totales.gratuita <= 0) f.push('El total es cero')
  if (c.tipo === 'NOTA_CREDITO' && (!c.referenciaNumero || !c.motivo)) f.push('Falta la factura que modifica y el motivo')
  return f
}

/** Quién factura (0085): el rol Facturación y el Administrador. */
export const puedeFacturar = (roles: readonly string[]) => roles.includes('facturacion') || roles.includes('admin_wms')
/** Cambiar el V/U al facturar o en la nota de crédito: solo el rol Facturación (Arlette y Marycielo; Sebas, 18-dic-2026). El Administrador no. */
export const puedeCambiarValorUnitario = (roles: readonly string[]) => roles.includes('facturacion')

/**
 * Aplica los V/U escritos a mano (`valores`: ítem → V/U sin IGV). Recalcula la línea (P/U = V/U con IGV) y guarda el V/U de lista y el motivo.
 * Una bonificación no se cambia. `tope`: en la nota de crédito, el V/U no puede pasar el de la factura.
 */
export function aplicarValoresUnitarios(lineas: readonly LineaComprobante[], valores: Record<number, number>, motivo: string, o: { tope?: boolean } = {}):
  { ok: true; lineas: LineaComprobante[]; cambiadas: number } | { ok: false; errores: string[] } {
  const errores: string[] = []
  let cambiadas = 0
  const salida = lineas.map((l) => {
    const v = valores[l.item]
    if (v === undefined || v === null || Number.isNaN(v)) return l
    if (!Number.isFinite(v) || v <= 0) { errores.push(`Ítem ${l.item}: escribe un V/U mayor que 0`); return l }
    if (r4(v) === r4(l.valorUnitario)) return l
    if (l.bonificacion) { errores.push(`Ítem ${l.item}: una bonificación no cambia de precio`); return l }
    if (o.tope && r4(v) > r4(l.valorUnitario)) { errores.push(`Ítem ${l.item}: el V/U de la nota no puede pasar el de la factura (${l.valorUnitario})`); return l }
    const tasa = l.afectacion === 'GRAVADO' ? l.tasaIgv : 0
    cambiadas += 1
    const nueva = calcularLinea({ ...l, precioUnitario: r4(v * (1 + tasa / 100)) })
    return { ...nueva, valorUnitario: r4(v), valorLista: l.valorLista ?? l.valorUnitario, motivoPrecio: motivo.trim() }
  })
  if (cambiadas > 0 && motivo.trim().length < 5) errores.push('Escribe por qué cambias el precio (al menos 5 letras)')
  return errores.length ? { ok: false, errores } : { ok: true, lineas: salida, cambiadas }
}

/** Lo que responde Nubefact al generar o consultar una factura o nota de crédito. `yaExiste`: ese número ya está en Nubefact (se consulta en vez de repetir). */
export type RespuestaComprobante =
  | { ok: true; aceptada: boolean; enlacePdf?: string; enlaceXml?: string; enlaceCdr?: string; hash?: string }
  | { ok: false; error: string; reintentable: boolean; yaExiste?: boolean }

/** Lo que la factura toma de la orden (0085 `contexto_factura`). */
export interface ContextoFactura {
  salidaId: string
  salidaNumero: string
  pedidoId?: string
  pedidoNumero?: string
  guia?: string
  esPreGuia: boolean
  lineas: LineaGuia[]
  facturaSerie: string
  notaCreditoSerie: string
  observaciones: string
  referencial: number
}

export interface FiltroComprobantes { tipo?: '' | TipoComprobante; estado?: '' | EstadoComprobante; q?: string; desde?: string; hasta?: string }

const sinTildes = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
export function filtrarComprobantes(lista: readonly ComprobanteVista[], f: FiltroComprobantes): ComprobanteVista[] {
  const q = sinTildes(f.q ?? '').trim()
  return lista.filter((c) => (!f.tipo || c.tipo === f.tipo) && (!f.estado || c.estado === f.estado) && (!f.desde || c.fechaEmision >= f.desde) && (!f.hasta || c.fechaEmision <= f.hasta)
    && (!q || q.split(/\s+/).every((t) => sinTildes(`${c.numeroCompleto} ${c.cliente.nombre} ${c.cliente.documento} ${c.pedidoNumero ?? ''} ${c.guia ?? ''} ${c.salidaNumero ?? ''} ${c.referenciaNumero ?? ''}`).includes(t))))
}

export const formatoSoles = (n: number) => n.toLocaleString('es-PE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

// ── Factura y nota de crédito sin pedido (0090, decisión de Sebas 2026-12-15) ───────────────────────────────────────
// «Nueva factura» de cero (no mueve stock) y «Nueva nota de crédito» de una factura que no está en el WMS. Mismas series (FFF1 y FC01).
// El cliente y los productos se buscan en Pedidos; el precio sale de la lista del canal del cliente y se puede cambiar.

/** Un cliente de Pedidos para facturar (contrato «buscar-clientes»). */
export interface ClienteParaFactura {
  clienteId: string
  nombre: string
  documento: string
  direccion?: string
  tipoComprobante: 'FACTURA' | 'BOLETA' | 'FACTURA_O_BOLETA'
  vendedor?: { nombre?: string; codigo?: string }
  condicionPago?: { nombre: string; dias: number }
}

/** Un producto con el precio de la lista del cliente (contrato «precios-cliente»). `precioUnitario` null: no está en su lista. */
export interface ProductoParaFactura {
  productoCodigo: string
  descripcion: string
  unidad: string
  precioUnitario: number | null
  afectacion: Afectacion
  tasaIgv: number
}

/** Una línea escrita en la pantalla: el precio viene de la lista y se puede cambiar (`precioLista` guarda el de la lista para avisarlo). */
export interface LineaManual {
  productoCodigo: string
  descripcion: string
  unidad: string
  cantidad: number
  precioUnitario: number
  afectacion: Afectacion
  tasaIgv: number
  precioLista?: number | null
  lote?: string
  vence?: string | null
}

export interface DatosComprobanteManual {
  tipo: TipoComprobante
  cliente: { nombre: string; documento: string; direccion: string }
  vendedorCodigo?: string
  vendedorNombre?: string
  diasCredito: number
  condicionPago?: string
  fechaEmision: string
  /** Factura: el pedido o la guía que cita (opcionales, solo texto). */
  pedidoNumero?: string
  guia?: string
  /** Nota de crédito: la factura que modifica (fuera del WMS). */
  referencia?: { numero: string; fecha: string }
  motivo?: MotivoNotaCredito
  causa?: CausaNotaCredito | ''
  detalle?: string
  lineas: LineaManual[]
}

export interface ComprobanteManual {
  tipo: TipoComprobante
  cliente: { nombre: string; documento: string; direccion: string }
  vendedorCodigo?: string
  formaPago: FormaPago
  diasCredito: number
  fechaEmision: string
  fechaVencimiento: string
  observaciones: string
  pedidoNumero?: string
  guia?: string
  referencia?: { numero: string; fecha: string }
  motivo?: MotivoNotaCredito
  causa?: CausaNotaCredito
  sustento?: string
  lineas: LineaComprobante[]
  totales: TotalesComprobante
}

/** «f001-00012» → «F001-12»; null si no tiene forma de factura. */
export function normalizarReferenciaFactura(t: string): string | null {
  const m = /^(F[A-Z0-9]{3})-0*(\d{1,8})$/.exec(t.trim().toUpperCase().replace(/\s+/g, ''))
  return m ? `${m[1]}-${Number(m[2])}` : null
}

/** El precio se cambió respecto de la lista del cliente (para avisarlo en pantalla). */
export const precioCambiado = (l: Pick<LineaManual, 'precioUnitario' | 'precioLista'>) => l.precioLista != null && Math.abs(l.precioLista - l.precioUnitario) > 0.0001

/** Arma la factura o la nota de crédito escrita en la pantalla. Se calcula igual en el navegador (vista previa) y en el servidor (lo que se guarda). */
export function armarComprobanteManual(d: DatosComprobanteManual, o: { hoy: string; textoObservaciones: string; referencial?: number }): { ok: true; comprobante: ComprobanteManual } | { ok: false; errores: string[] } {
  const errores: string[] = []
  const esNota = d.tipo === 'NOTA_CREDITO'
  const cliente = { nombre: d.cliente.nombre.trim(), documento: d.cliente.documento.trim(), direccion: d.cliente.direccion.trim() }
  if (!cliente.nombre) errores.push('Falta la razón social del cliente')
  if (!/^(10|15|17|20)\d{9}$/.test(cliente.documento)) errores.push('El RUC del cliente no es válido (11 dígitos)')
  if (!cliente.direccion) errores.push('Falta la dirección fiscal del cliente')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.fechaEmision) || d.fechaEmision > o.hoy) errores.push('La fecha de emisión no puede ser futura')
  let referencia: ComprobanteManual['referencia']
  let sustento: string | undefined
  if (esNota) {
    const numero = normalizarReferenciaFactura(d.referencia?.numero ?? '')
    if (!numero) errores.push('Escribe la serie y número de la factura (por ejemplo, F001-1234)')
    const fecha = d.referencia?.fecha ?? ''
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || fecha > o.hoy) errores.push('Escribe la fecha de la factura (no puede ser futura)')
    if (numero && /^\d{4}-\d{2}-\d{2}$/.test(fecha)) referencia = { numero, fecha }
    if (!d.motivo || !(d.motivo in MOTIVOS_NOTA_CREDITO)) errores.push('Elige el motivo SUNAT de la nota de crédito')
    const mala = validarCausaNota(d.causa ?? '', d.detalle ?? '')
    if (mala) errores.push(mala)
    else sustento = sustentoDeNota(d.causa as CausaNotaCredito, d.detalle ?? '')
  }
  if (d.lineas.length === 0) errores.push('Agrega al menos un producto')
  const lineas: LineaComprobante[] = []
  d.lineas.forEach((l, i) => {
    const n = i + 1
    if (!l.productoCodigo.trim() || !l.descripcion.trim()) { errores.push(`Ítem ${n}: falta el código o la descripción`); return }
    if (!Number.isFinite(l.cantidad) || l.cantidad <= 0) { errores.push(`Ítem ${n} (${l.productoCodigo}): la cantidad debe ser mayor que cero`); return }
    if (!Number.isFinite(l.precioUnitario) || l.precioUnitario < 0) { errores.push(`Ítem ${n} (${l.productoCodigo}): el precio no es válido`); return }
    lineas.push(calcularLinea({
      item: n, productoCodigo: l.productoCodigo.trim(), descripcion: l.descripcion.trim(), unidad: l.unidad.trim() || 'UND', cantidad: l.cantidad,
      lote: l.lote?.trim() || undefined, vence: l.vence || null, afectacion: l.afectacion, bonificacion: esBonificacion(l.productoCodigo, l.precioUnitario),
      tasaIgv: l.afectacion === 'GRAVADO' ? l.tasaIgv : 0, precioUnitario: l.precioUnitario,
    }, o.referencial))
  })
  const totales = calcularTotales(lineas)
  if (!errores.length && totales.total <= 0 && totales.gratuita <= 0) errores.push('El total es cero')
  if (errores.length) return { ok: false, errores }
  const dias = esNota ? 0 : Math.max(0, Math.floor(d.diasCredito || 0))
  return {
    ok: true,
    comprobante: {
      tipo: d.tipo, cliente, vendedorCodigo: d.vendedorCodigo?.trim() || undefined,
      formaPago: dias > 0 ? 'CREDITO' : 'CONTADO', diasCredito: dias, fechaEmision: d.fechaEmision, fechaVencimiento: sumarDias(d.fechaEmision, dias),
      observaciones: observacionesDeFactura(d.vendedorCodigo?.trim() || undefined, o.textoObservaciones),
      pedidoNumero: esNota ? undefined : d.pedidoNumero?.trim() || undefined, guia: esNota ? undefined : d.guia?.trim().toUpperCase() || undefined,
      referencia, motivo: esNota ? d.motivo : undefined, causa: esNota ? (d.causa as CausaNotaCredito) : undefined, sustento, lineas, totales,
    },
  }
}

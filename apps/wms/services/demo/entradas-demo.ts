// Motor de ENTRADAS Y CALIDAD en memoria (modo demostración). Aplica las mismas reglas que
// la migración 0005 —y con los mismos mensajes— sobre datos de prueba. Nada sale de aquí.
//
// Flujo: Solicitud de Ingreso (primaria, sin inventario) → recepción física que la VERIFICA → Acta de Recepción
// prellenada → confirmar (nace el inventario) → Acta Organoléptica. La integración con Compras es MANUAL:
// el WMS muestra la "Cantidad física confirmada" para copiarla; aquí solo se lee lo que Compras tiene registrado.

import { esProductoNuevo, esProveedorNuevo, type LineaOcCompras } from '@/domain/producto-nuevo'
import { createHash, randomUUID } from 'node:crypto'
import { hashDe } from '@/lib/hash'
import {
  AREA_AL_RECIBIR, CHECKLIST_ORGANOLEPTICO, MENSAJE_POSICION_DEVOLUCION, MENSAJE_POSICION_RECEPCION, ESTADO_INICIAL, ETIQUETA_DECISION, ETIQUETA_ROL_FIRMA, ETIQUETA_TIPO_INGRESO, MENSAJE_SIN_RECEPCION,
  diasParaVencer, estadoRegistroCompras, faltantesParaEnviar, mensajeTemperatura, numeroDeActa,
  loteDeRelleno, MENSAJE_LOTE_RELLENO, pasoDeSolicitud, porTrasladarVencido, puedeAtenderAlerta, puedeFirmarComo, puedeGenerarActa, puedePrepararSolicitud, ROLES_FIRMA, verificarOrdenDeFirma,
  situacionLote, temperaturaFueraDeRango, validarDecision, validarEntradaSolicitud, validarLineaSolicitud, validarTransportista,
  type CambioEntrada, type Checklist, type Decision, type DestinatarioAlerta, type EntradaSolicitud, type EstadoRegistroCompras, type TipoAlerta,
} from '@/domain/entradas'
import { tiposDeDiferencia } from '@/domain/entradas-vistas'
import type {
  ActaRecepcionVista, AlertaVista, BloqueFisico, CambioVista, ColaDT, ContenidoActaRecepcion, DatosEdicionRecepcion,
  DatosOrganolepticaGuardar, DatosVerificacion, ExpedienteVista, FirmaEntrada, LineaSolicitudVista, OcPendiente, OrganolepticaVista,
  PosicionDestino, ResumenExpediente, SolicitudDetalle, SolicitudResumen, VersionSolicitud,
} from '@/domain/entradas-vistas'
import { hoyEnLima, parsearVencimiento } from '@/domain/fechas'
import { avisosDeVencimiento, validarCorreccionVencimiento, VIDA_UTIL_MINIMA_MESES, ROLES_CORRIGEN_VENCIMIENTO, type AvisoVencimiento, type CambioVencimientoLote } from '@/domain/vencimiento'
import { ocultaMaterialEnvase, versionVigente, type FormatoControlado, type VersionFormatoVista } from '@/domain/formatos'
import { datosFaltantes, fichaPermiteAprobar } from '@/domain/regulatorio'
import type { DestinoSugerido } from '@/domain/entradas'
import { ficha } from './ficha-estado'
import { archivosEnMemoria } from '../archivos-memoria'
import { FIRMA_PNG_EJEMPLO, procesarFirmaPng } from '../firma-imagen'
import { antecedenteVigente, planDeMuestreo, tablaVigente, TABLA_LS_TB_02_02 } from '@/domain/muestreo'
import { observacionVigente } from '@/domain/liberacion'
import { buscarEnTexto } from '@/domain/busqueda'
import type { ResultadoBusqueda } from '@/domain/panorama'
import { nombreFirmaDt, puede } from '@/domain/permisos'
import type { Lote, Saldo, TipoArea } from '@/domain/tipos'
import { cuarentenaPorDefecto, enRecepcionVencido, PLAZO_EN_RECEPCION_HORAS_DEFECTO, saldoPendienteOc, textoQuitar, validarQuitar } from '@/domain/recepcion'
import { CAMPOS_POR_ACTA, ETIQUETA_CAMPO_AJUSTE, camposQuePuedeCorregir, validarAjusteFecha, vigentes, type ActaTipoAjuste, type AjusteFechaVista, type CampoAjuste } from '@/domain/ajustes-fecha'
import { estado, registrar, type ActaDemo, type EstadoDemo, type LineaSolicitudDemo, type LoteRecepcionDemo, type SolicitudDemo } from './estado'
import { sumarDias } from './datos'
import { anotar } from './libro'
import { crearTareaTraslado, firmaParaActa } from './traslado-firmas-demo'
import type { Actor, ResultadoAccion } from '../repositorio'

const SOLO_MES_ANIO = /^\d{1,2}\/\d{4}$|^\d{4}-\d{2}$/
// Identificadores: durante la siembra son DETERMINISTAS (el mismo dato tiene el mismo id en cada instancia del servidor).
// En Vercel cada petición puede caer en una instancia distinta y cada una arma su propia copia de los datos de prueba;
// con ids aleatorios, un enlace generado por una instancia daba "No encontramos eso" en otra.
let sembrando = false
let contadorSiembra = 0
/** Corre `fn` con ids deterministas (SA-1: las órdenes de ejemplo tienen el mismo id en todas las instancias). Los contadores propios no chocan con los de la siembra inicial. */
export async function conIdsDeterministas<T>(base: number, fn: () => Promise<T>): Promise<T> {
  const antes = { sembrando, contadorSiembra }
  sembrando = true; contadorSiembra = base
  try { return await fn() } finally { sembrando = antes.sembrando; contadorSiembra = antes.contadorSiembra }
}
export const nuevoId = () => (sembrando ? `00000000-0000-4000-8000-${String(++contadorSiembra).padStart(12, '0')}` : randomUUID())

/** Las alertas se crean al abrir la pantalla (no en la siembra): su id sale de su clave para ser igual en todas las instancias. */
const idDeClave = (clave: string, n: number) => {
  const h = createHash('sha1').update(`${clave}#${n}`).digest('hex')
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`
}

export const ahora = () => new Date().toISOString()
/** 0092: lo que pasa al firmar el responsable del conteo (las devoluciones lo usan para dar el caso por contado). */
export const alFirmarConteo: ((e: EstadoDemo, solicitudId: string, actor: Actor) => void)[] = []
export const falla = (mensaje: string, errores?: Record<string, string>): { ok: false; mensaje: string; errores?: Record<string, string> } => ({ ok: false, mensaje, errores })
const horasAtras = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString()
type ConClave = AlertaVista & { clave?: string }

// ── Acceso al estado (y siembra de los datos de prueba, una sola vez) ───────

export function estadoE(): EstadoDemo {
  const e = estado()
  if (!e.sembrado) {
    e.sembrado = true
    sembrando = true
    contadorSiembra = 0
    try { sembrar(e) } finally { sembrando = false }
  }
  return e
}

const sinPermiso = (actor: Actor) => (puede(actor.roles, 'ejecutar') ? null : 'No tienes permiso para registrar entradas.')
const sinPermisoPreparar = (actor: Actor) => (puedePrepararSolicitud(actor.roles) ? null : 'Solo Sandra (Asistente de Dirección Técnica), Dirección Técnica y el Administrador preparan solicitudes de ingreso.')

function siguienteCorrelativo(e: EstadoDemo, prefijo: 'I' | 'O'): string {
  const d = new Date()
  const clave = `${prefijo}-${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`
  e.correlativos[clave] = (e.correlativos[clave] ?? 0) + 1
  return numeroDeActa(prefijo, d, e.correlativos[clave])
}

/** SI-AAAA-NNNNN: un correlativo por año. El número de una solicitud no cambia nunca (se corrige en el mismo). */
function siguienteNumeroSolicitud(e: EstadoDemo): string {
  const anio = String(new Date().getUTCFullYear())
  const clave = `SI-${anio}`
  e.correlativos[clave] = (e.correlativos[clave] ?? 0) + 1
  return `SI-${anio}-${String(e.correlativos[clave]).padStart(5, '0')}`
}

export function alertar(e: EstadoDemo, tipo: TipoAlerta, destinatario: DestinatarioAlerta, mensaje: string, clave: string, solicitudId?: string, productoId?: string, loteCodigo?: string) {
  if (e.alertas.some((a) => a.estado === 'ABIERTA' && (a as ConClave).clave === clave)) return
  e.alertas.unshift(Object.assign({
    id: idDeClave(clave, e.alertas.filter((a) => (a as ConClave).clave === clave).length), tipo, destinatario, mensaje, estado: 'ABIERTA' as const,
    creadaEn: ahora(), solicitudId, productoId, loteCodigo,
  }, { clave }))
}

// ── Lectura ─────────────────────────────────────────────────────────────────

const nombrePropietario = (e: EstadoDemo, id: string) => e.panorama.propietarios.find((p) => p.id === id)?.razonSocial ?? '—'
const producto = (e: EstadoDemo, id: string) => e.panorama.productos.find((p) => p.id === id)
const posicion = (e: EstadoDemo, id?: string) => (id ? e.panorama.posiciones.find((p) => p.id === id) : undefined)

function actaVigente(e: EstadoDemo, solicitudId: string): ActaDemo | undefined {
  return e.actas.find((a) => a.solicitudId === solicitudId && a.estado !== 'ANULADA')
}

function actaVista(e: EstadoDemo, a: ActaDemo): ActaRecepcionVista {
  const hechas = new Set(a.firmas.map((f) => f.rol))
  const previa = a.reemplazaA ? e.actas.find((x) => x.id === a.reemplazaA) : undefined
  const siguiente = e.actas.find((x) => x.reemplazaA === a.id)
  return { ...a, faltan: ROLES_FIRMA.filter((r) => !hechas.has(r)), reemplazaANumero: previa?.numero, reemplazadaPorNumero: siguiente?.numero }
}

const lotePorLinea = (s: SolicitudDemo, lineaId: string) => s.recepcion?.lotes.find((x) => x.lineaId === lineaId)

function lineaVista(e: EstadoDemo, s: SolicitudDemo, l: LineaSolicitudDemo): LineaSolicitudVista {
  const p = producto(e, l.productoId)
  const lote = lotePorLinea(s, l.id)
  return {
    id: l.id, ocItemId: l.ocItemId, productoId: l.productoId, codigo: p?.codigo ?? '', descripcion: p?.descripcion ?? '—',
    registroSanitario: p?.reg?.registroSanitario, rsVence: p?.reg?.rsVence, lote: l.lote, vence: l.vence, venceTexto: l.venceTexto,
    ocPedida: l.ocPedida, ocSaldo: l.ocSaldo, ocFacturada: e.compras.find((c) => c.ocId === s.ocId)?.items.find((i) => i.ocItemId === l.ocItemId)?.facturada, comprasRecibidaAntes: l.comprasRecibidaAntes, inicial: l.inicial, cantidad: l.cantidad,
    estadoLinea: l.estadoLinea, verificacion: lote?.verificacion ?? null, posicionId: lote?.posicionId, posicionCodigo: posicion(e, lote?.posicionId)?.codigo,
    fisica: s.recepcion?.confirmado && lote ? l.cantidad : undefined,
    avisosVencimiento: s.recepcion && l.cantidad > 0 ? avisosDeLinea(e, s, l) : undefined,
    retiro: l.retiro,
    enRecepcion: lote ? enRecepcionDe(e, lote) : undefined,
  }
}

/** Unidades de una fila de la recepción que esperan en Recepción (estado Cuarentena), con su antigüedad. */
function enRecepcionDe(e: EstadoDemo, x: LoteRecepcionDemo): LineaSolicitudVista['enRecepcion'] {
  const s = e.panorama.saldos.find((y) => y.procedenciaId === x.id && y.cantidad > 0 && posicion(e, y.posicionId)?.tipoArea === 'RECEPCION')
  return s ? { posicionCodigo: posicion(e, s.posicionId)?.codigo ?? '', cantidad: s.cantidad, desde: s.desde } : undefined
}

/** Piloto F: proveedor «solo mes y año» y vida útil corta de una línea que se está recibiendo (las mismas reglas de `wms._avisos_vencimiento`). */
function avisosDeLinea(e: EstadoDemo, s: SolicitudDemo, l: LineaSolicitudDemo): AvisoVencimiento[] {
  const prov = s.contraparteRuc ? e.proveedoresVencimiento[s.contraparteRuc] : undefined
  return avisosDeVencimiento({ lote: l.lote, vence: l.vence, proveedorSoloMesAnio: !!prov?.soloMesAnio, proveedorNombre: s.contraparteNombre ?? prov?.nombre, hoy: hoyEnLima(), minimoMeses: VIDA_UTIL_MINIMA_MESES })
}

const tiposDiferencia = (s: SolicitudDemo) => tiposDeDiferencia(s.lineas, s.cambios)
const hayDiferencias = (s: SolicitudDemo) => tiposDiferencia(s).length > 0
const unidades = (s: SolicitudDemo) => s.lineas.reduce((n, l) => n + l.cantidad, 0)

/** Lo que Compras debería mostrar como recibido (lo de antes + lo físico de las solicitudes cerradas) frente a lo que muestra hoy. */
function conciliacion(e: EstadoDemo, s: SolicitudDemo) {
  if (s.estado !== 'CERRADA' || !s.ocId) return []
  const oc = e.compras.find((c) => c.ocId === s.ocId)
  const out: BloqueFisico[] = []
  const items = [...new Set(s.lineas.filter((l) => l.ocItemId && l.cantidad > 0).map((l) => l.ocItemId!))]
  for (const ocItemId of items) {
    const it = oc?.items.find((x) => x.ocItemId === ocItemId)
    if (!it) continue
    const cerradas = e.solicitudes.filter((x) => x.estado === 'CERRADA' && x.ocId === s.ocId)
    const lineas = cerradas.flatMap((x) => x.lineas.filter((l) => l.ocItemId === ocItemId && l.cantidad > 0))
    const fisicaTotal = lineas.reduce((n, l) => n + l.cantidad, 0)
    const base = Math.min(...lineas.map((l) => l.comprasRecibidaAntes ?? 0))
    const fisica = s.lineas.filter((l) => l.ocItemId === ocItemId).reduce((n, l) => n + l.cantidad, 0)
    out.push({
      ocItemId, productoId: it.productoId, descripcion: producto(e, it.productoId)?.descripcion ?? '', ocCodigo: s.ocCodigo ?? '',
      fisica, base, esperado: base + fisicaTotal, registrado: it.recibida, estado: estadoRegistroCompras(base, fisicaTotal, it.recibida),
    })
  }
  return out
}

function detalle(e: EstadoDemo, s: SolicitudDemo): SolicitudDetalle {
  const acta = actaVigente(e, s.id)
  const lineas = s.lineas.map((l) => lineaVista(e, s, l))
  const ult = s.versiones[s.versiones.length - 1]
  const r = s.recepcion
  const pendientes = r ? r.lotes.filter((x) => x.verificacion === 'PENDIENTE').length : 0
  return {
    id: s.id, numero: s.numero, tipo: s.tipo, estado: s.estado, version: ult?.version ?? 1, propietarioId: s.propietarioId,
    propietario: nombrePropietario(e, s.propietarioId), ocId: s.ocId, ocCodigo: s.ocCodigo, contraparteNombre: s.contraparteNombre,
    contraparteRuc: s.contraparteRuc, guiaNumero: s.guiaNumero, docOriginalTipo: s.docOriginalTipo, docOriginalNumero: s.docOriginalNumero,
    motivo: s.motivo, observaciones: s.observaciones, fechaPrevista: s.fechaPrevista, origenCreacion: s.origenCreacion, creadoEn: s.creadoEn,
    creadoPor: s.creadoPor, autorizadoPor: s.autorizadoPor, autorizadoEn: s.autorizadoEn, cerradaEn: s.cerradaEn, lineas,
    paso: pasoDeSolicitud({ estado: s.estado, lineasPendientes: pendientes, acta: acta ? { estado: acta.estado, firmas: acta.firmas.length } : undefined }),
    recepcion: r ? {
      id: r.id, confirmado: r.confirmado, confirmadoEn: r.confirmadoEn, facturaNumero: r.facturaNumero, temperaturaC: r.temperaturaC,
      alertaTemperatura: temperaturaFueraDeRango(r.temperaturaC), bultos: r.bultos, paletas: r.paletas, placa: r.placa, marcaVehiculo: r.marcaVehiculo,
      tipoConteo: r.tipoConteo, horaInicio: r.horaInicio, horaFin: r.horaFin, verificaciones: r.verificaciones, observaciones: r.observaciones,
      posicionCuarentenaId: r.posicionCuarentenaId, posicionCuarentenaCodigo: posicion(e, r.posicionCuarentenaId)?.codigo,
    } : undefined,
    cambios: [...s.cambios].reverse(), versiones: [...s.versiones].reverse(),
    actas: e.actas.filter((a) => a.solicitudId === s.id).map((a) => actaVista(e, a)).reverse(),
    organolepticas: e.organolepticas.filter((o) => o.solicitudId === s.id).map((o) => vistaOrganoleptica(e, o)),
    retorno: s.retorno,
    alertas: e.alertas.filter((a) => a.solicitudId === s.id).map(limpiarClave),
    expedienteId: s.expedienteId, bloqueadoPorFirmas: !!acta && acta.firmas.length > 0, conDiferencias: hayDiferencias(s), tiposDiferencia: tiposDiferencia(s),
    cantidadFisica: conciliacion(e, s), estadoInicial: ESTADO_INICIAL[s.tipo],
  }
}

const limpiarClave = (a: AlertaVista): AlertaVista => { const { clave: _c, ...resto } = a as ConClave; void _c; return resto }

function referenciaDe(s: SolicitudDemo) {
  return s.tipo === 'COMPRA_LOCAL' ? s.ocCodigo : s.tipo === 'DEVOLUCION'
    ? `${s.docOriginalTipo === 'BOLETA' ? 'Boleta' : 'Factura'} ${s.docOriginalNumero}` : s.guiaNumero ? `Guía ${s.guiaNumero}` : undefined
}

const peorRegistro = (estados: EstadoRegistroCompras[]): EstadoRegistroCompras | undefined =>
  estados.length === 0 ? undefined : estados.includes('NO_COINCIDE') ? 'NO_COINCIDE' : estados.includes('FALTA') ? 'FALTA' : 'OK'

const aprobadaEnDe = (d: { organolepticas: { decision?: string; decididoEn?: string }[] }) => d.organolepticas.filter((o) => o.decision === 'APROBADO' && o.decididoEn).map((o) => o.decididoEn!).sort().pop()

function resumen(e: EstadoDemo, s: SolicitudDemo): SolicitudResumen {
  const d = detalle(e, s)
  return {
    id: s.id, numero: s.numero, tipo: s.tipo, estado: s.estado, paso: d.paso, propietario: d.propietario, contraparte: s.contraparteNombre,
    referencia: referenciaDe(s), actaNumero: actaVigente(e, s.id)?.numero, unidades: unidades(s), productos: new Set(s.lineas.filter((l) => l.cantidad > 0).map((l) => l.productoId)).size,
    fechaPrevista: s.fechaPrevista, creadoEn: s.creadoEn, alertasAbiertas: d.alertas.filter((a) => a.estado === 'ABIERTA').length, conDiferencias: d.conDiferencias, tiposDiferencia: d.tiposDiferencia, confirmadaEn: d.recepcion?.confirmadoEn,
    cerradaEn: d.cerradaEn, aprobadaEn: aprobadaEnDe(d),
    registroCompras: peorRegistro(d.cantidadFisica.map((b) => b.estado)),
    lotes: s.lineas.filter((l) => l.cantidad > 0).map((l) => ({ productoId: l.productoId, lote: l.lote })),
    actaEnFirmas: ((a) => (a?.estado === 'BORRADOR' ? { id: a.id, numero: a.numero, generadaEn: a.generadaEn, firmas: a.firmas.map((f) => f.rol) } : undefined))(actaVigente(e, s.id)),
  }
}

// ── Núcleo ──────────────────────────────────────────────────────────────────

function asegurarLote(e: EstadoDemo, productoId: string, codigo: string, vence: string, propietarioId: string, venceTexto?: string): Lote | { error: string } {
  const ya = e.panorama.lotes.find((l) => l.productoId === productoId && l.codigo === codigo && l.propietarioId === propietarioId)
  if (ya) {
    if (ya.vence !== vence) {
      return { error: `El lote ${codigo} ya existe con otro vencimiento (${ya.vence ?? 'sin fecha'}) y aquí se declaró ${vence}. Ajusta el dato de la solicitud con su motivo; si el vencimiento registrado antes era el equivocado, Dirección Técnica lo corrige.` }
    }
    return ya
  }
  const l: Lote = { id: `lote:${e.panorama.lotes.length + 1}`, productoId, codigo, vence, venceTexto, propietarioId }
  e.panorama.lotes.push(l)
  return l
}

function foto(l: LineaSolicitudDemo) { return { cantidad: l.cantidad, lote: l.lote, vence: l.vence } }

/** Las filas de la recepción siguen a las líneas de la solicitud; un cambio las devuelve a "por verificar" y revierte su saldo de Recepción (0070). */
function sincronizarRecepcion(e: EstadoDemo, s: SolicitudDemo, actor: Actor) {
  const r = s.recepcion
  if (!r || r.confirmado) return
  for (const x of r.lotes.filter((y) => !s.lineas.some((l) => l.id === y.lineaId && l.cantidad > 0))) revertirStockLinea(e, x, 'La línea ya no llega', actor)
  r.lotes = r.lotes.filter((x) => s.lineas.some((l) => l.id === x.lineaId && l.cantidad > 0))
  for (const l of s.lineas) {
    if (l.cantidad === 0) continue
    const x = r.lotes.find((y) => y.lineaId === l.id)
    if (!x) { r.lotes.push({ id: nuevoId(), lineaId: l.id, verificacion: 'PENDIENTE', foto: foto(l) }); continue }
    const f = foto(l)
    if (f.cantidad !== x.foto.cantidad || f.lote !== x.foto.lote || f.vence !== x.foto.vence) {
      x.verificacion = 'PENDIENTE'
      revertirStockLinea(e, x, 'La solicitud cambió: se vuelve a verificar', actor)
    }
    x.foto = f
  }
}

// ── Stock en Recepción (0070) ──────────────────────────────────────────────

type ClaveSaldo = Omit<Saldo, 'cantidad' | 'desde'>
/** Suma (o resta) unidades a una celda del saldo; una entrada fija desde cuándo están ahí. */
function sumarSaldo(e: EstadoDemo, k: ClaveSaldo, delta: number, ts = ahora()) {
  const x = e.panorama.saldos.find((y) => y.posicionId === k.posicionId && y.productoId === k.productoId && y.loteId === k.loteId && y.propietarioId === k.propietarioId && y.estado === k.estado && y.procedenciaId === k.procedenciaId)
  if (x) {
    if (delta > 0) x.desde = ts
    x.cantidad += delta
    if (x.cantidad === 0) e.panorama.saldos.splice(e.panorama.saldos.indexOf(x), 1)   // una celda vacía no se muestra
  } else e.panorama.saldos.push({ posicionId: k.posicionId, productoId: k.productoId, loteId: k.loteId, propietarioId: k.propietarioId, estado: k.estado, procedenciaId: k.procedenciaId, cantidad: delta, desde: ts })
}

/** Reversa vinculada del saldo de Recepción de una fila (antes de corregirla, quitarla o anular la solicitud). */
function revertirStockLinea(e: EstadoDemo, x: LoteRecepcionDemo, motivo: string, actor: Actor) {
  if (!x.movimientoId) return
  const partidas = e.inv.ledger.filter((p) => p.movimientoId === x.movimientoId)
  const ts = ahora()
  for (const p of partidas) sumarSaldo(e, p, -p.delta, ts)
  anotar(e.inv, `rev-${x.movimientoId}`, 'REVERSA', ts, { motivo, ejecutorId: actor.id, reversaDe: x.movimientoId, tipoOriginal: 'INGRESO', referenciaTipo: 'ingreso', referenciaId: partidas[0]?.referenciaId },
    partidas.map(({ posicionId, productoId, loteId, propietarioId, estado, origen, procedenciaId, delta }) => ({ posicionId, productoId, loteId, propietarioId, estado, origen, procedenciaId, delta: -delta })))
  x.movimientoId = undefined
  x.enRecepcion = undefined
}

/** El saldo de Recepción de una fila verificada (estado Cuarentena): es la entrada del Kardex, con la fecha de la recepción física. */
function stockRecepcionLinea(e: EstadoDemo, s: SolicitudDemo, x: LoteRecepcionDemo, actor: Actor): string | null {
  if (s.tipo === 'DEVOLUCION' || !x.posicionId || x.verificacion === 'PENDIENTE' || posicion(e, x.posicionId)?.tipoArea !== 'RECEPCION') return null
  const l = s.lineas.find((y) => y.id === x.lineaId)!
  const lote = asegurarLote(e, l.productoId, l.lote, l.vence, s.propietarioId, l.venceTexto)
  if ('error' in lote) return lote.error
  if (x.movimientoId) {
    if (x.enRecepcion?.posicionId === x.posicionId && x.enRecepcion.cantidad === l.cantidad && x.enRecepcion.loteId === lote.id) return null
    revertirStockLinea(e, x, 'Cambió la posición de Recepción', actor)
  }
  const ts = ahora()
  const k: ClaveSaldo = { posicionId: x.posicionId, productoId: l.productoId, loteId: lote.id, propietarioId: s.propietarioId, estado: 'CUARENTENA', procedenciaId: x.id }
  sumarSaldo(e, k, l.cantidad, ts)
  const movId = `mov-recepcion-${nuevoId()}`
  anotar(e.inv, movId, 'INGRESO', ts, {
    motivo: `Recepción ${s.numero}`, ejecutorId: actor.id, referenciaTipo: 'ingreso', referenciaId: s.numero,
    doc: { tipoIngreso: s.tipo, contraparte: s.contraparteNombre, ruc: s.contraparteRuc, tipoDoc: s.guiaNumero ? 'GUÍA DE REMISIÓN' : s.docOriginalTipo, numeroDoc: s.guiaNumero ?? s.docOriginalNumero },
  }, [{ ...k, origen: s.tipo, delta: l.cantidad }])
  x.movimientoId = movId
  x.enRecepcion = { posicionId: x.posicionId, loteId: lote.id, cantidad: l.cantidad }
  return null
}

/** 0075: lo que la solicitud todavía no tiene en Recepción (línea nueva o corregida) entra en la posición de la llegada, ya verificado. */
function reponerRecepcion(e: EstadoDemo, s: SolicitudDemo, actor: Actor): string | null {
  const r = s.recepcion
  if (!r?.posicionRecepcionId) return null
  for (const x of r.lotes) {
    if (!x.posicionId) x.posicionId = r.posicionRecepcionId
    if (x.verificacion === 'PENDIENTE') x.verificacion = 'AJUSTADA'
    const err = stockRecepcionLinea(e, s, x, actor)
    if (err) return err
  }
  return null
}

/** 0075: tras anular un acta emitida, las filas cambiadas corrigen su saldo en Recepción; una línea quitada sale (y su organoléptica sin decidir se elimina); una nueva entra. */
function sincronizarRecepcionConfirmada(e: EstadoDemo, s: SolicitudDemo, actor: Actor) {
  const r = s.recepcion
  if (!r?.confirmado) return
  for (const x of r.lotes.filter((y) => !s.lineas.some((l) => l.id === y.lineaId && l.cantidad > 0))) {
    revertirStockLinea(e, x, 'La línea se quitó tras anular el acta', actor)
    const o = e.organolepticas.find((y) => y.ingresoLoteId === x.id && !y.decision)
    if (o) {
      e.organolepticas.splice(e.organolepticas.indexOf(o), 1)
      for (const f of e.expedientes.find((y) => y.id === s.expedienteId)?.faltantes ?? []) if (f.estado === 'ABIERTO' && f.documento.startsWith(`Acta organoléptica ${o.numero} `)) f.estado = 'RESUELTO'
      registrar(e, actor, 'acta_organoleptica_eliminada', 'actas_organolepticas', o.numero, 'La línea se quitó de la solicitud tras anular el acta de recepción')
    }
  }
  r.lotes = r.lotes.filter((x) => s.lineas.some((l) => l.id === x.lineaId && l.cantidad > 0))
  for (const l of s.lineas) {
    if (l.cantidad === 0) continue
    const x = r.lotes.find((y) => y.lineaId === l.id)
    if (!x) { r.lotes.push({ id: nuevoId(), lineaId: l.id, verificacion: 'AJUSTADA', foto: foto(l), posicionId: r.posicionRecepcionId }); continue }
    const f = foto(l)
    if (f.cantidad !== x.foto.cantidad || f.lote !== x.foto.lote || f.vence !== x.foto.vence) {
      revertirStockLinea(e, x, 'La solicitud cambió tras anular el acta', actor)
      x.verificacion = 'AJUSTADA'
      x.foto = f
    }
  }
}

/** Saldo pendiente de una línea de OC (0070): pedido − máx(recibido en Compras, cerrado en el WMS) − comprometido en solicitudes abiertas (sin contar `excepto`). */
function saldoDeItem(e: EstadoDemo, it: { ocItemId: string; pedida: number; recibida: number }, excepto?: string): number {
  const lineas = e.solicitudes.filter((x) => x.id !== excepto).flatMap((x) => x.lineas.filter((l) => l.ocItemId === it.ocItemId).map((l) => ({ estado: x.estado, cantidad: l.cantidad })))
  const recibidaWms = lineas.filter((l) => l.estado === 'CERRADA').reduce((n, l) => n + l.cantidad, 0)
  const comprometidaWms = lineas.filter((l) => l.estado !== 'CERRADA' && l.estado !== 'ANULADA').reduce((n, l) => n + l.cantidad, 0)
  return saldoPendienteOc({ pedida: it.pedida, recibidaCompras: it.recibida, recibidaWms, comprometidaWms })
}

const posicionesDeArea = (e: EstadoDemo, area: TipoArea) => e.panorama.posiciones.filter((p) => p.tipoArea === area && p.activa)
const ocupadasEn = (e: EstadoDemo, posicionId: string) => e.panorama.saldos.filter((x) => x.posicionId === posicionId).reduce((n, x) => n + x.cantidad, 0)
const esPrevista = (e: EstadoDemo, posicionId: string, excepto?: string) =>
  e.solicitudes.some((x) => x.id !== excepto && x.estado === 'EN_RECEPCION' && x.recepcion?.posicionCuarentenaId === posicionId)

/** La primera Cuarentena libre (sin stock ni otra recepción en curso que la tenga prevista). */
function cuarentenaDefecto(e: EstadoDemo, excepto?: string): string | undefined {
  return cuarentenaPorDefecto(posicionesDeArea(e, 'CUARENTENA').map((p) => ({ id: p.id, codigo: p.codigo, ocupadas: ocupadasEn(e, p.id), prevista: esPrevista(e, p.id, excepto) })))
}

/** Al emitirse el acta, lo que espera en Recepción pasa solo a la Cuarentena prevista (movimiento interno: no es una entrada del Kardex). */
function moverRecepcionACuarentena(e: EstadoDemo, s: SolicitudDemo, acta: ActaDemo, actor: Actor) {
  const r = s.recepcion!
  const destino = r.posicionCuarentenaId ?? cuarentenaDefecto(e, s.id)
  if (!destino) return
  r.posicionCuarentenaId = destino
  const ids = new Set(r.lotes.map((x) => x.id))
  const enRec = e.panorama.saldos.filter((x) => ids.has(x.procedenciaId) && x.cantidad > 0 && x.estado === 'CUARENTENA' && posicion(e, x.posicionId)?.tipoArea === 'RECEPCION')
  if (!enRec.length) return
  const ts = ahora()
  const partidas = enRec.flatMap((x) => [
    { posicionId: x.posicionId, productoId: x.productoId, loteId: x.loteId, propietarioId: x.propietarioId, estado: x.estado, origen: s.tipo, procedenciaId: x.procedenciaId, delta: -x.cantidad },
    { posicionId: destino, productoId: x.productoId, loteId: x.loteId, propietarioId: x.propietarioId, estado: x.estado, origen: s.tipo, procedenciaId: x.procedenciaId, delta: x.cantidad },
  ])
  for (const p of partidas) sumarSaldo(e, p, p.delta, ts)
  anotar(e.inv, `mov-acta-${acta.numero}-${nuevoId()}`, 'MOVIMIENTO', ts, { motivo: `Acta de recepción ${acta.numero} emitida: de Recepción a Cuarentena`, ejecutorId: actor.id, referenciaTipo: 'acta_recepcion', referenciaId: acta.numero }, partidas)
  for (const x of r.lotes) x.enRecepcion = undefined
  // La entrada del Kardex lleva el acta (en la base se lee por la procedencia del saldo).
  for (const p of e.inv.ledger) if (p.tipo === 'INGRESO' && ids.has(p.procedenciaId) && p.doc && !p.doc.actaNumero) p.doc = { ...p.doc, actaNumero: acta.numero, actaFecha: acta.firmadaEn ?? acta.generadaEn }
}

/** Anular el acta: lo que sigue en Cuarentena (estado Cuarentena) vuelve a Recepción. Si DT ya decidió un lote, no se anula. */
function devolverARecepcion(e: EstadoDemo, s: SolicitudDemo, acta: ActaDemo, actor: Actor): string | null {
  if (s.tipo === 'DEVOLUCION' || !e.inv.ledger.some((p) => p.referenciaTipo === 'acta_recepcion' && p.referenciaId === acta.numero)) return null
  if (e.organolepticas.some((o) => o.solicitudId === s.id && o.decision)) {
    return 'Dirección Técnica ya decidió un lote de este ingreso (Aprobado o Bajas/Rechazados): el acta de recepción ya no se puede anular'
  }
  const r = s.recepcion!
  const ts = ahora()
  const partidas = r.lotes.flatMap((x) => e.panorama.saldos
    .filter((y) => y.procedenciaId === x.id && y.cantidad > 0 && y.estado === 'CUARENTENA' && posicion(e, y.posicionId)?.tipoArea === 'CUARENTENA' && !!x.posicionId)
    .flatMap((y) => [
      { posicionId: y.posicionId, productoId: y.productoId, loteId: y.loteId, propietarioId: y.propietarioId, estado: y.estado, origen: s.tipo, procedenciaId: y.procedenciaId, delta: -y.cantidad },
      { posicionId: x.posicionId!, productoId: y.productoId, loteId: y.loteId, propietarioId: y.propietarioId, estado: y.estado, origen: s.tipo, procedenciaId: y.procedenciaId, delta: y.cantidad },
    ]))
  if (!partidas.length) return null
  for (const p of partidas) sumarSaldo(e, p, p.delta, ts)
  anotar(e.inv, `mov-acta-anulada-${acta.numero}`, 'MOVIMIENTO', ts, { motivo: `Acta de recepción ${acta.numero} anulada: el stock vuelve a Recepción`, ejecutorId: actor.id, referenciaTipo: 'acta_recepcion_anulada', referenciaId: acta.numero }, partidas)
  return null
}

/** Más de N horas en Recepción (falta el acta): avisa a Dirección Técnica y al Jefe de Almacén. */
function revisarStockEnRecepcion(e: EstadoDemo) {
  const plazo = e.plazoEnRecepcionHoras ?? PLAZO_EN_RECEPCION_HORAS_DEFECTO
  const ahoraIso = ahora()
  for (const x of e.panorama.saldos) {
    const pos = posicion(e, x.posicionId)
    if (x.cantidad <= 0 || pos?.tipoArea !== 'RECEPCION' || !enRecepcionVencido(x.desde, ahoraIso, plazo)) continue
    const sol = e.solicitudes.find((s) => s.recepcion?.lotes.some((y) => y.id === x.procedenciaId))
    const lote = e.panorama.lotes.find((l) => l.id === x.loteId)
    const m = `${producto(e, x.productoId)?.descripcion} (lote ${lote?.codigo}, ${x.cantidad} unidades) lleva más de ${plazo} horas en Recepción (${pos.codigo}). Falta firmar el acta de recepción para pasarlo a Cuarentena.`
    for (const d of ['direccion_tecnica', 'jefe_almacen'] as const) alertar(e, 'STOCK_EN_RECEPCION', d, m, `recepcion:${x.posicionId}:${x.loteId}:${x.procedenciaId}:${d}`, sol?.id, x.productoId, lote?.codigo)
  }
}


function snapshot(e: EstadoDemo, s: SolicitudDemo): Record<string, unknown> {
  return {
    numero: s.numero, tipo: s.tipo, propietario: nombrePropietario(e, s.propietarioId), contraparteNombre: s.contraparteNombre, contraparteRuc: s.contraparteRuc,
    ocCodigo: s.ocCodigo, guiaNumero: s.guiaNumero, docOriginalNumero: s.docOriginalNumero, motivo: s.motivo, observaciones: s.observaciones,
    lineas: s.lineas.map((l) => ({ producto: producto(e, l.productoId)?.descripcion, rs: producto(e, l.productoId)?.reg?.registroSanitario, lote: l.lote, vence: l.vence, inicial: l.inicial, cantidad: l.cantidad })),
  }
}

function nuevaVersion(e: EstadoDemo, s: SolicitudDemo, motivo: string | undefined, actor: Actor): number {
  const version = (s.versiones[s.versiones.length - 1]?.version ?? 0) + 1
  const v: VersionSolicitud = { version, motivo: motivo?.trim() || undefined, editadoPor: actor.nombre, editadoEn: ahora(), datos: snapshot(e, s) }
  s.versiones.push(v)
  return version
}

/** D-33: llega (o se autoriza) más que el saldo de la OC → se registra lo físico y se alerta; NO se resuelve solo. */
function alertarExcesoOc(e: EstadoDemo, s: SolicitudDemo) {
  if (s.tipo !== 'COMPRA_LOCAL') return
  const por = new Map<string, { pide: number; saldo: number; productoId: string }>()
  for (const l of s.lineas) {
    if (!l.ocItemId) continue
    const g = por.get(l.ocItemId) ?? { pide: 0, saldo: l.ocSaldo ?? 0, productoId: l.productoId }
    g.pide += l.cantidad
    g.saldo = Math.max(g.saldo, l.ocSaldo ?? 0)
    por.set(l.ocItemId, g)
  }
  for (const [ocItemId, g] of por) {
    if (g.pide <= g.saldo) continue
    alertar(e, 'EXCEDE_OC', 'direccion_tecnica',
      `La solicitud ${s.numero} declara ${g.pide} unidades de ${producto(e, g.productoId)?.descripcion} y el saldo de la orden ${s.ocCodigo} es ${g.saldo}: sobran ${g.pide - g.saldo}. El WMS aceptará lo que llegue físicamente, pero no lo resuelve: decídelo con Compras.`,
      `excede:${s.id}:${ocItemId}`, s.id, g.productoId)
  }
}

/** Núcleo de los cambios: una lista de operaciones, cada una con su registro campo a campo. Devuelve el número de versión. */
function aplicarCambios(e: EstadoDemo, s: SolicitudDemo, ops: CambioEntrada[], motivo: string | undefined, actor: Actor): ResultadoAccion<{ version: number }> {
  const post = s.estado !== 'BORRADOR' && s.estado !== 'ENVIADA'
  const version = (s.versiones[s.versiones.length - 1]?.version ?? 0) + 1
  const registrarCambio = (linea: LineaSolicitudDemo | undefined, campo: string, antes: string | undefined, despues: string | undefined) => {
    const p = linea ? producto(e, linea.productoId) : undefined
    s.cambios.push({
      id: nuevoId(), lineaId: linea?.id, version, campo, antes, despues, motivo: motivo?.trim() || undefined, usuario: actor.nombre, ts: ahora(),
      etiqueta: linea && p ? `${p.descripcion} · lote ${linea.lote}` : undefined,
    })
  }
  let hubo = false
  for (const op of ops) {
    if (op.op === 'LINEA') {
      const l = s.lineas.find((x) => x.id === op.lineaId)
      if (!l) return falla('La línea no pertenece a esta solicitud')
      if (op.campo === 'cantidad') {
        if (!/^\d+$/.test(op.valor.trim())) return falla('La cantidad es un entero (cero si ya no llega)')
        const nueva = Number(op.valor)
        if (nueva !== l.cantidad) {
          registrarCambio(l, 'cantidad', String(l.cantidad), String(nueva))
          l.cantidad = nueva
          if (post) l.estadoLinea = nueva === 0 ? 'RETIRADA' : 'AJUSTADA'
          if (nueva > 0) l.retiro = undefined
          hubo = true
        }
      } else if (op.campo === 'lote') {
        const nuevo = op.valor.trim()
        if (!nuevo) return falla('El lote no puede quedar vacío')
        if (l.cantidad > 0 && loteDeRelleno(nuevo)) return falla(MENSAJE_LOTE_RELLENO)
        if (nuevo !== l.lote) { registrarCambio(l, 'lote', l.lote, nuevo); l.lote = nuevo; if (post) l.estadoLinea = 'AJUSTADA'; hubo = true }
      } else if (op.campo === 'vence') {
        const f = parsearVencimiento(op.valor)
        if (!f) return falla('No entiendo esa fecha. Usa 30/06/2028 o, si el producto solo dice mes y año, 06/2028.')
        if (f.fecha !== l.vence) {
          registrarCambio(l, 'vence', l.vence, f.fecha)
          l.vence = f.fecha
          l.venceTexto = SOLO_MES_ANIO.test(f.textoOriginal) ? f.textoOriginal : undefined
          if (post) l.estadoLinea = 'AJUSTADA'
          hubo = true
        }
      } else return falla('Campo de la línea no editable')
    } else if (op.op === 'QUITAR') {
      const l = s.lineas.find((x) => x.id === op.lineaId)
      if (!l) return falla('La línea no pertenece a esta solicitud')
      const q = { motivo: op.motivo, detalle: op.detalle?.trim() || undefined, fechaEstimada: op.fechaEstimada || undefined }
      const m = validarQuitar(q)
      if (m) return falla(m.replace(/\.$/, ''))
      if (l.cantidad === 0 && l.retiro) return falla('Esa línea ya está quitada de la solicitud')
      registrarCambio(l, 'cantidad', String(l.cantidad), '0')
      registrarCambio(l, 'línea quitada', undefined, textoQuitar(q))
      l.cantidad = 0
      l.estadoLinea = 'RETIRADA'
      l.retiro = q
      hubo = true
    } else if (op.op === 'AGREGAR_LINEA') {
      const f = parsearVencimiento(op.vence)
      if (!f) return falla('No entiendo esa fecha de vencimiento')
      if (!op.lote?.trim()) return falla('Cada línea necesita su lote')
      if (loteDeRelleno(op.lote)) return falla(MENSAJE_LOTE_RELLENO)
      let prodId = op.productoId
      let oc: { ocPedida?: number; ocSaldo?: number; antes?: number } = {}
      if (s.tipo === 'COMPRA_LOCAL') {
        const co = e.compras.find((c) => c.ocId === s.ocId)
        const it = co?.items.find((x) => x.ocItemId === op.ocItemId)
        if (!it) return falla('Una línea no pertenece a esa orden de compra')
        prodId = it.productoId
        oc = { ocPedida: it.pedida, ocSaldo: saldoDeItem(e, it, s.id), antes: it.recibida }
      }
      if (!prodId) return falla('Cada línea necesita su producto')
      const nueva: LineaSolicitudDemo = {
        id: nuevoId(), ocItemId: op.ocItemId, productoId: prodId, lote: op.lote.trim(), vence: f.fecha,
        venceTexto: SOLO_MES_ANIO.test(f.textoOriginal) ? f.textoOriginal : undefined, ocPedida: oc.ocPedida, ocSaldo: oc.ocSaldo,
        comprasRecibidaAntes: oc.antes, inicial: post ? 0 : undefined, cantidad: op.cantidad, estadoLinea: post ? 'AJUSTADA' : 'ESPERADA',
      }
      s.lineas.push(nueva)
      s.cambios.push({ id: nuevoId(), lineaId: nueva.id, version, campo: 'línea agregada', despues: `lote ${nueva.lote} · ${nueva.cantidad}`, motivo: motivo?.trim() || undefined, usuario: actor.nombre, ts: ahora(), etiqueta: producto(e, prodId)?.descripcion })
      hubo = true
    } else if (op.op === 'ENCABEZADO') {
      const campos: Record<string, keyof SolicitudDemo> = {
        guia_numero: 'guiaNumero', contraparte_nombre: 'contraparteNombre', contraparte_ruc: 'contraparteRuc', motivo: 'motivo',
        observaciones: 'observaciones', fecha_prevista: 'fechaPrevista', doc_original_tipo: 'docOriginalTipo', doc_original_numero: 'docOriginalNumero',
      }
      const k = campos[op.campo]
      if (!k) return falla(`Campo de la solicitud no editable: ${op.campo}`)
      const nuevo = op.valor.trim() || undefined
      const antes = s[k] as string | undefined
      if (nuevo !== antes) {
        ;(s as unknown as Record<string, unknown>)[k] = nuevo
        registrarCambio(undefined, op.campo, antes, nuevo)
        hubo = true
      }
    }
  }
  if (!hubo) return falla('No hay nada que cambiar')
  const v = nuevaVersion(e, s, motivo, actor)
  if (post) {
    // D-34: toda diferencia entre lo anunciado y lo final avisa a Sandra y a Katia.
    const resumenCambios = s.cambios.filter((c) => c.version === version).map((c) =>
      c.campo === 'línea agregada' ? `línea agregada (${c.despues})` : `${c.etiqueta ? `${c.etiqueta}: ` : ''}${c.campo} ${c.antes ?? '—'} → ${c.despues ?? '—'}`).join('; ')
    const m = `La solicitud ${s.numero} cambió: ${resumenCambios}. Motivo: ${motivo?.trim() || 'sin motivo'}.`
    alertar(e, 'SOLICITUD_AJUSTADA', 'asistente_dt', m, `ajuste:${s.id}:${v}:asistente_dt`, s.id)
    alertar(e, 'SOLICITUD_AJUSTADA', 'direccion_tecnica', m, `ajuste:${s.id}:${v}:direccion_tecnica`, s.id)
  }
  alertarExcesoOc(e, s)
  registrar(e, actor, 'solicitud_ajustada', 'solicitudes_ingreso', s.numero, `Versión ${v}`, motivo)
  return { ok: true, version: v }
}

function generarExpedienteDemo(e: EstadoDemo, s: SolicitudDemo, acta: ActaDemo) {
  const clave = s.ocCodigo ?? acta.numero
  let exp = e.expedientes.find((x) => x.clave === clave)
  if (!exp) {
    exp = { id: nuevoId(), clave, tipo: s.ocCodigo ? 'OC' : 'ACTA', estado: 'ABIERTO', documentos: [], faltantes: [] }
    e.expedientes.push(exp)
  }
  exp.estado = 'ABIERTO'
  exp.cerradoEn = undefined
  s.expedienteId = exp.id
  const doc = (tipo: string, descripcion: string, ref: string) => {
    if (exp!.documentos.some((d) => d.referenciaId === ref)) return
    exp!.documentos.push({ id: nuevoId(), tipo, descripcion, agregadoEn: ahora(), referenciaTipo: tipo.toLowerCase(), referenciaId: ref })
    for (const f of exp!.faltantes) if (f.estado === 'ABIERTO' && f.tipo === tipo) { f.estado = 'RESUELTO'; f.resueltoEn = ahora(); f.nota = 'Documento enlazado' }
  }
  const falta = (tipo: string, documento: string, responsable: string) => exp!.faltantes.push({ id: nuevoId(), tipo, documento, responsable, estado: 'ABIERTO' })
  doc('ACTA_RECEPCION', `Acta de Recepción ${acta.numero}`, acta.id)
  doc('SOLICITUD_INGRESO', `Solicitud de Ingreso ${s.numero} (LS-FR.05.05)`, s.id)
  if (s.guiaNumero?.trim()) doc('GUIA_REMISION', `Guía ${s.guiaNumero}`, `${s.id}:${s.guiaNumero}`)
  else falta('GUIA_REMISION', `Guía de remisión (${acta.numero})`, 'Jefe de Almacén')
  if (s.tipo === 'COMPRA_LOCAL') {
    const f = s.recepcion?.facturaNumero
    if (f?.trim()) doc('FACTURA', `Factura ${f}`, `${s.id}:${f}`)
    else falta('FACTURA', `Factura del proveedor (${acta.numero})`, 'Contabilidad')
  } else if (s.tipo === 'DEVOLUCION') {
    doc('FACTURA_BOLETA_ORIGINAL', `${s.docOriginalTipo === 'BOLETA' ? 'Boleta' : 'Factura'} original ${s.docOriginalNumero}`, `${s.id}:${s.docOriginalNumero}`)
    falta('FORMULARIO_DEVOLUCION', `Formulario de devolución del transportista (${acta.numero})`, 'Jefe de Almacén')
  }
}

function revisarRS(e: EstadoDemo, s: SolicitudDemo) {
  for (const l of s.lineas) {
    const p = producto(e, l.productoId)
    if (p?.reg?.rsVence && p.reg.rsVence < e.panorama.hoy) {
      alertar(e, 'RS_VENCIDO', 'direccion_tecnica',
        `El registro sanitario de ${p.descripcion} venció el ${p.reg.rsVence.split('-').reverse().join('/')}. Confirma su vencimiento en la ficha del producto.`,
        `rs:${p.id}`, s.id, p.id)
    }
  }
}

function contenidoActa(e: EstadoDemo, s: SolicitudDemo, numero: string): ContenidoActaRecepcion {
  const r = s.recepcion!
  const porProducto = new Map<string, LineaSolicitudDemo[]>()
  for (const l of s.lineas) if (l.cantidad > 0 && r.lotes.some((x) => x.lineaId === l.id)) porProducto.set(l.productoId, [...(porProducto.get(l.productoId) ?? []), l])
  return {
    numero,
    solicitud: { numero: s.numero, version: s.versiones[s.versiones.length - 1]?.version ?? 1 },
    ingreso: {
      tipo: s.tipo, propietario: nombrePropietario(e, s.propietarioId), contraparteNombre: s.contraparteNombre, contraparteRuc: s.contraparteRuc,
      ocCodigo: s.ocCodigo, guiaNumero: s.guiaNumero, facturaNumero: r.facturaNumero, docOriginalTipo: s.docOriginalTipo,
      docOriginalNumero: s.docOriginalNumero, motivo: s.motivo, temperaturaC: r.temperaturaC, bultos: r.bultos, paletas: r.paletas,
      placa: r.placa, marcaVehiculo: r.marcaVehiculo, tipoConteo: r.tipoConteo, horaInicio: r.horaInicio, horaFin: r.horaFin,
      observaciones: r.observaciones, verificaciones: r.verificaciones,
    },
    lineas: [...porProducto.entries()].map(([productoId, ls]) => {
      const p = producto(e, productoId)
      const total = ls.reduce((n, l) => n + l.cantidad, 0)
      return {
        codigo: p?.codigo ?? '', descripcion: p?.descripcion ?? '', registroSanitario: p?.reg?.registroSanitario,
        cantidadEstablecida: total, cantidadRecibida: total,
        lotes: ls.map((l) => ({
          lote: l.lote, vence: l.vence, venceTexto: l.venceTexto, cantidad: l.cantidad, cantidadInicial: l.inicial,
          posicion: posicion(e, lotePorLinea(s, l.id)?.posicionId)?.codigo ?? '',
        })),
      }
    }).sort((a, b) => a.descripcion.localeCompare(b.descripcion, 'es')),
  }
}

function problemaParaActa(e: EstadoDemo, s: SolicitudDemo): string | null {
  const r = s.recepcion
  if (!r) return MENSAJE_SIN_RECEPCION
  const m = puedeGenerarActa({
    tipo: s.tipo, tieneDocOriginal: !!s.docOriginalTipo && !!s.docOriginalNumero?.trim(), tieneTemperatura: r.temperaturaC != null,
    lineas: s.lineas.filter((l) => l.cantidad > 0).sort((a, b) => (producto(e, a.productoId)?.descripcion ?? '').localeCompare(producto(e, b.productoId)?.descripcion ?? '', 'es') || a.lote.localeCompare(b.lote)).map((l) => {
      const x = lotePorLinea(s, l.id)
      return { descripcion: producto(e, l.productoId)?.descripcion ?? '', lote: l.lote, verificacion: x?.verificacion ?? null, tienePosicion: !!x?.posicionId }
    }),
  })
  return m ? m.replace(/\.$/, '') : null
}

/** El plan de muestreo de un lote recibido (LS-TB.02.02), con las mismas reglas que `wms.plan_muestreo`: devolución, antecedentes de calidad, lote pequeño, producto o proveedor nuevo. */
function planDeLote(e: EstadoDemo, s: SolicitudDemo, l: LineaSolicitudDemo, lotesDeEstaRecepcion: ReadonlySet<string>) {
  const tabla = tablaVigente([TABLA_LS_TB_02_02], e.panorama.hoy) ?? TABLA_LS_TB_02_02
  // D-171/D-172: nuevo = sin recepciones históricas. Historia: lotes del WMS (incluida la carga inicial de Odoo) y recepciones previas de Compras; la propia recepción no cuenta.
  const lineasOc: LineaOcCompras[] = e.compras.flatMap((oc) => oc.items.map((it) => ({ ocItemId: it.ocItemId, productoId: it.productoId, proveedorRuc: oc.proveedorRuc, proveedorNombre: oc.proveedorNombre, recibida: it.recibida })))
  const propias = new Map<string, number>(s.lineas.filter((x) => x.ocItemId).map((x) => [x.ocItemId!, x.comprasRecibidaAntes ?? 0]))
  const historiaWms = e.panorama.lotes.some((x) => x.productoId === l.productoId && !lotesDeEstaRecepcion.has(x.id))
  const productoNuevo = esProductoNuevo({ productoId: l.productoId, historiaWms, lineasOc, propias })
  const proveedorNuevo = esProveedorNuevo({
    esCompraLocal: s.tipo === 'COMPRA_LOCAL', ruc: s.contraparteRuc, nombre: s.contraparteNombre, lineasOc, propias,
    otrasCompras: e.solicitudes.filter((x) => x.id !== s.id && x.tipo === 'COMPRA_LOCAL' && x.estado === 'CERRADA').map((x) => ({ ruc: x.contraparteRuc, nombre: x.contraparteNombre })),
  })
  const antecedentesCalidad = (e.antecedentes ?? []).some((a) => a.productoId === l.productoId && antecedenteVigente(a))
  return planDeMuestreo({ unidades: l.cantidad, esDevolucion: s.tipo === 'DEVOLUCION', antecedentesCalidad, productoNuevo, proveedorNuevo }, tabla)
}

function organolepticaDe(e: EstadoDemo, s: SolicitudDemo, l: LineaSolicitudDemo, lote: LoteRecepcionDemo, numero: string, lotesDeEstaRecepcion: ReadonlySet<string>): OrganolepticaVista {
  const p = producto(e, l.productoId)!
  const plan = planDeLote(e, s, l, lotesDeEstaRecepcion)
  return {
    id: nuevoId(), numero, estado: 'BORRADOR', solicitudId: s.id, solicitudNumero: s.numero, ingresoTipo: s.tipo, ingresoLoteId: lote.id, productoId: p.id,
    productoCodigo: p.codigo, producto: p.descripcion, principioActivo: p.principioActivo, registroSanitario: p.reg?.registroSanitario,
    rsVence: p.reg?.rsVence, fabricante: p.reg?.fabricante, formaPresentacion: p.reg?.formaPresentacion ?? p.presentacion,
    lote: l.lote, vence: l.vence, venceTexto: l.venceTexto, formatoVersion: versionVigente(e.formatos.filter((f) => f.formato === 'ACTA_ORGANOLEPTICA')), propietario: nombrePropietario(e, s.propietarioId), cantidadLote: l.cantidad,
    cantidadMuestra: plan.muestra, regimenMuestreo: plan.regimen, tablaMuestreo: plan.tablaCodigo, referencia: s.ocCodigo ?? s.guiaNumero ?? s.docOriginalNumero,
    datos: { certAnalisis: null, checklist: {}, destinoSugerido: null, conclusion: null }, creadaEn: ahora(),
  }
}

/** Lo que el acta muestra además de lo guardado: de quién es el producto, cuánto sigue esperando decisión y si hay una observación vigente. */
export function vistaOrganoleptica(e: EstadoDemo, o: OrganolepticaVista): OrganolepticaVista {
  const s = e.solicitudes.find((x) => x.id === o.solicitudId)
  const dueno = e.panorama.propietarios.find((p) => p.esDuenoAlmacen)?.id
  const desde = ESTADO_INICIAL[o.ingresoTipo]
  const pendiente = e.panorama.saldos.filter((x) => x.procedenciaId === o.ingresoLoteId && x.estado === desde && x.cantidad > 0).reduce((t, x) => t + x.cantidad, 0)
  const sinMaterialEnvase = !!producto(e, o.productoId)?.reg?.sinMaterialEnvase
  const prod = producto(e, o.productoId)
  const campos = ficha(e).camposObligatorios
  const rsBloquea = ficha(e).rsBloquea
  const completo = fichaPermiteAprobar(prod?.reg, campos, rsBloquea)
  const formatoVersion = o.formatoVersion ?? 1
  // 0071: mientras no esté firmada, el acta muestra la ficha y el nombre vigentes (se completan o corrigen desde el acta); firmada, conserva lo que se firmó.
  const vigente = o.estado === 'FIRMADA' || !prod ? {} : {
    producto: prod.descripcion, registroSanitario: prod.reg?.registroSanitario, rsVence: prod.reg?.rsVence, fabricante: prod.reg?.fabricante,
    formaPresentacion: prod.reg?.formaPresentacion ?? prod.presentacion,
  }
  const doc = s ? { ocCodigo: s.ocCodigo, guiaProveedor: s.guiaNumero, proveedor: s.contraparteNombre } : {}
  return structuredClone({ ...o, ...vigente, ...doc, faltanFicha: datosFaltantes(prod?.reg, campos), formatoVersion, sinMaterialEnvase, productoCompleto: completo, rsBloquea, materialEnvaseOculto: ocultaMaterialEnvase(formatoVersion, sinMaterialEnvase), esDeCliente: !!s && s.propietarioId !== dueno, pendienteDecision: o.estado === 'FIRMADA' ? 0 : pendiente, observaciones: o.observaciones ?? [], dictamenes: o.dictamenes ?? [] })
}

export const esActaObservada = (o: OrganolepticaVista) => (o.observaciones ?? []).some(observacionVigente)

/** Todo lo que hacía «Confirmar el ingreso»: lo dispara la cuarta firma del acta (0070). */
function confirmarInterno(e: EstadoDemo, s: SolicitudDemo, acta: ActaDemo, actor: Actor): ResultadoAccion {
  const r = s.recepcion!

  // El lote se asegura recién ahora, con lo verificado en la recepción física.
  const lotes: { lote: Lote; linea: LineaSolicitudDemo; x: LoteRecepcionDemo }[] = []
  for (const x of r.lotes) {
    const l = s.lineas.find((y) => y.id === x.lineaId)!
    const lote = asegurarLote(e, l.productoId, l.lote, l.vence, s.propietarioId, l.venceTexto)
    if ('error' in lote) return falla(lote.error)
    lotes.push({ lote, linea: l, x })
  }
  const estadoInicial = ESTADO_INICIAL[s.tipo]
  // Devolución (y filas sin saldo en Recepción): el stock nace ahora, en la posición elegida al verificar.
  const directos = lotes.filter(({ x }) => !x.movimientoId)
  for (const { lote, linea, x } of directos) sumarSaldo(e, { posicionId: x.posicionId!, productoId: linea.productoId, loteId: lote.id, propietarioId: s.propietarioId, estado: estadoInicial, procedenciaId: x.id }, linea.cantidad)
  const movIngreso = `mov-ingreso-${acta.numero}`
  if (directos.length) anotar(e.inv, movIngreso, 'INGRESO', ahora(), {
    motivo: `Ingreso ${s.numero}`, ejecutorId: actor.id, referenciaTipo: 'acta_recepcion', referenciaId: acta.numero,
    doc: {
      tipoIngreso: s.tipo, contraparte: s.contraparteNombre, ruc: s.contraparteRuc,
      tipoDoc: s.guiaNumero ? 'GUÍA DE REMISIÓN' : s.docOriginalTipo, numeroDoc: s.guiaNumero ?? s.docOriginalNumero,
      actaNumero: acta.numero, actaFecha: acta.firmadaEn ?? acta.generadaEn,
    },
  }, directos.map(({ lote, linea, x }) => ({
    posicionId: x.posicionId!, productoId: linea.productoId, loteId: lote.id, propietarioId: s.propietarioId, estado: estadoInicial,
    origen: s.tipo, procedenciaId: x.id, delta: linea.cantidad,
  })))
  // Compra e ingreso de cliente: lo que esperaba en Recepción pasa solo a la Cuarentena prevista.
  moverRecepcionACuarentena(e, s, acta, actor)
  r.confirmado = true
  r.confirmadoEn = ahora()
  s.estado = 'CERRADA'
  s.cerradaEn = ahora()
  generarExpedienteDemo(e, s, acta)
  const exp = e.expedientes.find((x) => x.id === s.expedienteId)!
  for (const { linea, x } of lotes) {
    const numero = siguienteCorrelativo(e, 'O')
    const o = organolepticaDe(e, s, linea, x, numero, new Set(lotes.map((y) => y.lote.id)))
    o.actaRecepcion = acta.numero
    e.organolepticas.push(o)
    exp.faltantes.push({ id: nuevoId(), tipo: 'ACTA_ORGANOLEPTICA', documento: `Acta organoléptica ${numero} · ${o.producto} · lote ${o.lote}`, responsable: 'Dirección Técnica', estado: 'ABIERTO' })
  }
  revisarRS(e, s)
  registrar(e, actor, 'ingreso_confirmado', 'ingresos', acta.numero, estadoInicial === 'DEVOLUCIONES' ? 'El inventario nació en Devoluciones' : `Acta emitida: el stock pasó de Recepción a Cuarentena (${posicion(e, r.posicionCuarentenaId)?.codigo ?? ''})`)
  return { ok: true }
}

// ── Clase pública ───────────────────────────────────────────────────────────

export class MotorEntradas {
  ocsPendientes(): OcPendiente[] {
    const e = estadoE()
    return e.compras.map((c) => ({
      ocId: c.ocId, codigo: c.codigo, proveedorNombre: c.proveedorNombre, proveedorRuc: c.proveedorRuc, estado: c.estado, fechaEmision: c.fechaEmision, fechaEntrega: c.fechaEntrega,
      items: c.items.map((i) => {
        const lineas = e.solicitudes.flatMap((x) => x.lineas.filter((l) => l.ocItemId === i.ocItemId).map((l) => ({ estado: x.estado, cantidad: l.cantidad })))
        const recibidaWms = lineas.filter((l) => l.estado === 'CERRADA').reduce((n, l) => n + l.cantidad, 0)
        const comprometidaWms = lineas.filter((l) => l.estado !== 'CERRADA' && l.estado !== 'ANULADA').reduce((n, l) => n + l.cantidad, 0)
        return {
          ocItemId: i.ocItemId, productoId: i.productoId, codigo: producto(e, i.productoId)?.codigo ?? '', descripcion: producto(e, i.productoId)?.descripcion ?? '',
          pedida: i.pedida, recibida: i.recibida, facturada: i.facturada, recibidaWms, comprometidaWms,
          saldo: saldoPendienteOc({ pedida: i.pedida, recibidaCompras: i.recibida, recibidaWms, comprometidaWms }),
        }
      }),
    })).filter((c) => c.items.some((i) => i.saldo > 0))
  }

  /** Dónde se deja lo que llega al verificarlo: Recepción (compra e ingreso de cliente) o el Área de Devoluciones. */
  posicionesDestino(tipo: import('@/domain/entradas').TipoIngreso): PosicionDestino[] {
    const e = estadoE()
    const area: TipoArea = AREA_AL_RECIBIR[tipo]
    return posicionesDeArea(e, area).sort((a, b) => a.codigo.localeCompare(b.codigo, 'es', { numeric: true }))
      .map((p) => ({ id: p.id, codigo: p.codigo, area: area === 'DEVOLUCIONES' ? 'Devoluciones' : 'Recepción', ocupadas: ocupadasEn(e, p.id) }))
  }

  /** Las posiciones de Cuarentena para la prevista (A-6 a A-9). */
  posicionesCuarentena(): PosicionDestino[] {
    const e = estadoE()
    return posicionesDeArea(e, 'CUARENTENA').sort((a, b) => a.codigo.localeCompare(b.codigo, 'es', { numeric: true }))
      .map((p) => ({ id: p.id, codigo: p.codigo, area: 'Cuarentena', ocupadas: ocupadasEn(e, p.id), prevista: esPrevista(e, p.id) }))
  }

  elegirCuarentenaPrevista(solicitudId: string, posicionId: string, actor: Actor): ResultadoAccion {
    const e = estadoE()
    const perm = sinPermiso(actor)
    if (perm) return falla(perm)
    const s = e.solicitudes.find((x) => x.id === solicitudId)
    if (!s?.recepcion) return falla('Todavía no empezó la recepción de esta solicitud')
    if (s.tipo === 'DEVOLUCION') return falla('Una devolución no pasa por Cuarentena: se deja en el Área de Devoluciones')
    if (s.estado !== 'EN_RECEPCION' || e.actas.some((a) => a.solicitudId === s.id && a.estado === 'FIRMADA')) return falla('El acta ya se emitió: la posición de Cuarentena ya no se cambia aquí (se mueve con un movimiento interno)')
    const p = posicion(e, posicionId)
    if (p?.tipoArea !== 'CUARENTENA') return falla('Elige una posición de Cuarentena (A-6 a A-9)')
    s.recepcion.posicionCuarentenaId = p.id
    registrar(e, actor, 'cuarentena_prevista_cambiada', 'ingresos', s.numero, `Cuarentena prevista: ${p.codigo}`)
    return { ok: true }
  }

  listarSolicitudes(): SolicitudResumen[] {
    const e = estadoE()
    return [...e.solicitudes].sort((a, b) => b.creadoEn.localeCompare(a.creadoEn) || b.numero.localeCompare(a.numero)).map((s) => resumen(e, s))
  }

  obtenerSolicitud(id: string): SolicitudDetalle | null {
    const e = estadoE()
    const s = e.solicitudes.find((x) => x.id === id)
    return s ? structuredClone(detalle(e, s)) : null
  }

  crearSolicitud(entrada: EntradaSolicitud, autorizar: boolean, actor: Actor): ResultadoAccion<{ id: string; numero: string }> {
    const e = estadoE()
    const perm = sinPermisoPreparar(actor)
    if (perm) return falla(perm)
    const prop = e.panorama.propietarios.find((p) => p.id === entrada.propietarioId)
    const v = validarEntradaSolicitud(entrada, prop)
    if (!v.ok) return falla(Object.values(v.errores)[0] ?? 'Revisa los campos marcados.', v.errores as Record<string, string>)

    const oc = entrada.tipo === 'COMPRA_LOCAL' ? e.compras.find((c) => c.ocId === entrada.ocId) : undefined
    if (entrada.tipo === 'COMPRA_LOCAL' && !oc) return falla('La orden de compra no existe')
    const lineas: LineaSolicitudDemo[] = []
    const vistos = new Set<string>()
    for (const [idx, x] of entrada.lineas.entries()) {
      const r = validarLineaSolicitud(x, entrada.tipo, parsearVencimiento)
      if (!r.ok) return falla(`Línea ${idx + 1}: ${Object.values(r.errores)[0]}`, Object.fromEntries(Object.entries(r.errores).map(([k, m]) => [`${k}-${idx}`, m as string])))
      const it = oc?.items.find((i) => i.ocItemId === x.ocItemId)
      if (entrada.tipo === 'COMPRA_LOCAL' && !it) return falla('Una línea no pertenece a esa orden de compra')
      const productoId = it?.productoId ?? x.productoId!
      const clave = `${productoId}|${x.lote.trim()}`
      if (!x.quitar && vistos.has(clave)) return falla(`El lote ${x.lote.trim()} está repetido en este producto: junta sus cantidades.`)
      if (!x.quitar) vistos.add(clave)
      lineas.push({
        id: nuevoId(), ocItemId: it?.ocItemId, productoId, lote: x.lote.trim(), vence: r.vence,
        venceTexto: SOLO_MES_ANIO.test(r.venceTexto) ? r.venceTexto : undefined, cantidad: r.cantidad, estadoLinea: x.quitar ? 'RETIRADA' : 'ESPERADA',
        ocPedida: it?.pedida, ocSaldo: it ? saldoDeItem(e, it) : undefined, comprasRecibidaAntes: it?.recibida,
        retiro: x.quitar ? { motivo: x.quitar.motivo, detalle: x.quitar.detalle?.trim() || undefined, fechaEstimada: x.quitar.fechaEstimada || undefined } : undefined,
      })
    }
    const s: SolicitudDemo = {
      id: nuevoId(), numero: siguienteNumeroSolicitud(e), tipo: entrada.tipo, estado: 'BORRADOR', propietarioId: entrada.propietarioId,
      ocId: oc?.ocId, ocCodigo: oc?.codigo, contraparteNombre: entrada.contraparteNombre?.trim() || oc?.proveedorNombre,
      contraparteRuc: entrada.contraparteRuc?.trim() || oc?.proveedorRuc, guiaNumero: entrada.guiaNumero?.trim() || undefined,
      docOriginalTipo: entrada.docOriginalTipo, docOriginalNumero: entrada.docOriginalNumero?.trim() || undefined, motivo: entrada.motivo?.trim() || undefined,
      observaciones: entrada.observaciones?.trim() || undefined, fechaPrevista: entrada.fechaPrevista || undefined, origenCreacion: 'INTERNO',
      creadoEn: ahora(), creadoPor: actor.nombre, lineas, versiones: [], cambios: [],
    }
    e.solicitudes.push(s)
    revisarRS(e, s)
    alertarExcesoOc(e, s)
    nuevaVersion(e, s, 'Creada', actor)
    registrar(e, actor, 'solicitud_creada', 'solicitudes_ingreso', s.numero, `${ETIQUETA_TIPO_INGRESO[s.tipo]} para ${nombrePropietario(e, s.propietarioId)}`)
    if (autorizar) this.autorizarSolicitud(s.id, actor)
    return { ok: true, id: s.id, numero: s.numero }
  }

  autorizarSolicitud(id: string, actor: Actor): ResultadoAccion {
    const e = estadoE()
    const perm = sinPermisoPreparar(actor)
    if (perm) return falla(perm)
    const s = e.solicitudes.find((x) => x.id === id)
    if (!s) return falla('Solicitud inexistente')
    if (s.estado !== 'BORRADOR' && s.estado !== 'ENVIADA') return falla(`La solicitud ${s.numero} ya está ${s.estado === 'PROGRAMADA' ? 'programada' : s.estado.toLowerCase()}`)
    // Desde aquí lo anunciado queda fijo: la cantidad inicial no se reescribe.
    for (const l of s.lineas) l.inicial = l.cantidad
    s.estado = 'PROGRAMADA'
    s.autorizadoPor = actor.nombre
    s.autorizadoEn = ahora()
    nuevaVersion(e, s, 'Autorizada: queda programada', actor)
    registrar(e, actor, 'solicitud_autorizada', 'solicitudes_ingreso', s.numero, 'Solicitud autorizada: queda por llegar')
    return { ok: true }
  }

  ajustarSolicitud(id: string, cambios: CambioEntrada[], motivo: string | undefined, actor: Actor): ResultadoAccion<{ version: number }> {
    const e = estadoE()
    const s = e.solicitudes.find((x) => x.id === id)
    if (!s) return falla('Solicitud inexistente')
    if (s.estado === 'ANULADA') return falla(`La solicitud ${s.numero} está anulada: no se edita`)
    const vigente = actaVigente(e, id)
    if (vigente?.estado === 'FIRMADA') return falla(`El acta ${vigente.numero} ya se emitió: ni el acta ni la solicitud cambian. Para corregir, anula el acta con su motivo y luego edita la solicitud`)
    // 0075: con el acta emitida y luego anulada, la solicitud se corrige (cantidad, lote o vencimiento) antes del acta nueva.
    const post = s.estado === 'CERRADA'
    if (post) {
      if (!s.recepcion?.confirmado || !e.actas.some((a) => a.solicitudId === id && a.estado === 'ANULADA')) return falla(`La solicitud ${s.numero} ya está cerrada: no se edita`)
      if (s.tipo === 'DEVOLUCION') return falla('Una devolución con acta emitida no se corrige aquí: avisa a Dirección Técnica')
      const ids = new Set(s.recepcion.lotes.map((x) => x.id))
      if (e.organolepticas.some((o) => ids.has(o.ingresoLoteId) && o.decision)) return falla('Dirección Técnica ya decidió un lote de este ingreso: la solicitud ya no se corrige')
    }
    if (s.estado === 'BORRADOR' || s.estado === 'ENVIADA') {
      const perm = sinPermisoPreparar(actor)
      if (perm) return falla(perm)
    } else {
      if (!(puede(actor.roles, 'ejecutar') || puedePrepararSolicitud(actor.roles))) return falla('No tienes permiso para ajustar esta solicitud')
      if (!motivo?.trim()) return falla('Todo cambio de una solicitud autorizada necesita su motivo')
    }
    // 0075: si el acta en borrador ya tenía firmas, se reinician (quedan guardadas, no cuentan).
    if (vigente?.estado === 'BORRADOR' && vigente.firmas.length) {
      vigente.firmasAnteriores = [...(vigente.firmasAnteriores ?? []), ...vigente.firmas]
      registrar(e, actor, 'firmas_reiniciadas', 'actas_recepcion', vigente.numero, `Se reiniciaron ${vigente.firmas.length} firma(s): la solicitud se corrigió`, motivo)
      vigente.firmas = []
    }
    const r = aplicarCambios(e, s, cambios, motivo, actor)
    if (!r.ok) return r
    if (post) sincronizarRecepcionConfirmada(e, s, actor); else sincronizarRecepcion(e, s, actor)
    const err = reponerRecepcion(e, s, actor)
    if (err) return falla(err)
    if (vigente?.estado === 'BORRADOR') { vigente.contenido = contenidoActa(e, s, vigente.numero); vigente.hash = hashDe(vigente.contenido) }
    return r
  }

  anularSolicitud(id: string, motivo: string, actor: Actor): ResultadoAccion {
    const e = estadoE()
    const perm = sinPermisoPreparar(actor)
    if (perm) return falla(perm)
    if (!motivo.trim()) return falla('La anulación necesita un motivo')
    const s = e.solicitudes.find((x) => x.id === id)
    if (!s) return falla('Solicitud inexistente')
    if (s.estado === 'CERRADA' || s.estado === 'ANULADA') return falla(`La solicitud ${s.numero} ya está ${s.estado === 'CERRADA' ? 'cerrada' : 'anulada'}`)
    if (e.actas.some((a) => a.solicitudId === id && a.estado === 'FIRMADA')) return falla('Hay un acta firmada: anúlala primero')
    // 0070: lo que esperaba en Recepción se revierte (reversa vinculada).
    if (!s.recepcion?.confirmado) for (const x of s.recepcion?.lotes ?? []) revertirStockLinea(e, x, `Solicitud anulada: ${motivo.trim()}`, actor)
    s.estado = 'ANULADA'
    nuevaVersion(e, s, `Anulada: ${motivo.trim()}`, actor)
    registrar(e, actor, 'solicitud_anulada', 'solicitudes_ingreso', s.numero, 'Solicitud anulada', motivo)
    return { ok: true }
  }

  iniciarRecepcion(id: string, actor: Actor, cuarentenaId?: string, recepcionId?: string): ResultadoAccion {
    const e = estadoE()
    const perm = sinPermiso(actor)
    if (perm) return falla(perm)
    const s = e.solicitudes.find((x) => x.id === id)
    if (!s) return falla('Solicitud inexistente')
    if (s.estado === 'EN_RECEPCION') return cuarentenaId ? this.elegirCuarentenaPrevista(id, cuarentenaId, actor) : { ok: true }
    if (s.estado !== 'PROGRAMADA') return falla(`La solicitud ${s.numero} está ${s.estado === 'CERRADA' ? 'cerrada' : s.estado.toLowerCase()}: solo una solicitud programada ("por llegar") se empieza a recibir`)
    // 0075: se elige solo la posición de Recepción (o el Área de Devoluciones); la Cuarentena prevista la pone el sistema.
    const area = AREA_AL_RECIBIR[s.tipo]
    const rec = recepcionId ?? [...posicionesDeArea(e, area)].sort((a, b) => a.codigo.length - b.codigo.length || a.codigo.localeCompare(b.codigo))[0]?.id
    if (!rec || posicion(e, rec)?.tipoArea !== area) return falla(s.tipo === 'DEVOLUCION' ? MENSAJE_POSICION_DEVOLUCION : MENSAJE_POSICION_RECEPCION)
    let prevista: string | undefined
    if (s.tipo !== 'DEVOLUCION') {
      prevista = cuarentenaId ?? cuarentenaDefecto(e)
      if (posicion(e, prevista)?.tipoArea !== 'CUARENTENA') return falla('La posición prevista tiene que ser de Cuarentena (A-6 a A-9)')
    }
    s.recepcion = { id: nuevoId(), confirmado: false, horaInicio: ahora(), verificaciones: {}, lotes: [], posicionCuarentenaId: prevista, posicionRecepcionId: rec, ...(s.tipo === 'DEVOLUCION' ? { tipoConteo: 'TOTAL' as const } : {}) }
    s.estado = 'EN_RECEPCION'
    sincronizarRecepcion(e, s, actor)
    for (const x of s.recepcion.lotes) { x.posicionId = rec; x.verificacion = 'COINCIDE' }
    const err = reponerRecepcion(e, s, actor)
    if (err) { s.estado = 'PROGRAMADA'; s.recepcion = undefined; return falla(err) }
    registrar(e, actor, 'recepcion_iniciada', 'ingresos', s.numero, `Llegada registrada en ${posicion(e, rec)?.codigo}${prevista ? ` · Cuarentena prevista ${posicion(e, prevista)?.codigo}` : ''}`)
    return { ok: true }
  }

  verificarLinea(solicitudId: string, lineaId: string, d: DatosVerificacion, actor: Actor): ResultadoAccion<{ verificadas: number; total: number }> {
    const e = estadoE()
    const perm = sinPermiso(actor)
    if (perm) return falla(perm)
    const s = e.solicitudes.find((x) => x.id === solicitudId)
    const l = s?.lineas.find((x) => x.id === lineaId)
    if (!s || !l) return falla('Línea inexistente')
    if (s.estado !== 'EN_RECEPCION' || !s.recepcion) return falla(`La solicitud ${s.numero} no está en recepción: empieza la recepción primero`)
    if (actaVigente(e, solicitudId)?.firmas.length) return falla('El acta ya tiene firmas: para corregir algo, anúlala con motivo y emite otra')
    if (d.posicionId && posicion(e, d.posicionId)?.tipoArea !== AREA_AL_RECIBIR[s.tipo]) {
      return falla(s.tipo === 'DEVOLUCION' ? MENSAJE_POSICION_DEVOLUCION : MENSAJE_POSICION_RECEPCION)
    }

    if (!d.coincide) {
      if (!d.motivo?.trim()) return falla('Cuenta qué encontraste: el cambio de la solicitud necesita su motivo')
      const ops: CambioEntrada[] = []
      if (d.cantidad != null && d.cantidad !== l.cantidad) ops.push({ op: 'LINEA', lineaId, campo: 'cantidad', valor: String(d.cantidad) })
      if (d.lote?.trim() && d.lote.trim() !== l.lote) ops.push({ op: 'LINEA', lineaId, campo: 'lote', valor: d.lote.trim() })
      if (d.vence?.trim()) {
        const f = parsearVencimiento(d.vence)
        if (!f) return falla('No entiendo esa fecha. Usa 30/06/2028 o, si el producto solo dice mes y año, 06/2028.')
        if (f.fecha !== l.vence) ops.push({ op: 'LINEA', lineaId, campo: 'vence', valor: d.vence })
      }
      if (ops.length === 0) return falla('Indica qué encontraste distinto (cantidad, lote o vencimiento)')
      const r = aplicarCambios(e, s, ops, d.motivo, actor)
      if (!r.ok) return r
      sincronizarRecepcion(e, s, actor)
    }
    const x = lotePorLinea(s, lineaId)
    if (x) {
      // El lote se asegura antes de dejar el saldo en Recepción: un vencimiento que no cuadra se avisa aquí mismo.
      const linea = s.lineas.find((y) => y.id === x.lineaId)!
      if (s.tipo !== 'DEVOLUCION') {
        const ya = e.panorama.lotes.find((q) => q.productoId === linea.productoId && q.codigo === linea.lote && q.propietarioId === s.propietarioId)
        if (ya && ya.vence !== linea.vence) return falla(`El lote ${linea.lote} ya existe con otro vencimiento (${ya.vence ?? 'sin fecha'}) y aquí se declaró ${linea.vence}. Ajusta el dato de la solicitud con su motivo; si el vencimiento registrado antes era el equivocado, Dirección Técnica lo corrige.`)
      }
      x.verificacion = d.coincide ? 'COINCIDE' : 'AJUSTADA'
      if (d.posicionId) x.posicionId = d.posicionId
      const err = stockRecepcionLinea(e, s, x, actor)
      if (err) return falla(err)
    }
    const borrador = e.actas.find((a) => a.solicitudId === solicitudId && a.estado === 'BORRADOR')
    if (borrador && !borrador.firmas.length) { borrador.contenido = contenidoActa(e, s, borrador.numero); borrador.hash = hashDe(borrador.contenido) }
    for (const a of avisosDeLinea(e, s, l)) {
      alertar(e, a.tipo, a.tipo === 'VENCIMIENTO_VERIFICAR' ? 'jefe_almacen' : 'direccion_tecnica', a.texto, `${a.tipo === 'VENCIMIENTO_VERIFICAR' ? 'venc-verificar' : 'vida-util'}:${lineaId}`, s.id, l.productoId, l.lote)
    }
    registrar(e, actor, 'linea_verificada', 'solicitud_ingreso_lineas', s.numero, d.coincide ? 'Coincide con lo esperado' : 'Diferencia: se actualizó la solicitud', d.motivo)
    const lotes = s.recepcion.lotes
    return { ok: true, verificadas: lotes.filter((y) => y.verificacion !== 'PENDIENTE').length, total: lotes.length }
  }

  editarRecepcion(solicitudId: string, d: DatosEdicionRecepcion, actor: Actor): ResultadoAccion {
    const e = estadoE()
    const perm = sinPermiso(actor)
    if (perm) return falla(perm)
    const s = e.solicitudes.find((x) => x.id === solicitudId)
    const r = s?.recepcion
    if (!s || !r) return falla('Todavía no empezó la recepción de esta solicitud')
    if (actaVigente(e, solicitudId)?.firmas.length) return falla('El acta ya tiene firmas: para corregir algo, anúlala con motivo y emite otra')
    if (d.temperaturaC !== undefined) r.temperaturaC = d.temperaturaC ?? undefined
    if (d.bultos !== undefined) r.bultos = d.bultos ?? undefined
    if (d.paletas !== undefined) r.paletas = d.paletas ?? undefined
    if (d.placa !== undefined) r.placa = d.placa.trim() || undefined
    if (d.marcaVehiculo !== undefined) r.marcaVehiculo = d.marcaVehiculo.trim() || undefined
    if (d.tipoConteo !== undefined) r.tipoConteo = s?.tipo === 'DEVOLUCION' ? 'TOTAL' : d.tipoConteo || undefined   // una devolución se cuenta siempre al 100 %
    if (d.horaInicio !== undefined) r.horaInicio = d.horaInicio || undefined
    if (d.horaFin !== undefined) r.horaFin = d.horaFin || undefined
    if (d.verificaciones !== undefined) r.verificaciones = d.verificaciones
    if (d.observaciones !== undefined) r.observaciones = d.observaciones.trim() || undefined
    if (d.facturaNumero !== undefined) r.facturaNumero = d.facturaNumero.trim() || undefined
    if (temperaturaFueraDeRango(r.temperaturaC)) alertar(e, 'TEMPERATURA', 'direccion_tecnica', mensajeTemperatura(r.temperaturaC!), `temp:${r.id}`, s.id)
    registrar(e, actor, 'ingreso_editado', 'ingresos', s.numero, 'Datos de la recepción actualizados')
    return { ok: true }
  }

  generarActa(solicitudId: string, actor: Actor): ResultadoAccion<{ actaId: string }> {
    const e = estadoE()
    const perm = sinPermiso(actor)
    if (perm) return falla(perm)
    const s = e.solicitudes.find((x) => x.id === solicitudId)
    if (!s) return falla('No encontramos esa solicitud. Vuelve a la lista de entradas y ábrela desde ahí.')
    const motivo = problemaParaActa(e, s)
    if (motivo) return falla(motivo)
    const vigente = actaVigente(e, solicitudId)
    if (vigente) {
      if (vigente.estado === 'FIRMADA') return falla(`Esta solicitud ya tiene su acta firmada (${vigente.numero})`)
      if (vigente.firmas.length > 0) return falla(`El acta ${vigente.numero} ya tiene firmas: para corregir algo, anúlala con motivo y emite otra`)
      vigente.contenido = contenidoActa(e, s, vigente.numero)
      vigente.hash = hashDe(vigente.contenido)
      return { ok: true, actaId: vigente.id }
    }
    const numero = siguienteCorrelativo(e, 'I')
    const contenido = contenidoActa(e, s, numero)
    const acta: ActaDemo = { id: nuevoId(), solicitudId, numero, estado: 'BORRADOR', hash: hashDe(contenido), generadaEn: ahora(), contenido, firmas: [] }
    e.actas.push(acta)
    registrar(e, actor, 'acta_recepcion_generada', 'actas_recepcion', numero, 'Acta de Recepción generada desde la solicitud')
    return { ok: true, actaId: acta.id }
  }

  /** 0081/0082: corrección de fecha y hora de un acta firmada, solo DT (las mismas reglas que `wms.ajustar_fecha_acta`). */
  ajustarFechaActa(tipo: ActaTipoAjuste, actaId: string, campo: CampoAjuste, valor: string, motivo: string, actor: Actor): ResultadoAccion {
    const e = estadoE()
    if (!CAMPOS_POR_ACTA[tipo]?.includes(campo)) return falla('Ese dato no se corrige en esta acta')
    if (!camposQuePuedeCorregir(tipo, actor.roles).includes(campo)) return falla('Solo Dirección Técnica cambia la fecha y hora de las actas')
    const v = validarAjusteFecha(valor, motivo)
    if (v) return falla(v)
    const nuevo = (anterior: string | undefined, lista: { ajustesFecha?: AjusteFechaVista[] }, desde?: string) => {
      const previo = vigentes(lista.ajustesFecha, desde ? { [campo]: desde } : {})[campo]
      lista.ajustesFecha = [...(lista.ajustesFecha ?? []), { campo, valor: new Date(valor).toISOString(), anterior: previo?.valor ?? anterior, motivo: motivo.trim(), por: actor.nombre, creadoEn: ahora() }]
    }
    if (tipo === 'RECEPCION') {
      const a = e.actas.find((x) => x.id === actaId)
      if (!a) return falla('No encontramos esa acta')
      if (a.estado === 'ANULADA') return falla('El acta está anulada: no se corrige')
      if (campo.startsWith('FIRMA_')) {
        const f = a.firmas.find((x) => x.rol === campo.slice('FIRMA_'.length))
        if (!f) return falla('Esa firma todavía no está en el acta')
        nuevo(f.firmadoEn, a, f.firmadoEn)
      } else nuevo(campo === 'FECHA_ACTA' ? a.firmadaEn ?? a.generadaEn : campo === 'HORA_INICIO' ? a.contenido?.ingreso?.horaInicio : a.contenido?.ingreso?.horaFin, a)
      registrar(e, actor, 'ajuste_fecha_acta', 'actas_recepcion', a.numero, `${ETIQUETA_CAMPO_AJUSTE[campo]}: ${motivo.trim()}`)
      return { ok: true }
    }
    const o = e.organolepticas.find((x) => x.id === actaId)
    if (!o) return falla('No encontramos esa acta')
    if (o.estado !== 'FIRMADA' || !o.decididoEn) return falla('El acta todavía no está firmada por Dirección Técnica')
    nuevo(o.decididoEn, o)
    registrar(e, actor, 'ajuste_fecha_acta', 'actas_organolepticas', o.numero, `${ETIQUETA_CAMPO_AJUSTE[campo]}: ${motivo.trim()}`)
    return { ok: true }
  }

  firmarActa(actaId: string, firma: FirmaEntrada, actor: Actor): ResultadoAccion<{ completa: boolean }> {
    const e = estadoE()
    const a = e.actas.find((x) => x.id === actaId)
    if (!a) return falla('Acta inexistente')
    if (a.estado !== 'BORRADOR') return falla(`El acta ${a.numero} ya no admite firmas (${a.estado.toLowerCase()})`)
    if (!ROLES_FIRMA.includes(firma.rol)) return falla('Rol de firma inválido')
    if (!puedeFirmarComo(actor.roles, firma.rol)) {
      return falla(firma.rol === 'JEFE_ALMACEN' ? 'Solo el Jefe de Almacén firma como Jefe de Almacén'
        : firma.rol === 'DIRECCION_TECNICA' ? 'Solo Dirección Técnica firma como Dirección Técnica'
        : firma.rol === 'RESPONSABLE_CONTEO' ? 'Solo el personal de almacén firma como responsable de conteo'
        : 'Solo el personal de almacén registra la firma del transportista')
    }
    const orden = verificarOrdenDeFirma(firma.rol, a.firmas.map((f) => f.rol))
    if (!orden.ok) return falla(orden.mensaje)
    if (firma.rol === 'TRANSPORTISTA') {
      const v = validarTransportista({ nombre: firma.nombre ?? '', dni: firma.dni ?? '', placa: firma.placa ?? '', imagen: firma.imagen ?? '' })
      if (!v.ok) return falla(Object.values(v.errores)[0] ?? 'Revisa los datos del transportista', v.errores as Record<string, string>)
      // La imagen se guarda aparte (en la demo, en la memoria del servidor) y la firma lleva su referencia y su huella.
      const png = procesarFirmaPng(firma.imagen)
      if ('error' in png) return falla(png.error, { imagen: png.error })
      archivosEnMemoria.set(png.ref, png.bytes)
      a.firmas.push({ rol: 'TRANSPORTISTA', nombre: firma.nombre!.trim(), dni: firma.dni!.trim(), placa: firma.placa!.trim(), imagenRef: png.ref, imagenHash: png.hash, capturadoPor: actor.nombre, firmadoEn: ahora(), hash: a.hash })
    } else {
      // 0073: queda la firma guardada de QUIEN TIENE LA SESIÓN (su referencia y su huella), con su usuario, la hora y la huella del acta
      a.firmas.push({ rol: firma.rol, nombre: firma.rol === 'DIRECCION_TECNICA' ? nombreFirmaDt(actor.nombre, actor.roles) : actor.nombre, capturadoPor: actor.nombre, firmadoEn: ahora(), hash: a.hash, ...firmaParaActa(e, actor) })
    }
    if (firma.rol === 'RESPONSABLE_CONTEO') for (const f of alFirmarConteo) f(e, a.solicitudId, actor)
    const completa = ROLES_FIRMA.every((r) => a.firmas.some((f) => f.rol === r))
    registrar(e, actor, 'acta_recepcion_firmada', 'actas_recepcion', a.numero, `Firma: ${ETIQUETA_ROL_FIRMA[firma.rol]}${completa ? ' (acta completa)' : ''}`)
    if (completa) {
      // Con la cuarta firma el acta se emite: el ingreso se confirma solo y el stock pasa de Recepción a la Cuarentena prevista (0070).
      a.estado = 'FIRMADA'; a.firmadaEn = ahora()
      const s = e.solicitudes.find((x) => x.id === a.solicitudId)!
      if (!s.recepcion?.confirmado) {
        const r = confirmarInterno(e, s, a, actor)
        if (!r.ok) { a.estado = 'BORRADOR'; a.firmadaEn = undefined; a.firmas.pop(); return r }
      } else {
        moverRecepcionACuarentena(e, s, a, actor)
        // 0075: acta nueva tras anular: las organolépticas sin decidir se ponen al día (lote, vencimiento, cantidad y muestra).
        const ids = new Set(s.recepcion.lotes.map((x) => x.id))
        for (const o of e.organolepticas.filter((y) => ids.has(y.ingresoLoteId) && !y.decision)) {
          const x = s.recepcion.lotes.find((y) => y.id === o.ingresoLoteId)!
          const l = s.lineas.find((y) => y.id === x.lineaId)!
          const plan = planDeLote(e, s, l, new Set(e.panorama.lotes.filter((q) => q.propietarioId === s.propietarioId && s.lineas.some((y) => y.productoId === q.productoId && y.lote === q.codigo)).map((q) => q.id)))
          Object.assign(o, { lote: l.lote, vence: l.vence, venceTexto: l.venceTexto, cantidadLote: l.cantidad, cantidadMuestra: plan.muestra, regimenMuestreo: plan.regimen, tablaMuestreo: plan.tablaCodigo })
        }
        const exp = e.expedientes.find((y) => y.id === s.expedienteId)
        for (const x of s.recepcion.lotes.filter((y) => !e.organolepticas.some((o) => o.ingresoLoteId === y.id))) {
          const l = s.lineas.find((y) => y.id === x.lineaId)!
          const numero = siguienteCorrelativo(e, 'O')
          const o = organolepticaDe(e, s, l, x, numero, new Set(s.recepcion.lotes.map((y) => y.enRecepcion?.loteId).filter((v): v is string => !!v)))
          o.actaRecepcion = a.numero
          e.organolepticas.push(o)
          exp?.faltantes.push({ id: nuevoId(), tipo: 'ACTA_ORGANOLEPTICA', documento: `Acta organoléptica ${numero} · ${o.producto} · lote ${o.lote}`, responsable: 'Dirección Técnica', estado: 'ABIERTO' })
        }
      }
    }
    return { ok: true, completa }
  }

  anularActa(actaId: string, motivo: string, actor: Actor): ResultadoAccion {
    const e = estadoE()
    if (!actor.roles.some((r) => r === 'jefe_almacen' || r === 'direccion_tecnica')) {
      return falla('Solo el Jefe de Almacén o Dirección Técnica anulan un acta')
    }
    if (!motivo.trim()) return falla('La anulación necesita un motivo')
    const a = e.actas.find((x) => x.id === actaId)
    if (!a) return falla('Acta inexistente')
    if (a.estado === 'ANULADA') return falla('El acta ya está anulada')
    if (a.estado === 'BORRADOR') return falla('Un borrador no se anula: se corrige o se vuelve a generar')
    const s = e.solicitudes.find((x) => x.id === a.solicitudId)!
    const err = devolverARecepcion(e, s, a, actor)
    if (err) return falla(err)
    a.estado = 'ANULADA'
    a.anuladaEn = ahora()
    a.motivoAnulacion = motivo.trim()
    registrar(e, actor, 'acta_recepcion_anulada', 'actas_recepcion', a.numero, 'Acta anulada (su número no se reutiliza)', motivo)
    return { ok: true }
  }

  reemitirActa(actaId: string, actor: Actor): ResultadoAccion<{ actaId: string }> {
    const e = estadoE()
    const perm = sinPermiso(actor)
    if (perm) return falla(perm)
    const a = e.actas.find((x) => x.id === actaId)
    if (!a || a.estado !== 'ANULADA') return falla('Solo se reemite un acta anulada')
    if (e.actas.some((x) => x.reemplazaA === actaId)) return falla('Esa acta ya fue reemitida')
    const s = e.solicitudes.find((x) => x.id === a.solicitudId)!
    const numero = siguienteCorrelativo(e, 'I')
    const contenido = contenidoActa(e, s, numero)
    const nueva: ActaDemo = { id: nuevoId(), solicitudId: s.id, numero, estado: 'BORRADOR', hash: hashDe(contenido), generadaEn: ahora(), contenido, firmas: [], reemplazaA: a.id }
    e.actas.push(nueva)
    const exp = e.expedientes.find((x) => x.id === s.expedienteId)
    if (exp) exp.documentos.push({ id: nuevoId(), tipo: 'ACTA_RECEPCION', descripcion: `Acta de Recepción ${numero} (reemplaza a ${a.numero})`, agregadoEn: ahora(), referenciaTipo: 'acta_recepcion', referenciaId: nueva.id })
    registrar(e, actor, 'acta_recepcion_reemitida', 'actas_recepcion', numero, `Reemplaza al acta ${a.numero}`)
    return { ok: true, actaId: nueva.id }
  }

  /** Queda por compatibilidad (actas firmadas antes de la 0070): hoy el ingreso se confirma solo con la cuarta firma del acta. */
  confirmarIngreso(solicitudId: string, actor: Actor): ResultadoAccion {
    const e = estadoE()
    const perm = sinPermiso(actor)
    if (perm) return falla(perm)
    const s = e.solicitudes.find((x) => x.id === solicitudId)
    if (!s) return falla('No encontramos esa solicitud. Vuelve a la lista de entradas y ábrela desde ahí.')
    if (s.recepcion?.confirmado) return falla('Este ingreso ya está confirmado')
    const problema = problemaParaActa(e, s)
    if (problema) return falla(problema)
    const acta = e.actas.find((a) => a.solicitudId === solicitudId && a.estado === 'FIRMADA')
    if (!acta) return falla('Para confirmar el ingreso, el acta de recepción tiene que estar firmada por las cuatro partes')
    return confirmarInterno(e, s, acta, actor)
  }

  // ── Piloto F: proveedor «solo mes y año», corrección auditada de la fecha de un lote y versiones de formatos ──────────────

  proveedoresVencimiento(): { ruc: string; nombre: string; soloMesAnio: boolean }[] {
    const e = estadoE()
    const m = new Map<string, { ruc: string; nombre: string; soloMesAnio: boolean }>()
    for (const oc of e.compras) if (oc.proveedorRuc) m.set(oc.proveedorRuc, { ruc: oc.proveedorRuc, nombre: oc.proveedorNombre ?? oc.proveedorRuc, soloMesAnio: false })
    for (const p of Object.values(e.proveedoresVencimiento)) m.set(p.ruc, { ruc: p.ruc, nombre: p.nombre ?? m.get(p.ruc)?.nombre ?? p.ruc, soloMesAnio: p.soloMesAnio })
    return [...m.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
  }

  marcarProveedorVencimiento(ruc: string, nombre: string | undefined, soloMesAnio: boolean, motivo: string, actor: Actor): ResultadoAccion {
    const e = estadoE()
    if (!actor.roles.some((r) => r === 'direccion_tecnica' || r === 'asistente_dt' || r === 'admin_wms')) return falla('Solo Dirección Técnica, su asistente y el Administrador marcan a un proveedor')
    if (!/^\d{11}$/.test(ruc)) return falla('El RUC tiene 11 dígitos')
    if (!motivo.trim()) return falla('Cuéntanos por qué cambia: el motivo es obligatorio', { motivo: 'Cuéntanos por qué cambia: el motivo es obligatorio.' })
    const antes = !!e.proveedoresVencimiento[ruc]?.soloMesAnio
    e.proveedoresVencimiento[ruc] = { ruc, nombre: nombre?.trim() || e.proveedoresVencimiento[ruc]?.nombre, soloMesAnio }
    registrar(e, actor, 'proveedor_vencimiento_marcado', 'proveedores_config', ruc, `Vencimiento solo mes y año: ${antes ? 'sí' : 'no'} → ${soloMesAnio ? 'sí' : 'no'}`, motivo.trim())
    return { ok: true }
  }

  corregirVencimientoLote(loteId: string, fecha: string, motivo: string, actor: Actor): ResultadoAccion {
    const e = estadoE()
    if (!actor.roles.some((r) => (ROLES_CORRIGEN_VENCIMIENTO as readonly string[]).includes(r))) return falla('Solo el Jefe de Almacén (o su reemplazo) y Dirección Técnica corrigen el vencimiento de un lote registrado')
    const v = validarCorreccionVencimiento(fecha, motivo)
    if (!v.ok) return falla(Object.values(v.errores)[0]!, v.errores as Record<string, string>)
    const f = parsearVencimiento(fecha)
    if (!f) return falla('No entiendo esa fecha. Usa 30/06/2028 o, si el producto solo dice mes y año, 06/2028.', { fecha: 'No entiendo esa fecha. Usa 30/06/2028.' })
    const lote = e.panorama.lotes.find((l) => l.id === loteId)
    if (!lote) return falla('Lote inexistente')
    if (lote.vence === f.fecha) return falla('Esa ya es la fecha del lote: no hay nada que corregir', { fecha: 'Esa ya es la fecha del lote.' })
    e.cambiosVencimiento.push({ id: nuevoId(), loteId, antes: lote.vence, despues: f.fecha, motivo: motivo.trim(), usuario: actor.nombre, ts: ahora() })
    lote.vence = f.fecha
    lote.venceTexto = undefined
    registrar(e, actor, 'lote_vencimiento_corregido', 'lotes', lote.codigo, `Vencimiento corregido a ${f.fecha}`, motivo.trim())
    return { ok: true }
  }

  historialVencimientoLote(loteId: string): CambioVencimientoLote[] {
    return estadoE().cambiosVencimiento.filter((c) => c.loteId === loteId).sort((a, b) => b.ts.localeCompare(a.ts)).map((c) => ({ ...c }))
  }

  versionesFormato(formato: FormatoControlado): VersionFormatoVista[] {
    return estadoE().formatos.filter((f) => f.formato === formato).map((f) => ({ ...f }))
  }

  aprobarVersionFormato(formato: FormatoControlado, version: number, actor: Actor): ResultadoAccion {
    const e = estadoE()
    if (!actor.roles.includes('direccion_tecnica')) return falla('Solo Dirección Técnica aprueba una versión de un formato controlado')
    const f = e.formatos.find((x) => x.formato === formato && x.version === version)
    if (!f) return falla('Esa versión del formato no existe')
    if (f.estado === 'APROBADA') return falla('Esa versión ya está aprobada')
    f.estado = 'APROBADA'; f.aprobadaPor = actor.nombre; f.aprobadaEn = ahora()
    registrar(e, actor, 'formato_version_aprobada', 'formatos_versiones', `${formato}:${version}`, f.resumen)
    return { ok: true }
  }

  // ── Calidad ───────────────────────────────────────────────────────────────

  obtenerOrganoleptica(id: string): OrganolepticaVista | null {
    const e = estadoE()
    const o = e.organolepticas.find((x) => x.id === id)
    return o ? vistaOrganoleptica(e, o) : null
  }

  guardarOrganoleptica(id: string, d: DatosOrganolepticaGuardar, enviar: boolean, actor: Actor): ResultadoAccion {
    const e = estadoE()
    if (!actor.roles.some((r) => r === 'asistente_dt' || r === 'direccion_tecnica' || r === 'admin_wms')) return falla('Solo Dirección Técnica, su asistente y el Administrador llenan el acta organoléptica')
    const o = e.organolepticas.find((x) => x.id === id)
    if (!o) return falla('Acta inexistente')
    if (o.estado === 'FIRMADA') return falla('El acta ya está firmada')
    if (d.certAnalisis !== undefined) o.datos.certAnalisis = d.certAnalisis
    if (d.checklist !== undefined) o.datos.checklist = d.checklist
    if (d.observacion !== undefined) o.datos.observacion = d.observacion.trim() || undefined
    if (d.destinoSugerido !== undefined) o.datos.destinoSugerido = d.destinoSugerido
    if (d.conclusion !== undefined) o.datos.conclusion = d.conclusion
    if (d.guiaDam !== undefined) o.guiaDam = d.guiaDam.trim() || undefined
    if (enviar) {
      const f = faltantesParaEnviar(o.datos)
      if (f.length) return falla(`Para dejarla lista para la firma de DT: ${f[0]}`)
      o.estado = 'PENDIENTE_DT'
    }
    registrar(e, actor, 'acta_organoleptica_guardada', 'actas_organolepticas', o.numero, enviar ? 'Lista para firma de DT' : 'Borrador guardado')
    return { ok: true }
  }

  decidirOrganoleptica(id: string, decision: Decision, observacion: string | undefined, actor: Actor): ResultadoAccion {
    const e = estadoE()
    if (!actor.roles.includes('direccion_tecnica')) return falla('Solo Dirección Técnica decide Aprobado o Bajas/Rechazados')
    const o = e.organolepticas.find((x) => x.id === id)
    if (!o) return falla('Acta inexistente')
    if (o.estado === 'FIRMADA') return falla('El acta ya está firmada')
    if (o.estado !== 'PENDIENTE_DT') return falla('El acta todavía no está completa: falta que la envíen a Dirección Técnica')
    if (vistaOrganoleptica(e, o).esDeCliente) return falla('Este producto es de un cliente de almacenamiento: lo libera el DT del cliente, no Dirección Técnica de Logissa. Registra su dictamen y confirma el cambio de estado.')
    const p = producto(e, o.productoId)
    const v = validarDecision(decision, o.datos.conclusion, ficha(e).rsBloquea ? p?.reg?.rsVence : undefined, e.panorama.hoy, !ficha(e).rsBloquea || (p?.reg?.estadoValidacion !== 'PENDIENTE' && p?.reg?.estadoValidacion !== 'OBSERVADO'), fichaPermiteAprobar(p?.reg, ficha(e).camposObligatorios, ficha(e).rsBloquea))
    if (!v.ok) return falla(v.mensaje)
    // Solo las unidades de ESTA entrega que siguen esperando su decisión (la aprobación no se hereda).
    const desde = ESTADO_INICIAL[o.ingresoTipo]
    const saldos = e.panorama.saldos.filter((s) => s.procedenciaId === o.ingresoLoteId && s.estado === desde && s.cantidad > 0)
    if (saldos.length === 0) return falla('Estas unidades ya no están esperando decisión: no hay nada que decidir')
    const movEstado = `mov-estado-${o.numero}`
    anotar(e.inv, movEstado, 'CAMBIO_ESTADO', ahora(), { motivo: `Decisión del acta organoléptica ${o.numero}`, ejecutorId: actor.id, referenciaTipo: 'acta_organoleptica', referenciaId: o.numero, sustentoTipo: 'ACTA', sustentoId: o.numero },
      saldos.flatMap((s) => [
        { posicionId: s.posicionId, productoId: s.productoId, loteId: s.loteId, propietarioId: s.propietarioId, estado: desde, origen: o.ingresoTipo, procedenciaId: s.procedenciaId, delta: -s.cantidad },
        { posicionId: s.posicionId, productoId: s.productoId, loteId: s.loteId, propietarioId: s.propietarioId, estado: decision, origen: o.ingresoTipo, procedenciaId: s.procedenciaId, delta: s.cantidad },
      ]))
    for (const s of saldos) s.estado = decision
    for (const ob of o.observaciones ?? []) if (observacionVigente(ob)) { ob.cerradaEn = ahora(); ob.cerradaPor = actor.nombre; ob.nota = `Disposición final: ${decision === 'APROBADO' ? 'Aprobado' : 'Bajas/Rechazados'}` }
    // 0071: se congela el nombre y la ficha vigentes al firmar (pudieron completarse o corregirse desde el acta)
    if (p) Object.assign(o, { producto: p.descripcion, registroSanitario: p.reg?.registroSanitario, rsVence: p.reg?.rsVence, fabricante: p.reg?.fabricante, formaPresentacion: p.reg?.formaPresentacion ?? p.presentacion })
    o.estado = 'FIRMADA'
    o.decision = decision
    o.decididoPor = nombreFirmaDt(actor.nombre, actor.roles)
    o.decididoEn = ahora()
    o.observacionDt = observacion?.trim() || undefined
    o.hash = hashDe({ ...o, hash: undefined })
    if (decision === 'APROBADO') { e.aprobadoEn[o.ingresoLoteId] = ahora(); crearTareaTraslado(e, o, actor) }   // 0073: «Mover a su ubicación definitiva»
    Object.assign(o, { firmaDt: firmaParaActa(e, actor) })
    const s = e.solicitudes.find((x) => x.id === o.solicitudId)
    const exp = e.expedientes.find((x) => x.id === s?.expedienteId)
    if (exp) {
      exp.documentos.push({ id: nuevoId(), tipo: 'ACTA_ORGANOLEPTICA', descripcion: `Acta organoléptica ${o.numero}`, agregadoEn: ahora(), referenciaTipo: 'acta_organoleptica', referenciaId: o.id })
      for (const f of exp.faltantes) if (f.estado === 'ABIERTO' && f.tipo === 'ACTA_ORGANOLEPTICA' && f.documento.startsWith(`Acta organoléptica ${o.numero}`)) { f.estado = 'RESUELTO'; f.resueltoEn = ahora(); f.nota = 'Acta firmada' }
    }
    registrar(e, actor, 'acta_organoleptica_firmada', 'actas_organolepticas', o.numero, `Decisión: ${ETIQUETA_DECISION[decision]}`, observacion)
    return { ok: true }
  }

  /** 0071: Katia firma eligiendo el destino (puede cambiar el que propuso Sandra). La decisión la aplica `decidirOrganoleptica`. */
  firmarOrganoleptica(id: string, destino: DestinoSugerido, observacion: string | undefined, actor: Actor): ResultadoAccion {
    const e = estadoE()
    if (!actor.roles.includes('direccion_tecnica')) return falla('Solo Dirección Técnica firma el acta organoléptica')
    if (!['APROBADO', 'DEVOLUCION', 'BAJA'].includes(destino)) return falla('Elige el destino: Aprobado, Devolución o Baja')
    const o = e.organolepticas.find((x) => x.id === id)
    if (!o) return falla('Acta inexistente')
    if (o.estado === 'FIRMADA') return falla('El acta ya está firmada')
    if (o.estado !== 'PENDIENTE_DT') return falla('El acta todavía no está lista para la firma de DT')
    const r = this.decidirOrganoleptica(id, destino === 'APROBADO' ? 'APROBADO' : 'BAJAS_RECHAZADOS', observacion, actor)
    if (!r.ok) return r
    o.destinoFinal = destino
    o.hash = hashDe({ ...o, hash: undefined })
    if (o.datos.destinoSugerido !== destino) registrar(e, actor, 'acta_organoleptica_destino_cambiado', 'actas_organolepticas', o.numero, `Destino: ${o.datos.destinoSugerido ?? '—'} → ${destino}`, observacion)
    return { ok: true }
  }

  colaDireccionTecnica(): ColaDT {
    const e = estadoE()
    const alertas = this.listarAlertas()
    return {
      organolepticas: e.organolepticas.filter((o) => o.estado === 'PENDIENTE_DT').map((o) => vistaOrganoleptica(e, o)),
      borradores: e.organolepticas.filter((o) => o.estado === 'BORRADOR').map((o) => vistaOrganoleptica(e, o)),
      decididas: e.organolepticas.filter((o) => o.estado === 'FIRMADA').sort((a, b) => (b.decididoEn ?? '').localeCompare(a.decididoEn ?? '')).slice(0, 10).map((o) => vistaOrganoleptica(e, o)),
      alertas: alertas.filter((a) => a.estado === 'ABIERTA' && a.destinatario === 'direccion_tecnica'),
    }
  }

  // ── Alertas ───────────────────────────────────────────────────────────────

  listarAlertas(): AlertaVista[] {
    const e = estadoE()
    revisarRegistroCompras(e)
    revisarPorTrasladar(e)
    revisarStockEnRecepcion(e)
    revisarVencimientos(e)
    revisarMovimientosSinVerificar(e)
    return structuredClone(e.alertas).map(limpiarClave)
  }

  contarAlertasAbiertas(): { direccion_tecnica: number; jefe_almacen: number; asistente_dt: number; jefe_transporte: number } {
    const e = estadoE()
    const abiertas = e.alertas.filter((a) => a.estado === 'ABIERTA')
    const n = (d: DestinatarioAlerta) => abiertas.filter((a) => a.destinatario === d).length
    return { direccion_tecnica: n('direccion_tecnica'), jefe_almacen: n('jefe_almacen'), asistente_dt: n('asistente_dt'), jefe_transporte: n('jefe_transporte') }
  }

  atenderAlerta(id: string, nota: string | undefined, actor: Actor): ResultadoAccion {
    const e = estadoE()
    const a = e.alertas.find((x) => x.id === id)
    if (!a) return falla('Alerta inexistente')
    if (!puedeAtenderAlerta(actor.roles, a.destinatario)) {
      return falla(`Esta alerta la atiende ${a.destinatario === 'jefe_almacen' ? 'el Jefe de Almacén' : a.destinatario === 'asistente_dt' ? 'la Asistente de Dirección Técnica' : 'Dirección Técnica'}`)
    }
    if (a.estado === 'ATENDIDA') return { ok: true }
    a.estado = 'ATENDIDA'
    a.atendidaPor = actor.nombre
    a.atendidaEn = ahora()
    a.nota = nota?.trim() || undefined
    registrar(e, actor, 'alerta_atendida', 'alertas', a.tipo, 'Alerta atendida', nota)
    return { ok: true }
  }

  // ── Expediente ────────────────────────────────────────────────────────────

  listarExpedientes(): ResumenExpediente[] {
    const e = estadoE()
    return e.expedientes.map((x) => ({
      id: x.id, clave: x.clave, tipo: x.tipo, estado: x.estado, faltantesAbiertos: x.faltantes.filter((f) => f.estado === 'ABIERTO').length,
      documentos: x.documentos.length, ingresos: e.solicitudes.filter((s) => s.expedienteId === x.id).length,
    }))
  }

  obtenerExpediente(id: string): ExpedienteVista | null {
    const e = estadoE()
    const x = e.expedientes.find((y) => y.id === id)
    if (!x) return null
    return structuredClone({
      ...x,
      ingresos: e.solicitudes.filter((s) => s.expedienteId === id).map((s) => ({
        id: s.id, numero: s.numero, tipo: s.tipo, actaNumero: e.actas.find((a) => a.solicitudId === s.id && a.estado === 'FIRMADA')?.numero,
        unidades: s.recepcion?.confirmado ? unidades(s) : 0, confirmadoEn: s.recepcion?.confirmadoEn,
      })),
    })
  }

  agregarDocumento(expedienteId: string, tipo: string, descripcion: string, actor: Actor): ResultadoAccion {
    const e = estadoE()
    if (!actor.roles.some((r) => r !== 'auditoria_lectura' && r !== 'admin_wms')) return falla('No tienes permiso para el expediente')
    if (!descripcion.trim()) return falla('Describe el documento')
    const x = e.expedientes.find((y) => y.id === expedienteId)
    if (!x) return falla('Expediente inexistente')
    x.documentos.push({ id: nuevoId(), tipo: tipo || 'OTRO', descripcion: descripcion.trim(), agregadoEn: ahora() })
    for (const f of x.faltantes) if (f.estado === 'ABIERTO' && f.tipo === tipo) { f.estado = 'RESUELTO'; f.resueltoEn = ahora(); f.nota = 'Documento enlazado' }
    registrar(e, actor, 'expediente_documento_agregado', 'expedientes', x.clave, descripcion)
    return { ok: true }
  }

  agregarFaltante(expedienteId: string, documento: string, responsable: string, actor: Actor): ResultadoAccion {
    const e = estadoE()
    if (!actor.roles.some((r) => r === 'asistente_dt' || r === 'direccion_tecnica' || r === 'jefe_almacen')) return falla('No tienes permiso para el expediente')
    if (!documento.trim() || !responsable.trim()) return falla('Un faltante necesita el documento y su responsable')
    const x = e.expedientes.find((y) => y.id === expedienteId)
    if (!x) return falla('Expediente inexistente')
    x.faltantes.push({ id: nuevoId(), tipo: 'OTRO', documento: documento.trim(), responsable: responsable.trim(), estado: 'ABIERTO' })
    x.estado = 'ABIERTO'
    x.cerradoEn = undefined
    registrar(e, actor, 'expediente_faltante_agregado', 'expedientes', x.clave, documento)
    return { ok: true }
  }

  resolverFaltante(faltanteId: string, nota: string | undefined, actor: Actor): ResultadoAccion {
    const e = estadoE()
    if (!actor.roles.some((r) => r === 'asistente_dt' || r === 'direccion_tecnica' || r === 'jefe_almacen')) return falla('No tienes permiso para el expediente')
    for (const x of e.expedientes) {
      const f = x.faltantes.find((y) => y.id === faltanteId)
      if (f) {
        if (f.estado === 'ABIERTO') { f.estado = 'RESUELTO'; f.resueltoEn = ahora(); f.nota = nota?.trim() || undefined }
        registrar(e, actor, 'expediente_faltante_resuelto', 'expediente_faltantes', x.clave, f.documento, nota)
        return { ok: true }
      }
    }
    return falla('Faltante inexistente')
  }

  cerrarExpediente(expedienteId: string, actor: Actor): ResultadoAccion {
    const e = estadoE()
    if (!actor.roles.some((r) => r === 'asistente_dt' || r === 'direccion_tecnica' || r === 'admin_wms')) return falla('Solo Sandra (Asistente de Dirección Técnica), Dirección Técnica o el Administrador cierran el expediente')
    const x = e.expedientes.find((y) => y.id === expedienteId)
    if (!x) return falla('Expediente inexistente')
    const abiertos = x.faltantes.filter((f) => f.estado === 'ABIERTO').length
    if (abiertos > 0) return falla(`Todavía hay ${abiertos} faltante(s) abiertos: resuélvelos antes de cerrar`)
    x.estado = 'CERRADO'
    x.cerradoEn = ahora()
    registrar(e, actor, 'expediente_cerrado', 'expedientes', x.clave, 'Expediente cerrado')
    return { ok: true }
  }

  // ── Búsqueda (solicitudes, OC y actas) ────────────────────────────────────

  buscarEntradas(consulta: string): ResultadoBusqueda[] {
    const e = estadoE()
    const out: ResultadoBusqueda[] = []
    for (const s of e.solicitudes) {
      const acta = actaVigente(e, s.id) ?? [...e.actas].reverse().find((a) => a.solicitudId === s.id)
      const detalleTxt = `${ETIQUETA_TIPO_INGRESO[s.tipo]} · ${acta ? `acta ${acta.numero}` : 'sin acta todavía'}`
      if (buscarEnTexto(consulta, s.numero)) {
        out.push({ tipo: 'oc', id: s.id, titulo: `Solicitud ${s.numero}${s.ocCodigo ? ` · ${s.ocCodigo}` : ''}`, detalle: detalleTxt, posiciones: [], unidades: unidades(s), puntaje: 32, href: `/entradas/${s.id}` })
      } else if (s.ocCodigo && buscarEnTexto(consulta, s.ocCodigo)) {
        out.push({ tipo: 'oc', id: s.id, titulo: `${s.ocCodigo} · ${s.contraparteNombre ?? ''}`.trim(), detalle: `${s.numero} · ${detalleTxt}`, posiciones: [], unidades: unidades(s), puntaje: 30, href: `/entradas/${s.id}` })
      }
      for (const a of e.actas.filter((x) => x.solicitudId === s.id)) {
        if (buscarEnTexto(consulta, a.numero)) {
          out.push({ tipo: 'acta', id: a.id, titulo: `Acta ${a.numero}${a.estado === 'ANULADA' ? ' (anulada)' : ''}`, detalle: `${ETIQUETA_TIPO_INGRESO[s.tipo]} · ${nombrePropietario(e, s.propietarioId)}`, posiciones: [], unidades: 0, puntaje: 35, href: `/entradas/${s.id}` })
        }
      }
    }
    for (const o of e.organolepticas) {
      if (buscarEnTexto(consulta, o.numero)) {
        out.push({ tipo: 'acta', id: o.id, titulo: `Acta organoléptica ${o.numero}`, detalle: `${o.producto} · lote ${o.lote}`, posiciones: [], unidades: o.cantidadLote, puntaje: 33, href: `/calidad/${o.id}` })
      }
    }
    return out
  }
}

// ── Revisiones automáticas ──────────────────────────────────────────────────

/** Espejo de wms.revisar_registro_compras(): la integración con Compras es manual, así que se vigila que alguien la haga. */
function revisarRegistroCompras(e: EstadoDemo) {
  for (const s of e.solicitudes) {
    if (s.estado !== 'CERRADA' || s.tipo !== 'COMPRA_LOCAL' || !s.ocId) continue
    for (const b of conciliacion(e, s)) {
      const clave = `compras:${s.id}:${b.ocItemId}`
      if (b.estado === 'OK') {
        for (const a of e.alertas) if (a.estado === 'ABIERTA' && (a as ConClave).clave === clave) { a.estado = 'ATENDIDA'; a.atendidaEn = ahora(); a.nota = 'Compras ya coincide con la cantidad física' }
      } else if (b.estado === 'FALTA' && Date.parse(s.cerradaEn ?? ahora()) < Date.now() - e.plazoRegistroComprasHoras * 3_600_000) {
        alertar(e, 'POR_REGISTRAR_EN_COMPRAS', 'jefe_almacen',
          `${b.descripcion}: la cantidad física confirmada es ${b.fisica} y Compras todavía no la tiene registrada (${b.registrado}). Cópiala en la recepción de la OC ${b.ocCodigo}.`,
          clave, s.id, b.productoId)
      } else if (b.estado === 'NO_COINCIDE') {
        alertar(e, 'NO_COINCIDE_CON_COMPRAS', 'jefe_almacen',
          `${b.descripcion}: en WMS recibimos ${b.esperado} y Compras muestra ${b.registrado} en la OC ${b.ocCodigo}. Revisa cuál es el dato correcto.`,
          clave, s.id, b.productoId)
        alertar(e, 'NO_COINCIDE_CON_COMPRAS', 'direccion_tecnica',
          `${b.descripcion}: en WMS recibimos ${b.esperado} y Compras muestra ${b.registrado} en la OC ${b.ocCodigo}.`,
          `${clave}:dt`, s.id, b.productoId)
      }
    }
  }
}

/** Lotes por vencer o vencidos que siguen en el inventario (todo estado salvo Bajas/Rechazados). Espejo de wms.revisar_vencimientos(). */
function revisarVencimientos(e: EstadoDemo) {
  const porLote = new Map<string, { unidades: number; posiciones: Set<string> }>()
  for (const s of e.panorama.saldos) {
    if (s.cantidad <= 0 || s.estado === 'BAJAS_RECHAZADOS') continue
    const g = porLote.get(s.loteId) ?? { unidades: 0, posiciones: new Set<string>() }
    g.unidades += s.cantidad
    g.posiciones.add(e.panorama.posiciones.find((p) => p.id === s.posicionId)?.codigo ?? '')
    porLote.set(s.loteId, g)
  }
  for (const [loteId, g] of porLote) {
    const lote = e.panorama.lotes.find((l) => l.id === loteId)
    if (!lote?.vence) continue
    const sit = situacionLote(lote.vence, e.panorama.hoy, e.diasAlertaVencimiento)
    if (sit !== 'POR_VENCER' && sit !== 'VENCIDO') continue
    const dias = diasParaVencer(lote.vence, e.panorama.hoy)
    const prod = producto(e, lote.productoId)
    const fecha = lote.vence.split('-').reverse().join('/')
    const donde = [...g.posiciones].sort().join(', ')
    // Una sola alerta por lote y tipo: si ya se atendió, no vuelve a molestar cada vez que se abre la pantalla.
    const yaTuvo = (clave: string) => e.alertas.some((a) => (a as ConClave).clave === clave)
    if (sit === 'VENCIDO') {
      for (const a of e.alertas) if (a.estado === 'ABIERTA' && (a as ConClave).clave === `lote-por-vencer:${loteId}`) { a.estado = 'ATENDIDA'; a.atendidaEn = ahora(); a.nota = 'El lote venció' }
      if (!yaTuvo(`lote-vencido:${loteId}`)) alertar(e, 'LOTE_VENCIDO', 'direccion_tecnica',
        `El lote ${lote.codigo} de ${prod?.descripcion} venció el ${fecha} (hace ${-dias} días) y sigue en el inventario: ${g.unidades} unidades en ${donde}. Hay que separarlo y decidir su baja.`,
        `lote-vencido:${loteId}`, undefined, lote.productoId, lote.codigo)
    } else {
      if (!yaTuvo(`lote-por-vencer:${loteId}`)) alertar(e, 'LOTE_POR_VENCER', 'jefe_almacen',
        `El lote ${lote.codigo} de ${prod?.descripcion} vence el ${fecha} (en ${dias} días): ${g.unidades} unidades en ${donde}. Sácalo primero o rótalo.`,
        `lote-por-vencer:${loteId}`, undefined, lote.productoId, lote.codigo)
    }
  }
}

/** Un movimiento ejecutado que lleva más de N horas sin verificar avisa al Jefe (una alerta por movimiento). */
function revisarMovimientosSinVerificar(e: EstadoDemo) {
  const limite = Date.now() - e.plazoMovSinVerificarHoras * 3_600_000
  for (const o of e.inv.ordenes) {
    if (o.estado !== 'EJECUTADO' || Date.parse(o.ejecutadoEn) >= limite) continue
    const pendientes = o.lineas.filter((l) => l.verificacion === 'PENDIENTE').length
    if (!pendientes) continue
    alertar(e, 'MOVIMIENTO_SIN_VERIFICAR', 'jefe_almacen',
      `El movimiento ${o.numero} lleva más de ${e.plazoMovSinVerificarHoras} horas sin verificar (${pendientes} ${pendientes === 1 ? 'línea pendiente' : 'líneas pendientes'}). Sus unidades siguen reservadas y en tránsito: pide a otra persona que lo verifique.`,
      `mov-sin-verificar:${o.id}`)
  }
}

function revisarPorTrasladar(e: EstadoDemo) {
  const ahoraIso = ahora()
  for (const s of e.panorama.saldos) {
    if (s.estado !== 'APROBADO' || s.cantidad <= 0) continue
    const pos = e.panorama.posiciones.find((p) => p.id === s.posicionId)
    if (pos?.tipoArea !== 'CUARENTENA') continue
    const desde = e.aprobadoEn[s.procedenciaId]
    if (!desde || !porTrasladarVencido(desde, ahoraIso, e.plazoPorTrasladarHoras)) continue
    const prod = producto(e, s.productoId)
    const lote = e.panorama.lotes.find((l) => l.id === s.loteId)
    alertar(e, 'POR_TRASLADAR_VENCIDO', 'jefe_almacen',
      `${prod?.descripcion} (lote ${lote?.codigo}, ${s.cantidad} unidades) está aprobado desde hace más de ${e.plazoPorTrasladarHoras} horas y sigue en ${pos.codigo}. Hay que trasladarlo a su rack.`,
      `traslado:${s.posicionId}:${s.loteId}:${s.procedenciaId}`, undefined, s.productoId, lote?.codigo)
  }
}

// ── Datos de prueba de entradas ─────────────────────────────────────────────

const KATIA: Actor = { id: 'demo:direccion_tecnica', nombre: 'Dirección Técnica (demo)', roles: ['direccion_tecnica'] }
const SANDRA: Actor = { id: 'demo:asistente_dt', nombre: 'Asistente DT (demo)', roles: ['asistente_dt'] }
const CHARLIE: Actor = { id: 'demo:jefe_almacen', nombre: 'Jefe de Almacén (demo)', roles: ['jefe_almacen'] }
const AUX: Actor = { id: 'demo:auxiliar', nombre: 'Auxiliar de almacén (demo)', roles: ['auxiliar'] }
const FIRMA_PNG = FIRMA_PNG_EJEMPLO

export function checklistConforme(): Checklist {
  const c: Checklist = {}
  for (const g of CHECKLIST_ORGANOLEPTICO) for (const it of g.items) c[it.id] = 'C'
  return c
}

function sembrar(e: EstadoDemo) {
  const eng = new MotorEntradas()
  const hoy = e.panorama.hoy
  const idProd = (n: number) => `prod:${n}`
  // Lo facturado por Compras (solo lectura): OC-0001 y OC-0006 facturadas completas; OC-0003, la mitad.
  const facturadas: Record<number, number> = { 1: 120, 3: 25, 6: 200 }
  const oc = (n: number, codigo: string, proveedor: string, ruc: string, items: [number, number][]) => {
    e.compras.push({
      ocId: `compras-oc:${n}`, codigo, proveedorNombre: proveedor, proveedorRuc: ruc, estado: 'enviada', fechaEmision: sumarDias(hoy, -n),
      items: items.map(([p, c], k) => ({ ocItemId: `compras-oc:${n}:item:${k + 1}`, productoId: idProd(p), pedida: c, recibida: 0, facturada: facturadas[n] ?? 0 })),
    })
  }
  oc(1, 'OC-DEMO-0001', 'Distribuidora Andina S.A.C.', '20100000001', [[7, 120]])
  oc(2, 'OC-DEMO-0002', 'Droguería Pacífico S.A.C.', '20100000002', [[2, 12]])   // 0070: 6 ya comprometidas en la solicitud por llegar; quedan 6 de saldo
  oc(3, 'OC-DEMO-0003', 'Laboratorios del Sur S.A.', '20100000003', [[15, 50]])
  oc(4, 'OC-DEMO-0004', 'Distribuidora Andina S.A.C.', '20100000001', [[3, 590]])  // 0070: 290 comprometidas en la recepción en curso; quedan 300 de saldo
  oc(5, 'OC-DEMO-0005', 'Droguería Pacífico S.A.C.', '20100000002', [[6, 84], [5, 60]])
  oc(6, 'OC-DEMO-0006', 'Laboratorios del Sur S.A.', '20100000003', [[8, 200]])
  oc(7, 'OC-DEMO-0007', 'Distribuidora Andina S.A.C.', '20100000001', [[9, 48]])
  // Piloto F1: Daré Pharma solo imprime mes y año en sus productos (marca «vencimiento solo mes y año»).
  oc(50, 'OC-DEMO-0050', 'Daré Pharma', '20600000999', [[4, 100]])
  e.proveedoresVencimiento['20600000999'] = { ruc: '20600000999', nombre: 'Daré Pharma', soloMesAnio: true }
  const logissa = e.panorama.propietarios.find((p) => p.esDuenoAlmacen)!.id
  const triamed = e.panorama.propietarios.find((p) => p.codigo === 'TRIAMED')!.id
  const pos = (c: string) => e.panorama.posiciones.find((p) => p.codigo === c)!.id
  const posDev = e.panorama.posiciones.find((p) => p.tipoArea === 'DEVOLUCIONES')!.id
  const datos = { temperaturaC: 21, bultos: 8, paletas: 1, placa: 'ABC-123', marcaVehiculo: 'Hyundai', tipoConteo: 'TOTAL' as const, horaInicio: horasAtras(2), horaFin: horasAtras(1) }
  const compra = (n: number, lineas: { item: number; lote: string; vence: string; cantidad: number }[], autorizar = true) =>
    eng.crearSolicitud({
      tipo: 'COMPRA_LOCAL', propietarioId: logissa, ocId: `compras-oc:${n}`, guiaNumero: `T00${n}-00${400 + n * 31}`,
      lineas: lineas.map((l) => ({ ocItemId: `compras-oc:${n}:item:${l.item}`, lote: l.lote, vence: l.vence, cantidad: l.cantidad })),
    }, autorizar, SANDRA)
  const sol = (id: string) => e.solicitudes.find((s) => s.id === id)!
  const firmarTodo = (actaId: string) => {
    eng.firmarActa(actaId, { rol: 'TRANSPORTISTA', nombre: 'Pedro Quispe', dni: '45678912', placa: 'ABC-123', imagen: FIRMA_PNG }, CHARLIE)
    eng.firmarActa(actaId, { rol: 'RESPONSABLE_CONTEO' }, AUX)
    eng.firmarActa(actaId, { rol: 'JEFE_ALMACEN' }, CHARLIE)
    eng.firmarActa(actaId, { rol: 'DIRECCION_TECNICA' }, KATIA)
  }
  /** Recepción completa: se registra la llegada con su Cuarentena prevista, las líneas coinciden y quedan en Recepción (A-1…), y con la cuarta firma del acta pasan solas a Cuarentena. */
  const recibirTodo = (id: string, cuarentenas: string[]) => {
    eng.iniciarRecepcion(id, CHARLIE, pos(cuarentenas[0]))
    sol(id).lineas.filter((l) => l.cantidad > 0).forEach((l, k) => eng.verificarLinea(id, l.id, { coincide: true, posicionId: pos(`A-${(k % 5) + 1}`) }, CHARLIE))
    eng.editarRecepcion(id, { ...datos, verificaciones: { cantidadCorresponde: true, cajasSelladas: true, embalajeLimpio: true } }, CHARLIE)
    const g = eng.generarActa(id, CHARLIE)
    if (g.ok) firmarTodo(g.actaId)
  }
  const llenarOrg = (id: string, k = 0) => {
    const o = e.organolepticas.filter((x) => x.solicitudId === id)[k]
    if (o) eng.guardarOrganoleptica(o.id, { certAnalisis: true, checklist: checklistConforme(), destinoSugerido: 'APROBADO', conclusion: 'CONFORME', observacion: 'Sin observaciones.' }, true, SANDRA)
  }
  const registrarEnCompras = (n: number, item: number, cantidad: number) => {
    e.compras.find((c) => c.ocId === `compras-oc:${n}`)!.items[item - 1].recibida = cantidad
  }

  // 1) Compra confirmada de 120 en dos lotes; Compras copió 118 (se equivocó al tipear): NO COINCIDE.
  const a = compra(1, [{ item: 1, lote: 'L24071', vence: '30/11/2028', cantidad: 80 }, { item: 1, lote: 'L24072', vence: '03/2029', cantidad: 40 }])
  if (a.ok) { recibirTodo(a.id, ['A-6', 'A-7']); llenarOrg(a.id, 0); registrarEnCompras(1, 1, 118) }
  // 2) Compra por llegar (autorizada, sin recepción todavía).
  compra(2, [{ item: 1, lote: 'M5530', vence: '15/08/2028', cantidad: 6 }])
  // 3) Compra de un producto con registro sanitario vencido: se recibe, pero no se podrá aprobar. Compras ya lo registró: OK.
  const c = compra(3, [{ item: 1, lote: 'Z9910', vence: '28/02/2029', cantidad: 50 }])
  if (c.ok) { recibirTodo(c.id, ['A-9']); llenarOrg(c.id); registrarEnCompras(3, 1, 50) }
  // 4) Compra en recepción: anunciaron 300 y llegaron 290 — la solicitud se ajustó con su motivo; temperatura fuera de rango.
  const d = compra(4, [{ item: 1, lote: 'N3301', vence: '20/09/2028', cantidad: 300 }])
  if (d.ok) {
    eng.iniciarRecepcion(d.id, CHARLIE, pos('A-8'))
    eng.verificarLinea(d.id, sol(d.id).lineas[0].id, { coincide: false, cantidad: 290, motivo: 'La guía dice 300 pero en el conteo hay 290', posicionId: pos('A-3') }, CHARLIE)
    eng.editarRecepcion(d.id, { temperaturaC: 31.5, bultos: 12, paletas: 2, placa: 'XYZ-987', marcaVehiculo: 'Toyota', tipoConteo: 'TOTAL' }, CHARLIE)
  }
  // 5) Solicitud preparada por Sandra, esperando la autorización de Katia.
  compra(5, [{ item: 1, lote: 'P8801', vence: '31/12/2028', cantidad: 84 }, { item: 2, lote: 'Q1204', vence: '30/06/2028', cantidad: 60 }], false)
  // 6) Compra cerrada hace más de 24 h y Compras todavía no la registró: POR REGISTRAR EN COMPRAS.
  const f = compra(6, [{ item: 1, lote: 'R4410', vence: '30/10/2028', cantidad: 200 }])
  if (f.ok) { recibirTodo(f.id, ['A-8']); sol(f.id).cerradaEn = horasAtras(30) }
  // 7) Devolución de Triamed: nace en Devoluciones (nunca en Cuarentena), con el acta a medio firmar.
  const dev = eng.crearSolicitud({
    tipo: 'DEVOLUCION', propietarioId: triamed, contraparteNombre: 'Clínica San Lucas', guiaNumero: 'T005-00231',
    docOriginalTipo: 'FACTURA', docOriginalNumero: 'F001-004412', motivo: 'Producto sin rotación; el cliente lo devuelve',
    lineas: [{ productoId: idProd(10), lote: 'C77201', vence: '31/07/2027', cantidad: 24 }],
  }, true, SANDRA)
  if (dev.ok) {
    eng.iniciarRecepcion(dev.id, CHARLIE)
    eng.verificarLinea(dev.id, sol(dev.id).lineas[0].id, { coincide: true, posicionId: posDev }, CHARLIE)
    eng.editarRecepcion(dev.id, datos, CHARLIE)
    const g = eng.generarActa(dev.id, CHARLIE)
    if (g.ok) {
      eng.firmarActa(g.actaId, { rol: 'TRANSPORTISTA', nombre: 'Pedro Quispe', dni: '45678912', placa: 'ABC-123', imagen: FIRMA_PNG }, CHARLIE)
      eng.firmarActa(g.actaId, { rol: 'RESPONSABLE_CONTEO' }, AUX)
    }
  }
  // 7b) Compra a Daré Pharma anunciada con el vencimiento escrito como mes y año (sin recibir todavía): al recibirla aparecen los avisos.
  compra(50, [{ item: 1, lote: 'DP2611', vence: '06/2028', cantidad: 60 }])
  // 8) Compra con exceso: llegan más unidades de las que quedaban por recibir (EXCEDE_OC).
  const g8 = compra(7, [{ item: 1, lote: 'S6602', vence: '30/05/2028', cantidad: 48 }])
  if (g8.ok) {
    eng.iniciarRecepcion(g8.id, CHARLIE, pos('A-9'))
    eng.verificarLinea(g8.id, sol(g8.id).lineas[0].id, { coincide: false, cantidad: 53, motivo: 'Llegaron 5 unidades de más', posicionId: pos('A-4') }, CHARLIE)
  }
  // 9) Historial de recepciones ya confirmadas en los últimos ~2 meses, con y sin diferencias de distintos tipos (D-35), para que los indicadores
  //    de Inicio y de Indicadores tengan valores reales en la demo. Cada una se cuenta por la fecha en que se confirmó la recepción física.
  const PROV = {
    andina: ['Distribuidora Andina S.A.C.', '20100000001'], sur: ['Laboratorios del Sur S.A.', '20100000003'], pacifico: ['Droguería Pacífico S.A.C.', '20100000002'],
  } as const
  type Dif = 'OK' | 'LOTE' | 'CANTIDAD' | 'VENCIMIENTO+CANTIDAD' | 'LINEA_NO_ESPERADA'
  const historial: { dias: number; prov: keyof typeof PROV; dif: Dif; producto: number; aprobar: boolean; diasCuarentena: number }[] = [
    { dias: 3, prov: 'andina', dif: 'LOTE', producto: 4, aprobar: false, diasCuarentena: 0 },
    { dias: 6, prov: 'sur', dif: 'CANTIDAD', producto: 11, aprobar: false, diasCuarentena: 0 },
    { dias: 9, prov: 'pacifico', dif: 'OK', producto: 12, aprobar: true, diasCuarentena: 2 },
    { dias: 12, prov: 'andina', dif: 'VENCIMIENTO+CANTIDAD', producto: 13, aprobar: true, diasCuarentena: 3 },
    { dias: 18, prov: 'sur', dif: 'OK', producto: 14, aprobar: true, diasCuarentena: 1 },
    { dias: 21, prov: 'pacifico', dif: 'LINEA_NO_ESPERADA', producto: 16, aprobar: true, diasCuarentena: 2 },
    { dias: 26, prov: 'andina', dif: 'OK', producto: 17, aprobar: true, diasCuarentena: 2 },
    { dias: 33, prov: 'andina', dif: 'OK', producto: 18, aprobar: true, diasCuarentena: 3 },
    { dias: 38, prov: 'sur', dif: 'CANTIDAD', producto: 19, aprobar: true, diasCuarentena: 5 },
    { dias: 44, prov: 'pacifico', dif: 'OK', producto: 4, aprobar: true, diasCuarentena: 4 },
    { dias: 50, prov: 'andina', dif: 'OK', producto: 11, aprobar: true, diasCuarentena: 4 },
    { dias: 56, prov: 'sur', dif: 'OK', producto: 12, aprobar: true, diasCuarentena: 6 },
  ]
  const iso = (dia: string, h = 15) => `${dia}T${String(h).padStart(2, '0')}:00:00.000Z`
  // Lo que se registró al armar este historial no es «de hoy»: no ensucia la auditoría reciente
  const auditoriaAntes = [...e.auditoria]
  historial.forEach((h, k) => {
    const n = 8 + k
    const [nombre, ruc] = PROV[h.prov]
    facturadas[n] = 40
    oc(n, `OC-DEMO-${String(n).padStart(4, '0')}`, nombre, ruc, [[h.producto, 200]])
    const lote = `H${String(24000 + n)}`
    const r = compra(n, [{ item: 1, lote, vence: '30/11/2029', cantidad: 40 }])
    if (!r.ok) return
    eng.iniciarRecepcion(r.id, CHARLIE, pos('A-6'))
    const l0 = sol(r.id).lineas[0]
    // Las diferencias nacen DESPUÉS de autorizar: son ajustes explícitos, con motivo y historial (D-35)
    if (h.dif === 'LOTE') eng.ajustarSolicitud(r.id, [{ op: 'LINEA', lineaId: l0.id, campo: 'lote', valor: `${lote}B` }], 'El lote impreso en la caja no es el de la guía', CHARLIE)
    if (h.dif === 'CANTIDAD') eng.ajustarSolicitud(r.id, [{ op: 'LINEA', lineaId: l0.id, campo: 'cantidad', valor: '36' }], 'Llegaron 4 cajas menos que lo anunciado', CHARLIE)
    if (h.dif === 'VENCIMIENTO+CANTIDAD') eng.ajustarSolicitud(r.id, [{ op: 'LINEA', lineaId: l0.id, campo: 'vence', valor: '31/05/2029' }, { op: 'LINEA', lineaId: l0.id, campo: 'cantidad', valor: '38' }], 'El vencimiento de la caja es anterior y faltaron 2 unidades', CHARLIE)
    if (h.dif === 'LINEA_NO_ESPERADA') eng.ajustarSolicitud(r.id, [{ op: 'AGREGAR_LINEA', ocItemId: `compras-oc:${n}:item:1`, lote: `${lote}X`, vence: '30/09/2029', cantidad: 10 }], 'Llegó una caja de otro lote que no estaba en la guía', CHARLIE)
    recibirTodo(r.id, ['A-6', 'A-7', 'A-8', 'A-9'])
    const total = sol(r.id).lineas.reduce((m, l) => m + l.cantidad, 0)
    registrarEnCompras(n, 1, total)
    // Se fecha en el pasado: creación, confirmación física, cierre y movimientos del libro mayor
    const dia = sumarDias(hoy, -h.dias)
    const x = sol(r.id)
    x.creadoEn = iso(sumarDias(dia, -2), 14)
    if (x.recepcion) x.recepcion.confirmadoEn = iso(dia)
    x.cerradaEn = iso(dia)
    // Las alertas de aquel momento (por ejemplo «solicitud ajustada») ya se atendieron
    for (const al of e.alertas.filter((q) => q.solicitudId === r.id)) { al.estado = 'ATENDIDA'; al.atendidaPor = KATIA.nombre; al.atendidaEn = iso(dia, 18) }
    const acta = e.actas.find((a) => a.solicitudId === r.id && a.estado === 'FIRMADA')
    const ids = new Set(x.recepcion?.lotes.map((y) => y.id) ?? [])
    for (const p of e.inv.ledger) if ((p.referenciaTipo === 'ingreso' && p.referenciaId === x.numero) || (acta && p.referenciaTipo === 'acta_recepcion' && p.referenciaId === acta.numero)) p.ts = iso(dia)
    for (const q of e.panorama.saldos) if (ids.has(q.procedenciaId)) q.desde = iso(dia)
    for (const o of e.organolepticas.filter((q) => q.solicitudId === r.id)) {
      o.creadaEn = iso(dia)
      if (!h.aprobar) continue
      const lleno = eng.guardarOrganoleptica(o.id, { certAnalisis: true, checklist: checklistConforme(), destinoSugerido: 'APROBADO', conclusion: 'CONFORME', observacion: 'Sin observaciones.' }, true, SANDRA)
      if (!lleno.ok || !eng.decidirOrganoleptica(o.id, 'APROBADO', undefined, KATIA).ok) continue
      const decidida = iso(sumarDias(dia, h.diasCuarentena), 17)
      o.decididoEn = decidida
      for (const p of e.inv.ledger) if (p.referenciaTipo === 'acta_organoleptica' && p.referenciaId === o.numero) p.ts = decidida
      delete e.aprobadoEn[o.ingresoLoteId] // ya se trasladó hace tiempo: no es un «por trasladar» vencido
      const viejas = new Set((e.tareasTraslado ?? []).filter((t) => t.procedenciaId === o.ingresoLoteId).map((t) => `traslado-tarea:${t.id}`))
      e.tareasTraslado = (e.tareasTraslado ?? []).filter((t) => t.procedenciaId !== o.ingresoLoteId)
      e.alertas = e.alertas.filter((a) => !viejas.has((a as ConClave).clave ?? ''))
    }
  })
  e.auditoria.splice(0, e.auditoria.length, ...auditoriaAntes)
  // El "aprobado por trasladar" del Batch 1 lleva más del plazo (D-28).
  const traslado = e.panorama.lotes.find((l) => l.codigo === 'L-TRASLADO')
  const s = e.panorama.saldos.find((x) => x.loteId === traslado?.id)
  if (s) e.aprobadoEn[s.procedenciaId] = horasAtras(30)
  // 0073: su tarea «Mover a su ubicación definitiva» lleva más de 24 h (ya hubo recordatorio al Jefe)
  if (s) {
    const id = crearTareaTraslado(e, { numero: 'Batch 1', ingresoLoteId: s.procedenciaId }, KATIA, horasAtras(30))
    // Su aviso inmediato fue hace 30 h (ya se vio); lo que queda abierto es el recordatorio de las 24 h (D-28b)
    e.alertas = e.alertas.filter((a) => (a as ConClave).clave !== `traslado-tarea:${id}`)
  }
}

// ── Fachada asíncrona (la interfaz del repositorio) ─────────────────────────

const motor = () => new MotorEntradas()

export class EntradasDemo {
  async ocsPendientes() { return motor().ocsPendientes() }
  async posicionesDestino(tipo: import('@/domain/entradas').TipoIngreso) { return motor().posicionesDestino(tipo) }
  async listarSolicitudes() { return motor().listarSolicitudes() }
  async obtenerSolicitud(id: string) { return motor().obtenerSolicitud(id) }
  async crearSolicitud(entrada: EntradaSolicitud, autorizar: boolean, actor: Actor) { return motor().crearSolicitud(entrada, autorizar, actor) }
  async autorizarSolicitud(id: string, actor: Actor) { return motor().autorizarSolicitud(id, actor) }
  async ajustarSolicitud(id: string, cambios: CambioEntrada[], motivo: string | undefined, actor: Actor) { return motor().ajustarSolicitud(id, cambios, motivo, actor) }
  async anularSolicitud(id: string, motivo: string, actor: Actor) { return motor().anularSolicitud(id, motivo, actor) }
  async iniciarRecepcion(id: string, actor: Actor, cuarentenaId?: string, recepcionId?: string) { return motor().iniciarRecepcion(id, actor, cuarentenaId, recepcionId) }
  async posicionesCuarentena() { return motor().posicionesCuarentena() }
  async elegirCuarentenaPrevista(solicitudId: string, posicionId: string, actor: Actor) { return motor().elegirCuarentenaPrevista(solicitudId, posicionId, actor) }
  async verificarLinea(solicitudId: string, lineaId: string, d: DatosVerificacion, actor: Actor) { return motor().verificarLinea(solicitudId, lineaId, d, actor) }
  async editarRecepcion(solicitudId: string, d: DatosEdicionRecepcion, actor: Actor) { return motor().editarRecepcion(solicitudId, d, actor) }
  async generarActa(solicitudId: string, actor: Actor) { return motor().generarActa(solicitudId, actor) }
  async firmarActa(actaId: string, firma: FirmaEntrada, actor: Actor) { return motor().firmarActa(actaId, firma, actor) }
  async ajustarFechaActa(tipo: ActaTipoAjuste, actaId: string, campo: CampoAjuste, valor: string, motivo: string, actor: Actor) { return motor().ajustarFechaActa(tipo, actaId, campo, valor, motivo, actor) }
  async anularActa(actaId: string, motivo: string, actor: Actor) { return motor().anularActa(actaId, motivo, actor) }
  async reemitirActa(actaId: string, actor: Actor) { return motor().reemitirActa(actaId, actor) }
  async confirmarIngreso(solicitudId: string, actor: Actor) { return motor().confirmarIngreso(solicitudId, actor) }
  async obtenerOrganoleptica(id: string) { return motor().obtenerOrganoleptica(id) }
  async guardarOrganoleptica(id: string, d: DatosOrganolepticaGuardar, enviar: boolean, actor: Actor) { return motor().guardarOrganoleptica(id, d, enviar, actor) }
  async decidirOrganoleptica(id: string, decision: Decision, observacion: string | undefined, actor: Actor) { return motor().decidirOrganoleptica(id, decision, observacion, actor) }
  async firmarOrganoleptica(id: string, destino: DestinoSugerido, observacion: string | undefined, actor: Actor) { return motor().firmarOrganoleptica(id, destino, observacion, actor) }
  async colaDireccionTecnica() { return motor().colaDireccionTecnica() }
  async listarAlertas() { return motor().listarAlertas() }
  async contarAlertasAbiertas() { return motor().contarAlertasAbiertas() }
  async atenderAlerta(id: string, nota: string | undefined, actor: Actor) { return motor().atenderAlerta(id, nota, actor) }
  async listarExpedientes() { return motor().listarExpedientes() }
  async obtenerExpediente(id: string) { return motor().obtenerExpediente(id) }
  async agregarDocumento(expedienteId: string, tipo: string, descripcion: string, actor: Actor) { return motor().agregarDocumento(expedienteId, tipo, descripcion, actor) }
  async agregarFaltante(expedienteId: string, documento: string, responsable: string, actor: Actor) { return motor().agregarFaltante(expedienteId, documento, responsable, actor) }
  async resolverFaltante(faltanteId: string, nota: string | undefined, actor: Actor) { return motor().resolverFaltante(faltanteId, nota, actor) }
  async cerrarExpediente(expedienteId: string, actor: Actor) { return motor().cerrarExpediente(expedienteId, actor) }
  async buscarEntradas(consulta: string) { return motor().buscarEntradas(consulta) }
  async proveedoresVencimiento() { return motor().proveedoresVencimiento() }
  async marcarProveedorVencimiento(ruc: string, nombre: string | undefined, soloMesAnio: boolean, motivo: string, actor: Actor) { return motor().marcarProveedorVencimiento(ruc, nombre, soloMesAnio, motivo, actor) }
  async corregirVencimientoLote(loteId: string, fecha: string, motivo: string, actor: Actor) { return motor().corregirVencimientoLote(loteId, fecha, motivo, actor) }
  async historialVencimientoLote(loteId: string) { return motor().historialVencimientoLote(loteId) }
  async versionesFormato(formato: FormatoControlado) { return motor().versionesFormato(formato) }
  async aprobarVersionFormato(formato: FormatoControlado, version: number, actor: Actor) { return motor().aprobarVersionFormato(formato, version, actor) }
}

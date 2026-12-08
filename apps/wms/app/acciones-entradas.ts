'use server'

import { cookies } from 'next/headers'
import { exigirContexto } from '@/lib/contexto'
import { modoDemoActivo } from '@/lib/demo'
import { COOKIE_ROL_DEMO, personaDemoDesdeCookie } from '@/lib/sesion-demo'
import { repositorio } from '@/services/repositorio-actual'
import { buscar } from '@/domain/panorama'
import { limaAIso, type ActaTipoAjuste, type CampoAjuste } from '@/domain/ajustes-fecha'
import type { CambioEntrada, Decision, DestinoSugerido, EntradaSolicitud } from '@/domain/entradas'
import type { DatosRegulatorios } from '@/domain/productos'
import type { CampoFicha } from '@/domain/regulatorio'
import type { DatosEdicionRecepcion, DatosOrganolepticaGuardar, DatosVerificacion, FirmaEntrada } from '@/domain/entradas-vistas'
import type { FormatoControlado } from '@/domain/formatos'
import type { Actor, ResultadoAccion } from '@/services/repositorio'

const SIN_FIRMA_GUARDADA = 'Primero dibuja tu firma y guárdala: queda en tu perfil y después firmas con un clic.'

async function quien(): Promise<Actor> {
  const ctx = await exigirContexto()
  return { id: ctx.usuario.id, nombre: ctx.usuario.nombre, roles: ctx.roles }
}

// ── Solicitudes de ingreso (la entidad primaria) ────────────────────────────

export async function crearSolicitudAccion(entrada: EntradaSolicitud, autorizar: boolean): Promise<ResultadoAccion<{ id: string; numero: string }>> {
  return repositorio().crearSolicitud(entrada, autorizar, await quien())
}
export async function autorizarSolicitudAccion(id: string): Promise<ResultadoAccion> {
  return repositorio().autorizarSolicitud(id, await quien())
}
export async function ajustarSolicitudAccion(id: string, cambios: CambioEntrada[], motivo: string | undefined): Promise<ResultadoAccion<{ version: number }>> {
  return repositorio().ajustarSolicitud(id, cambios, motivo, await quien())
}
export async function anularSolicitudAccion(id: string, motivo: string): Promise<ResultadoAccion> {
  return repositorio().anularSolicitud(id, motivo, await quien())
}

// ── Órdenes de compra del piloto (0038): el WMS solo lee Compras y guarda copias ────────────────────

export async function sincronizarOcsAccion(): Promise<ResultadoAccion> {
  const r = await repositorio().sincronizarOcs(await quien())
  if (!r.ok) return r
  const x = r.resumen
  const partes = [x.nuevas ? `${x.nuevas} ${x.nuevas === 1 ? 'orden copiada por primera vez' : 'órdenes copiadas por primera vez'}` : '', x.cambiadas ? `${x.cambiadas} ${x.cambiadas === 1 ? 'orden cambió' : 'órdenes cambiaron'} (versión nueva y alerta para Sandra)` : '', x.eliminadas ? `${x.eliminadas} ya no ${x.eliminadas === 1 ? 'existe' : 'existen'} en Compras` : ''].filter(Boolean)
  return { ok: true, mensaje: `Revisamos ${x.revisadas} ${x.revisadas === 1 ? 'orden' : 'órdenes'}: ${partes.length ? partes.join('; ') : 'ninguna cambió'}.` } as ResultadoAccion
}

// ── Recepción física ────────────────────────────────────────────────────────

export async function iniciarRecepcionAccion(id: string, cuarentenaId?: string, recepcionId?: string): Promise<ResultadoAccion> {
  return repositorio().iniciarRecepcion(id, await quien(), cuarentenaId, recepcionId)
}
export async function elegirCuarentenaPrevistaAccion(solicitudId: string, posicionId: string): Promise<ResultadoAccion> {
  return repositorio().elegirCuarentenaPrevista(solicitudId, posicionId, await quien())
}
export async function verificarLineaAccion(solicitudId: string, lineaId: string, datos: DatosVerificacion): Promise<ResultadoAccion<{ verificadas: number; total: number }>> {
  return repositorio().verificarLinea(solicitudId, lineaId, datos, await quien())
}
export async function editarRecepcionAccion(solicitudId: string, datos: DatosEdicionRecepcion): Promise<ResultadoAccion> {
  return repositorio().editarRecepcion(solicitudId, datos, await quien())
}
export async function generarActaAccion(solicitudId: string): Promise<ResultadoAccion<{ actaId: string }>> {
  return repositorio().generarActa(solicitudId, await quien())
}
export async function firmarActaAccion(actaId: string, firma: FirmaEntrada): Promise<ResultadoAccion<{ completa: boolean }>> {
  const actor = await quien()
  // 0073: responsable de conteo, Jefe de Almacén y Dirección Técnica firman con su firma guardada (la base la toma de su sesión).
  if (firma.rol !== 'TRANSPORTISTA' && !(await repositorio().miFirma(actor))) return { ok: false, mensaje: SIN_FIRMA_GUARDADA }
  return repositorio().firmarActa(actaId, firma, actor)
}
export async function anularActaAccion(actaId: string, motivo: string): Promise<ResultadoAccion> {
  return repositorio().anularActa(actaId, motivo, await quien())
}
export async function reemitirActaAccion(actaId: string): Promise<ResultadoAccion<{ actaId: string }>> {
  return repositorio().reemitirActa(actaId, await quien())
}
export async function confirmarIngresoAccion(solicitudId: string): Promise<ResultadoAccion> {
  return repositorio().confirmarIngreso(solicitudId, await quien())
}

// ── Calidad ─────────────────────────────────────────────────────────────────

export async function guardarOrganolepticaAccion(id: string, datos: DatosOrganolepticaGuardar, enviar: boolean): Promise<ResultadoAccion> {
  return repositorio().guardarOrganoleptica(id, datos, enviar, await quien())
}
export async function decidirOrganolepticaAccion(id: string, decision: Decision, observacion: string | undefined): Promise<ResultadoAccion> {
  return repositorio().decidirOrganoleptica(id, decision, observacion, await quien())
}
/** 0071: Katia firma eligiendo el destino (puede cambiar el que propuso Sandra). */
export async function firmarOrganolepticaAccion(id: string, destino: DestinoSugerido, observacion: string | undefined): Promise<ResultadoAccion> {
  const actor = await quien()
  if (!(await repositorio().miFirma(actor))) return { ok: false, mensaje: SIN_FIRMA_GUARDADA }   // 0073: firma guardada de Dirección Técnica
  return repositorio().firmarOrganoleptica(id, destino, observacion, actor)
}
/** 0071: Sandra o Katia completan (o corrigen, con motivo) el registro sanitario, su vencimiento y el fabricante desde el acta. Misma regla que la ficha. */
export async function editarFichaDesdeActaAccion(productoId: string, datos: Pick<DatosRegulatorios, 'registroSanitario' | 'rsVence' | 'fabricante'>, motivo: string): Promise<ResultadoAccion<{ cambios: number }>> {
  const limpio: DatosRegulatorios = {}
  for (const k of ['registroSanitario', 'rsVence', 'fabricante'] as const) if (datos[k] !== undefined) limpio[k] = datos[k]
  return repositorio().editarRegulatorio(productoId, limpio, motivo, await quien())
}
/** 0071 (excepción PIL-8): Katia o Sandra cambian el nombre del producto, con motivo. */
export async function renombrarProductoAccion(productoId: string, nombre: string, motivo: string): Promise<ResultadoAccion<{ cambio: boolean }>> {
  return repositorio().renombrarProducto(productoId, nombre, motivo, await quien())
}
/** 0071: Dirección Técnica o el Administrador eligen qué datos de la ficha bloquean aprobar un lote. */
export async function cambiarCamposFichaAccion(campos: CampoFicha[]): Promise<ResultadoAccion> {
  return repositorio().cambiarCamposFichaObligatorios(campos, await quien())
}

// ── Alertas y expediente ────────────────────────────────────────────────────

export async function atenderAlertaAccion(id: string, nota: string | undefined): Promise<ResultadoAccion> {
  return repositorio().atenderAlerta(id, nota, await quien())
}
export async function agregarDocumentoAccion(expedienteId: string, tipo: string, descripcion: string): Promise<ResultadoAccion> {
  return repositorio().agregarDocumento(expedienteId, tipo, descripcion, await quien())
}
export async function agregarFaltanteAccion(expedienteId: string, documento: string, responsable: string): Promise<ResultadoAccion> {
  return repositorio().agregarFaltante(expedienteId, documento, responsable, await quien())
}
export async function resolverFaltanteAccion(faltanteId: string, nota: string | undefined): Promise<ResultadoAccion> {
  return repositorio().resolverFaltante(faltanteId, nota, await quien())
}
export async function cerrarExpedienteAccion(expedienteId: string): Promise<ResultadoAccion> {
  return repositorio().cerrarExpediente(expedienteId, await quien())
}

// ── Apoyo ───────────────────────────────────────────────────────────────────

/** Productos para el selector de líneas (el catálogo real tiene ~500: se busca, no se precarga). */
export async function buscarProductosAccion(consulta: string): Promise<{ id: string; codigo: string; descripcion: string; presentacion?: string }[]> {
  await exigirContexto()
  if (consulta.trim().length < 2) return []
  const p = await repositorio().panorama()
  const ids = buscar(p, consulta, 12).filter((r) => r.tipo === 'producto').map((r) => r.id)
  return ids.map((id) => p.productos.find((x) => x.id === id)!).filter(Boolean)
    .map((x) => ({ id: x.id, codigo: x.codigo, descripcion: x.descripcion, presentacion: x.presentacion }))
}

/** Solo demostración: cambiar de rol sin volver al inicio de sesión (para probar el flujo con varias personas). */
export async function cambiarRolDemoAccion(rol: string): Promise<void> {
  if (!modoDemoActivo()) return
  const r = personaDemoDesdeCookie(rol)
  if (!r) return
  cookies().set(COOKIE_ROL_DEMO, r.clave, { httpOnly: true, sameSite: 'lax', path: '/', maxAge: 60 * 60 * 8 })
}

// ── Piloto F: proveedor «solo mes y año», fecha de un lote y versiones de formatos ──────────────────────

export async function marcarProveedorVencimientoAccion(ruc: string, nombre: string | undefined, soloMesAnio: boolean, motivo: string): Promise<ResultadoAccion> {
  return repositorio().marcarProveedorVencimiento(ruc, nombre, soloMesAnio, motivo, await quien())
}
export async function corregirVencimientoLoteAccion(loteId: string, fecha: string, motivo: string): Promise<ResultadoAccion> {
  return repositorio().corregirVencimientoLote(loteId, fecha, motivo, await quien())
}
export async function aprobarVersionFormatoAccion(formato: FormatoControlado, version: number): Promise<ResultadoAccion> {
  return repositorio().aprobarVersionFormato(formato, version, await quien())
}

/** 0081: corrige la fecha o la hora de un acta ya firmada (recepción u organoléptica); queda el registro con el valor anterior y el motivo. */
export async function ajustarFechaActaAccion(tipo: ActaTipoAjuste, actaId: string, campo: CampoAjuste, valorLocal: string, motivo: string): Promise<ResultadoAccion> {
  const valor = limaAIso(valorLocal)
  if (!valor) return { ok: false, mensaje: 'Escribe la fecha y la hora correctas' }
  return repositorio().ajustarFechaActa(tipo, actaId, campo, valor, motivo, await quien())
}

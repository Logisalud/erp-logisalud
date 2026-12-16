import type { Rol } from './tipos'
import { puedeCrearProducto, puedeEditarRegulatorio } from './permisos'
import { parsearVencimiento } from './fechas'
import { rsNoAplica } from './regulatorio'

export interface EntradaProducto {
  codigo: string
  descripcion: string
  presentacion?: string
  marca?: string
  principioActivo?: string
  unidadMedida?: string
  registroSanitario?: string
  /** Texto tal como lo escribe la persona: 2030-06-30, 30/06/2030 o 06/2030. */
  rsVence?: string
  fabricante?: string
  formaPresentacion?: string
  concentracion?: string
  condicionAlmacenamiento?: string
}

export type ErroresProducto = Partial<Record<keyof EntradaProducto, string>>

/** Validación de la alta (el mismo criterio que la base de datos, pero con mensajes campo por campo). */
export function validarEntradaProducto(e: EntradaProducto): { ok: true; rsVence?: string } | { ok: false; errores: ErroresProducto } {
  const errores: ErroresProducto = {}
  if (!e.codigo?.trim()) errores.codigo = 'Escribe el código del producto.'
  if (!e.descripcion?.trim()) errores.descripcion = 'Escribe el nombre del producto.'
  let rsVence: string | undefined
  if (e.rsVence?.trim()) {
    const f = parsearVencimiento(e.rsVence)
    if (!f) errores.rsVence = 'No entiendo esa fecha. Usa 30/06/2030, 2030-06-30 o 06/2030.'
    else rsVence = f.fecha
  }
  if (e.registroSanitario?.trim() && !rsNoAplica(e.registroSanitario) && !e.rsVence?.trim()) errores.rsVence = 'Falta el vencimiento del registro sanitario.'
  return Object.keys(errores).length ? { ok: false, errores } : { ok: true, rsVence }
}

export function autorizarAltaProducto(roles: readonly Rol[]): string | null {
  return puedeCrearProducto(roles) ? null : 'Solo Dirección Técnica, su asistente y el Administrador dan de alta productos.'
}

/** «Sin material de envase» lo marca solo Dirección Técnica (F3). Devuelve el mensaje de error o null. */
export function autorizarMarcaSinMaterialEnvase(roles: readonly Rol[]): string | null {
  return roles.includes('direccion_tecnica') ? null : 'Solo Dirección Técnica marca un producto como «sin material de envase».'
}

export const esSi = (v: string | undefined) => ['si', 'sí', 'true', '1'].includes((v ?? '').trim().toLowerCase())

export function autorizarEdicionRegulatoria(roles: readonly Rol[]): string | null {
  return puedeEditarRegulatorio(roles) ? null : 'Solo Dirección Técnica (Katia o Sandra) y el Administrador editan los datos regulatorios.'
}

/**
 * 0071 (Gerencia, 27-nov-2026): completar un dato VACÍO no pide motivo; corregir uno que YA tenía valor pide un motivo corto. Sin `actual`/`datos` (llamada antigua)
 * se comporta como antes: el motivo es obligatorio. Devuelve el mensaje de error o null.
 */
export const MENSAJE_MOTIVO_CORREGIR = 'Para corregir un dato que ya tenía valor escribe un motivo corto.'
export function validarMotivoRegulatorio(motivo: string | undefined, actual?: object | undefined, datos?: DatosRegulatorios): string | null {
  if (motivo?.trim()) return null
  if (datos === undefined) return 'Cuéntanos por qué cambia: el motivo es obligatorio.'
  return corrigeDatoExistente(actual, datos) ? MENSAJE_MOTIVO_CORREGIR : null
}

/** ¿La edición cambia algún dato que ya tenía valor? (lo que pide motivo). `sinMaterialEnvase` siempre tiene valor (sí/no). */
export function corrigeDatoExistente(actualObj: object | undefined, datos: DatosRegulatorios): boolean {
  const actual = actualObj as Record<string, unknown> | undefined
  for (const [k, crudo] of Object.entries(datos)) {
    if (crudo === undefined) continue
    const despues = String(crudo).trim()
    if (k === 'sinMaterialEnvase') { if (esSi(despues) !== (actual?.sinMaterialEnvase === true)) return true; continue }
    const antes = actual?.[k] == null ? '' : String(actual[k]).trim()
    if (antes && antes !== despues) return true
  }
  return false
}

/** Un cambio de nombre del producto (0071, excepción PIL-8): queda en `wms.producto_nombre_cambios`. */
export interface CambioNombreProducto { id: string; productoId: string; anterior: string; nuevo: string; usuario: string; ts: string; motivo: string }

/** Solo Katia (direccion_tecnica) y Sandra (asistente_dt) cambian el nombre; pide nombre y motivo (la base exige lo mismo). */
export const puedeRenombrarProducto = (roles: readonly Rol[]) => roles.includes('direccion_tecnica') || roles.includes('asistente_dt')
export function validarNombreProducto(nombre: string | undefined, motivo: string | undefined, roles: readonly Rol[]):
  { ok: true; nombre: string } | { ok: false; mensaje: string; errores?: Record<string, string> } {
  if (!puedeRenombrarProducto(roles)) return { ok: false, mensaje: 'Solo Dirección Técnica (Katia) o su asistente (Sandra) cambian el nombre de un producto.' }
  const n = (nombre ?? '').replace(/\s+/g, ' ').trim()
  const errores: Record<string, string> = {}
  if (!n) errores.nombre = 'Escribe el nombre nuevo del producto.'
  else if (n.length > 200) errores.nombre = 'El nombre tiene más de 200 caracteres.'
  if (!motivo?.trim()) errores.motivo = 'Escribe el motivo del cambio de nombre.'
  if (Object.keys(errores).length) return { ok: false, mensaje: Object.values(errores)[0], errores }
  return { ok: true, nombre: n }
}

/** Los datos regulatorios que se envían a editar (texto tal como lo escribe la persona; vacío = quitar el dato). */
export type DatosRegulatorios = Partial<Record<'registroSanitario' | 'rsVence' | 'formaPresentacion' | 'concentracion' | 'fabricante' | 'condicionAlmacenamiento' | 'presentacion' | 'principioActivo' | 'sinMaterialEnvase', string>>

/** Valida y normaliza una edición: la fecha se convierte a ISO y no se deja un registro sin su vencimiento. */
export function validarEdicionRegulatoria(
  datos: DatosRegulatorios, actual: { registroSanitario?: string; rsVence?: string } | undefined,
): { ok: true; datos: DatosRegulatorios } | { ok: false; errores: Partial<Record<keyof DatosRegulatorios, string>> } {
  const errores: Partial<Record<keyof DatosRegulatorios, string>> = {}
  const out: DatosRegulatorios = { ...datos }
  if (datos.rsVence !== undefined && datos.rsVence.trim()) {
    const f = parsearVencimiento(datos.rsVence)
    if (!f) errores.rsVence = 'No entiendo esa fecha. Usa 30/06/2030, 2030-06-30 o 06/2030.'
    else out.rsVence = f.fecha
  }
  const registro = datos.registroSanitario !== undefined ? datos.registroSanitario.trim() : actual?.registroSanitario
  const vence = datos.rsVence !== undefined ? datos.rsVence.trim() : actual?.rsVence
  if (registro && !rsNoAplica(registro) && !vence) errores.rsVence = 'Falta el vencimiento del registro sanitario.'
  return Object.keys(errores).length ? { ok: false, errores } : { ok: true, datos: out }
}

/** PIL-8: en el piloto los productos se crean en Compras; el WMS no escribe en el catálogo (ni crea productos ni edita presentación o principio activo). */
export const MENSAJE_CATALOGO_EN_COMPRAS = 'En el piloto los productos se crean y se corrigen en Compras: el WMS no escribe en el catálogo. Aquí solo completas sus datos regulatorios.'
export function autorizarEscrituraCatalogo(modoPiloto: boolean): string | null {
  return modoPiloto ? MENSAJE_CATALOGO_EN_COMPRAS : null
}

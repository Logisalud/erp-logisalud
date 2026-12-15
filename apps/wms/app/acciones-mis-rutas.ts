'use server'

import { exigirContexto } from '@/lib/contexto'
import { repositorio } from '@/services/repositorio-actual'
import { EVENTOS_PARADA, armarMotivo, validarDeshacerRechazo, validarEventoParada, validarFoto, type EventoParada } from '@/domain/mis-rutas'
import type { Actor, ResultadoAccion } from '@/services/repositorio'
import { guardarArchivo } from '@/services/archivos'
import type { DatosEventoParada } from '@/services/repositorio-mis-rutas'

async function quien(): Promise<Actor> {
  const ctx = await exigirContexto()
  return { id: ctx.usuario.id, nombre: ctx.usuario.nombre, roles: ctx.roles }
}
const falla = (mensaje: string, errores?: Record<string, string>): ResultadoAccion<never> => ({ ok: false, mensaje, errores })
const texto = (f: FormData, k: string) => String(f.get(k) ?? '').trim()

/**
 * Lo que marca quien conduce en una parada (llegué, entregado, rechazado por el cliente, no se pudo entregar, incidencia). Sin foto por pedido (0080).
 * Las reglas las aplica la base; aquí se valida primero para decir qué falta sin ir y volver.
 */
export async function registrarEventoParadaAccion(f: FormData): Promise<ResultadoAccion<{ retornoPorOriginar: boolean; rutaPendienteDeCierre: boolean }>> {
  const evento = texto(f, 'evento') as EventoParada
  if (!EVENTOS_PARADA.includes(evento)) return falla('Elige qué pasó en esta parada.')
  let motivo = texto(f, 'motivo') || undefined
  if (f.has('motivoElegido')) {
    const m = armarMotivo(evento, texto(f, 'motivoElegido'), texto(f, 'motivo'))
    if (m.error) return falla(m.error, { motivo: m.error })
    motivo = m.motivo
  }
  const datos: DatosEventoParada = { motivo, recibioNombre: texto(f, 'recibioNombre') || undefined, recibioDocumento: texto(f, 'recibioDocumento') || undefined }
  if (evento === 'ENTREGADO') {
    datos.conforme = texto(f, 'conforme') !== 'NO'
    if (!datos.conforme) { datos.tipoDiferencia = (texto(f, 'tipoDiferencia') || undefined) as DatosEventoParada['tipoDiferencia']; datos.detalleDiferencia = texto(f, 'detalleDiferencia') || undefined }
  }
  const errores = validarEventoParada(evento, datos)
  const primero = Object.values(errores)[0]
  if (primero) return falla(primero, errores)
  return repositorio().registrarEventoParada(texto(f, 'paradaId'), evento, datos, await quien())
}

/** El cliente ya aceptó: quien conduce deshace el «Rechazado por el cliente» con un motivo corto (0089). Las reglas las aplica la base. */
export async function deshacerRechazoParadaAccion(f: FormData): Promise<ResultadoAccion<object>> {
  const motivo = texto(f, 'motivo')
  const malo = validarDeshacerRechazo(motivo)
  if (malo) return falla(malo, { motivo: malo })
  return repositorio().deshacerRechazoParada(texto(f, 'paradaId'), motivo, await quien())
}

/** Una foto general de la unidad antes de salir de ruta (0080): se sube al bucket privado y solo se guarda su referencia y su hash. */
export async function registrarFotoUnidadAccion(f: FormData): Promise<ResultadoAccion<object>> {
  const archivo = f.get('foto')
  const foto = archivo instanceof File && archivo.size > 0 ? archivo : null
  const malo = foto ? validarFoto(foto.name, foto.size, foto.type) : 'Toma la foto de la unidad.'
  if (malo || !foto) return falla(malo ?? 'Toma la foto de la unidad.', { foto: malo ?? '' })
  const g = await guardarArchivo('ENTREGAS', foto.name, new Uint8Array(await foto.arrayBuffer()), foto.type || 'image/jpeg')
  return repositorio().registrarFotoUnidad(texto(f, 'rutaId'), { ref: g.ref, nombre: foto.name, hash: g.hash, bytes: foto.size, tipo: foto.type || undefined }, await quien())
}

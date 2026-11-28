// 0073 · Demo de la tarea de traslado a Aprobados y de la firma guardada (misma regla que la migración 0073).
import { tareasDeTraslado } from '@/domain/traslado'
import type { FirmaGuardada } from '@/domain/firmas-pendientes'
import { procesarFirmaPng } from '../firma-imagen'
import { archivosEnMemoria } from '../archivos-memoria'
import { registrar, type EstadoDemo } from './estado'
import { alertar, ahora, nuevoId } from './entradas-demo'
import type { Actor, ResultadoAccion } from '../repositorio'

const tareas = (e: EstadoDemo) => (e.tareasTraslado ??= [])
const firmas = (e: EstadoDemo) => (e.firmasUsuario ??= [])

/** Al aprobarse un lote: una tarea por lote y el aviso inmediato al Jefe de Almacén. */
export function crearTareaTraslado(e: EstadoDemo, o: { numero: string; ingresoLoteId: string; solicitudId?: string }, actor: Actor, creadaEn = ahora()): string | null {
  const saldos = e.panorama.saldos.filter((s) => s.procedenciaId === o.ingresoLoteId && s.estado === 'APROBADO' && s.cantidad > 0
    && e.panorama.posiciones.find((p) => p.id === s.posicionId)?.tipoArea !== 'APROBADOS')
  const cantidad = saldos.reduce((n, s) => n + s.cantidad, 0)
  if (cantidad <= 0 || tareas(e).some((t) => t.actaNumero === o.numero)) return null
  const s0 = saldos[0]
  const id = nuevoId()
  tareas(e).push({ id, actaNumero: o.numero, productoId: s0.productoId, loteId: s0.loteId, propietarioId: s0.propietarioId, procedenciaId: o.ingresoLoteId, creadaEn })
  const prod = e.panorama.productos.find((p) => p.id === s0.productoId)
  const lote = e.panorama.lotes.find((l) => l.id === s0.loteId)
  alertar(e, 'TRASLADO_POR_HACER', 'jefe_almacen',
    `${prod?.descripcion ?? 'Producto'} (lote ${lote?.codigo}, ${cantidad} unidades) ya está Aprobado: muévelo a su ubicación definitiva en Aprobados. Lo mueve un auxiliar o un jefe y lo verifica otra persona.`,
    `traslado-tarea:${id}`, o.solicitudId, s0.productoId, lote?.codigo)
  registrar(e, actor, 'tarea_traslado_creada', 'tareas_traslado', o.numero, `Mover a su ubicación definitiva: lote ${lote?.codigo}, ${cantidad} u`)
  return id
}

/** Cierra las tareas sin nada Aprobado fuera de Aprobados (lo movido ya se verificó) y deja atendido su aviso. */
export function cerrarTareasTraslado(e: EstadoDemo, actor?: Actor) {
  const abiertas = new Set(tareasDeTraslado(e.panorama, tareas(e)).map((t) => t.id))
  for (const t of tareas(e)) {
    if (t.cerradaEn || abiertas.has(t.id)) continue
    t.cerradaEn = ahora()
    for (const a of e.alertas) {
      if (a.estado === 'ABIERTA' && (a as { clave?: string }).clave === `traslado-tarea:${t.id}`) { a.estado = 'ATENDIDA'; a.atendidaEn = ahora(); a.atendidaPor = actor?.nombre; a.nota = 'Trasladado a Aprobados y verificado' }
    }
  }
}

export function tareasTrasladoDemo(e: EstadoDemo) { return structuredClone(tareas(e).filter((t) => !t.cerradaEn)) }

export function miFirmaDemo(e: EstadoDemo, actor: Actor): FirmaGuardada | null {
  const f = firmas(e).find((x) => x.userId === actor.id && x.vigente)
  return f ? { imagenRef: f.imagenRef, imagenHash: f.imagenHash, creadaEn: f.creadaEn } : null
}

/** Guarda o reemplaza la firma de QUIEN TIENE LA SESIÓN (el actor); nunca la de otra persona. */
export function guardarMiFirmaDemo(e: EstadoDemo, imagen: string, actor: Actor): ResultadoAccion {
  if (!actor.id || actor.roles.length === 0) return { ok: false, mensaje: 'Sesión requerida' }
  const png = procesarFirmaPng(imagen)
  if ('error' in png) return { ok: false, mensaje: 'Dibuja tu firma y pulsa «Listo» antes de guardarla', errores: { imagen: 'Dibuja tu firma y pulsa «Listo».' } }
  archivosEnMemoria.set(png.ref, png.bytes)
  const antes = firmas(e).find((x) => x.userId === actor.id && x.vigente)
  if (antes?.imagenRef === png.ref) return { ok: true }
  if (antes) antes.vigente = false
  firmas(e).push({ userId: actor.id, imagenRef: png.ref, imagenHash: png.hash, vigente: true, creadaEn: ahora() })
  registrar(e, actor, antes ? 'firma_reemplazada' : 'firma_guardada', 'firmas_usuario', actor.nombre, antes ? 'Firma reemplazada' : 'Firma guardada en el perfil')
  return { ok: true }
}

/** Lo que queda en el acta: la firma vigente de quien firma (o nada, si todavía no guardó una). */
export function firmaParaActa(e: EstadoDemo, actor: Actor): { imagenRef?: string; imagenHash?: string } {
  const f = miFirmaDemo(e, actor)
  return f ? { imagenRef: f.imagenRef, imagenHash: f.imagenHash } : {}
}

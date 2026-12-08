'use server'

import { exigirContexto } from '@/lib/contexto'
import { repositorio } from '@/services/repositorio-actual'
import type { AsignacionLote } from '@/domain/salidas'
import { MAX_FOTOS_CONFORMIDAD, type ResultadoLineaConformidad, type TipoNoConformidad } from '@/domain/despacho'
import { validarFoto } from '@/domain/mis-rutas'
import { guardarArchivo } from '@/services/archivos'
import type { RepartoBulto } from '@/domain/embalaje'
import type { ItemChecklist, TipoExclusion } from '@/domain/carga'
import type { Actor } from '@/services/repositorio'
import type { CasoAnulacion, RegistroGuiaPanel, TrasladoGuia } from '@/domain/guia-electronica'
import { avisarGuia } from '@/services/avisos-guia'
import { crearPreGuiaDeOrden, anularGuiaConCaso, consultarEstadoGuia, emitirGuiaElectronica, enviarEventosPedidos, probarConexionNubefact, registrarGuiaPanel } from '@/services/guia-electronica'

async function quien(): Promise<Actor> {
  const ctx = await exigirContexto()
  return { id: ctx.usuario.id, nombre: ctx.usuario.nombre, roles: ctx.roles }
}

export async function lotesParaEditarAccion(lineaId: string) { await exigirContexto(); return repositorio().lotesParaEditar(lineaId) }
export async function editarAsignacionAccion(lineaId: string, asignaciones: AsignacionLote[]) { return repositorio().editarAsignacion(lineaId, asignaciones, undefined, await quien()) }
export async function generarOrdenPickingAccion(salidaId: string) { return repositorio().generarOrdenPicking(salidaId, await quien()) }
export async function registrarPickingAccion(ordenLineaId: string, resultado: 'PICKEADA' | 'DISCREPANCIA', nota?: string) { return repositorio().registrarPicking(ordenLineaId, resultado, nota, await quien()) }
export async function proponerReemplazoAccion(ordenLineaId: string) { await exigirContexto(); return repositorio().proponerReemplazo(ordenLineaId) }
export async function resolverDiscrepanciaAccion(ordenLineaId: string, loteId: string, posicionId: string | undefined, nota?: string) { return repositorio().resolverDiscrepancia(ordenLineaId, loteId, posicionId, nota, await quien()) }
export async function darConformidadAccion(ordenLineaId: string, resultado: 'CONFORME' | 'OBSERVADA', nota?: string, tipo?: TipoNoConformidad) { return repositorio().darConformidad(ordenLineaId, resultado, nota, tipo, await quien()) }
export async function conformarOrdenAccion(ordenId: string, lineas: ResultadoLineaConformidad[], bultos: number, nota?: string) {
  const r = await repositorio().conformarOrden(ordenId, lineas, bultos, nota, await quien())
  // Pre-guía: con la conformidad nace la pre-guía (número reservado). Si falla no estorba la conformidad: queda el botón «Crear pre-guía» en la orden.
  if (r.ok) {
    try { const o = await repositorio().obtenerOrdenPicking(ordenId); if (o) await crearPreGuiaDeOrden(o.salidaId) } catch (e) { console.error('[pre-guía] no se pudo crear tras la conformidad', e) }
  }
  return r
}
export async function crearPreGuiaAccion(salidaId: string) { await quien(); return crearPreGuiaDeOrden(salidaId) }
export async function cancelarPreGuiaAccion(salidaId: string, motivo: string) {
  await quien()
  const pre = await repositorio().preGuiaDe(salidaId).catch(() => null)
  const r = await repositorio().cancelarPreGuia(salidaId, motivo)
  if (r.ok && r.cancelada && pre) await avisarGuia('CANCELADA', salidaId, pre.numeroCompleto, motivo)      // quien factura se entera: NO factures
  return r
}
export async function designarPickerAccion(ordenId: string, pickerId: string) { return repositorio().designarPicker(ordenId, pickerId, await quien()) }
export async function reabrirObservadaAccion(ordenLineaId: string, nota?: string) { return repositorio().reabrirObservada(ordenLineaId, nota, await quien()) }

export async function aplicarReservaAccion(loteId: string, motivo: string) { return repositorio().aplicarReserva(loteId, motivo, await quien()) }
export async function quitarReservaAccion(loteId: string, motivo: string) { return repositorio().quitarReserva(loteId, motivo, await quien()) }

export async function registrarGreAccion(salidaId: string, numero: string, nota?: string) { return repositorio().registrarGre(salidaId, numero, nota, await quien()) }
/** Piloto (0036): la guía se emitió en el panel de Nubefact; aquí solo se registra. */
export async function registrarGuiaPanelAccion(salidaId: string, registro: RegistroGuiaPanel) { return registrarGuiaPanel(salidaId, registro, await quien()) }
export async function anularGreAccion(guiaId: string, motivo: string) { return repositorio().anularGre(guiaId, motivo, await quien()) }

export async function embalarSalidaAccion(salidaId: string, reparto: RepartoBulto[]) { return repositorio().embalarSalida(salidaId, reparto, await quien()) }
export async function reabrirEmbalajeAccion(salidaId: string, motivo: string) { return repositorio().reabrirEmbalaje(salidaId, motivo, await quien()) }

export async function guardarChecklistAccion(rutaId: string, items: ItemChecklist[]) { return repositorio().guardarChecklist(rutaId, items, await quien()) }
export async function cargarBultoAccion(rutaId: string, codigo: string) { return repositorio().cargarBulto(rutaId, codigo, await quien()) }
export async function contarBultosCargadosAccion(rutaId: string, salidaId: string, contados: number) { return repositorio().contarBultosCargados(rutaId, salidaId, contados, await quien()) }
export async function retirarBultoAccion(rutaId: string, codigo: string, motivo: string) { return repositorio().retirarBulto(rutaId, codigo, motivo, await quien()) }
export async function excluirPedidoAccion(rutaId: string, salidaId: string, motivo: string, tipo?: TipoExclusion) { return repositorio().excluirPedido(rutaId, salidaId, motivo, await quien(), tipo) }
export async function liberarUnidadAccion(rutaId: string) { return repositorio().liberarUnidad(rutaId, await quien()) }
export async function confirmarSalidaRutaAccion(rutaId: string) { return repositorio().confirmarSalidaRuta(rutaId, await quien()) }

// ── OS-3: guía electrónica, anulación por casos y avisos a Pedidos ────────────────────────────────────────────────────
/** 0076: corregir la dirección y el ubigeo de entrega antes de emitir la guía. */
export async function corregirLlegadaGuiaAccion(salidaId: string, c: { direccion: string; ubigeo: string; motivo: string }) { return repositorio().corregirLlegadaGuia(salidaId, c, await quien()) }
export async function emitirGuiaElectronicaAccion(salidaId: string, traslado: TrasladoGuia) { return emitirGuiaElectronica(salidaId, traslado, await quien()) }
export async function consultarEstadoGuiaAccion(guiaId: string, numero: string, salidaId: string) { return consultarEstadoGuia(guiaId, numero, salidaId, await quien()) }
export async function anularGuiaAccion(guiaId: string, caso: CasoAnulacion, motivo: string) { return anularGuiaConCaso(guiaId, caso, motivo, await quien()) }
/** D-162 a D-164: confirmar y corregir el correlativo de la serie; D-167: probar la conexión con Nubefact. */
export async function confirmarCorrelativoGuiaAccion(serie: string, inicial: number, nota?: string) { return repositorio().confirmarCorrelativoGuia(serie, inicial, nota, await quien()) }
export async function corregirCorrelativoGuiaAccion(serie: string, ultimo: number, motivo: string) { return repositorio().corregirCorrelativoGuia(serie, ultimo, motivo, await quien()) }
export async function probarConexionNubefactAccion() { await exigirContexto(); return probarConexionNubefact() }
export async function reenviarAvisosPedidosAccion(salidaId?: string) { return enviarEventosPedidos(await quien(), salidaId) }

// SA-3: devolver lo picado (cambio o cancelación del pedido) y los controles de la fuente demo
export async function ejecutarDevolucionPickingAccion(salidaId: string) { return repositorio().ejecutarDevolucionPicking(salidaId, await quien()) }
export async function verificarDevolucionPickingAccion(salidaId: string) { return repositorio().verificarDevolucionPicking(salidaId, await quien()) }

/** 0060: «Tomar para conformidad»: mientras la tengas tomada, nadie más da la conformidad; la suelta quien la tomó (o un Jefe, si alguien la dejó tomada). El Jefe no la asigna. */
export async function tomarParaConformidadAccion(ordenId: string) { return repositorio().tomarParaConformidad(ordenId, await quien()) }
export async function soltarConformidadAccion(ordenId: string) { return repositorio().soltarConformidad(ordenId, await quien()) }

/** 0081: quien da la conformidad adjunta fotos de la mercadería (una o varias de una vez). Devuelve cuántas se guardaron. */
export async function registrarFotosConformidadAccion(f: FormData): Promise<{ ok: true; guardadas: number } | { ok: false; mensaje: string }> {
  const actor = await quien()
  const ordenId = String(f.get('ordenId') ?? '')
  const fotos = f.getAll('fotos').filter((x): x is File => x instanceof File && x.size > 0)
  if (!fotos.length) return { ok: false, mensaje: 'Elige o toma al menos una foto.' }
  if (fotos.length > MAX_FOTOS_CONFORMIDAD) return { ok: false, mensaje: `Sube hasta ${MAX_FOTOS_CONFORMIDAD} fotos a la vez.` }
  for (const foto of fotos) { const malo = validarFoto(foto.name, foto.size, foto.type); if (malo) return { ok: false, mensaje: `${foto.name}: ${malo.replace('de la unidad', 'de la mercadería')}` } }
  let guardadas = 0
  for (const foto of fotos) {
    const g = await guardarArchivo('CONFORMIDAD', foto.name, new Uint8Array(await foto.arrayBuffer()), foto.type || 'image/jpeg')
    const r = await repositorio().registrarFotoConformidad(ordenId, { ref: g.ref, nombre: foto.name, hash: g.hash, bytes: foto.size, tipo: foto.type || undefined }, actor)
    if (!r.ok) return { ok: false, mensaje: guardadas ? `Se guardaron ${guardadas}; la siguiente no: ${r.mensaje}` : r.mensaje }
    guardadas += 1
  }
  return { ok: true, guardadas }
}

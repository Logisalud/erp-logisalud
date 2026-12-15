// «Mis rutas» en la demostración (memoria): mismas reglas que la migración 0043 (`wms.mis_rutas_del_dia` y `wms.registrar_evento_parada`).
import { datosParaLsFr, quedoSinEntregar, estadoDeParada, esTerminal, eventosVigentes, motivoNoSePuede, validarDeshacerRechazo, puedeFotografiarUnidad, RUTA_PERMITE_MARCAR, todasResueltas, validarEventoParada, type EventoParada, type EventoParadaVista, type ParadaMia, type RutaMia } from '@/domain/mis-rutas'
import { puedeVerMisRutas } from '@/domain/mis-rutas'
import { condicionDeParada, guiaPorSalida } from '@/domain/ruta-del-dia'
import type { ExtrasLsFr } from '@/domain/ls-fr-43-03'
import { claveDeOrden } from '@/domain/rutas'
import { alertar, ahora, estadoE, falla, nuevoId } from './entradas-demo'
import { desp, type RutaDemo } from './despacho-demo'
import { registrar, type EstadoDemo } from './estado'
import { PilotoDemo } from './piloto-demo'
import { avisarDesdeLaRuta, casoDeLaOrdenDesde } from './devoluciones-estado'
import type { Actor, ResultadoAccion } from '../repositorio'
import type { DatosEventoParada, RepositorioMisRutas } from '../repositorio-mis-rutas'
import type { ArchivoGuardado } from '../repositorio-cierre-ruta'

interface EventoGuardado extends EventoParadaVista { paradaId: string; rutaId: string; por: string; fotoRef?: string; fotoHash?: string; deshaceEvento?: string }
const eventos = (e: EstadoDemo): EventoGuardado[] => ((e as EstadoDemo & { eventosParada?: EventoGuardado[] }).eventosParada ??= [])
interface FotoUnidadGuardada { id: string; rutaId: string; hora: string; fotoNombre?: string; fotoRef: string; fotoHash: string; por: string }
const fotosUnidad = (e: EstadoDemo): FotoUnidadGuardada[] => ((e as EstadoDemo & { fotosUnidad?: FotoUnidadGuardada[] }).fotosUnidad ??= [])

export class MisRutasDemo extends PilotoDemo implements RepositorioMisRutas {
  private suya(e: EstadoDemo, r: RutaDemo, actor: Actor): boolean {
    const d = desp(e)
    return [r.conductorId, r.auxiliarId].some((id) => id && d.personal.find((p) => p.id === id)?.usuarioId === actor.id)
  }

  async misRutas(actor: Actor, fecha?: string): Promise<RutaMia[]> {
    const e = estadoE(); await this.sembrarDespacho(e)
    if (!puedeVerMisRutas(actor.roles)) return []
    const dia = fecha ?? e.panorama.hoy
    const panorama = await this.panoramaRutas()
    const guias = guiaPorSalida(await this.listarGuias())
    return panorama.rutas
      .filter((v) => v.fecha === dia && ['LIBERADA', 'EN_RUTA', 'PENDIENTE_CIERRE', 'CERRADA'].includes(v.estado))
      .filter((v) => { const r = desp(e).rutas.find((x) => x.id === v.id); return !!r && this.suya(e, r, actor) })
      .map((v) => this.rutaMiaDe(e, v, guias))
  }

  async rutaComoLaVeElTransportista(rutaId: string): Promise<RutaMia | null> {
    const e = estadoE(); await this.sembrarDespacho(e)
    const v = (await this.panoramaRutas()).rutas.find((x) => x.id === rutaId)
    if (!v) return null
    return { ...this.rutaMiaDe(e, v, guiaPorSalida(await this.listarGuias())), puedeMarcar: false }
  }

  private rutaMiaDe(e: EstadoDemo, v: Awaited<ReturnType<MisRutasDemo['panoramaRutas']>>['rutas'][number], guias: Map<string, string>): RutaMia {
    const puedeMarcar = RUTA_PERMITE_MARCAR.includes(v.estado)
    const paradas: ParadaMia[] = v.paradas.map((p) => {
      const ev = eventos(e).filter((x) => x.paradaId === p.id).map(({ paradaId: _a, rutaId: _b, por: _c, fotoRef: _d, fotoHash: _e, deshaceEvento: _f, ...x }) => x as EventoParadaVista)
      return { id: p.id, secuencia: p.secuencia, cliente: p.cliente, direccion: p.direccion, distrito: p.distrito, ventanaCita: p.ventanaCita, pedidoNumero: p.pedidoNumero || undefined, ordenNumero: p.salidaNumero, unidades: p.unidades, telefono: p.telefono, condicion: condicionDeParada(p.tipoOrden), guia: (p.salidaId && guias.get(p.salidaId)) || undefined, representante: p.vendedor, formaPago: p.condicionPago, eventos: ev, estado: estadoDeParada(ev) }
    })
    return { id: v.id, numero: v.numero, fecha: v.fecha, estado: v.estado, vehiculo: v.vehiculo?.placa, conductor: v.conductor?.nombre, auxiliar: v.auxiliar?.nombre, paradas, puedeMarcar,
      fotosUnidad: fotosUnidad(e).filter((f) => f.rutaId === v.id).map((f) => ({ id: f.id, hora: f.hora, fotoNombre: f.fotoNombre })) }
  }

  async registrarFotoUnidad(rutaId: string, foto: ArchivoGuardado, actor: Actor): Promise<ResultadoAccion<object>> {
    const e = estadoE(); await this.sembrarDespacho(e)
    if (!puedeVerMisRutas(actor.roles)) return falla('No tienes permiso para registrar la foto de la unidad')
    const r = desp(e).rutas.find((x) => x.id === rutaId)
    if (!r) return falla('No encontramos esa ruta')
    if (!this.suya(e, r, actor)) return falla('Esa ruta no es tuya')
    if (!puedeFotografiarUnidad(r.estado)) return falla('La foto de la unidad se toma antes de salir (ruta liberada o recién en ruta)')
    fotosUnidad(e).push({ id: nuevoId(), rutaId, hora: ahora(), fotoNombre: foto.nombre, fotoRef: foto.ref, fotoHash: foto.hash, por: actor.id })
    registrar(e, actor, 'foto_unidad', 'rutas', rutaId, `Foto de la unidad · ${r.numero}`)
    return { ok: true }
  }

  async registrarEventoParada(paradaId: string, evento: EventoParada, datos: DatosEventoParada, actor: Actor): Promise<ResultadoAccion<{ retornoPorOriginar: boolean; rutaPendienteDeCierre: boolean }>> {
    const e = estadoE(); await this.sembrarDespacho(e)
    if (!puedeVerMisRutas(actor.roles)) return falla('No tienes permiso para registrar entregas')
    const r = desp(e).rutas.find((x) => x.paradas.some((p) => p.id === paradaId && p.activa))
    if (!r) return falla('No encontramos esa parada')
    if (!this.suya(e, r, actor)) return falla('Esa parada no es de una ruta tuya')
    const v = (await this.panoramaRutas()).rutas.find((x) => x.id === r.id)!
    const pv = v.paradas.find((p) => p.id === paradaId)!
    const previos = eventos(e).filter((x) => x.paradaId === paradaId)
    const estado = estadoDeParada(previos)
    const no = evento === 'FOTO_PEDIDO' ? 'Ya no se toma foto por pedido: toma una sola foto de la unidad antes de salir' : motivoNoSePuede(evento, estado, RUTA_PERMITE_MARCAR.includes(r.estado))
    if (no) return falla(no)
    const errores = validarEventoParada(evento, { motivo: datos.motivo, recibioNombre: datos.recibioNombre, recibioDocumento: datos.recibioDocumento, conforme: datos.conforme, tipoDiferencia: datos.tipoDiferencia })
    const primero = Object.values(errores)[0]
    if (primero) return falla(primero, errores)
    eventos(e).push({
      id: nuevoId(), paradaId, rutaId: r.id, evento, motivo: datos.motivo?.trim() || undefined,
      recibioNombre: evento === 'ENTREGADO' ? datos.recibioNombre!.trim() : undefined, recibioDocumento: evento === 'ENTREGADO' ? datos.recibioDocumento!.trim() : undefined,
      conforme: evento === 'ENTREGADO' ? (datos.conforme ?? true) : undefined, tipoDiferencia: evento === 'ENTREGADO' && datos.conforme === false ? datos.tipoDiferencia : undefined, detalleDiferencia: evento === 'ENTREGADO' && datos.conforme === false ? datos.detalleDiferencia?.trim() || undefined : undefined,
      hora: ahora(), por: actor.id,
    })
    let retornoPorOriginar = false
    if (evento === 'NO_ENTREGADO' || evento === 'RECHAZADO') {
      retornoPorOriginar = true
      alertar(e, 'RETORNO_POR_ORIGINAR', 'jefe_transporte', `${evento === 'RECHAZADO' ? 'Rechazado por el cliente' : 'No se pudo entregar'} en la ruta ${r.numero} (${pv.cliente}): ${datos.motivo!.trim()}. Origina el retorno desde su Orden de Salida (Devoluciones).`, `retorno-parada:${paradaId}`)
      // 0089: a Natalia le llega en el momento, aunque después el caso se apruebe solo
      if (evento === 'RECHAZADO') avisarDesdeLaRuta(e, 'RECHAZO_EN_RUTA', `Rechazado por el cliente en la ruta ${r.numero}: ${pv.cliente}${pv.pedidoNumero ? ` (pedido ${pv.pedidoNumero})` : ''}. Motivo: ${datos.motivo!.trim()}. Si hablas con el cliente y lo acepta, el conductor puede deshacer el rechazo mientras la ruta no esté cerrada.`)
    }
    // todas las paradas con resultado → la ruta queda pendiente de cierre (la cierra el Jefe de Transporte como siempre)
    let rutaPendienteDeCierre = false
    if (esTerminal(evento) && r.estado === 'EN_RUTA') {
      const todas = r.paradas.filter((p) => p.activa).map((p) => ({ estado: estadoDeParada(eventos(e).filter((x) => x.paradaId === p.id)) }))
      if (todasResueltas(todas)) { r.estado = 'PENDIENTE_CIERRE'; rutaPendienteDeCierre = true }
    }
    registrar(e, actor, 'parada_evento', 'ruta_paradas', paradaId, `${evento} · ${r.numero}`, datos.motivo)
    return { ok: true, retornoPorOriginar, rutaPendienteDeCierre }
  }

  async deshacerRechazoParada(paradaId: string, motivo: string, actor: Actor): Promise<ResultadoAccion<object>> {
    const e = estadoE(); await this.sembrarDespacho(e)
    if (!puedeVerMisRutas(actor.roles)) return falla('No tienes permiso para registrar entregas')
    const r = desp(e).rutas.find((x) => x.paradas.some((p) => p.id === paradaId && p.activa))
    if (!r) return falla('No encontramos esa parada')
    if (!this.suya(e, r, actor)) return falla('Esa parada no es de una ruta tuya')
    if (!RUTA_PERMITE_MARCAR.includes(r.estado)) return falla('La ruta ya se cerró: el rechazo ya no se puede deshacer')
    const rechazo = eventosVigentes(eventos(e).filter((x) => x.paradaId === paradaId)).filter((x) => x.evento === 'RECHAZADO').pop()
    if (!rechazo) return falla('Esta parada no tiene un rechazo para deshacer')
    const malo = validarDeshacerRechazo(motivo)
    if (malo) return falla(malo, { motivo: malo })
    const pr = r.paradas.find((p) => p.id === paradaId)!
    const caso = pr.salidaId ? casoDeLaOrdenDesde(e, pr.salidaId, rechazo.hora) : undefined
    if (caso) return falla(`Ya se abrió el caso de devolución ${caso.numero} por este rechazo: ya no se deshace desde aquí (habla con Natalia o el gestor de devoluciones)`)
    eventos(e).push({ id: nuevoId(), paradaId, rutaId: r.id, evento: 'RECHAZO_DESHECHO', motivo: motivo.trim(), hora: ahora(), por: actor.id, deshaceEvento: rechazo.id })
    if (r.estado === 'PENDIENTE_CIERRE') r.estado = 'EN_RUTA'
    for (const a of e.alertas) if (a.estado === 'ABIERTA' && (a as { clave?: string }).clave === `retorno-parada:${paradaId}`) { a.estado = 'ATENDIDA'; a.atendidaEn = ahora(); a.atendidaPor = actor.nombre; a.nota = `Rechazo deshecho por el conductor: ${motivo.trim()}` }
    const cliente = (await this.panoramaRutas()).rutas.find((x) => x.id === r.id)?.paradas.find((p) => p.id === paradaId)?.cliente ?? 'el cliente'
    avisarDesdeLaRuta(e, 'RECHAZO_DESHECHO', `Rechazo deshecho en la ruta ${r.numero} (${cliente}): ${motivo.trim()}. El conductor puede marcarlo como entregado.`)
    registrar(e, actor, 'parada_rechazo_deshecho', 'ruta_paradas', paradaId, `Rechazo deshecho · ${r.numero}`, motivo.trim())
    return { ok: true }
  }

  /** Lo que marcó quien conduce alimenta el LS-FR.43.03: hora de entrega y observaciones por parada. */
  protected override extrasLsFr(e: EstadoDemo, r: RutaDemo): ExtrasLsFr {
    const base = super.extrasLsFr(e, r)
    const horaEntrega: Record<string, string> = { ...(base.horaEntrega ?? {}) }
    const observaciones: Record<string, string> = { ...(base.observaciones ?? {}) }
    const noEntregadas: string[] = []
    for (const p of r.paradas.filter((x) => x.activa)) {
      const clave = p.pedidoId ?? (p.salidaId ? claveDeOrden(p.salidaId) : undefined)
      if (!clave) continue
      if (p.salidaId && ((desp(e).carga ?? {})[r.id]?.exclusiones ?? []).some((x) => x.salidaId === p.salidaId)) noEntregadas.push(clave)
      const propios = eventos(e).filter((x) => x.paradaId === p.id)
      const d = datosParaLsFr(propios)
      if (quedoSinEntregar(propios)) noEntregadas.push(clave)
      if (d.horaEntrega) horaEntrega[clave] = d.horaEntrega
      if (d.observaciones) observaciones[clave] = d.observaciones
    }
    return { ...base, horaEntrega, observaciones, noEntregadas }
  }
}

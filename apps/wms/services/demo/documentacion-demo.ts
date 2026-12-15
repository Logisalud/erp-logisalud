// S6b en memoria (modo demostración): guía de remisión registrada a mano y paquete documental. Mismas reglas que la migración 0019.
import { guardiaDeOrden } from './cambio-pedido-demo'
import {
  faltantesDelPaquete, motivoNoPuedeRegistrarGuia, normalizarNumeroGre, paqueteDeItemsCompleto, validarNumeroGre, puedeRegistrarDocumentacion,
  type GuiaVista, type ItemPaquete, type LineaGuia, type PaqueteSalida,
} from '@/domain/documentacion'
import { etapaDeSalida, type SalidaResumen } from '@/domain/despacho'
import {
  FACTURA_ANULACION_DIRECTA_DIAS, motivoDeTraslado, normalizarGuiaModo, validarLlegadaCorregida, validarRegistroGuiaPanel, motivoNoPuedeAnular, puedeEmitirGuia,
  type CasoAnulacion, type DatosGuia, type EstadoSunat, type EventoPedidos, type GuiaModo, type ModoNubefact, type RegistroGuiaPanel, type RespuestaConsulta, type RespuestaEmision, type TipoEventoPedidos, type TrasladoGuia,
} from '@/domain/guia-electronica'
import { registrar, type EstadoDemo } from './estado'
import { alertar, ahora, estadoE, falla, nuevoId } from './entradas-demo'
import { claveDeParada, desp, type NumeracionSerieDemo, type RutaDemo, type SalidaDemo } from './despacho-demo'
import {
  MENSAJE_PILOTO_SIN_CORRELATIVO_REAL, MENSAJE_SIN_CORRELATIVO, MENSAJE_SIN_PERMISO_NUMERACION, mensajeGuiaEnCurso, mensajeSerieConfirmada, puedeAdministrarNumeracion, validarCorrelativoInicial, type EstadoCorrelativo,
} from '@/domain/numeracion-guias'
import type { ExtrasLsFr } from '@/domain/ls-fr-43-03'
import { detalleUsoConductor } from '@/domain/conductor-documentos'
import { pk } from './picking-demo'
import { DocumentosDemo } from './documentos-demo'
import { modoPilotoDemo } from './piloto-estado'
import type { GuiaFila } from '@/domain/guias-busqueda'
import { estadoDePreGuia, numeroDePreGuia, type PreGuiaVista } from '@/domain/pre-guia'
import type { IntercambioNumero, RepositorioDocumentacion } from '../repositorio-documentacion'
import type { Actor, ResultadoAccion } from '../repositorio'
import { eventosVigentes, type EventoParada } from '@/domain/mis-rutas'

const guias = (e: EstadoDemo) => (desp(e).guias ??= [])
const bultosDeSalidaVivos = (e: EstadoDemo, salidaId: string) => (desp(e).bultos ?? []).filter((b) => b.salidaId === salidaId && b.estado === 'EMBALADO')
const bultosDeSalida = (e: EstadoDemo, salidaId: string) => bultosDeSalidaVivos(e, salidaId).length
const bultosCodigos = (e: EstadoDemo, salidaId: string) => bultosDeSalidaVivos(e, salidaId).map((b) => b.codigo)
type NumeroDemo = NumeracionSerieDemo['numeros'][number]
const fueEnviado = (x: NumeroDemo) => (x as { enviado?: boolean }).enviado === true
/** 0066: un número devuelto (LIBERADO) o de una pre-guía cancelada que nunca se envió a Nubefact (SIN_USAR sin envío) lo toma primero la siguiente pre-guía o guía: sin huecos. */
const numeroLibre = (n: NumeracionSerieDemo): NumeroDemo | undefined =>
  n.numeros.filter((x) => x.estado === 'LIBERADO' || (x.estado === 'SIN_USAR' && !fueEnviado(x))).sort((a, b) => a.numero - b.numero)[0]
/** Una pre-guía cancelada después de un intento de envío no se reutiliza sola: hay que revisar en Nubefact si la recibió. */
const numeroPorRevisar = (x: NumeroDemo) => x.estado === 'SIN_USAR' && fueEnviado(x)

/** ¿Todas las líneas de la orden vigente están conformes? */
export function salidaConforme(e: EstadoDemo, salidaId: string): boolean {
  const o = pk(e).ordenes.find((x) => x.salidaId === salidaId && x.estado !== 'CANCELADA')
  return !!o && o.lineas.length > 0 && o.lineas.every((l) => l.conformidad === 'CONFORME')
}

export class DocumentacionDemo extends DocumentosDemo implements RepositorioDocumentacion {
  private guiaVigente(e: EstadoDemo, salidaId: string) { return guias(e).find((g) => g.salidaId === salidaId && g.guia.estado === 'VIGENTE')?.guia }

  private rucYEntrega(e: EstadoDemo, s: SalidaDemo) {
    const fila = e.pedidos?.filas.find((f) => f.vigente && f.snapshot.pedidoId === s.pedidoId)
    const ruta = desp(e).rutas.find((r) => r.estado !== 'CANCELADA' && r.paradas.some((p) => p.activa && p.salidaId === s.id))
    // SA-2: en una orden manual el cliente es el que se escribió (venta) o el propietario (por cuenta de un cliente)
    const prop = s.tipo === 'CLIENTE' ? e.panorama.propietarios.find((p) => p.id === s.propietarioId) : undefined
    return {
      ruc: fila?.snapshot.cliente.ruc || s.clienteManual?.ruc || prop?.ruc || undefined, entrega: ruta?.fecha, pedidoNumero: fila?.snapshot.numero ?? s.pedidoNumero,
      cliente: fila?.snapshot.cliente.nombre ?? s.clienteManual?.razonSocial ?? prop?.razonSocial,
    }
  }

  private async itemsDe(e: EstadoDemo, s: SalidaDemo, ruc: string | undefined, entrega: string | undefined): Promise<ItemPaquete[]> {
    const items = new Map<string, ItemPaquete>()
    for (const r of desp(e).reservas) {
      const l = s.lineas.find((x) => x.id === r.lineaId)
      if (!l || r.estado === 'LIBERADA') continue
      const clave = `${l.id}|${r.loteId}`
      const prev = items.get(clave)
      if (prev) { prev.cantidad += r.cantidad; continue }
      const lt = e.panorama.lotes.find((x) => x.id === r.loteId)
      const p = e.panorama.productos.find((x) => x.id === r.productoId)
      items.set(clave, { lineaId: l.id, productoId: r.productoId, productoCodigo: p?.codigo ?? '', producto: p?.descripcion ?? '', loteId: r.loteId, lote: lt?.codigo ?? r.loteId, cantidad: r.cantidad, requisitos: await this.requisitosDocumentales(r.loteId, ruc, entrega) })
    }
    return [...items.values()].sort((a, b) => a.productoCodigo.localeCompare(b.productoCodigo) || a.lote.localeCompare(b.lote))
  }

  private lineasDeGuia(e: EstadoDemo, salidaId: string): LineaGuia[] {
    const o = pk(e).ordenes.find((x) => x.salidaId === salidaId && x.estado !== 'CANCELADA')
    const por = new Map<string, LineaGuia>()
    for (const l of o?.lineas ?? []) {
      if (l.conformidad !== 'CONFORME' || l.cantidad <= 0) continue
      const lt = e.panorama.lotes.find((x) => x.id === l.loteId); const p = e.panorama.productos.find((x) => x.id === l.productoId)
      const k = `${l.productoId}|${l.loteId}`
      const a = por.get(k) ?? { productoCodigo: p?.codigo ?? '', producto: p?.descripcion ?? '', lote: lt?.codigo ?? '', vence: lt?.vence ?? null, cantidad: 0 }
      a.cantidad += l.cantidad; por.set(k, a)
    }
    return [...por.values()].sort((a, b) => a.productoCodigo.localeCompare(b.productoCodigo) || (a.vence ?? '').localeCompare(b.vence ?? '') || a.lote.localeCompare(b.lote))
  }

  async paqueteSalida(salidaId: string): Promise<PaqueteSalida | null> {
    const e = estadoE(); await this.sembrarDespacho(e)
    const s = desp(e).salidas.find((x) => x.id === salidaId)
    if (!s) return null
    const ctx = this.rucYEntrega(e, s)
    const items = await this.itemsDe(e, s, ctx.ruc, ctx.entrega)
    const perfil = ctx.ruc ? (await this.panoramaDocumentos()).perfiles.find((p) => p.ruc === ctx.ruc) : undefined
    return structuredClone({
      salidaId: s.id, salidaNumero: s.numero, pedidoNumero: ctx.pedidoNumero, cliente: ctx.cliente, ruc: ctx.ruc, conforme: salidaConforme(e, s.id),
      guia: this.guiaVigente(e, s.id), guiasAnuladas: guias(e).filter((g) => g.salidaId === s.id && g.guia.estado === 'ANULADA').map((g) => g.guia),
      items, completo: paqueteDeItemsCompleto(items), faltantes: faltantesDelPaquete(items), copias: perfil?.copias ?? 1,
    })
  }

  async listarGuias(): Promise<GuiaFila[]> {
    const e = estadoE(); await this.sembrarDespacho(e)
    const filas: GuiaFila[] = []
    for (const { guia: g, salidaId } of guias(e)) {
      const s = desp(e).salidas.find((x) => x.id === salidaId)
      if (!s) continue
      const ctx = this.rucYEntrega(e, s)
      const ruta = desp(e).rutas.find((r) => r.estado !== 'CANCELADA' && r.paradas.some((p) => p.activa && p.salidaId === s.id))
      const unidades = g.lineas.reduce((t, l) => t + l.cantidad, 0)
      filas.push({
        id: g.id, numero: g.numero, salidaId, salidaNumero: s.numero, pedidoNumero: ctx.pedidoNumero, tipoOrden: s.tipo, rolDestinatario: s.tipo === 'PROVEEDOR' ? 'PROVEEDOR' : 'CLIENTE',
        destinatario: ctx.cliente, ruc: ctx.ruc, rutaNumero: ruta?.numero, placa: g.placa, conductor: ruta?.conductorId ? desp(e).personal.find((p) => p.id === ruta.conductorId)?.nombre : undefined,
        fecha: g.fechaEmision ?? g.registradaEn.slice(0, 10), fechaTraslado: g.fechaInicio ?? g.fechaTraslado, bultos: g.bultos, pesoKg: g.pesoKg, unidades, origen: g.origen, entorno: g.entorno, estadoSunat: g.estadoSunat,
        anulada: g.estado === 'ANULADA', motivoAnulacion: g.anuladaMotivo, enlace: g.enlace, registradaPor: g.registradaPor,
      })
    }
    // pre-guías todavía sin enviar (con el número reservado) y las canceladas
    for (const x of this.numeracionDe(e, 'TTT1')?.numeros ?? []) {
      if (!x.preGuia || (x.estado !== 'RESERVADO' && x.estado !== 'SIN_USAR')) continue
      const s = desp(e).salidas.find((y) => y.id === x.salidaId)
      if (!s) continue
      const ctx = this.rucYEntrega(e, s)
      const ruta = desp(e).rutas.find((r) => r.estado !== 'CANCELADA' && r.paradas.some((p) => p.activa && p.salidaId === s.id))
      const placa = ruta?.vehiculoId ? desp(e).vehiculos.find((v) => v.id === ruta.vehiculoId)?.placa : undefined
      const conductor = ruta?.conductorId ? desp(e).personal.find((p) => p.id === ruta.conductorId)?.nombre : undefined
      const estado = estadoDePreGuia({ cancelada: x.estado === 'SIN_USAR', placa, conductor })
      filas.push({
        id: `pre-${x.numero}`, numero: numeroDePreGuia('TTT1', x.numero), salidaId: s.id, salidaNumero: s.numero, pedidoNumero: ctx.pedidoNumero, tipoOrden: s.tipo, rolDestinatario: s.tipo === 'PROVEEDOR' ? 'PROVEEDOR' : 'CLIENTE',
        destinatario: ctx.cliente, ruc: ctx.ruc, rutaNumero: ruta?.numero, placa, conductor, fecha: ruta?.fecha ?? e.panorama.hoy, origen: 'NUBEFACT', anulada: false, preGuia: estado === 'ENVIADA' ? undefined : estado,
        motivoAnulacion: x.estado === 'SIN_USAR' ? x.motivo : undefined,
      })
    }
    return structuredClone(filas.sort((a, b) => b.fecha.localeCompare(a.fecha) || b.numero.localeCompare(a.numero)))
  }

  async registrarGre(salidaId: string, numero: string, nota: string | undefined, actor: Actor, _archivoRef?: string): Promise<ResultadoAccion<{ id: string }>> {
    const e = estadoE(); await this.sembrarDespacho(e)
    const s = desp(e).salidas.find((x) => x.id === salidaId)
    if (!s) return falla('No encontramos esa salida')
    const bloqueado = guardiaDeOrden(e, s.id); if (bloqueado) return falla(bloqueado)
    const bloqueo = motivoNoPuedeRegistrarGuia(actor.roles, { conforme: salidaConforme(e, s.id), guia: this.guiaVigente(e, s.id) })
    if (bloqueo) return falla(bloqueo)
    if (s.estado !== 'ABIERTA' && !this.guiaDeReemplazoPosible(e, s)) return falla('La salida ya no está abierta')
    const err = validarNumeroGre(numero)
    if (err) return falla(err, { numero: err })
    const n = normalizarNumeroGre(numero)
    if (guias(e).some((g) => g.guia.estado === 'VIGENTE' && g.guia.numero === n)) return falla(`La guía ${n} ya está registrada en otra salida`, { numero: 'Ese número ya está en otra salida.' })
    const ruta = desp(e).rutas.find((r) => r.estado !== 'CANCELADA' && r.paradas.some((p) => p.activa && p.salidaId === s.id))
    const placa = ruta?.vehiculoId ? desp(e).vehiculos.find((v) => v.id === ruta.vehiculoId)?.placa : undefined
    const guia: GuiaVista = { id: nuevoId(), numero: n, estado: 'VIGENTE', lineas: this.lineasDeGuia(e, s.id), placa, fechaTraslado: ruta?.fecha, nota: nota?.trim() || undefined, registradaPor: actor.nombre, registradaEn: ahora(), origen: s.tipo === 'CLIENTE' ? 'CLIENTE' : 'MANUAL', bultos: s.bultosConformidad }
    guias(e).push({ id: guia.id, salidaId: s.id, guia })
    this.encolarEvento(e, s, guia, 'GUIA_EMITIDA')
    registrar(e, actor, 'gre_registrada', 'guias_remision', guia.id, `Guía ${n} · ${s.numero}`)
    return { ok: true, id: guia.id }
  }

  /** D-191 (espejo de `wms._guia_de_reemplazo_posible`): una salida ya confirmada acepta una guía nueva solo si tuvo una guía y ninguna está vigente. */
  private guiaDeReemplazoPosible(e: EstadoDemo, s: SalidaDemo): boolean {
    return s.estado === 'CONFIRMADA' && guias(e).some((g) => g.salidaId === s.id && g.guia.estado === 'ANULADA') && !this.guiaVigente(e, s.id)
  }

  /** D-191: la orden ya salió, su guía se anuló y no hay otra vigente. */
  private faltaGuiaVigente(e: EstadoDemo, s: SalidaDemo): boolean {
    return s.estado === 'CONFIRMADA' && guias(e).some((g) => g.salidaId === s.id && g.guia.estado === 'ANULADA') && !this.guiaVigente(e, s.id)
  }

  /** Piloto (0036): quién emite la guía en la demo. Por defecto `WMS` (lo de siempre); `WMS_DEMO_GUIA_MODO=PANEL` o `fijarGuiaModo` lo cambian. */
  guiaModo(e: EstadoDemo = estadoE()): GuiaModo { return desp(e).guiaModo ?? normalizarGuiaModo(process.env.WMS_DEMO_GUIA_MODO) }
  fijarGuiaModo(modo: GuiaModo) { desp(estadoE()).guiaModo = modo }

  /** Espejo de `wms.registrar_guia_panel` (0036). */
  async registrarGuiaPanel(salidaId: string, r: RegistroGuiaPanel, actor: Actor): Promise<ResultadoAccion<{ id: string; numero: string }>> {
    const e = estadoE(); await this.sembrarDespacho(e)
    if (!puedeRegistrarDocumentacion(actor.roles)) return falla('No tienes permiso para registrar la guía de remisión')
    if (this.guiaModo(e) !== 'PANEL') return falla('Ahora el WMS emite las guías con Nubefact: no se registran las que salen del panel')
    const s = desp(e).salidas.find((x) => x.id === salidaId)
    if (!s) return falla('No encontramos esa salida')
    const bloqueado = guardiaDeOrden(e, s.id); if (bloqueado) return falla(bloqueado)
    if (s.estado !== 'ABIERTA' && !this.guiaDeReemplazoPosible(e, s)) return falla('La salida ya no está abierta')
    const errores = validarRegistroGuiaPanel(r, new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' }))
    const [campo, mensaje] = Object.entries(errores)[0] ?? []
    if (campo) return falla(mensaje!, errores as Record<string, string>)
    const n = normalizarNumeroGre(r.numero)
    const bloqueo = motivoNoPuedeRegistrarGuia(actor.roles, { conforme: salidaConforme(e, s.id), guia: this.guiaVigente(e, s.id) })
    if (bloqueo) return falla(bloqueo)
    if (guias(e).some((g) => g.guia.numero === n)) return falla(`La guía ${n} ya está registrada (vigente o anulada): un número emitido en el panel no se repite`, { numero: 'Ese número ya está registrado.' })
    const ruta = desp(e).rutas.find((x) => x.estado !== 'CANCELADA' && x.paradas.some((p) => p.activa && p.salidaId === s.id))
    const placa = ruta?.vehiculoId ? desp(e).vehiculos.find((v) => v.id === ruta.vehiculoId)?.placa : undefined
    const guia: GuiaVista = {
      id: nuevoId(), numero: n, estado: 'VIGENTE', lineas: this.lineasDeGuia(e, s.id), placa, fechaTraslado: ruta?.fecha, nota: r.nota?.trim() || undefined, registradaPor: actor.nombre, registradaEn: ahora(),
      origen: 'PANEL', enlace: r.enlace?.trim() || undefined, estadoSunat: r.estado, fechaEmision: r.fechaEmision, bultos: s.bultosConformidad,
    }
    guias(e).push({ id: guia.id, salidaId: s.id, guia })
    this.alCrearGuia(e, s, guia, actor)
    this.encolarEvento(e, s, guia, 'GUIA_EMITIDA')
    registrar(e, actor, 'guia_panel_registrada', 'guias_remision', guia.id, `Guía ${n} · ${s.numero} (panel, ${r.fechaEmision}, ${r.estado})`)
    return { ok: true, id: guia.id, numero: n }
  }

  async anularGre(guiaId: string, motivo: string, actor: Actor): Promise<ResultadoAccion> {
    const r = await this.anularGuia(guiaId, 1, motivo, actor)
    return r.ok ? { ok: true } : r
  }

  /** 0084: el stock sale al crearse la guía (WMS o panel). Lo implementa la carga (`CargaDemo_`), que es quien sabe descontar. */
  protected alCrearGuia(_e: EstadoDemo, _s: SalidaDemo, _guia: GuiaVista, _actor: Actor): void {}
  /** 0084: la guía se anuló y la orden no salió: lo que salió por esa guía vuelve a despacho (reversa vinculada). */
  protected alAnularGuia(_e: EstadoDemo, _s: SalidaDemo, _guia: GuiaVista, _motivo: string, _actor: Actor): void {}

  // ── OS-3: guía electrónica, anulación por casos y avisos a Pedidos ─────────────────────────────────────────────────────────

  private encolarEvento(e: EstadoDemo, s: SalidaDemo, guia: GuiaVista, tipo: TipoEventoPedidos) {
    // SA-2: a Pedidos solo se le avisa de una venta (con esa guía factura); una muestra, una devolución al proveedor o la GRE de un cliente no se facturan
    if ((s.tipo ?? 'DISTRIBUCION') !== 'DISTRIBUCION') return
    const ped = e.pedidos?.filas.find((f) => f.vigente && f.snapshot.pedidoId === s.pedidoId)
    const payload: Record<string, unknown> = {
      guia: guia.numero, origen: guia.origen, entorno: guia.entorno, enlace: guia.enlace, enlace_xml: guia.enlaceXml, estado_sunat: guia.estadoSunat, salida: s.numero,
      pedido_id: ped ? s.pedidoId : undefined, pedido_numero: ped?.snapshot.numero ?? s.pedidoNumero, por_conciliar: !!s.porConciliar, fecha_traslado: guia.fechaInicio ?? guia.fechaTraslado, bultos: guia.bultos ?? s.bultosConformidad,
      lineas: guia.lineas.map((l) => ({ producto_codigo: l.productoCodigo, producto: l.producto, lote: l.lote, vence: l.vence, cantidad: l.cantidad })),
    }
    if (tipo === 'GUIA_ANULADA') Object.assign(payload, { caso: guia.casoAnulacion, motivo: guia.anuladaMotivo, baja_sunat: guia.bajaSunat, salida_confirmada: s.estado === 'CONFIRMADA', falta_guia_vigente: true, factura_anulacion_directa_dias: FACTURA_ANULACION_DIRECTA_DIAS, aviso: `El WMS no modifica la factura: Pedidos decide si se anula directo en Nubefact (hasta ${FACTURA_ANULACION_DIRECTA_DIAS} días después de emitida) o si corresponde una nota de crédito` })
    ;(desp(e).eventosPedidos ??= []).push({ id: nuevoId(), tipo, estado: modoPilotoDemo(e) === 'si' ? 'RETENIDO_PILOTO' : 'PENDIENTE', intentos: 0, creadoEn: ahora(), salidaId: s.id, guiaId: guia.id, payload })
  }

  async datosGuia(salidaId: string): Promise<DatosGuia | null> {
    const e = estadoE(); await this.sembrarDespacho(e)
    const s = desp(e).salidas.find((x) => x.id === salidaId)
    if (!s) return null
    const fila = e.pedidos?.filas.find((f) => f.vigente && f.snapshot.pedidoId === s.pedidoId)
    const cm = s.clienteManual
    const prop = s.tipo === 'CLIENTE' ? e.panorama.propietarios.find((p) => p.id === s.propietarioId) : undefined
    const cliente = fila?.snapshot.cliente ?? (cm ? { nombre: cm.razonSocial, ruc: cm.ruc, direccion: cm.direccion, ubigeo: cm.ubigeo, distrito: undefined } : prop ? { nombre: prop.razonSocial, ruc: prop.ruc, direccion: undefined, ubigeo: undefined, distrito: undefined } : undefined)
    const ruta = desp(e).rutas.find((r) => r.estado !== 'CANCELADA' && r.paradas.some((p) => p.activa && p.salidaId === s.id))
    const veh = ruta?.vehiculoId ? desp(e).vehiculos.find((v) => v.id === ruta.vehiculoId) : undefined
    // D-155: la guía nombra a quien figura en documentos (temporal); el conductor real de la ruta se guarda aparte
    const quien = this.quienFigura(e, ruta?.conductorId)
    const cond = quien.figura
    const aux = ruta?.auxiliarId ? desp(e).personal.find((p) => p.id === ruta.auxiliarId) : undefined
    return structuredClone<DatosGuia>({
      salidaId: s.id, salidaNumero: s.numero, tipo: s.tipo ?? 'DISTRIBUCION', conforme: salidaConforme(e, s.id), pedidoNumero: fila?.snapshot.numero ?? s.pedidoNumero,
      destinatario: { nombre: cliente?.nombre, ruc: cliente?.ruc || undefined, direccion: s.llegadaCorregida?.direccion ?? cliente?.direccion, ubigeo: s.llegadaCorregida?.ubigeo ?? cliente?.ubigeo, distrito: cliente?.distrito, tipoDocumento: !fila && cm?.tipoDocumento === 'DNI' ? 'DNI' : undefined },
      llegadaCorregida: s.llegadaCorregida,
      lineas: this.lineasDeGuia(e, s.id), bultos: s.bultosConformidad ?? bultosDeSalida(e, s.id),
      ruta: ruta ? { id: ruta.id, numero: ruta.numero, fecha: ruta.fecha, placa: veh?.placa, conductor: cond?.nombre, conductorDni: cond?.dni, conductorDocumentoTipo: cond?.documentoTipo, conductorLicencia: cond?.licencia, auxiliar: aux?.nombre, conductorReal: quien.real?.nombre } : undefined,
      partida: { ubigeo: '150119', direccion: 'Almacén Logisalud, Lurín (dirección de demostración)' },
      guiaModo: this.guiaModo(e),
      motivoTraslado: motivoDeTraslado(s.tipo ?? 'DISTRIBUCION').texto, modalidad: 'TRANSPORTE PRIVADO', serie: 'TTT1', correlativoConfirmado: this.numeracionDe(e, 'TTT1')?.confirmado ?? false,
      reglasBaja: { plazoHoras: 'PENDIENTE', trasInicioTraslado: 'PENDIENTE', soportadaPorApi: 'PENDIENTE' },
    })
  }

  async corregirLlegadaGuia(salidaId: string, c: { direccion: string; ubigeo: string; motivo: string }, actor: Actor): Promise<ResultadoAccion> {
    const e = estadoE(); await this.sembrarDespacho(e)
    if (!puedeEmitirGuia(actor.roles)) return falla('No tienes permiso para corregir la dirección de la guía')
    const errores = validarLlegadaCorregida(c)
    const [campo, mensaje] = Object.entries(errores)[0] ?? []
    if (campo) return { ok: false, mensaje: mensaje!, errores }
    const s = desp(e).salidas.find((x) => x.id === salidaId)
    if (!s) return falla('No encontramos esa orden')
    if (s.estado !== 'ABIERTA') return falla('La orden ya no está abierta: no se corrige su dirección')
    if (this.guiaVigente(e, salidaId)) return falla('La orden ya tiene su guía: para cambiar la dirección, primero anula la guía')
    s.llegadaCorregida = { direccion: c.direccion.trim(), ubigeo: c.ubigeo.trim(), motivo: c.motivo.trim() }
    return { ok: true }
  }

  async registrarGuiaElectronica(salidaId: string, r: Extract<RespuestaEmision, { ok: true }>, t: TrasladoGuia, _payload: unknown, actor: Actor): Promise<ResultadoAccion<{ id: string; numero: string }>> {
    const e = estadoE(); await this.sembrarDespacho(e)
    if (!puedeEmitirGuia(actor.roles)) return falla('No tienes permiso para emitir la guía de remisión')
    const s = desp(e).salidas.find((x) => x.id === salidaId)
    if (!s) return falla('No encontramos esa salida')
    if (s.estado !== 'ABIERTA' && !this.guiaDeReemplazoPosible(e, s)) return falla('La salida ya no está abierta')
    const bloqueado = guardiaDeOrden(e, s.id); if (bloqueado) return falla(bloqueado)
    if (!salidaConforme(e, s.id)) return falla('La guía se emite cuando todo el pedido tiene la conformidad: sus lotes salen de lo confirmado')
    if (this.guiaVigente(e, s.id)) return falla('Este pedido ya tiene una guía. Para cambiarla, anúlala con el motivo y emite la nueva')
    if (guias(e).some((g) => g.guia.estado === 'VIGENTE' && g.guia.numero === r.numero)) return falla(`La guía ${r.numero} ya está registrada en otra salida`)
    const ruta = desp(e).rutas.find((x) => x.estado !== 'CANCELADA' && x.paradas.some((p) => p.activa && p.salidaId === s.id))
    if (!ruta) return falla('Asigna primero el pedido a una ruta: la guía toma el vehículo, el conductor y la fecha de la ruta')
    const placa = ruta.vehiculoId ? desp(e).vehiculos.find((v) => v.id === ruta.vehiculoId)?.placa : undefined
    if (!placa || !ruta.conductorId) return falla('La ruta todavía no tiene vehículo y conductor: complétalos antes de emitir la guía')
    if (r.estadoSunat === 'RECHAZADA') return falla('Una guía rechazada por SUNAT no se registra: se corrige y se vuelve a enviar')
    const guia: GuiaVista = {
      id: nuevoId(), numero: r.numero, estado: 'VIGENTE', lineas: this.lineasDeGuia(e, s.id), placa, fechaTraslado: ruta.fecha, registradaPor: actor.nombre, registradaEn: ahora(),
      origen: 'NUBEFACT', entorno: r.entorno, enlace: r.enlace, enlaceXml: r.enlaceXml, estadoSunat: r.estadoSunat, bultos: s.bultosConformidad, pesoKg: t.pesoKg, fechaInicio: t.fechaInicio,
    }
    guias(e).push({ id: guia.id, salidaId: s.id, guia })
    // D-162: el número reservado pasa a USADO (y una guía real exige el correlativo confirmado)
    const [serieG, numG] = r.numero.split('-')
    const numeracion = this.numeracionDe(e, serieG)
    if (r.entorno === 'PRODUCCION' && !numeracion?.confirmado) { guias(e).pop(); return falla(MENSAJE_SIN_CORRELATIVO(serieG)) }
    const reservado = numeracion?.numeros.find((x) => x.numero === Number(numG) && x.estado === 'RESERVADO')
    if (reservado) reservado.estado = 'USADO'
    this.alCrearGuia(e, s, guia, actor)
    if (r.estadoSunat === 'ACEPTADA') this.encolarEvento(e, s, guia, 'GUIA_EMITIDA')
    registrar(e, actor, 'guia_electronica_emitida', 'guias_remision', guia.id, `Guía ${r.numero} · ${s.numero} (${r.entorno})`)
    // D-156: cada uso del conductor en documentos se audita junto al conductor real
    registrar(e, actor, 'conductor_en_documento', 'guias_remision', guia.id, detalleUsoConductor(`Guía ${r.numero}`, this.quienFigura(e, ruta.conductorId)))
    return { ok: true, id: guia.id, numero: r.numero }
  }

  /** La serie en la demostración (la misma regla que `wms.guia_correlativos` y `wms.guia_numeros`). La serie TTT1 es la única configurada. */
  private numeracionDe(e: EstadoDemo, serie: string): NumeracionSerieDemo | null {
    const k = serie.trim().toUpperCase()
    if (k !== 'TTT1') return null
    const m = (desp(e).numeracionGuia ??= {})
    return (m[k] ??= { ultimo: 0, confirmado: false, numeros: [] })
  }

  async reservarNumeroGuia(serie: string, entorno: ModoNubefact, salidaId: string): Promise<ResultadoAccion<{ numero: number; reintento: boolean; intercambio?: IntercambioNumero }>> {
    const e = estadoE(); await this.sembrarDespacho(e)
    const k = serie.trim().toUpperCase()
    const n = this.numeracionDe(e, k)
    if (!n) return falla(`La serie ${k} de guías no está configurada`)
    if (entorno === 'PRODUCCION' && !n.confirmado) return falla(MENSAJE_SIN_CORRELATIVO(k))
    if (entorno !== 'PRODUCCION' && n.confirmado) return falla(mensajeSerieConfirmada(k))
    const propia = n.numeros.find((x) => x.estado === 'RESERVADO' && x.preGuia && x.salidaId === salidaId)
    if (propia) {
      // 0055: Nubefact exige correlativo seguido. Si otra pre-guía sin enviar tiene un número menor, intercambian números (ninguno se pierde).
      // 0065: una pre-guía con un intento de envío anotado no se intercambia (el envío pudo llegar a Nubefact)
      const marca = (x: unknown) => (x as { enviado?: boolean }).enviado === true
      const menor = n.numeros.filter((x) => x.estado === 'RESERVADO' && x.preGuia && x !== propia && !marca(x)).sort((a, b) => a.numero - b.numero)[0]
      let intercambio: IntercambioNumero | undefined
      if (menor && menor.numero < propia.numero && !marca(propia)) {
        const mio = propia.numero
        const anteriorOtra = menor.numero
        propia.numero = menor.numero
        menor.numero = mio
        ;(menor as { detalle?: string }).detalle = `Su número pasó de ${propia.numero} a ${mio}: otra pre-guía se envió antes y Nubefact pide números seguidos.`
        intercambio = { salidaIdOtra: menor.salidaId!, numeroAnteriorOtra: anteriorOtra, numeroNuevoOtra: mio, miNumeroAnterior: mio, miNumeroNuevo: propia.numero }
      }
      ;(propia as { enviado?: boolean }).enviado = true      // se va a llamar a Nubefact: el envío se consulta antes de repetirlo
      return { ok: true, numero: propia.numero, reintento: true, intercambio }
    }
    const abierto = n.numeros.find((x) => x.estado === 'RESERVADO' && !x.preGuia)
    if (abierto) {
      if (abierto.salidaId === salidaId) return { ok: true, numero: abierto.numero, reintento: true }
      return falla(mensajeGuiaEnCurso(abierto.numero, k, desp(e).salidas.find((s) => s.id === abierto.salidaId)?.numero))
    }
    const libre = numeroLibre(n)
    if (libre) { Object.assign(libre, { estado: 'RESERVADO', salidaId, entorno, preGuia: false, motivo: undefined }); return { ok: true, numero: libre.numero, reintento: false } }
    n.ultimo += 1
    n.numeros.push({ numero: n.ultimo, estado: 'RESERVADO', salidaId, entorno })
    return { ok: true, numero: n.ultimo, reintento: false }
  }

  async liberarNumeroGuia(serie: string, numero: number, _motivo?: string): Promise<ResultadoAccion> {
    const e = estadoE(); await this.sembrarDespacho(e)
    const x = this.numeracionDe(e, serie)?.numeros.find((y) => y.numero === numero)
    if (x?.estado === 'RESERVADO' && !x.preGuia) x.estado = 'LIBERADO'      // 0055: el número de una pre-guía no se libera
    else if (x?.estado === 'RESERVADO' && x.preGuia) (x as { enviado?: boolean }).enviado = false      // 0065: Nubefact no la recibió: se borra el intento
    return { ok: true }
  }

  async marcarNumeroGuiaOcupado(serie: string, numero: number, _detalle?: string): Promise<ResultadoAccion> {
    const e = estadoE(); await this.sembrarDespacho(e)
    const x = this.numeracionDe(e, serie)?.numeros.find((y) => y.numero === numero)
    if (x?.estado === 'RESERVADO') x.estado = 'OCUPADO'
    return { ok: true }
  }

  async crearPreGuia(salidaId: string, serie: string, entorno: ModoNubefact): Promise<ResultadoAccion<{ serie: string; numero: number; nueva: boolean }>> {
    const e = estadoE(); await this.sembrarDespacho(e)
    const k = serie.trim().toUpperCase()
    const n = this.numeracionDe(e, k)
    if (!n) return falla(`La serie ${k} de guías no está configurada`)
    const s = desp(e).salidas.find((x) => x.id === salidaId)
    if (!s) return falla('No encontramos esa salida')
    if (s.estado === 'CANCELADA') return falla('La orden está cancelada: no lleva guía')
    if (!salidaConforme(e, salidaId)) return falla('La Orden de Salida se genera cuando el pedido tiene la conformidad')
    const previa = n.numeros.find((x) => x.estado === 'RESERVADO' && x.preGuia && x.salidaId === salidaId)
    if (previa) return { ok: true, serie: k, numero: previa.numero, nueva: false }
    if (this.guiaVigente(e, salidaId)) return falla('La orden ya tiene su guía')
    if (entorno === 'PRODUCCION' && !n.confirmado) return falla(MENSAJE_SIN_CORRELATIVO(k))
    if (entorno !== 'PRODUCCION' && n.confirmado) return falla(mensajeSerieConfirmada(k))
    const libre = numeroLibre(n)
    if (libre) { Object.assign(libre, { estado: 'RESERVADO', salidaId, entorno, preGuia: true, motivo: undefined }); return { ok: true, serie: k, numero: libre.numero, nueva: true } }
    n.ultimo += 1
    n.numeros.push({ numero: n.ultimo, estado: 'RESERVADO', salidaId, entorno, preGuia: true })
    return { ok: true, serie: k, numero: n.ultimo, nueva: true }
  }

  async cancelarPreGuia(salidaId: string, motivo: string): Promise<ResultadoAccion<{ cancelada: boolean }>> {
    const e = estadoE(); await this.sembrarDespacho(e)
    if (!motivo.trim()) return falla('Escribe por qué se cancela la guía asignada')
    const x = this.numeracionDe(e, 'TTT1')?.numeros.find((y) => y.estado === 'RESERVADO' && y.preGuia && y.salidaId === salidaId)
    if (!x) return { ok: true, cancelada: false }
    Object.assign(x, { estado: 'SIN_USAR', motivo: motivo.trim() })
    return { ok: true, cancelada: true }
  }

  async preGuiaDe(salidaId: string): Promise<PreGuiaVista | null> {
    const e = estadoE(); await this.sembrarDespacho(e)
    const n = this.numeracionDe(e, 'TTT1')
    const s = desp(e).salidas.find((x) => x.id === salidaId)
    if (!n || !s) return null
    const num = n.numeros.find((x) => x.salidaId === salidaId && x.preGuia && x.estado === 'RESERVADO')
      ?? n.numeros.find((x) => x.salidaId === salidaId && x.preGuia && (x.estado === 'USADO'))
      ?? [...n.numeros].reverse().find((x) => x.salidaId === salidaId && x.preGuia && x.estado === 'SIN_USAR')
    if (!num) return null
    const ruta = desp(e).rutas.find((r) => r.estado !== 'CANCELADA' && r.paradas.some((p) => p.activa && p.salidaId === s.id))
    const placa = ruta?.vehiculoId ? desp(e).vehiculos.find((v) => v.id === ruta.vehiculoId)?.placa : undefined
    const conductor = ruta?.conductorId ? desp(e).personal.find((p) => p.id === ruta.conductorId)?.nombre : undefined
    const estado = estadoDePreGuia({ cancelada: num.estado === 'SIN_USAR', guiaEnviada: num.estado === 'USADO', placa, conductor })
    return { salidaId, serie: 'TTT1', numero: num.numero, numeroCompleto: numeroDePreGuia('TTT1', num.numero), estado, rutaNumero: ruta?.numero, placa, conductor, entorno: num.entorno, motivoCancelacion: num.estado === 'SIN_USAR' ? num.motivo : undefined }
  }

  async numerosSinUsar(serie: string): Promise<{ numero: number; numeroCompleto: string; motivo?: string; salidaNumero?: string }[]> {
    const e = estadoE(); await this.sembrarDespacho(e)
    const k = serie.trim().toUpperCase()
    return (this.numeracionDe(e, k)?.numeros ?? []).filter(numeroPorRevisar).sort((a, b) => a.numero - b.numero)
      .map((x) => ({ numero: x.numero, numeroCompleto: numeroDePreGuia(k, x.numero), motivo: x.motivo, salidaNumero: desp(e).salidas.find((s) => s.id === x.salidaId)?.numero }))
  }

  async estadoNumeracionGuia(serie: string): Promise<EstadoCorrelativo | null> {
    const e = estadoE(); await this.sembrarDespacho(e)
    const n = this.numeracionDe(e, serie)
    if (!n) return null
    const abierto = n.numeros.find((x) => x.estado === 'RESERVADO' && !x.preGuia)
    const libre = numeroLibre(n)
    return {
      preGuias: n.numeros.filter((x) => x.estado === 'RESERVADO' && x.preGuia).length, sinUsar: n.numeros.filter(numeroPorRevisar).map((x) => ({ numero: x.numero, motivo: x.motivo })),
      serie: serie.toUpperCase(), ultimo: n.ultimo, confirmado: n.confirmado, proximo: libre?.numero ?? abierto?.numero ?? n.ultimo + 1,
      enCurso: abierto ? { numero: abierto.numero, salidaNumero: desp(e).salidas.find((s) => s.id === abierto.salidaId)?.numero, incierta: true } : undefined,
    }
  }

  async confirmarCorrelativoGuia(serie: string, inicial: number, nota: string | undefined, actor: Actor): Promise<ResultadoAccion> {
    const e = estadoE(); await this.sembrarDespacho(e)
    if (!puedeAdministrarNumeracion(actor.roles)) return falla(MENSAJE_SIN_PERMISO_NUMERACION)
    if (modoPilotoDemo(e) === 'si') return falla(MENSAJE_PILOTO_SIN_CORRELATIVO_REAL)
    const malo = validarCorrelativoInicial(inicial); if (malo) return falla(malo)
    const k = serie.trim().toUpperCase()
    const n = this.numeracionDe(e, k)
    if (!n) return falla(`La serie ${k} de guías no está configurada`)
    if (guias(e).some((g) => g.guia.origen === 'NUBEFACT' && g.guia.entorno === 'PRODUCCION' && g.guia.numero.startsWith(`${k}-`)))
      return falla(`El WMS ya emitió guías reales de la serie ${k}: el correlativo no se cambia aquí, se corrige con «Corregir el correlativo» y un motivo`)
    if (n.numeros.some((x) => x.estado === 'RESERVADO')) return falla(`Hay una guía en curso en la serie ${k}: espera a que termine para confirmar el correlativo`)
    n.numeros = []; n.ultimo = inicial - 1; n.confirmado = true
    registrar(e, actor, 'guia_correlativo_confirmado', 'guia_correlativos', k, `El correlativo de ${k} empieza en ${inicial}`, nota?.trim() || undefined)
    return { ok: true }
  }

  async corregirCorrelativoGuia(serie: string, ultimo: number, motivo: string, actor: Actor): Promise<ResultadoAccion> {
    const e = estadoE(); await this.sembrarDespacho(e)
    if (!puedeAdministrarNumeracion(actor.roles)) return falla(MENSAJE_SIN_PERMISO_NUMERACION)
    if (!Number.isInteger(ultimo) || ultimo < 0 || ultimo > 99_999_999) return falla('Escribe el último número que muestra Nubefact (un entero de 0 a 99 999 999)')
    if (!motivo.trim()) return falla('Cuenta por qué se corrige el correlativo')
    const k = serie.trim().toUpperCase()
    const n = this.numeracionDe(e, k)
    if (!n) return falla(`La serie ${k} de guías no está configurada`)
    if (!n.confirmado) return falla(`Primero confirma con qué número empieza la serie ${k}`)
    if (n.numeros.some((x) => x.estado === 'RESERVADO')) return falla(`Hay una guía en curso en la serie ${k}: espera a que termine para corregir el correlativo`)
    if (n.numeros.some((x) => x.estado === 'USADO' && x.numero > ultimo)) return falla(`Una guía del WMS ya usó un número mayor que ${ultimo}: el último de Nubefact no puede ser menor`)
    n.numeros = n.numeros.filter((x) => x.estado === 'USADO'); n.ultimo = ultimo
    registrar(e, actor, 'guia_correlativo_corregido', 'guia_correlativos', k, `El último número de ${k} pasó a ${ultimo}`, motivo.trim())
    return { ok: true }
  }

  async actualizarEstadoGuia(guiaId: string, c: Extract<RespuestaConsulta, { ok: true }>, actor: Actor): Promise<ResultadoAccion<{ estadoSunat: EstadoSunat | 'ANULADA' }>> {
    const e = estadoE(); await this.sembrarDespacho(e)
    if (!puedeEmitirGuia(actor.roles)) return falla('No tienes permiso para actualizar la guía de remisión')
    const g = guias(e).find((x) => x.id === guiaId)
    if (!g) return falla('No encontramos esa guía')
    if (g.guia.origen !== 'NUBEFACT') return falla('Solo las guías emitidas con Nubefact tienen estado de SUNAT')
    const s = desp(e).salidas.find((x) => x.id === g.salidaId)!
    // D-166: la guía se dio de baja en el panel de Nubefact (la baja ya está hecha ante SUNAT)
    if (c.anuladaEnNubefact) {
      if (g.guia.estado === 'ANULADA') return { ok: true, estadoSunat: 'ANULADA' }
      Object.assign(g.guia, { estado: 'ANULADA', anuladaMotivo: 'Se dio de baja en el panel de Nubefact', anuladaEn: ahora(), bajaSunat: 'HECHA' })
      this.alAnularGuia(e, s, g.guia, 'Se dio de baja en el panel de Nubefact', actor)
      this.encolarEvento(e, s, g.guia, 'GUIA_ANULADA')
      registrar(e, actor, 'guia_anulada_en_nubefact', 'guias_remision', guiaId, `Guía ${g.guia.numero} dada de baja en el panel de Nubefact`)
      return { ok: true, estadoSunat: 'ANULADA' }
    }
    if (g.guia.estado !== 'VIGENTE' || g.guia.estadoSunat !== 'PENDIENTE') return { ok: true, estadoSunat: g.guia.estadoSunat ?? 'PENDIENTE' }
    if (c.estadoSunat === 'ACEPTADA') {
      if (!c.enlace) return falla('Falta el enlace de la guía que devolvió Nubefact')
      Object.assign(g.guia, { estadoSunat: 'ACEPTADA', enlace: c.enlace, enlaceXml: c.enlaceXml })
      this.encolarEvento(e, s, g.guia, 'GUIA_EMITIDA')
      registrar(e, actor, 'guia_electronica_aceptada', 'guias_remision', guiaId, `Guía ${g.guia.numero} aceptada por SUNAT`)
    } else if (c.estadoSunat === 'RECHAZADA') {
      if (!c.error) return falla('Indica por qué SUNAT rechazó la guía')
      Object.assign(g.guia, { estadoSunat: 'RECHAZADA', estado: 'ANULADA', anuladaMotivo: `SUNAT rechazó la guía: ${c.error}`, anuladaEn: ahora(), bajaSunat: 'NO_APLICA' })
      this.alAnularGuia(e, s, g.guia, `SUNAT rechazó la guía: ${c.error}`, actor)
      registrar(e, actor, 'guia_electronica_rechazada', 'guias_remision', guiaId, `Guía ${g.guia.numero} rechazada por SUNAT`, c.error)
    }
    return { ok: true, estadoSunat: g.guia.estadoSunat ?? 'PENDIENTE' }
  }

  async anularGuia(guiaId: string, caso: CasoAnulacion, motivo: string, actor: Actor): Promise<ResultadoAccion<{ caso: CasoAnulacion; conformidadReabierta: boolean; bajaSunat: 'PENDIENTE' | 'NO_APLICA' }>> {
    const e = estadoE(); await this.sembrarDespacho(e)
    const g = guias(e).find((x) => x.id === guiaId)
    if (!g) return falla('No encontramos esa guía')
    const s = desp(e).salidas.find((x) => x.id === g.salidaId)!
    const bloqueo = motivoNoPuedeAnular(actor.roles, caso, { salidaAbierta: s.estado === 'ABIERTA', salidaConfirmada: s.estado === 'CONFIRMADA', guiaVigente: g.guia.estado === 'VIGENTE', motivo })
    if (bloqueo) return falla(bloqueo, bloqueo === 'Cuenta por qué se anula la guía' ? { motivo: 'Cuenta por qué se anula la guía.' } : undefined)
    if (caso === 2) {
      const cargados = desp(e).carga ? Object.values(desp(e).carga!).some((c) => c.cargados.some((x) => x.estado === 'CARGADO' && bultosCodigos(e, s.id).includes(x.codigo))) : false
      if (cargados) return falla('Ya hay bultos de este pedido cargados en el vehículo: retíralos de la carga antes de corregir el contenido')
    }
    // 0084: el stock salió con la guía; si la orden no salió, vuelve a despacho antes de todo lo demás
    if (s.estado === 'ABIERTA') this.alAnularGuia(e, s, g.guia, motivo.trim(), actor)
    if (caso === 2) {
      const mal = this.reabrirConformidadDe(e, s.id, motivo.trim(), actor)
      if (mal) { if (s.estado === 'ABIERTA') this.alCrearGuia(e, s, g.guia, actor); return falla(mal) }   // como la base: si falla, nada cambia
    }
    const baja = g.guia.origen === 'NUBEFACT' ? 'PENDIENTE' : 'NO_APLICA'
    Object.assign(g.guia, { estado: 'ANULADA', anuladaMotivo: motivo.trim(), anuladaEn: ahora(), casoAnulacion: caso, bajaSunat: baja })
    this.encolarEvento(e, s, g.guia, 'GUIA_ANULADA')
    registrar(e, actor, 'gre_anulada', 'guias_remision', guiaId, `Guía ${g.guia.numero} anulada (caso ${caso}${caso === 3 ? ', después de la salida: el stock no se toca' : ''})`, motivo.trim())
    return { ok: true, caso, conformidadReabierta: caso === 2, bajaSunat: baja }
  }

  async eventosPedidos(filtro?: { salidaId?: string; soloPendientes?: boolean }): Promise<EventoPedidos[]> {
    const e = estadoE()
    return structuredClone((desp(e).eventosPedidos ?? []).filter((x) => (!filtro?.salidaId || x.salidaId === filtro.salidaId) && (!filtro?.soloPendientes || x.estado === 'PENDIENTE')))
  }

  async marcarEventoPedidos(id: string, enviado: boolean, error: string | undefined, actor: Actor): Promise<ResultadoAccion> {
    const e = estadoE()
    if (!puedeEmitirGuia(actor.roles)) return falla('No tienes permiso para enviar eventos a Pedidos')
    if (enviado && modoPilotoDemo(e) === 'si') return falla('En el piloto no se envía nada a Pedidos: los avisos quedan retenidos')
    const ev = (desp(e).eventosPedidos ?? []).find((x) => x.id === id && x.estado === 'PENDIENTE')
    if (!ev) return { ok: true }
    ev.intentos += 1
    if (enviado) { ev.estado = 'ENVIADO'; ev.ultimoError = undefined } else ev.ultimoError = error?.trim() || undefined
    return { ok: true }
  }

  async salidasDeRuta(rutaId: string): Promise<string[]> {
    const e = estadoE(); await this.sembrarDespacho(e)
    const r = desp(e).rutas.find((x) => x.id === rutaId)
    return (r?.paradas ?? []).filter((p) => p.activa && p.salidaId).sort((a, b) => a.secuencia - b.secuencia).map((p) => p.salidaId!)
  }

  // ── Efectos sobre lo ya existente ───────────────────────────────────────────────────────────────────────────────

  /** Lo que sigue después de la conformidad se suma a la etapa y al resumen (guía y documentos que faltan). */
  protected override resumenSalida(e: EstadoDemo, s: SalidaDemo): SalidaResumen {
    const base = super.resumenSalida(e, s)
    const guia = this.guiaVigente(e, s.id)
    let faltantes: number | undefined
    if (salidaConforme(e, s.id)) {
      const ctx = this.rucYEntrega(e, s)
      faltantes = this.faltantesSync(e, s, ctx.ruc, ctx.entrega)
    }
    const o = this.ordenDe(e, s.id)
    const etapa = etapaDeSalida({ estado: s.estado, lineas: s.lineas, orden: o ? { lineas: o.lineas } : null, devolucionPendiente: base.etapa === 'POR_DEVOLVER_PICKING', entregadaAlTransportista: !!s.entrega }, { guia: !!guia, paquete: faltantes === 0, ...this.avanceExtra(e, s) })
    // Lo que marcó el conductor (entregado / no entregado) para el estado «Entregada» o «No entregada» de la Orden de Salida.
    let resultadoEntrega: 'ENTREGADA' | 'NO_ENTREGADA' | undefined
    if (etapa === 'CONFIRMADA') {
      const paradas = desp(e).rutas.flatMap((r) => r.paradas).filter((p) => p.activa && p.salidaId === s.id).map((p) => p.id)
      const evs = ((e as EstadoDemo & { eventosParada?: { paradaId: string; evento: string }[] }).eventosParada ?? []).filter((x) => paradas.includes(x.paradaId))
      const fin = eventosVigentes(evs as { paradaId: string; evento: EventoParada }[]).filter((x) => ['ENTREGADO', 'NO_ENTREGADO', 'RECHAZADO'].includes(x.evento)).pop()   // vale el último (un rechazo deshecho no cuenta, 0089)
      if (fin) resultadoEntrega = fin.evento === 'ENTREGADO' ? 'ENTREGADA' : 'NO_ENTREGADA'
    }
    const pre = guia ? undefined : this.numeracionDe(e, 'TTT1')?.numeros.find((x) => x.salidaId === s.id && x.preGuia && x.estado === 'RESERVADO')
    return { ...base, etapa, guia: guia?.numero, preGuia: pre ? numeroDePreGuia('TTT1', pre.numero) : undefined, documentosFaltantes: faltantes, faltaGuiaVigente: this.faltaGuiaVigente(e, s) || undefined, resultadoEntrega }
  }

  /** El formato LS-FR.43.03 toma el N.° de guía de lo registrado (nada se copia: se lee de la guía vigente de cada pedido). */
  protected override extrasLsFr(e: EstadoDemo, r: RutaDemo): ExtrasLsFr {
    const guiasPorPedido: Record<string, string> = {}
    for (const p of r.paradas) { if (!p.activa || !p.salidaId) continue; const g = this.guiaVigente(e, p.salidaId); if (g) guiasPorPedido[claveDeParada(p)] = g.numero }
    return { ...super.extrasLsFr(e, r), guias: guiasPorPedido }
  }

  /** Gancho para S7 y S8 (embalaje y carga). */
  protected avanceExtra(_e: EstadoDemo, _s: SalidaDemo): { embalada?: boolean; cargada?: boolean; sinEmbalaje?: boolean } { return {} }

  /** Cuántos documentos exigidos faltan, de forma síncrona (la lista de salidas la necesita sin esperar). */
  private faltantesSync(e: EstadoDemo, s: SalidaDemo, ruc: string | undefined, entrega: string | undefined): number {
    let n = 0
    const lotes = new Set(desp(e).reservas.filter((r) => s.lineas.some((l) => l.id === r.lineaId) && r.estado !== 'LIBERADA').map((r) => r.loteId))
    for (const id of lotes) for (const r of this.requisitosSync(id, ruc, entrega)) if (r.exigido && r.estado !== 'OK') n++
    return n
  }

  override async darConformidad(...a: Parameters<DocumentosDemo['darConformidad']>) {
    const r = await super.darConformidad(...a)
    if (r.ok) await this.alertarPaqueteIncompleto()
    return r
  }

  override async conformarOrden(...a: Parameters<DocumentosDemo['conformarOrden']>) {
    const r = await super.conformarOrden(...a)
    if (r.ok) await this.alertarPaqueteIncompleto()
    return r
  }

  private async alertarPaqueteIncompleto() {
    const e = estadoE()
    for (const s of desp(e).salidas) {
      if (s.estado !== 'ABIERTA' || !salidaConforme(e, s.id)) continue
      const ctx = this.rucYEntrega(e, s)
      const items = await this.itemsDe(e, s, ctx.ruc, ctx.entrega)
      const falta = faltantesDelPaquete(items)
      if (falta.length) alertar(e, 'DOCUMENTACION_INCOMPLETA', 'jefe_transporte', `El pedido de la salida ${s.numero} tiene la conformidad completa, pero el paquete documental no: ${falta.join('; ')}.`, `doc-salida:${s.id}`)
    }
  }
}

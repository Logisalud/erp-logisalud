// Devoluciones DEV-01 fase A en la demostración (memoria): mismas reglas que la migración 0088 (`orden_para_devolucion`, `crear_caso_devolucion`,
// `decidir_excepcion_devolucion`, `registrar_conteo_devolucion`, `verificar_conteo_devolucion`, `registrar_nota_devolucion`, `cerrar_tarea_baja_guia`,
// `marcar_aviso_devolucion`) y fase B (`programar_recojo_devolucion`, `registrar_retiro_devolucion`, `registrar_hito_devolucion`, `registrar_canje_devolucion`,
// `revisar_notas_demoradas`, `crear_enlace_devolucion`, `devolucion_por_enlace`, `enviar_devolucion_por_enlace`). Las órdenes de origen, los casos sembrados y las facturas de pista que no salen de la demo son de ejemplo y llevan «Ejemplo».
import { createHash, randomBytes } from 'node:crypto'
import { hoyEnLima } from '@/domain/fechas'
import {
  ETIQUETA_HITO_GREEN, ETIQUETA_ORIGEN, MOTIVOS_DE_FABRICA, PARAMETROS_DE_FABRICA, destinosDe, diasHabilesEntre, esRechazoTotal, evaluarMatriz, motivoPorCodigo, numeroCaso,
  puedeAprobarDevoluciones, puedeContarDevolucion, puedeGestionarDevoluciones, puedeRegistrarNota, puedeVerDevoluciones, validarCanje, validarCaso, validarConteo,
  validarEnvioCliente, validarHitoGreen, validarProgramarRecojo, validarRetiro,
  type AvisoDevolucion, type CasoDevolucion, type ConteoLinea, type DestinoAviso, type EntradaCanje, type EntradaCaso, type EnvioCliente, type FacturaCandidata, type HitoGreen,
  type LineaCaso, type MotivoDevolucion, type ParametrosDevolucion, type RespuestaEnlaceDevolucion, type RespuestaEnvioDevolucion, type TipoAviso,
} from '@/domain/devoluciones'
import { modoEjemplos } from '@/lib/demo'
import { ahora, alFirmarConteo, alertar, conIdsDeterministas, estadoE, falla, MotorEntradas, nuevoId } from './entradas-demo'
import { eventosVigentes, type EventoParadaVista } from '@/domain/mis-rutas'
import { puedeRegistrarDevolucion, type AvisadaPorConductor } from '@/domain/devoluciones-flujo'
import { dev, type EnlaceDemo } from './devoluciones-estado'
import { desp } from './despacho-demo'
import { registrar, type EstadoDemo } from './estado'
import { FacturacionDemo } from './facturacion-demo'
import type { Actor, ResultadoAccion } from '../repositorio'
import type { NotaDevolucion, OrdenOrigenDevolucion, RepositorioDevoluciones, ResultadoCasoNuevo } from '../repositorio-devoluciones'

interface OrdenEjemplo extends OrdenOrigenDevolucion { ejemplo: true }
const hash = (t: string) => createHash('sha256').update(t, 'utf8').digest('hex')
const QUINCE_MIN = 15 * 60_000
const DIA = 86_400_000
/** Pruebas: lo que la demo guarda de los enlaces (solo hashes) y simular el vencimiento. */
export const enlacesDevolucionDemo = (e: EstadoDemo) => dev(e).enlaces

const diaMas = (dias: number, base = hoyEnLima()) => { const d = new Date(`${base}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + dias); return d.toISOString().slice(0, 10) }
const horasAtras = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString()

/** Órdenes de origen de ejemplo: así la demostración siempre tiene una guía que buscar, aunque no haya salidas con guía. */
export function ordenesEjemplo(): OrdenEjemplo[] {
  return [
    { ejemplo: true, salidaId: 'ejemplo-devolucion-1', salidaNumero: 'OS-EJEMPLO-01', guia: 'TTT1-00090001', pedidoNumero: 'PED-EJ-0101', cliente: 'Botica Ejemplo San Martín SAC', ruc: '20100000029', entrega: diaMas(-1),
      lineas: [
        { productoCodigo: 'EJ-001', producto: 'Paracetamol 500 mg x 100 tabletas (ejemplo)', lote: 'LEJ-001', vence: diaMas(420), cantidad: 10 },
        { productoCodigo: 'EJ-002', producto: 'Amoxicilina 500 mg x 100 cápsulas (ejemplo)', lote: 'LEJ-002', vence: diaMas(60), cantidad: 6 },
      ] },
    { ejemplo: true, salidaId: 'ejemplo-devolucion-2', salidaNumero: 'OS-EJEMPLO-02', guia: 'TTT1-00090002', pedidoNumero: 'PED-EJ-0102', cliente: 'Farmacia Ejemplo Los Olivos EIRL', ruc: '20600000011', entrega: diaMas(-5),
      lineas: [{ productoCodigo: 'EJ-003', producto: 'Ibuprofeno 400 mg x 100 tabletas (ejemplo)', lote: 'LEJ-003', vence: diaMas(200), cantidad: 12 }] },
    { ejemplo: true, salidaId: 'ejemplo-devolucion-3', salidaNumero: 'OS-EJEMPLO-03', guia: 'TTT1-00090003', pedidoNumero: 'PED-EJ-0103', cliente: 'Clínica Ejemplo Surco SAC', ruc: '20500000013', entrega: diaMas(0),
      lineas: [{ productoCodigo: 'EJ-004', producto: 'Suero fisiológico 1 L (ejemplo)', lote: 'LEJ-004', vence: diaMas(500), cantidad: 4 }] },
  ]
}

/** Facturas de ejemplo (con saldo de Cobranzas de ejemplo) para la pista de Arlette cuando el caso no trae guía ni factura. */
function facturasEjemplo(): FacturaCandidata[] {
  return [
    { numero: 'FFF1-90001 (ejemplo)', fecha: diaMas(-40), clienteRuc: '20100000029', saldo: 850, productos: [{ codigo: 'EJ-001', pendiente: 20 }] },
    { numero: 'FFF1-90002 (ejemplo)', fecha: diaMas(-150), clienteRuc: '20100000029', saldo: 60, productos: null },
    { numero: 'FFF1-90003 (ejemplo)', fecha: diaMas(-420), clienteRuc: '20100000029', saldo: 1200, productos: null },
    { numero: 'FFF1-90004 (ejemplo)', fecha: diaMas(-20), clienteRuc: '20100000029', saldo: 0, productos: [{ codigo: 'EJ-001', pendiente: 10 }] },
    { numero: 'FFF1-90005 (ejemplo)', fecha: diaMas(-10), clienteRuc: '20600000011', saldo: null, productos: [{ codigo: 'EJ-003', pendiente: 12 }] },
  ]
}

const BASE_IDS_DEVOLUCIONES = 880_000
const SISTEMA: Actor = { id: 'demo:ejemplo', nombre: 'Ejemplo (demo)', roles: ['admin_wms'] }

export class DevolucionesDemo extends FacturacionDemo implements RepositorioDevoluciones {
  private async origenes(e: EstadoDemo): Promise<OrdenOrigenDevolucion[]> {
    await this.sembrarDespacho(e)
    const out: OrdenOrigenDevolucion[] = []
    for (const s of desp(e).salidas) {
      if (s.estado === 'CANCELADA') continue
      const g = (desp(e).guias ?? []).find((x) => x.salidaId === s.id && x.guia.estado === 'VIGENTE')
      const pre = g ? null : await this.preGuiaDe(s.id)
      const guia = g?.guia.numero ?? (pre && (pre.estado === 'PRE_GUIA' || pre.estado === 'LISTA_PARA_ENVIAR') ? pre.numeroCompleto : null)
      if (!guia) continue
      const d = await this.datosGuia(s.id)
      out.push({
        salidaId: s.id, salidaNumero: s.numero, guia, pedidoNumero: d?.pedidoNumero ?? s.pedidoNumero, cliente: d?.destinatario.nombre ?? '', ruc: d?.destinatario.ruc, entrega: d?.ruta?.fecha ?? null,
        lineas: (g?.guia.lineas ?? d?.lineas ?? []).map((l) => ({ productoCodigo: l.productoCodigo, producto: l.producto, lote: l.lote, vence: l.vence ?? null, cantidad: l.cantidad })),
      })
    }
    return [...out, ...ordenesEjemplo()]
  }

  /** Los casos de ejemplo (con ids fijos: cada instancia de la Preview arma la misma demo). */
  private async sembrarDevoluciones(e: EstadoDemo) {
    const d = dev(e)
    if (d.sembrado) return
    d.sembrado = true
    if (modoEjemplos() !== 'si') return
    await conIdsDeterministas(BASE_IDS_DEVOLUCIONES, async () => this.sembrarCasosEjemplo(e))
  }

  private sembrarCasosEjemplo(e: EstadoDemo) {
    const d = dev(e)
    const [o1, o2, o3] = ordenesEjemplo()
    const linea = (o: OrdenOrigenDevolucion, i: number, aDevolver: number, motivo: string, motivoTexto?: string) =>
      ({ productoCodigo: o.lineas[i].productoCodigo, producto: o.lineas[i].producto, lote: o.lineas[i].lote, vence: o.lineas[i].vence, aDevolver, motivo, motivoTexto })
    const base = (o: OrdenOrigenDevolucion, origen: EntradaCaso['origen'], lineas: EntradaCaso['lineas'], entregadoEn?: string): EntradaCaso =>
      ({ origen, ambito: 'LIMA', resolucion: 'NOTA_CREDITO', cliente: { ruc: o.ruc!, nombre: o.cliente }, salidaId: o.salidaId, entregadoEn, lineas })
    // 1) por aprobar: recojo fuera de 72 h con un vencido
    this.crearEn(e, base(o2, 'RECOJO_POSTERIOR', [linea(o2, 0, 3, 'VENCIDO')], horasAtras(120)), SISTEMA, o2)
    // 2) aprobado solo: rechazo parcial en la entrega, por contar
    this.crearEn(e, base(o1, 'RECHAZO_ENTREGA', [linea(o1, 0, 2, 'ERROR_DESPACHO')]), SISTEMA, o1)
    // 3) rechazo total: tarea de baja de guía abierta
    this.crearEn(e, base(o3, 'RECHAZO_ENTREGA', [linea(o3, 0, 4, 'DETERIORADO')]), SISTEMA, o3)
    // 4) conteo verificado: nota de crédito por emitir (sin guía ni factura: muestra la pista de la factura)
    const r = this.crearEn(e, { origen: 'RECOJO_POSTERIOR', ambito: 'LIMA', resolucion: 'NOTA_CREDITO', cliente: { ruc: o1.ruc!, nombre: o1.cliente },
      lineas: [{ productoCodigo: 'EJ-001', producto: o1.lineas[0].producto, lote: 'LEJ-001', vence: o1.lineas[0].vence, aDevolver: 5, despachada: null, motivo: 'ERROR_PEDIDO' }] }, SISTEMA, null)
    if (r.ok) {
      const c = d.casos.find((x) => x.id === r.id)!
      // sin guía va a excepción: la aprueba Natalia; cuenta un gestor y verifica otra persona
      Object.assign(c, { estado: 'APROBADO', decision: { resultado: 'EXCEPCION_APROBADA', por: { id: 'demo:aprobador_devoluciones', nombre: 'Natalia (ejemplo)' }, en: horasAtras(30) } })
      this.evento(c, 'EXCEPCION_APROBADA', 'Natalia (ejemplo)')
      for (const a of d.avisos.filter((x) => x.casoId === c.id)) a.leido = true
      c.lineas.forEach((l) => { l.recibida = l.aDevolver - 1; l.estadoExterior = 'BUEN_ESTADO' })
      Object.assign(c, { estado: 'VERIFICADO', conteo: { por: { id: 'demo:gestor_devoluciones', nombre: 'Marycielo (ejemplo)' }, en: horasAtras(26) }, verificacion: { por: { id: 'demo:auxiliar', nombre: 'Auxiliar (ejemplo)' }, en: horasAtras(25) } })
      this.evento(c, 'CONTADO', 'Marycielo (ejemplo)'); this.evento(c, 'VERIFICADO', 'Auxiliar (ejemplo)', `Con diferencias: ${c.lineas.map((l) => `${l.producto} (lote ${l.lote}): esperado ${l.aDevolver}, recibido ${l.recibida}`).join('; ')}`)
      this.avisar(e, c, 'CONTEO_VERIFICADO', 'facturacion', `Devolución ${c.numero} (${c.cliente.nombre}): conteo verificado. Ya puedes emitir la nota de crédito por lo recibido.`)
    }
    for (const c of d.casos) c.ejemplo = true
  }

  private evento(c: CasoDevolucion, tipo: string, por?: string, detalle?: string) { c.eventos.push({ tipo, en: ahora(), por, detalle }) }
  private avisar(e: EstadoDemo, c: CasoDevolucion, tipo: TipoAviso, destino: DestinoAviso, mensaje: string) {
    dev(e).avisos.push({ id: nuevoId(), casoId: c.id, casoNumero: c.numero, tipo, destino, mensaje, creadoEn: ahora(), leido: false })
  }

  /** El mismo cuerpo que `crear_caso_devolucion`: lo despachado sale de la guía, la matriz decide y el rechazo total deja la tarea de baja. */
  private crearEn(e: EstadoDemo, en: EntradaCaso, actor: Actor, origen: OrdenOrigenDevolucion | null): ResultadoAccion<ResultadoCasoNuevo> {
    if (en.origen === 'RECHAZO_ENTREGA' && !origen) return falla('El rechazo en la entrega sale de una orden con guía: búscala por guía, pedido u orden.')
    if (en.esperarCliente) return this.crearEsperandoCliente(e, en, actor, origen)
    const lineas: LineaCaso[] = en.lineas.map((l) => {
      // lo despachado sale de la guía (producto y lote); sin orden o sin ese lote en la guía, no se sabe
      const enGuia = origen?.lineas.filter((x) => x.productoCodigo === l.productoCodigo.trim() && x.lote.toUpperCase() === l.lote.trim().toUpperCase()) ?? []
      const despachada = enGuia.length ? enGuia.reduce((t, x) => t + x.cantidad, 0) : null
      return {
        id: nuevoId(), productoId: l.productoId, productoCodigo: l.productoCodigo.trim(), producto: l.producto.trim(), lote: l.lote.trim(), vence: l.vence || null, despachada,
        aceptada: en.origen === 'RECHAZO_ENTREGA' && despachada != null ? despachada - l.aDevolver : null, aDevolver: l.aDevolver,
        guia: l.guia?.trim() || origen?.guia || null, factura: l.factura?.trim() || null, motivo: motivoPorCodigo(l.motivo)?.codigo ?? l.motivo, motivoTexto: l.motivoTexto?.trim() || null,
      }
    })
    const errores = validarCaso({ ...en, lineas: lineas.map((l) => ({ ...l, despachada: l.despachada })) })
    if (errores.length) return falla(errores[0])
    const entregadoEn = en.entregadoEn || (origen?.entrega ? `${origen.entrega}T12:00:00-05:00` : null)
    const ahoraIso = ahora()
    const evaluacion = evaluarMatriz({ origen: en.origen, resolucion: en.resolucion, guia: origen?.guia, lineas, entregadoEn }, ahoraIso)
    const anio = Number(hoyEnLima().slice(0, 4))
    const d = dev(e); d.ultimo[anio] = (d.ultimo[anio] ?? 0) + 1
    const aprobado = evaluacion.resultado === 'AUTOMATICA'
    const c: CasoDevolucion = {
      id: nuevoId(), numero: numeroCaso(anio, d.ultimo[anio]), origen: en.origen, estado: aprobado ? 'APROBADO' : 'POR_APROBAR', ambito: en.ambito, resolucion: en.resolucion,
      cliente: { ruc: en.cliente.ruc.trim(), nombre: en.cliente.nombre.trim(), direccion: en.cliente.direccion?.trim() || undefined }, vendedor: en.vendedor?.trim() || undefined,
      salidaId: origen?.salidaId, salidaNumero: origen?.salidaNumero, pedidoNumero: origen?.pedidoNumero, guia: origen?.guia, factura: en.factura, contacto: en.contacto, recojo: en.recojo,
      entregadoEn, creadoEn: ahoraIso, creadoPor: { id: actor.id, nombre: actor.nombre }, lineas, evaluacion,
      decision: aprobado ? { resultado: 'AUTOMATICA', en: ahoraIso } : undefined, hitosGreen: [], tareas: [], eventos: [], observaciones: en.observaciones?.trim() || undefined,
      ejemplo: (origen as OrdenEjemplo | null)?.ejemplo || undefined, reprogramar: en.reprogramar || undefined,
    }
    d.casos.push(c)
    this.evento(c, 'CREADO', actor.nombre, `${ETIQUETA_ORIGEN[c.origen]} · ${c.cliente.nombre}`)
    if (aprobado) this.evento(c, 'APROBADO_AUTOMATICO', undefined, 'La matriz lo aprobó sola.')
    else {
      this.evento(c, 'EXCEPCION', undefined, evaluacion.fuera72h ? 'Fuera de 72 h: va a excepción (no se rechaza sola).' : 'La matriz lo mandó a excepción.')
      this.avisar(e, c, 'POR_APROBAR', 'aprobador_devoluciones', `Devolución ${c.numero} (${c.cliente.nombre}) espera tu aprobación${evaluacion.fuera72h ? ': Fuera de 72 h' : ''}.`)
    }
    if (aprobado) this.crearIngreso(e, c, actor)
    const total = esRechazoTotal(c) && !!origen && c.lineas.reduce((t, l) => t + l.aDevolver, 0) === origen.lineas.reduce((t, l) => t + l.cantidad, 0)
    if (total) {
      c.tareas.push({ id: nuevoId(), tipo: 'BAJA_GUIA', creadaEn: ahoraIso })
      this.evento(c, 'TAREA_BAJA_GUIA', undefined, `Rechazo total: dar de baja la guía ${c.guia ?? ''}.`)
    }
    registrar(e, actor, 'devolucion_creada', 'devolucion_casos', c.id, `${c.numero} · ${evaluacion.resultado}`)
    return { ok: true, id: c.id, numero: c.numero, resultado: evaluacion.resultado, fuera72h: evaluacion.fuera72h, rechazoTotal: total }
  }

  /** Provincia: el caso nace «Esperando al cliente» con las líneas de la guía en 0; el cliente las llena desde el enlace. */
  private crearEsperandoCliente(e: EstadoDemo, en: EntradaCaso, actor: Actor, origen: OrdenOrigenDevolucion | null): ResultadoAccion<ResultadoCasoNuevo> {
    if (en.origen !== 'RECOJO_POSTERIOR' || en.ambito !== 'PROVINCIA') return falla('El enlace para el cliente es solo para un recojo posterior de provincia')
    if (!origen) return falla('Para mandar el enlace, busca la orden con guía del cliente')
    const errores = validarCaso(en)
    if (errores.length) return falla(errores[0])
    const anio = Number(hoyEnLima().slice(0, 4))
    const d = dev(e); d.ultimo[anio] = (d.ultimo[anio] ?? 0) + 1
    const ahoraIso = ahora()
    const c: CasoDevolucion = {
      id: nuevoId(), numero: numeroCaso(anio, d.ultimo[anio]), origen: 'RECOJO_POSTERIOR', estado: 'ESPERANDO_CLIENTE', ambito: 'PROVINCIA', resolucion: en.resolucion,
      cliente: { ruc: en.cliente.ruc.trim(), nombre: en.cliente.nombre.trim(), direccion: en.cliente.direccion?.trim() || undefined }, vendedor: en.vendedor?.trim() || undefined,
      salidaId: origen.salidaId, salidaNumero: origen.salidaNumero, pedidoNumero: origen.pedidoNumero, guia: origen.guia, factura: en.factura,
      entregadoEn: en.entregadoEn || (origen.entrega ? `${origen.entrega}T12:00:00-05:00` : null), creadoEn: ahoraIso, creadoPor: { id: actor.id, nombre: actor.nombre },
      lineas: origen.lineas.map((l) => ({ id: nuevoId(), productoCodigo: l.productoCodigo, producto: l.producto, lote: l.lote, vence: l.vence, despachada: l.cantidad, aceptada: null, aDevolver: 0, guia: origen.guia, factura: null, motivo: '' })),
      hitosGreen: [], tareas: [], eventos: [], observaciones: en.observaciones?.trim() || undefined, ejemplo: (origen as OrdenEjemplo).ejemplo || undefined,
    }
    d.casos.push(c)
    this.evento(c, 'CREADO', actor.nombre, `${ETIQUETA_ORIGEN[c.origen]} · ${c.cliente.nombre}`)
    this.evento(c, 'ESPERANDO_CLIENTE', actor.nombre, 'El cliente llena el enlace.')
    registrar(e, actor, 'devolucion_creada', 'devolucion_casos', c.id, `${c.numero} · ESPERANDO_CLIENTE`)
    return { ok: true, id: c.id, numero: c.numero, resultado: 'ESPERANDO_CLIENTE', fuera72h: false, rechazoTotal: false }
  }

  private caso(e: EstadoDemo, id: string) { return dev(e).casos.find((c) => c.id === id) }

  async casosDevolucion(actor: Actor): Promise<CasoDevolucion[]> {
    const e = estadoE(); await this.sembrarDevoluciones(e)
    if (!puedeVerDevoluciones(actor.roles) && !puedeContarDevolucion(actor.roles)) return []
    return structuredClone([...dev(e).casos].reverse()).map((c) => this.conSolicitud(e, c))
  }

  async casoDevolucion(id: string, actor: Actor): Promise<CasoDevolucion | null> {
    const e = estadoE(); await this.sembrarDevoluciones(e)
    if (!puedeVerDevoluciones(actor.roles) && !puedeContarDevolucion(actor.roles)) return null
    const c = this.caso(e, id)
    return c ? this.conSolicitud(e, structuredClone(c)) : null
  }

  async motivosDevolucion(): Promise<MotivoDevolucion[]> { return structuredClone([...MOTIVOS_DE_FABRICA]) }
  async parametrosDevolucion(): Promise<ParametrosDevolucion> { return { ...PARAMETROS_DE_FABRICA } }

  async ordenesParaDevolucion(texto: string, actor: Actor): Promise<OrdenOrigenDevolucion[]> {
    const e = estadoE()
    if (!puedeRegistrarDevolucion(actor.roles)) return []
    const q = texto.trim().toUpperCase()
    if (q.length < 3) return []
    return (await this.origenes(e)).filter((o) => [o.salidaNumero, o.guia, o.pedidoNumero ?? ''].some((x) => x.toUpperCase().includes(q))).slice(0, 10)
  }

  async ordenesRecientesParaDevolucion(actor: Actor): Promise<OrdenOrigenDevolucion[]> {
    const e = estadoE(); await this.sembrarDevoluciones(e)
    if (!puedeRegistrarDevolucion(actor.roles)) return []
    const conCaso = new Set(dev(e).casos.filter((c) => c.estado !== 'RECHAZADO' && c.salidaId).map((c) => c.salidaId))
    return (await this.origenes(e)).filter((o) => !conCaso.has(o.salidaId)).sort((a, b) => b.salidaNumero.localeCompare(a.salidaNumero)).slice(0, 20)
  }

  async crearCasoDevolucion(en: EntradaCaso, actor: Actor): Promise<ResultadoAccion<ResultadoCasoNuevo>> {
    const e = estadoE(); await this.sembrarDevoluciones(e)
    if (!puedeRegistrarDevolucion(actor.roles)) return falla('No tienes permiso para abrir casos de devolución')
    const origen = en.salidaId ? (await this.origenes(e)).find((o) => o.salidaId === en.salidaId) ?? null : null
    if (en.salidaId && !origen) return falla('No encontramos esa orden')
    return this.crearEn(e, en, actor, origen)
  }

  async decidirExcepcionDevolucion(id: string, aprobar: boolean, motivo: string, actor: Actor): Promise<ResultadoAccion> {
    const e = estadoE(); await this.sembrarDevoluciones(e)
    if (!puedeAprobarDevoluciones(actor.roles)) return falla('No tienes permiso para aprobar devoluciones')
    const c = this.caso(e, id)
    if (!c) return falla('No encontramos ese caso')
    if (c.estado !== 'POR_APROBAR') return falla('Este caso no está por aprobar')
    if (!aprobar && !motivo.trim()) return falla('Escribe por qué no procede')
    c.estado = aprobar ? 'APROBADO' : 'RECHAZADO'
    c.decision = { resultado: aprobar ? 'EXCEPCION_APROBADA' : 'RECHAZADA', por: { id: actor.id, nombre: actor.nombre }, en: ahora(), motivo: motivo.trim() || undefined }
    this.evento(c, aprobar ? 'EXCEPCION_APROBADA' : 'RECHAZADO', actor.nombre, motivo.trim() || undefined)
    for (const a of dev(e).avisos) if (a.casoId === id && a.tipo === 'POR_APROBAR') a.leido = true
    if (aprobar) this.avisar(e, c, 'APROBADO', 'gestor_devoluciones', `Devolución ${c.numero} (${c.cliente.nombre}): excepción aprobada. Sigue el recojo y el conteo.`)
    if (aprobar) this.crearIngreso(e, c, actor)
    registrar(e, actor, aprobar ? 'devolucion_excepcion_aprobada' : 'devolucion_rechazada', 'devolucion_casos', id, c.numero, motivo.trim() || undefined)
    return { ok: true }
  }

  async registrarConteoDevolucion(id: string, conteo: ConteoLinea[], actor: Actor): Promise<ResultadoAccion> {
    const e = estadoE(); await this.sembrarDevoluciones(e)
    if (!puedeContarDevolucion(actor.roles)) return falla('No tienes permiso para contar devoluciones')
    const c = this.caso(e, id)
    if (!c) return falla('No encontramos ese caso')
    if (c.estado !== 'APROBADO') return falla('Solo se cuenta un caso aprobado')
    if (c.solicitudId) return falla('Este caso se cuenta en el acta de recepción de su solicitud de ingreso')
    if (c.origen === 'RECOJO_POSTERIOR' && c.ambito === 'LIMA' && !c.retiradoEn) return falla('Primero registra el retiro de la mercadería (recojo en Lima)')
    if (c.origen === 'RECOJO_POSTERIOR' && c.ambito === 'PROVINCIA' && !c.hitosGreen.some((h) => h.hito === 'ENTREGA_LURIN')) return falla('Primero registra la entrega de Green en Lurín')
    const errores = validarConteo(c, conteo)
    if (errores.length) return falla(errores[0])
    for (const l of c.lineas.filter((x) => x.aDevolver > 0)) {
      const x = conteo.find((y) => y.lineaId === l.id)!
      l.recibida = x.recibida; l.estadoExterior = x.estadoExterior
    }
    c.estado = 'CONTADO'; c.conteo = { por: { id: actor.id, nombre: actor.nombre }, en: ahora() }
    this.evento(c, 'CONTADO', actor.nombre, c.lineas.filter((l) => l.aDevolver > 0).map((l) => `${l.producto} (lote ${l.lote}): ${l.recibida} de ${l.aDevolver}`).join('; '))
    registrar(e, actor, 'devolucion_contada', 'devolucion_casos', id, c.numero)
    return { ok: true }
  }

  async verificarConteoDevolucion(id: string, actor: Actor): Promise<ResultadoAccion> {
    const e = estadoE(); await this.sembrarDevoluciones(e)
    if (!puedeContarDevolucion(actor.roles)) return falla('No tienes permiso para verificar devoluciones')
    const c = this.caso(e, id)
    if (!c) return falla('No encontramos ese caso')
    if (c.estado !== 'CONTADO') return falla('Este caso no está contado')
    if (c.conteo?.por.id === actor.id) return falla('Verifica otra persona: tú hiciste el conteo')
    c.estado = 'VERIFICADO'; c.verificacion = { por: { id: actor.id, nombre: actor.nombre }, en: ahora() }
    const dif = c.lineas.filter((l) => l.recibida != null && l.recibida !== l.aDevolver).map((l) => `${l.producto} (lote ${l.lote}): esperado ${l.aDevolver}, recibido ${l.recibida}`).join('; ')
    this.evento(c, 'VERIFICADO', actor.nombre, dif ? `Con diferencias: ${dif}` : 'Sin diferencias.')
    if (c.resolucion === 'NOTA_CREDITO')
      this.avisar(e, c, 'CONTEO_VERIFICADO', 'facturacion', `Devolución ${c.numero} (${c.cliente.nombre}): conteo verificado. Ya puedes emitir la nota de crédito por lo recibido${dif ? `. Diferencias: ${dif}` : ''}.`)
    else this.avisar(e, c, 'CONTEO_VERIFICADO', 'gestor_devoluciones', `Devolución ${c.numero} (${c.cliente.nombre}): conteo verificado. Registra el canje (lo recogido, lo entregado y su documento)${dif ? `. Diferencias: ${dif}` : ''}.`)
    registrar(e, actor, 'devolucion_verificada', 'devolucion_casos', id, c.numero)
    return { ok: true }
  }

  async registrarNotaDevolucion(id: string, nota: NotaDevolucion, actor: Actor): Promise<ResultadoAccion> {
    const e = estadoE(); await this.sembrarDevoluciones(e)
    if (!puedeRegistrarNota(actor.roles)) return falla('No tienes permiso para registrar la nota de crédito')
    const c = this.caso(e, id)
    if (!c) return falla('No encontramos ese caso')
    if (c.estado !== 'VERIFICADO') return falla('La nota de crédito va después del conteo verificado')
    if (c.resolucion !== 'NOTA_CREDITO') return falla('Este caso se resuelve con canje, no con nota de crédito')
    if (c.nota?.enviadaEn) return falla('La nota de crédito ya está registrada y enviada')
    const numero = nota.numero.trim().toUpperCase()
    if (!/^[A-Z0-9]{4}-\d{1,8}$/.test(numero)) return falla('Escribe la serie y el número de la nota (por ejemplo FC01-123)')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nota.fecha)) return falla('Escribe la fecha de la nota')
    if (nota.enviadaEn && nota.enviadaEn.slice(0, 10) < nota.fecha) return falla('El envío no puede ser anterior a la fecha de la nota')
    const primeraNota = !c.nota
    c.nota = { numero, fecha: nota.fecha, enviadaEn: nota.enviadaEn || null, origen: 'REGISTRADA' }
    if (primeraNota && c.reprogramar) {
      this.evento(c, 'REPROGRAMAR', undefined, 'El cliente sí lo quiere otro día: el pedido se ingresa de nuevo en Pedidos.')
      this.avisar(e, c, 'REPROGRAMAR', 'aprobador_devoluciones', `Devolución ${c.numero} (${c.cliente.nombre}): nota ${numero} emitida. El cliente sí quiere el pedido ${c.pedidoNumero ?? ''} otro día: pide al vendedor que lo ingrese de nuevo en Pedidos (sale con guía y factura nuevas).`)
    }
    if (nota.enviadaEn) {
      c.cierreComercial = { tipo: 'NOTA', en: ahora() }
      for (const a of dev(e).avisos) if (a.casoId === id && a.tipo === 'CONTEO_VERIFICADO') a.leido = true
    }
    this.evento(c, nota.enviadaEn ? 'NOTA_ENVIADA' : 'NOTA_REGISTRADA', actor.nombre, `Nota ${numero} del ${nota.fecha}`)
    registrar(e, actor, 'devolucion_nota_registrada', 'devolucion_casos', id, `${c.numero} · ${numero}`)
    return { ok: true }
  }

  async cerrarTareaBajaGuia(id: string, fecha: string, actor: Actor): Promise<ResultadoAccion> {
    const e = estadoE(); await this.sembrarDevoluciones(e)
    if (!puedeGestionarDevoluciones(actor.roles)) return falla('No tienes permiso para cerrar la tarea de baja de guía')
    const c = this.caso(e, id)
    if (!c) return falla('No encontramos ese caso')
    const t = c.tareas.find((x) => x.tipo === 'BAJA_GUIA')
    if (!t) return falla('Este caso no tiene tarea de baja de guía (solo el rechazo total la tiene)')
    if (t.cerradaEn) return falla('La baja de la guía ya está registrada')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return falla('Escribe la fecha de la baja')
    if (fecha > hoyEnLima()) return falla('La fecha de la baja no puede ser futura')
    Object.assign(t, { cerradaEn: ahora(), fechaBaja: fecha, cerradaPor: actor.nombre })
    this.evento(c, 'BAJA_GUIA', actor.nombre, `Guía ${c.guia ?? ''} dada de baja el ${fecha}.`)
    registrar(e, actor, 'devolucion_baja_guia', 'devolucion_tareas', t.id, `${c.numero} · ${c.guia ?? ''}`)
    return { ok: true }
  }

  async avisosDevolucion(actor: Actor): Promise<AvisoDevolucion[]> {
    const e = estadoE(); await this.sembrarDevoluciones(e)
    const todos = actor.roles.includes('admin_wms')
    const mios = new Set(destinosDe(actor.roles))
    return structuredClone(dev(e).avisos.filter((a) => todos || mios.has(a.destino)).reverse())
  }

  async marcarAvisoDevolucion(id: string, actor: Actor): Promise<ResultadoAccion> {
    const e = estadoE(); await this.sembrarDevoluciones(e)
    const a = dev(e).avisos.find((x) => x.id === id)
    if (!a) return falla('No encontramos ese aviso')
    if (!(actor.roles.includes(a.destino) || actor.roles.includes('admin_wms'))) return falla('Este aviso no es para ti')
    a.leido = true
    return { ok: true }
  }

  async facturasCandidatasDevolucion(ruc: string, actor: Actor): Promise<FacturaCandidata[]> {
    const e = estadoE()
    if (!puedeRegistrarNota(actor.roles) && !puedeGestionarDevoluciones(actor.roles)) return []
    const comprobantes = (e as EstadoDemo & { facturacion?: { comprobantes: import('@/domain/facturacion').ComprobanteVista[] } }).facturacion?.comprobantes ?? []
    const delWms: FacturaCandidata[] = comprobantes.filter((c) => c.tipo === 'FACTURA' && c.estado === 'EMITIDO' && c.cliente.documento === ruc)
      .map((c) => ({ numero: c.numeroCompleto, fecha: c.fechaEmision, clienteRuc: ruc, comprobanteId: c.id, saldo: null, productos: c.lineas.map((l) => ({ codigo: l.productoCodigo, pendiente: l.cantidad })) }))
    return [...delWms, ...facturasEjemplo().filter((f) => f.clienteRuc === ruc)]
  }

  // ── Fase B ──
  async programarRecojoDevolucion(id: string, fecha: string, actor: Actor): Promise<ResultadoAccion> {
    const e = estadoE(); await this.sembrarDevoluciones(e)
    if (!puedeGestionarDevoluciones(actor.roles)) return falla('No tienes permiso para programar el recojo')
    const c = this.caso(e, id)
    if (!c) return falla('No encontramos ese caso')
    const error = validarProgramarRecojo(c, fecha, hoyEnLima())
    if (error) return falla(error)
    const re = !!c.recojoProgramado
    c.recojoProgramado = { fecha, por: { id: actor.id, nombre: actor.nombre } }
    this.evento(c, re ? 'RECOJO_REPROGRAMADO' : 'RECOJO_PROGRAMADO', actor.nombre, `Recojo el ${fecha}.`)
    registrar(e, actor, 'devolucion_recojo_programado', 'devolucion_casos', id, `${c.numero} · ${fecha}`)
    return { ok: true }
  }

  async registrarRetiroDevolucion(id: string, fecha: string, actor: Actor): Promise<ResultadoAccion> {
    const e = estadoE(); await this.sembrarDevoluciones(e)
    if (!puedeGestionarDevoluciones(actor.roles)) return falla('No tienes permiso para registrar el retiro')
    const c = this.caso(e, id)
    if (!c) return falla('No encontramos ese caso')
    const error = validarRetiro(c, fecha, hoyEnLima())
    if (error) return falla(error)
    c.retiradoEn = `${fecha}T12:00:00-05:00`
    this.evento(c, 'RETIRADO', actor.nombre, `Mercadería retirada el ${fecha}. Sigue el conteo en el Área de Devoluciones.`)
    registrar(e, actor, 'devolucion_retiro', 'devolucion_casos', id, `${c.numero} · ${fecha}`)
    return { ok: true }
  }

  async registrarHitoDevolucion(id: string, hito: HitoGreen, fecha: string, ticket: string, actor: Actor): Promise<ResultadoAccion> {
    const e = estadoE(); await this.sembrarDevoluciones(e)
    if (!puedeGestionarDevoluciones(actor.roles)) return falla('No tienes permiso para registrar los hitos de Green')
    const c = this.caso(e, id)
    if (!c) return falla('No encontramos ese caso')
    if (c.origen !== 'RECOJO_POSTERIOR' || c.ambito !== 'PROVINCIA') return falla('Los hitos de Green son de un recojo de provincia')
    if (c.estado !== 'APROBADO') return falla('Los hitos de Green se registran con el caso aprobado')
    if (/^\d{4}-\d{2}-\d{2}$/.test(fecha) && fecha > hoyEnLima()) return falla('La fecha del hito no puede ser futura')
    const error = validarHitoGreen(c.hitosGreen, { hito, fecha, ticket })
    if (error) return falla(error)
    c.hitosGreen.push({ hito, fecha, ticket: ticket.trim(), por: actor.nombre })
    this.evento(c, 'HITO_GREEN', actor.nombre, `${ETIQUETA_HITO_GREEN[hito]}: ${fecha} · ticket ${ticket.trim()}.`)
    registrar(e, actor, 'devolucion_hito_green', 'devolucion_casos', id, `${c.numero} · ${hito}`)
    return { ok: true }
  }

  async registrarCanjeDevolucion(id: string, canje: EntradaCanje, actor: Actor): Promise<ResultadoAccion> {
    const e = estadoE(); await this.sembrarDevoluciones(e)
    if (!puedeGestionarDevoluciones(actor.roles)) return falla('No tienes permiso para registrar el canje')
    const c = this.caso(e, id)
    if (!c) return falla('No encontramos ese caso')
    const error = validarCanje(c, canje)
    if (error) return falla(error)
    const en = ahora()
    c.canje = { recogido: canje.recogido.trim(), entregado: canje.entregado.trim(), documento: canje.documento.trim(), en }
    c.cierreComercial = { tipo: 'CANJE', en }
    this.evento(c, 'CANJE', actor.nombre, `Recogido: ${c.canje.recogido} · Entregado: ${c.canje.entregado} · Documento ${c.canje.documento}.`)
    for (const a of dev(e).avisos) if (a.casoId === id && a.tipo === 'CONTEO_VERIFICADO') a.leido = true
    registrar(e, actor, 'devolucion_canje', 'devolucion_casos', id, `${c.numero} · ${c.canje.documento}`)
    return { ok: true }
  }

  async revisarNotasDemoradas(actor: Actor): Promise<number> {
    const e = estadoE(); await this.sembrarDevoluciones(e)
    if (!puedeVerDevoluciones(actor.roles)) return 0
    const d = dev(e); const hoy = hoyEnLima(); let n = 0
    for (const c of d.casos) {
      if (c.estado !== 'VERIFICADO' || c.resolucion !== 'NOTA_CREDITO' || c.cierreComercial || c.nota?.enviadaEn || !c.verificacion) continue
      if (d.avisos.some((a) => a.casoId === c.id && a.tipo === 'NOTA_DEMORADA')) continue
      const habiles = diasHabilesEntre(c.verificacion.en.slice(0, 10), hoy)
      if (habiles <= PARAMETROS_DE_FABRICA.diasAlertaNc) continue
      const msg = `Devolución ${c.numero} (${c.cliente.nombre}): la nota de crédito lleva ${habiles} días hábiles sin enviarse desde el conteo verificado.`
      this.avisar(e, c, 'NOTA_DEMORADA', 'aprobador_devoluciones', msg); this.avisar(e, c, 'NOTA_DEMORADA', 'gestor_devoluciones', msg)
      this.evento(c, 'NOTA_DEMORADA', undefined, `${habiles} días hábiles sin enviar la nota (alerta a partir de ${PARAMETROS_DE_FABRICA.diasAlertaNc}).`)
      n++
    }
    return n
  }

  async crearEnlaceDevolucion(id: string, actor: Actor): Promise<ResultadoAccion<{ token: string; venceEn: string }>> {
    const e = estadoE(); await this.sembrarDevoluciones(e)
    if (!puedeGestionarDevoluciones(actor.roles)) return falla('No tienes permiso para generar el enlace de devolución')
    const c = this.caso(e, id)
    if (!c) return falla('No encontramos ese caso')
    if (c.estado !== 'ESPERANDO_CLIENTE') return falla('El enlace es para un caso que espera al cliente')
    const d = dev(e); const t = Date.now()
    for (const x of d.enlaces) if (x.casoId === id && !x.revocadoEn && !x.usadoEn) x.revocadoEn = t
    const token = randomBytes(24).toString('hex')
    const venceEn = t + PARAMETROS_DE_FABRICA.diasVigenciaEnlace * DIA
    d.enlaces.push({ id: nuevoId(), casoId: id, hash: hash(token), creadoEn: t, venceEn })
    c.enlace = { venceEn: new Date(venceEn).toISOString(), usado: false }
    const vence = new Date(venceEn).toISOString().slice(0, 10)
    this.evento(c, 'ENLACE_CREADO', actor.nombre, `Enlace para el cliente; vence el ${vence.slice(8, 10)}/${vence.slice(5, 7)}/${vence.slice(0, 4)}.`)
    registrar(e, actor, 'devolucion_enlace_creado', 'devolucion_enlaces', id, c.numero)
    return { ok: true, token, venceEn: new Date(venceEn).toISOString() }
  }

  /** El mismo límite que `_seguimiento_espera` (0047): 5 fallos por enlace, 8 por IP y 300 en total, en 15 minutos. */
  private esperaDevolucion(e: EstadoDemo, ip: string, clave: string): number {
    const t = Date.now(); const fallos = dev(e).intentos.filter((i) => !i.ok && t - i.en < QUINCE_MIN)
    let max = 0
    for (const [lista, tope] of [[fallos.filter((i) => i.clave === clave), 5], [fallos.filter((i) => i.ip === ip), 8], [fallos, 300]] as const)
      if (lista.length >= tope) max = Math.max(max, Math.ceil((Math.min(...lista.map((i) => i.en)) + QUINCE_MIN - t) / 1000))
    return max
  }
  private intentoDevolucion(e: EstadoDemo, ip: string, clave: string, ok: boolean) {
    const d = dev(e); d.intentos.push({ ip, clave, ok, en: Date.now() }); d.intentos = d.intentos.filter((i) => Date.now() - i.en < DIA)
  }
  /** Token + RUC: el enlace vigente de ese caso y ese RUC, o la razón de no darlo (con el mismo límite de intentos que la base). */
  private accesoDevolucion(e: EstadoDemo, token: string, ruc: string, ipCruda: string): { enlace: EnlaceDemo; caso: CasoDevolucion; ip: string; clave: string } | { resp: { estado: 'ESPERA'; esperaSegundos: number } | { estado: 'NO_ENCONTRADO' } } {
    const ip = hash(ipCruda); const clave = `devolucion:${hash(token.trim()).slice(0, 16)}`
    const espera = this.esperaDevolucion(e, ip, clave)
    if (espera > 0) return { resp: { estado: 'ESPERA', esperaSegundos: espera } }
    const x = dev(e).enlaces.find((y) => y.hash === hash(token.trim()) && !y.revocadoEn && y.venceEn > Date.now())
    const c = x ? this.caso(e, x.casoId) : undefined
    if (!x || !c || !/^\d{11}$/.test(ruc.trim()) || c.cliente.ruc !== ruc.trim()) { this.intentoDevolucion(e, ip, clave, false); return { resp: { estado: 'NO_ENCONTRADO' } } }
    this.intentoDevolucion(e, ip, clave, true)
    return { enlace: x, caso: c, ip, clave }
  }

  async devolucionPorEnlace(token: string, ruc: string, ip: string): Promise<RespuestaEnlaceDevolucion> {
    const e = estadoE(); await this.sembrarDevoluciones(e)
    const a = this.accesoDevolucion(e, token, ruc, ip)
    if ('resp' in a) return a.resp
    const correo = PARAMETROS_DE_FABRICA.correoDevoluciones
    if (a.enlace.usadoEn || a.caso.estado !== 'ESPERANDO_CLIENTE') return { estado: 'ENVIADO', numero: a.caso.numero, correo }
    return {
      estado: 'OK', correo,
      caso: { numero: a.caso.numero, cliente: a.caso.cliente.nombre, guia: a.caso.guia, lineas: a.caso.lineas.map((l) => ({ id: l.id, productoCodigo: l.productoCodigo, producto: l.producto, lote: l.lote, vence: l.vence ?? null, despachada: l.despachada ?? 0 })) },
    }
  }

  async enviarDevolucionPorEnlace(token: string, envio: EnvioCliente, ip: string): Promise<RespuestaEnvioDevolucion> {
    const e = estadoE(); await this.sembrarDevoluciones(e)
    const a = this.accesoDevolucion(e, token, envio.ruc, ip)
    if ('resp' in a) return a.resp
    const { caso: c, enlace } = a
    const correo = PARAMETROS_DE_FABRICA.correoDevoluciones
    if (enlace.usadoEn || c.estado !== 'ESPERANDO_CLIENTE') return { estado: 'ENVIADO', numero: c.numero, correo }
    const errores = validarEnvioCliente(envio, c.lineas.map((l) => ({ id: l.id, despachada: l.despachada ?? 0 })))
    if (errores.length) return { estado: 'INVALIDO', mensaje: errores[0] }
    for (const x of envio.lineas.filter((y) => y.cantidad > 0)) {
      const l = c.lineas.find((y) => y.id === x.lineaId)!
      Object.assign(l, { aDevolver: x.cantidad, lote: x.lote.trim(), vence: x.vence, motivo: motivoPorCodigo(x.motivo)!.codigo, motivoTexto: x.motivoTexto?.trim() || null })
    }
    const ahoraIso = ahora()
    const evaluacion = evaluarMatriz({ origen: c.origen, resolucion: c.resolucion, guia: c.guia, lineas: c.lineas.filter((l) => l.aDevolver > 0), entregadoEn: c.entregadoEn }, ahoraIso)
    const aprobado = evaluacion.resultado === 'AUTOMATICA'
    Object.assign(c, {
      estado: aprobado ? 'APROBADO' : 'POR_APROBAR', evaluacion,
      contacto: { nombre: envio.contacto.nombre.trim(), cargo: envio.contacto.cargo?.trim() || undefined, celular: envio.contacto.celular.replace(/\s/g, ''), correo: envio.contacto.correo?.trim() || undefined },
      recojo: { direccion: envio.recojo.direccion.trim(), distrito: envio.recojo.distrito.trim(), provincia: envio.recojo.provincia.trim(), referencia: envio.recojo.referencia?.trim() || undefined },
      decision: aprobado ? { resultado: 'AUTOMATICA', en: ahoraIso } : undefined, enlace: { venceEn: new Date(enlace.venceEn).toISOString(), usado: true },
    })
    enlace.usadoEn = Date.now()
    this.evento(c, 'CLIENTE_ENVIO', envio.contacto.nombre.trim(), 'El cliente envió su devolución desde el enlace.')
    if (aprobado) this.evento(c, 'APROBADO_AUTOMATICO', undefined, 'La matriz lo aprobó sola.')
    else {
      this.evento(c, 'EXCEPCION', undefined, evaluacion.fuera72h ? 'Fuera de 72 h: va a excepción (no se rechaza sola).' : 'La matriz lo mandó a excepción.')
      this.avisar(e, c, 'POR_APROBAR', 'aprobador_devoluciones', `Devolución ${c.numero} (${c.cliente.nombre}) espera tu aprobación${evaluacion.fuera72h ? ': Fuera de 72 h' : ''}.`)
    }
    if (aprobado) this.crearIngreso(e, c, c.creadoPor?.id ? { id: c.creadoPor.id, nombre: c.creadoPor.nombre, roles: ['gestor_devoluciones'] } : { id: 'cliente', nombre: 'Cliente', roles: [] })
    this.avisar(e, c, 'CLIENTE_ENVIO', 'gestor_devoluciones', `Devolución ${c.numero} (${c.cliente.nombre}): el cliente llenó el enlace. ${aprobado ? 'La matriz la aprobó sola.' : 'Va a excepción.'} Sigue pedir el recojo a Green.`)
    return { estado: 'OK', numero: c.numero, resultado: evaluacion.resultado, correo }
  }

  // ── 0092: el caso aprobado se recibe como una solicitud de ingreso ──

  private conSolicitud(e: EstadoDemo, c: CasoDevolucion): CasoDevolucion {
    const sol = c.solicitudId ? e.solicitudes.find((x) => x.id === c.solicitudId) : undefined
    return sol ? { ...c, solicitudNumero: sol.numero, solicitudEstado: sol.estado } : c
  }

  /** `_ingreso_de_caso_devolucion` + el trigger de 0092: sin factura o boleta de origen (o sin el producto en el catálogo), el caso pide completarla a mano. */
  private crearIngreso(e: EstadoDemo, c: CasoDevolucion, actor: Actor, doc?: { tipo: 'FACTURA' | 'BOLETA'; numero: string }): ResultadoAccion<{ id: string }> {
    if (c.solicitudId) return { ok: true, id: c.solicitudId }
    // `_doc_origen_devolucion`: la factura del caso o, si no, la factura emitida de su orden en Facturación
    const emitida = c.salidaId ? ((e as EstadoDemo & { facturacion?: { comprobantes: { tipo: string; estado: string; salidaId?: string; numeroCompleto: string }[] } }).facturacion?.comprobantes ?? [])
      .find((x) => x.tipo === 'FACTURA' && x.estado === 'EMITIDO' && x.salidaId === c.salidaId) : undefined
    const numero = doc?.numero ?? (c.factura?.numero?.trim().toUpperCase() || emitida?.numeroCompleto)
    const tipo = doc?.tipo ?? (numero?.startsWith('B') ? 'BOLETA' : 'FACTURA')
    const fallo = (mensaje: string): ResultadoAccion<{ id: string }> => {
      if (!doc && !c.eventos.some((x) => x.tipo === 'INGRESO_A_MANO')) {
        c.ingresoAMano = mensaje
        this.evento(c, 'INGRESO_A_MANO', undefined, mensaje)
        this.avisar(e, c, 'INGRESO_A_MANO', 'gestor_devoluciones', `Devolución ${c.numero} (${c.cliente.nombre}): no se pudo crear su solicitud de ingreso (${mensaje}). Complétala desde el caso.`)
      }
      return falla(mensaje)
    }
    if (!numero) return fallo('Falta la factura o boleta de origen: escríbela en el caso para crear la solicitud de ingreso.')
    const salida = c.salidaId ? desp(e).salidas.find((x) => x.id === c.salidaId) : undefined
    const lineas = []
    for (const l of c.lineas.filter((x) => x.aDevolver > 0)) {
      const prod = e.panorama.productos.find((p) => p.id === l.productoId || p.codigo === l.productoCodigo)
      if (!prod) return fallo(`No encontramos el producto ${l.productoCodigo} en el catálogo`)
      if (!l.vence) return fallo(`${l.producto} (lote ${l.lote}): falta la fecha de vencimiento para anunciar la devolución`)
      lineas.push({ productoId: prod.id, lote: l.lote, vence: l.vence, cantidad: l.aDevolver })
    }
    if (!lineas.length) return fallo('El caso no tiene productos por devolver')
    const sistema: Actor = { id: actor.id, nombre: actor.nombre, roles: ['asistente_dt'] }
    const r = new MotorEntradas().crearSolicitud({
      tipo: 'DEVOLUCION', propietarioId: salida?.propietarioId ?? e.panorama.propietarios[0]?.id, guiaNumero: c.guia, docOriginalTipo: tipo, docOriginalNumero: numero,
      motivo: `Devolución ${c.numero} · ${c.cliente.nombre}`, observaciones: c.observaciones, lineas,
    }, false, sistema)
    if (!r.ok) return fallo(r.mensaje)
    const sol = e.solicitudes.find((x) => x.id === r.id)!
    sol.estado = 'ENVIADA'; sol.creadoPor = actor.nombre
    if (salida) sol.retorno = { salidaId: salida.id, salidaNumero: salida.numero, motivo: c.lineas.filter((l) => l.aDevolver > 0).every((l) => l.motivo === 'NO_ENTREGADO') ? 'NO_ENTREGADO' : 'RECHAZADO_CLIENTE', guiaNumero: c.guia }
    c.solicitudId = r.id; c.solicitudNumero = r.numero; c.ingresoAMano = null
    this.evento(c, 'INGRESO_CREADO', undefined, `Solicitud de ingreso ${r.numero} (por autorizar).`)
    alertar(e, 'RETORNO_POR_AUTORIZAR', 'asistente_dt', `La devolución ${c.numero} (${c.cliente.nombre}) tiene su solicitud de ingreso ${r.numero} por autorizar. Autorízala para que el almacén la reciba.`, `retorno:${r.id}`, r.id)
    for (const a of dev(e).avisos) if (a.casoId === c.id && a.tipo === 'INGRESO_A_MANO') a.leido = true
    return { ok: true, id: r.id }
  }

  async crearIngresoDeDevolucion(id: string, docTipo: 'FACTURA' | 'BOLETA', docNumero: string, actor: Actor): Promise<ResultadoAccion<{ id: string }>> {
    const e = estadoE(); await this.sembrarDevoluciones(e)
    if (!puedeRegistrarDevolucion(actor.roles)) return falla('No tienes permiso para crear la solicitud de esta devolución')
    const c = this.caso(e, id)
    if (!c) return falla('No encontramos ese caso')
    if (c.estado !== 'APROBADO') return falla('La solicitud de ingreso se crea con el caso aprobado')
    const numero = docNumero.trim().toUpperCase()
    if (!/^[A-Z0-9]{4}-\d{1,8}$/.test(numero)) return falla('Escribe la factura o boleta como serie-número (ej.: F001-123)')
    if (docTipo !== 'FACTURA' && docTipo !== 'BOLETA') return falla('Elige factura o boleta')
    return this.crearIngreso(e, c, actor, { tipo: docTipo, numero })
  }

  /** `devoluciones_avisadas_por_conductor`: rechazos y «no se pudo entregar» de Mis rutas, sin deshacer y sin caso todavía. */
  async avisadasPorConductor(actor: Actor): Promise<AvisadaPorConductor[]> {
    const e = estadoE(); await this.sembrarDevoluciones(e)
    if (!puedeRegistrarDevolucion(actor.roles) && !puedeAprobarDevoluciones(actor.roles)) return []
    const guardados = (e as EstadoDemo & { eventosParada?: (EventoParadaVista & { paradaId: string; rutaId: string })[] }).eventosParada ?? []
    const origenes = await this.origenes(e)
    const d = desp(e)
    const fuera = new Set(dev(e).casos.filter((c) => c.estado !== 'RECHAZADO' && c.salidaId).map((c) => c.salidaId!))
    for (const s of e.solicitudes) if (s.retorno && s.estado !== 'ANULADA') fuera.add(s.retorno.salidaId)
    const out: AvisadaPorConductor[] = []
    for (const paradaId of new Set(guardados.map((x) => x.paradaId))) {
      const vigentes = eventosVigentes(guardados.filter((x) => x.paradaId === paradaId))
      const ultimo = vigentes.filter((x) => x.evento === 'RECHAZADO' || x.evento === 'NO_ENTREGADO').pop()
      if (!ultimo) continue
      const ruta = d.rutas.find((r) => r.paradas.some((p) => p.id === paradaId))
      const parada = ruta?.paradas.find((p) => p.id === paradaId)
      if (!ruta || !parada?.salidaId || fuera.has(parada.salidaId)) continue
      const o = origenes.find((x) => x.salidaId === parada.salidaId)
      const conductor = d.personal.find((p) => p.id === ruta.conductorId)?.nombre
      out.push({ paradaId, evento: ultimo.evento as 'RECHAZADO' | 'NO_ENTREGADO', motivo: ultimo.motivo ?? undefined, hora: ultimo.hora, ruta: ruta.numero, conductor, salidaId: parada.salidaId,
        salidaNumero: o?.salidaNumero ?? d.salidas.find((x) => x.id === parada.salidaId)?.numero, pedidoNumero: o?.pedidoNumero, cliente: o?.cliente ?? 'Cliente', ruc: o?.ruc })
    }
    return out.sort((a, b) => b.hora.localeCompare(a.hora))
  }
}

/** `devolucion_conteo_por_acta` (0092): la firma del responsable del conteo da el caso por contado y avisa a Facturación (o al gestor, en el cambio mano a mano). */
alFirmarConteo.push((e, solicitudId, actor) => {
  const c = dev(e).casos.find((x) => x.solicitudId === solicitudId)
  if (!c || c.nota || c.estado === 'CERRADO' || c.estado === 'RECHAZADO') return
  const s = e.solicitudes.find((x) => x.id === solicitudId)
  if (!s) return
  const cambio = c.eventos.some((x) => x.tipo === 'CONTEO_EN_ACTA' || x.tipo === 'CONTEO_CAMBIO')
  for (const l of c.lineas) {
    l.recibida = s.lineas.filter((y) => y.productoId === l.productoId && y.lote.toUpperCase() === l.lote.toUpperCase()).reduce((t, y) => t + y.cantidad, 0)
  }
  const hora = ahora()
  c.estado = 'VERIFICADO'
  c.conteo = { por: { id: actor.id, nombre: actor.nombre }, en: hora }; c.verificacion = { por: { id: actor.id, nombre: actor.nombre }, en: hora }
  c.eventos.push({ tipo: cambio ? 'CONTEO_CAMBIO' : 'CONTEO_EN_ACTA', en: hora, por: actor.nombre, detalle: `Contado en el acta de ${s.numero}.` })
  const canje = c.resolucion === 'CANJE'
  dev(e).avisos.unshift({ id: nuevoId(), casoId: c.id, casoNumero: c.numero, tipo: cambio ? 'CONTEO_CAMBIO' : 'CONTEO_VERIFICADO', destino: canje ? 'gestor_devoluciones' : 'facturacion',
    mensaje: cambio ? `Devolución ${c.numero} (${c.cliente.nombre}): el conteo cambió. Revisa las cantidades antes de emitir la nota de crédito.`
      : canje ? `Devolución ${c.numero} (${c.cliente.nombre}) ya está contada: entrega el reemplazo.` : `Devolución ${c.numero} (${c.cliente.nombre}) ya está contada: emite la nota de crédito.`,
    creadoEn: hora, leido: false })
})

// Devoluciones DEV-01 fase A en la demostración (memoria): mismas reglas que la migración 0088 (`orden_para_devolucion`, `crear_caso_devolucion`,
// `decidir_excepcion_devolucion`, `registrar_conteo_devolucion`, `verificar_conteo_devolucion`, `registrar_nota_devolucion`, `cerrar_tarea_baja_guia`,
// `marcar_aviso_devolucion`). Las órdenes de origen, los casos sembrados y las facturas de pista que no salen de la demo son de ejemplo y llevan «Ejemplo».
import { hoyEnLima } from '@/domain/fechas'
import {
  ETIQUETA_ORIGEN, MOTIVOS_DE_FABRICA, PARAMETROS_DE_FABRICA, destinosDe, esRechazoTotal, evaluarMatriz, motivoPorCodigo, numeroCaso, puedeAprobarDevoluciones,
  puedeContarDevolucion, puedeGestionarDevoluciones, puedeRegistrarNota, puedeVerDevoluciones, validarCaso, validarConteo,
  type AvisoDevolucion, type CasoDevolucion, type ConteoLinea, type DestinoAviso, type EntradaCaso, type FacturaCandidata, type LineaCaso, type MotivoDevolucion,
  type ParametrosDevolucion, type TipoAviso,
} from '@/domain/devoluciones'
import { modoEjemplos } from '@/lib/demo'
import { ahora, conIdsDeterministas, estadoE, falla, nuevoId } from './entradas-demo'
import { desp } from './despacho-demo'
import { registrar, type EstadoDemo } from './estado'
import { FacturacionDemo } from './facturacion-demo'
import type { Actor, ResultadoAccion } from '../repositorio'
import type { NotaDevolucion, OrdenOrigenDevolucion, RepositorioDevoluciones, ResultadoCasoNuevo } from '../repositorio-devoluciones'

interface OrdenEjemplo extends OrdenOrigenDevolucion { ejemplo: true }
interface DevolucionesDemoEstado { casos: CasoDevolucion[]; avisos: AvisoDevolucion[]; ultimo: Record<number, number>; sembrado: boolean }
const dev = (e: EstadoDemo): DevolucionesDemoEstado => ((e as EstadoDemo & { devoluciones?: DevolucionesDemoEstado }).devoluciones ??= { casos: [], avisos: [], ultimo: {}, sembrado: false })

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
      ejemplo: (origen as OrdenEjemplo | null)?.ejemplo || undefined,
    }
    d.casos.push(c)
    this.evento(c, 'CREADO', actor.nombre, `${ETIQUETA_ORIGEN[c.origen]} · ${c.cliente.nombre}`)
    if (aprobado) this.evento(c, 'APROBADO_AUTOMATICO', undefined, 'La matriz lo aprobó sola.')
    else {
      this.evento(c, 'EXCEPCION', undefined, evaluacion.fuera72h ? 'Fuera de 72 h: va a excepción (no se rechaza sola).' : 'La matriz lo mandó a excepción.')
      this.avisar(e, c, 'POR_APROBAR', 'aprobador_devoluciones', `Devolución ${c.numero} (${c.cliente.nombre}) espera tu aprobación${evaluacion.fuera72h ? ': Fuera de 72 h' : ''}.`)
    }
    const total = esRechazoTotal(c) && !!origen && c.lineas.reduce((t, l) => t + l.aDevolver, 0) === origen.lineas.reduce((t, l) => t + l.cantidad, 0)
    if (total) {
      c.tareas.push({ id: nuevoId(), tipo: 'BAJA_GUIA', creadaEn: ahoraIso })
      this.evento(c, 'TAREA_BAJA_GUIA', undefined, `Rechazo total: dar de baja la guía ${c.guia ?? ''}.`)
    }
    registrar(e, actor, 'devolucion_creada', 'devolucion_casos', c.id, `${c.numero} · ${evaluacion.resultado}`)
    return { ok: true, id: c.id, numero: c.numero, resultado: evaluacion.resultado, fuera72h: evaluacion.fuera72h, rechazoTotal: total }
  }

  private caso(e: EstadoDemo, id: string) { return dev(e).casos.find((c) => c.id === id) }

  async casosDevolucion(actor: Actor): Promise<CasoDevolucion[]> {
    const e = estadoE(); await this.sembrarDevoluciones(e)
    if (!puedeVerDevoluciones(actor.roles) && !puedeContarDevolucion(actor.roles)) return []
    return structuredClone([...dev(e).casos].reverse())
  }

  async casoDevolucion(id: string, actor: Actor): Promise<CasoDevolucion | null> {
    const e = estadoE(); await this.sembrarDevoluciones(e)
    if (!puedeVerDevoluciones(actor.roles) && !puedeContarDevolucion(actor.roles)) return null
    const c = this.caso(e, id)
    return c ? structuredClone(c) : null
  }

  async motivosDevolucion(): Promise<MotivoDevolucion[]> { return structuredClone([...MOTIVOS_DE_FABRICA]) }
  async parametrosDevolucion(): Promise<ParametrosDevolucion> { return { ...PARAMETROS_DE_FABRICA } }

  async ordenesParaDevolucion(texto: string, actor: Actor): Promise<OrdenOrigenDevolucion[]> {
    const e = estadoE()
    if (!puedeGestionarDevoluciones(actor.roles)) return []
    const q = texto.trim().toUpperCase()
    if (q.length < 3) return []
    return (await this.origenes(e)).filter((o) => [o.salidaNumero, o.guia, o.pedidoNumero ?? ''].some((x) => x.toUpperCase().includes(q))).slice(0, 10)
  }

  async crearCasoDevolucion(en: EntradaCaso, actor: Actor): Promise<ResultadoAccion<ResultadoCasoNuevo>> {
    const e = estadoE(); await this.sembrarDevoluciones(e)
    if (!puedeGestionarDevoluciones(actor.roles)) return falla('No tienes permiso para abrir casos de devolución')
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
    registrar(e, actor, aprobar ? 'devolucion_excepcion_aprobada' : 'devolucion_rechazada', 'devolucion_casos', id, c.numero, motivo.trim() || undefined)
    return { ok: true }
  }

  async registrarConteoDevolucion(id: string, conteo: ConteoLinea[], actor: Actor): Promise<ResultadoAccion> {
    const e = estadoE(); await this.sembrarDevoluciones(e)
    if (!puedeContarDevolucion(actor.roles)) return falla('No tienes permiso para contar devoluciones')
    const c = this.caso(e, id)
    if (!c) return falla('No encontramos ese caso')
    if (c.estado !== 'APROBADO') return falla('Solo se cuenta un caso aprobado')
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
    c.nota = { numero, fecha: nota.fecha, enviadaEn: nota.enviadaEn || null, origen: 'REGISTRADA' }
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
}

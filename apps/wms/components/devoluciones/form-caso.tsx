'use client'

import Link from 'next/link'
import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { AlertTriangle, CheckCircle2, CircleDashed, FileText, Loader2, Search, XCircle } from 'lucide-react'
import { buscarOrdenDevolucionAccion, crearCasoDevolucionAccion, ordenesRecientesDevolucionAccion } from '@/app/acciones-devoluciones'
import {
  ETIQUETA_AMBITO, ETIQUETA_RESOLUCION, esRechazoTotal, evaluarMatriz, motivoPorCodigo, validarCaso,
  type Ambito, type EntradaCaso, type Resolucion, type LineaCaso, type MotivoDevolucion, type OrigenCaso, type ParametrosDevolucion,
} from '@/domain/devoluciones'
import type { OrdenOrigenDevolucion, ResultadoCasoNuevo } from '@/services/repositorio-devoluciones'
import { MensajeAviso, fechaCorta, type Aviso } from './comunes'

interface EstadoLinea { cantidad: string; motivo: string; motivoTexto: string }

const ETIQUETA_REGLA: Record<string, string> = {
  RESOLUCION: 'Resolución', GUIA_ORIGEN: 'Guía de origen', MOTIVO: 'Motivo', CANTIDAD: 'Cantidad', SOLO_RECHAZO_ENTREGA: 'Solo en el rechazo', DIAS_VENCIMIENTO: 'Días al vencimiento', PLAZO: 'Plazo',
}

/** El resultado de la matriz: «se aprueba sola» o «va a excepción», con cada regla (texto + ícono). */
export function ResultadoMatriz({ reglas, resultado, testid = 'resultado-matriz' }: { reglas: { regla: string; cumple: boolean; detalle: string }[]; resultado: 'AUTOMATICA' | 'EXCEPCION'; testid?: string }) {
  const auto = resultado === 'AUTOMATICA'
  return (
    <section className={`space-y-2 rounded-lg border p-3 ${auto ? 'border-green-200 bg-green-50' : 'border-amber-200 bg-amber-50'}`} data-testid={testid} data-resultado={resultado}>
      <p className={`flex items-center gap-2 font-medium ${auto ? 'text-green-900' : 'text-amber-950'}`}>
        {auto ? <CheckCircle2 className="h-5 w-5" aria-hidden /> : <CircleDashed className="h-5 w-5" aria-hidden />}
        {auto ? 'Se aprueba sola: cumple todas las reglas.' : 'Va a excepción: la aprueba Natalia o un gestor (nunca se rechaza sola).'}
      </p>
      <ul className="space-y-1 text-sm">
        {reglas.map((r, i) => (
          <li key={`${r.regla}-${i}`} className="flex items-start gap-2 text-gray-900" data-testid="regla" data-cumple={r.cumple}>
            {r.cumple ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-green-700" aria-hidden /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-800" aria-hidden />}
            <span><span className="font-medium">{ETIQUETA_REGLA[r.regla] ?? r.regla}:</span> {r.detalle}<span className="sr-only">{r.cumple ? ' (cumple)' : ' (no cumple)'}</span></span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/**
 * Nuevo caso de devolución. Se busca la orden de origen por guía, pedido u orden; las líneas salen de su guía (no se tipean) y la cantidad no pasa de lo
 * despachado. El motivo es de lista cerrada. Antes de guardar se ve qué dirá la matriz (la base la vuelve a correr al guardar).
 * Con `origen = RECHAZO_ENTREGA` es la variante «Rechazo en la entrega».
 */
export function FormCaso({ origen, motivos, parametros, ahora, razon, cambio = false, buscarInicial, salidaInicial, numerar = 1 }: {
  origen: OrigenCaso; motivos: MotivoDevolucion[]; parametros: ParametrosDevolucion; ahora: string
  /** 0092 «Volvió en el camión»: con «No se pudo entregar» todas las líneas llevan ese motivo (no se elige). */
  razon?: 'RECHAZADO' | 'NO_ENTREGADO'
  /** 0092 «Cambio mano a mano»: la resolución es fija (sin nota de crédito). */
  cambio?: boolean
  /** Lo avisado por el conductor: busca y elige la orden sola. */
  buscarInicial?: string; salidaInicial?: string
  /** El número del primer paso de este formulario (el registro en 3 pasos empieza en 2). */
  numerar?: number
}) {
  const rechazo = origen === 'RECHAZO_ENTREGA'
  const noEntregado = razon === 'NO_ENTREGADO'
  const activos = motivos.filter((m) => m.activo && (m.codigo !== 'NO_ENTREGADO' || noEntregado))
  const [texto, setTexto] = useState(buscarInicial ?? '')
  const [reprogramar, setReprogramar] = useState(false)
  const [resultados, setResultados] = useState<OrdenOrigenDevolucion[] | null>(null)
  /** Las últimas órdenes que salieron y aún no tienen devolución: se eligen con un toque, sin escribir. */
  const [recientes, setRecientes] = useState<OrdenOrigenDevolucion[] | null>(null)
  const [errorRecientes, setErrorRecientes] = useState(false)
  const [orden, setOrden] = useState<OrdenOrigenDevolucion | null>(null)
  const [lineas, setLineas] = useState<EstadoLinea[]>([])
  const [ambito, setAmbito] = useState<Ambito>('LIMA')
  const [resolucion, setResolucion] = useState<Resolucion>(cambio ? 'CANJE' : 'NOTA_CREDITO')
  const [enlaceCliente, setEnlaceCliente] = useState(true)
  const [entregado, setEntregado] = useState('')
  const [contacto, setContacto] = useState({ nombre: '', celular: '' })
  const [direccion, setDireccion] = useState('')
  const [observaciones, setObservaciones] = useState('')
  const [aviso, setAviso] = useState<Aviso>(null)
  const [hecho, setHecho] = useState<ResultadoCasoNuevo | null>(null)
  const [buscando, empezarBusqueda] = useTransition()
  const [guardando, empezarGuardado] = useTransition()

  const buscar = () => empezarBusqueda(async () => {
    setAviso(null)
    if (texto.trim().length < 3) { setAviso({ tipo: 'error', texto: 'Escribe al menos 3 caracteres de la guía, el pedido o la orden.' }); return }
    setResultados(await buscarOrdenDevolucionAccion(texto.trim()))
  })
  const elegir = (o: OrdenOrigenDevolucion) => {
    setOrden(o); setResultados(null); setHecho(null); setAviso(null)
    // «No se pudo entregar»: vuelve todo lo que salió, con ese motivo (se puede bajar la cantidad).
    setLineas(o.lineas.map((l) => (noEntregado ? { cantidad: String(l.cantidad), motivo: 'NO_ENTREGADO', motivoTexto: '' } : { cantidad: '', motivo: '', motivoTexto: '' })))
    setEntregado(o.entrega ?? '')
  }
  // Lo avisado por el conductor llega con la orden: se busca y se elige sola.
  const precargado = useRef(false)
  useEffect(() => {
    if (precargado.current || !buscarInicial) return
    precargado.current = true
    empezarBusqueda(async () => {
      const rs = await buscarOrdenDevolucionAccion(buscarInicial)
      const o = rs.find((x) => x.salidaId === salidaInicial) ?? (rs.length === 1 ? rs[0] : undefined)
      if (o) elegir(o); else setResultados(rs)
    })
  }, [buscarInicial, salidaInicial])
  const cargarRecientes = () => {
    setRecientes(null); setErrorRecientes(false)
    Promise.resolve().then(() => ordenesRecientesDevolucionAccion())
      .then((rs) => setRecientes(rs ?? []))
      .catch(() => { setErrorRecientes(true); setRecientes([]) })
  }
  useEffect(() => { if (!buscarInicial) cargarRecientes() }, [buscarInicial])
  const cambiar = (i: number, cambio: Partial<EstadoLinea>) => setLineas((ls) => ls.map((l, j) => (j === i ? { ...l, ...cambio } : l)))

  /** Provincia: el cliente llena lo que devuelve desde un enlace (el caso nace «Esperando al cliente»). */
  const esperar = !rechazo && ambito === 'PROVINCIA' && enlaceCliente
  const entrada: EntradaCaso | null = useMemo(() => {
    if (!orden) return null
    return {
      origen, ambito, resolucion, esperarCliente: esperar || undefined, reprogramar: (rechazo && reprogramar) || undefined, cliente: { ruc: orden.ruc ?? '', nombre: orden.cliente }, salidaId: orden.salidaId,
      entregadoEn: entregado ? `${entregado}T12:00:00-05:00` : null,
      contacto: !rechazo && (contacto.nombre.trim() || contacto.celular.trim()) ? { nombre: contacto.nombre.trim(), celular: contacto.celular.trim() } : undefined,
      recojo: !rechazo && direccion.trim() ? { direccion: direccion.trim() } : undefined,
      observaciones: observaciones.trim() || undefined,
      lineas: orden.lineas.map((l, i) => ({
        productoCodigo: l.productoCodigo, producto: l.producto, lote: l.lote, vence: l.vence, despachada: l.cantidad,
        aDevolver: Number(lineas[i]?.cantidad || 0), motivo: lineas[i]?.motivo ?? '', motivoTexto: lineas[i]?.motivoTexto || undefined,
      })),
    }
  }, [orden, origen, ambito, resolucion, esperar, entregado, contacto, direccion, observaciones, lineas, rechazo, reprogramar])

  const errores = entrada ? validarCaso(entrada, motivos) : []
  const conCantidad = entrada?.lineas.some((l) => l.aDevolver > 0) ?? false
  const evaluacion = entrada && conCantidad && !esperar
    ? evaluarMatriz({ ...entrada, guia: orden?.guia, lineas: entrada.lineas.map((l, i) => ({ ...l, id: String(i) }) as LineaCaso) }, ahora, parametros, motivos)
    : null
  const total = entrada && orden ? esRechazoTotal({ origen, lineas: entrada.lineas.map((l, i) => ({ ...l, id: String(i) }) as LineaCaso) }) : false

  const guardar = () => empezarGuardado(async () => {
    if (!entrada) return
    if (errores.length) { setAviso({ tipo: 'error', texto: errores[0] }); return }
    const r = await crearCasoDevolucionAccion({ ...entrada, lineas: esperar ? [] : entrada.lineas.filter((l) => l.aDevolver > 0) })
    if (r.ok) { setHecho(r); setAviso(null) } else setAviso({ tipo: 'error', texto: r.mensaje })
  })

  if (hecho) {
    return (
      <section className="space-y-3 rounded-lg border border-green-200 bg-green-50 p-4" role="status" data-testid="caso-creado">
        <p className="flex items-center gap-2 font-medium text-green-900"><CheckCircle2 className="h-5 w-5" aria-hidden />Caso {hecho.numero} creado.</p>
        <p className="text-sm text-gray-900">{hecho.resultado === 'ESPERANDO_CLIENTE' ? 'Espera al cliente: en el caso, genera el enlace y cópialo con el mensaje para mandárselo.' : hecho.resultado === 'AUTOMATICA' ? 'Se aprobó sola. Ya está su solicitud de ingreso para que el almacén la reciba (o, si falta la factura, el caso te la pide).' : `Va a excepción${hecho.fuera72h ? ' («Fuera de 72 h»)' : ''}: le llegó un aviso a Natalia.`}
          {hecho.rechazoTotal && ' Es un rechazo total: queda la tarea «Dar de baja la guía».'}</p>
        <div className="flex flex-wrap gap-2">
          <Link href={`/devoluciones/${hecho.id}`} className="btn-primary" data-testid="ver-caso-creado">Ver el caso</Link>
          <button type="button" className="btn-secondary" onClick={() => { setHecho(null); setOrden(null); setTexto(''); setResultados(null); cargarRecientes() }}>Abrir otro</button>
        </div>
      </section>
    )
  }

  return (
    <div className="space-y-5" data-testid={rechazo ? 'form-rechazo' : 'form-caso'}>
      <section className="space-y-2" aria-labelledby="titulo-origen">
        <h2 id="titulo-origen" className="font-heading text-lg font-semibold uppercase tracking-wide text-gray-900">{numerar}. {numerar > 1 ? '¿De qué orden?' : 'La orden de origen'}</h2>
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-full sm:max-w-md sm:flex-1">
            <label htmlFor="buscar-orden" className="etiqueta">Guía, pedido u orden</label>
            <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-500" aria-hidden />
              <input id="buscar-orden" type="search" className="campo pl-10" value={texto} placeholder="TTT1-00000012 o PED-…" onChange={(e) => setTexto(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); buscar() } }} data-testid="buscar-orden" /></div>
          </div>
          <button type="button" className="btn-secondary" onClick={buscar} disabled={buscando} data-testid="boton-buscar-orden">{buscando && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Buscar</button>
        </div>
        {resultados && (resultados.length === 0
          ? <p className="text-sm text-gray-700" data-testid="orden-sin-resultados">No encontramos una orden con guía con ese número. Revisa la guía o el pedido.</p>
          : (
            <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white" data-testid="resultados-orden">
              {resultados.map((o) => (
                <li key={o.salidaId}>
                  <button type="button" className="flex min-h-12 w-full flex-wrap items-center justify-between gap-2 px-3 py-2 text-left hover:bg-gray-50" onClick={() => elegir(o)} data-testid="elegir-orden">
                    <span><span className="font-medium tabular text-gray-900">{o.guia}</span> · <span className="text-gray-700">{o.salidaNumero}{o.pedidoNumero ? ` · ${o.pedidoNumero}` : ''}</span></span>
                    <span className="text-sm text-gray-700">{o.cliente}</span>
                  </button>
                </li>
              ))}
            </ul>
          ))}
        {!orden && !resultados && !buscarInicial && (
          <div className="space-y-2" data-testid="ordenes-recientes">
            <p className="text-sm font-medium text-gray-900">O elige una de las últimas que salieron</p>
            {recientes === null
              ? <p className="flex items-center gap-2 text-sm text-gray-700" role="status" data-testid="recientes-cargando"><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Cargando las últimas órdenes…</p>
              : errorRecientes
                ? <p className="flex items-center gap-2 text-sm text-red-800" role="alert" data-testid="recientes-error"><AlertTriangle className="h-4 w-4" aria-hidden />No pudimos traer las últimas órdenes. Búscala por guía, pedido u orden.</p>
                : recientes.length === 0
                  ? <p className="text-sm text-gray-700" data-testid="recientes-vacio">No hay órdenes recientes sin devolución. Búscala por guía, pedido u orden.</p>
                  : (
                    <ul className="max-h-96 divide-y divide-gray-100 overflow-y-auto rounded-lg border border-gray-200 bg-white" data-testid="lista-recientes">
                      {recientes.map((o) => (
                        <li key={o.salidaId}>
                          <button type="button" className="flex min-h-12 w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 text-left hover:bg-gray-50" onClick={() => elegir(o)} data-testid="elegir-reciente">
                            <span className="min-w-0"><span className="font-medium tabular text-gray-900">{o.guia}</span> · <span className="text-gray-700">{o.salidaNumero}{o.pedidoNumero ? ` · ${o.pedidoNumero}` : ''}</span></span>
                            <span className="min-w-0 text-sm text-gray-700">{o.cliente}{o.entrega ? ` · entregado el ${fechaCorta(o.entrega)}` : ''}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
          </div>
        )}
        {orden && (
          <p className="rounded-md border border-gray-200 bg-white px-3 py-2 text-sm text-gray-900" data-testid="orden-elegida">
            Guía <span className="font-medium tabular">{orden.guia}</span> · {orden.salidaNumero}{orden.pedidoNumero ? ` · Pedido ${orden.pedidoNumero}` : ''} · {orden.cliente}{orden.ruc ? ` (RUC ${orden.ruc})` : ''}{orden.entrega ? ` · entregado el ${fechaCorta(orden.entrega)}` : ''}
          </p>
        )}
        {orden && rechazo && (
          <a href={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/devoluciones/formato/pdf?guia=${encodeURIComponent(orden.guia)}&salida=${encodeURIComponent(orden.salidaId)}`} target="_blank" rel="noopener" className="btn-secondary btn-sm" data-testid="pdf-formato-prellenado">
            <FileText className="h-4 w-4" aria-hidden />Formato de devolución prellenado (PDF)
          </a>
        )}
      </section>

      {orden && (
        <>
          <section className="space-y-2" aria-labelledby="titulo-lineas">
            <h2 id="titulo-lineas" className="font-heading text-lg font-semibold uppercase tracking-wide text-gray-900">{numerar + 1}. {numerar > 1 ? '¿Qué vuelve?' : rechazo ? 'Lo que el cliente rechaza' : 'Lo que el cliente devuelve'}</h2>
            {esperar
              ? <p className="rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-800" data-testid="lo-llena-el-cliente">Lo llena el cliente desde el enlace: marca qué devuelve, con lote, vencimiento y motivo.</p>
              : <p className="text-sm text-gray-600">Escribe la cantidad solo en los productos que vuelven. No puede pasar de lo despachado en la guía.</p>}
            <ul className="space-y-3">
              {orden.lineas.map((l, i) => {
                const m = motivoPorCodigo(lineas[i]?.motivo ?? '', motivos)
                return (
                  <li key={`${l.productoCodigo}-${l.lote}`} className="space-y-2 rounded-lg border border-gray-200 bg-white p-3" data-testid="linea-caso">
                    <p className="text-sm font-medium text-gray-900">{l.productoCodigo} · {l.producto}</p>
                    <p className="text-xs text-gray-600">Lote {l.lote}{l.vence ? ` · vence ${fechaCorta(l.vence)}` : ''} · despachado {l.cantidad}</p>
                    {!esperar && <div className="grid gap-2 sm:grid-cols-3">
                      <div>
                        <label htmlFor={`cantidad-${i}`} className="etiqueta">{noEntregado ? 'Vuelve' : rechazo ? 'Rechaza' : 'Devuelve'}</label>
                        <input id={`cantidad-${i}`} type="number" inputMode="numeric" min={0} max={l.cantidad} step={1} className="campo tabular" value={lineas[i]?.cantidad ?? ''}
                          onChange={(e) => cambiar(i, { cantidad: e.target.value })} data-testid="cantidad-linea" />
                      </div>
                      <div>
                        <label htmlFor={`motivo-${i}`} className="etiqueta">Motivo</label>
                        <select id={`motivo-${i}`} className="campo" value={lineas[i]?.motivo ?? ''} onChange={(e) => cambiar(i, { motivo: e.target.value })} disabled={noEntregado} data-testid="motivo-linea">
                          <option value="">Elige el motivo</option>
                          {activos.map((x) => <option key={x.codigo} value={x.codigo}>{x.nombre}</option>)}
                        </select>
                      </div>
                      {m?.requiereTexto && (
                        <div>
                          <label htmlFor={`motivo-texto-${i}`} className="etiqueta">¿Cuál es el motivo?</label>
                          <input id={`motivo-texto-${i}`} className="campo" value={lineas[i]?.motivoTexto ?? ''} onChange={(e) => cambiar(i, { motivoTexto: e.target.value })} data-testid="motivo-texto-linea" />
                        </div>
                      )}
                    </div>}
                  </li>
                )
              })}
            </ul>
          </section>

          <section className="space-y-3" aria-labelledby="titulo-datos">
            <h2 id="titulo-datos" className="font-heading text-lg font-semibold uppercase tracking-wide text-gray-900">{numerar + 2}. {numerar > 1 ? 'Datos' : 'Datos del caso'}</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <fieldset>
                <legend className="etiqueta">Ámbito</legend>
                <div className="flex gap-2">
                  {(['LIMA', 'PROVINCIA'] as const).map((a) => (
                    <label key={a} className="flex min-h-11 items-center gap-2 rounded-md border border-gray-300 bg-white px-3 text-sm">
                      <input type="radio" name="ambito" value={a} checked={ambito === a} onChange={() => setAmbito(a)} data-testid={`ambito-${a}`} />{ETIQUETA_AMBITO[a]}
                    </label>
                  ))}
                </div>
              </fieldset>
              {!cambio && numerar === 1 && <fieldset>
                <legend className="etiqueta">Resolución</legend>
                <div className="flex flex-wrap gap-2">
                  {(['NOTA_CREDITO', 'CANJE'] as const).map((r) => (
                    <label key={r} className="flex min-h-11 items-center gap-2 rounded-md border border-gray-300 bg-white px-3 text-sm">
                      <input type="radio" name="resolucion" value={r} checked={resolucion === r} onChange={() => setResolucion(r)} data-testid={`resolucion-${r}`} />{ETIQUETA_RESOLUCION[r]}
                    </label>
                  ))}
                </div>
                {resolucion === 'CANJE' && <p className="mt-1 text-xs text-gray-600">El cambio mano a mano siempre va a excepción. Se cierra con lo recogido, lo entregado y su documento, sin nota de crédito.</p>}
              </fieldset>}
              {cambio && <p className="self-end rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-800 sm:col-span-1" data-testid="es-cambio">Cambio mano a mano: no lleva nota de crédito y lo aprueba Natalia.</p>}
              {rechazo && numerar > 1 && (
                <label className="flex min-h-11 items-center gap-2 text-sm text-gray-900 sm:col-span-2">
                  <input type="checkbox" checked={reprogramar} onChange={(e) => setReprogramar(e.target.checked)} data-testid="reprogramar" />
                  El cliente sí lo quiere otro día (al emitirse la nota, se avisa a Natalia para que el vendedor ingrese el pedido de nuevo)
                </label>
              )}
              {!rechazo && ambito === 'PROVINCIA' && (
                <label className="flex min-h-11 items-center gap-2 text-sm text-gray-900 sm:col-span-2">
                  <input type="checkbox" checked={enlaceCliente} onChange={(e) => setEnlaceCliente(e.target.checked)} data-testid="esperar-cliente" />
                  El cliente llena el enlace (marca lo que devuelve, su contacto y la dirección de recojo)
                </label>
              )}
              {!rechazo && (
                <div>
                  <label htmlFor="fecha-entrega" className="etiqueta">Fecha en que se le entregó</label>
                  <input id="fecha-entrega" type="date" className="campo tabular" value={entregado} max={ahora.slice(0, 10)} onChange={(e) => setEntregado(e.target.value)} aria-describedby="ayuda-entrega" data-testid="fecha-entrega" />
                  <p id="ayuda-entrega" className="mt-1 text-xs text-gray-600">Pasadas {parametros.horasPlazo} h desde la entrega, el caso va a excepción («Fuera de {parametros.horasPlazo} h»).</p>
                </div>
              )}
              {!rechazo && !esperar && (
                <>
                  <div><label htmlFor="contacto-nombre" className="etiqueta">Contacto del cliente</label><input id="contacto-nombre" className="campo" value={contacto.nombre} onChange={(e) => setContacto({ ...contacto, nombre: e.target.value })} data-testid="contacto-nombre" /></div>
                  <div><label htmlFor="contacto-celular" className="etiqueta">Celular</label><input id="contacto-celular" inputMode="tel" className="campo tabular" value={contacto.celular} onChange={(e) => setContacto({ ...contacto, celular: e.target.value })} data-testid="contacto-celular" /></div>
                  <div className="sm:col-span-2"><label htmlFor="direccion-recojo" className="etiqueta">Dirección de recojo</label><input id="direccion-recojo" className="campo" value={direccion} onChange={(e) => setDireccion(e.target.value)} data-testid="direccion-recojo" /></div>
                </>
              )}
              <div className="sm:col-span-2"><label htmlFor="observaciones-caso" className="etiqueta">Observaciones (opcional)</label><textarea id="observaciones-caso" className="campo min-h-20" value={observaciones} onChange={(e) => setObservaciones(e.target.value)} data-testid="observaciones-caso" /></div>
            </div>
          </section>

          {evaluacion && <ResultadoMatriz reglas={evaluacion.reglas} resultado={evaluacion.resultado} />}
          {total && <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950" data-testid="aviso-rechazo-total">Rechazo total: el cliente no se queda con nada. Al guardar queda la tarea «Dar de baja la guía» {orden.guia}.</p>}
          <MensajeAviso aviso={aviso} />
          <button type="button" className="btn-primary" onClick={guardar} disabled={guardando || (!conCantidad && !esperar)} data-testid="guardar-caso">
            {guardando && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}{guardando ? 'Guardando…' : numerar > 1 ? (esperar ? 'Registrar y esperar al cliente' : 'Registrar devolución') : rechazo ? 'Registrar el rechazo' : esperar ? 'Abrir el caso y esperar al cliente' : 'Abrir el caso'}
          </button>
        </>
      )}
      {!orden && <MensajeAviso aviso={aviso} />}
    </div>
  )
}

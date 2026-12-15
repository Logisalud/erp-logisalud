'use client'

import { useState, useTransition } from 'react'
import { CheckCircle2, Loader2, Mail } from 'lucide-react'
import { abrirDevolucionAccion, enviarDevolucionAccion } from '@/app/devolucion/acciones'
import { CampoVencimiento } from '@/components/campo-vencimiento'
import { parsearVencimiento } from '@/domain/fechas'
import { textoEspera } from '@/domain/seguimiento'
import { TEXTO_ENLACE_DEVOLUCION_INVALIDO, TEXTO_ERROR_DEVOLUCION, type CasoParaCliente, type RespuestaEnlaceDevolucion, type RespuestaEnvioDevolucion } from '@/domain/devoluciones'

interface Motivo { codigo: string; nombre: string; requiereTexto: boolean }
interface Linea { cantidad: string; lote: string; vence: string; motivo: string; motivoTexto: string }

const aTexto = (iso?: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '')

function Problema({ r }: { r: Exclude<RespuestaEnlaceDevolucion | RespuestaEnvioDevolucion, { estado: 'OK' } | { estado: 'ENVIADO' } | { estado: 'INVALIDO' }> }) {
  if (r.estado === 'ESPERA') return <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-amber-950" data-testid="devolucion-espera">{textoEspera(r.esperaSegundos)}</p>
  if (r.estado === 'ERROR') return <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-900" data-testid="devolucion-error">{TEXTO_ERROR_DEVOLUCION}</p>
  return <p role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-amber-950" data-testid="devolucion-enlace-invalido">{TEXTO_ENLACE_DEVOLUCION_INVALIDO}</p>
}

/** El formulario público: primero el RUC; luego lo que devuelve (de su guía), su contacto y la dirección de recojo, y las condiciones. */
export function FormDevolucionCliente({ token, motivos, condiciones }: { token: string; motivos: Motivo[]; condiciones: readonly string[] }) {
  const [ruc, setRuc] = useState('')
  const [caso, setCaso] = useState<CasoParaCliente | null>(null)
  const [correo, setCorreo] = useState('')
  const [problema, setProblema] = useState<RespuestaEnlaceDevolucion | RespuestaEnvioDevolucion | null>(null)
  const [invalido, setInvalido] = useState('')
  const [listo, setListo] = useState<{ numero: string; resultado?: 'AUTOMATICA' | 'EXCEPCION'; correo: string } | null>(null)
  const [lineas, setLineas] = useState<Linea[]>([])
  const [contacto, setContacto] = useState({ nombre: '', cargo: '', celular: '', correo: '' })
  const [recojo, setRecojo] = useState({ direccion: '', distrito: '', provincia: '', referencia: '' })
  const [acepta, setAcepta] = useState(false)
  const [pend, start] = useTransition()

  const abrir = () => start(async () => {
    setProblema(null)
    const r = await abrirDevolucionAccion(token, ruc)
    if (r.estado === 'OK') { setCaso(r.caso); setCorreo(r.correo); setLineas(r.caso.lineas.map((l) => ({ cantidad: '', lote: l.lote, vence: aTexto(l.vence), motivo: '', motivoTexto: '' }))) }
    else if (r.estado === 'ENVIADO') setListo({ numero: r.numero, correo: r.correo })
    else setProblema(r)
  })
  const cambiar = (i: number, c: Partial<Linea>) => setLineas((ls) => ls.map((l, j) => (j === i ? { ...l, ...c } : l)))
  const enviar = () => start(async () => {
    if (!caso) return
    setInvalido(''); setProblema(null)
    const r = await enviarDevolucionAccion(token, {
      ruc, aceptaCondiciones: acepta, contacto, recojo,
      lineas: caso.lineas.map((l, i) => ({ lineaId: l.id, cantidad: Number(lineas[i]?.cantidad || 0), lote: lineas[i]?.lote ?? '', vence: parsearVencimiento(lineas[i]?.vence ?? '')?.fecha ?? '', motivo: lineas[i]?.motivo ?? '', motivoTexto: lineas[i]?.motivoTexto || undefined }))
        .filter((l) => l.cantidad > 0),
    })
    if (r.estado === 'OK') setListo({ numero: r.numero, resultado: r.resultado, correo: r.correo })
    else if (r.estado === 'ENVIADO') setListo({ numero: r.numero, correo: r.correo })
    else if (r.estado === 'INVALIDO') setInvalido(r.mensaje)
    else setProblema(r)
  })

  if (listo) {
    return (
      <section role="status" className="space-y-3 rounded-lg border border-green-200 bg-green-50 p-4" data-testid="devolucion-enviada">
        <p className="flex items-center gap-2 text-lg font-medium text-green-900"><CheckCircle2 className="h-6 w-6" aria-hidden />Recibimos tu devolución {listo.numero}.</p>
        <p className="text-gray-900">{listo.resultado === 'EXCEPCION' ? 'La revisamos y te avisamos.' : listo.resultado === 'AUTOMATICA' ? 'Está aprobada: coordinaremos el recojo con Green.' : 'Ya la tenemos registrada.'}</p>
        <p className="flex items-center gap-2 text-sm text-gray-800"><Mail className="h-4 w-4" aria-hidden />Consultas: {listo.correo}</p>
      </section>
    )
  }

  if (!caso) {
    return (
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); abrir() }} data-testid="devolucion-ruc">
        <p className="text-gray-800">Para ver tu pedido, escribe el RUC de tu empresa.</p>
        <div>
          <label htmlFor="ruc-devolucion" className="etiqueta">RUC</label>
          <input id="ruc-devolucion" inputMode="numeric" autoComplete="off" maxLength={11} className="campo tabular text-lg" value={ruc} onChange={(e) => setRuc(e.target.value.replace(/\D/g, ''))} data-testid="ruc-devolucion" />
        </div>
        <button type="submit" className="btn-primary w-full" disabled={pend || ruc.length !== 11} data-testid="abrir-devolucion">{pend && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Continuar</button>
        {problema && problema.estado !== 'OK' && problema.estado !== 'ENVIADO' && problema.estado !== 'INVALIDO' && <Problema r={problema} />}
      </form>
    )
  }

  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); enviar() }} data-testid="devolucion-formulario">
      <p className="text-gray-800">Devolución <span className="font-medium tabular">{caso.numero}</span> · {caso.cliente}{caso.guia ? <> · guía <span className="tabular">{caso.guia}</span></> : null}</p>

      <section className="space-y-3" aria-labelledby="t-productos">
        <h2 id="t-productos" className="font-heading text-xl font-semibold uppercase tracking-wide text-gray-900">1. Lo que devuelves</h2>
        <p className="text-sm text-gray-700">Escribe la cantidad solo en lo que devuelves (no más de lo que recibiste).</p>
        <ul className="space-y-3">
          {caso.lineas.map((l, i) => {
            const m = motivos.find((x) => x.codigo === lineas[i]?.motivo)
            const marcada = Number(lineas[i]?.cantidad || 0) > 0
            return (
              <li key={l.id} className="space-y-2 rounded-lg border border-gray-200 bg-white p-3" data-testid="linea-devolucion-cliente">
                <p className="font-medium text-gray-900">{l.productoCodigo} · {l.producto}</p>
                <p className="text-sm text-gray-600">Recibiste {l.despachada}</p>
                <div>
                  <label htmlFor={`cant-${i}`} className="etiqueta">Cantidad que devuelves</label>
                  <input id={`cant-${i}`} type="number" inputMode="numeric" min={0} max={l.despachada} step={1} className="campo tabular" value={lineas[i]?.cantidad ?? ''} onChange={(e) => cambiar(i, { cantidad: e.target.value })} data-testid="cantidad-cliente" />
                </div>
                {marcada && (
                  <div className="grid gap-2">
                    <div><label htmlFor={`lote-${i}`} className="etiqueta">Lote</label><input id={`lote-${i}`} className="campo" value={lineas[i]?.lote ?? ''} onChange={(e) => cambiar(i, { lote: e.target.value })} data-testid="lote-cliente" /></div>
                    <div><label htmlFor={`vence-${i}`} className="etiqueta">Vencimiento</label><CampoVencimiento id={`vence-${i}`} value={lineas[i]?.vence ?? ''} onChange={(v) => cambiar(i, { vence: v })} /></div>
                    <div>
                      <label htmlFor={`motivo-${i}`} className="etiqueta">Motivo</label>
                      <select id={`motivo-${i}`} className="campo" value={lineas[i]?.motivo ?? ''} onChange={(e) => cambiar(i, { motivo: e.target.value })} data-testid="motivo-cliente">
                        <option value="">Elige el motivo</option>
                        {motivos.map((x) => <option key={x.codigo} value={x.codigo}>{x.nombre}</option>)}
                      </select>
                    </div>
                    {m?.requiereTexto && <div><label htmlFor={`motivo-texto-${i}`} className="etiqueta">Cuéntanos el motivo</label><input id={`motivo-texto-${i}`} className="campo" value={lineas[i]?.motivoTexto ?? ''} onChange={(e) => cambiar(i, { motivoTexto: e.target.value })} data-testid="motivo-texto-cliente" /></div>}
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      </section>

      <section className="space-y-3" aria-labelledby="t-contacto">
        <h2 id="t-contacto" className="font-heading text-xl font-semibold uppercase tracking-wide text-gray-900">2. Tu contacto</h2>
        <div><label htmlFor="c-nombre" className="etiqueta">Nombre</label><input id="c-nombre" autoComplete="name" className="campo" value={contacto.nombre} onChange={(e) => setContacto({ ...contacto, nombre: e.target.value })} data-testid="contacto-nombre-cliente" /></div>
        <div><label htmlFor="c-cargo" className="etiqueta">Cargo (opcional)</label><input id="c-cargo" className="campo" value={contacto.cargo} onChange={(e) => setContacto({ ...contacto, cargo: e.target.value })} /></div>
        <div><label htmlFor="c-celular" className="etiqueta">Celular</label><input id="c-celular" inputMode="tel" autoComplete="tel" className="campo tabular" value={contacto.celular} onChange={(e) => setContacto({ ...contacto, celular: e.target.value })} data-testid="contacto-celular-cliente" /></div>
        <div><label htmlFor="c-correo" className="etiqueta">Correo (opcional)</label><input id="c-correo" type="email" autoComplete="email" className="campo" value={contacto.correo} onChange={(e) => setContacto({ ...contacto, correo: e.target.value })} /></div>
      </section>

      <section className="space-y-3" aria-labelledby="t-recojo">
        <h2 id="t-recojo" className="font-heading text-xl font-semibold uppercase tracking-wide text-gray-900">3. Dónde recogemos</h2>
        <div><label htmlFor="r-direccion" className="etiqueta">Dirección</label><input id="r-direccion" autoComplete="street-address" className="campo" value={recojo.direccion} onChange={(e) => setRecojo({ ...recojo, direccion: e.target.value })} data-testid="recojo-direccion" /></div>
        <div><label htmlFor="r-distrito" className="etiqueta">Distrito</label><input id="r-distrito" className="campo" value={recojo.distrito} onChange={(e) => setRecojo({ ...recojo, distrito: e.target.value })} data-testid="recojo-distrito" /></div>
        <div><label htmlFor="r-provincia" className="etiqueta">Provincia</label><input id="r-provincia" className="campo" value={recojo.provincia} onChange={(e) => setRecojo({ ...recojo, provincia: e.target.value })} data-testid="recojo-provincia" /></div>
        <div><label htmlFor="r-referencia" className="etiqueta">Referencia (opcional)</label><input id="r-referencia" className="campo" value={recojo.referencia} onChange={(e) => setRecojo({ ...recojo, referencia: e.target.value })} /></div>
      </section>

      <section className="space-y-2 rounded-lg border border-gray-200 bg-white p-3" aria-labelledby="t-condiciones">
        <h2 id="t-condiciones" className="font-medium text-gray-900">Condiciones</h2>
        <ul className="list-disc space-y-1 pl-5 text-sm text-gray-800">{condiciones.map((c) => <li key={c}>{c}</li>)}</ul>
        <label className="flex min-h-11 items-center gap-2 text-gray-900"><input type="checkbox" className="h-5 w-5" checked={acepta} onChange={(e) => setAcepta(e.target.checked)} data-testid="acepta-condiciones" />Acepto las condiciones</label>
      </section>

      {invalido && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-3 text-red-900" data-testid="devolucion-invalida">{invalido}</p>}
      {problema && problema.estado !== 'OK' && problema.estado !== 'ENVIADO' && problema.estado !== 'INVALIDO' && <Problema r={problema} />}
      <button type="submit" className="btn-primary w-full" disabled={pend} data-testid="enviar-devolucion">{pend && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Enviar mi devolución</button>
      <p className="flex items-center gap-2 text-sm text-gray-700"><Mail className="h-4 w-4" aria-hidden />Consultas: {correo}</p>
    </form>
  )
}

'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { ArrowRight, CheckCircle2, Loader2, XCircle } from 'lucide-react'
import { cerrarBajaGuiaAccion, decidirExcepcionAccion } from '@/app/acciones-devoluciones'
import type { CasoDevolucion, SiguienteDelCaso } from '@/domain/devoluciones'
import { MensajeAviso, type Aviso } from './comunes'

/** Lo que en la fase A se coordina fuera del WMS (recojo, Green, enlace, canje): el caso sigue al conteo cuando la mercadería llega. */
const FASE_B = new Set(['COPIAR_ENLACE', 'PROGRAMAR_RECOJO', 'REGISTRAR_RETIRO', 'HITO_GREEN', 'CANJE'])

/** Natalia o un gestor aprueban la excepción, o la rechazan con motivo (obligatorio). */
export function DecidirExcepcion({ casoId }: { casoId: string }) {
  const router = useRouter()
  const [pend, start] = useTransition()
  const [rechazando, setRechazando] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [aviso, setAviso] = useState<Aviso>(null)
  const decidir = (aprobar: boolean) => start(async () => {
    setAviso(null)
    const r = await decidirExcepcionAccion(casoId, aprobar, aprobar ? '' : motivo)
    if (r.ok) { setAviso({ tipo: 'ok', texto: aprobar ? 'Excepción aprobada.' : 'Caso rechazado.' }); setRechazando(false); router.refresh() } else setAviso({ tipo: 'error', texto: r.mensaje })
  })
  return (
    <div className="space-y-3" data-testid="decidir-excepcion">
      {!rechazando ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-primary" disabled={pend} onClick={() => decidir(true)} data-testid="aprobar-excepcion">{pend ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <CheckCircle2 className="h-4 w-4" aria-hidden />}Aprobar</button>
          <button type="button" className="btn-secondary" disabled={pend} onClick={() => setRechazando(true)} data-testid="rechazar-excepcion"><XCircle className="h-4 w-4" aria-hidden />Rechazar</button>
        </div>
      ) : (
        <div className="max-w-lg space-y-2 rounded-md border border-gray-200 bg-white p-3">
          <label htmlFor="motivo-rechazo" className="etiqueta">¿Por qué no procede?</label>
          <textarea id="motivo-rechazo" className="campo min-h-20" value={motivo} onChange={(e) => setMotivo(e.target.value)} aria-describedby="ayuda-rechazo" data-testid="motivo-rechazo" />
          <p id="ayuda-rechazo" className="text-xs text-gray-600">Queda en el historial del caso.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary" disabled={pend || !motivo.trim()} onClick={() => decidir(false)} data-testid="confirmar-rechazo">Rechazar el caso</button>
            <button type="button" className="btn-secondary" onClick={() => setRechazando(false)}>Volver</button>
          </div>
        </div>
      )}
      <MensajeAviso aviso={aviso} />
    </div>
  )
}

/** Rechazo total: un gestor da de baja la guía en el panel de Nubefact y anota aquí la fecha (no futura). */
export function FormBajaGuia({ casoId, guia, hoy }: { casoId: string; guia?: string; hoy: string }) {
  const router = useRouter()
  const [pend, start] = useTransition()
  const [fecha, setFecha] = useState(hoy)
  const [aviso, setAviso] = useState<Aviso>(null)
  const guardar = () => start(async () => {
    const r = await cerrarBajaGuiaAccion(casoId, fecha)
    if (r.ok) { setAviso({ tipo: 'ok', texto: `Baja de la guía ${guia ?? ''} registrada.` }); router.refresh() } else setAviso({ tipo: 'error', texto: r.mensaje })
  })
  return (
    <div className="space-y-2" data-testid="form-baja-guia">
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <label htmlFor="fecha-baja" className="etiqueta">Fecha de la baja en Nubefact</label>
          <input id="fecha-baja" type="date" className="campo tabular" value={fecha} max={hoy} onChange={(e) => setFecha(e.target.value)} data-testid="fecha-baja" />
        </div>
        <button type="button" className="btn-primary" disabled={pend || !fecha} onClick={guardar} data-testid="registrar-baja-guia">{pend && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Registrar la baja</button>
      </div>
      <MensajeAviso aviso={aviso} />
    </div>
  )
}

/** «Dónde va y qué sigue»: el paso siguiente del caso, quién lo hace y, si me toca, el botón. */
export function PasoSiguiente({ caso, sig, hoy, puedoContar }: { caso: Pick<CasoDevolucion, 'id' | 'guia'>; sig: SiguienteDelCaso; hoy: string; puedoContar: boolean }) {
  const faseB = !!sig.accion && FASE_B.has(sig.accion)
  return (
    <section className="space-y-3 rounded-lg border-2 border-logisalud-teal bg-white p-4" aria-labelledby="titulo-sigue" data-testid="paso-siguiente" data-accion={sig.accion ?? ''}>
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-gray-600">Qué sigue</p>
        <h2 id="titulo-sigue" className="font-heading text-xl font-semibold uppercase tracking-wide text-gray-900">{sig.titulo}</h2>
        <p className="mt-1 text-gray-800">{sig.texto}</p>
        <p className="mt-1 text-sm text-gray-600">Lo hace: {sig.quien}</p>
      </div>
      {sig.puedeYo && sig.accion === 'APROBAR' && <DecidirExcepcion casoId={caso.id} />}
      {sig.puedeYo && sig.accion === 'BAJA_GUIA' && <FormBajaGuia casoId={caso.id} guia={caso.guia} hoy={hoy} />}
      {sig.puedeYo && (sig.accion === 'CONTAR' || sig.accion === 'VERIFICAR') && (
        <Link href={`/devoluciones/recepcion?caso=${caso.id}`} className="btn-primary" data-testid="ir-recepcion">{sig.boton}<ArrowRight className="h-4 w-4" aria-hidden /></Link>
      )}
      {sig.accion === 'VERIFICAR' && !sig.puedeYo && <p className="text-sm text-gray-700" data-testid="verifica-otra-persona">Lo verifica otra persona: quien contó no puede verificar su propio conteo.</p>}
      {sig.puedeYo && sig.accion === 'NOTA' && (
        <Link href={`/devoluciones/notas?caso=${caso.id}`} className="btn-primary" data-testid="ir-nota">Registrar la nota de crédito<ArrowRight className="h-4 w-4" aria-hidden /></Link>
      )}
      {faseB && (
        <div className="space-y-2 rounded-md border border-gray-200 bg-gray-50 p-3 text-sm text-gray-800" data-testid="fase-b">
          <p>Por ahora el recojo se coordina fuera del WMS. Cuando la mercadería llegue al Área de Devoluciones, regístrala con el conteo.</p>
          {puedoContar && <Link href={`/devoluciones/recepcion?caso=${caso.id}`} className="btn-secondary" data-testid="ir-recepcion">Registrar el conteo<ArrowRight className="h-4 w-4" aria-hidden /></Link>}
        </div>
      )}
    </section>
  )
}

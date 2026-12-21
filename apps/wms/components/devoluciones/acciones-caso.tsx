'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { ArrowRight, CheckCircle2, Loader2, XCircle } from 'lucide-react'
import {
  cerrarBajaGuiaAccion, crearEnlaceAccion, crearIngresoDevolucionAccion, decidirExcepcionAccion, programarRecojoAccion, registrarCanjeAccion, registrarHitoAccion, registrarRetiroAccion,
} from '@/app/acciones-devoluciones'
import { direccionEnlaceDevolucion, mensajeEnlace, siguienteHitoGreen, ETIQUETA_HITO_GREEN, type CasoDevolucion, type SiguienteDelCaso } from '@/domain/devoluciones'
import { BotonCopiar } from './avisos'
import { MensajeAviso, fechaCorta, type Aviso } from './comunes'

/** Ejecuta una acción del caso y muestra el resultado (éxito o el mensaje de la base). */
function useAccion() {
  const router = useRouter()
  const [pend, start] = useTransition()
  const [aviso, setAviso] = useState<Aviso>(null)
  const correr = (fn: () => Promise<{ ok: true } | { ok: false; mensaje: string }>, ok: string) => start(async () => {
    setAviso(null)
    const r = await fn()
    if (r.ok) { setAviso({ tipo: 'ok', texto: ok }); router.refresh() } else setAviso({ tipo: 'error', texto: r.mensaje })
  })
  return { pend, aviso, correr }
}

/** Recojo en Lima: programar (o reprogramar) la fecha acordada con el cliente, de hoy en adelante. */
export function FormProgramarRecojo({ casoId, hoy, actual }: { casoId: string; hoy: string; actual?: string }) {
  const { pend, aviso, correr } = useAccion()
  const [fecha, setFecha] = useState(actual ?? hoy)
  return (
    <div className="space-y-2" data-testid="form-programar-recojo">
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <label htmlFor="fecha-recojo" className="etiqueta">Fecha del recojo</label>
          <input id="fecha-recojo" type="date" className="campo tabular" value={fecha} min={hoy} onChange={(e) => setFecha(e.target.value)} data-testid="fecha-recojo" />
        </div>
        <button type="button" className="btn-primary" disabled={pend || !fecha} onClick={() => correr(() => programarRecojoAccion(casoId, fecha), `Recojo programado para el ${fechaCorta(fecha)}.`)} data-testid="programar-recojo">
          {pend && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}{actual ? 'Reprogramar' : 'Programar el recojo'}
        </button>
      </div>
      <MensajeAviso aviso={aviso} />
    </div>
  )
}

/** Recojo en Lima: la mercadería ya se retiró del cliente (fecha no futura). Recién entonces se cuenta. */
export function FormRetiro({ casoId, hoy }: { casoId: string; hoy: string }) {
  const { pend, aviso, correr } = useAccion()
  const [fecha, setFecha] = useState(hoy)
  return (
    <div className="space-y-2" data-testid="form-retiro">
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <label htmlFor="fecha-retiro" className="etiqueta">Fecha del retiro</label>
          <input id="fecha-retiro" type="date" className="campo tabular" value={fecha} max={hoy} onChange={(e) => setFecha(e.target.value)} data-testid="fecha-retiro" />
        </div>
        <button type="button" className="btn-primary" disabled={pend || !fecha} onClick={() => correr(() => registrarRetiroAccion(casoId, fecha), 'Retiro registrado. Sigue el conteo en el Área de Devoluciones.')} data-testid="registrar-retiro">
          {pend && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Registrar el retiro
        </button>
      </div>
      <MensajeAviso aviso={aviso} />
    </div>
  )
}

/** Provincia: el siguiente hito de Green, con fecha y N.° de ticket (en orden). */
export function FormHitoGreen({ caso, hoy }: { caso: Pick<CasoDevolucion, 'id' | 'hitosGreen'>; hoy: string }) {
  const { pend, aviso, correr } = useAccion()
  const [fecha, setFecha] = useState(hoy)
  const [ticket, setTicket] = useState('')
  const hito = siguienteHitoGreen(caso.hitosGreen)
  if (!hito) return null
  return (
    <div className="space-y-2" data-testid="form-hito-green" data-hito={hito}>
      <div className="flex flex-wrap items-end gap-2">
        <div>
          <label htmlFor="fecha-hito" className="etiqueta">Fecha: {ETIQUETA_HITO_GREEN[hito]}</label>
          <input id="fecha-hito" type="date" className="campo tabular" value={fecha} max={hoy} onChange={(e) => setFecha(e.target.value)} data-testid="fecha-hito" />
        </div>
        <div>
          <label htmlFor="ticket-hito" className="etiqueta">N.° de ticket de Green</label>
          <input id="ticket-hito" className="campo" value={ticket} onChange={(e) => setTicket(e.target.value)} data-testid="ticket-hito" />
        </div>
        <button type="button" className="btn-primary" disabled={pend || !fecha || !ticket.trim()}
          onClick={() => correr(async () => { const r = await registrarHitoAccion(caso.id, hito, fecha, ticket); if (r.ok) setTicket(''); return r }, `${ETIQUETA_HITO_GREEN[hito]} registrado.`)} data-testid="registrar-hito">
          {pend && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Registrar
        </button>
      </div>
      <MensajeAviso aviso={aviso} />
    </div>
  )
}

/** Canje: con el conteo verificado, lo recogido, lo entregado y su documento. Cierra lo comercial sin nota de crédito. */
export function FormCanje({ casoId }: { casoId: string }) {
  const { pend, aviso, correr } = useAccion()
  const [recogido, setRecogido] = useState('')
  const [entregado, setEntregado] = useState('')
  const [documento, setDocumento] = useState('')
  return (
    <div className="max-w-xl space-y-2" data-testid="form-canje">
      <div>
        <label htmlFor="canje-recogido" className="etiqueta">Producto recogido (con lote)</label>
        <input id="canje-recogido" className="campo" value={recogido} onChange={(e) => setRecogido(e.target.value)} data-testid="canje-recogido" />
      </div>
      <div>
        <label htmlFor="canje-entregado" className="etiqueta">Producto entregado a cambio (con lote)</label>
        <input id="canje-entregado" className="campo" value={entregado} onChange={(e) => setEntregado(e.target.value)} data-testid="canje-entregado" />
      </div>
      <div>
        <label htmlFor="canje-documento" className="etiqueta">Documento del canje (guía u otro)</label>
        <input id="canje-documento" className="campo" value={documento} onChange={(e) => setDocumento(e.target.value)} data-testid="canje-documento" />
      </div>
      <button type="button" className="btn-primary" disabled={pend || !recogido.trim() || !entregado.trim() || !documento.trim()}
        onClick={() => correr(() => registrarCanjeAccion(casoId, { recogido, entregado, documento }), 'Canje registrado: lo comercial queda cerrado.')} data-testid="registrar-canje">
        {pend && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Registrar el canje
      </button>
      <MensajeAviso aviso={aviso} />
    </div>
  )
}

/** Provincia: genera el enlace (vence en días; el anterior deja de servir) y lo muestra con el mensaje para copiar. Nada sale por correo ni WhatsApp. */
export function GenerarEnlace({ caso, correo }: { caso: Pick<CasoDevolucion, 'id' | 'numero' | 'cliente' | 'enlace'>; correo: string }) {
  const router = useRouter()
  const [pend, start] = useTransition()
  const [aviso, setAviso] = useState<Aviso>(null)
  const [enlace, setEnlace] = useState<{ url: string; mensaje: string } | null>(null)
  const generar = () => start(async () => {
    setAviso(null)
    const r = await crearEnlaceAccion(caso.id)
    if (!r.ok) { setAviso({ tipo: 'error', texto: r.mensaje }); return }
    const url = direccionEnlaceDevolucion(window.location.origin, process.env.NEXT_PUBLIC_BASE_PATH ?? '', r.token)
    setEnlace({ url, mensaje: mensajeEnlace(caso, url, r.venceEn, correo) })
    router.refresh()
  })
  return (
    <div className="space-y-2" data-testid="generar-enlace">
      {caso.enlace && !enlace && <p className="text-sm text-gray-700" data-testid="enlace-vigente">Ya hay un enlace que vence el {fechaCorta(caso.enlace.venceEn)}. Por seguridad no se vuelve a mostrar: si el cliente lo perdió, genera uno nuevo (el anterior deja de servir).</p>}
      <button type="button" className="btn-primary" disabled={pend} onClick={generar} data-testid="boton-generar-enlace">
        {pend && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}{caso.enlace ? 'Generar un enlace nuevo' : 'Generar el enlace'}
      </button>
      {enlace && (
        <div className="space-y-2 rounded-md border border-gray-200 bg-gray-50 p-3">
          <label htmlFor="enlace-generado" className="etiqueta">Enlace para el cliente (se muestra solo ahora)</label>
          <input id="enlace-generado" readOnly className="campo text-sm" value={enlace.url} data-testid="enlace-generado" onFocus={(e) => e.currentTarget.select()} />
          <div className="flex flex-wrap gap-2">
            <BotonCopiar texto={enlace.url} testid="copiar-enlace" etiqueta="Copiar enlace" />
            <BotonCopiar texto={enlace.mensaje} />
          </div>
          <p className="whitespace-pre-line text-sm text-gray-800 [overflow-wrap:anywhere]" data-testid="mensaje-enlace">{enlace.mensaje}</p>
        </div>
      )}
      <MensajeAviso aviso={aviso} />
    </div>
  )
}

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

/** 0092: el caso aprobado sin factura o boleta de origen: se escribe y se crea su solicitud de ingreso. */
export function FormIngresoAMano({ casoId, motivo }: { casoId: string; motivo?: string | null }) {
  const { pend, aviso, correr } = useAccion()
  const [tipo, setTipo] = useState<'FACTURA' | 'BOLETA'>('FACTURA')
  const [numero, setNumero] = useState('')
  return (
    <div className="space-y-2" data-testid="form-ingreso-a-mano">
      {motivo && <p className="text-sm text-gray-700" data-testid="motivo-a-mano">{motivo}</p>}
      <div className="flex flex-wrap items-end gap-2">
        <fieldset className="flex gap-2">
          <legend className="etiqueta">Documento</legend>
          {(['FACTURA', 'BOLETA'] as const).map((t) => (
            <label key={t} className="flex min-h-11 items-center gap-2 rounded-md border border-gray-300 bg-white px-3 text-sm">
              <input type="radio" name="doc-tipo" checked={tipo === t} onChange={() => setTipo(t)} data-testid={`doc-${t}`} />{t === 'FACTURA' ? 'Factura' : 'Boleta'}
            </label>
          ))}
        </fieldset>
        <div>
          <label htmlFor="doc-numero" className="etiqueta">Serie y número</label>
          <input id="doc-numero" className="campo tabular uppercase" placeholder={tipo === 'FACTURA' ? 'F001-123' : 'B001-45'} value={numero} onChange={(e) => setNumero(e.target.value)} data-testid="doc-numero" />
        </div>
        <button type="button" className="btn-primary" disabled={pend || !numero.trim()} onClick={() => correr(() => crearIngresoDevolucionAccion(casoId, tipo, numero.trim()), 'Listo: se creó la solicitud de ingreso. El almacén ya la ve.')} data-testid="crear-ingreso">
          {pend && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Crear la solicitud de ingreso
        </button>
      </div>
      <MensajeAviso aviso={aviso} />
    </div>
  )
}

/** «Dónde va y qué sigue»: el paso siguiente del caso, quién lo hace y, si me toca, el botón. */
export function PasoSiguiente({ caso, sig, hoy, correo }: {
  caso: Pick<CasoDevolucion, 'id' | 'guia' | 'numero' | 'cliente' | 'enlace' | 'hitosGreen' | 'recojoProgramado' | 'solicitudId' | 'ingresoAMano'>; sig: SiguienteDelCaso; hoy: string; correo: string
}) {
  return (
    <section className="space-y-3 rounded-lg border-2 border-logisalud-teal bg-white p-4" aria-labelledby="titulo-sigue" data-testid="paso-siguiente" data-accion={sig.accion ?? ''}>
      <div>
        <p className="text-xs font-medium uppercase tracking-wide text-gray-600">Ahora</p>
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
      {sig.puedeYo && sig.accion === 'COPIAR_ENLACE' && <GenerarEnlace caso={caso} correo={correo} />}
      {sig.puedeYo && sig.accion === 'PROGRAMAR_RECOJO' && <FormProgramarRecojo casoId={caso.id} hoy={hoy} />}
      {sig.puedeYo && sig.accion === 'REGISTRAR_RETIRO' && (
        <div className="space-y-3">
          <FormRetiro casoId={caso.id} hoy={hoy} />
          <details className="text-sm"><summary className="cursor-pointer text-gray-700">Reprogramar el recojo</summary><div className="pt-2"><FormProgramarRecojo casoId={caso.id} hoy={hoy} actual={caso.recojoProgramado?.fecha} /></div></details>
        </div>
      )}
      {sig.puedeYo && sig.accion === 'HITO_GREEN' && <FormHitoGreen caso={caso} hoy={hoy} />}
      {sig.puedeYo && sig.accion === 'CANJE' && <FormCanje casoId={caso.id} />}
      {sig.puedeYo && sig.accion === 'INGRESO' && <FormIngresoAMano casoId={caso.id} motivo={caso.ingresoAMano} />}
      {sig.accion === 'VER_SOLICITUD' && caso.solicitudId && (
        <Link href={`/entradas/${caso.solicitudId}`} className={sig.puedeYo ? 'btn-primary' : 'btn-secondary'} data-testid="ir-solicitud">{sig.boton}<ArrowRight className="h-4 w-4" aria-hidden /></Link>
      )}
    </section>
  )
}

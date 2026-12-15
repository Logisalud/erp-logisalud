'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { Bell, BellOff, Check, Copy, Inbox } from 'lucide-react'
import { marcarAvisoAccion } from '@/app/acciones-devoluciones'
import { ETIQUETA_DESTINO_AVISO, type AvisoDevolucion } from '@/domain/devoluciones'
import { MensajeAviso, Vacio, fechaHora, type Aviso } from './comunes'

/** Copia el mensaje para pegarlo donde la persona quiera (el WMS no manda correos ni WhatsApp). */
export function BotonCopiar({ texto, testid = 'copiar-mensaje', etiqueta = 'Copiar mensaje' }: { texto: string; testid?: string; etiqueta?: string }) {
  const [copiado, setCopiado] = useState<boolean | null>(null)
  const copiar = async () => {
    try { await navigator.clipboard.writeText(texto); setCopiado(true) } catch { setCopiado(false) }
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <button type="button" className="btn-secondary" onClick={copiar} data-testid={testid}>{copiado ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}{copiado ? 'Copiado' : etiqueta}</button>
      {copiado === false && <span role="alert" className="text-xs text-red-800">No se pudo copiar: selecciona el texto y cópialo a mano.</span>}
    </span>
  )
}

/** La bandeja interna de avisos de devoluciones, por rol de destino. Nada sale por correo ni WhatsApp. */
export function BandejaAvisos({ avisos }: { avisos: AvisoDevolucion[] }) {
  const router = useRouter()
  const [pend, start] = useTransition()
  const [verLeidos, setVerLeidos] = useState(false)
  const [aviso, setAviso] = useState<Aviso>(null)
  const nuevos = avisos.filter((a) => !a.leido)
  const lista = verLeidos ? avisos : nuevos
  const marcar = (id: string) => start(async () => {
    const r = await marcarAvisoAccion(id)
    if (r.ok) router.refresh(); else setAviso({ tipo: 'error', texto: r.mensaje })
  })
  return (
    <div className="space-y-3" data-testid="bandeja-avisos">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-gray-700" data-testid="avisos-nuevos">{nuevos.length === 0 ? 'Sin avisos nuevos.' : nuevos.length === 1 ? '1 aviso nuevo' : `${nuevos.length} avisos nuevos`}</p>
        <label className="flex min-h-11 items-center gap-2 text-sm text-gray-800"><input type="checkbox" checked={verLeidos} onChange={(e) => setVerLeidos(e.target.checked)} data-testid="ver-leidos" />Ver también los leídos</label>
      </div>
      <MensajeAviso aviso={aviso} />
      {lista.length === 0 ? (
        <Vacio testid="avisos-vacio"><Inbox className="mx-auto mb-2 h-8 w-8 text-gray-400" aria-hidden />{avisos.length === 0 ? 'Todavía no hay avisos para ti.' : 'Leíste todos los avisos.'}</Vacio>
      ) : (
        <ul className="space-y-3">
          {lista.map((a) => (
            <li key={a.id} className={`space-y-2 rounded-lg border bg-white p-3 ${a.leido ? 'border-gray-200' : 'border-logisalud-teal'}`} data-testid="aviso" data-leido={a.leido}>
              <p className="flex flex-wrap items-center gap-2 text-xs text-gray-600">
                {a.leido ? <BellOff className="h-3.5 w-3.5" aria-hidden /> : <Bell className="h-3.5 w-3.5 text-teal-800" aria-hidden />}
                <span className="font-medium text-gray-900">{a.leido ? 'Leído' : 'Nuevo'}</span>· {fechaHora(a.creadoEn)} · Para: {ETIQUETA_DESTINO_AVISO[a.destino]} ·
                {a.casoId
                  ? <Link href={`/devoluciones/${a.casoId}`} className="font-medium tabular text-gray-900 underline-offset-2 hover:underline">{a.casoNumero}</Link>
                  : <span className="font-medium text-gray-900" data-testid="aviso-de-ruta">{a.tipo === 'RECHAZO_DESHECHO' ? 'Rechazo deshecho en ruta' : 'Rechazo en ruta'} · sin caso todavía</span>}
              </p>
              <p className="whitespace-pre-line text-gray-900" data-testid="aviso-mensaje">{a.mensaje}</p>
              <div className="flex flex-wrap gap-2">
                <BotonCopiar texto={a.mensaje} />
                {!a.leido && <button type="button" className="btn-secondary" disabled={pend} onClick={() => marcar(a.id)} data-testid="marcar-leido"><Check className="h-4 w-4" aria-hidden />Marcar como leído</button>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

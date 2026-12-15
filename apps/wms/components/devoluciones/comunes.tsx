import { AlertCircle, BadgeCheck, CheckCircle2, CircleDashed, ClipboardCheck, FlaskConical, Hourglass, Lock, XCircle } from 'lucide-react'
import { ETIQUETA_ESTADO_CASO, type EstadoCaso } from '@/domain/devoluciones'

const ESTILO: Record<EstadoCaso, { clase: string; Icono: typeof CheckCircle2 }> = {
  ESPERANDO_CLIENTE: { clase: 'border-gray-300 bg-gray-50 text-gray-800', Icono: Hourglass },
  POR_APROBAR: { clase: 'border-amber-300 bg-amber-50 text-amber-900', Icono: CircleDashed },
  APROBADO: { clase: 'border-teal-300 bg-teal-50 text-teal-900', Icono: CheckCircle2 },
  RECHAZADO: { clase: 'border-red-300 bg-red-50 text-red-900', Icono: XCircle },
  CONTADO: { clase: 'border-sky-300 bg-sky-50 text-sky-900', Icono: ClipboardCheck },
  VERIFICADO: { clase: 'border-green-300 bg-green-50 text-green-900', Icono: BadgeCheck },
  CERRADO: { clase: 'border-gray-300 bg-white text-gray-700', Icono: Lock },
}

/** Estado del caso: texto + ícono (nunca solo color). */
export function ChipEstadoCaso({ estado }: { estado: EstadoCaso }) {
  const { clase, Icono } = ESTILO[estado]
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium ${clase}`} data-testid="estado-caso" data-estado={estado}>
      <Icono className="h-3.5 w-3.5" aria-hidden />{ETIQUETA_ESTADO_CASO[estado]}
    </span>
  )
}

/** La nota de crédito pasó los días hábiles de alerta sin enviarse (alerta, no meta). */
export function ChipNotaDemorada() {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-900" data-testid="chip-nota-demorada">
      <AlertCircle className="h-3.5 w-3.5" aria-hidden />Nota demorada
    </span>
  )
}

/** Marca de los datos de ejemplo de la demostración. */
export function ChipEjemplo() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-violet-300 bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-900" data-testid="chip-ejemplo">
      <FlaskConical className="h-3.5 w-3.5" aria-hidden />Ejemplo
    </span>
  )
}

/** «Fuera de 72 h»: alerta, no rechazo (va a excepción). */
export function ChipFuera72h({ horas = 72 }: { horas?: number }) {
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-900" data-testid="chip-fuera-72h">
      <AlertCircle className="h-3.5 w-3.5" aria-hidden />Fuera de {horas} h
    </span>
  )
}

export type Aviso = { tipo: 'error' | 'ok'; texto: string } | null

export function MensajeAviso({ aviso }: { aviso: Aviso }) {
  if (!aviso) return null
  const ok = aviso.tipo === 'ok'
  const Icono = ok ? CheckCircle2 : AlertCircle
  return (
    <p role={ok ? 'status' : 'alert'} className={`flex items-start gap-2 rounded-md border px-3 py-2 text-sm ${ok ? 'border-green-200 bg-green-50 text-green-900' : 'border-red-200 bg-red-50 text-red-900'}`} data-testid={ok ? 'aviso-ok' : 'aviso-error'}>
      <Icono className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{aviso.texto}
    </p>
  )
}

export function Vacio({ children, testid }: { children: React.ReactNode; testid: string }) {
  return <p className="rounded-lg border border-gray-200 bg-white px-4 py-8 text-center text-gray-700" data-testid={testid}>{children}</p>
}

/** dd/mm/aaaa de un ISO (fecha o fecha y hora). */
export const fechaCorta = (iso: string | null | undefined) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '')
  return m ? `${m[3]}/${m[2]}/${m[1]}` : ''
}
/** dd/mm/aaaa hh:mm en hora de Lima. */
export const fechaHora = (iso: string | null | undefined) => {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return fechaCorta(iso)
  return new Intl.DateTimeFormat('es-PE', { timeZone: 'America/Lima', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(d)
}

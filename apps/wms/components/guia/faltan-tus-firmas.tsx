import Link from 'next/link'
import { ArrowRight, CheckCircle2, PenLine } from 'lucide-react'
import type { FirmaPendiente } from '@/domain/firmas-pendientes'
import { formatoFechaHora } from '@/domain/fechas'

/** 0073 · «Faltan tus firmas» de Inicio: las actas donde le toca a esta persona, de la más antigua a la más nueva, con enlace directo. */
export function FaltanTusFirmas({ firmas, principal = false }: { firmas: FirmaPendiente[]; principal?: boolean }) {
  return (
    <section aria-labelledby="faltan-firmas" data-testid="faltan-tus-firmas" className={principal ? 'rounded-xl border-2 border-logisalud-teal bg-white p-4 md:p-5' : ''}>
      <h2 id="faltan-firmas" className="font-heading text-lg font-medium uppercase tracking-wide text-gray-800">Faltan tus firmas</h2>
      {firmas.length === 0 ? (
        <div className="mt-3 flex items-center gap-3 rounded-lg border border-green-200 bg-green-50 p-4 text-green-900" data-testid="sin-firmas-pendientes">
          <CheckCircle2 className="h-6 w-6 shrink-0" aria-hidden />
          <p className="font-medium">No tienes actas esperando tu firma.</p>
        </div>
      ) : (
        <>
          <p className="mt-1 text-sm text-gray-700">{firmas.length === 1 ? 'Te espera 1 acta.' : `Te esperan ${firmas.length} actas.`} Las más antiguas van primero.</p>
          <ul className="mt-3 divide-y divide-gray-200 overflow-hidden rounded-lg border border-gray-200 bg-white" data-testid="lista-firmas-pendientes">
            {firmas.map((f) => (
              <li key={f.clave}>
                <Link href={f.href} className="flex min-h-16 items-center gap-4 px-4 py-3 transition duration-fast hover:bg-gray-50" data-testid="firma-pendiente">
                  <PenLine className="h-6 w-6 shrink-0 text-amber-600" aria-hidden />
                  <span className="min-w-0 flex-1">
                    <span className="tabular block font-medium text-gray-900">{f.titulo}</span>
                    <span className="block text-sm text-gray-700">{f.detalle}</span>
                    <span className="block text-xs text-gray-600">Desde {formatoFechaHora(f.desde)}</span>
                  </span>
                  <span className="shrink-0 rounded-md border border-gray-300 px-3 py-1.5 text-sm font-medium text-gray-900">Firmar</span>
                  <ArrowRight className="hidden h-4 w-4 shrink-0 text-gray-400 md:block" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

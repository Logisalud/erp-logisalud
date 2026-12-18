import { Check, Circle, CircleDot } from 'lucide-react'
import type { Paso } from '@/domain/devoluciones-flujo'

const TEXTO = { HECHO: 'hecho', AHORA: 'ahora', FALTA: 'falta' } as const

/** Registrado → Aprobado → Llega al almacén → Conteo → Nota de crédito (o «Entregar el reemplazo») → Calidad. Texto + ícono en cada paso. */
export function LineaDePasos({ pasos }: { pasos: Paso[] }) {
  return (
    <ol className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6" aria-label="Pasos de la devolución" data-testid="linea-de-pasos">
      {pasos.map((p, i) => {
        const Icono = p.estado === 'HECHO' ? Check : p.estado === 'AHORA' ? CircleDot : Circle
        const clase = p.estado === 'HECHO' ? 'border-green-200 bg-green-50 text-green-900' : p.estado === 'AHORA' ? 'border-logisalud-teal bg-white text-gray-900 ring-1 ring-logisalud-teal' : 'border-gray-200 bg-gray-50 text-gray-600'
        return (
          <li key={p.id} className={`flex items-center gap-2 rounded-md border px-3 py-2 text-sm ${clase}`} data-testid="paso" data-paso={p.id} data-estado={p.estado} aria-current={p.estado === 'AHORA' ? 'step' : undefined}>
            <Icono className="h-4 w-4 shrink-0" aria-hidden />
            <span className="min-w-0"><span className="tabular text-xs">{i + 1}.</span> <span className={p.estado === 'AHORA' ? 'font-semibold' : ''}>{p.titulo}</span><span className="sr-only"> ({TEXTO[p.estado]})</span></span>
          </li>
        )
      })}
    </ol>
  )
}

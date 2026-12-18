'use client'

import { AlertCircle } from 'lucide-react'
import { useReintentar } from '@/lib/reintentar'

export default function ErrorDevoluciones({ reset }: { error: Error; reset: () => void }) {
  const { reintentar, reintentando } = useReintentar(reset)
  return (
    <div className="mx-auto max-w-3xl space-y-3 rounded-lg border border-red-200 bg-red-50 p-4 text-red-900" role="alert" data-testid="devoluciones-error">
      <p className="flex items-center gap-2 font-medium"><AlertCircle className="h-5 w-5" aria-hidden />No pudimos cargar las devoluciones.</p>
      <p className="text-sm">Intenta de nuevo; si sigue igual, avisa a quien administra el WMS.</p>
      <button type="button" className="btn-secondary" onClick={reintentar} disabled={reintentando}>{reintentando ? 'Cargando…' : 'Reintentar'}</button>
    </div>
  )
}

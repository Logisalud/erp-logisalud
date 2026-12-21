'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { TablaObligaciones, type FilaObligacion } from '@/components/tabla-obligaciones'
import { darConformidadEnLoteAction, type ResultadoLote } from './acciones-lote'

/**
 * La misma tabla de Cuentas por Pagar con la columna de selección
 * encendida y un botón para dar conformidad a lo elegido.
 *
 * Solo aparece en el chip «En revisión», que son exactamente las
 * registradas y observadas — las únicas a las que se les puede dar
 * conformidad. Poner checkboxes en filas que no se pueden aprobar sería
 * ofrecer una acción que después falla fila por fila (Carta de
 * Simplicidad, regla 3: cada rol ve solo lo que le toca decidir ahora).
 */
export function ConformidadEnLote({
  filas, hoy,
}: {
  filas: readonly FilaObligacion[]
  hoy: string
}) {
  const [elegidas, setElegidas] = useState<Set<string>>(new Set())
  const [resultado, setResultado] = useState<ResultadoLote | null>(null)
  const [pendiente, startTransition] = useTransition()
  const router = useRouter()

  const alternar = (id: string) =>
    setElegidas((prev) => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })

  const confirmar = () => {
    const ids = Array.from(elegidas)
    if (ids.length === 0) return
    startTransition(async () => {
      const r = await darConformidadEnLoteAction(ids)
      setResultado(r)
      // Lo que sí pasó a conforme se deselecciona; lo que falló queda
      // marcado para poder reintentarlo o abrirlo.
      setElegidas(new Set(r.fallidas.map((f) => f.id)))
      router.refresh()
    })
  }

  return (
    <div className="space-y-3">
      <TablaObligaciones
        filas={filas}
        hoy={hoy}
        seleccion={{
          elegidas,
          alternar,
          alternarTodas: () =>
            setElegidas((prev) => {
              const todas = filas.length > 0 && filas.every((o) => prev.has(o.id))
              return todas ? new Set() : new Set(filas.map((o) => o.id))
            }),
          nombreCampo: 'obligacionId',
        }}
      />

      {resultado ? (
        <div className="space-y-2">
          {resultado.conformes.length > 0 ? (
            <p className="rounded-md border border-green-200 bg-green-50 px-3 py-2.5 text-sm text-green-900">
              {resultado.conformes.length === 1
                ? `${resultado.conformes[0]} quedó conforme.`
                : `${resultado.conformes.length} obligaciones quedaron conformes: ${resultado.conformes.join(', ')}.`}
            </p>
          ) : null}
          {resultado.fallidas.length > 0 ? (
            <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
              <p className="font-medium">
                {resultado.fallidas.length === 1
                  ? 'Una quedó sin conformidad:'
                  : `${resultado.fallidas.length} quedaron sin conformidad:`}
              </p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {resultado.fallidas.map((f) => (
                  <li key={f.codigo}>
                    <span className="font-medium">{f.codigo}</span> — {f.motivo}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="card flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm text-gray-600">
          {elegidas.size === 0
            ? 'Elegí las obligaciones a las que les vas a dar conformidad.'
            : `${elegidas.size} de ${filas.length} ${elegidas.size === 1 ? 'elegida' : 'elegidas'}.`}
        </span>
        <button
          type="button"
          onClick={confirmar}
          disabled={pendiente || elegidas.size === 0}
          className="btn-primary"
        >
          {pendiente ? 'Dando conformidad…' : 'Dar conformidad'}
        </button>
      </div>
    </div>
  )
}

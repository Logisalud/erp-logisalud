'use client'

import { useState } from 'react'
import { MapPin } from 'lucide-react'
import { elegirCuarentenaPrevistaAccion } from '@/app/acciones-entradas'
import type { PosicionDestino, SolicitudDetalle } from '@/domain/entradas-vistas'
import { useAccion } from '../usar-accion'
import { Aviso } from './aviso'
import { SelectorCuarentena } from './accion-del-paso'

/** La Cuarentena prevista de una recepción en curso (0070): se ve siempre y se cambia hasta que el acta se emite. */
export function CuarentenaPrevista({ solicitud, cuarentenas, editable }: { solicitud: SolicitudDetalle; cuarentenas: PosicionDestino[]; editable: boolean }) {
  const { pendiente, mensaje, ejecutar } = useAccion()
  const actual = solicitud.recepcion?.posicionCuarentenaId ?? ''
  const [valor, setValor] = useState(actual)
  if (solicitud.tipo === 'DEVOLUCION' || !solicitud.recepcion) return null
  const emitida = solicitud.actas.some((a) => a.estado === 'FIRMADA')
  return (
    <div className="mt-3 space-y-2 rounded-lg border border-gray-200 bg-gray-50 p-3.5" data-testid="bloque-cuarentena-prevista">
      <p className="flex items-center gap-1.5 text-sm text-gray-900"><MapPin className="h-4 w-4" aria-hidden />
        {emitida ? <>El acta se emitió y el stock pasó a Cuarentena: <strong className="tabular" data-testid="cuarentena-actual">{solicitud.recepcion.posicionCuarentenaCodigo ?? '—'}</strong>.</>
          : <>Al emitirse el acta (cuatro firmas), lo que está en Recepción pasa solo a <strong className="tabular" data-testid="cuarentena-actual">{solicitud.recepcion.posicionCuarentenaCodigo ?? 'la primera Cuarentena libre'}</strong>.</>}
      </p>
      {editable && !emitida && solicitud.estado === 'EN_RECEPCION' && cuarentenas.length > 0 && (
        <div className="flex flex-wrap items-end gap-2">
          <SelectorCuarentena id={`cambiar-cuarentena-${solicitud.id}`} posiciones={cuarentenas} valor={valor} onChange={setValor} />
          <button type="button" className="btn-secondary btn-sm" disabled={pendiente || !valor || valor === actual} onClick={() => ejecutar(() => elegirCuarentenaPrevistaAccion(solicitud.id, valor), { exito: 'Cuarentena prevista actualizada.' })} data-testid="guardar-cuarentena">{pendiente ? 'Guardando…' : 'Cambiar la Cuarentena prevista'}</button>
        </div>
      )}
      {mensaje && <Aviso tipo={mensaje.tipo === 'ok' ? 'ok' : 'error'}>{mensaje.texto}</Aviso>}
    </div>
  )
}

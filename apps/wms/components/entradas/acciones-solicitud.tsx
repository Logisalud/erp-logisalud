'use client'

import { useState } from 'react'
import { Ban, CheckCircle2 } from 'lucide-react'
import { anularSolicitudAccion } from '@/app/acciones-entradas'
import type { SolicitudDetalle } from '@/domain/entradas-vistas'
import { useAccion } from '../usar-accion'
import { Aviso } from './aviso'

/**
 * Estado final de la solicitud (cerrada o anulada) y «Anular la solicitud…». Autorizar y registrar la llegada NO van aquí: su botón vive solo en
 * «Dónde va este ingreso y qué sigue» (AccionDelPaso), para que cada paso tenga un único botón.
 */
export function AccionesSolicitud({ solicitud, puedePreparar }: { solicitud: SolicitudDetalle; puedePreparar: boolean }) {
  const { pendiente, mensaje, ejecutar } = useAccion()
  const [anulando, setAnulando] = useState(false)
  const [motivo, setMotivo] = useState('')
  const s = solicitud.estado

  return (
    <div className="space-y-3" data-testid="acciones-solicitud">
      {s === 'CERRADA' && <Aviso tipo="ok" testid="solicitud-cerrada"><span className="flex items-center gap-1.5 font-medium"><CheckCircle2 className="h-4 w-4" aria-hidden />Solicitud cerrada</span>El acta se emitió y el inventario pasó a su posición de Cuarentena (la devolución, a Devoluciones). Ahora espera su evaluación organoléptica.</Aviso>}
      {s === 'ANULADA' && <Aviso tipo="info" testid="solicitud-anulada">Esta solicitud está anulada. Su número no se reutiliza.</Aviso>}

      {puedePreparar && s !== 'CERRADA' && s !== 'ANULADA' && !solicitud.bloqueadoPorFirmas && (
        <div>
          {!anulando ? (
            <button type="button" className="inline-flex min-h-10 items-center gap-1.5 rounded-md px-2 text-sm text-gray-700 hover:bg-gray-100" onClick={() => setAnulando(true)} data-testid="abrir-anular-solicitud"><Ban className="h-4 w-4" aria-hidden />Anular la solicitud…</button>
          ) : (
            <div className="space-y-3 rounded-lg border border-gray-200 p-4">
              <p className="text-sm text-gray-700">Una solicitud anulada se conserva con su motivo. No se borra.</p>
              <div><label htmlFor="motivo-anular-sol" className="etiqueta">Motivo</label><input id="motivo-anular-sol" className="campo" value={motivo} onChange={(e) => setMotivo(e.target.value)} autoComplete="off" /></div>
              <div className="flex gap-2"><button type="button" className="btn-primary btn-sm" disabled={pendiente || !motivo.trim()} onClick={() => ejecutar(() => anularSolicitudAccion(solicitud.id, motivo), { exito: 'Solicitud anulada.', alExito: () => setAnulando(false) })} data-testid="confirmar-anular-solicitud">Anular</button><button type="button" className="btn-secondary btn-sm" onClick={() => setAnulando(false)}>No anular</button></div>
            </div>
          )}
        </div>
      )}
      {mensaje && <Aviso tipo={mensaje.tipo === 'ok' ? 'ok' : 'error'}>{mensaje.texto}</Aviso>}
    </div>
  )
}

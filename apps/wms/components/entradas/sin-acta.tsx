import { explicarSinActa } from '@/domain/entradas'
import type { EstadoSolicitud } from '@/domain/entradas'
import { Aviso } from './aviso'

/**
 * El acta de una solicitud cuya recepción todavía no empezó: en vez de un error, dice qué falta. El botón para registrar la llegada vive
 * solo en «Dónde va este ingreso y qué sigue» (no se repite aquí).
 */
export function SinActa({ estado, puedeRecibir, resaltar }: { solicitudId?: string; estado: EstadoSolicitud; puedeRecibir: boolean; resaltar?: boolean }) {
  const e = explicarSinActa(estado, puedeRecibir)
  if (!e) return null
  return (
    <div className="mt-3 space-y-3" data-testid="sin-acta">
      <Aviso tipo={resaltar ? 'atencion' : 'info'} testid="sin-acta-explicacion">{e.texto}</Aviso>
    </div>
  )
}

'use client'

import { useState } from 'react'
import { CalendarClock } from 'lucide-react'
import { ajustarFechaActaAccion } from '@/app/acciones-entradas'
import { ETIQUETA_CAMPO_AJUSTE, MOTIVO_MINIMO, isoALima, type ActaTipoAjuste, type CampoAjuste } from '@/domain/ajustes-fecha'
import { formatoFechaHora } from '@/domain/fechas'
import { useAccion } from '../usar-accion'
import { Aviso } from './aviso'

export interface DatoCorregible { campo: CampoAjuste; actual?: string }

/**
 * 0081/0082 · Solo Dirección Técnica: corregir la fecha o la hora de un acta ya firmada (la del acta, las horas y la de cada firma).
 * El acta (pantalla, PDF y Excel) se muestra con la nueva fecha y hora, sin ninguna marca; el registro queda solo en la base. Nadie más ve este bloque.
 */
export function CorregirFechas({ tipo, actaId, datos }: { tipo: ActaTipoAjuste; actaId: string; datos: DatoCorregible[] }) {
  const [abierto, setAbierto] = useState<CampoAjuste | null>(null)
  const [valor, setValor] = useState('')
  const [motivo, setMotivo] = useState('')
  const { pendiente, mensaje, ejecutar, limpiar } = useAccion()
  if (!datos.length) return null
  const abrir = (d: DatoCorregible) => { limpiar(); setAbierto(d.campo); setValor(isoALima(d.actual)); setMotivo('') }
  const faltaMotivo = motivo.trim().length < MOTIVO_MINIMO
  const listo = !!valor && !faltaMotivo
  // El calendario no deja elegir fechas futuras ni de hace más de un año (la base dice lo mismo).
  const ahora = Date.now()
  const max = isoALima(new Date(ahora).toISOString())
  const min = isoALima(new Date(ahora - 365 * 86_400_000).toISOString())
  return (
    <div className="space-y-3 rounded-lg border border-gray-200 p-4" data-testid="corregir-fechas">
      <div>
        <h3 className="flex items-center gap-1.5 text-sm font-medium text-gray-900"><CalendarClock className="h-4 w-4" aria-hidden />Cambiar fecha y hora</h3>
        <p className="text-sm text-gray-600">Si se firmó en otro momento (por ejemplo, en papel), cambia aquí la fecha y la hora. El acta se muestra con la nueva, sin marcas.</p>
      </div>
      <ul className="divide-y divide-gray-100">
          {datos.map((d) => (
            <li key={d.campo} className="py-2.5" data-testid={`dato-${d.campo}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-gray-800"><span className="font-medium">{ETIQUETA_CAMPO_AJUSTE[d.campo]}</span> · <span className="tabular">{formatoFechaHora(d.actual)}</span></p>
                <button type="button" className="btn-secondary btn-sm max-sm:min-h-12" aria-expanded={abierto === d.campo} onClick={() => (abierto === d.campo ? setAbierto(null) : abrir(d))} data-testid={`corregir-${d.campo}`}>{abierto === d.campo ? 'Cerrar' : 'Cambiar'}</button>
              </div>
              {abierto === d.campo && (
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div><label htmlFor={`valor-${d.campo}`} className="etiqueta">Fecha y hora correctas</label><input id={`valor-${d.campo}`} type="datetime-local" className="campo tabular" min={min} max={max} value={valor} onChange={(e) => setValor(e.target.value)} data-testid="ajuste-valor" /></div>
                  <div><label htmlFor={`motivo-${d.campo}`} className="etiqueta">Motivo</label><input id={`motivo-${d.campo}`} className="campo" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej.: se firmó en papel a las 9:30" autoComplete="off" aria-describedby={`ayuda-motivo-${d.campo}`} data-testid="ajuste-motivo" />
                    <p id={`ayuda-motivo-${d.campo}`} className={`mt-1 text-xs ${faltaMotivo ? 'text-gray-700' : 'text-green-800'}`}>{faltaMotivo ? 'Escribe por qué (al menos 5 letras). Solo queda en el sistema, no en el acta.' : 'Listo.'}</p></div>
                  <div className="sm:col-span-2">
                    <button type="button" className="btn-primary btn-sm max-sm:min-h-12 max-sm:w-full" disabled={pendiente || !listo} data-testid="guardar-ajuste"
                      onClick={() => ejecutar(() => ajustarFechaActaAccion(tipo, actaId, d.campo, valor, motivo), { exito: 'Listo. El acta ya muestra la nueva fecha y hora.', alExito: () => setAbierto(null) })}>
                      {pendiente ? 'Guardando…' : 'Guardar'}
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
      </ul>
      {mensaje && <Aviso tipo={mensaje.tipo === 'ok' ? 'ok' : 'error'} testid="ajuste-mensaje">{mensaje.texto}</Aviso>}
    </div>
  )
}

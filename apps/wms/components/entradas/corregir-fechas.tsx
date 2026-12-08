'use client'

import { useState } from 'react'
import { CalendarClock, History } from 'lucide-react'
import { ajustarFechaActaAccion } from '@/app/acciones-entradas'
import { ETIQUETA_CAMPO_AJUSTE, MOTIVO_MINIMO, isoALima, type ActaTipoAjuste, type AjusteFechaVista, type CampoAjuste } from '@/domain/ajustes-fecha'
import { formatoFechaHora } from '@/domain/fechas'
import { useAccion } from '../usar-accion'
import { Aviso } from './aviso'

export interface DatoCorregible { campo: CampoAjuste; actual?: string }

/**
 * 0081 · Corregir la fecha o la hora de un acta ya firmada. Lo firmado no cambia: queda un registro con el valor anterior, el nuevo, el motivo y quién lo hizo,
 * y el acta (pantalla, PDF y Excel) se muestra con la corrección.
 */
export function CorregirFechas({ tipo, actaId, datos, ajustes = [] }: { tipo: ActaTipoAjuste; actaId: string; datos: DatoCorregible[]; ajustes?: AjusteFechaVista[] }) {
  const [abierto, setAbierto] = useState<CampoAjuste | null>(null)
  const [valor, setValor] = useState('')
  const [motivo, setMotivo] = useState('')
  const { pendiente, mensaje, ejecutar, limpiar } = useAccion()
  if (!datos.length && !ajustes.length) return null
  const abrir = (d: DatoCorregible) => { limpiar(); setAbierto(d.campo); setValor(isoALima(d.actual)); setMotivo('') }
  const faltaMotivo = motivo.trim().length < MOTIVO_MINIMO
  const listo = !!valor && !faltaMotivo
  const puede = datos.length > 0
  // El calendario no deja elegir fechas futuras ni de hace más de un año (la base dice lo mismo).
  const ahora = Date.now()
  const max = isoALima(new Date(ahora).toISOString())
  const min = isoALima(new Date(ahora - 365 * 86_400_000).toISOString())
  return (
    <div className="space-y-3 rounded-lg border border-gray-200 p-4" data-testid="corregir-fechas">
      <div>
        <h3 className="flex items-center gap-1.5 text-sm font-medium text-gray-900"><CalendarClock className="h-4 w-4" aria-hidden />{puede ? 'Corregir fecha y hora' : 'Fecha y hora corregidas'}</h3>
        <p className="text-sm text-gray-600">{puede
          ? 'Si se firmó en otro momento (por ejemplo, en papel), corrige aquí la fecha y la hora. Lo firmado no cambia: queda el registro con el valor anterior y tu motivo.'
          : 'Lo firmado no cambió: el acta se muestra con estas correcciones y cada una guarda el valor anterior y el motivo.'}</p>
      </div>
      {datos.length > 0 && (
        <ul className="divide-y divide-gray-100">
          {datos.map((d) => (
            <li key={d.campo} className="py-2.5" data-testid={`dato-${d.campo}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-gray-800"><span className="font-medium">{ETIQUETA_CAMPO_AJUSTE[d.campo]}</span> · <span className="tabular">{formatoFechaHora(d.actual)}</span></p>
                <button type="button" className="btn-secondary btn-sm max-sm:min-h-12" aria-expanded={abierto === d.campo} onClick={() => (abierto === d.campo ? setAbierto(null) : abrir(d))} data-testid={`corregir-${d.campo}`}>{abierto === d.campo ? 'Cerrar' : 'Corregir'}</button>
              </div>
              {abierto === d.campo && (
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  <div><label htmlFor={`valor-${d.campo}`} className="etiqueta">Fecha y hora correctas</label><input id={`valor-${d.campo}`} type="datetime-local" className="campo tabular" min={min} max={max} value={valor} onChange={(e) => setValor(e.target.value)} data-testid="ajuste-valor" /></div>
                  <div><label htmlFor={`motivo-${d.campo}`} className="etiqueta">Motivo</label><input id={`motivo-${d.campo}`} className="campo" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej.: se firmó en papel a las 9:30" autoComplete="off" aria-describedby={`ayuda-motivo-${d.campo}`} data-testid="ajuste-motivo" />
                    <p id={`ayuda-motivo-${d.campo}`} className={`mt-1 text-xs ${faltaMotivo ? 'text-gray-700' : 'text-green-800'}`}>{faltaMotivo ? 'Escribe por qué se corrige (al menos 5 letras): queda en el registro.' : 'Listo: el motivo queda en el registro.'}</p></div>
                  <div className="sm:col-span-2">
                    <button type="button" className="btn-primary btn-sm max-sm:min-h-12 max-sm:w-full" disabled={pendiente || !listo} data-testid="guardar-ajuste"
                      onClick={() => ejecutar(() => ajustarFechaActaAccion(tipo, actaId, d.campo, valor, motivo), { exito: 'Fecha y hora corregidas. El acta ya la muestra.', alExito: () => setAbierto(null) })}>
                      {pendiente ? 'Guardando…' : 'Guardar la corrección'}
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {mensaje && <Aviso tipo={mensaje.tipo === 'ok' ? 'ok' : 'error'} testid="ajuste-mensaje">{mensaje.texto}</Aviso>}
      {ajustes.length > 0 && (
        <div>
          <p className="flex items-center gap-1.5 text-xs font-medium text-gray-700"><History className="h-3.5 w-3.5" aria-hidden />Correcciones hechas</p>
          <ul className="mt-1 space-y-1 text-xs text-gray-600" data-testid="ajustes-hechos">
            {[...ajustes].reverse().map((a, i) => (
              <li key={i}>{ETIQUETA_CAMPO_AJUSTE[a.campo]}: {formatoFechaHora(a.anterior)} → <strong className="text-gray-800">{formatoFechaHora(a.valor)}</strong> · {a.por}, {formatoFechaHora(a.creadoEn)} · «{a.motivo}»</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

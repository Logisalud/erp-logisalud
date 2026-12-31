'use client'

import { useState } from 'react'
import { ShieldCheck } from 'lucide-react'
import { cambiarCamposFichaAccion } from '@/app/acciones-entradas'
import { CAMPOS_FICHA_SIEMPRE, DATOS_PARA_COMPLETAR, type CampoFicha } from '@/domain/regulatorio'
import { useAccion } from './usar-accion'
import { Aviso } from './entradas/aviso'

/**
 * 0071 (Gerencia, 27-nov-2026): qué datos de la ficha bloquean aprobar un lote (parámetro `ficha_campos_obligatorios`). El registro sanitario y su vencimiento van siempre;
 * Dirección Técnica o el Administrador pueden sumar otros. Los demás datos se completan igual, pero no bloquean.
 */
export function CamposFichaObligatorios({ actuales, puedeCambiar, rsBloquea = true }: { actuales: readonly CampoFicha[]; puedeCambiar: boolean; rsBloquea?: boolean }) {
  const { pendiente, mensaje, ejecutar } = useAccion()
  const [elegidos, setElegidos] = useState<CampoFicha[]>([...actuales])
  const alternar = (c: CampoFicha) => setElegidos((x) => (x.includes(c) ? x.filter((y) => y !== c) : [...x, c]))
  return (
    <section className="card" aria-labelledby="campos-ficha" data-testid="campos-ficha-obligatorios">
      <h2 id="campos-ficha" className="flex items-center gap-2 font-heading text-lg font-medium uppercase tracking-wide text-gray-800"><ShieldCheck className="h-5 w-5" aria-hidden />Qué bloquea aprobar un lote</h2>
      <p className="mt-1 text-sm text-gray-700">{rsBloquea ? 'Para aprobar un lote basta el registro sanitario vigente y su vencimiento.' : 'Por decisión de Gerencia, el registro sanitario avisa pero no bloquea.'} {puedeCambiar ? 'Si quieres, suma otros datos de la ficha: sin ellos tampoco se aprobará.' : 'Lo cambian Dirección Técnica o el Administrador.'} Dar de baja o rechazar no exige la ficha.</p>
      <ul className="mt-3 grid gap-2 sm:grid-cols-2">
        {DATOS_PARA_COMPLETAR.map((d) => {
          const siempre = CAMPOS_FICHA_SIEMPRE.includes(d.campo)
          const marcado = (siempre && rsBloquea) || (!siempre && elegidos.includes(d.campo))
          return (
            <li key={d.campo} className="flex items-center gap-3 rounded-md border border-gray-200 px-3 py-2">
              <input id={`cfo-${d.campo}`} type="checkbox" className="h-5 w-5 shrink-0 rounded border-gray-400" checked={marcado} disabled={siempre || !puedeCambiar} onChange={() => alternar(d.campo)} data-testid={`cfo-${d.campo}`} />
              <label htmlFor={`cfo-${d.campo}`} className="text-sm text-gray-900">{d.etiqueta}{siempre ? <span className="ml-1 text-xs text-gray-600">{rsBloquea ? '(siempre)' : '(avisa, no bloquea)'}</span> : null}</label>
            </li>
          )
        })}
      </ul>
      {puedeCambiar && (
        <button type="button" className="btn-primary btn-sm mt-3" disabled={pendiente} data-testid="guardar-campos-ficha"
          onClick={() => ejecutar(() => cambiarCamposFichaAccion(elegidos), { exito: 'Listo. Desde ahora bloquean aprobar solo los datos marcados.' })}>Guardar</button>
      )}
      {mensaje && <div className="mt-3"><Aviso tipo={mensaje.tipo === 'ok' ? 'ok' : 'error'} testid={mensaje.tipo === 'ok' ? 'campos-ficha-ok' : 'campos-ficha-error'}>{mensaje.texto}</Aviso></div>}
    </section>
  )
}

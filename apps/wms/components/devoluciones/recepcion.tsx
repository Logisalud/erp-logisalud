'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { BadgeCheck, ClipboardCheck, Loader2 } from 'lucide-react'
import { registrarConteoAccion, verificarConteoAccion } from '@/app/acciones-devoluciones'
import { ETIQUETA_ESTADO_EXTERIOR, diferenciasConteo, validarConteo, type CasoDevolucion, type EstadoExterior } from '@/domain/devoluciones'
import { MensajeAviso, fechaCorta, fechaHora, type Aviso } from './comunes'

const ESTADOS: EstadoExterior[] = ['BUEN_ESTADO', 'EMPAQUE_DANADO', 'PRODUCTO_DANADO']

/** Conteo en el Área de Devoluciones (nunca en Recepción): por línea, la cantidad recibida y el estado exterior. */
export function FormConteo({ caso }: { caso: Pick<CasoDevolucion, 'id' | 'numero' | 'lineas'> }) {
  const router = useRouter()
  const [pend, start] = useTransition()
  const lineas = caso.lineas.filter((l) => l.aDevolver > 0)
  const [valores, setValores] = useState<Record<string, { recibida: string; estado: EstadoExterior | '' }>>(() => Object.fromEntries(lineas.map((l) => [l.id, { recibida: '', estado: '' }])))
  const [aviso, setAviso] = useState<Aviso>(null)
  const conteo = lineas.filter((l) => valores[l.id]?.recibida !== '').map((l) => ({ lineaId: l.id, recibida: Number(valores[l.id].recibida), estadoExterior: valores[l.id].estado as EstadoExterior }))
  const guardar = () => start(async () => {
    const errores = validarConteo(caso, conteo)
    if (errores.length) { setAviso({ tipo: 'error', texto: errores[0] }); return }
    const r = await registrarConteoAccion(caso.id, conteo)
    if (r.ok) { setAviso({ tipo: 'ok', texto: 'Conteo registrado. Ahora lo verifica otra persona.' }); router.refresh() } else setAviso({ tipo: 'error', texto: r.mensaje })
  })
  return (
    <section className="space-y-3" aria-labelledby="titulo-conteo" data-testid="form-conteo">
      <h2 id="titulo-conteo" className="font-heading text-lg font-semibold uppercase tracking-wide text-gray-900">Conteo de {caso.numero}</h2>
      <p className="text-sm text-gray-600">Cuenta cada línea en el Área de Devoluciones: producto, lote, vencimiento, cantidad y estado exterior.</p>
      <ul className="space-y-3">
        {lineas.map((l) => (
          <li key={l.id} className="space-y-2 rounded-lg border border-gray-200 bg-white p-3" data-testid="linea-conteo">
            <p className="text-sm font-medium text-gray-900">{l.productoCodigo} · {l.producto}</p>
            <p className="text-xs text-gray-600">Lote {l.lote}{l.vence ? ` · vence ${fechaCorta(l.vence)}` : ''} · se esperan {l.aDevolver}</p>
            <div className="grid gap-2 sm:grid-cols-2">
              <div>
                <label htmlFor={`recibida-${l.id}`} className="etiqueta">Recibido</label>
                <input id={`recibida-${l.id}`} type="number" inputMode="numeric" min={0} step={1} className="campo tabular" value={valores[l.id]?.recibida ?? ''}
                  onChange={(e) => setValores((v) => ({ ...v, [l.id]: { ...v[l.id], recibida: e.target.value } }))} data-testid="cantidad-recibida" />
              </div>
              <div>
                <label htmlFor={`exterior-${l.id}`} className="etiqueta">Estado exterior</label>
                <select id={`exterior-${l.id}`} className="campo" value={valores[l.id]?.estado ?? ''} onChange={(e) => setValores((v) => ({ ...v, [l.id]: { ...v[l.id], estado: e.target.value as EstadoExterior } }))} data-testid="estado-exterior">
                  <option value="">Elige</option>
                  {ESTADOS.map((x) => <option key={x} value={x}>{ETIQUETA_ESTADO_EXTERIOR[x]}</option>)}
                </select>
              </div>
            </div>
          </li>
        ))}
      </ul>
      <MensajeAviso aviso={aviso} />
      <button type="button" className="btn-primary" disabled={pend} onClick={guardar} data-testid="guardar-conteo">{pend ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ClipboardCheck className="h-4 w-4" aria-hidden />}Registrar el conteo</button>
    </section>
  )
}

/** La segunda persona verifica el conteo (no quien contó). Al verificar se avisa a Facturación en la bandeja interna. */
export function PanelVerificar({ caso, puedeVerificar }: { caso: Pick<CasoDevolucion, 'id' | 'numero' | 'lineas' | 'conteo'>; puedeVerificar: boolean }) {
  const router = useRouter()
  const [pend, start] = useTransition()
  const [aviso, setAviso] = useState<Aviso>(null)
  const difs = diferenciasConteo(caso)
  const verificar = () => start(async () => {
    const r = await verificarConteoAccion(caso.id)
    if (r.ok) { setAviso({ tipo: 'ok', texto: 'Conteo verificado. Le llegó el aviso a Facturación.' }); router.refresh() } else setAviso({ tipo: 'error', texto: r.mensaje })
  })
  return (
    <section className="space-y-3" aria-labelledby="titulo-verificar" data-testid="panel-verificar">
      <h2 id="titulo-verificar" className="font-heading text-lg font-semibold uppercase tracking-wide text-gray-900">Verificar el conteo de {caso.numero}</h2>
      {caso.conteo && <p className="text-sm text-gray-700">Contó {caso.conteo.por.nombre} el {fechaHora(caso.conteo.en)}.</p>}
      <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
        <table className="w-full min-w-[32rem] text-left text-sm" data-testid="tabla-conteo">
          <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase tracking-wide text-gray-700">
            <tr><th scope="col" className="px-3 py-2">Producto y lote</th><th scope="col" className="px-3 py-2 text-right">Esperado</th><th scope="col" className="px-3 py-2 text-right">Recibido</th><th scope="col" className="px-3 py-2">Exterior</th></tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {caso.lineas.filter((l) => l.aDevolver > 0).map((l) => (
              <tr key={l.id}>
                <td className="px-3 py-2">{l.producto}<span className="block text-xs text-gray-600">Lote {l.lote}</span></td>
                <td className="px-3 py-2 text-right tabular">{l.aDevolver}</td>
                <td className={`px-3 py-2 text-right tabular ${l.recibida !== l.aDevolver ? 'font-semibold text-amber-900' : ''}`}>{l.recibida ?? '—'}{l.recibida !== l.aDevolver && <span className="sr-only"> (diferencia)</span>}</td>
                <td className="px-3 py-2">{l.estadoExterior ? ETIQUETA_ESTADO_EXTERIOR[l.estadoExterior] : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {difs.length > 0 && <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950" data-testid="hay-diferencias">Hay {difs.length === 1 ? 'una diferencia' : `${difs.length} diferencias`} contra lo esperado: la nota de crédito sale por lo recibido.</p>}
      {puedeVerificar
        ? <button type="button" className="btn-primary" disabled={pend} onClick={verificar} data-testid="verificar-conteo">{pend ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <BadgeCheck className="h-4 w-4" aria-hidden />}Verificar el conteo</button>
        : <p className="rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-800" data-testid="no-puedes-verificar">Tú hiciste este conteo: lo verifica otra persona.</p>}
      <MensajeAviso aviso={aviso} />
    </section>
  )
}

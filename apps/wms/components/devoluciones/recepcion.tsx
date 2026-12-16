'use client'

import { useRouter } from 'next/navigation'
import { useState, useTransition } from 'react'
import { BadgeCheck, CheckCircle2, ClipboardCheck, Loader2, PackageCheck, PackageX, TriangleAlert, UserCheck } from 'lucide-react'
import { registrarConteoAccion, verificarConteoAccion } from '@/app/acciones-devoluciones'
import { ETIQUETA_ESTADO_EXTERIOR, diferenciasConteo, validarConteo, type CasoDevolucion, type EstadoExterior } from '@/domain/devoluciones'
import { MensajeAviso, fechaCorta, fechaHora, type Aviso } from './comunes'

const ESTADOS: EstadoExterior[] = ['BUEN_ESTADO', 'EMPAQUE_DANADO', 'PRODUCTO_DANADO']

const ICONO_EXTERIOR: Record<EstadoExterior, typeof PackageCheck> = { BUEN_ESTADO: PackageCheck, EMPAQUE_DANADO: PackageX, PRODUCTO_DANADO: TriangleAlert }

/** Conteo en el Área de Devoluciones (nunca en Recepción): por línea, la cantidad recibida y el estado exterior. */
export function FormConteo({ caso }: { caso: Pick<CasoDevolucion, 'id' | 'numero' | 'lineas'> }) {
  const router = useRouter()
  const [pend, start] = useTransition()
  const lineas = caso.lineas.filter((l) => l.aDevolver > 0)
  const [valores, setValores] = useState<Record<string, { recibida: string; estado: EstadoExterior | '' }>>(() => Object.fromEntries(lineas.map((l) => [l.id, { recibida: '', estado: '' }])))
  const [aviso, setAviso] = useState<Aviso>(null)
  const poner = (id: string, cambio: Partial<{ recibida: string; estado: EstadoExterior | '' }>) => setValores((v) => ({ ...v, [id]: { ...v[id], ...cambio } }))
  const conteo = lineas.filter((l) => valores[l.id]?.recibida !== '').map((l) => ({ lineaId: l.id, recibida: Number(valores[l.id].recibida), estadoExterior: valores[l.id].estado as EstadoExterior }))
  const listas = lineas.filter((l) => valores[l.id]?.recibida !== '' && valores[l.id]?.estado).length
  const guardar = () => start(async () => {
    const errores = validarConteo(caso, conteo)
    if (errores.length) { setAviso({ tipo: 'error', texto: errores[0] }); return }
    const r = await registrarConteoAccion(caso.id, conteo)
    if (r.ok) { setAviso({ tipo: 'ok', texto: 'Conteo registrado. Ahora lo verifica otra persona.' }); router.refresh() } else setAviso({ tipo: 'error', texto: r.mensaje })
  })
  return (
    <section className="space-y-3" aria-labelledby="titulo-conteo" data-testid="form-conteo">
      <div>
        <h2 id="titulo-conteo" className="font-heading text-lg font-semibold uppercase tracking-wide text-gray-900">Conteo de {caso.numero}</h2>
        <p className="text-sm text-gray-600">Cuenta cada línea: producto, lote, vencimiento, cantidad y estado exterior.</p>
      </div>
      <ul className="space-y-3">
        {lineas.map((l, i) => {
          const v = valores[l.id] ?? { recibida: '', estado: '' }
          const n = v.recibida === '' ? null : Number(v.recibida)
          const dif = n === null || !Number.isFinite(n) ? null : n - l.aDevolver
          return (
            <li key={l.id} className="space-y-3 rounded-lg border border-gray-200 bg-white p-3" data-testid="linea-conteo">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-gray-900"><span className="tabular text-gray-600">{i + 1}.</span> {l.productoCodigo} · {l.producto}</p>
                  <p className="text-xs text-gray-600">Lote <span className="tabular">{l.lote}</span>{l.vence ? <> · vence <span className="tabular">{fechaCorta(l.vence)}</span></> : ''} · se esperan <span className="tabular font-semibold text-gray-900">{l.aDevolver}</span></p>
                </div>
                {v.recibida !== '' && v.estado && <span className="inline-flex items-center gap-1 text-xs font-medium text-green-800" data-testid="linea-lista"><CheckCircle2 className="h-3.5 w-3.5" aria-hidden />Lista</span>}
              </div>
              <div className="grid gap-3 sm:grid-cols-[minmax(0,13rem)_minmax(0,1fr)]">
                <div>
                  <label htmlFor={`recibida-${l.id}`} className="etiqueta">Recibido</label>
                  <div className="flex gap-2">
                    <input id={`recibida-${l.id}`} type="number" inputMode="numeric" min={0} step={1} className="campo tabular" value={v.recibida}
                      onChange={(e) => poner(l.id, { recibida: e.target.value })} aria-describedby={`dif-${l.id}`} data-testid="cantidad-recibida" />
                    <button type="button" className="btn-secondary shrink-0 whitespace-nowrap px-3" onClick={() => poner(l.id, { recibida: String(l.aDevolver) })} aria-label={`Llegó completo: ${l.aDevolver}`} data-testid="llego-completo">= {l.aDevolver}</button>
                  </div>
                  <p id={`dif-${l.id}`} className={`mt-1 flex items-center gap-1 text-xs ${dif ? 'font-medium text-amber-900' : 'text-gray-600'}`} data-testid="diferencia-linea">
                    {dif === null ? 'Escribe lo que llegó, o «=» si llegó completo.' : dif === 0 ? <><CheckCircle2 className="h-3.5 w-3.5 text-green-700" aria-hidden />Coincide con lo esperado.</>
                      : <><TriangleAlert className="h-3.5 w-3.5" aria-hidden />{dif < 0 ? `Faltan ${-dif}` : `Sobran ${dif}`}: la nota sale por lo recibido.</>}
                  </p>
                </div>
                <fieldset data-testid="estado-exterior">
                  <legend className="etiqueta">Estado exterior</legend>
                  <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-3">
                    {ESTADOS.map((x) => {
                      const Icono = ICONO_EXTERIOR[x]
                      const sel = v.estado === x
                      return (
                        <label key={x} className={`flex min-h-12 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border px-2 text-center text-sm transition-colors has-[:focus-visible]:shadow-[0_0_0_3px_rgb(74_188_194_/_0.45)] ${sel
                          ? (x === 'BUEN_ESTADO' ? 'border-green-400 bg-green-50 font-medium text-green-900' : 'border-amber-400 bg-amber-50 font-medium text-amber-900')
                          : 'border-gray-200 bg-white text-gray-800 hover:bg-gray-50'}`} data-testid={`exterior-${x}`}>
                          <input type="radio" name={`exterior-${l.id}`} value={x} checked={sel} onChange={() => poner(l.id, { estado: x })} className="sr-only" />
                          <Icono className="h-4 w-4 shrink-0" aria-hidden />{ETIQUETA_ESTADO_EXTERIOR[x]}
                        </label>
                      )
                    })}
                  </div>
                </fieldset>
              </div>
            </li>
          )
        })}
      </ul>
      <MensajeAviso aviso={aviso} />
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className="btn-primary" disabled={pend} onClick={guardar} data-testid="guardar-conteo">{pend ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <ClipboardCheck className="h-4 w-4" aria-hidden />}Registrar el conteo</button>
        <p className="text-sm text-gray-600" aria-live="polite" data-testid="progreso-conteo"><span className="tabular font-semibold text-gray-900">{listas}</span> de <span className="tabular">{lineas.length}</span> {lineas.length === 1 ? 'línea lista' : 'líneas listas'}</p>
      </div>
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
                <td className={`px-3 py-2 text-right tabular ${l.recibida !== l.aDevolver ? 'font-semibold text-amber-900' : ''}`}>{l.recibida !== l.aDevolver && <TriangleAlert className="mr-1 inline h-3.5 w-3.5 align-[-2px]" aria-hidden />}{l.recibida ?? '—'}{l.recibida !== l.aDevolver && <span className="sr-only"> (diferencia)</span>}</td>
                <td className="px-3 py-2">{l.estadoExterior ? ETIQUETA_ESTADO_EXTERIOR[l.estadoExterior] : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {difs.length > 0 && <p className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950" data-testid="hay-diferencias"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />Hay {difs.length === 1 ? 'una diferencia' : `${difs.length} diferencias`} contra lo esperado: la nota de crédito sale por lo recibido.</p>}
      {puedeVerificar
        ? <button type="button" className="btn-primary" disabled={pend} onClick={verificar} data-testid="verificar-conteo">{pend ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <BadgeCheck className="h-4 w-4" aria-hidden />}Verificar el conteo</button>
        : <p className="flex items-start gap-2 rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-sm text-gray-800" data-testid="no-puedes-verificar"><UserCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />Tú hiciste este conteo: lo verifica otra persona.</p>}
      <MensajeAviso aviso={aviso} />
    </section>
  )
}

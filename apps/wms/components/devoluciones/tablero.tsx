'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import { ArrowRight, BadgeCheck, CircleDashed, ClipboardCheck, FileWarning, FlaskConical, Lock, PackageSearch, Receipt, Repeat2, Search, Truck, XCircle } from 'lucide-react'
import { filtrarCasos, notaDemorada, totalADevolver, type CasoDevolucion } from '@/domain/devoluciones'
import {
  ETIQUETA_ETAPA, ETIQUETA_RAZON, FILTROS_ETAPA, ahoraDelCaso, enFiltro, etapaDeCaso, etiquetaTipo, ordenarCasos,
  type AvisadaPorConductor, type Etapa, type FiltroEtapa,
} from '@/domain/devoluciones-flujo'
import type { Rol } from '@/domain/tipos'
import { ChipEjemplo, ChipFuera72h, ChipNotaDemorada, Vacio, fechaCorta, fechaHora } from './comunes'

const ESTILO_ETAPA: Record<Etapa, { clase: string; Icono: typeof Lock }> = {
  POR_APROBAR: { clase: 'border-amber-300 bg-amber-50 text-amber-900', Icono: CircleDashed },
  FALTA_DOCUMENTO: { clase: 'border-red-300 bg-red-50 text-red-900', Icono: FileWarning },
  POR_LLEGAR: { clase: 'border-teal-300 bg-teal-50 text-teal-900', Icono: Truck },
  POR_CONTAR: { clase: 'border-sky-300 bg-sky-50 text-sky-900', Icono: ClipboardCheck },
  NOTA_POR_EMITIR: { clase: 'border-violet-300 bg-violet-50 text-violet-900', Icono: Receipt },
  REEMPLAZO_POR_ENTREGAR: { clase: 'border-violet-300 bg-violet-50 text-violet-900', Icono: Repeat2 },
  EN_CALIDAD: { clase: 'border-green-300 bg-green-50 text-green-900', Icono: FlaskConical },
  CERRADO: { clase: 'border-gray-300 bg-white text-gray-700', Icono: Lock },
  RECHAZADO: { clase: 'border-gray-300 bg-gray-50 text-gray-700', Icono: XCircle },
}

/** Etapa del caso: texto + ícono (nunca solo color). */
export function ChipEtapa({ etapa }: { etapa: Etapa }) {
  const { clase, Icono } = ESTILO_ETAPA[etapa]
  return (
    <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium ${clase}`} data-testid="etapa-caso" data-etapa={etapa}>
      <Icono className="h-3.5 w-3.5" aria-hidden />{ETIQUETA_ETAPA[etapa]}
    </span>
  )
}

/** Lo que el conductor dejó en Mis rutas y todavía no tiene su devolución: cada una se registra con un toque. */
export function AvisadasPorConductor({ avisadas, puedeRegistrar }: { avisadas: AvisadaPorConductor[]; puedeRegistrar: boolean }) {
  if (!avisadas.length) return null
  return (
    <section aria-labelledby="titulo-avisadas" className="rounded-lg border-2 border-amber-300 bg-amber-50/60 p-4" data-testid="avisadas-conductor">
      <h2 id="titulo-avisadas" className="flex items-center gap-2 font-heading text-lg font-semibold uppercase tracking-wide text-amber-950">
        <Truck className="h-5 w-5" aria-hidden />Avisadas por el conductor <span className="font-body text-sm font-normal normal-case tracking-normal text-amber-900">(falta registrarlas: {avisadas.length})</span>
      </h2>
      <ul className="mt-3 divide-y divide-amber-200 rounded-md border border-amber-200 bg-white">
        {avisadas.map((a) => {
          const q = new URLSearchParams({ tipo: 'CAMION', razon: a.evento, salida: a.salidaId, ...(a.salidaNumero ? { q: a.salidaNumero } : {}) })
          return (
            <li key={a.paradaId} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-3" data-testid="avisada">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-gray-900">{a.cliente}</p>
                <p className="text-sm text-gray-700">{ETIQUETA_RAZON[a.evento]}{a.motivo ? `: ${a.motivo}` : ''}</p>
                <p className="text-xs text-gray-600">{[a.salidaNumero, a.pedidoNumero && `Pedido ${a.pedidoNumero}`, `Ruta ${a.ruta}`, a.conductor, fechaHora(a.hora)].filter(Boolean).join(' · ')}</p>
              </div>
              {puedeRegistrar && <Link href={`/devoluciones/nuevo?${q.toString()}`} className="btn-primary" data-testid="registrar-avisada">Registrar<ArrowRight className="h-4 w-4" aria-hidden /></Link>}
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** La lista de devoluciones: etapas como filtro, lo urgente arriba y, por caso, su etapa y qué sigue. */
export function TableroDevoluciones({ casos, roles, actorId, hoy, diasAlertaNc = 2 }: { casos: CasoDevolucion[]; roles: Rol[]; actorId: string; hoy?: string; diasAlertaNc?: number }) {
  const [filtro, setFiltro] = useState<FiltroEtapa>('TODAS')
  const [q, setQ] = useState('')
  const ordenados = useMemo(() => ordenarCasos(casos), [casos])
  const filas = useMemo(() => filtrarCasos(ordenados, { buscarPor: 'TODO', q, estado: '' }).filter((c) => enFiltro(c, filtro)), [ordenados, q, filtro])
  const cuenta = (f: FiltroEtapa) => casos.filter((c) => enFiltro(c, f)).length

  return (
    <div className="space-y-3" data-testid="tablero-devoluciones">
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Etapa">
        {FILTROS_ETAPA.map((f) => (
          <button key={f.id} type="button" onClick={() => setFiltro(f.id)} aria-pressed={filtro === f.id} data-testid={`filtro-${f.id}`}
            className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-medium ${filtro === f.id ? 'border-logisalud-green bg-logisalud-green text-white' : 'border-gray-300 bg-white text-gray-900 hover:bg-gray-50'}`}>
            {f.etiqueta}<span className="tabular">{cuenta(f.id)}</span>
          </button>
        ))}
      </div>
      <div className="relative sm:max-w-md">
        <label htmlFor="q-devoluciones" className="sr-only">Buscar devolución</label>
        <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-500" aria-hidden />
        <input id="q-devoluciones" type="search" className="campo pl-10" placeholder="DEV, cliente, pedido, guía o factura" value={q} onChange={(e) => setQ(e.target.value)} data-testid="buscar-devoluciones" />
      </div>

      {casos.length === 0 ? (
        <Vacio testid="sin-devoluciones">Todavía no hay devoluciones. Registra la primera con «Registrar devolución».</Vacio>
      ) : filas.length === 0 ? (
        <Vacio testid="sin-devoluciones-filtro">Nada en esta etapa{q.trim() ? ' con esa búsqueda' : ''}. Prueba «Todas».</Vacio>
      ) : (
        <ul className="divide-y divide-gray-200 overflow-hidden rounded-lg border border-gray-200 bg-white" data-testid="lista-devoluciones">
          {filas.map((c) => {
            const etapa = etapaDeCaso(c)
            const sig = ahoraDelCaso(c, roles, actorId)
            const cerrado = etapa === 'CERRADO' || etapa === 'RECHAZADO'
            return (
              <li key={c.id} data-testid="fila-devolucion" data-caso={c.numero}>
                <Link href={`/devoluciones/${c.id}`} className="grid gap-x-4 gap-y-1 px-4 py-3 hover:bg-gray-50 md:grid-cols-[12rem_1fr_16rem_auto] md:items-center">
                  <div>
                    <p className="font-mono text-sm font-semibold text-gray-900">{c.numero}</p>
                    <p className="text-xs text-gray-600">{fechaCorta(c.creadoEn)}</p>
                  </div>
                  <div className="min-w-0">
                    <p className="truncate font-medium text-gray-900">{c.cliente.nombre}</p>
                    <p className="text-sm text-gray-700">{etiquetaTipo(c)} · {totalADevolver(c)} u.{c.pedidoNumero ? ` · Pedido ${c.pedidoNumero}` : ''}</p>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {c.ejemplo && <ChipEjemplo />}
                      {c.evaluacion?.fuera72h && etapa === 'POR_APROBAR' && <ChipFuera72h />}
                      {hoy && notaDemorada(c, hoy, { diasAlertaNc }) && <ChipNotaDemorada />}
                      {c.reprogramar && <span className="inline-flex items-center gap-1 rounded-full border border-gray-300 bg-gray-50 px-2 py-0.5 text-xs font-medium text-gray-800"><PackageSearch className="h-3.5 w-3.5" aria-hidden />Lo quiere otro día</span>}
                    </div>
                  </div>
                  <div className="md:justify-self-start"><ChipEtapa etapa={etapa} /></div>
                  <p className={`flex items-center gap-1 text-sm ${cerrado ? 'text-gray-600' : sig.puedeYo ? 'font-medium text-gray-900' : 'text-gray-700'}`} data-testid="que-sigue">
                    {cerrado ? <><BadgeCheck className="h-4 w-4" aria-hidden />{etapa === 'CERRADO' ? 'Terminado' : 'No procede'}</>
                      : <>{sig.puedeYo ? <ArrowRight className="h-4 w-4 text-logisalud-green" aria-hidden /> : null}{sig.puedeYo ? `Te toca: ${sig.titulo}` : `${sig.titulo} · ${sig.quien}`}</>}
                  </p>
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}

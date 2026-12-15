'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import { FileSearch, Search, Undo2 } from 'lucide-react'
import {
  ESTADOS_CASO, ETIQUETA_BUSCAR_POR, ETIQUETA_ESTADO_CASO, ETIQUETA_ORIGEN, filtrarCasos, notaDemorada, siguienteDelCaso, totalADevolver,
  type BuscarPor, type CasoDevolucion, type EstadoCaso,
} from '@/domain/devoluciones'
import type { Rol } from '@/domain/tipos'
import { ChipEjemplo, ChipEstadoCaso, ChipFuera72h, ChipNotaDemorada, Vacio, fechaCorta } from './comunes'

const OPCIONES_BUSCAR: BuscarPor[] = ['TODO', 'CASO', 'CLIENTE', 'PEDIDO', 'GUIA', 'FACTURA', 'ORDEN']

/** La tabla de casos de devolución con búsqueda por número, cliente, pedido o guía y filtro por estado. */
export function ListaCasos({ casos, roles, actorId, hoy, diasAlertaNc = 2 }: { casos: CasoDevolucion[]; roles: Rol[]; actorId: string; hoy?: string; diasAlertaNc?: number }) {
  const demorada = (c: CasoDevolucion) => !!hoy && notaDemorada(c, hoy, { diasAlertaNc })
  const [buscarPor, setBuscarPor] = useState<BuscarPor>('TODO')
  const [q, setQ] = useState('')
  const [estado, setEstado] = useState<EstadoCaso | ''>('')
  const filas = useMemo(() => filtrarCasos(casos, { buscarPor, q, estado }), [casos, buscarPor, q, estado])
  const conFiltros = !!(q.trim() || estado)
  const bajaPendiente = (c: CasoDevolucion) => c.tareas.some((t) => t.tipo === 'BAJA_GUIA' && !t.cerradaEn)

  return (
    <div className="space-y-3" data-testid="lista-casos">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-48">
          <label htmlFor="buscar-por" className="etiqueta">Buscar por</label>
          <select id="buscar-por" className="campo" value={buscarPor} onChange={(e) => setBuscarPor(e.target.value as BuscarPor)} data-testid="buscar-por">
            {OPCIONES_BUSCAR.map((o) => <option key={o} value={o}>{ETIQUETA_BUSCAR_POR[o]}</option>)}
          </select>
        </div>
        <div className="w-full sm:max-w-md sm:flex-1">
          <label htmlFor="q-casos" className="etiqueta">Buscar</label>
          <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-500" aria-hidden />
            <input id="q-casos" type="search" className="campo pl-10" placeholder="N.° de caso, cliente, pedido o guía" value={q} onChange={(e) => setQ(e.target.value)} data-testid="buscar-casos" /></div>
        </div>
        <div className="w-full sm:w-56">
          <label htmlFor="estado-casos" className="etiqueta">Estado</label>
          <select id="estado-casos" className="campo" value={estado} onChange={(e) => setEstado(e.target.value as EstadoCaso | '')} data-testid="filtro-estado">
            <option value="">Todos</option>
            {ESTADOS_CASO.map((x) => <option key={x} value={x}>{ETIQUETA_ESTADO_CASO[x]}</option>)}
          </select>
        </div>
        {conFiltros && <button type="button" className="btn-secondary" onClick={() => { setQ(''); setEstado('') }} data-testid="quitar-filtros">Quitar filtros</button>}
      </div>

      {casos.length === 0 ? (
        <Vacio testid="casos-vacio"><Undo2 className="mx-auto mb-2 h-8 w-8 text-gray-400" aria-hidden />Todavía no hay casos de devolución. Se abren desde «Nuevo caso» o «Rechazo en la entrega».</Vacio>
      ) : filas.length === 0 ? (
        <Vacio testid="casos-sin-coincidencias"><FileSearch className="mx-auto mb-2 h-8 w-8 text-gray-400" aria-hidden />Ningún caso coincide con lo que buscas.</Vacio>
      ) : (
        <>
          <p className="text-sm text-gray-600" data-testid="conteo-casos">{filas.length === 1 ? '1 caso' : `${filas.length} casos`}</p>
          <div className="hidden overflow-x-auto rounded-lg border border-gray-200 bg-white md:block">
            <table className="w-full min-w-[60rem] text-left text-sm" data-testid="tabla-casos">
              <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase tracking-wide text-gray-700">
                <tr>
                  <th scope="col" className="px-3 py-2">Caso</th><th scope="col" className="px-3 py-2">Fecha</th><th scope="col" className="px-3 py-2">Cliente</th>
                  <th scope="col" className="px-3 py-2">Pedido / Guía</th><th scope="col" className="px-3 py-2 text-right">Unid.</th><th scope="col" className="px-3 py-2">Estado</th><th scope="col" className="px-3 py-2">Qué sigue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filas.map((c) => {
                  const sig = siguienteDelCaso(c, roles, actorId)
                  return (
                    <tr key={c.id} data-testid="fila-caso">
                      <td className="px-3 py-2"><Link href={`/devoluciones/${c.id}`} className="font-medium tabular text-gray-900 underline-offset-2 hover:underline">{c.numero}</Link>
                        <span className="block text-xs text-gray-600">{ETIQUETA_ORIGEN[c.origen]}</span></td>
                      <td className="px-3 py-2 tabular">{fechaCorta(c.creadoEn)}</td>
                      <td className="px-3 py-2 text-gray-900">{c.cliente.nombre}<span className="block text-xs tabular text-gray-600">RUC {c.cliente.ruc}</span></td>
                      <td className="px-3 py-2 tabular">{c.pedidoNumero ?? '—'}<span className="block text-xs text-gray-600">{c.guia ?? 'Sin guía'}</span></td>
                      <td className="px-3 py-2 text-right tabular">{totalADevolver(c)}</td>
                      <td className="px-3 py-2"><div className="flex flex-wrap gap-1"><ChipEstadoCaso estado={c.estado} />{c.evaluacion?.fuera72h && <ChipFuera72h horas={c.evaluacion.parametros.horasPlazo} />}{c.ejemplo && <ChipEjemplo />}{demorada(c) && <ChipNotaDemorada />}</div></td>
                      <td className="px-3 py-2 text-gray-800">{sig.titulo}{bajaPendiente(c) && sig.accion !== 'BAJA_GUIA' && <span className="block text-xs text-amber-900">Falta dar de baja la guía</span>}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
          <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white md:hidden" data-testid="casos-telefono">
            {filas.map((c) => (
              <li key={c.id}>
                <Link href={`/devoluciones/${c.id}`} className="block space-y-1 px-3 py-3 active:bg-gray-50">
                  <p className="flex justify-between gap-2 text-sm"><span className="font-medium tabular text-gray-900">{c.numero}</span><span className="tabular text-gray-600">{fechaCorta(c.creadoEn)}</span></p>
                  <p className="text-sm text-gray-900">{c.cliente.nombre}</p>
                  <p className="text-xs text-gray-600">{ETIQUETA_ORIGEN[c.origen]} · {c.pedidoNumero ?? 'sin pedido'} · {c.guia ?? 'sin guía'}</p>
                  <div className="flex flex-wrap gap-1"><ChipEstadoCaso estado={c.estado} />{c.evaluacion?.fuera72h && <ChipFuera72h horas={c.evaluacion.parametros.horasPlazo} />}{c.ejemplo && <ChipEjemplo />}{demorada(c) && <ChipNotaDemorada />}</div>
                  <p className="text-xs font-medium text-gray-800">Sigue: {siguienteDelCaso(c, roles, actorId).titulo}</p>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

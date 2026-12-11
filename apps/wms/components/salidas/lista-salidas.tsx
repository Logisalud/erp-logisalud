'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import { ChevronRight, FileClock, Search } from 'lucide-react'
import { filtrarSalidas, type SalidaResumen } from '@/domain/despacho'
import { ESTADOS_ORDEN, ETIQUETA_ESTADO_ORDEN, type EstadoOrden } from '@/domain/estado-orden'
import { ChipEstadoOrden } from './chip-estado-orden'
import { LeyendaEstadosOrden } from './leyenda-estados-orden'
import { avanceDeSalida } from '@/domain/pasos'
import { EtiquetasOrigen } from './etiquetas-origen'
import { SalidasSinCoincidencias, SalidasVacio } from './salidas-vacio'

const extrasDe = (s: SalidaResumen) => ({ vendedor: s.vendedor, sinPedido: s.sinPedido, devolucion: s.devolucion, devolucionHref: s.devolucionHref, tipo: s.tipo, destruccion: s.motivo === 'DESTRUCCION', sinRuta: s.tipo === 'CLIENTE' ? undefined : !s.rutaNumero, porRuta: s.origen === 'MANUAL' && s.tipo !== 'CLIENTE' })

/** «Qué sigue y quién lo hace» de una orden (la misma frase en la columna propia y, en pantallas medianas, debajo de la etapa). */
function Siguiente({ s }: { s: SalidaResumen }) {
  const x = avanceDeSalida(s.etapa, s.id, extrasDe(s)).siguiente
  return <><span className="block text-gray-900 first-letter:uppercase">{x.texto}</span><span className="block text-gray-600">{x.fin ? '' : `Lo hace: ${x.responsable.etiqueta}`}</span></>
}

/** La pre-guía reservada: ya se puede facturar con ese número; falta la ruta y enviarla a SUNAT. */
function PreGuiaCelda({ n }: { n: string }) {
  return <span className="block" data-testid="pre-guia-lista"><span className="tabular text-gray-900">{n}</span><span className="block text-xs text-amber-900">Pre-guía · falta enviar a SUNAT</span></span>
}

export function ListaSalidas({ salidas, verCambios, puedeTraer = false, puedeCrear = false }: { salidas: SalidaResumen[]; verCambios: boolean; puedeTraer?: boolean; puedeCrear?: boolean }) {
  const [q, setQ] = useState('')
  const [estado, setEstado] = useState<'' | EstadoOrden>('')
  const [soloPreGuia, setSoloPreGuia] = useState(false)
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const porEnviar = useMemo(() => salidas.filter((s) => s.preGuia && !s.guia).length, [salidas])
  const vistas = useMemo(() => filtrarSalidas(salidas, { q, estado, soloPreGuia, desde, hasta }), [salidas, q, estado, soloPreGuia, desde, hasta])
  return (
    <div className="space-y-4" data-testid="lista-salidas">
      <div className="flex flex-wrap items-end gap-3 rounded-lg border border-gray-200 bg-white p-4">
        <div className="min-w-0 flex-1 basis-64">
          <label htmlFor="q-salidas" className="etiqueta">Buscar</label>
          <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-500" aria-hidden />
            <input id="q-salidas" type="search" className="campo pl-10" placeholder="N.º de orden, n.º de guía, pedido, cliente o ruta" value={q} onChange={(e) => setQ(e.target.value)} data-testid="buscar-salidas" /></div>
        </div>
        <div>
          <label htmlFor="etapa-salidas" className="etiqueta">Estado</label>
          <select id="etapa-salidas" className="campo" value={estado} onChange={(e) => setEstado(e.target.value as '' | EstadoOrden)} data-testid="filtro-estado">
            <option value="">Todos</option>
            {ESTADOS_ORDEN.map((x) => <option key={x} value={x}>{ETIQUETA_ESTADO_ORDEN[x]}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="desde-salidas" className="etiqueta">Creada desde</label>
          <input id="desde-salidas" type="date" className="campo" value={desde} max={hasta || undefined} onChange={(e) => setDesde(e.target.value)} data-testid="filtro-desde" />
        </div>
        <div>
          <label htmlFor="hasta-salidas" className="etiqueta">Creada hasta</label>
          <input id="hasta-salidas" type="date" className="campo" value={hasta} min={desde || undefined} onChange={(e) => setHasta(e.target.value)} data-testid="filtro-hasta" />
        </div>
        {(porEnviar > 0 || soloPreGuia) && <button type="button" className={soloPreGuia ? 'btn-primary' : 'btn-secondary'} aria-pressed={soloPreGuia} onClick={() => setSoloPreGuia((v) => !v)} data-testid="filtro-pre-guia"><FileClock className="h-5 w-5" aria-hidden />Pre-guías por enviar ({porEnviar})</button>}
        {verCambios && <Link href="/salidas/cambios-fefo" className="btn-secondary" data-testid="ir-cambios-fefo">Cambios fuera de FEFO</Link>}
      </div>

      {vistas.length === 0 ? (
        salidas.length === 0
          ? <SalidasVacio puedeTraer={puedeTraer} puedeCrear={puedeCrear} />
          : <SalidasSinCoincidencias alQuitar={() => { setQ(''); setEstado(''); setSoloPreGuia(false); setDesde(''); setHasta('') }} />
      ) : (
        <>
          <div className="relative hidden overflow-x-auto rounded-lg border border-gray-200 bg-white md:block">
            <table className="w-full text-[13px] xl:text-sm" data-testid="tabla-salidas">
              <caption className="sr-only">Órdenes de salida</caption>
              <thead className="border-b border-gray-200 bg-gray-50 text-left text-gray-700"><tr>
                <th scope="col" className="px-3 py-2 font-medium">Salida</th><th scope="col" className="px-3 py-2 font-medium">Pedido</th><th scope="col" className="px-3 py-2 font-medium">Cliente</th>
                <th scope="col" className="hidden px-3 py-2 font-medium xl:table-cell">Ruta</th><th scope="col" className="px-3 py-2 font-medium">Guía</th><th scope="col" className="hidden px-3 py-2 text-right font-medium 2xl:table-cell">Líneas</th><th scope="col" className="px-3 py-2 text-right font-medium">Unidades</th>
                <th scope="col" className="px-3 py-2 font-medium">Estado y qué sigue</th><th scope="col" className="hidden px-3 py-2 font-medium 2xl:table-cell">Qué sigue y quién lo hace</th><th scope="col" className="px-3 py-2"><span className="sr-only">Abrir</span></th>
              </tr></thead>
              <tbody className="divide-y divide-gray-100">
                {vistas.map((s) => (
                  <tr key={s.id} className="hover:bg-gray-50" data-testid="fila-salida">
                    <td className="px-3 py-3"><Link href={`/salidas/${s.id}`} className="tabular font-heading text-sm font-semibold tracking-wide text-green-800 underline">{s.numero}</Link><span className="mt-1 block"><EtiquetasOrigen datos={s} conTipo /></span></td>
                    <td className="tabular px-3 py-3 text-gray-900">{s.pedidoNumero ?? '—'}</td>
                    <td className="px-3 py-3 text-gray-800">{s.cliente ?? '—'}</td>
                    <td className="tabular hidden px-3 py-3 text-gray-800 xl:table-cell">{s.rutaNumero ?? <span className="text-gray-500">Sin ruta</span>}</td>
                    <td className="tabular px-3 py-3 text-gray-800">{s.guia ?? (s.preGuia ? <PreGuiaCelda n={s.preGuia} /> : <span className="text-gray-500">—</span>)}{!!s.documentosFaltantes && <span className="ml-2 text-xs text-amber-900">{s.documentosFaltantes} {s.documentosFaltantes === 1 ? 'documento falta' : 'documentos faltan'}</span>}</td>
                    <td className="tabular hidden px-3 py-3 text-right 2xl:table-cell">{s.lineas}</td>
                    <td className="tabular px-3 py-3 text-right">{s.unidades.toLocaleString('es-PE')} u</td>
                    <td className="px-3 py-3"><ChipEstadoOrden s={s} /><div className="mt-2 max-w-[17rem] text-xs text-gray-800 2xl:hidden" data-testid="siguiente-salida"><Siguiente s={s} /></div></td>
                    <td className="hidden max-w-[18rem] px-3 py-3 text-xs text-gray-800 2xl:table-cell" data-testid="siguiente-salida"><Siguiente s={s} /></td>
                    <td className="px-3 py-3 text-right"><Link href={`/salidas/${s.id}`} className="btn-secondary btn-sm" aria-label={`Abrir ${s.numero}`}>Abrir</Link></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="divide-y divide-gray-100 overflow-hidden rounded-lg border border-gray-200 bg-white md:hidden" data-testid="lista-salidas-movil">
            {vistas.map((s) => (
              <li key={s.id}>
                <Link href={`/salidas/${s.id}`} className="flex min-h-16 items-center gap-3 px-4 py-3 active:bg-gray-50" data-testid="fila-salida-movil">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center justify-between gap-2"><span className="tabular font-heading text-sm font-semibold tracking-wide text-gray-900">{s.pedidoNumero ?? s.numero}</span><ChipEstadoOrden s={s} /></div>
                    <p className="truncate text-sm text-gray-700">{s.cliente ?? 'Sin cliente'} · {s.unidades.toLocaleString('es-PE')} u</p>
                    <EtiquetasOrigen datos={s} conTipo />
                    {!s.guia && s.preGuia && <PreGuiaCelda n={s.preGuia} />}
                    <p className="text-xs text-gray-600">Sigue: {avanceDeSalida(s.etapa, s.id, extrasDe(s)).siguiente.texto}</p>
                  </div>
                  <ChevronRight className="h-5 w-5 shrink-0 text-gray-400" aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
      <LeyendaEstadosOrden />
    </div>
  )
}

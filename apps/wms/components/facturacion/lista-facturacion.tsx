'use client'

import Link from 'next/link'
import { useMemo, useState } from 'react'
import { CircleAlert, FileSearch, Search } from 'lucide-react'
import { CAUSAS_NOTA_CREDITO, ETIQUETA_ESTADO_COMPROBANTE, MOTIVOS_NOTA_CREDITO, fechaCorta, notasPorCausa, type CausaNotaCredito, filtrarComprobantes, formatoSoles, type ComprobanteVista, type EstadoComprobante, type FiltroComprobantes, type PorFacturarVista, type TipoComprobante, TITULO_PENDIENTE_ANULAR } from '@/domain/facturacion'
import { TAB_ACTIVA, TAB_INACTIVA } from '../estilos-opcion'
import { ChipEstadoComprobante } from './documento-comprobante'

const VACIO: FiltroComprobantes = { estado: '', q: '', desde: '', hasta: '' }
export type Pestana = 'por-facturar' | 'facturas' | 'notas'
type Columna = 'numero' | 'emision' | 'total'
type Orden = { columna: Columna; sentido: 'asc' | 'desc' }
const clave = (c: ComprobanteVista, col: Columna): string | number => (col === 'total' ? c.totales.total : col === 'emision' ? `${c.fechaEmision}${c.creadoEn}` : c.numeroCompleto)

function Vacio({ children, testid }: { children: React.ReactNode; testid: string }) {
  return <p className="rounded-lg border border-gray-200 bg-white px-4 py-8 text-center text-gray-700" data-testid={testid}><FileSearch className="mx-auto mb-2 h-8 w-8 text-gray-400" aria-hidden />{children}</p>
}

/** 0090: por qué salen las notas de crédito (con los filtros puestos, sin las descartadas). Tocar una causa filtra la tabla. */
function NotasPorCausa({ notas, elegida, elegir }: { notas: ComprobanteVista[]; elegida: CausaNotaCredito | 'SIN' | ''; elegir: (c: CausaNotaCredito | 'SIN' | '') => void }) {
  const filas = notasPorCausa(notas)
  if (!filas.length) return null
  const max = Math.max(...filas.map((f) => f.notas))
  return (
    <section className="rounded-lg border border-gray-200 bg-white p-3" aria-labelledby="titulo-por-causa" data-testid="notas-por-causa">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
        <h3 id="titulo-por-causa" className="font-heading text-base font-semibold uppercase tracking-wide text-gray-900">¿Por qué salen las notas?</h3>
        {elegida && <button type="button" className="text-sm text-gray-700 underline underline-offset-2" onClick={() => elegir('')} data-testid="quitar-causa">Ver todas las causas</button>}
      </div>
      <ul className="space-y-1">
        {filas.map((f) => {
          const k = f.causa ?? 'SIN'
          const activa = elegida === k
          return (
            <li key={k}>
              <button type="button" aria-pressed={activa} onClick={() => elegir(activa ? '' : k)} data-testid="causa-fila" data-causa={k}
                className={`grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-md px-2 py-1.5 text-left text-sm hover:bg-gray-50 ${activa ? 'bg-teal-50 ring-1 ring-teal-300' : ''}`}>
                <span className="truncate text-gray-900">{f.nombre}</span>
                <span className="tabular text-gray-700"><span className="font-semibold text-gray-900">{f.notas}</span> · S/ −{formatoSoles(f.total)}</span>
                <span className="col-span-2 block h-1.5 rounded-full bg-gray-100" aria-hidden><span className="block h-1.5 rounded-full bg-gray-400" style={{ width: `${Math.max(4, (f.notas / max) * 100)}%` }} /></span>
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

/** 0086: el pedido se dejó fuera de la salida; la guía se anula y no se factura. Texto + ícono, no solo color. */
function PendienteAnular({ motivo }: { motivo: string }) {
  return (
    <span className="mt-1 flex items-start gap-1 text-xs font-medium text-amber-900" data-testid="pendiente-anular">
      <CircleAlert className="mt-px h-3.5 w-3.5 shrink-0" aria-hidden />
      <span>{TITULO_PENDIENTE_ANULAR}<span className="block font-normal text-gray-700">Motivo: {motivo}</span></span>
    </span>
  )
}

/** Facturación: lo que falta facturar (órdenes con pre-guía), las facturas y las notas de crédito, cada una en su tabla. */
export function ListaFacturacion({ porFacturar, comprobantes, inicial = 'por-facturar' }: { porFacturar: PorFacturarVista[]; comprobantes: ComprobanteVista[]; inicial?: Pestana }) {
  const [tab, setTab] = useState<Pestana>(inicial)
  const [q, setQ] = useState('')
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const facturas = useMemo(() => comprobantes.filter((c) => c.tipo === 'FACTURA'), [comprobantes])
  const notas = useMemo(() => comprobantes.filter((c) => c.tipo === 'NOTA_CREDITO'), [comprobantes])
  const pendientes = useMemo(() => {
    const t = q.trim().toLowerCase()
    return porFacturar.filter((o) => {
      const dia = o.fecha.slice(0, 10)
      if (desde && dia < desde) return false
      if (hasta && dia > hasta) return false
      return !t || `${o.salidaNumero} ${o.pedidoNumero ?? ''} ${o.cliente} ${o.ruc ?? ''} ${o.guia}`.toLowerCase().includes(t)
    })
  }, [porFacturar, q, desde, hasta])
  const conFiltros = !!(q.trim() || desde || hasta)

  const pestana = (id: Pestana, titulo: string, n: number) => (
    <button type="button" role="tab" aria-selected={tab === id} aria-controls={`panel-${id}`} id={`tab-${id}`} onClick={() => setTab(id)}
      className={`min-h-11 rounded-md px-4 text-sm font-medium ${tab === id ? TAB_ACTIVA : TAB_INACTIVA}`} data-testid={`tab-${id}`}>
      {titulo} <span className="tabular text-gray-600">({n})</span>
    </button>
  )

  return (
    <div className="space-y-4" data-testid="lista-facturacion">
      <div role="tablist" aria-label="Facturación" className="flex flex-wrap gap-1 border-b border-gray-200 pb-2">
        {pestana('por-facturar', 'Por facturar', porFacturar.length)}
        {pestana('facturas', 'Facturas', facturas.length)}
        {pestana('notas', 'Notas de crédito', notas.length)}
      </div>

      {tab === 'por-facturar' ? (
        <section id="panel-por-facturar" role="tabpanel" aria-labelledby="tab-por-facturar" className="space-y-3">
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-full sm:max-w-md sm:flex-1">
              <label htmlFor="q-por-facturar" className="etiqueta">Buscar</label>
              <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-500" aria-hidden />
                <input id="q-por-facturar" type="search" className="campo pl-10" placeholder="Orden, pedido, cliente, RUC o guía" value={q} onChange={(e) => setQ(e.target.value)} data-testid="buscar-por-facturar" /></div>
            </div>
            <div className="grid flex-1 grid-cols-2 gap-3 sm:flex-none">
              <div><label htmlFor="desde-por-facturar" className="etiqueta">Guía desde</label><input id="desde-por-facturar" type="date" className="campo tabular" value={desde} max={hasta || undefined} onChange={(e) => setDesde(e.target.value)} data-testid="desde-por-facturar" /></div>
              <div><label htmlFor="hasta-por-facturar" className="etiqueta">Hasta</label><input id="hasta-por-facturar" type="date" className="campo tabular" value={hasta} min={desde || undefined} onChange={(e) => setHasta(e.target.value)} data-testid="hasta-por-facturar" /></div>
            </div>
            {conFiltros && <button type="button" className="btn-secondary" onClick={() => { setQ(''); setDesde(''); setHasta('') }} data-testid="quitar-filtros-por-facturar">Quitar filtros</button>}
          </div>
          {porFacturar.length === 0 ? <Vacio testid="por-facturar-vacio">No hay órdenes por facturar. Aparecen aquí cuando almacén crea la pre-guía.</Vacio>
            : pendientes.length === 0 ? <Vacio testid="por-facturar-sin-coincidencias">Ninguna orden coincide con lo que buscas{desde || hasta ? ' en esas fechas' : ''}.</Vacio> : (
            <>
              <div className="hidden overflow-x-auto rounded-lg border border-gray-200 bg-white md:block">
                <table className="w-full min-w-[56rem] text-left text-sm" data-testid="tabla-por-facturar">
                  <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase tracking-wide text-gray-700">
                    <tr>
                      <th scope="col" className="px-3 py-2">Guía</th><th scope="col" className="px-3 py-2">Fecha</th><th scope="col" className="px-3 py-2">Orden / Pedido</th>
                      <th scope="col" className="px-3 py-2">Cliente</th><th scope="col" className="px-3 py-2 text-right">Líneas · unid.</th><th scope="col" className="px-3 py-2"><span className="sr-only">Acción</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {pendientes.map((o) => (
                      <tr key={o.salidaId} data-testid="fila-por-facturar">
                        <td className="px-3 py-2 font-medium tabular text-gray-900">{o.guia}{o.esPreGuia && <span className="block text-xs font-normal text-gray-600">pre-guía</span>}{o.pendienteAnular && <PendienteAnular motivo={o.pendienteAnular.motivo} />}</td>
                        <td className="px-3 py-2 tabular">{fechaCorta(o.fecha)}</td>
                        <td className="px-3 py-2"><Link href={`/salidas/${o.salidaId}`} className="text-gray-900 underline-offset-2 hover:underline">{o.salidaNumero}</Link>{o.pedidoNumero && <span className="block text-xs text-gray-600">{o.pedidoNumero}</span>}</td>
                        <td className="px-3 py-2 text-gray-900">{o.cliente}{o.ruc && <span className="block text-xs tabular text-gray-600">RUC {o.ruc}</span>}</td>
                        <td className="px-3 py-2 text-right tabular">{o.lineas} · {o.unidades.toLocaleString('es-PE')}</td>
                        <td className="px-3 py-2 text-right">{o.pendienteAnular
                          ? <Link href={`/salidas/${o.salidaId}`} className="font-medium text-gray-900 underline-offset-2 hover:underline" data-testid="anular-en-la-orden">Anular en la orden</Link>
                          : <Link href={`/facturacion/nueva?salida=${o.salidaId}`} className="font-medium text-green-800 underline-offset-2 hover:underline" data-testid="facturar-orden">Facturar</Link>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white md:hidden" data-testid="filas-por-facturar-telefono">
                {pendientes.map((o) => (
                  <li key={o.salidaId}>
                    <Link href={o.pendienteAnular ? `/salidas/${o.salidaId}` : `/facturacion/nueva?salida=${o.salidaId}`} className="block px-3 py-3 active:bg-gray-50">
                      <p className="flex justify-between gap-2 text-sm"><span className="font-medium tabular text-gray-900">{o.guia}</span><span className="tabular text-gray-600">{fechaCorta(o.fecha)}</span></p>
                      <p className="text-sm text-gray-900">{o.cliente}</p>
                      <p className="text-xs text-gray-600">{o.salidaNumero}{o.pedidoNumero ? ` · ${o.pedidoNumero}` : ''} · {o.lineas} líneas · {o.pendienteAnular ? <span className="font-medium text-gray-900">Anular en la orden</span> : <span className="font-medium text-green-800">Facturar</span>}</p>
                      {o.pendienteAnular && <PendienteAnular motivo={o.pendienteAnular.motivo} />}
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      ) : (
        <TablaComprobantes key={tab} tipo={tab === 'notas' ? 'NOTA_CREDITO' : 'FACTURA'} lista={tab === 'notas' ? notas : facturas} />
      )}
    </div>
  )
}

/** Una tabla tipo ERP por clase de documento: búsqueda, estado, rango de fechas y orden por columna. */
function TablaComprobantes({ tipo, lista }: { tipo: TipoComprobante; lista: ComprobanteVista[] }) {
  const esNota = tipo === 'NOTA_CREDITO'
  const panel = esNota ? 'notas' : 'facturas'
  const [f, setF] = useState<FiltroComprobantes>(VACIO)
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(false)
  const set = <K extends keyof FiltroComprobantes>(k: K, v: FiltroComprobantes[K]) => setF((x) => ({ ...x, [k]: v }))
  const [orden, setOrden] = useState<Orden>({ columna: 'emision', sentido: 'desc' })
  const [causa, setCausa] = useState<CausaNotaCredito | 'SIN' | ''>('')
  const filtrados = useMemo(() => filtrarComprobantes(lista, f), [lista, f])
  const vistos = useMemo(() => {
    const m = orden.sentido === 'asc' ? 1 : -1
    return [...filtrados.filter((c) => !causa || (c.causa ?? 'SIN') === causa)].sort((a, b) => { const x = clave(a, orden.columna), y = clave(b, orden.columna); return (x < y ? -1 : x > y ? 1 : 0) * m })
  }, [filtrados, causa, orden])
  const ordenarPor = (c: Columna) => setOrden((o) => (o.columna === c ? { columna: c, sentido: o.sentido === 'asc' ? 'desc' : 'asc' } : { columna: c, sentido: c === 'numero' ? 'asc' : 'desc' }))
  const th = (c: Columna, titulo: string, derecha = false) => (
    <th scope="col" className={`px-3 py-2 ${derecha ? 'text-right' : ''}`} aria-sort={orden.columna === c ? (orden.sentido === 'asc' ? 'ascending' : 'descending') : undefined}>
      <button type="button" className="font-semibold uppercase" onClick={() => ordenarPor(c)} data-testid={`ordenar-${c}`}>{titulo}{orden.columna === c ? (orden.sentido === 'asc' ? ' ▲' : ' ▼') : ''}</button>
    </th>
  )
  const hayFiltro = JSON.stringify(f) !== JSON.stringify(VACIO) || !!causa
  const nombre = esNota ? ['nota de crédito', 'notas de crédito'] : ['factura', 'facturas']
  const total = vistos.filter((c) => c.estado === 'EMITIDO').reduce((s, c) => s + c.totales.total, 0)

  return (
    <section id={`panel-${panel}`} role="tabpanel" aria-labelledby={`tab-${panel}`} className="space-y-3" data-testid={`panel-${panel}`}>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]">
        <div className="sm:col-span-2 lg:col-span-1">
          <label htmlFor={`q-${panel}`} className="etiqueta">Buscar</label>
          <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-500" aria-hidden />
            <input id={`q-${panel}`} type="search" className="campo pl-10" placeholder={esNota ? 'Número, factura, cliente o RUC' : 'Número, cliente, RUC, pedido u orden'} value={f.q} onChange={(e) => set('q', e.target.value)} data-testid="buscar-comprobantes" /></div>
        </div>
        <button type="button" className="btn-secondary w-full sm:col-span-2 md:hidden" aria-expanded={filtrosAbiertos} aria-controls={`filtros-${panel}`} onClick={() => setFiltrosAbiertos((x) => !x)} data-testid="abrir-filtros">Filtros{hayFiltro ? ' (activos)' : ''}</button>
        <div id={`filtros-${panel}`} className={`contents ${filtrosAbiertos ? '' : 'max-md:[&>*]:hidden'}`}>
          <div><label htmlFor={`estado-${panel}`} className="etiqueta">Estado</label>
            <select id={`estado-${panel}`} className="campo" value={f.estado} onChange={(e) => set('estado', e.target.value as '' | EstadoComprobante)} data-testid="filtro-estado-comprobante">
              <option value="">Todos</option>{(Object.keys(ETIQUETA_ESTADO_COMPROBANTE) as EstadoComprobante[]).map((x) => <option key={x} value={x}>{ETIQUETA_ESTADO_COMPROBANTE[x]}</option>)}
            </select></div>
          <div><label htmlFor={`desde-${panel}`} className="etiqueta">Emitida desde</label><input id={`desde-${panel}`} type="date" className="campo tabular" value={f.desde} max={f.hasta || undefined} onChange={(e) => set('desde', e.target.value)} /></div>
          <div><label htmlFor={`hasta-${panel}`} className="etiqueta">Hasta</label><input id={`hasta-${panel}`} type="date" className="campo tabular" value={f.hasta} min={f.desde || undefined} onChange={(e) => set('hasta', e.target.value)} /></div>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-gray-700">
        <p aria-live="polite" data-testid="comprobantes-contador">
          {vistos.length === lista.length ? `${lista.length} ${lista.length === 1 ? nombre[0] : nombre[1]}` : `${vistos.length} de ${lista.length} ${nombre[1]}`}
          {total > 0 && <> · emitido: <span className="tabular font-medium text-gray-900" data-testid="comprobantes-total">S/ {esNota ? '−' : ''}{formatoSoles(total)}</span></>}
        </p>
        {hayFiltro && <button type="button" className="btn-secondary" onClick={() => { setF(VACIO); setCausa('') }}>Quitar filtros</button>}
      </div>
      {esNota && <NotasPorCausa notas={filtrados} elegida={causa} elegir={setCausa} />}
      {lista.length === 0 ? <Vacio testid="comprobantes-vacio">{esNota ? 'Todavía no hay notas de crédito. Se crean desde una factura emitida.' : 'Todavía no hay facturas. Factura una orden desde «Por facturar».'}</Vacio>
        : vistos.length === 0 ? <Vacio testid="comprobantes-sin-coincidencias">Nada coincide con lo que buscas. Prueba con menos filtros.</Vacio> : (
        <>
          <div className="hidden overflow-x-auto rounded-lg border border-gray-200 bg-white md:block">
            <table className="w-full min-w-[60rem] text-left text-sm" data-testid="tabla-comprobantes">
              <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase tracking-wide text-gray-700">
                <tr>
                  {th('numero', 'Número')}{th('emision', 'Emisión')}<th scope="col" className="px-3 py-2">Cliente</th>
                  {esNota
                    ? <><th scope="col" className="px-3 py-2">Factura</th><th scope="col" className="px-3 py-2">Motivo</th></>
                    : <><th scope="col" className="px-3 py-2">Orden / Pedido</th><th scope="col" className="px-3 py-2">Guía</th><th scope="col" className="px-3 py-2">Pago</th></>}
                  {th('total', 'Total S/', true)}<th scope="col" className="px-3 py-2">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {vistos.map((c) => (
                  <tr key={c.id} data-testid="fila-comprobante" className={c.estado === 'DESCARTADO' ? 'text-gray-600' : ''}>
                    <td className="px-3 py-2"><Link href={`/facturacion/${c.id}`} className="font-medium tabular text-gray-900 underline-offset-2 hover:underline" data-testid="comprobante-numero">{c.numeroCompleto}</Link></td>
                    <td className="px-3 py-2 tabular">{fechaCorta(c.fechaEmision)}</td>
                    <td className="px-3 py-2 text-gray-900">{c.cliente.nombre}<span className="block text-xs tabular text-gray-600">RUC {c.cliente.documento}</span></td>
                    {esNota ? (<>
                      <td className="px-3 py-2 tabular">{c.referenciaId ? <Link href={`/facturacion/${c.referenciaId}`} className="underline-offset-2 hover:underline">{c.referenciaNumero ?? '—'}</Link> : '—'}</td>
                      <td className="px-3 py-2">{c.causa ? CAUSAS_NOTA_CREDITO[c.causa] : <span className="text-gray-600">Sin causa</span>}<span className="block text-xs text-gray-600">{c.motivo ? `SUNAT ${c.motivo} · ${MOTIVOS_NOTA_CREDITO[c.motivo]}` : ''}</span></td>
                    </>) : (<>
                      <td className="px-3 py-2 tabular">{c.salidaNumero ?? '—'}{c.pedidoNumero && <span className="block text-xs text-gray-600">{c.pedidoNumero}</span>}</td>
                      <td className="px-3 py-2 tabular">{c.guia ?? '—'}</td>
                      <td className="px-3 py-2">{c.formaPago === 'CREDITO' ? `Crédito ${c.diasCredito} d` : 'Contado'}</td>
                    </>)}
                    <td className="px-3 py-2 text-right tabular font-medium">{esNota ? '−' : ''}{formatoSoles(c.totales.total)}</td>
                    <td className="px-3 py-2"><ChipEstadoComprobante estado={c.estado} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white md:hidden" data-testid="filas-comprobantes-telefono">
            {vistos.map((c) => (
              <li key={c.id}>
                <Link href={`/facturacion/${c.id}`} className="block px-3 py-3 active:bg-gray-50">
                  <p className="flex flex-wrap items-center justify-between gap-2"><span className="font-medium tabular text-gray-900">{c.numeroCompleto}</span><ChipEstadoComprobante estado={c.estado} /></p>
                  <p className="text-sm text-gray-900">{c.cliente.nombre}</p>
                  <p className="flex justify-between gap-2 text-xs text-gray-600"><span>{esNota ? `Fact. ${c.referenciaNumero ?? '—'}${c.causa ? ` · ${CAUSAS_NOTA_CREDITO[c.causa]}` : ''}` : (c.guia ?? c.salidaNumero ?? '')} · {fechaCorta(c.fechaEmision)}</span><span className="tabular font-medium text-gray-900">S/ {esNota ? '−' : ''}{formatoSoles(c.totales.total)}</span></p>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

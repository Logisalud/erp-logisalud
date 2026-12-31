import Link from 'next/link'
import { redirect } from 'next/navigation'
import { SearchX } from 'lucide-react'
import { exigirContexto } from '@/lib/contexto'
import { repositorio } from '@/services/repositorio-actual'
import { filasDeStock } from '@/domain/panorama'
import { COLORES_STOCK, filasPorColor, filtrarPorColor, filtroColorDeUrl } from '@/domain/colores-stock'
import { textoVencimiento } from '@/domain/fechas'
import { ChipEstado } from '@/components/chips'
import { ChipColor } from '@/components/colores/chip-color'
import { ElegirColor } from '@/components/colores/elegir-color'

export const metadata = { title: 'Stock por color — WMS LOGISALUD' }

/** 0094: los colores internos del stock. Solo entra quien tiene acceso (persona por persona); solo cambia el color quien tiene permiso. */
export default async function StockPorColor({ searchParams }: { searchParams: { q?: string; color?: string } }) {
  const ctx = await exigirContexto()
  const actor = { id: ctx.usuario.id, nombre: ctx.usuario.nombre, roles: ctx.roles }
  const acceso = await repositorio().accesoColoresStock(actor)
  if (acceso === 'NO') redirect('/')
  const [p, colores] = await Promise.all([repositorio().panorama(), repositorio().coloresStock(actor)])
  const q = searchParams.q?.trim() ?? ''
  const color = filtroColorDeUrl(searchParams.color)
  const todas = filasPorColor(filasDeStock(p), colores)
  const filas = filtrarPorColor(todas, q, color)
  const unidades = filas.reduce((t, f) => t + f.unidades, 0)
  const cambia = acceso === 'CAMBIAR'
  const hayFiltros = !!(q || color)

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <header>
        <h1 className="font-heading text-3xl font-semibold uppercase tracking-wide text-gray-900">Stock por color</h1>
        <p className="mt-1 max-w-3xl text-gray-600">Etiquetas internas: solo las ven las personas con acceso. {cambia ? 'Cambiar un color no mueve ni bloquea el stock.' : 'Los colores los cambia Roberto.'}</p>
      </header>

      <form className="flex flex-wrap items-end gap-3" role="search">
        <div className="min-w-0 flex-1 basis-60"><label htmlFor="q" className="etiqueta">Producto, lote o ubicación</label><input id="q" name="q" type="search" defaultValue={q} className="campo" /></div>
        <div className="basis-48"><label htmlFor="color" className="etiqueta">Color</label>
          <select id="color" name="color" defaultValue={color} className="campo" data-testid="filtro-color">
            <option value="">Todos</option>
            {COLORES_STOCK.map((c) => <option key={c.color} value={c.color}>{c.etiqueta}</option>)}
            <option value="SIN_COLOR">Sin color</option>
          </select></div>
        <button className="btn-secondary">Buscar</button>
      </form>

      <p className="text-sm text-gray-600" aria-live="polite" data-testid="conteo-colores">{filas.length.toLocaleString('es-PE')} {filas.length === 1 ? 'lote' : 'lotes'} · {unidades.toLocaleString('es-PE')} unidades</p>

      {filas.length === 0 ? (
        <div className="rounded-lg border border-gray-200 bg-white px-6 py-12 text-center" data-testid="colores-vacio">
          <SearchX className="mx-auto h-9 w-9 text-gray-400" aria-hidden />
          <p className="mt-3 font-medium text-gray-900">{hayFiltros ? 'Ningún lote coincide con esos filtros' : 'Todavía no hay stock'}</p>
          <p className="mt-1 text-sm text-gray-600">{hayFiltros ? 'Prueba con otro color o con otra parte del nombre.' : 'Cuando se cargue el stock, aparece aquí.'}</p>
          {hayFiltros && <Link href="/stock-colores" className="btn-secondary btn-sm mt-4">Quitar filtros</Link>}
        </div>
      ) : (
        <ul className="divide-y divide-gray-200 rounded-lg border border-gray-200 bg-white" data-testid="lista-colores">
          {filas.map((f) => (
            <li key={`${f.loteId}|${f.estado}`} className="grid gap-3 p-4 md:grid-cols-[minmax(0,1fr)_auto_13rem] md:items-center" data-testid="fila-color">
              <div className="min-w-0">
                <p className="font-medium text-gray-900">{f.producto}</p>
                <p className="mt-0.5 text-sm text-gray-700"><span className="tabular">{f.codigo}</span> · lote <Link href={`/lotes/${encodeURIComponent(f.loteId)}`} className="tabular underline">{f.lote}</Link> · vence {textoVencimiento(f.vence)} · {f.propietario}</p>
                <p className="tabular mt-0.5 text-sm text-gray-600">{f.ubicaciones.map((u) => `${u.codigo}: ${u.unidades.toLocaleString('es-PE')}`).join(' · ')}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2 md:justify-end"><strong className="tabular text-gray-900">{f.unidades.toLocaleString('es-PE')} u</strong><ChipEstado estado={f.estado} /><ChipColor color={f.color} /></div>
              {cambia && <ElegirColor loteId={f.loteId} estado={f.estado} lote={f.lote} color={f.color} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

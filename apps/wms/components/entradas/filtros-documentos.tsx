import Link from 'next/link'
import { Search, X } from 'lucide-react'
import { hayFiltros, type FiltrosDocumentos } from '@/domain/listas-documentos'

/**
 * Barra de búsqueda y filtros de las listas de Entradas. Es un formulario GET (funciona sin JavaScript): los filtros quedan en la URL y se pueden compartir.
 * `conservar` lleva parámetros de la pantalla que no son filtros (por ejemplo la píldora `f` de Solicitudes).
 */
export function BarraFiltros({ ruta, filtros, estados, proveedores, conservar = {}, total, mostrados }: {
  ruta: string
  filtros: FiltrosDocumentos
  /** Opciones del filtro de estado; sin opciones no se muestra (Solicitudes usa sus píldoras). */
  estados?: { valor: string; etiqueta: string }[]
  proveedores: string[]
  conservar?: Record<string, string | undefined>
  total: number
  mostrados: number
}) {
  const limpiar = Object.entries(conservar).filter(([, v]) => !!v).map(([k, v]) => `${k}=${encodeURIComponent(v!)}`).join('&')
  const activos = hayFiltros(filtros) || !!filtros.estado
  return (
    <form method="get" role="search" aria-label="Buscar y filtrar" className="card space-y-3" data-testid="filtros-documentos">
      {Object.entries(conservar).map(([k, v]) => v ? <input key={k} type="hidden" name={k} value={v} /> : null)}
      <div className="flex gap-2">
        <div className="min-w-0 flex-1">
          <label htmlFor="f-q" className="sr-only">Buscar</label>
          <input id="f-q" name="q" type="search" className="campo" placeholder="Buscar por número, lote, producto, proveedor, OC o guía" defaultValue={filtros.q ?? ''} data-testid="filtro-q" />
        </div>
        <button type="submit" className="btn-primary btn-sm shrink-0" data-testid="aplicar-filtros"><Search className="h-4 w-4" aria-hidden />Buscar</button>
      </div>
      <details open={activos} className="group">
        <summary className="inline-flex min-h-10 cursor-pointer items-center text-sm font-medium text-gray-800">Más filtros</summary>
        <div className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {estados && (
            <div><label htmlFor="f-estado" className="etiqueta">Estado</label>
              <select id="f-estado" name="estado" className="campo" defaultValue={filtros.estado ?? ''} data-testid="filtro-estado">
                <option value="">Todos</option>{estados.map((e) => <option key={e.valor} value={e.valor}>{e.etiqueta}</option>)}
              </select></div>
          )}
          <div><label htmlFor="f-desde" className="etiqueta">Desde</label><input id="f-desde" name="desde" type="date" className="campo" defaultValue={filtros.desde ?? ''} data-testid="filtro-desde" /></div>
          <div><label htmlFor="f-hasta" className="etiqueta">Hasta</label><input id="f-hasta" name="hasta" type="date" className="campo" defaultValue={filtros.hasta ?? ''} data-testid="filtro-hasta" /></div>
          <div><label htmlFor="f-proveedor" className="etiqueta">Proveedor</label>
            <input id="f-proveedor" name="proveedor" className="campo" list="f-proveedores" defaultValue={filtros.proveedor ?? ''} autoComplete="off" data-testid="filtro-proveedor" />
            <datalist id="f-proveedores">{proveedores.map((p) => <option key={p} value={p} />)}</datalist></div>
          <div><label htmlFor="f-producto" className="etiqueta">Producto</label><input id="f-producto" name="producto" className="campo" defaultValue={filtros.producto ?? ''} autoComplete="off" data-testid="filtro-producto" /></div>
          <div><label htmlFor="f-oc" className="etiqueta">Orden de compra</label><input id="f-oc" name="oc" className="campo" defaultValue={filtros.oc ?? ''} autoComplete="off" data-testid="filtro-oc" /></div>
          <div><label htmlFor="f-guia" className="etiqueta">Guía</label><input id="f-guia" name="guia" className="campo" defaultValue={filtros.guia ?? ''} autoComplete="off" data-testid="filtro-guia" /></div>
        </div>
      </details>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-gray-700">
        <span data-testid="conteo-filtrado">{activos ? `${mostrados} de ${total}` : `${total}`} {total === 1 ? 'documento' : 'documentos'}</span>
        {activos && <Link href={limpiar ? `${ruta}?${limpiar}` : ruta} className="inline-flex min-h-10 items-center gap-1 text-gray-800 underline" data-testid="limpiar-filtros"><X className="h-4 w-4" aria-hidden />Quitar filtros</Link>}
      </div>
    </form>
  )
}

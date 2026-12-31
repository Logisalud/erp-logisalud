import Link from 'next/link'
import { redirect } from 'next/navigation'
import { CheckCircle2, SearchX } from 'lucide-react'
import { exigirContexto } from '@/lib/contexto'
import { repositorio } from '@/services/repositorio-actual'
import { filtrarPorAprobar, puedeVerStockPorAprobar, racksPara } from '@/domain/stock-de-carga'
import { AprobarStockDeCarga } from '@/components/inventario/aprobar-stock-de-carga'

export const metadata = { title: 'Stock por aprobar — WMS LOGISALUD' }

/** 0094: lo que entró por carga inicial en Cuarentena o en Devoluciones no tiene acta; se aprueba aquí, por lote, eligiendo su rack. */
export default async function StockPorAprobarPagina({ searchParams }: { searchParams: { q?: string; estado?: string } }) {
  const ctx = await exigirContexto()
  if (!puedeVerStockPorAprobar(ctx.roles)) redirect('/')
  const repo = repositorio()
  const [{ puede, filas: todas }, p, bloqueadas] = await Promise.all([repo.stockDeCargaPorAprobar({ id: ctx.usuario.id, nombre: ctx.usuario.nombre, roles: ctx.roles }), repo.panorama(), repo.posicionesBloqueadas()])
  const q = searchParams.q?.trim() ?? ''
  const filas = filtrarPorAprobar(todas, q, searchParams.estado)
  const unidades = filas.reduce((t, f) => t + f.cantidad, 0)

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <header>
        <h1 className="font-heading text-3xl font-semibold uppercase tracking-wide text-gray-900">Stock por aprobar</h1>
        <p className="mt-1 max-w-3xl text-gray-600">Lo que entró por la carga inicial en Cuarentena o en Devoluciones. Al aprobar un lote pasa a su rack y se puede vender. Si no sirve, regístralo en <Link href="/bajas" className="underline">Dar de baja</Link>.</p>
      </header>
      {!puede ? (
        <p className="rounded-lg border border-gray-200 bg-white p-4 text-sm text-gray-800" data-testid="aprobar-cerrado">La carga inicial ya terminó para el almacén: ahora solo Dirección Técnica aprueba este stock.</p>
      ) : todas.length === 0 ? (
        <div className="rounded-lg border border-gray-200 bg-white px-6 py-12 text-center" data-testid="aprobar-vacio"><CheckCircle2 className="mx-auto h-9 w-9 text-gray-400" aria-hidden /><p className="mt-3 font-medium text-gray-900">No queda stock de la carga inicial por aprobar</p></div>
      ) : (
        <>
          <form className="flex flex-wrap items-end gap-3" role="search">
            <div className="min-w-0 flex-1 basis-60"><label htmlFor="q" className="etiqueta">Producto, lote o ubicación</label><input id="q" name="q" type="search" defaultValue={q} className="campo" /></div>
            <div className="basis-44"><label htmlFor="estado" className="etiqueta">Dónde está</label><select id="estado" name="estado" defaultValue={searchParams.estado ?? ''} className="campo"><option value="">Todo</option><option value="CUARENTENA">Cuarentena</option><option value="DEVOLUCIONES">Devoluciones</option></select></div>
            <button className="btn-secondary">Buscar</button>
          </form>
          <p className="text-sm text-gray-600" aria-live="polite" data-testid="conteo-por-aprobar">{filas.length} {filas.length === 1 ? 'lote' : 'lotes'} · {unidades.toLocaleString('es-PE')} unidades</p>
          {filas.length === 0
            ? <div className="rounded-lg border border-gray-200 bg-white px-6 py-12 text-center"><SearchX className="mx-auto h-9 w-9 text-gray-400" aria-hidden /><p className="mt-3 font-medium text-gray-900">Ningún lote coincide con esos filtros</p><Link href="/stock-por-aprobar" className="btn-secondary btn-sm mt-4">Quitar filtros</Link></div>
            : <AprobarStockDeCarga filas={filas} racks={racksPara(p, filas.map((f) => f.propietarioId), bloqueadas)} hoy={p.hoy} />}
        </>
      )}
    </div>
  )
}

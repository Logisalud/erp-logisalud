import Link from 'next/link'
import { ArrowLeftRight, ArrowRight, Clock, Plus } from 'lucide-react'
import { exigirContexto } from '@/lib/contexto'
import { repositorio } from '@/services/repositorio-actual'
import { accionesDeOrden, puedeEjecutarMovimiento, reservadoPorCelda } from '@/domain/inventario'
import { tareasDeTraslado, TEXTO_RAZON_DESTINO } from '@/domain/traslado'
import { filaDeOrden } from '@/domain/movimientos-lista'
import { ListaMovimientos } from '@/components/inventario/lista-movimientos'

export const metadata = { title: 'Movimientos — WMS LOGISALUD' }

export default async function Movimientos({ searchParams }: { searchParams: { q?: string } }) {
  const ctx = await exigirContexto()
  const repo = repositorio()
  const actor = { id: ctx.usuario.id, nombre: ctx.usuario.nombre, roles: ctx.roles }
  const [ordenes, vistas, panorama, registrosTraslado, bloqueadas] = await Promise.all([repo.listarMovimientos(), repo.listarVistas('MOVIMIENTOS', actor),
    repo.panorama(), repo.tareasTraslado().catch(() => []), repo.posicionesBloqueadas().catch(() => ({}))])
  // 0075: lo aprobado que sigue en Cuarentena: «Mover a su ubicación definitiva» también se ve aquí (además de Inicio › Mis tareas).
  const porMover = tareasDeTraslado(panorama, registrosTraslado, new Date().toISOString(), undefined, bloqueadas, reservadoPorCelda(ordenes))
  const ejecuta = puedeEjecutarMovimiento(ctx.roles)
  const mios = ordenes.filter((o) => { const a = accionesDeOrden(o, ctx.usuario.id, ctx.roles); return a.verificar || a.resolver }).map((o) => o.id)
  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-3xl font-semibold uppercase tracking-wide text-gray-900">Movimientos</h1>
          <p className="mt-1 max-w-3xl text-gray-600">Cambiar productos de lugar dentro del almacén: <strong>quien lo ejecuta</strong> lo registra y lo mueve, y <strong>otra persona</strong> lo verifica línea por línea. Mover no cambia el estado sanitario.</p>
        </div>
        {puedeEjecutarMovimiento(ctx.roles) && <Link href="/movimientos/nuevo" className="btn-primary" data-testid="nuevo-movimiento"><Plus className="h-5 w-5" aria-hidden />Registrar un movimiento</Link>}
      </header>
      {porMover.length > 0 && (
        <section className="card" aria-labelledby="por-mover" data-testid="por-mover">
          <h2 id="por-mover" className="font-heading text-lg font-medium uppercase tracking-wide text-gray-800">Por mover a ubicación final ({porMover.length})</h2>
          <p className="text-sm text-gray-600">Lotes aprobados por Dirección Técnica que siguen en Cuarentena. Se mueven a su ubicación de Aprobados según la empresa y otra persona verifica el movimiento.</p>
          <ul className="mt-3 divide-y divide-gray-100">
            {porMover.map((t) => {
              const contenido = (
                <>
                  <span className="min-w-0">
                    <span className="block truncate font-medium text-gray-900">{t.producto}</span>
                    <span className="block text-sm text-gray-600">Lote {t.lote} · {t.propietario} · {t.cantidad.toLocaleString('es-PE')} und. en {t.origenes.map((o) => o.codigo).join(', ')}{t.destino ? ` → sugerido ${t.destino.codigo} (${TEXTO_RAZON_DESTINO[t.destino.razon]})` : ''}</span>
                    {(t.enMovimiento || t.enConteo || t.vencida) && <span className="mt-0.5 flex items-center gap-1 text-xs font-medium text-amber-900"><Clock className="h-3.5 w-3.5" aria-hidden />{t.enMovimiento ? 'En movimiento: falta que otra persona lo verifique' : t.enConteo ? `Su ubicación está en conteo (${t.enConteo})` : 'Lleva más de 24 horas esperando'}</span>}
                  </span>
                  {ejecuta && !t.enMovimiento && !t.enConteo && <span className="inline-flex items-center gap-1 text-sm font-medium text-gray-900">Mover<ArrowRight className="h-4 w-4" aria-hidden /></span>}
                </>
              )
              return (
                <li key={t.id} data-testid="por-mover-fila">
                  {ejecuta && !t.enMovimiento && !t.enConteo
                    ? <Link href={`/movimientos/nuevo?traslado=${encodeURIComponent(t.id)}`} className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5 hover:bg-gray-50">{contenido}</Link>
                    : <div className="flex min-h-14 flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2.5">{contenido}</div>}
                </li>
              )
            })}
          </ul>
        </section>
      )}
      {ordenes.length === 0 ? (
        <div className="rounded-lg border border-gray-200 bg-white px-6 py-12 text-center" data-testid="movimientos-vacio">
          <ArrowLeftRight className="mx-auto h-9 w-9 text-gray-400" aria-hidden />
          <p className="mt-3 font-medium text-gray-900">Todavía no hay movimientos</p>
          <p className="mt-1 text-sm text-gray-600">Cuando alguien registre uno, aparecerá aquí con su estado.</p>
        </div>
      ) : <ListaMovimientos filas={ordenes.map(filaDeOrden)} vistas={vistas} mios={mios} qInicial={searchParams.q ?? ''} />}
    </div>
  )
}

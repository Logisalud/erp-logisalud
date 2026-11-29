import Link from 'next/link'
import { ArrowLeft, ShieldCheck } from 'lucide-react'
import { redirect } from 'next/navigation'
import { exigirContexto } from '@/lib/contexto'
import { puedeEjecutarMovimiento, reservadoPorCelda } from '@/domain/inventario'
import { borradorDeTraslado, tareasDeTraslado, TEXTO_RAZON_DESTINO, TEXTO_TAREA_TRASLADO } from '@/domain/traslado'
import { repositorio } from '@/services/repositorio-actual'
import { FormMovimientoTabla } from '@/components/inventario/tabla/form-movimiento-tabla'
import { Aviso } from '@/components/entradas/aviso'

export const metadata = { title: 'Mover — WMS LOGISALUD' }

export default async function NuevoMovimiento({ searchParams }: { searchParams?: { traslado?: string } }) {
  const ctx = await exigirContexto()
  if (!puedeEjecutarMovimiento(ctx.roles)) redirect('/movimientos')
  // 0073: «Mover a su ubicación definitiva» abre esta pantalla con la tarea precargada (destino sugerido, cambiable).
  const idTarea = searchParams?.traslado
  let tarea = null as ReturnType<typeof tareasDeTraslado>[number] | null
  let tareaCerrada = false
  if (idTarea) {
    const repo = repositorio()
    const [p, registros, bloqueadas, ordenes] = await Promise.all([repo.panorama(), repo.tareasTraslado(), repo.posicionesBloqueadas(), repo.listarMovimientos()])
    tarea = tareasDeTraslado(p, registros, new Date().toISOString(), undefined, bloqueadas, reservadoPorCelda(ordenes)).find((t) => t.id === idTarea) ?? null
    tareaCerrada = !tarea
  }
  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <Link href="/movimientos" className="inline-flex min-h-10 items-center gap-1.5 text-sm text-gray-700 hover:underline"><ArrowLeft className="h-4 w-4" aria-hidden />Movimientos</Link>
      <header>
        <h1 className="font-heading text-3xl font-semibold uppercase tracking-wide text-gray-900">Mover</h1>
        <p className="mt-1 text-gray-600">Tú registras el movimiento y lo mueves; otra persona lo verifica. Una sola operación con varios productos, cada uno con su origen y su destino. El stock cambia cuando se verifica cada línea; hasta entonces las unidades quedan reservadas.</p>
      </header>
      {tarea && (
        <section className="rounded-xl border-2 border-logisalud-teal bg-white p-4" data-testid="tarea-traslado" aria-label="Tarea de traslado">
          <p className="flex items-center gap-2 font-medium text-gray-900"><ShieldCheck className="h-5 w-5 text-teal-700" aria-hidden />{TEXTO_TAREA_TRASLADO}</p>
          <p className="mt-1 text-sm text-gray-800">{tarea.producto} · lote <strong className="tabular">{tarea.lote}</strong> · {tarea.propietario} · <span className="tabular">{tarea.cantidad.toLocaleString('es-PE')} u</span> en {tarea.origenes.map((o) => o.codigo).join(', ')} (Aprobado · por trasladar)</p>
          <p className="mt-1 text-sm text-gray-800" data-testid="destino-sugerido">{tarea.destino
            ? <>Destino sugerido: <strong className="tabular">{tarea.destino.codigo}</strong> ({TEXTO_RAZON_DESTINO[tarea.destino.razon]}). Puedes cambiarlo en la línea.</>
            : 'No hay una ubicación libre de Aprobados para este propietario: elige el destino en la línea o avisa al Jefe de Almacén.'}</p>
          {tarea.enMovimiento && <p className="mt-1 text-sm font-medium text-amber-900" data-testid="tarea-en-movimiento">Ya está en un movimiento abierto: falta que otra persona lo verifique en Movimientos.</p>}
          {tarea.enConteo && <p className="mt-1 text-sm font-medium text-amber-900" data-testid="tarea-en-conteo">Su ubicación está en un conteo abierto ({tarea.enConteo}): se mueve cuando el conteo se cierre.</p>}
          <p className="mt-1 text-xs text-gray-600">Lo mueve un auxiliar o un jefe y lo verifica otra persona. La tarea se cierra cuando se verifica.</p>
        </section>
      )}
      {tareaCerrada && <Aviso tipo="ok" testid="tarea-traslado-cerrada">Esa tarea de traslado ya no tiene nada por mover: ya se trasladó y se verificó.</Aviso>}
      <FormMovimientoTabla usuarioId={ctx.usuario.id} inicial={tarea && !tarea.enMovimiento && !tarea.enConteo ? borradorDeTraslado(tarea, `traslado-${tarea.id}`) : undefined} />
    </div>
  )
}

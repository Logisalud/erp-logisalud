import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ArrowLeft, CheckCircle2, ClipboardList } from 'lucide-react'
import { exigirContexto } from '@/lib/contexto'
import { repositorio } from '@/services/repositorio-actual'
import { puedeEditarRegulatorio } from '@/domain/permisos'
import { datosFaltantes, productoCompleto, situacionRS } from '@/domain/regulatorio'
import { sinGemelosBonificacion, vinculosBonificacion } from '@/domain/bonificacion'
import { CAMPOS_FICHA_POR_DEFECTO } from '@/domain/regulatorio'
import { CamposFichaObligatorios } from '@/components/campos-ficha-obligatorios'

export const metadata = { title: 'Productos por completar — WMS LOGISALUD' }

/** PIL-8: los productos los crea Compras; en el WMS esperan aquí hasta que Sandra o Katia completen sus datos regulatorios. Mientras tanto no se aprueban lotes suyos. */
export default async function ProductosPorCompletar() {
  const ctx = await exigirContexto()
  if (!puedeEditarRegulatorio(ctx.roles)) redirect('/productos')
  const p = await repositorio().panorama()
  const frena = p.rsBloquea !== false
  const vencido = (x: (typeof p.productos)[number]) => situacionRS(x.reg?.rsVence, p.hoy, x.reg?.registroSanitario) === 'VENCIDO'
  const { bonificacionDe } = vinculosBonificacion(p.productos)
  // un producto con código de bonificación (BO) se completa una sola vez: aquí sale su producto normal, no los dos
  const filas = sinGemelosBonificacion(p.productos).filter((x) => !productoCompleto(x.reg, p.camposFichaObligatorios) || (x.estado === 'activo' && vencido(x))).sort((a, b) => a.descripcion.localeCompare(b.descripcion, 'es'))
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Link href="/productos" className="inline-flex min-h-10 items-center gap-1.5 text-sm text-gray-700 hover:underline"><ArrowLeft className="h-4 w-4" aria-hidden />Productos</Link>
      <header>
        <h1 className="font-heading text-3xl font-semibold uppercase tracking-wide text-gray-900">Productos por completar</h1>
        <p className="mt-1 max-w-3xl text-gray-600">{frena ? 'Compras crea los productos y llegan aquí solos. Hasta que completes los datos que bloquean aprobar (abajo; por defecto, el registro sanitario y su vencimiento) figuran «pendientes de Dirección Técnica» y no se aprueban lotes suyos. Los demás datos de la ficha se completan igual, sin firma ni validación adicional.' : 'Aquí están los productos sin registro sanitario, sin su fecha o con el registro vencido. No frenan la operación: se pueden aprobar y vender. Complétalos igual. Si un producto no lleva registro, escribe «NO APLICA».'}</p>
      </header>
      <CamposFichaObligatorios actuales={p.camposFichaObligatorios ?? CAMPOS_FICHA_POR_DEFECTO} rsBloquea={frena} puedeCambiar={ctx.roles.includes('direccion_tecnica') || ctx.roles.includes('admin_wms')} />
      {filas.length === 0 ? (
        <div className="rounded-lg border border-green-200 bg-green-50 px-6 py-10 text-center text-green-900" data-testid="por-completar-vacio">
          <CheckCircle2 className="mx-auto h-9 w-9" aria-hidden />
          <p className="mt-3 font-medium">No hay productos por completar</p>
          <p className="mt-1 text-sm">Todos los productos de Compras tienen sus datos regulatorios. Cuando llegue uno nuevo, aparece aquí.</p>
        </div>
      ) : (
        <>
          <p className="text-sm text-gray-600" data-testid="conteo-por-completar">{filas.length} {filas.length === 1 ? 'producto' : 'productos'} por completar</p>
          <ul className="space-y-3" data-testid="lista-por-completar">
            {filas.map((x) => (
              <li key={x.id}>
                <Link href={`/productos/${x.id}`} className="block rounded-lg border border-gray-200 bg-white p-4 hover:border-gray-400" data-testid="fila-por-completar">
                  <p className="font-medium text-gray-900">{x.descripcion}</p>
                  <p className="text-xs text-gray-600">{x.codigo}{x.presentacion ? ` · ${x.presentacion}` : ''}</p>
                  {bonificacionDe.get(x.id) && <p className="mt-0.5 text-xs text-gray-600" data-testid="incluye-bonificacion">Incluye su código de bonificación {bonificacionDe.get(x.id)!.codigo}: se completa una sola vez.</p>}
                  <p className="mt-2 flex items-start gap-2 text-sm text-amber-950"><ClipboardList className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /><span>{datosFaltantes(x.reg, p.camposFichaObligatorios).length > 0 ? `Falta: ${datosFaltantes(x.reg, p.camposFichaObligatorios).join(', ')}.` : `Registro sanitario vencido el ${x.reg!.rsVence!.split('-').reverse().join('/')}: confirma su vencimiento.`}</span></p>
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
}

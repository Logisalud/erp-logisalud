import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { exigirContexto } from '@/lib/contexto'
import { repositorio } from '@/services/repositorio-actual'
import { puedeRegistrarDevolucion, type RazonCamion, type TipoDevolucion } from '@/domain/devoluciones-flujo'
import { RegistrarDevolucion } from '@/components/devoluciones/registrar-devolucion'

export const metadata = { title: 'Registrar devolución — WMS LOGISALUD' }

const TIPOS: readonly string[] = ['CAMION', 'RECOJO', 'CAMBIO']
const RAZONES: readonly string[] = ['RECHAZADO', 'NO_ENTREGADO']

export default async function RegistrarDevolucionPagina({ searchParams }: { searchParams: Record<string, string | undefined> }) {
  const ctx = await exigirContexto()
  if (!puedeRegistrarDevolucion(ctx.roles)) redirect('/devoluciones')
  const [motivos, parametros] = await Promise.all([repositorio().motivosDevolucion(), repositorio().parametrosDevolucion()])
  const tipo = TIPOS.includes(searchParams.tipo ?? '') ? (searchParams.tipo as TipoDevolucion) : undefined
  const razon = RAZONES.includes(searchParams.razon ?? '') ? (searchParams.razon as RazonCamion) : undefined
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Link href="/devoluciones" className="inline-flex items-center gap-1 text-sm text-gray-700 hover:underline"><ArrowLeft className="h-4 w-4" aria-hidden />Devoluciones</Link>
      <header>
        <h1 className="font-heading text-3xl font-semibold uppercase tracking-wide text-gray-900">Registrar devolución</h1>
        <p className="mt-1 text-gray-600">Tres pasos: qué pasó, de qué orden y qué vuelve. Los productos y lotes salen de la guía.</p>
      </header>
      <RegistrarDevolucion motivos={motivos} parametros={parametros} ahora={new Date().toISOString()}
        inicial={{ tipo, razon, q: searchParams.q?.slice(0, 40), salida: searchParams.salida?.slice(0, 40) }} />
    </div>
  )
}

import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { exigirContexto } from '@/lib/contexto'
import { repositorio } from '@/services/repositorio-actual'
import { puedeGestionarDevoluciones } from '@/domain/devoluciones'
import { FormCaso } from '@/components/devoluciones/form-caso'

export const metadata = { title: 'Nuevo caso de devolución — WMS LOGISALUD' }

export default async function NuevoCaso() {
  const ctx = await exigirContexto()
  if (!puedeGestionarDevoluciones(ctx.roles)) redirect('/devoluciones')
  const [motivos, parametros] = await Promise.all([repositorio().motivosDevolucion(), repositorio().parametrosDevolucion()])
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Link href="/devoluciones" className="inline-flex items-center gap-1 text-sm text-gray-700 hover:underline"><ArrowLeft className="h-4 w-4" aria-hidden />Casos de devolución</Link>
      <header>
        <h1 className="font-heading text-3xl font-semibold uppercase tracking-wide text-gray-900">Nuevo caso de devolución</h1>
        <p className="mt-1 text-gray-600">Recojo posterior: el cliente devuelve después de recibir. Busca la orden de origen por su guía o su pedido; los productos y lotes salen de la guía.</p>
      </header>
      <FormCaso origen="RECOJO_POSTERIOR" motivos={motivos} parametros={parametros} ahora={new Date().toISOString()} />
    </div>
  )
}

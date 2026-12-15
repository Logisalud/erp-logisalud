import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { exigirContexto } from '@/lib/contexto'
import { repositorio } from '@/services/repositorio-actual'
import { puedeGestionarDevoluciones } from '@/domain/devoluciones'
import { FormCaso } from '@/components/devoluciones/form-caso'

export const metadata = { title: 'Rechazo en la entrega — WMS LOGISALUD' }

export default async function RechazoEntrega() {
  const ctx = await exigirContexto()
  if (!puedeGestionarDevoluciones(ctx.roles)) redirect('/devoluciones')
  const [motivos, parametros] = await Promise.all([repositorio().motivosDevolucion(), repositorio().parametrosDevolucion()])
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Link href="/devoluciones" className="inline-flex items-center gap-1 text-sm text-gray-700 hover:underline"><ArrowLeft className="h-4 w-4" aria-hidden />Casos de devolución</Link>
      <header>
        <h1 className="font-heading text-3xl font-semibold uppercase tracking-wide text-gray-900">Rechazo en la entrega</h1>
        <p className="mt-1 text-gray-600">El cliente no recibe todo o parte del pedido al momento de la entrega. Busca la orden por su guía o su pedido y marca lo que rechaza. Si rechaza todo, queda la tarea de dar de baja la guía.</p>
      </header>
      <FormCaso origen="RECHAZO_ENTREGA" motivos={motivos} parametros={parametros} ahora={new Date().toISOString()} />
    </div>
  )
}

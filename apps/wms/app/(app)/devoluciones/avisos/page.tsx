import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ArrowLeft, Bell } from 'lucide-react'
import { exigirContexto } from '@/lib/contexto'
import { repositorio } from '@/services/repositorio-actual'
import { puedeVerDevoluciones } from '@/domain/devoluciones'
import { BandejaAvisos } from '@/components/devoluciones/avisos'

export const metadata = { title: 'Avisos de devoluciones — WMS LOGISALUD' }

/** Bandeja interna: cada aviso le llega al rol que debe actuar. Nada sale por correo ni WhatsApp: se copia el mensaje. */
export default async function AvisosDevoluciones() {
  const ctx = await exigirContexto()
  if (!puedeVerDevoluciones(ctx.roles)) redirect('/')
  const avisos = await repositorio().avisosDevolucion({ id: ctx.usuario.id, nombre: ctx.usuario.nombre, roles: ctx.roles })
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Link href="/devoluciones" className="inline-flex items-center gap-1 text-sm text-gray-700 hover:underline"><ArrowLeft className="h-4 w-4" aria-hidden />Casos de devolución</Link>
      <header>
        <h1 className="flex items-center gap-2 font-heading text-3xl font-semibold uppercase tracking-wide text-gray-900"><Bell className="h-7 w-7" aria-hidden />Avisos de devoluciones</h1>
        <p className="mt-1 text-gray-600">Lo que te toca hacer en los casos de devolución. Si alguien más tiene que enterarse, copia el mensaje y pégalo donde quieras.</p>
      </header>
      <BandejaAvisos avisos={avisos} />
    </div>
  )
}

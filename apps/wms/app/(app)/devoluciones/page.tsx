import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Bell, Plus, Receipt } from 'lucide-react'
import { exigirContexto } from '@/lib/contexto'
import { hoyLima } from '@/lib/hoy-lima'
import { repositorio } from '@/services/repositorio-actual'
import { pendienteDeNota, puedeContarDevolucion, puedeGestionarDevoluciones, puedeRegistrarNota, puedeVerDevoluciones } from '@/domain/devoluciones'
import { puedeRegistrarDevolucion } from '@/domain/devoluciones-flujo'
import { AvisadasPorConductor, TableroDevoluciones } from '@/components/devoluciones/tablero'

export const metadata = { title: 'Devoluciones — WMS LOGISALUD' }

export default async function Devoluciones() {
  const ctx = await exigirContexto()
  if (!puedeVerDevoluciones(ctx.roles) && !puedeContarDevolucion(ctx.roles) && !puedeRegistrarDevolucion(ctx.roles)) redirect('/')
  const actor = { id: ctx.usuario.id, nombre: ctx.usuario.nombre, roles: ctx.roles }
  // la alerta de nota demorada (una vez por caso, a Natalia y a los gestores) se revisa al abrir la lista
  await repositorio().revisarNotasDemoradas(actor)
  const [casos, avisos, parametros, avisadas] = await Promise.all([repositorio().casosDevolucion(actor), repositorio().avisosDevolucion(actor), repositorio().parametrosDevolucion(), repositorio().avisadasPorConductor(actor)])
  const gestor = puedeGestionarDevoluciones(ctx.roles)
  const registra = puedeRegistrarDevolucion(ctx.roles)
  const porNota = casos.filter(pendienteDeNota).length
  const nuevos = avisos.filter((a) => !a.leido).length
  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-3xl font-semibold uppercase tracking-wide text-gray-900">Devoluciones</h1>
          <p className="mt-1 max-w-3xl text-gray-600">Todo lo que vuelve del cliente: en el camión, por recojo o por cambio mano a mano. Al aprobarse, el almacén la recibe como una solicitud de ingreso.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/devoluciones/avisos" className="btn-secondary" data-testid="ir-avisos"><Bell className="h-4 w-4" aria-hidden />Avisos{nuevos > 0 && <span className="tabular rounded-full bg-amber-100 px-2 text-amber-900">{nuevos}</span>}</Link>
          {(puedeRegistrarNota(ctx.roles) || gestor) && <Link href="/devoluciones/notas" className="btn-secondary" data-testid="ir-notas"><Receipt className="h-4 w-4" aria-hidden />Notas por emitir <span className="tabular">({porNota})</span></Link>}
          {registra && <Link href="/devoluciones/nuevo" className="btn-primary" data-testid="ir-nuevo-caso"><Plus className="h-4 w-4" aria-hidden />Registrar devolución</Link>}
        </div>
      </header>
      <AvisadasPorConductor avisadas={avisadas} puedeRegistrar={registra} />
      <TableroDevoluciones casos={casos} roles={ctx.roles} actorId={ctx.usuario.id} hoy={hoyLima()} diasAlertaNc={parametros.diasAlertaNc} />
    </div>
  )
}

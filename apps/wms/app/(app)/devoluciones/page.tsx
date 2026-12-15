import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Bell, ClipboardCheck, PackageX, Plus, Receipt } from 'lucide-react'
import { exigirContexto } from '@/lib/contexto'
import { hoyLima } from '@/lib/hoy-lima'
import { repositorio } from '@/services/repositorio-actual'
import { listoParaContar, pendienteDeNota, puedeContarDevolucion, puedeGestionarDevoluciones, puedeRegistrarNota, puedeVerDevoluciones } from '@/domain/devoluciones'
import { ListaCasos } from '@/components/devoluciones/lista-casos'

export const metadata = { title: 'Casos de devolución — WMS LOGISALUD' }

export default async function Devoluciones() {
  const ctx = await exigirContexto()
  if (!puedeVerDevoluciones(ctx.roles) && !puedeContarDevolucion(ctx.roles)) redirect('/')
  const actor = { id: ctx.usuario.id, nombre: ctx.usuario.nombre, roles: ctx.roles }
  // la alerta de nota demorada (una vez por caso, a Natalia y a los gestores) se revisa al abrir la lista
  await repositorio().revisarNotasDemoradas(actor)
  const [casos, avisos, parametros] = await Promise.all([repositorio().casosDevolucion(actor), repositorio().avisosDevolucion(actor), repositorio().parametrosDevolucion()])
  const gestor = puedeGestionarDevoluciones(ctx.roles)
  const porContar = casos.filter((c) => listoParaContar(c) || c.estado === 'CONTADO').length
  const porNota = casos.filter(pendienteDeNota).length
  const nuevos = avisos.filter((a) => !a.leido).length
  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-heading text-3xl font-semibold uppercase tracking-wide text-gray-900">Casos de devolución</h1>
          <p className="mt-1 max-w-3xl text-gray-600">Cada devolución de un cliente es un caso DEV-AAAA-NNNNN: la matriz la aprueba sola o la manda a excepción, se cuenta en el Área de Devoluciones, otra persona verifica y Facturación emite la nota de crédito por lo recibido (o se registra el canje).</p>
        </div>
        {gestor && (
          <div className="flex flex-wrap gap-2">
            <Link href="/devoluciones/rechazo" className="btn-secondary" data-testid="ir-rechazo"><PackageX className="h-4 w-4" aria-hidden />Rechazo en la entrega</Link>
            <Link href="/devoluciones/nuevo" className="btn-primary" data-testid="ir-nuevo-caso"><Plus className="h-4 w-4" aria-hidden />Nuevo caso</Link>
          </div>
        )}
      </header>
      <nav aria-label="Colas de devoluciones" className="flex flex-wrap gap-2 text-sm">
        {puedeContarDevolucion(ctx.roles) && <Link href="/devoluciones/recepcion" className="inline-flex min-h-11 items-center gap-2 rounded-md border border-gray-300 bg-white px-3 text-gray-900 hover:bg-gray-50" data-testid="ir-recepcion-cola"><ClipboardCheck className="h-4 w-4" aria-hidden />Por contar o verificar <span className="tabular text-gray-600">({porContar})</span></Link>}
        {(puedeRegistrarNota(ctx.roles) || gestor) && <Link href="/devoluciones/notas" className="inline-flex min-h-11 items-center gap-2 rounded-md border border-gray-300 bg-white px-3 text-gray-900 hover:bg-gray-50" data-testid="ir-notas"><Receipt className="h-4 w-4" aria-hidden />Notas de crédito por emitir <span className="tabular text-gray-600">({porNota})</span></Link>}
        <Link href="/devoluciones/avisos" className="inline-flex min-h-11 items-center gap-2 rounded-md border border-gray-300 bg-white px-3 text-gray-900 hover:bg-gray-50" data-testid="ir-avisos"><Bell className="h-4 w-4" aria-hidden />Avisos <span className="tabular text-gray-600">({nuevos} nuevos)</span></Link>
      </nav>
      <ListaCasos casos={casos} roles={ctx.roles} actorId={ctx.usuario.id} hoy={hoyLima()} diasAlertaNc={parametros.diasAlertaNc} />
    </div>
  )
}

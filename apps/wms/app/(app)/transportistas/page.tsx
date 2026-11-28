import { redirect } from 'next/navigation'
import { exigirContexto } from '@/lib/contexto'
import { repositorio } from '@/services/repositorio-actual'
import { puedeEditarTransportistas, puedeVerTransportistas } from '@/domain/transportistas'
import { MaestroTransportistas } from '@/components/transportistas/maestro-transportistas'

export const metadata = { title: 'Transportistas de proveedores — WMS LOGISALUD' }

export default async function Transportistas() {
  const ctx = await exigirContexto()
  if (!puedeVerTransportistas(ctx.roles)) redirect('/')
  const repo = repositorio()
  const [empresas, proveedores] = await Promise.all([repo.listarTransportistas(), repo.proveedoresVencimiento().catch(() => [])])
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header>
        <h1 className="font-heading text-3xl font-semibold uppercase tracking-wide text-gray-900">Transportistas de proveedores</h1>
        <p className="mt-1 max-w-3xl text-gray-700">Las empresas que traen la mercadería de los proveedores, con sus vehículos y conductores. En el acta de recepción se eligen y se autocompletan nombre, DNI y placa.</p>
      </header>
      <MaestroTransportistas empresas={empresas} editable={puedeEditarTransportistas(ctx.roles)} proveedores={proveedores.map((p) => ({ ruc: p.ruc, nombre: p.nombre }))} />
    </div>
  )
}

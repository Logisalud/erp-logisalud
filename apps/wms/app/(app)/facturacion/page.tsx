import Link from 'next/link'
import { redirect } from 'next/navigation'
import { FilePlus2 } from 'lucide-react'
import { exigirContexto } from '@/lib/contexto'
import { repositorio } from '@/services/repositorio-actual'
import { puedeFacturar } from '@/domain/facturacion'
import { NOMBRE_MODO } from '@/domain/guia-electronica'
import { modoNubefactActual } from '@/services/facturacion'
import { ListaFacturacion } from '@/components/facturacion/lista-facturacion'

export const metadata = { title: 'Facturación — WMS LOGISALUD' }

export default async function Facturacion({ searchParams }: { searchParams: { ver?: string } }) {
  const ctx = await exigirContexto()
  if (!puedeFacturar(ctx.roles)) redirect('/')
  const actor = { id: ctx.usuario.id, nombre: ctx.usuario.nombre, roles: ctx.roles }
  const [porFacturar, comprobantes, modo] = await Promise.all([repositorio().ordenesPorFacturar(actor), repositorio().comprobantes(actor), modoNubefactActual()])
  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="font-heading text-3xl font-semibold uppercase tracking-wide text-gray-900">Facturación</h1>
          <p className="mt-1 max-w-3xl text-gray-600">Factura cada orden con lo que salió en su pre-guía y los precios del pedido. Una orden aparece en «Por facturar» apenas almacén crea su pre-guía. La nota de crédito se crea desde una factura emitida. Para facturar sin orden o corregir una factura que no está en el WMS, usa «Nueva factura» o «Nueva nota de crédito».</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/facturacion/nueva?tipo=factura" className="btn-secondary" data-testid="nueva-factura"><FilePlus2 className="h-4 w-4" aria-hidden />Nueva factura</Link>
          <Link href="/facturacion/nueva?tipo=nota" className="btn-secondary" data-testid="nueva-nota-credito"><FilePlus2 className="h-4 w-4" aria-hidden />Nueva nota de crédito</Link>
        </div>
        <p className="w-full text-sm text-gray-600" data-testid="facturacion-entorno">Se emite en: <span className="font-medium text-gray-900">{NOMBRE_MODO[modo]}</span></p>
      </header>
      <ListaFacturacion porFacturar={porFacturar} comprobantes={comprobantes} inicial={searchParams.ver === 'notas' ? 'notas' : searchParams.ver === 'facturas' || searchParams.ver === 'comprobantes' ? 'facturas' : 'por-facturar'} />
    </div>
  )
}

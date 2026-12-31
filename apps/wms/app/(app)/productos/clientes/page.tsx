import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ArrowLeft } from 'lucide-react'
import { exigirContexto } from '@/lib/contexto'
import { repositorio } from '@/services/repositorio-actual'
import { puedeCrearProductosDeCliente } from '@/domain/productos-cliente'
import { ProductosDeCliente } from '@/components/productos-de-cliente'

export const metadata = { title: 'Productos de clientes — WMS LOGISALUD' }

/** 0095: los productos de quien solo contrata almacenamiento se registran aquí, no en Compras. */
export default async function ProductosDeClientePagina() {
  const ctx = await exigirContexto()
  if (!puedeCrearProductosDeCliente(ctx.roles)) redirect('/productos')
  const clientes = (await repositorio().panorama()).propietarios.filter((o) => !o.esDuenoAlmacen).map((o) => ({ id: o.id, nombre: o.razonSocial })).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'))
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link href="/productos" className="inline-flex min-h-10 items-center gap-1.5 text-sm text-gray-700 hover:underline"><ArrowLeft className="h-4 w-4" aria-hidden />Productos</Link>
      <header>
        <h1 className="font-heading text-3xl font-semibold uppercase tracking-wide text-gray-900">Productos de clientes</h1>
        <p className="mt-1 text-gray-600">Para clientes que solo contratan almacenamiento. No llevan precio y su proveedor es el mismo cliente. Los productos de Logisalud se siguen creando en Compras.</p>
      </header>
      {clientes.length ? <ProductosDeCliente clientes={clientes} /> : <p className="rounded-lg border border-gray-200 bg-white px-6 py-12 text-center text-gray-800">Todavía no hay clientes de almacenamiento.</p>}
    </div>
  )
}

import Link from 'next/link'
import { redirect } from 'next/navigation'
import { AlertCircle, ArrowLeft } from 'lucide-react'
import { exigirContexto } from '@/lib/contexto'
import { puedeFacturar } from '@/domain/facturacion'
import { hoyEnLima } from '@/domain/fechas'
import { repositorio } from '@/services/repositorio-actual'
import { FormularioComprobanteManual } from '@/components/facturacion/comprobante-manual'
import { vistaPreviaFactura } from '@/services/facturacion'
import { DocumentoComprobante } from '@/components/facturacion/documento-comprobante'
import { BotonCrearFactura } from '@/components/facturacion/acciones-comprobante'

export const metadata = { title: 'Nueva factura — WMS LOGISALUD' }

export default async function NuevaFactura({ searchParams }: { searchParams: { salida?: string; tipo?: string } }) {
  const ctx = await exigirContexto()
  if (!puedeFacturar(ctx.roles)) redirect('/')
  const actor = { id: ctx.usuario.id, nombre: ctx.usuario.nombre, roles: ctx.roles }
  if (!searchParams.salida) {
    // 0090: «Nueva factura» de cero o «Nueva nota de crédito» de una factura que no está en el WMS.
    if (searchParams.tipo !== 'factura' && searchParams.tipo !== 'nota') redirect('/facturacion')
    const nota = searchParams.tipo === 'nota'
    const par = await repositorio().parametrosFacturacion(actor)
    return (
      <div className="mx-auto max-w-5xl space-y-5">
        <Link href={nota ? '/facturacion?ver=notas' : '/facturacion?ver=facturas'} className="inline-flex items-center gap-1 text-sm text-gray-700 hover:underline"><ArrowLeft className="h-4 w-4" aria-hidden />Facturación</Link>
        <header>
          <h1 className="font-heading text-3xl font-semibold uppercase tracking-wide text-gray-900">{nota ? 'Nueva nota de crédito' : 'Nueva factura'}</h1>
          <p className="mt-1 text-gray-600">{nota
            ? 'Para una factura que no está en el WMS. Busca al cliente y los productos en Pedidos; los datos se llenan solos y puedes cambiarlos.'
            : 'Una factura que no sale de una orden del WMS (no mueve stock). Busca al cliente y los productos en Pedidos; el precio sale de su lista y puedes cambiarlo.'}</p>
        </header>
        <FormularioComprobanteManual tipo={nota ? 'NOTA_CREDITO' : 'FACTURA'} hoy={hoyEnLima()} observaciones={par.observaciones} referencial={par.referencial} />
      </div>
    )
  }
  const v = await vistaPreviaFactura(searchParams.salida, actor)
  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Link href="/facturacion" className="inline-flex items-center gap-1 text-sm text-gray-700 hover:underline"><ArrowLeft className="h-4 w-4" aria-hidden />Facturación</Link>
      <header>
        <h1 className="font-heading text-3xl font-semibold uppercase tracking-wide text-gray-900">Nueva factura</h1>
        <p className="mt-1 text-gray-600">Vista previa con lo despachado por lote y los precios del pedido de este momento. Revisa y créala como borrador; se emite en el paso siguiente.</p>
      </header>
      {v.ok ? (
        <>
          {v.esPreGuia && <p className="text-sm text-gray-700" data-testid="aviso-pre-guia">La guía {v.borrador.guia} todavía es pre-guía: la factura la cita con ese número.</p>}
          <DocumentoComprobante d={{ ...v.borrador, tipo: 'FACTURA', salidaNumero: undefined }} />
          <BotonCrearFactura salidaId={v.borrador.salidaId} />
        </>
      ) : (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-red-900" data-testid="factura-no-se-puede">
          <p className="flex items-center gap-2 font-medium"><AlertCircle className="h-5 w-5" aria-hidden />{v.mensaje}</p>
          {v.errores && v.errores.length > 0 && <ul className="mt-2 list-disc space-y-1 pl-6 text-sm">{v.errores.map((e) => <li key={e}>{e}</li>)}</ul>}
        </div>
      )}
    </div>
  )
}

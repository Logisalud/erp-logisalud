import Link from 'next/link'
import { notFound, redirect } from 'next/navigation'
import { AlertCircle, ArrowLeft, ExternalLink, FlaskConical } from 'lucide-react'
import { exigirContexto } from '@/lib/contexto'
import { repositorio } from '@/services/repositorio-actual'
import { ETIQUETA_TIPO_COMPROBANTE, MOTIVOS_NOTA_CREDITO, devueltoPorItem, fechaCorta, formatoSoles, puedeCambiarValorUnitario, puedeFacturar } from '@/domain/facturacion'
import { NOMBRE_MODO } from '@/domain/guia-electronica'
import { modoNubefactActual } from '@/services/facturacion'
import { modoPilotoActivo } from '@/lib/modo-piloto'
import { ChipEstadoComprobante, DocumentoComprobante } from '@/components/facturacion/documento-comprobante'
import { AccionesComprobante, FormularioNotaCredito } from '@/components/facturacion/acciones-comprobante'

export const metadata = { title: 'Comprobante — WMS LOGISALUD' }

export default async function Comprobante({ params }: { params: { id: string } }) {
  const ctx = await exigirContexto()
  if (!puedeFacturar(ctx.roles)) redirect('/')
  const actor = { id: ctx.usuario.id, nombre: ctx.usuario.nombre, roles: ctx.roles }
  const [c, todos, modo, piloto] = await Promise.all([repositorio().comprobante(params.id, actor), repositorio().comprobantes(actor), modoNubefactActual(), modoPilotoActivo()])
  if (!c) notFound()
  const notas = todos.filter((n) => n.referenciaId === c.id)
  const devuelto = Object.fromEntries(devueltoPorItem(notas))
  const quedaPorDevolver = c.lineas.some((l) => l.cantidad > (devuelto[l.item] ?? 0))

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Link href={`/facturacion?ver=${c.tipo === 'NOTA_CREDITO' ? 'notas' : 'facturas'}`} className="inline-flex items-center gap-1 text-sm text-gray-700 hover:underline"><ArrowLeft className="h-4 w-4" aria-hidden />{c.tipo === 'NOTA_CREDITO' ? 'Notas de crédito' : 'Facturas'}</Link>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-sm text-gray-600">{ETIQUETA_TIPO_COMPROBANTE[c.tipo]}</p>
          <h1 className="font-heading text-3xl font-semibold uppercase tracking-wide text-gray-900 tabular" data-testid="comprobante-titulo">{c.numeroCompleto}</h1>
          {c.tipo === 'NOTA_CREDITO' && c.referenciaId && <p className="text-sm text-gray-700">Modifica la factura <Link href={`/facturacion/${c.referenciaId}`} className="underline">{c.referenciaNumero}</Link></p>}
        </div>
        <div className="flex flex-col items-end gap-1 text-sm text-gray-600">
          <ChipEstadoComprobante estado={c.estado} />
          {c.emitidoEn && <span>Emitido {fechaCorta(c.emitidoEn.slice(0, 10))}{c.entorno ? ` · ${NOMBRE_MODO[c.entorno as keyof typeof NOMBRE_MODO] ?? c.entorno}` : ''}</span>}
        </div>
      </header>

      {c.error && c.estado !== 'EMITIDO' && <p role="alert" className="flex items-start gap-2 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900" data-testid="error-nubefact"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />Último intento: {c.error}</p>}

      {piloto && (
        <p role="note" className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-950" data-testid="aviso-piloto-comprobante">
          <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />Piloto: se emite en la cuenta de prueba de Nubefact. No tiene valor ante SUNAT; no se lo mandes al cliente ni lo registres en Cobranzas.
        </p>
      )}

      <AccionesComprobante c={c} entorno={NOMBRE_MODO[modo]} />

      {(c.enlacePdf || c.enlaceXml || c.enlaceCdr) && (
        <p className="flex flex-wrap gap-4 text-sm" data-testid="enlaces-comprobante">
          {[['PDF', c.enlacePdf], ['XML', c.enlaceXml], ['CDR', c.enlaceCdr]].filter(([, u]) => u).map(([t, u]) => (
            <a key={t} href={u} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-teal-800 underline-offset-2 hover:underline"><ExternalLink className="h-4 w-4" aria-hidden />{t}</a>
          ))}
        </p>
      )}

      <DocumentoComprobante d={c} />

      {c.tipo === 'FACTURA' && c.estado === 'EMITIDO' && (
        <section className="space-y-3" aria-labelledby="titulo-notas">
          <h2 id="titulo-notas" className="font-heading text-lg font-semibold uppercase tracking-wide text-gray-900">Notas de crédito</h2>
          {notas.length === 0 ? <p className="text-sm text-gray-600" data-testid="sin-notas">Esta factura no tiene notas de crédito.</p> : (
            <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white" data-testid="notas-de-factura">
              {notas.map((n) => (
                <li key={n.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-sm">
                  <Link href={`/facturacion/${n.id}`} className="font-medium tabular text-gray-900 underline-offset-2 hover:underline">{n.numeroCompleto}</Link>
                  <span className="text-gray-600">{n.motivo ? MOTIVOS_NOTA_CREDITO[n.motivo] : ''}</span>
                  <span className="tabular">S/ −{formatoSoles(n.totales.total)}</span>
                  <ChipEstadoComprobante estado={n.estado} />
                </li>
              ))}
            </ul>
          )}
          {quedaPorDevolver ? <FormularioNotaCredito factura={c} devuelto={devuelto} puedeCambiar={puedeCambiarValorUnitario(ctx.roles)} /> : <p className="text-sm text-gray-600">Todo lo facturado ya tiene nota de crédito.</p>}
        </section>
      )}
    </div>
  )
}

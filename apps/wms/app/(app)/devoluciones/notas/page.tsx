import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ArrowLeft, Receipt } from 'lucide-react'
import { exigirContexto } from '@/lib/contexto'
import { hoyLima } from '@/lib/hoy-lima'
import { repositorio } from '@/services/repositorio-actual'
import { diferenciasConteo, notaDemorada, pendienteDeNota, puedeGestionarDevoluciones, puedeRegistrarNota } from '@/domain/devoluciones'
import { ChipEjemplo, Vacio, fechaCorta } from '@/components/devoluciones/comunes'
import { FormNota, PistaFactura } from '@/components/devoluciones/nota'

export const metadata = { title: 'Notas de crédito por emitir — WMS LOGISALUD' }

/** Arlette (Facturación): los casos con el conteo verificado esperan su nota de crédito por lo recibido. No espera a Calidad. */
export default async function NotasPorEmitir({ searchParams }: { searchParams: { caso?: string } }) {
  const ctx = await exigirContexto()
  const registra = puedeRegistrarNota(ctx.roles)
  if (!registra && !puedeGestionarDevoluciones(ctx.roles)) redirect('/devoluciones')
  const actor = { id: ctx.usuario.id, nombre: ctx.usuario.nombre, roles: ctx.roles }
  const [casos, parametros] = await Promise.all([repositorio().casosDevolucion(actor), repositorio().parametrosDevolucion()])
  const hoy = hoyLima()
  const pendientes = casos.filter(pendienteDeNota)
  const elegido = searchParams.caso ? pendientes.find((c) => c.id === searchParams.caso) : undefined
  const candidatas = elegido && !elegido.guia && !elegido.factura ? await repositorio().facturasCandidatasDevolucion(elegido.cliente.ruc, actor) : []

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <Link href="/devoluciones" className="inline-flex items-center gap-1 text-sm text-gray-700 hover:underline"><ArrowLeft className="h-4 w-4" aria-hidden />Casos de devolución</Link>
      <header>
        <h1 className="flex items-center gap-2 font-heading text-3xl font-semibold uppercase tracking-wide text-gray-900"><Receipt className="h-7 w-7" aria-hidden />Notas de crédito por emitir</h1>
        <p className="mt-1 max-w-3xl text-gray-600">Con el conteo verificado, emite la nota por lo recibido (en el panel de Nubefact) y anota aquí la serie-número, la fecha y el día en que se la mandaste al cliente. No esperes a Calidad.</p>
      </header>
      {pendientes.length === 0 ? <Vacio testid="notas-vacio">No hay notas de crédito por emitir.</Vacio> : (
        <div className="grid gap-5 lg:grid-cols-[24rem_1fr]">
          <ul className="divide-y divide-gray-100 self-start rounded-lg border border-gray-200 bg-white" data-testid="lista-notas">
            {pendientes.map((c) => {
              const demorada = notaDemorada(c, hoy, parametros)
              return (
                <li key={c.id}>
                  <Link href={`/devoluciones/notas?caso=${c.id}`} aria-current={elegido?.id === c.id ? 'true' : undefined} className={`block space-y-1 px-3 py-3 hover:bg-gray-50 ${elegido?.id === c.id ? 'bg-teal-50' : ''}`} data-testid="nota-pendiente">
                    <p className="flex flex-wrap items-center justify-between gap-2 text-sm"><span className="font-medium tabular text-gray-900">{c.numero}</span>{c.ejemplo && <ChipEjemplo />}</p>
                    <p className="text-sm text-gray-900">{c.cliente.nombre}</p>
                    <p className="text-xs text-gray-600">Verificado el {fechaCorta(c.verificacion?.en)} · {c.guia ? `guía ${c.guia}` : 'sin guía'}{c.nota ? ` · nota ${c.nota.numero} sin enviar` : ''}</p>
                    {demorada && <p className="text-xs font-medium text-amber-900" data-testid="nota-demorada">Demorada: más de {parametros.diasAlertaNc} días hábiles desde el conteo verificado.</p>}
                  </Link>
                </li>
              )
            })}
          </ul>
          <div className="space-y-4">
            {!elegido ? <Vacio testid="elige-nota">Elige un caso de la lista para registrar su nota.</Vacio> : (
              <>
                <section className="space-y-1 rounded-lg border border-gray-200 bg-white p-3 text-sm" data-testid="resumen-recibido">
                  <p className="font-medium text-gray-900"><Link href={`/devoluciones/${elegido.id}`} className="underline-offset-2 hover:underline">{elegido.numero}</Link> · {elegido.cliente.nombre} (RUC {elegido.cliente.ruc})</p>
                  <ul className="list-disc pl-5 text-gray-800">
                    {elegido.lineas.filter((l) => l.aDevolver > 0).map((l) => <li key={l.id}>{l.productoCodigo} {l.producto} · lote {l.lote}: <span className="font-medium tabular">{l.recibida ?? l.aDevolver}</span> recibidas</li>)}
                  </ul>
                  {diferenciasConteo(elegido).length > 0 && <p className="text-amber-900">Hubo diferencias en el conteo: la nota va por lo recibido.</p>}
                </section>
                <PistaFactura caso={elegido} candidatas={candidatas} hoy={hoy} />
                {registra ? <FormNota caso={elegido} hoy={hoy} /> : <p className="text-sm text-gray-700" data-testid="solo-facturacion">La nota la registra Facturación.</p>}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

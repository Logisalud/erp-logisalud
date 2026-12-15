import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ArrowLeft, ChevronRight, CircleCheck, ClipboardCheck, Inbox, Receipt, UserCheck } from 'lucide-react'
import { exigirContexto } from '@/lib/contexto'
import { repositorio } from '@/services/repositorio-actual'
import { ETIQUETA_ORIGEN, listoParaContar, puedeContarDevolucion, puedeVerificarConteo, totalADevolver, type CasoDevolucion } from '@/domain/devoluciones'
import { ChipEjemplo, ChipEstadoCaso, Vacio, fechaCorta } from '@/components/devoluciones/comunes'
import { FormConteo, PanelVerificar } from '@/components/devoluciones/recepcion'

export const metadata = { title: 'Recepción de devoluciones — WMS LOGISALUD' }

function Cola({ titulo, casos, vacio, testid, actual }: { titulo: string; casos: CasoDevolucion[]; vacio: string; testid: string; actual?: string }) {
  return (
    <section className="space-y-2" aria-label={titulo} data-testid={testid}>
      <h2 className="flex items-center gap-2 font-heading text-lg font-semibold uppercase tracking-wide text-gray-900">
        {titulo}<span className="rounded-full bg-gray-100 px-2 font-body text-sm font-semibold tabular text-gray-700">{casos.length}</span>
      </h2>
      {casos.length === 0 ? (
        <p className="flex items-center gap-2 rounded-lg border border-dashed border-gray-300 px-3 py-3 text-sm text-gray-600" data-testid={`${testid}-vacia`}><CircleCheck className="h-4 w-4 shrink-0 text-gray-500" aria-hidden />{vacio}</p>
      ) : (
        <ul className="divide-y divide-gray-100 overflow-hidden rounded-lg border border-gray-200 bg-white">
          {casos.map((c) => {
            const elegido = actual === c.id
            return (
              <li key={c.id}>
                <Link href={`/devoluciones/recepcion?caso=${c.id}#detalle-caso`} aria-current={elegido ? 'true' : undefined}
                  className={`flex items-center gap-3 px-3 py-3 transition-colors hover:bg-gray-50 ${elegido ? 'bg-teal-50 shadow-[inset_0_0_0_1px_theme(colors.teal.300)] hover:bg-teal-50' : ''}`} data-testid="caso-en-cola">
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="flex flex-wrap items-center justify-between gap-2 text-sm"><span className="font-medium tabular text-gray-900">{c.numero}</span><span className="flex flex-wrap gap-1"><ChipEstadoCaso estado={c.estado} />{c.ejemplo && <ChipEjemplo />}</span></span>
                    <span className="block truncate text-sm text-gray-900">{c.cliente.nombre}</span>
                    <span className="block text-xs text-gray-600">{ETIQUETA_ORIGEN[c.origen]} · {c.guia ?? 'sin guía'} · <span className="tabular">{totalADevolver(c)}</span> unid. · {fechaCorta(c.creadoEn)}</span>
                  </span>
                  <ChevronRight className={`h-4 w-4 shrink-0 ${elegido ? 'text-teal-700' : 'text-gray-400'}`} aria-hidden />
                </Link>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}

/** Los tres pasos de la recepción, con cuántos casos hay en cada uno: ordena la pantalla y explica la regla de las dos personas. */
function Pasos({ porContar, porVerificar }: { porContar: number; porVerificar: number }) {
  const pasos = [
    { n: 1, titulo: 'Contar', corto: 'Contar', texto: 'En el Área de Devoluciones, nunca en Recepción.', Icono: ClipboardCheck, cuenta: porContar },
    { n: 2, titulo: 'Verificar', corto: 'Verificar', texto: 'Otra persona, no quien contó.', Icono: UserCheck, cuenta: porVerificar },
    { n: 3, titulo: 'Facturación', corto: 'Aviso', texto: 'Recibe el aviso para la nota de crédito.', Icono: Receipt, cuenta: null },
  ]
  return (
    <ol className="grid grid-cols-3 gap-2" aria-label="Pasos de la recepción" data-testid="pasos-recepcion">
      {pasos.map(({ n, titulo, corto, texto, Icono, cuenta }) => (
        <li key={n} className="flex min-w-0 items-start gap-2 rounded-lg border border-gray-200 bg-white px-2.5 py-2 sm:gap-3 sm:px-3 sm:py-2.5">
          <span className="mt-0.5 hidden h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gray-100 text-sm font-semibold tabular text-gray-700 sm:flex" aria-hidden>{n}</span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-x-1.5 font-medium text-gray-900"><span className="inline-flex min-w-0 items-center gap-1.5"><Icono className="h-4 w-4 shrink-0 text-gray-600" aria-hidden /><span className="truncate"><span className="tabular sm:hidden">{n}. {corto}</span><span className="hidden sm:inline">{titulo}</span></span></span>
              {cuenta !== null
                ? <span className="text-xs font-normal tabular text-gray-600 sm:ml-auto sm:text-sm" data-testid={`paso-${n}-cuenta`}>{cuenta === 0 ? 'ninguno' : `${cuenta} ${cuenta === 1 ? 'caso' : 'casos'}`}</span>
                : <span className="text-xs font-normal text-gray-600 sm:hidden">a Facturación</span>}</span>
            <span className="hidden text-sm text-gray-600 sm:block">{texto}</span>
          </span>
        </li>
      ))}
    </ol>
  )
}

/** El Área de Devoluciones: lo aprobado se cuenta por línea y otra persona verifica el conteo (aviso a Facturación). */
export default async function RecepcionDevoluciones({ searchParams }: { searchParams: { caso?: string } }) {
  const ctx = await exigirContexto()
  if (!puedeContarDevolucion(ctx.roles)) redirect('/devoluciones')
  const actor = { id: ctx.usuario.id, nombre: ctx.usuario.nombre, roles: ctx.roles }
  const casos = await repositorio().casosDevolucion(actor)
  const porContar = casos.filter(listoParaContar)
  const porVerificar = casos.filter((c) => c.estado === 'CONTADO')
  const elegido = searchParams.caso ? casos.find((c) => c.id === searchParams.caso) : undefined

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <Link href="/devoluciones" className="inline-flex items-center gap-1 text-sm text-gray-700 hover:underline"><ArrowLeft className="h-4 w-4" aria-hidden />Casos de devolución</Link>
      <header className="space-y-1">
        <h1 className="flex items-center gap-2 font-heading text-3xl font-semibold uppercase tracking-wide text-gray-900"><ClipboardCheck className="h-7 w-7" aria-hidden />Recepción de devoluciones</h1>
        <p className="max-w-3xl text-gray-600">Lo aprobado se cuenta línea por línea en el Área de Devoluciones y otra persona verifica el conteo.</p>
      </header>
      <Pasos porContar={porContar.length} porVerificar={porVerificar.length} />
      {porContar.length + porVerificar.length === 0 && !searchParams.caso ? (
        <div className="rounded-lg border border-gray-200 bg-white px-4 py-10 text-center" data-testid="recepcion-al-dia">
          <Inbox className="mx-auto h-9 w-9 text-gray-400" aria-hidden />
          <p className="mt-3 font-medium text-gray-900">Todo al día: no hay devoluciones por contar ni por verificar.</p>
          <p className="mx-auto mt-1 max-w-md text-sm text-gray-600">Un caso aparece aquí cuando está aprobado y la mercadería ya llegó al Área de Devoluciones.</p>
          <Link href="/devoluciones" className="btn-secondary mt-4 inline-flex">Ver los casos de devolución</Link>
        </div>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[22rem_1fr]">
          <div className="space-y-5">
            <Cola titulo="Por contar" casos={porContar} vacio="Nada esperando el conteo." testid="cola-por-contar" actual={elegido?.id} />
            <Cola titulo="Por verificar" casos={porVerificar} vacio="Ningún conteo por verificar." testid="cola-por-verificar" actual={elegido?.id} />
          </div>
          <div id="detalle-caso" className="scroll-mt-20">
            {!elegido ? (
              searchParams.caso
                ? <Vacio testid="elige-un-caso">No encontramos ese caso. <Link href="/devoluciones" className="underline">Ver los casos</Link></Vacio>
                : <p className="hidden items-center justify-center gap-2 rounded-lg border border-dashed border-gray-300 px-4 py-10 text-gray-600 lg:flex" data-testid="elige-un-caso"><ArrowLeft className="h-4 w-4" aria-hidden />Elige un caso de la lista para contarlo o verificarlo.</p>
            ) : elegido.estado === 'APROBADO' ? (
              elegido.tareas.some((t) => t.tipo === 'BAJA_GUIA' && !t.cerradaEn)
                ? <Vacio testid="falta-baja-guia">Primero se registra la baja de la guía {elegido.guia} (rechazo total). <Link href={`/devoluciones/${elegido.id}`} className="underline">Ir al caso</Link></Vacio>
                : listoParaContar(elegido) ? <FormConteo caso={elegido} />
                  : <Vacio testid="falta-llegar">{elegido.ambito === 'LIMA' ? 'Primero se registra el retiro de la mercadería (recojo en Lima).' : 'Primero se registra la entrega de Green en Lurín.'} <Link href={`/devoluciones/${elegido.id}`} className="underline">Ir al caso</Link></Vacio>
            ) : elegido.estado === 'CONTADO' ? (
              <PanelVerificar caso={elegido} puedeVerificar={puedeVerificarConteo(elegido, ctx.usuario.id)} />
            ) : (
              <Vacio testid="caso-ya-no-esta">Este caso ya no está por contar ni por verificar. <Link href={`/devoluciones/${elegido.id}`} className="underline">Ver el caso</Link></Vacio>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

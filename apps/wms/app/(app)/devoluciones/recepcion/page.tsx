import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ArrowLeft, ClipboardCheck } from 'lucide-react'
import { exigirContexto } from '@/lib/contexto'
import { repositorio } from '@/services/repositorio-actual'
import { ETIQUETA_ORIGEN, listoParaContar, puedeContarDevolucion, puedeVerificarConteo, totalADevolver, type CasoDevolucion } from '@/domain/devoluciones'
import { ChipEjemplo, ChipEstadoCaso, Vacio, fechaCorta } from '@/components/devoluciones/comunes'
import { FormConteo, PanelVerificar } from '@/components/devoluciones/recepcion'

export const metadata = { title: 'Recepción de devoluciones — WMS LOGISALUD' }

function Cola({ titulo, casos, vacio, testid, actual }: { titulo: string; casos: CasoDevolucion[]; vacio: string; testid: string; actual?: string }) {
  return (
    <section className="space-y-2" aria-label={titulo} data-testid={testid}>
      <h2 className="font-heading text-lg font-semibold uppercase tracking-wide text-gray-900">{titulo} <span className="tabular text-gray-600">({casos.length})</span></h2>
      {casos.length === 0 ? <Vacio testid={`${testid}-vacia`}>{vacio}</Vacio> : (
        <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white">
          {casos.map((c) => (
            <li key={c.id}>
              <Link href={`/devoluciones/recepcion?caso=${c.id}`} aria-current={actual === c.id ? 'true' : undefined} className={`block space-y-1 px-3 py-3 hover:bg-gray-50 ${actual === c.id ? 'bg-teal-50' : ''}`} data-testid="caso-en-cola">
                <p className="flex flex-wrap items-center justify-between gap-2 text-sm"><span className="font-medium tabular text-gray-900">{c.numero}</span><span className="flex flex-wrap gap-1"><ChipEstadoCaso estado={c.estado} />{c.ejemplo && <ChipEjemplo />}</span></p>
                <p className="text-sm text-gray-900">{c.cliente.nombre}</p>
                <p className="text-xs text-gray-600">{ETIQUETA_ORIGEN[c.origen]} · {c.guia ?? 'sin guía'} · {totalADevolver(c)} unid. · {fechaCorta(c.creadoEn)}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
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
      <header>
        <h1 className="flex items-center gap-2 font-heading text-3xl font-semibold uppercase tracking-wide text-gray-900"><ClipboardCheck className="h-7 w-7" aria-hidden />Recepción de devoluciones</h1>
        <p className="mt-1 max-w-3xl text-gray-600">Se cuenta en el Área de Devoluciones, nunca en Recepción. Después, otra persona (no quien contó) verifica el conteo y le llega el aviso a Facturación.</p>
      </header>
      <div className="grid gap-5 lg:grid-cols-[22rem_1fr]">
        <div className="space-y-5">
          <Cola titulo="Por contar" casos={porContar} vacio="No hay casos aprobados esperando el conteo." testid="cola-por-contar" actual={elegido?.id} />
          <Cola titulo="Por verificar" casos={porVerificar} vacio="No hay conteos por verificar." testid="cola-por-verificar" actual={elegido?.id} />
        </div>
        <div>
          {!elegido ? (
            <Vacio testid="elige-un-caso">{searchParams.caso ? 'No encontramos ese caso.' : 'Elige un caso de la lista para contarlo o verificarlo.'}</Vacio>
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
    </div>
  )
}

import Link from 'next/link'
import { ArrowLeft, CheckCircle2, Eye, Info, TriangleAlert } from 'lucide-react'
import { ETIQUETA_ESTADO_RUTA } from '@/domain/rutas'
import { ESTADOS_EXPLICADOS, ETIQUETA_DIFERENCIA_ENTREGA, ETIQUETA_EVENTO, NOTA_FIN_DE_RUTA, NOTA_INCIDENCIA, etiquetaDeParada, faltantesDeParada, type RutaMia } from '@/domain/mis-rutas'

const hora = (iso: string) => new Date(iso).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Lima' })

/** Así le aparece la ruta al transportista en «Mis rutas» (solo lectura): el Jefe de Transporte la revisa antes de que salga y corrige lo que falte. */
export function VistaTransportista({ ruta }: { ruta: RutaMia }) {
  const conFalta = ruta.paradas.filter((p) => faltantesDeParada(p).length > 0).length
  return (
    <div className="mx-auto max-w-xl space-y-4" data-testid="vista-transportista">
      <Link href={`/rutas/${ruta.id}`} className="inline-flex items-center gap-1.5 text-sm text-gray-700 underline"><ArrowLeft className="h-4 w-4" aria-hidden />Volver a la ruta</Link>
      <header>
        <h1 className="flex items-center gap-2 font-heading text-3xl font-semibold uppercase tracking-wide text-gray-900"><Eye className="h-7 w-7" aria-hidden />Así la ve el transportista</h1>
        <p className="mt-1 text-gray-700">Esto es lo que le aparece en «Mis rutas» al conductor y al auxiliar. Solo para revisar: aquí no se marca nada. Lo que falte se corrige en el pedido, la guía o la ruta.</p>
      </header>
      <div className="rounded-lg border border-gray-200 bg-white p-4">
        <p className="tabular font-heading text-xl font-medium tracking-wide text-gray-900">{ruta.numero}</p>
        <p className="text-sm text-gray-700">{[ruta.vehiculo && `Vehículo ${ruta.vehiculo}`, ruta.conductor && `Conductor ${ruta.conductor}`, ruta.auxiliar && `Auxiliar ${ruta.auxiliar}`].filter(Boolean).join(' · ') || 'Sin vehículo ni conductor todavía'}</p>
        <p className="mt-1 text-sm text-gray-600">{ETIQUETA_ESTADO_RUTA[ruta.estado]}</p>
        {ruta.paradas.length > 0 && (conFalta === 0
          ? <p className="mt-2 flex items-center gap-1.5 text-sm font-medium text-green-800" data-testid="vt-completa"><CheckCircle2 className="h-4 w-4" aria-hidden />Todas las paradas tienen sus datos.</p>
          : <p className="mt-2 flex items-center gap-1.5 text-sm font-medium text-amber-900" data-testid="vt-faltan"><TriangleAlert className="h-4 w-4" aria-hidden />{conFalta} {conFalta === 1 ? 'parada tiene' : 'paradas tienen'} datos por completar.</p>)}
      </div>
      {ruta.paradas.length === 0 ? <p className="text-sm text-gray-700">Esta ruta no tiene paradas.</p> : (
        <ul className="space-y-3">
          {ruta.paradas.map((p) => {
            const falta = faltantesDeParada(p)
            return (
              <li key={p.id} className="rounded-lg border border-gray-200 bg-white p-4" data-testid="vt-parada">
                <div className="flex items-start justify-between gap-2">
                  <p className="tabular text-xs font-medium text-gray-600">Parada {p.secuencia}{p.pedidoNumero ? ` · ${p.pedidoNumero}` : ''}</p>
                  <span className="inline-flex shrink-0 items-center rounded-full border border-gray-300 bg-gray-50 px-2.5 py-1 text-xs font-medium leading-none text-gray-800" data-testid="vt-estado">{etiquetaDeParada(p)}</span>
                </div>
                <h2 className="font-medium text-gray-900">{p.cliente}</h2>
                <p className="text-sm text-gray-700">{[p.direccion, p.distrito].filter(Boolean).join(' · ') || 'Sin dirección'}</p>
                {p.ventanaCita && <p className="text-sm text-gray-600">Horario: {p.ventanaCita}</p>}
                <dl className="mt-1 grid grid-cols-[auto,1fr] gap-x-2 gap-y-0.5 text-sm text-gray-700">
                  <dt className="text-gray-600">Teléfono</dt><dd className="tabular">{p.telefono ?? '—'}</dd>
                  <dt className="text-gray-600">Condición</dt><dd>{p.condicion ?? '—'}</dd>
                  <dt className="text-gray-600">Guía</dt><dd className="tabular">{p.guia ?? '—'}</dd>
                  <dt className="text-gray-600">Representante</dt><dd>{p.representante ?? '—'}</dd>
                  <dt className="text-gray-600">Forma de pago</dt><dd>{p.formaPago ?? '—'}</dd>
                </dl>
                {p.eventos.length > 0 && (
                  <ul className="mt-2 space-y-0.5 text-xs text-gray-700" data-testid="vt-historial">
                    {p.eventos.map((e) => <li key={e.id}><span className="tabular">{hora(e.hora)}</span> · <strong>{e.evento === 'ENTREGADO' && e.conforme === false ? 'Entregado con diferencia' : ETIQUETA_EVENTO[e.evento]}</strong>{e.evento === 'ENTREGADO' ? ` · recibió ${e.recibioNombre ?? '—'}${e.conforme === false && e.tipoDiferencia ? ` · ${ETIQUETA_DIFERENCIA_ENTREGA[e.tipoDiferencia].toLowerCase()}` : ''}` : e.motivo ? ` · ${e.motivo}` : ''}</li>)}
                  </ul>
                )}
                {falta.length > 0 && <p className="mt-2 flex items-start gap-1.5 text-sm text-amber-900" data-testid="vt-falta"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />Falta {falta.join(', ')}.</p>}
              </li>
            )
          })}
        </ul>
      )}
      <EstadosDelPedido />
    </div>
  )
}

/** Qué marca el transportista en cada pedido y qué pasa después: para que el Jefe de Transporte entienda los estados que ve en sus rutas. */
function EstadosDelPedido() {
  return (
    <section className="rounded-lg border border-gray-200 bg-white p-4" aria-labelledby="vt-estados-titulo" data-testid="vt-estados">
      <h2 id="vt-estados-titulo" className="flex items-center gap-2 font-heading text-xl font-semibold uppercase tracking-wide text-gray-900"><Info className="h-5 w-5" aria-hidden />Los estados del pedido</h2>
      <p className="mt-1 text-sm text-gray-700">En el celular, el transportista toca un botón por pedido. Esto es lo que significa cada uno.</p>
      <ol className="mt-3 space-y-3">
        {ESTADOS_EXPLICADOS.map((x) => (
          <li key={x.etiqueta} className="rounded-md border border-gray-200 p-3" data-testid="vt-estado-explicado">
            <p className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-full border border-gray-300 bg-gray-50 px-2.5 py-1 text-xs font-medium leading-none text-gray-800">{x.etiqueta}</span>
              {x.boton && <span className="text-xs text-gray-600">botón «{x.boton}»</span>}
            </p>
            <p className="mt-1.5 text-sm text-gray-900">{x.queSignifica}</p>
            {x.pide && <p className="mt-1 text-sm text-gray-700"><span className="font-medium">Pide:</span> {x.pide}</p>}
            {x.motivos && <p className="mt-1 text-sm text-gray-700"><span className="font-medium">Motivos para elegir:</span> {x.motivos.join(' · ')}.</p>}
            <p className="mt-1 text-sm text-gray-700"><span className="font-medium">Después:</span> {x.despues}</p>
          </li>
        ))}
      </ol>
      <p className="mt-3 text-sm text-gray-700">{NOTA_INCIDENCIA}</p>
      <p className="mt-1 text-sm text-gray-700">{NOTA_FIN_DE_RUTA}</p>
    </section>
  )
}

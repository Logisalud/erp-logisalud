import { AlertCircle, Clock, PackageX } from 'lucide-react'
import { ETIQUETA_AMBITO, ETIQUETA_ESTADO_CASO, type ReporteDevoluciones, type TramoReporte } from '@/domain/devoluciones'
import { ChipEstadoCaso } from './comunes'

const dias = (t: TramoReporte) => (t.casos ? `${t.promedioDias} días en promedio (máximo ${t.maximoDias}) · ${t.casos} ${t.casos === 1 ? 'caso' : 'casos'}` : 'Sin casos en el periodo')

function Cifra({ titulo, valor, detalle, testid }: { titulo: string; valor: number | string; detalle?: string; testid: string }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-3" data-testid={testid}>
      <p className="text-sm text-gray-700">{titulo}</p>
      <p className="tabular font-heading text-3xl font-semibold text-gray-900" data-testid={`${testid}-valor`}>{valor}</p>
      {detalle && <p className="text-xs text-gray-600">{detalle}</p>}
    </div>
  )
}

/** Devoluciones en Control → Indicadores: por estado y motivo, automáticas y excepciones, días a la nota y «Fuera de 72 h». Sin metas ni semáforos (D-42); sin los «Ejemplo». */
export function ReporteDevolucionesSeccion({ r, diasAlertaNc }: { r: ReporteDevoluciones; diasAlertaNc: number }) {
  return (
    <section className="space-y-3" aria-labelledby="g-devoluciones" data-testid="reporte-devoluciones">
      <div>
        <h2 id="g-devoluciones" className="flex items-center gap-2 font-heading text-xl font-semibold uppercase tracking-wide text-gray-900"><PackageX className="h-5 w-5" aria-hidden />Devoluciones</h2>
        <p className="text-sm text-gray-600">Los casos abiertos en el periodo (sin los de ejemplo). Sin metas: se miden antes de fijarlas.</p>
      </div>
      {r.total === 0 ? (
        <p className="rounded-lg border border-gray-200 bg-white p-4 text-gray-700" data-testid="reporte-devoluciones-vacio">No hay casos de devolución en este periodo.</p>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Cifra titulo="Casos" valor={r.total} testid="dev-total" />
            <Cifra titulo="Aprobados por la matriz" valor={r.automaticas} testid="dev-automaticas" />
            <Cifra titulo="A excepción" valor={r.excepciones.total} detalle={`${r.excepciones.aprobadas} aprobadas · ${r.excepciones.rechazadas} rechazadas · ${r.excepciones.porAprobar} por aprobar`} testid="dev-excepciones" />
            <Cifra titulo="Fuera de 72 h" valor={r.fuera72h} testid="dev-fuera-72h" />
          </div>
          <div className="grid gap-3 lg:grid-cols-2">
            <div className="rounded-lg border border-gray-200 bg-white p-3">
              <h3 className="font-medium text-gray-900">Por estado</h3>
              <ul className="mt-2 space-y-1" data-testid="dev-por-estado">
                {r.porEstado.map((x) => <li key={x.estado} className="flex items-center justify-between gap-2" data-estado={x.estado}><ChipEstadoCaso estado={x.estado} /><span className="tabular" aria-label={`${ETIQUETA_ESTADO_CASO[x.estado]}: ${x.casos}`}>{x.casos}</span></li>)}
              </ul>
            </div>
            <div className="rounded-lg border border-gray-200 bg-white p-3">
              <h3 className="font-medium text-gray-900">Por motivo</h3>
              <ul className="mt-2 space-y-1" data-testid="dev-por-motivo">
                {r.porMotivo.map((x) => <li key={x.motivo} className="flex justify-between gap-2"><span>{x.motivo}</span><span className="tabular">{x.casos}</span></li>)}
              </ul>
            </div>
          </div>
          <div className="space-y-1 rounded-lg border border-gray-200 bg-white p-3 text-sm text-gray-800">
            <p className="flex items-center gap-2" data-testid="dev-dias-nc"><Clock className="h-4 w-4" aria-hidden />Del conteo verificado a la nota de crédito: {dias(r.diasANc)}.</p>
            {(['LIMA', 'PROVINCIA'] as const).map((a) => <p key={a} data-testid={`dev-recojo-${a}`}>Recojo en {ETIQUETA_AMBITO[a]} (del caso al retiro): {dias(r.recojo[a])}.</p>)}
            <p className="flex items-center gap-2" data-testid="dev-notas-demoradas"><AlertCircle className="h-4 w-4" aria-hidden />Notas de crédito con más de {diasAlertaNc} días hábiles sin enviarse: <span className="tabular">{r.notasDemoradas}</span>.</p>
          </div>
        </>
      )}
    </section>
  )
}

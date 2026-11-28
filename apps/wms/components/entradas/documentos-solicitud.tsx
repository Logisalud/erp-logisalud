import Link from 'next/link'
import { Download, FileText, FolderOpen } from 'lucide-react'
import type { SolicitudDetalle } from '@/domain/entradas-vistas'
import { ETIQUETA_ESTADO_ACTA_RECEPCION, ETIQUETA_ESTADO_ORGANOLEPTICA } from '@/domain/listas-documentos'

/** «Documentos» del expediente de la solicitud: la solicitud, sus actas de recepción (también las anuladas) y sus actas organolépticas, con su PDF. */
export function DocumentosSolicitud({ solicitud, prefijo }: { solicitud: SolicitudDetalle; prefijo: string }) {
  const base = `${prefijo}/entradas/${solicitud.id}`
  return (
    <section className="card" aria-labelledby="documentos" data-testid="documentos-solicitud">
      <h2 id="documentos" className="flex items-center gap-2 font-heading text-lg font-medium uppercase tracking-wide text-gray-800"><FolderOpen className="h-5 w-5" aria-hidden />Documentos</h2>
      <p className="text-sm text-gray-600">Todo lo de este ingreso en un lugar.</p>
      <ul className="mt-3 divide-y divide-gray-100 text-sm">
        <li className="flex flex-wrap items-center justify-between gap-2 py-2.5">
          <span className="flex items-center gap-1.5 text-gray-900"><FileText className="h-4 w-4" aria-hidden />Solicitud de ingreso <span className="tabular">{solicitud.numero}</span></span>
          <a className="inline-flex min-h-10 items-center gap-1 text-gray-800 underline" href={`${base}/pdf`} target="_blank" rel="noopener"><Download className="h-4 w-4" aria-hidden />PDF</a>
        </li>
        {solicitud.actas.map((a) => (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5" data-testid="doc-acta-recepcion">
            <span className="flex items-center gap-1.5 text-gray-900"><FileText className="h-4 w-4" aria-hidden />Acta de recepción <span className="tabular">{a.numero}</span><span className="text-gray-600">· {ETIQUETA_ESTADO_ACTA_RECEPCION[a.estado]}</span></span>
            <span className="flex items-center gap-3">
              <Link className="inline-flex min-h-10 items-center text-gray-800 underline" href="#acta">Ver</Link>
              <a className="inline-flex min-h-10 items-center gap-1 text-gray-800 underline" href={`${base}/acta/${a.id}/pdf`} target="_blank" rel="noopener"><Download className="h-4 w-4" aria-hidden />PDF</a>
            </span>
          </li>
        ))}
        {solicitud.organolepticas.map((o) => (
          <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5" data-testid="doc-organoleptica">
            <span className="flex min-w-0 items-center gap-1.5 text-gray-900"><FileText className="h-4 w-4 shrink-0" aria-hidden /><span className="truncate">Acta organoléptica <span className="tabular">{o.numero}</span> · {o.producto} · lote {o.lote}</span><span className="shrink-0 text-gray-600">· {ETIQUETA_ESTADO_ORGANOLEPTICA[o.estado]}</span></span>
            <span className="flex items-center gap-3">
              <Link className="inline-flex min-h-10 items-center text-gray-800 underline" href={`/calidad/${o.id}`}>Ver</Link>
              <a className="inline-flex min-h-10 items-center gap-1 text-gray-800 underline" href={`${prefijo}/calidad/${o.id}/pdf`} target="_blank" rel="noopener"><Download className="h-4 w-4" aria-hidden />PDF</a>
            </span>
          </li>
        ))}
      </ul>
      {solicitud.actas.length === 0 && solicitud.organolepticas.length === 0 && <p className="mt-2 text-sm text-gray-600" data-testid="documentos-sin-actas">Todavía no hay actas: el acta de recepción nace al verificar lo que llegó.</p>}
    </section>
  )
}

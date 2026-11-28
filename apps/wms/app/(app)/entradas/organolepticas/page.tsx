import Link from 'next/link'
import { redirect } from 'next/navigation'
import { CheckCircle2, CircleDashed, Clock, Download, FileText, Inbox, PenLine } from 'lucide-react'
import { exigirContexto } from '@/lib/contexto'
import { repositorio } from '@/services/repositorio-actual'
import {
  ETIQUETA_ESTADO_ORGANOLEPTICA, cumpleFiltros, filasOrganolepticas, leerFiltros, proveedoresDe, puedeFirmarOrganoleptica, puedeVerListasDeActas,
  type EstadoOrganoleptica, type FilaOrganoleptica,
} from '@/domain/listas-documentos'
import { formatoFechaHora } from '@/domain/fechas'
import type { Rol } from '@/domain/tipos'
import { ChipEstado } from '@/components/chips'
import { BarraFiltros } from '@/components/entradas/filtros-documentos'

export const metadata = { title: 'Actas organolépticas — WMS LOGISALUD' }

const ICONO: Record<EstadoOrganoleptica, typeof CheckCircle2> = { BORRADOR: CircleDashed, PENDIENTE_DT: Clock, FIRMADA: CheckCircle2 }
const CLASE: Record<EstadoOrganoleptica, string> = { BORRADOR: 'border-gray-300 bg-gray-100 text-gray-800', PENDIENTE_DT: 'border-amber-300 bg-amber-50 text-amber-900', FIRMADA: 'border-green-200 bg-green-50 text-green-800' }

function Estado({ f }: { f: FilaOrganoleptica }) {
  const I = ICONO[f.estado]
  return (
    <span className="flex flex-wrap items-center gap-1.5">
      <span className={`inline-flex w-fit items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${CLASE[f.estado]}`} data-testid="estado-organoleptica"><I className="h-3.5 w-3.5" aria-hidden />{ETIQUETA_ESTADO_ORGANOLEPTICA[f.estado]}</span>
      {f.decision && <ChipEstado estado={f.decision} />}
    </span>
  )
}

function Acciones({ f, roles, prefijo }: { f: FilaOrganoleptica; roles: Rol[]; prefijo: string }) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      <a className="btn-secondary btn-sm" href={`${prefijo}/calidad/${f.id}/pdf`} target="_blank" rel="noopener" data-testid="ver-pdf"><Download className="h-4 w-4" aria-hidden />PDF</a>
      {puedeFirmarOrganoleptica(f, roles) && <Link className="btn-primary btn-sm" href={`/calidad/${f.id}`} data-testid="firmar"><PenLine className="h-4 w-4" aria-hidden />Firmar</Link>}
    </span>
  )
}

export default async function ActasOrganolepticas({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const ctx = await exigirContexto()
  if (!puedeVerListasDeActas(ctx.roles)) redirect('/')
  const filtros = leerFiltros(searchParams)
  const todas = filasOrganolepticas(await repositorio().expedientesDeIngreso())
  const filas = todas.filter((f) => cumpleFiltros(f, filtros))
  const prefijo = process.env.NEXT_PUBLIC_BASE_PATH ?? ''
  const estados = (Object.keys(ETIQUETA_ESTADO_ORGANOLEPTICA) as EstadoOrganoleptica[]).map((e) => ({ valor: e, etiqueta: ETIQUETA_ESTADO_ORGANOLEPTICA[e] }))

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-heading text-3xl font-semibold uppercase tracking-wide text-gray-900">Actas organolépticas</h1>
        <p className="mt-1 max-w-3xl text-gray-700">Una por producto y lote. Las llena la Asistente de Dirección Técnica y las firma Dirección Técnica cuando están listas para firma.</p>
      </header>
      <BarraFiltros ruta="/entradas/organolepticas" filtros={filtros} estados={estados} proveedores={proveedoresDe(todas)} total={todas.length} mostrados={filas.length} />

      {filas.length === 0 ? (
        <div className="card flex flex-col items-center gap-3 py-12 text-center" data-testid="organolepticas-vacio">
          <Inbox className="h-10 w-10 text-gray-400" aria-hidden />
          <p className="font-heading text-xl uppercase tracking-wide text-gray-800">{todas.length === 0 ? 'Todavía no hay actas organolépticas' : 'Ninguna acta con esos filtros'}</p>
          <p className="max-w-md text-sm text-gray-600">{todas.length === 0 ? 'Nacen al confirmar el ingreso: una por producto y lote.' : 'Prueba con otros filtros o quítalos.'}</p>
        </div>
      ) : (
        <>
          <ul className="space-y-3 md:hidden" data-testid="organolepticas-tarjetas">
            {filas.map((f) => (
              <li key={f.id} className="card space-y-2" data-testid="fila-organoleptica-lista">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="tabular font-medium text-gray-900"><FileText className="mr-1 inline h-4 w-4" aria-hidden />{f.numero}</p>
                    <Link href={`/entradas/${f.solicitudId}`} className="tabular text-sm text-gray-700 underline">{f.solicitudNumero}</Link>
                  </div>
                  <Estado f={f} />
                </div>
                <p className="text-sm text-gray-900">{f.producto} · lote {f.lote}</p>
                <p className="text-sm text-gray-700">{[f.proveedor, f.ocCodigo, f.guiaNumero ? `guía ${f.guiaNumero}` : undefined].filter(Boolean).join(' · ')}</p>
                <p className="text-xs text-gray-600">{formatoFechaHora(f.creadaEn)}</p>
                <Acciones f={f} roles={ctx.roles} prefijo={prefijo} />
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto rounded-lg border border-gray-200 bg-white md:block" data-testid="organolepticas-tabla">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase tracking-wide text-gray-600">
                <tr><th className="px-4 py-3 font-medium">Acta</th><th className="px-4 py-3 font-medium">Producto y lote</th><th className="px-4 py-3 font-medium">Proveedor</th><th className="px-4 py-3 font-medium">OC · guía</th><th className="px-4 py-3 font-medium">Estado</th><th className="px-4 py-3 font-medium">Creada</th><th className="px-4 py-3 font-medium"><span className="sr-only">Acciones</span></th></tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filas.map((f) => (
                  <tr key={f.id} data-testid="fila-organoleptica-lista">
                    <td className="px-4 py-3"><span className="tabular block font-medium text-gray-900">{f.numero}</span><Link href={`/entradas/${f.solicitudId}`} className="tabular text-xs text-gray-700 underline">{f.solicitudNumero}</Link></td>
                    <td className="max-w-xs px-4 py-3 text-gray-800">{f.producto}<span className="block text-xs text-gray-600">lote {f.lote}</span></td>
                    <td className="px-4 py-3 text-gray-800">{f.proveedor ?? '—'}</td>
                    <td className="tabular px-4 py-3 text-gray-700">{f.ocCodigo ?? '—'}{f.guiaNumero && <span className="block text-xs text-gray-600">guía {f.guiaNumero}</span>}</td>
                    <td className="px-4 py-3"><Estado f={f} /></td>
                    <td className="px-4 py-3 text-gray-600">{formatoFechaHora(f.creadaEn)}</td>
                    <td className="px-4 py-3"><Acciones f={f} roles={ctx.roles} prefijo={prefijo} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  )
}

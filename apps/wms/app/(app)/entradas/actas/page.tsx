import Link from 'next/link'
import { redirect } from 'next/navigation'
import { Ban, CheckCircle2, Download, FileText, Inbox, PenLine } from 'lucide-react'
import { exigirContexto } from '@/lib/contexto'
import { repositorio } from '@/services/repositorio-actual'
import { ETIQUETA_ROL_FIRMA, type EstadoActa } from '@/domain/entradas'
import {
  ETIQUETA_ESTADO_ACTA_RECEPCION, cumpleFiltros, filasActasRecepcion, leerFiltros, proveedoresDe, puedeFirmarActaRecepcion, puedeVerListasDeActas,
  type FilaActaRecepcion,
} from '@/domain/listas-documentos'
import { formatoFechaHora } from '@/domain/fechas'
import type { Rol } from '@/domain/tipos'
import { BarraFiltros } from '@/components/entradas/filtros-documentos'

export const metadata = { title: 'Actas de recepción — WMS LOGISALUD' }

const ICONO: Record<EstadoActa, typeof CheckCircle2> = { BORRADOR: PenLine, FIRMADA: CheckCircle2, ANULADA: Ban }
const CLASE: Record<EstadoActa, string> = { BORRADOR: 'border-amber-300 bg-amber-50 text-amber-900', FIRMADA: 'border-green-200 bg-green-50 text-green-800', ANULADA: 'border-red-200 bg-red-50 text-red-800' }

function Estado({ f }: { f: FilaActaRecepcion }) {
  const I = ICONO[f.estado]
  return (
    <span className="flex flex-col gap-0.5">
      <span className={`inline-flex w-fit items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${CLASE[f.estado]}`} data-testid="estado-acta"><I className="h-3.5 w-3.5" aria-hidden />{ETIQUETA_ESTADO_ACTA_RECEPCION[f.estado]}</span>
      {f.toca && <span className="text-xs text-gray-700">Le toca: {ETIQUETA_ROL_FIRMA[f.toca]} · {f.firmadas} de 4</span>}
    </span>
  )
}

function Acciones({ f, roles, prefijo }: { f: FilaActaRecepcion; roles: Rol[]; prefijo: string }) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      <a className="btn-secondary btn-sm" href={`${prefijo}/entradas/${f.solicitudId}/acta/${f.id}/pdf`} target="_blank" rel="noopener" data-testid="ver-pdf"><Download className="h-4 w-4" aria-hidden />PDF</a>
      {puedeFirmarActaRecepcion(f, roles) && <Link className="btn-primary btn-sm" href={`/entradas/${f.solicitudId}#acta`} data-testid="firmar"><PenLine className="h-4 w-4" aria-hidden />Firmar</Link>}
    </span>
  )
}

export default async function ActasRecepcion({ searchParams }: { searchParams: Record<string, string | string[] | undefined> }) {
  const ctx = await exigirContexto()
  if (!puedeVerListasDeActas(ctx.roles)) redirect('/')
  const filtros = leerFiltros(searchParams)
  const todas = filasActasRecepcion(await repositorio().expedientesDeIngreso())
  const filas = todas.filter((f) => cumpleFiltros(f, filtros))
  const prefijo = process.env.NEXT_PUBLIC_BASE_PATH ?? ''
  const estados = (Object.keys(ETIQUETA_ESTADO_ACTA_RECEPCION) as EstadoActa[]).map((e) => ({ valor: e, etiqueta: ETIQUETA_ESTADO_ACTA_RECEPCION[e] }))

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-heading text-3xl font-semibold uppercase tracking-wide text-gray-900">Actas de recepción</h1>
        <p className="mt-1 max-w-3xl text-gray-700">Todas las actas, con su solicitud. «Firmar» aparece solo cuando te toca; el expediente completo sigue en la solicitud.</p>
      </header>
      <BarraFiltros ruta="/entradas/actas" filtros={filtros} estados={estados} proveedores={proveedoresDe(todas)} total={todas.length} mostrados={filas.length} />

      {filas.length === 0 ? (
        <div className="card flex flex-col items-center gap-3 py-12 text-center" data-testid="actas-vacio">
          <Inbox className="h-10 w-10 text-gray-400" aria-hidden />
          <p className="font-heading text-xl uppercase tracking-wide text-gray-800">{todas.length === 0 ? 'Todavía no hay actas' : 'Ninguna acta con esos filtros'}</p>
          <p className="max-w-md text-sm text-gray-600">{todas.length === 0 ? 'El acta nace en la solicitud, cuando se verificó lo que llegó.' : 'Prueba con otros filtros o quítalos.'}</p>
        </div>
      ) : (
        <>
          <ul className="space-y-3 md:hidden" data-testid="actas-tarjetas">
            {filas.map((f) => (
              <li key={f.id} className="card space-y-2" data-testid="fila-acta">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="tabular font-medium text-gray-900"><FileText className="mr-1 inline h-4 w-4" aria-hidden />{f.numero}</p>
                    <Link href={`/entradas/${f.solicitudId}`} className="tabular text-sm text-gray-700 underline">{f.solicitudNumero}</Link>
                  </div>
                  <Estado f={f} />
                </div>
                <p className="text-sm text-gray-700">{[f.proveedor, f.ocCodigo, f.guiaNumero ? `guía ${f.guiaNumero}` : undefined].filter(Boolean).join(' · ')}</p>
                <p className="truncate text-sm text-gray-600">{f.productos.join(' · ')}</p>
                <p className="text-xs text-gray-600">{formatoFechaHora(f.generadaEn)}</p>
                <Acciones f={f} roles={ctx.roles} prefijo={prefijo} />
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto rounded-lg border border-gray-200 bg-white md:block" data-testid="actas-tabla">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase tracking-wide text-gray-600">
                <tr><th className="px-4 py-3 font-medium">Acta</th><th className="px-4 py-3 font-medium">Proveedor</th><th className="px-4 py-3 font-medium">Productos</th><th className="px-4 py-3 font-medium">OC · guía</th><th className="px-4 py-3 font-medium">Estado</th><th className="px-4 py-3 font-medium">Generada</th><th className="px-4 py-3 font-medium"><span className="sr-only">Acciones</span></th></tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {filas.map((f) => (
                  <tr key={f.id} data-testid="fila-acta">
                    <td className="px-4 py-3"><span className="tabular block font-medium text-gray-900">{f.numero}</span><Link href={`/entradas/${f.solicitudId}`} className="tabular text-xs text-gray-700 underline">{f.solicitudNumero}</Link></td>
                    <td className="px-4 py-3 text-gray-800">{f.proveedor ?? '—'}</td>
                    <td className="max-w-xs px-4 py-3 text-gray-700"><span className="line-clamp-2">{f.productos.join(' · ')}</span></td>
                    <td className="tabular px-4 py-3 text-gray-700">{f.ocCodigo ?? '—'}{f.guiaNumero && <span className="block text-xs text-gray-600">guía {f.guiaNumero}</span>}</td>
                    <td className="px-4 py-3"><Estado f={f} /></td>
                    <td className="px-4 py-3 text-gray-600">{formatoFechaHora(f.generadaEn)}</td>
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

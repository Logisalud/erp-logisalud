import Link from 'next/link'
import { ArrowRight, FilePlus2, FileSearch, Inbox } from 'lucide-react'
import { exigirContexto } from '@/lib/contexto'
import { repositorio } from '@/services/repositorio-actual'
import { ETIQUETA_TIPO_INGRESO, puedePrepararSolicitud } from '@/domain/entradas'
import type { SolicitudResumen } from '@/domain/entradas-vistas'
import { formatoFechaHora } from '@/domain/fechas'
import { EstadoSincronizacion } from '@/components/entradas/estado-sincronizacion'
import { sincronizarOcsAlAbrir } from '@/lib/sincronizar-ocs'
import { ChipPaso, ChipTipoIngreso } from '@/components/entradas/chips-entradas'
import { PILDORA_ACTIVA, PILDORA_INACTIVA_HOVER } from '@/components/estilos-opcion'
import { BarraFiltros } from '@/components/entradas/filtros-documentos'
import { cumpleFiltros, filtrableSolicitud, hayFiltros, leerFiltros } from '@/domain/listas-documentos'

export const metadata = { title: 'Entradas — WMS LOGISALUD' }

const FILTROS: { clave: string; etiqueta: string; cuando: ((s: SolicitudResumen) => boolean) | null }[] = [
  { clave: 'todas', etiqueta: 'Todas', cuando: null },
  { clave: 'autorizar', etiqueta: 'Por autorizar', cuando: (s) => s.paso === 'POR_AUTORIZAR' },
  { clave: 'llegar', etiqueta: 'Por llegar', cuando: (s) => s.paso === 'POR_LLEGAR' },
  { clave: 'recepcion', etiqueta: 'En recepción', cuando: (s) => ['VERIFICANDO', 'ACTA', 'FIRMAS', 'CONFIRMAR'].includes(s.paso) },
  { clave: 'cerradas', etiqueta: 'Cerradas', cuando: (s) => s.paso === 'CERRADA' },
  { clave: 'compras', etiqueta: 'Por registrar en Compras', cuando: (s) => s.registroCompras === 'FALTA' || s.registroCompras === 'NO_COINCIDE' },
]

export default async function Entradas({ searchParams }: { searchParams: Record<string, string | string[] | undefined> & { f?: string } }) {
  const ctx = await exigirContexto()
  const sincronizacion = await sincronizarOcsAlAbrir(ctx)
  const ingresos = await repositorio().listarSolicitudes()
  const filtro = FILTROS.find((f) => f.clave === searchParams.f) ?? FILTROS[0]
  // Búsqueda y filtros (proveedor, producto, OC, guía, fechas): sobre la solicitud completa, solo cuando se piden (0072). El estado son las píldoras.
  const filtros = { ...leerFiltros(searchParams), estado: undefined }
  const pasan = hayFiltros(filtros)
    ? new Set((await repositorio().expedientesDeIngreso()).filter((d) => cumpleFiltros(filtrableSolicitud(d), filtros)).map((d) => d.id))
    : null
  const porPildora = filtro.cuando ? ingresos.filter(filtro.cuando) : ingresos
  const lista = pasan ? porPildora.filter((i) => pasan.has(i.id)) : porPildora
  const proveedores = [...new Set(ingresos.map((i) => i.contraparte).filter((p): p is string => !!p))].sort((a, b) => a.localeCompare(b, 'es'))
  const puedeCrear = puedePrepararSolicitud(ctx.roles)
  const num = (n: number) => n.toLocaleString('es-PE')

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-heading text-3xl font-semibold uppercase tracking-wide text-gray-900">Solicitudes de ingreso</h1>
          <p className="mt-1 text-gray-700">Primero se anuncia con una solicitud; cuando llega, se verifica contra ella, se firma el acta y recién ahí nace el inventario.</p>
        </div>
        <div className="flex flex-wrap gap-3">
        <Link href="/entradas/oc" className="btn-secondary" data-testid="ocs-piloto-enlace"><FileSearch className="h-5 w-5" aria-hidden />Órdenes de compra del piloto</Link>
        {puedeCrear && <Link href="/entradas/nuevo" className="btn-primary" data-testid="nuevo-ingreso"><FilePlus2 className="h-5 w-5" aria-hidden />Nueva solicitud</Link>}
        </div>
      </header>
      <EstadoSincronizacion r={sincronizacion} />

      <BarraFiltros ruta="/entradas" filtros={filtros} proveedores={proveedores} conservar={{ f: filtro.clave === 'todas' ? undefined : filtro.clave }} total={porPildora.length} mostrados={lista.length} />

      <nav aria-label="Filtrar entradas" className="flex flex-wrap gap-2">
        {FILTROS.map((f) => {
          const on = f.clave === filtro.clave
          const n = f.cuando ? ingresos.filter(f.cuando).length : ingresos.length
          return (
            <Link key={f.clave} href={f.clave === 'todas' ? '/entradas' : `/entradas?f=${f.clave}`} aria-current={on ? 'true' : undefined}
              className={`inline-flex min-h-11 items-center gap-2 rounded-full border px-4 text-sm font-medium transition duration-fast ${on ? PILDORA_ACTIVA : PILDORA_INACTIVA_HOVER}`}>
              {f.etiqueta}<span className="tabular text-xs text-gray-600">{n}</span>
            </Link>
          )
        })}
      </nav>

      {lista.length === 0 ? (
        <div className="card flex flex-col items-center gap-3 py-12 text-center" data-testid="entradas-vacio">
          <Inbox className="h-10 w-10 text-gray-400" aria-hidden />
          <p className="font-heading text-xl uppercase tracking-wide text-gray-800">{ingresos.length === 0 ? 'Todavía no hay solicitudes' : 'Nada en esta lista'}</p>
          <p className="max-w-md text-sm text-gray-600">{ingresos.length === 0 ? 'Cuando se anuncie mercadería, la solicitud empieza aquí: compra local, devolución o ingreso de cliente.' : 'Prueba con otro filtro.'}</p>
          {puedeCrear && ingresos.length === 0 && <Link href="/entradas/nuevo" className="btn-primary">Preparar la primera solicitud</Link>}
        </div>
      ) : (
        <>
          <ul className="space-y-3 md:hidden" data-testid="entradas-tarjetas">
            {lista.map((i) => (
              <li key={i.id}>
                <Link href={`/entradas/${i.id}`} className="card block transition duration-fast hover:shadow-md">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="tabular truncate font-medium text-gray-900">{i.numero}</p>
                      <p className="truncate text-sm text-gray-600">{[i.referencia ?? ETIQUETA_TIPO_INGRESO[i.tipo], i.contraparte ?? i.propietario].join(' · ')}</p>
                    </div>
                    <p className="tabular shrink-0 text-right"><span className="block font-heading text-xl font-semibold">{num(i.unidades)}</span><span className="block text-[11px] text-gray-600">unidades</span></p>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-1.5"><ChipTipoIngreso tipo={i.tipo} /><ChipPaso paso={i.paso} tipo={i.tipo} />{i.conDiferencias && <span className="text-xs font-medium text-amber-900">con cambios</span>}{i.alertasAbiertas > 0 && <span className="text-xs font-medium text-amber-900">{i.alertasAbiertas} {i.alertasAbiertas === 1 ? 'alerta' : 'alertas'}</span>}</div>
                </Link>
              </li>
            ))}
          </ul>

          <div className="hidden overflow-hidden rounded-lg border border-gray-200 bg-white md:block" data-testid="entradas-tabla">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-gray-200 bg-gray-50 text-xs uppercase tracking-wide text-gray-600">
                <tr><th className="px-4 py-3 font-medium">Solicitud</th><th className="px-4 py-3 font-medium">Tipo</th><th className="px-4 py-3 font-medium">Propietario</th><th className="px-4 py-3 text-right font-medium">Unidades</th><th className="px-4 py-3 font-medium">Paso</th><th className="px-4 py-3 font-medium">Acta</th><th className="px-4 py-3 font-medium">Preparada</th><th className="w-8" /></tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {lista.map((i) => (
                  <tr key={i.id} className="transition duration-fast hover:bg-gray-50">
                    <td className="px-4 py-3"><Link href={`/entradas/${i.id}`} className="block hover:underline"><span className="tabular font-medium text-gray-900">{i.numero}</span><span className="block text-xs text-gray-600">{[i.referencia, i.contraparte].filter(Boolean).join(' · ')}</span></Link></td>
                    <td className="px-4 py-3"><ChipTipoIngreso tipo={i.tipo} /></td>
                    <td className="px-4 py-3 text-gray-800">{i.propietario}</td>
                    <td className="tabular px-4 py-3 text-right text-gray-900">{num(i.unidades)}<span className="block text-xs text-gray-600">{i.productos} {i.productos === 1 ? 'producto' : 'productos'}</span></td>
                    <td className="px-4 py-3"><ChipPaso paso={i.paso} tipo={i.tipo} />{i.conDiferencias && <span className="mt-1 block text-xs text-gray-600">La cantidad final difiere de la inicial</span>}{i.alertasAbiertas > 0 && <span className="mt-1 block text-xs font-medium text-amber-900">{i.alertasAbiertas} {i.alertasAbiertas === 1 ? 'alerta abierta' : 'alertas abiertas'}</span>}</td>
                    <td className="tabular px-4 py-3 text-gray-700">{i.actaNumero ?? '—'}</td>
                    <td className="px-4 py-3 text-gray-600">{formatoFechaHora(i.creadoEn)}</td>
                    <td className="px-2"><ArrowRight className="h-4 w-4 text-gray-400" aria-hidden /></td>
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

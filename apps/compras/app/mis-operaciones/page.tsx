import Link from 'next/link'
import { Encabezado } from '@/components/nav'
import { Money } from '@/components/money'
import { ChipEstado } from '@/components/chip-estado'
import { listarMisOperaciones } from '@/services/mis-operaciones'
import { listarAportes, puedeRegistrarAporte } from '@/services/aportes-accionista'
import { totalesPorMoneda } from '@/domain/aporte-accionista'
import { perfilActual } from '@logisalud/auth/server'
import {
  ETIQUETA_ESTADO_PAGO, ETIQUETA_TIPO_OPERACION, filtrarOperaciones, leerFiltroOperaciones,
  referenciasDisponibles, type FilaOperacion, type TonoEstado,
} from '@/domain/mis-operaciones'
import type { ColorEstado } from '@/domain/ordenes-unificadas'
import { VerVoucher } from '../cuentas-por-pagar/[id]/ver-voucher'

export const dynamic = 'force-dynamic'

/**
 * Todo lo que creó la persona que está mirando, de los seis tipos, en una
 * sola tabla. No repite el trabajo del Dashboard (que prioriza lo que
 * necesita atención en toda la empresa): acá la pregunta es "¿en qué quedó
 * lo MÍO?".
 */
export default async function MisOperaciones({
  searchParams,
}: { searchParams: { ref?: string; q?: string } }) {
  const todas = await listarMisOperaciones()
  const filtro = leerFiltroOperaciones(searchParams)
  const filas = filtrarOperaciones(todas, filtro)
  const referencias = referenciasDisponibles(todas)
  const hayFiltro = !!filtro.referencia || !!filtro.busqueda
  // Los aportes de accionista van en su PROPIA sección, no mezclados en la
  // tabla de arriba: ahí todo tiene un "¿ya se pagó?" y en un aporte esa
  // pregunta no existe — no hay nada que pagar, nunca. Solo la ve quien
  // puede registrarlos.
  const perfil = await perfilActual()
  const aportes = puedeRegistrarAporte(perfil) ? await listarAportes() : []

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <Encabezado titulo="Mis operaciones" atras={{ href: '/', texto: 'Compras y Pagos' }} />

      {/* Filtro (Arlette, 2026-12-21): por GET, sin `action` — uno a mano
          perdería el basePath /compras. El buscador también mira el detalle,
          así "Otros gastos autorizados" se puede buscar por lo que se pagó. */}
      {todas.length > 0 ? (
        <form className="card mb-4 flex flex-wrap items-end gap-3">
          <label className="block min-w-[200px] text-sm">
            <span className="text-gray-600">Proveedor / Categoría</span>
            <select
              name="ref" defaultValue={filtro.referencia}
              className="mt-1 min-h-12 w-full rounded-md border border-gray-300 bg-white px-3"
            >
              <option value="">Todos</option>
              {referencias.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
          </label>
          <label className="block min-w-[200px] flex-1 text-sm">
            <span className="text-gray-600">Buscar</span>
            <input
              type="search" name="q" defaultValue={filtro.busqueda}
              placeholder="Código, proveedor o qué se pagó"
              className="mt-1 min-h-12 w-full rounded-md border border-gray-300 px-3"
            />
          </label>
          <button type="submit" className="btn-secondary">Filtrar</button>
          {hayFiltro ? (
            <Link href="/mis-operaciones" className="self-center text-sm text-gray-600 underline">Quitar filtros</Link>
          ) : null}
        </form>
      ) : null}

      {todas.length === 0 ? (
        <p className="card text-sm text-gray-600">
          Todavía no creaste ninguna orden, pago directo, anticipo ni reembolso. Cuando lo hagas, van
          a aparecer todos aquí con su estado.
        </p>
      ) : filas.length === 0 ? (
        <p className="card text-sm text-gray-600">Nada coincide con este filtro.</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 bg-gray-50 text-left text-gray-500">
                <th className="px-3 py-2 font-medium">Tipo</th>
                <th className="px-3 py-2 font-medium">Código</th>
                <th className="px-3 py-2 font-medium">Creada</th>
                <th className="px-3 py-2 font-medium">Proveedor / Categoría</th>
                <th className="px-3 py-2 text-right font-medium">Monto</th>
                <th className="px-3 py-2 font-medium">Estado</th>
                <th className="px-3 py-2 font-medium">Próximo paso</th>
                <th className="px-3 py-2 font-medium">¿Pagado?</th>
                <th className="px-3 py-2 font-medium">Voucher</th>
                <th className="px-3 py-2 font-medium">Acción</th>
              </tr>
            </thead>
            <tbody>
              {filas.map((f) => (
                <tr key={`${f.tipo}-${f.id}`} className="border-b border-gray-100 last:border-0 hover:bg-gray-50">
                  <td className="px-3 py-2 whitespace-nowrap">{ETIQUETA_TIPO_OPERACION[f.tipo]}</td>
                  <td className="px-3 py-2">
                    <Link href={f.href} className="font-medium text-logisalud-teal underline">
                      {f.codigo}
                    </Link>
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">{f.fechaCreacion.slice(0, 10)}</td>
                  <td className="px-3 py-2 max-w-[260px]">
                    <span className="block truncate">{f.referencia ?? '—'}</span>
                    {/* Qué se pagó: "Otros gastos autorizados" solo no dice nada.
                        Completo en el title cuando no entra. */}
                    {f.detalle ? (
                      <span className="block truncate text-xs text-gray-500" title={f.detalle}>{f.detalle}</span>
                    ) : null}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    <Money valor={f.monto} moneda={f.moneda} />
                  </td>
                  <td className="px-3 py-2">
                    {/* El motivo del rechazo/anulación viaja en el title: la
                        columna no puede crecer, pero el porqué no se pierde. */}
                    <span title={f.motivoCorte ?? undefined}>
                      <ChipEstado texto={f.estadoTexto} color={COLOR_POR_TONO[f.estadoTono]} />
                    </span>
                  </td>
                  <td className="px-3 py-2 text-gray-600">{f.proximoPaso}</td>
                  <td className="px-3 py-2">{ETIQUETA_ESTADO_PAGO[f.pagado]}</td>
                  <td className="px-3 py-2">
                    <CeldaVoucher voucher={f.voucher} />
                  </td>
                  <td className="px-3 py-2">
                    <Link href={f.href} className="text-logisalud-teal underline">Ver detalle</Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {aportes.length > 0 ? <SeccionAportes aportes={aportes} /> : null}
    </main>
  )
}

/**
 * Aportes de accionista: gastos propios que NO se reclaman. Sección aparte y
 * con su propia explicación, porque si se leyeran como una fila más de
 * arriba parecerían algo que la empresa todavía debe.
 */
function SeccionAportes({
  aportes,
}: {
  aportes: Awaited<ReturnType<typeof listarAportes>>
}) {
  const totales = totalesPorMoneda(aportes)
  return (
    <section className="mt-8">
      <h2 className="font-heading text-lg">Mis aportes de accionista</h2>
      <p className="mb-3 mt-1 text-sm text-gray-600">
        Gastos que pagaste de tu bolsillo y no reclamaste.{' '}
        <strong>No son deuda de la empresa</strong> y no entran a ninguna propuesta de pago —
        Contabilidad los asienta como aporte de capital.{' '}
        <Link href="/aportes-accionista" className="text-logisalud-teal underline">
          Ver todos
        </Link>
      </p>

      <div className="card mb-3">
        <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">
          Total aportado
        </span>
        <span className="ml-3 font-heading text-lg tabular-nums">
          {totales.length === 0
            ? '—'
            : totales.map((t) => (
                <span key={t.moneda} className="ml-3">
                  <Money valor={t.monto} moneda={t.moneda} />
                </span>
              ))}
        </span>
      </div>

      <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200 bg-gray-50 text-left text-gray-500">
              <th className="px-3 py-2 font-medium">Código</th>
              <th className="px-3 py-2 font-medium">Fecha</th>
              <th className="px-3 py-2 font-medium">Categoría</th>
              <th className="px-3 py-2 font-medium">Descripción</th>
              <th className="px-3 py-2 text-right font-medium">Monto</th>
            </tr>
          </thead>
          <tbody>
            {aportes.slice(0, 10).map((a) => (
              <tr key={a.id} className="border-b border-gray-100 last:border-0">
                <td className="px-3 py-2 whitespace-nowrap font-medium">{a.codigo}</td>
                <td className="px-3 py-2 whitespace-nowrap text-gray-600">{a.fecha}</td>
                <td className="px-3 py-2 whitespace-nowrap">{a.categoria}</td>
                <td className="px-3 py-2 max-w-[280px] truncate" title={a.descripcion}>
                  {a.descripcion}
                </td>
                <td className="px-3 py-2 text-right tabular-nums">
                  <Money valor={a.monto} moneda={a.moneda} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {aportes.length > 10 ? (
        <p className="mt-2 text-xs text-gray-500">
          Se muestran los 10 más recientes de {aportes.length}.
        </p>
      ) : null}
    </section>
  )
}

const COLOR_POR_TONO: Record<TonoEstado, ColorEstado> = {
  pendiente: 'ambar',
  aprobado: 'teal',
  rechazado: 'rojo',
  anulado: 'rojo',
  neutro: 'gris',
}

function CeldaVoucher({ voucher }: { voucher: FilaOperacion['voucher'] }) {
  if (voucher.tipo === 'ninguno') return <span className="text-gray-400">—</span>
  if (voucher.tipo === 'archivo') return <VerVoucher storagePath={voucher.storagePath} etiqueta="Ver voucher" />
  if (voucher.tipo === 'sin_adjunto') {
    return <span className="text-xs text-amber-700">sin voucher adjunto</span>
  }
  return (
    <Link href={voucher.href} className="text-logisalud-teal underline">
      Ver los pagos
    </Link>
  )
}

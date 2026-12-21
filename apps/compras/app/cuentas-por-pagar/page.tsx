import Link from 'next/link'
import { Encabezado } from '@/components/nav'
import { listarVistaCuentasPorPagar } from '@/services/obligaciones'
import { TablaObligaciones } from '@/components/tabla-obligaciones'
import { ChipFiltro as Chip } from '@/components/chip-filtro'
import { perfilActual } from '@logisalud/auth/server'
import { ConformidadEnLote } from './conformidad-en-lote'
import {
  querystringDeFiltro, resolverFiltroCuentasPorPagar, type FiltroCuentasPorPagar,
} from '@/domain/filtros-cuentas-por-pagar'
import { ETIQUETA_ESTADO, ESTADOS_OBLIGACION } from '@/domain/obligacion'
import { CATEGORIAS_ESTADO, ETIQUETA_CATEGORIA } from '@/domain/categorias-estado-obligacion'
import { hoyLima } from '@/domain/fecha'

export const dynamic = 'force-dynamic'

/**
 * El índice de obligaciones, en tabla y no en tarjetas: son hasta 200 filas
 * de nueve orígenes distintos y lo que se hace acá es ESCANEAR — buscar una
 * fila, comparar montos, ver qué venció. Mismo criterio que "Mis
 * operaciones" y "Pendientes de aprobar".
 *
 * Los filtros van por CATEGORÍA de estado (6) y no por estado técnico (10):
 * nadie recorre diez chips para encontrar "lo que falta pagar". La precisión
 * no se pierde — cada fila muestra su estado exacto, y "Ver todos los
 * estados" despliega los diez para cuando Contabilidad necesite el detalle.
 *
 * Acá NO se paga: el pago vive en la propuesta aprobada, y ofrecerlo por
 * fila haría que armar y aprobar el lote pasen a ser opcionales (regla de
 * oro, sección 4 del documento maestro). La columna "Lote" es el camino
 * hacia donde sí se paga.
 */
export default async function CuentasPorPagar({
  searchParams,
}: {
  searchParams: {
    estado?: string; categoria?: string; listas?: string; pendientes?: string; avanzado?: string; q?: string
  }
}) {
  // El filtro se resuelve en el dominio para que la descarga a Excel baje
  // exactamente estas filas y no una reconstrucción parecida.
  const filtro = resolverFiltroCuentasPorPagar(searchParams)
  const { estadoExacto, categoria, soloListas, soloPendientes, verAvanzado, sinFiltro, busqueda } = filtro
  // Los chips conservan lo buscado: "DIMEXA" y después "Pagada" es DIMEXA pagada.
  const conBusqueda = (href: string) =>
    busqueda ? `${href}${href.includes('?') ? '&' : '?'}q=${encodeURIComponent(busqueda)}` : href

  const obligaciones = await listarVistaCuentasPorPagar(filtro)
  const hoy = hoyLima()

  // La conformidad en lote solo se ofrece donde tiene sentido: el chip
  // «En revisión» son exactamente las registradas y observadas, que son
  // las únicas que pueden pasar a conforme. En cualquier otro recorte la
  // tabla va sin checkboxes — ofrecer una acción que después falla fila
  // por fila es peor que no ofrecerla.
  //
  // El permiso se vuelve a mirar en el servidor por cada obligación: esto
  // decide qué se dibuja, no quién puede aprobar.
  const perfil = await perfilActual()
  const puedeDarConformidad =
    perfil?.area === 'admin' || (perfil?.area === 'contabilidad' && perfil?.rol === 'admin')
  const enLote = puedeDarConformidad && categoria === 'en_revision' && obligaciones.length > 0

  return (
    <main className="mx-auto max-w-7xl px-4 py-8">
      <Encabezado titulo="Registros — Cuentas por Pagar" atras={{ href: '/', texto: 'Módulos' }} />

      <div className="mb-5 flex flex-wrap gap-2">
        <Link href="/cuentas-por-pagar/propuestas" className="btn-primary w-full sm:w-auto">
          Propuestas de pago
        </Link>
        {/* Decía "Ver reportes" y llevaba a UN reporte, no al índice — el
            nombre engañaba. Ahora lleva al Dashboard, que es donde quedó ese
            contenido, y se llama igual que allá. */}
        <Link href="/dashboard" className="btn-secondary w-full sm:w-auto">
          Qué necesita atención
        </Link>
        <Link href="/reportes" className="btn-secondary w-full sm:w-auto">
          Ver reportes
        </Link>
        {/* Baja lo que se está viendo, con los filtros puestos — mismas
            columnas que la tabla, no un recorte distinto. */}
        <a
          href={`${process.env.NEXT_PUBLIC_BASE_PATH ?? ''}/cuentas-por-pagar/descargar${querystringDeFiltro(filtro)}`}
          className="btn-secondary w-full sm:w-auto"
        >
          Exportar a Excel
        </a>
      </div>

      {/* Buscar va por GET a la misma página (sin `action`: uno a mano
          perdería el basePath /compras). El resultado queda en la URL
          (se comparte, se recarga) y el Excel baja lo mismo. Conserva el
          chip elegido. */}
      <form className="mb-3 flex flex-wrap gap-2">
        {soloListas ? <input type="hidden" name="listas" value="1" /> : null}
        {soloPendientes ? <input type="hidden" name="pendientes" value="1" /> : null}
        {estadoExacto ? <input type="hidden" name="estado" value={estadoExacto} /> : null}
        {categoria ? <input type="hidden" name="categoria" value={categoria} /> : null}
        <input
          type="search"
          name="q"
          defaultValue={busqueda ?? ''}
          placeholder="Proveedor, beneficiario, RUC, código o N° de factura"
          className="min-h-12 flex-1 rounded-md border border-gray-300 bg-white px-3 sm:max-w-md"
        />
        <button type="submit" className="btn-secondary">Buscar</button>
        {busqueda ? (
          <Link href={querystringSinBusqueda(filtro)} className="self-center text-sm text-gray-600 underline">
            Quitar búsqueda
          </Link>
        ) : null}
      </form>

      <div className="mb-2 flex flex-wrap gap-2 text-sm">
        <Chip etiqueta="💸 Listas para pagar" activo={soloListas} href={conBusqueda('/cuentas-por-pagar?listas=1')} />
        {/* Entre "Listas para pagar" y "Todas": es el recorte que más se
            usa para trabajar y para bajar a Excel — todo lo que todavía
            debe plata, sin que lo pagado del año lo entierre. */}
        <Chip
          etiqueta="Sin pagar"
          activo={soloPendientes}
          href={conBusqueda('/cuentas-por-pagar?pendientes=1')}
        />
        <Chip etiqueta="Todas" activo={sinFiltro} href={conBusqueda('/cuentas-por-pagar')} />
        {CATEGORIAS_ESTADO.map((c) => (
          <Chip
            key={c}
            etiqueta={ETIQUETA_CATEGORIA[c]}
            activo={categoria === c}
            href={conBusqueda(`/cuentas-por-pagar?categoria=${c}`)}
          />
        ))}
      </div>

      {/* El detalle técnico existe pero no estorba: quien lo necesita lo
          abre, y no es la vista por defecto. */}
      {verAvanzado ? (
        <div className="mb-4 rounded-md border border-gray-200 bg-gray-50 p-3">
          <p className="mb-2 text-xs font-medium uppercase text-gray-500">Estados técnicos</p>
          <div className="flex flex-wrap gap-2 text-sm">
            {ESTADOS_OBLIGACION.map((e) => (
              <Chip
                key={e}
                etiqueta={ETIQUETA_ESTADO[e]}
                activo={estadoExacto === e}
                href={conBusqueda(`/cuentas-por-pagar?estado=${e}`)}
              />
            ))}
          </div>
          <Link href="/cuentas-por-pagar" className="mt-2 inline-block text-xs text-gray-500 underline">
            Ocultar estados técnicos
          </Link>
        </div>
      ) : (
        <div className="mb-4">
          <Link href="/cuentas-por-pagar?avanzado=1" className="text-xs text-gray-500 underline">
            Ver todos los estados
          </Link>
        </div>
      )}

      {sinFiltro ? (
        <p className="mb-3 text-xs text-gray-500">
          No se muestran las rechazadas ni las anuladas — están en el chip &ldquo;No procede&rdquo;.
        </p>
      ) : null}

      {obligaciones.length === 0 ? (
        <p className="card text-sm text-gray-600">
          {busqueda
            ? `Nada coincide con “${busqueda}” en este filtro.`
            : soloListas
              ? 'No hay nada listo para pagar: ninguna obligación está en una propuesta aprobada pendiente de desembolso.'
              : 'No hay obligaciones para este filtro.'}
        </p>
      ) : enLote ? (
        <ConformidadEnLote filas={obligaciones} hoy={hoy} />
      ) : (
        <TablaObligaciones filas={obligaciones} hoy={hoy} />
      )}
    </main>
  )
}

/** La misma vista, sin lo buscado. */
function querystringSinBusqueda(filtro: FiltroCuentasPorPagar): string {
  return `/cuentas-por-pagar${querystringDeFiltro({ ...filtro, busqueda: null })}`
}

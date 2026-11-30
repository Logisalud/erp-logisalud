import Link from "next/link";
import { redirect } from "next/navigation";
import { Breadcrumb } from "@/components/breadcrumb";
import { getCurrentUser } from "@/lib/auth/session";
import { displayNombreProducto } from "@/domain/products";
import {
  getStockResumen,
  listStockLotes,
  normalizarStockOrden,
  STOCK_PAGE_SIZE,
  type StockOrden,
} from "@/services/stock";

/**
 * Consulta de stock, de sólo lectura, para cualquier rol.
 *
 * El vendedor necesita responder "¿cuánto hay de esto?" antes de
 * ofrecérselo a un cliente, y hasta ahora el stock vivía dentro de
 * Maestros, que sólo ve el administrador. Se muestra por LOTE, tal cual
 * está en el almacén: el mismo producto puede tener varios, cada uno con
 * su vencimiento.
 */
export default async function StockPage({
  searchParams,
}: {
  searchParams: { q?: string; pagina?: string; orden?: string; excel?: string };
}) {
  const busqueda = (searchParams.q ?? "").trim();
  const pagina = Math.max(1, Number(searchParams.pagina ?? "1") || 1);
  // Alfabético por defecto: es cómo busca un vendedor cuando el cliente le
  // nombra un producto. Los órdenes por vencimiento y por proveedor siguen
  // a un clic.
  const orden = normalizarStockOrden(searchParams.orden);

  // La sesión se comprueba ANTES de consultar, y no en paralelo: el layout
  // también manda a /login sin sesión, pero en el App Router el layout y la
  // página se renderizan a la vez, así que su redirect no frena estas
  // consultas. Sin sesión salían como `anon`, y `anon` no tiene permiso
  // sobre la vista `stock_levels`: eso no es una fila menos, es un error que
  // le ganaba al redirect y dejaba la pantalla de "No se pudo cargar" en vez
  // de mandar a iniciar sesión otra vez. Le pasaba a un vendedor cuya sesión
  // se vencía estando adentro.
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const [resumen, page] = await Promise.all([
    getStockResumen(),
    listStockLotes({ busqueda, pagina, orden }),
  ]);

  const esAdmin = user.roles.includes("administrador");
  const href = (cambios: { pagina?: number; orden?: StockOrden }) => {
    const params = new URLSearchParams();
    if (busqueda) params.set("q", busqueda);
    const ordenFinal = cambios.orden ?? orden;
    if (ordenFinal !== "producto") params.set("orden", ordenFinal);
    const nPagina = cambios.pagina ?? 1;
    if (nPagina > 1) params.set("pagina", String(nPagina));
    const qs = params.toString();
    return qs ? `/stock?${qs}` : "/stock";
  };

  // El Excel sale de lo que se está mirando: mismo filtro, mismo orden, sin
  // la página. Si saliera de otro criterio que la tabla, habría dos
  // verdades del mismo stock.
  const hrefExcel = (() => {
    const params = new URLSearchParams();
    if (busqueda) params.set("q", busqueda);
    if (orden !== "producto") params.set("orden", orden);
    const qs = params.toString();
    return qs ? `/stock/excel?${qs}` : "/stock/excel";
  })();

  return (
    <div className="flex flex-col gap-6">
      <div>
        <Breadcrumb items={[{ label: "Stock" }]} />
        <h2 className="text-xl font-semibold">Stock disponible</h2>
        <p className="mt-1 text-sm text-gray-600">
          Lo que hay en almacén, por lote. Se puede ordenar por producto, por lo que vence
          primero o por proveedor, y buscar por código, nombre o proveedor. Es sólo de consulta:
          la carga la hace un administrador desde el importador. Se puede descargar en Excel, con
          lo que estés viendo: si buscaste algo, el archivo sale filtrado igual.
          {resumen.ultimaActualizacion && (
            <>
              {" "}
              Última carga:{" "}
              <span className="cifra">
                {new Date(resumen.ultimaActualizacion).toLocaleString("es-PE", {
                  timeZone: "America/Lima",
                })}
              </span>
              .
            </>
          )}
        </p>
      </div>

      {searchParams.excel === "error" && (
        <p className="aviso-error" role="alert">
          <span aria-hidden>✕</span>
          <span>No se pudo armar el Excel del stock. Volvé a intentarlo.</span>
        </p>
      )}

      <div className="grid grid-cols-3 gap-3">
        <div className="card p-4">
          <p className="cifra text-lg font-semibold">{resumen.productos.toLocaleString("es-PE")}</p>
          <p className="text-xs text-gray-600">Productos con stock</p>
        </div>
        <div className="card p-4">
          <p className="cifra text-lg font-semibold">{resumen.lotes.toLocaleString("es-PE")}</p>
          <p className="text-xs text-gray-600">Lotes</p>
        </div>
        <div className="card p-4">
          <p className="cifra text-lg font-semibold">{resumen.unidades.toLocaleString("es-PE")}</p>
          <p className="text-xs text-gray-600">Unidades</p>
        </div>
      </div>

      {/*
        Formulario GET, sin JavaScript: la búsqueda queda en la URL, así que
        se puede compartir o recargar, y funciona igual con la señal mala
        del celular en la calle.
      */}
      <form method="get" className="flex flex-col gap-2 sm:flex-row">
        <label className="sr-only" htmlFor="q">
          Buscar por código, nombre de producto o proveedor
        </label>
        <input
          id="q"
          name="q"
          defaultValue={busqueda}
          placeholder="Código o nombre del producto…"
          className="campo flex-1"
        />
        {/* El orden viaja con la búsqueda: buscar no lo pierde. */}
        {orden !== "producto" && <input type="hidden" name="orden" value={orden} />}
        <button type="submit" className="btn-secondary sm:w-40">
          Buscar
        </button>
      </form>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-slate-600">Ordenar por:</span>
        <Link
          href={href({ orden: "producto" })}
          aria-current={orden === "producto" ? "true" : undefined}
          className={
            orden === "producto"
              ? "rounded-lg bg-logisalud-teal/15 px-3 py-1.5 font-medium text-[#1c6d71]"
              : "rounded-lg px-3 py-1.5 text-slate-600 hover:bg-slate-100"
          }
        >
          Producto (A-Z)
        </Link>
        <Link
          href={href({ orden: "vencimiento" })}
          aria-current={orden === "vencimiento" ? "true" : undefined}
          className={
            orden === "vencimiento"
              ? "rounded-lg bg-logisalud-teal/15 px-3 py-1.5 font-medium text-[#1c6d71]"
              : "rounded-lg px-3 py-1.5 text-slate-600 hover:bg-slate-100"
          }
        >
          Vence primero
        </Link>
        <Link
          href={href({ orden: "proveedor" })}
          aria-current={orden === "proveedor" ? "true" : undefined}
          className={
            orden === "proveedor"
              ? "rounded-lg bg-logisalud-teal/15 px-3 py-1.5 font-medium text-[#1c6d71]"
              : "rounded-lg px-3 py-1.5 text-slate-600 hover:bg-slate-100"
          }
        >
          Proveedor
        </Link>

        {/*
          Un enlace y no un botón: es una descarga, así que funciona sin
          JavaScript y se puede abrir en otra pestaña desde el celular.
        */}
        <a href={hrefExcel} className="btn-secondary ml-auto text-sm" download>
          Descargar Excel
        </a>
      </div>

      {page.filas.length === 0 ? (
        <p className="text-sm text-slate-600">
          {busqueda
            ? `Ningún lote coincide con “${busqueda}”.`
            : "Todavía no hay stock cargado."}
        </p>
      ) : (
        <>
          <p className="text-sm text-slate-600">
            {page.totalProductos.toLocaleString("es-PE")} producto
            {page.totalProductos === 1 ? "" : "s"} · {page.totalLotes.toLocaleString("es-PE")} lote
            {page.totalLotes === 1 ? "" : "s"}
            {busqueda ? ` para “${busqueda}”` : ""} · página {page.pagina} de {page.paginas}
          </p>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[44rem] text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-slate-600">
                  <th className="py-2 pr-3 font-medium">Código</th>
                  <th className="py-2 pr-3 font-medium">Producto</th>
                  <th className="py-2 pr-3 font-medium">Principio activo</th>
                  <th className="py-2 pr-3 font-medium">Lote</th>
                  <th className="py-2 pr-3 font-medium">Vence</th>
                  <th className="py-2 pr-3 text-right font-medium">Cantidad</th>
                  <th className="py-2 pr-3 font-medium">Fuente</th>
                  <th className="py-2 font-medium">Proveedor</th>
                </tr>
              </thead>
              <tbody>
                {page.filas.map((f) => (
                  <tr key={f.id} className="border-b border-slate-100 last:border-0">
                    <td className="cifra py-2 pr-3">{f.codigo}</td>
                    <td className="py-2 pr-3">{displayNombreProducto(f.descripcion, f.codigo)}</td>
                    {/* Un guion y no una celda vacía: así se ve que falta el
                        dato y no que el producto no tenga principio activo. */}
                    <td className="py-2 pr-3 text-gray-600">{f.principioActivo ?? "—"}</td>
                    <td className="cifra py-2 pr-3">{f.lote}</td>
                    <td className="cifra py-2 pr-3">{f.fechaVencimiento ?? "—"}</td>
                    <td className="cifra py-2 pr-3 text-right font-medium text-slate-900">
                      {f.cantidad.toLocaleString("es-PE")}
                    </td>
                    <td className="py-2 pr-3">{f.fuente}</td>
                    <td className="py-2 text-slate-600">{f.proveedor ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {page.paginas > 1 && (
            <div className="flex items-center justify-between gap-3">
              {page.pagina > 1 ? (
                <Link href={href({ pagina: page.pagina - 1 })} className="btn-secondary text-sm">
                  Anterior
                </Link>
              ) : (
                <span />
              )}
              <span className="text-sm text-slate-600">
                {STOCK_PAGE_SIZE} productos por página
              </span>
              {page.pagina < page.paginas ? (
                <Link href={href({ pagina: page.pagina + 1 })} className="btn-secondary text-sm">
                  Siguiente
                </Link>
              ) : (
                <span />
              )}
            </div>
          )}
        </>
      )}

      {esAdmin && (
        <p className="text-sm text-slate-600">
          Para cargar el stock del día:{" "}
          <Link href="/admin/maestros/stock" className="underline">
            importador de stock
          </Link>
          .
        </p>
      )}
    </div>
  );
}

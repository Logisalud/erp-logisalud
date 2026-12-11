export default function CargandoFacturacion() {
  return (
    <div className="mx-auto max-w-7xl space-y-3" role="status" aria-live="polite" data-testid="facturacion-cargando">
      <div className="h-9 w-48 animate-pulse rounded bg-gray-200" />
      <div className="h-10 w-72 animate-pulse rounded bg-gray-100" />
      <div className="h-64 animate-pulse rounded-lg bg-gray-100" />
      <span className="sr-only">Cargando facturación…</span>
    </div>
  )
}

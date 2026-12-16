import { NextResponse } from 'next/server'
import { obtenerContexto } from '@/lib/contexto'
import { repositorio } from '@/services/repositorio-actual'
import { describirFiltrosProductos, filtrarProductos, filtrosProductosDeUrl, nombreArchivoProductos, proveedoresDeProductos, SIN_PROVEEDOR } from '@/domain/lista-productos'
import { TIPO_XLSX } from '@/services/xlsx/reportes'
import { xlsxProductos } from '@/services/xlsx/productos'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** Descarga la lista de Productos en Excel con los mismos filtros que la pantalla (?q=&rs=&prov=). Solo lee. */
export async function GET(req: Request) {
  const ctx = await obtenerContexto()
  if (!ctx || ctx.roles.length === 0) return new NextResponse('Inicia sesión para descargar el reporte.', { status: 401 })
  const p = await repositorio().panorama()
  const f = filtrosProductosDeUrl(Object.fromEntries(new URL(req.url).searchParams))
  const { opciones } = proveedoresDeProductos(p.productos)
  const filas = filtrarProductos(p.productos, f, p.hoy)
  const x = await xlsxProductos(filas, p.camposFichaObligatorios, describirFiltrosProductos(f, opciones))
  const prov = f.prov && f.prov !== SIN_PROVEEDOR ? opciones.find((o) => o.id === f.prov)?.nombre : undefined
  const nombre = nombreArchivoProductos(p.hoy, prov)
  return new NextResponse(new Uint8Array(x), {
    headers: { 'Content-Type': TIPO_XLSX, 'Content-Disposition': `attachment; filename="${nombre}"; filename*=UTF-8''${encodeURIComponent(nombre)}`, 'Cache-Control': 'private, no-store' },
  })
}

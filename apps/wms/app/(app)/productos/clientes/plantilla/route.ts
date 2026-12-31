import { NextResponse } from 'next/server'
import { obtenerContexto } from '@/lib/contexto'
import { puedeCrearProductosDeCliente } from '@/domain/productos-cliente'
import { TIPO_XLSX } from '@/services/xlsx/reportes'
import { plantillaProductosCliente } from '@/services/xlsx/productos-cliente'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

export async function GET() {
  const ctx = await obtenerContexto()
  if (!ctx || !puedeCrearProductosDeCliente(ctx.roles)) return new NextResponse('No tienes acceso a esta plantilla.', { status: 403 })
  return new NextResponse(new Uint8Array(await plantillaProductosCliente()), {
    headers: { 'Content-Type': TIPO_XLSX, 'Content-Disposition': 'attachment; filename="plantilla-productos-de-cliente.xlsx"', 'Cache-Control': 'private, no-store' },
  })
}

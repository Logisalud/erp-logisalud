import { NextResponse } from 'next/server'
import { createHash } from 'node:crypto'
import { obtenerContexto } from '@/lib/contexto'
import { repositorio } from '@/services/repositorio-actual'
import { leerArchivo } from '@/services/archivos'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** 0073: la imagen de la firma guardada de QUIEN TIENE LA SESIÓN (nunca la de otra persona). Se entrega solo si su huella coincide. */
export async function GET() {
  const ctx = await obtenerContexto()
  if (!ctx || ctx.roles.length === 0) return new NextResponse('Inicia sesión para ver tu firma.', { status: 401 })
  const f = await repositorio().miFirma({ id: ctx.usuario.id, nombre: ctx.usuario.nombre, roles: ctx.roles })
  if (!f) return new NextResponse('Todavía no guardaste tu firma.', { status: 404 })
  const bytes = await leerArchivo(f.imagenRef)
  if (!bytes) return new NextResponse('No encontramos la imagen de tu firma.', { status: 404 })
  if (createHash('sha256').update(bytes).digest('hex') !== f.imagenHash) return new NextResponse('La imagen de la firma no coincide con su huella.', { status: 409 })
  return new NextResponse(new Uint8Array(bytes), { headers: { 'Content-Type': 'image/png', 'Cache-Control': 'private, no-store' } })
}

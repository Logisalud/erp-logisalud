import { NextResponse } from 'next/server'
import { createHash } from 'node:crypto'
import { obtenerContexto } from '@/lib/contexto'
import { repositorio } from '@/services/repositorio-actual'
import { leerArchivo } from '@/services/archivos'
import { puedeVerSalidas } from '@/domain/despacho'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** 0081: una foto de la conformidad de despacho. Se entrega solo si su huella SHA-256 coincide. */
export async function GET(_req: Request, { params }: { params: { id: string; fotoId: string } }) {
  const ctx = await obtenerContexto()
  if (!ctx || ctx.roles.length === 0) return new NextResponse('Inicia sesión para ver la foto.', { status: 401 })
  if (!puedeVerSalidas(ctx.roles)) return new NextResponse('No tienes acceso a la conformidad.', { status: 403 })
  const f = await repositorio().fotoConformidad(params.id, params.fotoId)
  if (!f) return new NextResponse('No encontramos esa foto.', { status: 404 })
  const bytes = await leerArchivo(f.ref)
  if (!bytes) return new NextResponse('No encontramos el archivo de la foto.', { status: 404 })
  if (createHash('sha256').update(bytes).digest('hex') !== f.hash) return new NextResponse('La foto no coincide con su huella.', { status: 409 })
  return new NextResponse(new Uint8Array(bytes), { headers: { 'Content-Type': f.tipo || 'image/jpeg', 'Cache-Control': 'private, no-store' } })
}

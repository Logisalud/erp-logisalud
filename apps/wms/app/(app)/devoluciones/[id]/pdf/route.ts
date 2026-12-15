import { NextResponse } from 'next/server'
import { marcarPiloto } from '@/services/pdf/marca-piloto'
import { obtenerContexto } from '@/lib/contexto'
import { hoyLima } from '@/lib/hoy-lima'
import { repositorio } from '@/services/repositorio-actual'
import { renderFormatoDevolucion } from '@/services/pdf/formato-devolucion'
import { puedeContarDevolucion, puedeVerDevoluciones } from '@/domain/devoluciones'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** El formato LS-POE.57.01 del caso, con lo que se devuelve (cantidad y motivo por línea). */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const ctx = await obtenerContexto()
  if (!ctx || !(puedeVerDevoluciones(ctx.roles) || puedeContarDevolucion(ctx.roles))) return new NextResponse('Inicia sesión para ver el formato de devolución.', { status: 401 })
  const actor = { id: ctx.usuario.id, nombre: ctx.usuario.nombre, roles: ctx.roles }
  const [c, p] = await Promise.all([repositorio().casoDevolucion(params.id, actor), repositorio().parametrosDevolucion()])
  if (!c) return new NextResponse('No encontramos ese caso.', { status: 404 })
  const lineas = c.lineas.filter((l) => l.aDevolver > 0)
  const pdf = await marcarPiloto(await renderFormatoDevolucion({
    fecha: c.creadoEn.slice(0, 10) || hoyLima(), cliente: c.cliente.nombre, ruc: c.cliente.ruc, direccion: c.recojo?.direccion ? [c.recojo.direccion, c.recojo.distrito, c.recojo.provincia].filter(Boolean).join(', ') : c.cliente.direccion,
    guia: c.guia, factura: c.factura?.numero, numeroCaso: c.numero, lineas: lineas.length ? lineas : c.lineas, conCantidades: true,
    codigoPoe: p.codigoPoeFormato, codigoFormato: p.codigoFormato, vigencia: p.vigenciaFormato,
  }))
  return new NextResponse(new Uint8Array(pdf), {
    headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="Devolucion ${c.numero}.pdf"`, 'Cache-Control': 'private, no-store' },
  })
}

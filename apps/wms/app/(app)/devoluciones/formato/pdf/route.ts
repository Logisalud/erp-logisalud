import { NextResponse } from 'next/server'
import { marcarPiloto } from '@/services/pdf/marca-piloto'
import { obtenerContexto } from '@/lib/contexto'
import { hoyLima } from '@/lib/hoy-lima'
import { repositorio } from '@/services/repositorio-actual'
import { renderFormatoDevolucion } from '@/services/pdf/formato-devolucion'
import { puedeGestionarDevoluciones } from '@/domain/devoluciones'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/**
 * El LS-POE.57.01 prellenado desde la orden (rechazo en la entrega): cliente, guía y los productos con lote y vencimiento de la guía; cantidad y motivo en
 * blanco para que el chofer los llene con el cliente. `?guia=<guía, pedido u orden>&salida=<id>`.
 */
export async function GET(req: Request) {
  const ctx = await obtenerContexto()
  if (!ctx || !puedeGestionarDevoluciones(ctx.roles)) return new NextResponse('Inicia sesión como gestor de devoluciones para ver el formato.', { status: 401 })
  const url = new URL(req.url)
  const texto = url.searchParams.get('guia') ?? ''
  const salida = url.searchParams.get('salida')
  const actor = { id: ctx.usuario.id, nombre: ctx.usuario.nombre, roles: ctx.roles }
  const [ordenes, p] = await Promise.all([repositorio().ordenesParaDevolucion(texto, actor), repositorio().parametrosDevolucion()])
  const o = ordenes.find((x) => !salida || x.salidaId === salida)
  if (!o) return new NextResponse('No encontramos esa orden con guía.', { status: 404 })
  const pdf = await marcarPiloto(await renderFormatoDevolucion({
    fecha: hoyLima(), cliente: o.cliente, ruc: o.ruc, guia: o.guia, conCantidades: false,
    lineas: o.lineas.map((l) => ({ productoCodigo: l.productoCodigo, producto: l.producto, lote: l.lote, vence: l.vence, aDevolver: 0, motivo: '' })),
    codigoPoe: p.codigoPoeFormato, codigoFormato: p.codigoFormato, vigencia: p.vigenciaFormato,
  }))
  return new NextResponse(new Uint8Array(pdf), {
    headers: { 'Content-Type': 'application/pdf', 'Content-Disposition': `inline; filename="Formato de devolucion ${o.guia}.pdf"`, 'Cache-Control': 'private, no-store' },
  })
}

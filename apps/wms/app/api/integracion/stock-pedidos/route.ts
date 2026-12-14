import { NextResponse, type NextRequest } from 'next/server'
import { modoDemoActivo } from '@/lib/demo'
import { ENCABEZADO_FIRMA, ENCABEZADO_HORA, responderStockPedidos } from '@/services/pedidos/stock-hacia-pedidos'
import { rpc } from '@/services/supabase/util'

export const dynamic = 'force-dynamic'

/** 0087 · GET firmado desde Pedidos: el stock vendible del almacén (apagado de fábrica). Sin sesión: la base lo deja leer solo con el token. */
export async function GET(req: NextRequest) {
  if (modoDemoActivo()) return NextResponse.json({ estado: 'APAGADO', error: 'La demostración no comparte stock con Pedidos.' }, { status: 503 })
  const r = await responderStockPedidos(
    { search: req.nextUrl.search, hora: req.headers.get(ENCABEZADO_HORA), firma: req.headers.get(ENCABEZADO_FIRMA) },
    { consultar: (token) => rpc('stock_para_pedidos', { p_token: token }) },
  )
  return NextResponse.json(r.cuerpo, { status: r.status, headers: { 'cache-control': 'no-store' } })
}

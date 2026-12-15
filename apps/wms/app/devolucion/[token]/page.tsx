import type { Metadata } from 'next'
import { MarcoPublico } from '@/components/seguimiento/marco-publico'
import { FormDevolucionCliente } from '@/components/devolucion-cliente/form-devolucion-cliente'
import { CONDICIONES_ENLACE, MOTIVOS_DE_FABRICA } from '@/domain/devoluciones'

export const metadata: Metadata = { title: 'Tu devolución — LOGISALUD', robots: { index: false, follow: false }, referrer: 'no-referrer' }
export const dynamic = 'force-dynamic'

/**
 * El enlace de devolución de provincia (DEV-01 fase B): el cliente confirma su RUC y marca qué devuelve de su guía, con lote, vencimiento y motivo, su contacto
 * y la dirección de recojo. Sin usuario; token + RUC, con intentos limitados y vencimiento. Mobile-first.
 */
export default function DevolucionPorEnlace({ params }: { params: { token: string } }) {
  const token = decodeURIComponent(params.token).slice(0, 200)
  return (
    <MarcoPublico titulo="Tu devolución">
      <FormDevolucionCliente token={token} motivos={MOTIVOS_DE_FABRICA.filter((m) => m.activo).map((m) => ({ codigo: m.codigo, nombre: m.nombre, requiereTexto: m.requiereTexto }))} condiciones={CONDICIONES_ENLACE} />
    </MarcoPublico>
  )
}

import { redirect } from 'next/navigation'

/** El rechazo en la entrega ahora es «Volvió en el camión» dentro de «Registrar devolución». */
export default function RechazoEntrega() {
  redirect('/devoluciones/nuevo?tipo=CAMION&razon=RECHAZADO')
}

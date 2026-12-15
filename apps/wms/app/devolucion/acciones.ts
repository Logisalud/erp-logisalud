'use server'

import { headers } from 'next/headers'
import { ipDe } from '@/domain/seguimiento'
import type { EnvioCliente, RespuestaEnlaceDevolucion, RespuestaEnvioDevolucion } from '@/domain/devoluciones'
import { repositorio } from '@/services/repositorio-actual'

const ipActual = () => { const h = headers(); return ipDe(h.get('x-forwarded-for'), h.get('x-real-ip')) }
const limpio = (t: string) => String(t ?? '').slice(0, 200)

/** Público (sin sesión): el enlace de devolución de provincia con el RUC del cliente. La base limita los intentos y no distingue si el enlace existe. */
export async function abrirDevolucionAccion(token: string, ruc: string): Promise<RespuestaEnlaceDevolucion> {
  const r = String(ruc ?? '').replace(/\D/g, '')
  if (r.length !== 11) return { estado: 'NO_ENCONTRADO' }
  try { return await repositorio().devolucionPorEnlace(limpio(token), r, ipActual()) } catch { return { estado: 'ERROR' } }
}

export async function enviarDevolucionAccion(token: string, envio: EnvioCliente): Promise<RespuestaEnvioDevolucion> {
  const ruc = String(envio?.ruc ?? '').replace(/\D/g, '')
  if (ruc.length !== 11) return { estado: 'NO_ENCONTRADO' }
  try { return await repositorio().enviarDevolucionPorEnlace(limpio(token), { ...envio, ruc }, ipActual()) } catch { return { estado: 'ERROR' } }
}

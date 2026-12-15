'use server'

import { revalidatePath } from 'next/cache'
import { exigirContexto } from '@/lib/contexto'
import { repositorio } from '@/services/repositorio-actual'
import { crearFactura, crearNotaCredito, emitirComprobante } from '@/services/facturacion'
import type { CausaNotaCredito, MotivoNotaCredito } from '@/domain/facturacion'
import type { Actor } from '@/services/repositorio'

async function quien(): Promise<Actor> {
  const ctx = await exigirContexto()
  return { id: ctx.usuario.id, nombre: ctx.usuario.nombre, roles: ctx.roles }
}
const refrescar = () => revalidatePath('/facturacion', 'layout')

export async function crearFacturaAccion(salidaId: string) { const r = await crearFactura(salidaId, await quien()); refrescar(); return r }
export async function crearNotaCreditoAccion(facturaId: string, motivo: MotivoNotaCredito, causa: CausaNotaCredito, sustento: string, cantidades: Record<number, number>) {
  const r = await crearNotaCredito(facturaId, motivo, causa, sustento, cantidades, await quien()); refrescar(); return r
}
export async function emitirComprobanteAccion(id: string) { const r = await emitirComprobante(id, await quien()); refrescar(); return r }
export async function descartarComprobanteAccion(id: string, motivo: string) { const r = await repositorio().descartarComprobante(id, motivo, await quien()); refrescar(); return r }

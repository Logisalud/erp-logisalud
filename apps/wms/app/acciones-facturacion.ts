'use server'

import { revalidatePath } from 'next/cache'
import { exigirContexto } from '@/lib/contexto'
import { repositorio } from '@/services/repositorio-actual'
import { crearComprobanteManual, crearFactura, crearNotaCredito, emitirComprobante, type CambiosDePrecio } from '@/services/facturacion'
import { puedeFacturar, type CausaNotaCredito, type DatosComprobanteManual, type MotivoNotaCredito } from '@/domain/facturacion'
import { modoDemoActivo } from '@/lib/demo'
import { buscarClientesDemo, buscarClientesEnPedidos, productosDemo, productosEnPedidos } from '@/services/pedidos/facturar-sin-pedido'
import type { Actor } from '@/services/repositorio'

async function quien(): Promise<Actor> {
  const ctx = await exigirContexto()
  return { id: ctx.usuario.id, nombre: ctx.usuario.nombre, roles: ctx.roles }
}
const refrescar = () => revalidatePath('/facturacion', 'layout')

export async function crearFacturaAccion(salidaId: string, cambios?: CambiosDePrecio) { const r = await crearFactura(salidaId, await quien(), cambios); refrescar(); return r }
export async function crearNotaCreditoAccion(facturaId: string, motivo: MotivoNotaCredito, causa: CausaNotaCredito, sustento: string, cantidades: Record<number, number>, cambios?: CambiosDePrecio) {
  const r = await crearNotaCredito(facturaId, motivo, causa, sustento, cantidades, await quien(), cambios); refrescar(); return r
}
export async function emitirComprobanteAccion(id: string) { const r = await emitirComprobante(id, await quien()); refrescar(); return r }
export async function descartarComprobanteAccion(id: string, motivo: string) { const r = await repositorio().descartarComprobante(id, motivo, await quien()); refrescar(); return r }

/** 0090: buscar en Pedidos (solo lectura) el cliente y los productos con el precio de su lista. */
export async function buscarClientesFacturaAccion(q: string) {
  const ctx = await exigirContexto()
  if (!puedeFacturar(ctx.roles)) return { ok: false as const, mensaje: 'No tienes permiso para facturar' }
  return modoDemoActivo() ? buscarClientesDemo(q) : buscarClientesEnPedidos(q)
}
export async function productosFacturaAccion(clienteId: string, q: string) {
  const ctx = await exigirContexto()
  if (!puedeFacturar(ctx.roles)) return { ok: false as const, mensaje: 'No tienes permiso para facturar' }
  return modoDemoActivo() ? productosDemo(clienteId, q) : productosEnPedidos(clienteId, q)
}
export async function crearComprobanteManualAccion(d: DatosComprobanteManual) { const r = await crearComprobanteManual(d, await quien()); refrescar(); return r }

'use server'

import { exigirContexto } from '@/lib/contexto'
import { repositorio } from '@/services/repositorio-actual'
import type { ColorStock } from '@/domain/colores-stock'
import type { Estado } from '@/domain/tipos'

export async function marcarColorStockAccion(loteId: string, estado: Estado, color: ColorStock | null) {
  const ctx = await exigirContexto()
  return repositorio().marcarColorStock(loteId, estado, color, { id: ctx.usuario.id, nombre: ctx.usuario.nombre, roles: ctx.roles })
}

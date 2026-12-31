'use server'

import { exigirContexto } from '@/lib/contexto'
import { repositorio } from '@/services/repositorio-actual'
import type { AprobarStockDeCarga } from '@/domain/stock-de-carga'

export async function aprobarStockDeCargaAccion(d: AprobarStockDeCarga) {
  const ctx = await exigirContexto()
  return repositorio().aprobarStockDeCarga(d, { id: ctx.usuario.id, nombre: ctx.usuario.nombre, roles: ctx.roles })
}

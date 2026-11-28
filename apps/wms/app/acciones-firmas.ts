'use server'

import { exigirContexto } from '@/lib/contexto'
import { repositorio } from '@/services/repositorio-actual'
import type { ResultadoAccion } from '@/services/repositorio'

/** 0073: guarda o reemplaza la firma de quien tiene la sesión (el actor sale del contexto del servidor, nunca de la pantalla). */
export async function guardarMiFirmaAccion(imagen: string): Promise<ResultadoAccion> {
  const ctx = await exigirContexto()
  return repositorio().guardarMiFirma(imagen, { id: ctx.usuario.id, nombre: ctx.usuario.nombre, roles: ctx.roles })
}

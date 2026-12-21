'use server'

import { revalidatePath } from 'next/cache'
import { darConformidad, obtenerObligacion } from '@/services/obligaciones'

export type ResultadoLote = {
  conformes: string[]
  fallidas: { id: string; codigo: string; motivo: string }[]
}

/**
 * Dar conformidad a varias obligaciones de una sola pasada.
 *
 * NO es una conformidad de lote: es la misma conformidad de siempre,
 * repetida. Cada obligación pasa entera por `darConformidad()`, con sus
 * cuatro controles —que sea Contabilidad con rol admin, que esté
 * registrada u observada, que no la haya cargado quien la aprueba, y que
 * un servicio tenga la conformidad del área usuaria—. Saltearse uno solo
 * para ir más rápido convertiría un atajo de pantalla en un agujero de
 * control interno.
 *
 * Por eso tampoco es una transacción: las obligaciones son independientes
 * entre sí y que una falle no es motivo para deshacer las que sí
 * correspondían. Lo que falla vuelve con su motivo, obligación por
 * obligación, para que se vea qué quedó sin hacer y por qué.
 */
export async function darConformidadEnLoteAction(ids: string[]): Promise<ResultadoLote> {
  const resultado: ResultadoLote = { conformes: [], fallidas: [] }

  for (const id of ids) {
    // El código, para poder nombrarla en el resultado: un id no le dice
    // nada a nadie, y "2 fallaron" sin decir cuáles no es un mensaje.
    const codigo = (await obtenerObligacion(id))?.codigo ?? id
    try {
      await darConformidad(id)
      resultado.conformes.push(codigo)
    } catch (e) {
      resultado.fallidas.push({ id, codigo, motivo: (e as Error).message })
    }
  }

  revalidatePath('/cuentas-por-pagar')
  return resultado
}

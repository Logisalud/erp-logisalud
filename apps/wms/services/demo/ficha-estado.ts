// 0071 en la demostración: qué datos de la ficha bloquean aprobar un lote (parámetro `ficha_campos_obligatorios`) y el historial de nombres de los productos.
import { CAMPOS_FICHA_POR_DEFECTO, type CampoFicha } from '@/domain/regulatorio'
import type { CambioNombreProducto } from '@/domain/productos'
import type { EstadoDemo } from './estado'

export interface FichaDemoEstado { camposObligatorios: CampoFicha[]; cambiosNombre: CambioNombreProducto[] }

export function ficha(e: EstadoDemo): FichaDemoEstado {
  const x = e as EstadoDemo & { ficha?: FichaDemoEstado }
  return (x.ficha ??= { camposObligatorios: [...CAMPOS_FICHA_POR_DEFECTO], cambiosNombre: [] })
}

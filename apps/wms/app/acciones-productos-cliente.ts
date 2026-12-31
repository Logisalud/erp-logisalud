'use server'

import { exigirContexto } from '@/lib/contexto'
import { repositorio } from '@/services/repositorio-actual'
import { hojaDeExcel } from '@/services/xlsx/productos-cliente'
import { leerHojaProductos, puedeCrearProductosDeCliente, revisarProductosCliente, type ProductoCliente, type RevisionProductos } from '@/domain/productos-cliente'

const MAX_BYTES = 5 * 1024 * 1024

/** Lee el Excel y dice qué se va a registrar, qué ya existe y qué hay que corregir. No guarda nada. */
export async function revisarExcelProductosAccion(f: FormData): Promise<{ ok: true; revision: RevisionProductos } | { ok: false; mensaje: string }> {
  const ctx = await exigirContexto()
  if (!puedeCrearProductosDeCliente(ctx.roles)) return { ok: false, mensaje: 'Solo Dirección Técnica y su asistente registran productos de clientes.' }
  const archivo = f.get('archivo')
  if (!(archivo instanceof File) || !archivo.size) return { ok: false, mensaje: 'Elige un archivo de Excel.' }
  if (archivo.size > MAX_BYTES) return { ok: false, mensaje: 'El archivo pesa más de 5 MB.' }
  let hoja: string[][]
  try { hoja = await hojaDeExcel(await archivo.arrayBuffer()) } catch { return { ok: false, mensaje: 'No pude abrir el archivo. Guárdalo como Excel (.xlsx) y súbelo de nuevo.' } }
  const lectura = leerHojaProductos(hoja)
  if (lectura.error) return { ok: false, mensaje: lectura.error }
  return { ok: true, revision: revisarProductosCliente(lectura.filas, (await repositorio().panorama()).productos.map((p) => p.codigo)) }
}

export async function crearProductosClienteAccion(propietarioId: string, productos: ProductoCliente[]) {
  const ctx = await exigirContexto()
  return repositorio().crearProductosCliente(propietarioId, productos, { id: ctx.usuario.id, nombre: ctx.usuario.nombre, roles: ctx.roles })
}

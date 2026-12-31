import type { Rol } from './tipos'
import { parsearVencimiento } from './fechas'
import { puedeCrearProducto } from './permisos'

// 0095 (Gerencia, 31-dic-2026): los productos de los clientes que solo contratan almacenamiento no pasan por Compras. Los registran Dirección Técnica y su asistente,
// uno por uno o con un Excel, sin precio; el proveedor es el propio cliente.

export interface ProductoCliente {
  codigo: string; descripcion: string; presentacion?: string; marca?: string; principioActivo?: string; unidadMedida?: string
  registroSanitario?: string; rsVence?: string; fabricante?: string; formaPresentacion?: string; concentracion?: string; condicionAlmacenamiento?: string
}
type Campo = keyof ProductoCliente

export const puedeCrearProductosDeCliente = (roles: readonly Rol[]) => puedeCrearProducto(roles)
export const MAX_PRODUCTOS_CLIENTE = 2000

/** Las columnas de la plantilla, en orden. Solo código y nombre son obligatorias. */
export const COLUMNAS_PRODUCTO_CLIENTE: readonly { campo: Campo; titulo: string; alias?: readonly string[]; ancho: number }[] = [
  { campo: 'codigo', titulo: 'Código', alias: ['cod', 'codigo producto'], ancho: 16 },
  { campo: 'descripcion', titulo: 'Nombre', alias: ['descripcion', 'producto', 'nombre del producto'], ancho: 48 },
  { campo: 'presentacion', titulo: 'Presentación', ancho: 24 },
  { campo: 'unidadMedida', titulo: 'Unidad', alias: ['unidad de medida', 'um'], ancho: 12 },
  { campo: 'marca', titulo: 'Marca', ancho: 18 },
  { campo: 'principioActivo', titulo: 'Principio activo', ancho: 24 },
  { campo: 'registroSanitario', titulo: 'Registro sanitario', alias: ['rs', 'numero de registro'], ancho: 20 },
  { campo: 'rsVence', titulo: 'Vencimiento del registro', alias: ['vence rs', 'vencimiento rs', 'vencimiento'], ancho: 24 },
  { campo: 'fabricante', titulo: 'Fabricante', alias: ['laboratorio'], ancho: 24 },
  { campo: 'formaPresentacion', titulo: 'Forma farmacéutica', ancho: 22 },
  { campo: 'concentracion', titulo: 'Concentración', ancho: 18 },
  { campo: 'condicionAlmacenamiento', titulo: 'Condición de almacenamiento', ancho: 28 },
]

/** Una fecha pegada en una celda de texto llega como el número interno de Excel (47299 = 30/06/2029): se convierte. */
const fechaDeExcel = (t: string) => (/^\d{5}$/.test(t.trim()) ? new Date(Date.UTC(1899, 11, 30) + Number(t) * 86_400_000).toISOString().slice(0, 10) : t)
const llave = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
const COLUMNA = new Map(COLUMNAS_PRODUCTO_CLIENTE.flatMap((c) => [c.titulo, ...(c.alias ?? [])].map((t) => [llave(t), c.campo] as const)))

export interface LecturaProductos { filas: { fila: number; producto: ProductoCliente }[]; error?: string }

/** De la hoja (textos por celda) a productos: busca la fila de títulos y lee lo de abajo, saltando las filas vacías. */
export function leerHojaProductos(hoja: readonly (readonly string[])[]): LecturaProductos {
  const cab = hoja.findIndex((f) => { const c = f.map((t) => COLUMNA.get(llave(t ?? ''))); return c.includes('codigo') && c.includes('descripcion') })
  if (cab < 0) return { filas: [], error: 'No encontré las columnas «Código» y «Nombre». Usa la plantilla.' }
  const campos = hoja[cab].map((t) => COLUMNA.get(llave(t ?? '')))
  const filas = hoja.slice(cab + 1).flatMap((celdas, i) => {
    const producto: ProductoCliente = { codigo: '', descripcion: '' }
    campos.forEach((c, j) => { const v = (celdas[j] ?? '').trim(); if (c && v && !producto[c]) producto[c] = v })
    return Object.values(producto).some(Boolean) ? [{ fila: cab + i + 2, producto }] : []
  })
  if (!filas.length) return { filas, error: 'El archivo no tiene productos debajo de los títulos.' }
  return filas.length > MAX_PRODUCTOS_CLIENTE ? { filas: [], error: `Sube como máximo ${MAX_PRODUCTOS_CLIENTE} productos por archivo.` } : { filas }
}

export interface RevisionProductos { nuevos: ProductoCliente[]; yaExisten: string[]; errores: { fila: number; error: string }[] }

/** Separa lo nuevo de lo que ya está en el catálogo (se salta) y de lo que hay que corregir. Las fechas salen como AAAA-MM-DD. */
export function revisarProductosCliente(filas: LecturaProductos['filas'], codigosDelCatalogo: Iterable<string>): RevisionProductos {
  const existentes = new Set([...codigosDelCatalogo].map((c) => c.trim().toUpperCase()))
  const vistos = new Map<string, number>()
  const r: RevisionProductos = { nuevos: [], yaExisten: [], errores: [] }
  for (const { fila, producto } of filas) {
    const codigo = producto.codigo.trim(); const k = codigo.toUpperCase()
    const errores: string[] = []
    if (!codigo) errores.push('Falta el código')
    if (!producto.descripcion.trim()) errores.push('Falta el nombre')
    if (codigo && vistos.has(k)) errores.push(`El código ${codigo} está repetido (fila ${vistos.get(k)})`)
    const vence = producto.rsVence?.trim() ? parsearVencimiento(fechaDeExcel(producto.rsVence)) : undefined
    if (vence === null) errores.push(`No entiendo la fecha «${producto.rsVence}». Usa 30/06/2030`)
    if (codigo && !vistos.has(k)) vistos.set(k, fila)
    if (errores.length) { r.errores.push(...errores.map((error) => ({ fila, error }))); continue }
    if (existentes.has(k)) r.yaExisten.push(codigo)
    else r.nuevos.push({ ...producto, codigo, descripcion: producto.descripcion.trim(), rsVence: vence?.fecha })
  }
  return r
}

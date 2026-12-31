import 'server-only'
import ExcelJS from 'exceljs'
import { COLUMNAS_PRODUCTO_CLIENTE } from '@/domain/productos-cliente'

/** La plantilla para subir los productos de un cliente de almacenamiento: solo los títulos, con lo obligatorio marcado. */
export async function plantillaProductosCliente(): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  const ws = wb.addWorksheet('Productos')
  ws.addRow(COLUMNAS_PRODUCTO_CLIENTE.map((c) => c.titulo)).eachCell((c, i) => {
    c.font = { bold: true }
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: i <= 2 ? 'FFFEF3C7' : 'FFF3F4F6' } }
  })
  ws.columns = COLUMNAS_PRODUCTO_CLIENTE.map((c) => ({ width: c.ancho, style: { numFmt: c.campo === 'rsVence' ? 'dd/mm/yyyy' : '@' } }))
  ws.views = [{ state: 'frozen', ySplit: 1 }]
  return Buffer.from(await wb.xlsx.writeBuffer())
}

function texto(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return ''
  if (v instanceof Date) return v.toISOString().slice(0, 10)
  if (typeof v !== 'object') return String(v)
  if ('richText' in v) return v.richText.map((t) => t.text).join('')
  if ('result' in v) return texto(v.result as ExcelJS.CellValue)
  if ('text' in v) return texto(v.text as ExcelJS.CellValue)
  return ''
}

/** La primera hoja del Excel como textos, celda por celda (sin interpretar nada). */
export async function hojaDeExcel(bytes: ArrayBuffer): Promise<string[][]> {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(bytes)
  const ws = wb.worksheets[0]
  if (!ws) return []
  const filas: string[][] = []
  const columnas = Math.min(ws.columnCount, 60)
  for (let i = 1; i <= Math.min(ws.rowCount, 5000); i++) filas.push(Array.from({ length: columnas }, (_, j) => texto(ws.getRow(i).getCell(j + 1).value)))
  return filas
}

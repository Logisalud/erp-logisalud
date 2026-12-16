import 'server-only'
import ExcelJS from 'exceljs'
import { COLUMNAS_REPORTE_PRODUCTOS, filaReporteProducto, type ProductoLista } from '@/domain/lista-productos'
import type { CampoFicha, SituacionRS } from '@/domain/regulatorio'

/** Reporte de productos en Excel: una fila por producto con su proveedor y su ficha regulatoria; con filtro y encabezado fijo. */
export async function xlsxProductos(filas: { prod: ProductoLista; sit: SituacionRS }[], obligatorios: readonly CampoFicha[] | undefined, subtitulo: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'WMS LOGISALUD'
  wb.created = new Date()
  const ws = wb.addWorksheet('Productos', { pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 } })
  ws.getCell('A1').value = 'Productos'
  ws.getCell('A1').font = { bold: true, size: 14 }
  ws.getCell('A2').value = `LOGISALUD · ${subtitulo}`
  ws.getCell('A2').font = { color: { argb: 'FF6B7280' } }
  ws.getCell('A3').value = `${filas.length} ${filas.length === 1 ? 'producto' : 'productos'}`
  ws.addRow([])
  const cab = ws.addRow(COLUMNAS_REPORTE_PRODUCTOS.map((c) => c.etiqueta))
  cab.eachCell((c) => { c.font = { bold: true }; c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF3F4F6' } }; c.border = { bottom: { style: 'thin' } }; c.alignment = { wrapText: true, vertical: 'middle' } })
  for (const { prod, sit } of filas) {
    const valores = filaReporteProducto(prod, sit, obligatorios)
    const fila = ws.addRow(COLUMNAS_REPORTE_PRODUCTOS.map((c, i) => {
      const v = valores[i]
      if (v && c.tipo === 'fecha') { const d = new Date(`${v}T12:00:00Z`); return Number.isNaN(d.getTime()) ? v : d }
      return v
    }))
    COLUMNAS_REPORTE_PRODUCTOS.forEach((c, i) => { if (c.tipo === 'fecha') fila.getCell(i + 1).numFmt = 'dd/mm/yyyy' })
  }
  ws.columns = COLUMNAS_REPORTE_PRODUCTOS.map((c) => ({ width: c.ancho }))
  ws.views = [{ state: 'frozen', xSplit: 1, ySplit: 5 }]
  if (filas.length) ws.autoFilter = { from: { row: 5, column: 1 }, to: { row: 5, column: COLUMNAS_REPORTE_PRODUCTOS.length } }
  return Buffer.from(await wb.xlsx.writeBuffer())
}

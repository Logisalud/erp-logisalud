import { describe, expect, it } from 'vitest'
import ExcelJS from 'exceljs'
import { xlsxProductos } from '@/services/xlsx/productos'
import { filtrarProductos, type ProductoLista } from '@/domain/lista-productos'

describe('Excel de productos', () => {
  it('trae encabezado, una fila por producto, el proveedor y la fecha como fecha', async () => {
    const prods: ProductoLista[] = [
      { id: 'b', codigo: 'DHP014', descripcion: 'Fiebrin 1G', unidadMedida: 'UND', estado: 'activo', proveedorId: 'p2', proveedor: 'Laboratorio Andino', reg: { productoId: 'b', registroSanitario: 'EE-11210', rsVence: '2027-11-30' } },
      { id: 'c', codigo: 'ITP001', descripcion: 'Digesan', unidadMedida: 'UND', estado: 'activo' },
    ]
    const buf = await xlsxProductos(filtrarProductos(prods, { q: '' }, '2026-12-16'), undefined, 'Todos los productos')
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(buf as unknown as ArrayBuffer)
    const ws = wb.getWorksheet('Productos')!
    expect(ws.getCell('A3').value).toBe('2 productos')
    const cab = (ws.getRow(5).values as unknown[]).slice(1)
    expect(cab).toContain('Proveedor')
    const fila = ws.getRow(6)
    expect(fila.getCell(1).value).toBe('ITP001')
    const f7 = ws.getRow(7)
    expect(f7.getCell(cab.indexOf('Proveedor') + 1).value).toBe('Laboratorio Andino')
    expect(f7.getCell(cab.indexOf('Vence el registro') + 1).value).toBeInstanceOf(Date)
  })
})

import ExcelJS from 'exceljs'
import { describe, expect, it } from 'vitest'
import { leerHojaProductos, revisarProductosCliente } from '@/domain/productos-cliente'
import { hojaDeExcel, plantillaProductosCliente } from '@/services/xlsx/productos-cliente'
import { RepositorioDemo } from '@/services/demo/repositorio-demo'
import type { Actor } from '@/services/repositorio'

const excel = async (filas: unknown[][]) => {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load((await plantillaProductosCliente()) as unknown as ArrayBuffer)
  for (const f of filas) wb.worksheets[0].addRow(f)
  return leerHojaProductos(await hojaDeExcel((await wb.xlsx.writeBuffer()) as unknown as ArrayBuffer))
}

describe('Excel de productos de un cliente', () => {
  it('lee la plantilla llena (con fechas de Excel) y separa lo nuevo, lo que ya existe y los errores con su fila', async () => {
    const l = await excel([['C-1', 'Uno', '', '', '', '', 'EG-1', new Date('2030-06-30T00:00:00Z')], [], ['c-2', 'Dos'], ['C-1', 'Otra vez'], ['', 'Sin código'], ['C-3', 'Tres', '', '', '', '', 'EG-3', 'pronto']])
    const r = revisarProductosCliente(l.filas, ['C-2'])
    expect(r.nuevos).toEqual([expect.objectContaining({ codigo: 'C-1', descripcion: 'Uno', registroSanitario: 'EG-1', rsVence: '2030-06-30' })])
    expect(r.yaExisten).toEqual(['c-2'])
    expect(r.errores.map((e) => e.fila)).toEqual([5, 6, 7])
  })
  it('entiende una fecha que Excel dejó como número', () => {
    expect(revisarProductosCliente([{ fila: 2, producto: { codigo: 'A', descripcion: 'A', rsVence: '47664' } }], []).nuevos[0].rsVence).toBe('2030-06-30')
  })
  it('avisa si el archivo no tiene las columnas o está vacío', async () => {
    expect(leerHojaProductos([['a', 'b']]).error).toMatch(/plantilla/)
    expect((await excel([])).error).toMatch(/no tiene productos/)
  })
  it('demo: Sandra registra los de un cliente; los de Logissa no', async () => {
    ;(globalThis as { __wmsDemo?: unknown }).__wmsDemo = undefined
    const repo = new RepositorioDemo(); const sandra: Actor = { id: 'demo:asistente_dt', nombre: 'S', roles: ['asistente_dt'] }
    const p = await repo.panorama(); const cli = p.propietarios.find((o) => !o.esDuenoAlmacen)!; const due = p.propietarios.find((o) => o.esDuenoAlmacen)!
    expect(await repo.crearProductosCliente(cli.id, [{ codigo: 'CLI-1', descripcion: 'Uno' }], sandra)).toEqual({ ok: true })
    expect((await repo.panorama()).productos.find((x) => x.codigo === 'CLI-1')).toMatchObject({ proveedor: cli.razonSocial })
    expect(await repo.crearProductosCliente(due.id, [{ codigo: 'CLI-2', descripcion: 'Dos' }], sandra)).toMatchObject({ ok: false, mensaje: expect.stringMatching(/Compras/) })
    expect(await repo.crearProductosCliente(cli.id, [{ codigo: 'CLI-2', descripcion: 'Dos' }], { ...sandra, roles: ['auxiliar'] })).toMatchObject({ ok: false })
  })
})

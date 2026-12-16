import { describe, expect, it } from 'vitest'
import { COLUMNAS_REPORTE_PRODUCTOS, describirFiltrosProductos, filaReporteProducto, filtrarProductos, filtrosProductosDeUrl, nombreArchivoProductos, proveedoresDeProductos, SIN_PROVEEDOR, type ProductoLista } from '@/domain/lista-productos'

const hoy = '2026-12-16'
const prods: ProductoLista[] = [
  { id: 'a', codigo: 'DXG001', descripcion: 'Aciclovir 400', unidadMedida: 'UND', estado: 'activo', proveedorId: 'p1', proveedor: 'Droguería Norte' },
  { id: 'b', codigo: 'DHP014', descripcion: 'Fiebrin 1G', unidadMedida: 'UND', estado: 'activo', proveedorId: 'p2', proveedor: 'Laboratorio Andino', reg: { productoId: 'b', registroSanitario: 'EE-11210', rsVence: '2027-11-30', fabricante: 'X', formaPresentacion: 'Sol', concentracion: '1G', condicionAlmacenamiento: '< 30°C' } },
  { id: 'c', codigo: 'ITP001', descripcion: 'Digesan', unidadMedida: 'UND', estado: 'activo' },
  { id: 'd', codigo: 'DXG002', descripcion: 'Azitromicina', unidadMedida: 'UND', estado: 'activo', proveedorId: 'p1', proveedor: 'Droguería Norte' },
]

describe('lista de productos', () => {
  it('lee los filtros de la URL e ignora un estado de registro desconocido', () => {
    expect(filtrosProductosDeUrl({ q: ' fie ', rs: 'RARO', prov: 'p1' })).toEqual({ q: 'fie', rs: undefined, prov: 'p1' })
  })

  it('arma la lista de proveedores con su conteo y cuenta los productos sin proveedor', () => {
    const r = proveedoresDeProductos(prods)
    expect(r.opciones).toEqual([{ id: 'p1', nombre: 'Droguería Norte', productos: 2 }, { id: 'p2', nombre: 'Laboratorio Andino', productos: 1 }])
    expect(r.sinProveedor).toBe(1)
  })

  it('filtra por proveedor, por «sin proveedor» y busca por el nombre del proveedor', () => {
    expect(filtrarProductos(prods, { q: '', prov: 'p1' }, hoy).map((x) => x.prod.codigo)).toEqual(['DXG001', 'DXG002'])
    expect(filtrarProductos(prods, { q: '', prov: SIN_PROVEEDOR }, hoy).map((x) => x.prod.codigo)).toEqual(['ITP001'])
    expect(filtrarProductos(prods, { q: 'andino' }, hoy).map((x) => x.prod.codigo)).toEqual(['DHP014'])
    expect(filtrarProductos(prods, { q: '', rs: 'VIGENTE' }, hoy).map((x) => x.prod.codigo)).toEqual(['DHP014'])
  })

  it('la fila del Excel trae el proveedor, la situación del registro y lo que falta', () => {
    const [b] = filtrarProductos(prods, { q: 'fiebrin' }, hoy)
    const fila = filaReporteProducto(b.prod, b.sit)
    expect(fila).toHaveLength(COLUMNAS_REPORTE_PRODUCTOS.length)
    const col = (e: string) => fila[COLUMNAS_REPORTE_PRODUCTOS.findIndex((c) => c.etiqueta === e)]
    expect(col('Proveedor')).toBe('Laboratorio Andino')
    expect(col('Vence el registro')).toBe('2027-11-30')
    expect(col('Situación del registro')).toBe('Vigente')
    expect(col('Ficha')).toBe('Completa')
    expect(col('Qué le falta')).toBeNull()
    const [a] = filtrarProductos(prods, { q: 'aciclovir' }, hoy)
    const fa = filaReporteProducto(a.prod, a.sit)
    expect(fa[COLUMNAS_REPORTE_PRODUCTOS.findIndex((c) => c.etiqueta === 'Ficha')]).toBe('Pendiente de Dirección Técnica')
    expect(fa[COLUMNAS_REPORTE_PRODUCTOS.findIndex((c) => c.etiqueta === 'Qué le falta')]).toContain('Registro sanitario')
  })

  it('describe los filtros y nombra el archivo', () => {
    expect(describirFiltrosProductos({ q: '' }, [])).toBe('Todos los productos')
    expect(describirFiltrosProductos({ q: 'fie', prov: 'p2' }, [{ id: 'p2', nombre: 'Laboratorio Andino' }])).toBe('Filtros: búsqueda «fie» · proveedor: Laboratorio Andino')
    expect(nombreArchivoProductos(hoy)).toBe('Productos 2026-12-16.xlsx')
    expect(nombreArchivoProductos(hoy, 'Droguería Norte S.A.C.')).toBe('Productos drogueria-norte-s-a-c 2026-12-16.xlsx')
  })
})

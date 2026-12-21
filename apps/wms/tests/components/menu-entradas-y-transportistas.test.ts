import { describe, expect, it } from 'vitest'
import { construirMenu, hrefActivo } from '@/domain/menu'
import { rolesEfectivos } from '@/domain/permisos'
import type { Rol } from '@/domain/tipos'

const items = (roles: Rol[], id: string) => construirMenu(rolesEfectivos(roles)).filter((s) => s.id === id).flatMap((s) => s.items)
const hrefs = (roles: Rol[]) => construirMenu(rolesEfectivos(roles)).flatMap((s) => s.items.map((i) => i.href))

describe('menú Entradas: las tres listas en tabla (0072)', () => {
  it('DT, Jefe de Almacén, auxiliar y Administrador ven Solicitudes de ingreso, Actas de recepción y Actas organolépticas', () => {
    for (const r of ['direccion_tecnica', 'jefe_almacen', 'auxiliar', 'admin_wms'] as Rol[]) {
      const et = items([r], 'entradas').map((i) => i.etiqueta)
      expect(et.slice(0, 3), r).toEqual(['Solicitudes de ingreso', 'Actas de recepción', 'Actas organolépticas'])
    }
  })
  it('el Jefe de Transporte no ve las listas de actas', () => {
    expect(items(['jefe_transporte'], 'entradas').map((i) => i.href)).toEqual(['/entradas', '/devoluciones'])
  })
  it('estando en una lista de actas se enciende esa (no «Solicitudes de ingreso»)', () => {
    const h = hrefs(['jefe_almacen'])
    expect(hrefActivo('/entradas/actas', h)).toBe('/entradas/actas')
    expect(hrefActivo('/entradas/organolepticas', h)).toBe('/entradas/organolepticas')
    expect(hrefActivo('/entradas/123e4567', h)).toBe('/entradas')
  })
})

describe('menú: maestro de transportistas y rótulos', () => {
  it('«Transportistas de proveedores» para el Jefe de Transporte y el Administrador (y lo ven el Jefe de Almacén y DT); no el auxiliar', () => {
    for (const r of ['jefe_transporte', 'admin_wms', 'jefe_almacen', 'direccion_tecnica'] as Rol[]) expect(hrefs([r]), r).toContain('/transportistas')
    for (const r of ['auxiliar', 'conductor', 'auditoria_lectura'] as Rol[]) expect(hrefs([r]), r).not.toContain('/transportistas')
  })
  it('el rótulo de cajas dice para qué es', () => {
    expect(items(['jefe_almacen'], 'almacen').find((i) => i.href === '/rotulos')?.etiqueta).toBe('Rótulos para cajas con saldo')
  })
})

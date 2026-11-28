import { describe, expect, it } from 'vitest'
import {
  cumpleFiltros, hayFiltros, leerFiltros, puedeFirmarActaRecepcion, puedeFirmarOrganoleptica, puedeVerListasDeActas, type Filtrable,
} from '@/domain/listas-documentos'
import {
  eleccionVigente, normalizarPlaca, ordenarParaProveedor, puedeAgregarDesdeActa, puedeEditarTransportistas, validarConductor, validarEmpresa, validarVehiculo,
  type EmpresaTransportista,
} from '@/domain/transportistas'
import { rolesEfectivos } from '@/domain/permisos'

const fila: Filtrable = {
  estado: 'BORRADOR', fecha: '2026-11-20', proveedor: 'Distribuidora Andina S.A.C.', proveedorRuc: '20100000001',
  productos: ['DEMO-007 Atorvastatina 20 mg'], ocCodigo: 'OC-DEMO-0007', guiaNumero: 'T007-00617', buscable: 'I-202611-0003 SI-2026-00008 S6602',
}

describe('filtros de las listas de Entradas', () => {
  it('lee la URL: recorta, descarta fechas mal escritas y distingue estado de los demás filtros', () => {
    expect(leerFiltros({ q: '  andina ', desde: '20/11/2026', hasta: '2026-11-30', estado: 'FIRMADA', otro: 'x' })).toEqual({ q: 'andina', hasta: '2026-11-30', estado: 'FIRMADA' })
    expect(hayFiltros({ estado: 'FIRMADA' })).toBe(false)
    expect(hayFiltros({ guia: 'T007' })).toBe(true)
  })

  it('cada filtro acota: búsqueda sin tildes ni mayúsculas, estado, fechas, proveedor (nombre o RUC), producto, OC y guía', () => {
    expect(cumpleFiltros(fila, {})).toBe(true)
    expect(cumpleFiltros(fila, { q: 'ATORVASTATINA' })).toBe(true)
    expect(cumpleFiltros(fila, { q: 's6602' })).toBe(true)
    expect(cumpleFiltros(fila, { q: 'pacifico' })).toBe(false)
    expect(cumpleFiltros(fila, { estado: 'FIRMADA' })).toBe(false)
    expect(cumpleFiltros(fila, { desde: '2026-11-21' })).toBe(false)
    expect(cumpleFiltros(fila, { desde: '2026-11-20', hasta: '2026-11-20' })).toBe(true)
    expect(cumpleFiltros(fila, { proveedor: '20100000001' })).toBe(true)
    expect(cumpleFiltros(fila, { proveedor: 'andina' })).toBe(true)
    expect(cumpleFiltros(fila, { producto: 'losartan' })).toBe(false)
    expect(cumpleFiltros(fila, { oc: '0007' })).toBe(true)
    expect(cumpleFiltros(fila, { guia: 'T001' })).toBe(false)
  })
})

describe('«Firmar» solo a quien le toca', () => {
  const r = (...x: Parameters<typeof rolesEfectivos>[0]) => rolesEfectivos(x)
  it('acta de recepción: según la parte que sigue y el rol', () => {
    expect(puedeFirmarActaRecepcion({ estado: 'BORRADOR', toca: 'TRANSPORTISTA' }, r('auxiliar'))).toBe(true)
    expect(puedeFirmarActaRecepcion({ estado: 'BORRADOR', toca: 'TRANSPORTISTA' }, r('direccion_tecnica'))).toBe(false)
    expect(puedeFirmarActaRecepcion({ estado: 'BORRADOR', toca: 'JEFE_ALMACEN' }, r('auxiliar'))).toBe(false)
    expect(puedeFirmarActaRecepcion({ estado: 'BORRADOR', toca: 'JEFE_ALMACEN' }, r('jefe_almacen'))).toBe(true)
    expect(puedeFirmarActaRecepcion({ estado: 'BORRADOR', toca: 'DIRECCION_TECNICA' }, r('direccion_tecnica'))).toBe(true)
    expect(puedeFirmarActaRecepcion({ estado: 'BORRADOR', toca: 'DIRECCION_TECNICA' }, r('admin_wms'))).toBe(false)   // D-194: nunca como DT
    expect(puedeFirmarActaRecepcion({ estado: 'FIRMADA', toca: null }, r('jefe_almacen'))).toBe(false)
  })
  it('organoléptica: solo Dirección Técnica y solo «Lista para firma» sin decisión', () => {
    expect(puedeFirmarOrganoleptica({ estado: 'PENDIENTE_DT' }, r('direccion_tecnica'))).toBe(true)
    expect(puedeFirmarOrganoleptica({ estado: 'PENDIENTE_DT' }, r('asistente_dt'))).toBe(false)
    expect(puedeFirmarOrganoleptica({ estado: 'PENDIENTE_DT' }, r('admin_wms'))).toBe(false)
    expect(puedeFirmarOrganoleptica({ estado: 'BORRADOR' }, r('direccion_tecnica'))).toBe(false)
    expect(puedeFirmarOrganoleptica({ estado: 'FIRMADA', decision: 'APROBADO' }, r('direccion_tecnica'))).toBe(false)
  })
  it('las listas las ven DT, Jefe de Almacén, auxiliares y Administrador; no el Jefe de Transporte ni el conductor', () => {
    for (const x of ['direccion_tecnica', 'jefe_almacen', 'auxiliar', 'admin_wms'] as const) expect(puedeVerListasDeActas([x]), x).toBe(true)
    for (const x of ['jefe_transporte', 'conductor'] as const) expect(puedeVerListasDeActas([x]), x).toBe(false)
  })
})

describe('maestro de transportistas', () => {
  const emp = (id: string, razon: string, provs: { ruc: string; nombre?: string }[], activo = true): EmpresaTransportista => ({
    id, razonSocial: razon, ruc: '20512345678', activo, proveedores: provs,
    vehiculos: [{ id: `${id}:v`, transportistaId: id, placa: 'ABC-123', activo: true }, { id: `${id}:v2`, transportistaId: id, placa: 'OLD-001', activo: false }],
    conductores: [{ id: `${id}:c`, transportistaId: id, nombre: 'Pedro', dni: '45678912', activo: true }],
  })

  it('valida RUC, placa, DNI y licencia como la base', () => {
    expect(validarEmpresa({ razonSocial: ' ', ruc: '123' })).toMatchObject({ ok: false, errores: { razonSocial: expect.any(String), ruc: 'El RUC tiene 11 dígitos.' } })
    expect(validarVehiculo({ placa: 'abc 123' })).toEqual({ ok: true, datos: { placa: 'ABC123', marca: undefined } })
    expect(validarVehiculo({ placa: 'A1' }).ok).toBe(false)
    expect(validarConductor({ nombre: 'Rosa', dni: '1234567', licencia: 'q1' })).toMatchObject({ ok: false, errores: { dni: expect.any(String), licencia: expect.any(String) } })
    expect(normalizarPlaca('abc-123')).toBe(normalizarPlaca('ABC 123'))
  })

  it('permisos: editan Jefe de Transporte y Administrador; desde el acta agrega quien registra la firma', () => {
    expect(puedeEditarTransportistas(['jefe_transporte'])).toBe(true)
    expect(puedeEditarTransportistas(['admin_wms'])).toBe(true)
    expect(puedeEditarTransportistas(['jefe_almacen'])).toBe(false)
    expect(puedeAgregarDesdeActa(['auxiliar'])).toBe(true)
    expect(puedeAgregarDesdeActa(['direccion_tecnica'])).toBe(false)
  })

  it('la lista del acta pone primero las empresas del proveedor (por RUC o por nombre) y oculta lo desactivado', () => {
    const lista = ordenarParaProveedor([emp('a', 'Alfa', []), emp('z', 'Zeta', [{ ruc: '20100000001' }]), emp('x', 'Apagada', [], false)], { ruc: '20100000001' })
    expect(lista.map((x) => [x.empresa.razonSocial, x.delProveedor])).toEqual([['Zeta', true], ['Alfa', false]])
    expect(lista[0].empresa.vehiculos.map((v) => v.placa)).toEqual(['ABC-123'])
    expect(ordenarParaProveedor([emp('a', 'Alfa', []), emp('b', 'Beta', [{ ruc: '20100000009', nombre: 'Droguería Pacífico S.A.C.' }])], { nombre: 'drogueria pacifico s.a.c.' })[0].empresa.razonSocial).toBe('Beta')
  })

  it('si alguien cambia a mano el DNI o la placa, esa elección se suelta', () => {
    const es = [emp('a', 'Alfa', [])]
    const el = { transportistaId: 'a', vehiculoId: 'a:v', conductorId: 'a:c' }
    expect(eleccionVigente(el, { dni: '45678912', placa: 'abc123' }, es)).toEqual(el)
    expect(eleccionVigente(el, { dni: '11111111', placa: 'ABC-123' }, es)).toEqual({ transportistaId: 'a', vehiculoId: 'a:v', conductorId: undefined })
    expect(eleccionVigente(el, { dni: '1', placa: 'ZZZ-999' }, es)).toEqual({ transportistaId: undefined, vehiculoId: undefined, conductorId: undefined })
  })
})

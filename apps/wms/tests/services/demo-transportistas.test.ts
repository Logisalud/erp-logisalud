// Maestro de transportistas en la demostración (espejo de tests/db/transportistas.test.ts) y las listas de actas que salen de los expedientes.
import { beforeEach, describe, expect, it } from 'vitest'
import { RepositorioDemo } from '@/services/demo/repositorio-demo'
import { FIRMA_PNG_EJEMPLO } from '@/services/firma-imagen'
import { filasActasRecepcion, filasOrganolepticas } from '@/domain/listas-documentos'
import { rolesEfectivos } from '@/domain/permisos'
import type { Actor } from '@/services/repositorio'

const actor = (rol: Actor['roles'][number]): Actor => ({ id: `demo:${rol}`, nombre: rol, roles: rolesEfectivos([rol]) })
const JT = actor('jefe_transporte'); const ADMIN = actor('admin_wms'); const CHARLIE = actor('jefe_almacen'); const AUX = actor('auxiliar'); const KATIA = actor('direccion_tecnica')

let repo: RepositorioDemo
beforeEach(() => { ;(globalThis as { __wmsDemo?: unknown }).__wmsDemo = undefined; repo = new RepositorioDemo() })
const exito = <T extends { ok: boolean }>(r: T) => { expect(r, JSON.stringify(r)).toMatchObject({ ok: true }); return r as Extract<T, { ok: true }> }

/** OC-DEMO-0007 (Distribuidora Andina): la línea ya está verificada; se completan los datos y se genera el acta. */
async function actaEnEspera() {
  const s = (await repo.listarSolicitudes()).find((x) => x.referencia === 'OC-DEMO-0007')!
  exito(await repo.editarRecepcion(s.id, { temperaturaC: 20, placa: 'ABC-123' }, CHARLIE))
  return { solicitudId: s.id, actaId: exito(await repo.generarActa(s.id, CHARLIE)).actaId }
}

describe('maestro de transportistas (demo)', () => {
  it('nace con una empresa sembrada que atiende a Distribuidora Andina', async () => {
    const [e] = await repo.listarTransportistas()
    expect(e).toMatchObject({ ruc: '20512345678', proveedores: [{ ruc: '20100000001' }] })
    expect(e.conductores[0]).toMatchObject({ nombre: 'Pedro Quispe', dni: '45678912' })
  })

  it('el Jefe de Transporte y el Administrador editan; el almacén y Dirección Técnica no', async () => {
    const id = exito(await repo.guardarTransportista(undefined, { razonSocial: 'Cargas Lima S.A.C.', ruc: '20600000123' }, true, JT)).id
    exito(await repo.guardarVehiculoTransportista(id, undefined, { placa: 'b2c 456', marca: 'Volvo' }, true, ADMIN))
    exito(await repo.guardarConductorTransportista(id, undefined, { nombre: 'Rosa Díaz', dni: '12345678' }, true, JT))
    exito(await repo.asociarProveedorTransportista(id, '20100000002', 'Droguería Pacífico S.A.C.', true, JT))
    const e = (await repo.listarTransportistas()).find((x) => x.id === id)!
    expect(e.vehiculos[0].placa).toBe('B2C456')
    for (const quien of [CHARLIE, AUX, KATIA]) expect(await repo.guardarTransportista(undefined, { razonSocial: 'X', ruc: '20999999999' }, true, quien)).toMatchObject({ ok: false, mensaje: expect.stringMatching(/Solo el Jefe de Transporte/) })
    expect(await repo.guardarTransportista(undefined, { razonSocial: 'Otra', ruc: '20600000123' }, true, JT)).toMatchObject({ ok: false, mensaje: expect.stringMatching(/Ya existe/) })
    expect(await repo.guardarVehiculoTransportista(id, undefined, { placa: 'B2C-456' }, true, JT)).toMatchObject({ ok: false })
    expect(await repo.guardarConductorTransportista(id, undefined, { nombre: 'Y', dni: '123' }, true, JT)).toMatchObject({ ok: false, errores: { dni: 'El DNI tiene 8 dígitos.' } })
  })

  it('firma del transportista elegido del maestro: queda anotado; si el DNI no coincide, no firma', async () => {
    const { actaId } = await actaEnEspera()
    const [e] = await repo.listarTransportistas()
    const el = { transportistaId: e.id, vehiculoId: e.vehiculos[0].id, conductorId: e.conductores[0].id }
    expect(await repo.firmarActaTransportista(actaId, { nombre: 'Pedro Quispe', dni: '11111111', placa: 'ABC-123', imagen: FIRMA_PNG_EJEMPLO }, el, CHARLIE)).toMatchObject({ ok: false, mensaje: expect.stringMatching(/DNI no es el del conductor/) })
    exito(await repo.firmarActaTransportista(actaId, { nombre: 'Pedro Quispe', dni: '45678912', placa: 'ABC-123', imagen: FIRMA_PNG_EJEMPLO }, el, CHARLIE))
    expect(repo.actasConTransportista()).toEqual([{ actaId, ...el }])
  })

  it('desde el acta el auxiliar agrega conductor y vehículo; la empresa nueva queda asociada al proveedor; después de firmar ya no', async () => {
    const { actaId } = await actaEnEspera()
    const r = exito(await repo.agregarTransportistaDesdeActa(actaId, { empresa: { razonSocial: 'Nueva S.A.C.', ruc: '20700000001' }, vehiculo: { placa: 'NEW-001' }, conductor: { nombre: 'Luis Soto', dni: '22223333' } }, AUX))
    const e = (await repo.listarTransportistas()).find((x) => x.id === r.transportistaId)!
    expect(e.proveedores.map((p) => p.ruc)).toContain('20100000001')
    expect(await repo.agregarTransportistaDesdeActa(actaId, { transportistaId: r.transportistaId, vehiculo: { placa: 'X' } }, KATIA)).toMatchObject({ ok: false, mensaje: expect.stringMatching(/personal de almacén/) })
    exito(await repo.firmarActaTransportista(actaId, { nombre: 'Luis Soto', dni: '22223333', placa: 'NEW-001', imagen: FIRMA_PNG_EJEMPLO }, { transportistaId: r.transportistaId, vehiculoId: r.vehiculoId, conductorId: r.conductorId }, AUX))
    expect(await repo.agregarTransportistaDesdeActa(actaId, { transportistaId: r.transportistaId, vehiculo: { placa: 'OTR-002' } }, AUX)).toMatchObject({ ok: false, mensaje: expect.stringMatching(/ya tiene la firma/) })
  })
})

describe('listas de actas desde los expedientes (demo)', () => {
  it('trae las actas de recepción con su solicitud y las organolépticas, y dice a quién le toca', async () => {
    const exp = await repo.expedientesDeIngreso()
    const actas = filasActasRecepcion(exp)
    expect(actas.length).toBeGreaterThan(5)
    const enFirma = actas.find((a) => a.estado === 'BORRADOR')!   // la devolución sembrada: firmaron transportista y conteo
    expect(enFirma.toca).toBe('JEFE_ALMACEN')
    const orgs = filasOrganolepticas(exp)
    expect(orgs.some((o) => o.estado === 'PENDIENTE_DT')).toBe(true)
    expect(orgs.every((o) => o.solicitudNumero.startsWith('SI-'))).toBe(true)
  })
})

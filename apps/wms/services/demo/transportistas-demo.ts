// Maestro de transportistas de proveedores en la demostración (memoria): mismas reglas que la migración 0072 (quién edita, validaciones, duplicados,
// alta desde el acta solo antes de la firma del transportista, lo anotado coincide con lo firmado). La demo trae una empresa sembrada.
import type { SolicitudDetalle } from '@/domain/entradas-vistas'
import { validarTransportista } from '@/domain/entradas'
import {
  normalizarPlaca, puedeAgregarDesdeActa, puedeEditarTransportistas, validarConductor, validarEmpresa, validarVehiculo,
  type EleccionTransportista, type EmpresaTransportista, type EntradaConductor, type EntradaEmpresa, type EntradaVehiculo,
} from '@/domain/transportistas'
import { estadoE, falla } from './entradas-demo'
import type { EstadoDemo } from './estado'
import { registrar } from './estado'
import { StockClienteDemo } from './stock-cliente-demo'
import type { Actor, ResultadoAccion } from '../repositorio'
import type { DatosAgregarDesdeActa, FirmaTransportista, RepositorioTransportistas } from '../repositorio-transportistas'

interface ActaTransportistaDemo { actaId: string; transportistaId: string; vehiculoId?: string; conductorId?: string }
interface TransportistasDemoEstado { empresas: EmpresaTransportista[]; actas: ActaTransportistaDemo[]; n: number }

const SIN_PERMISO = 'Solo el Jefe de Transporte (o el Administrador) edita el maestro de transportistas'
const SIN_PERMISO_ACTA = 'Solo el personal de almacén registra al transportista del acta'

/** La demo nace con una empresa que atiende a Distribuidora Andina (con el conductor y la placa de las firmas sembradas). */
function sembrado(): TransportistasDemoEstado {
  return {
    n: 10,
    actas: [],
    empresas: [{
      id: 'tr:1', razonSocial: 'Transportes Rápidos del Sur S.A.C.', ruc: '20512345678', contacto: 'Central · 014445566', activo: true,
      vehiculos: [{ id: 'tr:1:v:1', transportistaId: 'tr:1', placa: 'ABC-123', marca: 'Hyundai', activo: true }],
      conductores: [{ id: 'tr:1:c:1', transportistaId: 'tr:1', nombre: 'Pedro Quispe', dni: '45678912', licencia: 'Q45678912', activo: true }],
      proveedores: [{ ruc: '20100000001', nombre: 'Distribuidora Andina S.A.C.' }],
    }],
  }
}
const tr = (e: EstadoDemo): TransportistasDemoEstado => ((e as EstadoDemo & { transportistas?: TransportistasDemoEstado }).transportistas ??= sembrado())
const conErrores = (e: Record<string, string | undefined>) => falla(Object.values(e).find(Boolean) ?? 'Revisa los campos marcados.', e as Record<string, string>)

export class TransportistasDemo extends StockClienteDemo implements RepositorioTransportistas {
  async listarTransportistas(): Promise<EmpresaTransportista[]> {
    return structuredClone(tr(estadoE()).empresas).sort((a, b) => a.razonSocial.localeCompare(b.razonSocial, 'es'))
  }

  async guardarTransportista(id: string | undefined, x: EntradaEmpresa, activo: boolean, actor: Actor): Promise<ResultadoAccion<{ id: string }>> {
    if (!puedeEditarTransportistas(actor.roles)) return falla(SIN_PERMISO)
    const v = validarEmpresa(x)
    if (!v.ok) return conErrores(v.errores)
    const e = estadoE(); const t = tr(e)
    if (t.empresas.some((m) => m.ruc === v.datos.ruc && m.id !== id)) return falla(`Ya existe una empresa de transporte con el RUC ${v.datos.ruc}`, { ruc: 'Este RUC ya está en el maestro.' })
    if (id) {
      const m = t.empresas.find((q) => q.id === id)
      if (!m) return falla('No encontramos esa empresa de transporte')
      Object.assign(m, { razonSocial: v.datos.razonSocial, ruc: v.datos.ruc, contacto: v.datos.contacto, activo })
      registrar(e, actor, 'update', 'transportistas', id, `Empresa de transporte actualizada: ${m.razonSocial}`)
      return { ok: true, id }
    }
    const nuevo = `tr:${++t.n}`
    t.empresas.push({ id: nuevo, ...v.datos, activo, vehiculos: [], conductores: [], proveedores: [] })
    registrar(e, actor, 'insert', 'transportistas', nuevo, `Empresa de transporte creada: ${v.datos.razonSocial}`)
    return { ok: true, id: nuevo }
  }

  async guardarVehiculoTransportista(transportistaId: string, id: string | undefined, x: EntradaVehiculo, activo: boolean, actor: Actor): Promise<ResultadoAccion<{ id: string }>> {
    if (!puedeEditarTransportistas(actor.roles)) return falla(SIN_PERMISO)
    const v = validarVehiculo(x)
    if (!v.ok) return conErrores(v.errores)
    const e = estadoE(); const t = tr(e)
    const m = t.empresas.find((q) => q.id === transportistaId)
    if (!m) return falla('No encontramos esa empresa de transporte')
    if (m.vehiculos.some((q) => normalizarPlaca(q.placa) === normalizarPlaca(v.datos.placa) && q.id !== id)) return falla(`Esa empresa ya tiene un vehículo con la placa ${v.datos.placa}`, { placa: 'Esta placa ya está en la empresa.' })
    if (id) {
      const q = m.vehiculos.find((y) => y.id === id)
      if (!q) return falla('No encontramos ese vehículo en esa empresa')
      Object.assign(q, { placa: v.datos.placa, marca: v.datos.marca, activo })
      registrar(e, actor, 'update', 'transportista_vehiculos', id, `Vehículo actualizado: ${q.placa}`)
      return { ok: true, id }
    }
    const nuevo = `tr:v:${++t.n}`
    m.vehiculos.push({ id: nuevo, transportistaId, placa: v.datos.placa, marca: v.datos.marca, activo })
    registrar(e, actor, 'insert', 'transportista_vehiculos', nuevo, `Vehículo agregado: ${v.datos.placa}`)
    return { ok: true, id: nuevo }
  }

  async guardarConductorTransportista(transportistaId: string, id: string | undefined, x: EntradaConductor, activo: boolean, actor: Actor): Promise<ResultadoAccion<{ id: string }>> {
    if (!puedeEditarTransportistas(actor.roles)) return falla(SIN_PERMISO)
    const v = validarConductor(x)
    if (!v.ok) return conErrores(v.errores)
    const e = estadoE(); const t = tr(e)
    const m = t.empresas.find((q) => q.id === transportistaId)
    if (!m) return falla('No encontramos esa empresa de transporte')
    if (m.conductores.some((q) => q.dni === v.datos.dni && q.id !== id)) return falla(`Esa empresa ya tiene un conductor con el DNI ${v.datos.dni}`, { dni: 'Este DNI ya está en la empresa.' })
    if (id) {
      const q = m.conductores.find((y) => y.id === id)
      if (!q) return falla('No encontramos ese conductor en esa empresa')
      Object.assign(q, { ...v.datos, activo })
      registrar(e, actor, 'update', 'transportista_conductores', id, `Conductor actualizado: ${q.nombre}`)
      return { ok: true, id }
    }
    const nuevo = `tr:c:${++t.n}`
    m.conductores.push({ id: nuevo, transportistaId, ...v.datos, activo })
    registrar(e, actor, 'insert', 'transportista_conductores', nuevo, `Conductor agregado: ${v.datos.nombre}`)
    return { ok: true, id: nuevo }
  }

  async asociarProveedorTransportista(transportistaId: string, ruc: string, nombre: string | undefined, activo: boolean, actor: Actor): Promise<ResultadoAccion> {
    if (!puedeEditarTransportistas(actor.roles)) return falla(SIN_PERMISO)
    if (!/^\d{11}$/.test(ruc.trim())) return falla('El RUC del proveedor tiene 11 dígitos.')
    const e = estadoE()
    const m = tr(e).empresas.find((q) => q.id === transportistaId)
    if (!m) return falla('No encontramos esa empresa de transporte')
    m.proveedores = m.proveedores.filter((p) => p.ruc !== ruc.trim())
    if (activo) m.proveedores.push({ ruc: ruc.trim(), nombre: nombre?.trim() || undefined })
    registrar(e, actor, 'update', 'transportista_proveedores', transportistaId, activo ? `Proveedor asociado: ${nombre ?? ruc}` : `Proveedor ya no asociado: ${nombre ?? ruc}`)
    return { ok: true }
  }

  /** El acta debe estar en borrador y sin la firma del transportista; devuelve el proveedor de su solicitud. */
  private actaParaTransportista(e: EstadoDemo, actaId: string): { ruc?: string; nombre?: string } | string {
    const a = e.actas.find((x) => x.id === actaId)
    if (!a) return 'Acta inexistente'
    if (a.estado !== 'BORRADOR' || a.firmas.some((f) => f.rol === 'TRANSPORTISTA')) return 'Esta acta ya tiene la firma del transportista: el maestro se completa desde Transportistas'
    const s = e.solicitudes.find((x) => x.id === a.solicitudId)
    return { ruc: s?.contraparteRuc, nombre: s?.contraparteNombre }
  }

  async agregarTransportistaDesdeActa(actaId: string, d: DatosAgregarDesdeActa, actor: Actor): Promise<ResultadoAccion<{ transportistaId: string; vehiculoId?: string; conductorId?: string }>> {
    if (!puedeAgregarDesdeActa(actor.roles)) return falla(SIN_PERMISO_ACTA)
    const e = estadoE(); const t = tr(e)
    const prov = this.actaParaTransportista(e, actaId)
    if (typeof prov === 'string') return falla(prov)
    let emp = d.transportistaId ? t.empresas.find((m) => m.id === d.transportistaId && m.activo) : undefined
    if (d.transportistaId && !emp) return falla('Esa empresa de transporte no existe o está desactivada')
    if (!emp) {
      const v = validarEmpresa(d.empresa ?? { razonSocial: '', ruc: '' })
      if (!v.ok) return conErrores(v.errores)
      emp = t.empresas.find((m) => m.ruc === v.datos.ruc)
      if (!emp) { emp = { id: `tr:${++t.n}`, ...v.datos, activo: true, vehiculos: [], conductores: [], proveedores: [] }; t.empresas.push(emp) }
    }
    let vehiculoId: string | undefined
    if (d.vehiculo) {
      const v = validarVehiculo(d.vehiculo)
      if (!v.ok) return conErrores(v.errores)
      const ya = emp.vehiculos.find((q) => normalizarPlaca(q.placa) === normalizarPlaca(v.datos.placa))
      vehiculoId = ya?.id ?? `tr:v:${++t.n}`
      if (!ya) emp.vehiculos.push({ id: vehiculoId, transportistaId: emp.id, placa: v.datos.placa, marca: v.datos.marca, activo: true })
    }
    let conductorId: string | undefined
    if (d.conductor) {
      const ya = emp.conductores.find((q) => q.dni === d.conductor!.dni.trim())
      if (ya) conductorId = ya.id
      else {
        const v = validarConductor(d.conductor)
        if (!v.ok) return conErrores(v.errores)
        conductorId = `tr:c:${++t.n}`
        emp.conductores.push({ id: conductorId, transportistaId: emp.id, ...v.datos, activo: true })
      }
    }
    if (prov.ruc && !emp.proveedores.some((p) => p.ruc === prov.ruc)) emp.proveedores.push({ ruc: prov.ruc, nombre: prov.nombre })
    registrar(e, actor, 'transportista_agregado_desde_acta', 'transportistas', emp.id, `Agregado al maestro desde el acta: ${emp.razonSocial}`)
    return { ok: true, transportistaId: emp.id, vehiculoId, conductorId }
  }

  async firmarActaTransportista(actaId: string, firma: FirmaTransportista, el: EleccionTransportista, actor: Actor): Promise<ResultadoAccion<{ completa: boolean }>> {
    if (!puedeAgregarDesdeActa(actor.roles)) return falla('Solo el personal de almacén registra la firma del transportista')
    const v = validarTransportista(firma)
    if (!v.ok) return conErrores(v.errores as Record<string, string>)
    const t = tr(estadoE())
    let empId = el.transportistaId
    const todos = t.empresas.flatMap((m) => m.conductores)
    if (el.conductorId) {
      const c = todos.find((q) => q.id === el.conductorId)
      if (!c || !c.activo) return falla('Ese conductor no está en el maestro o está desactivado')
      if (c.dni !== firma.dni.trim()) return falla('El DNI no es el del conductor elegido del maestro', { dni: 'No es el DNI del conductor elegido.' })
      if (empId && c.transportistaId !== empId) return falla('Ese conductor es de otra empresa de transporte')
      empId = c.transportistaId
    }
    if (el.vehiculoId) {
      const q = t.empresas.flatMap((m) => m.vehiculos).find((y) => y.id === el.vehiculoId)
      if (!q || !q.activo) return falla('Ese vehículo no está en el maestro o está desactivado')
      if (normalizarPlaca(q.placa) !== normalizarPlaca(firma.placa)) return falla('La placa no es la del vehículo elegido del maestro', { placa: 'No es la placa del vehículo elegido.' })
      if (empId && q.transportistaId !== empId) return falla('Ese vehículo es de otra empresa de transporte')
      empId = q.transportistaId
    }
    if (empId && !t.empresas.some((m) => m.id === empId && m.activo)) return falla('Esa empresa de transporte no existe o está desactivada')
    const r = await this.firmarActa(actaId, { rol: 'TRANSPORTISTA', nombre: firma.nombre, dni: firma.dni, placa: firma.placa, imagen: firma.imagen }, actor)
    if (r.ok && empId) t.actas.push({ actaId, transportistaId: empId, vehiculoId: el.vehiculoId, conductorId: el.conductorId })
    return r
  }

  async expedientesDeIngreso(): Promise<SolicitudDetalle[]> {
    const lista = await this.listarSolicitudes()
    const detalles = await Promise.all(lista.map((s) => this.obtenerSolicitud(s.id)))
    return detalles.filter((d): d is SolicitudDetalle => !!d)
  }

  /** Pruebas: de qué transportista del maestro salió la firma de cada acta. */
  actasConTransportista() { return structuredClone(tr(estadoE()).actas) }
}

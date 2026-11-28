'use server'

import { exigirContexto } from '@/lib/contexto'
import { repositorio } from '@/services/repositorio-actual'
import type { Actor } from '@/services/repositorio'
import type { DatosAgregarDesdeActa, FirmaTransportista } from '@/services/repositorio-transportistas'
import type { EleccionTransportista, EntradaConductor, EntradaEmpresa, EntradaVehiculo } from '@/domain/transportistas'

// Maestro de transportistas de proveedores (0072). El permiso lo decide la base (y el adaptador de la demo); aquí solo se arma quién pide y se acotan los textos.
async function quien(): Promise<Actor> {
  const ctx = await exigirContexto()
  return { id: ctx.usuario.id, nombre: ctx.usuario.nombre, roles: ctx.roles }
}
const t = (v: string | undefined, max: number) => (v ?? '').slice(0, max)

export async function guardarTransportistaAccion(id: string | undefined, e: EntradaEmpresa, activo: boolean) {
  return repositorio().guardarTransportista(id, { razonSocial: t(e.razonSocial, 160), ruc: t(e.ruc, 11), contacto: t(e.contacto, 160) }, activo, await quien())
}
export async function guardarVehiculoAccion(transportistaId: string, id: string | undefined, v: EntradaVehiculo, activo: boolean) {
  return repositorio().guardarVehiculoTransportista(transportistaId, id, { placa: t(v.placa, 12), marca: t(v.marca, 60) }, activo, await quien())
}
export async function guardarConductorAccion(transportistaId: string, id: string | undefined, c: EntradaConductor, activo: boolean) {
  return repositorio().guardarConductorTransportista(transportistaId, id, { nombre: t(c.nombre, 120), dni: t(c.dni, 8), licencia: t(c.licencia, 20) }, activo, await quien())
}
export async function asociarProveedorAccion(transportistaId: string, ruc: string, nombre: string | undefined, activo: boolean) {
  return repositorio().asociarProveedorTransportista(transportistaId, t(ruc, 11), nombre?.slice(0, 160), activo, await quien())
}
export async function agregarTransportistaDesdeActaAccion(actaId: string, datos: DatosAgregarDesdeActa) {
  return repositorio().agregarTransportistaDesdeActa(actaId, datos, await quien())
}
export async function firmarActaTransportistaAccion(actaId: string, firma: FirmaTransportista, eleccion: EleccionTransportista) {
  return repositorio().firmarActaTransportista(actaId, firma, eleccion, await quien())
}
/** El maestro y los proveedores para el selector del acta (lo lee todo el personal). */
export async function maestroParaActaAccion() {
  await exigirContexto()
  return repositorio().listarTransportistas()
}

// Maestro de transportistas de proveedores (0072). Dominio puro: validaciones (las mismas que la base), permisos (espejo) y el orden de la lista del acta.
import type { Rol } from './tipos'
import { esPersonal, puede } from './permisos'

export interface VehiculoTransportista { id: string; transportistaId: string; placa: string; marca?: string; activo: boolean }
export interface ConductorTransportista { id: string; transportistaId: string; nombre: string; dni: string; licencia?: string; activo: boolean }
export interface ProveedorAsociado { ruc: string; nombre?: string }
export interface EmpresaTransportista {
  id: string
  razonSocial: string
  ruc: string
  contacto?: string
  activo: boolean
  vehiculos: VehiculoTransportista[]
  conductores: ConductorTransportista[]
  proveedores: ProveedorAsociado[]
}

export interface EntradaEmpresa { razonSocial: string; ruc: string; contacto?: string }
export interface EntradaVehiculo { placa: string; marca?: string }
export interface EntradaConductor { nombre: string; dni: string; licencia?: string }
/** Lo que se elige del maestro al firmar (todo opcional: se puede firmar escribiendo a mano, como siempre). */
export interface EleccionTransportista { transportistaId?: string; vehiculoId?: string; conductorId?: string }

type Errores<T> = Partial<Record<keyof T, string>>
type Resultado<T> = { ok: true; datos: T } | { ok: false; errores: Errores<T> }

/** «abc 123» y «ABC-123» son la misma placa (así compara la base). */
export const normalizarPlaca = (p: string) => (p ?? '').replace(/[^A-Za-z0-9]/g, '').toUpperCase()
/** Lo que se guarda: mayúsculas y sin espacios (se conserva el guion si lo escribieron). */
export const placaParaGuardar = (p: string) => (p ?? '').replace(/\s+/g, '').toUpperCase()
const recortar = (v?: string) => (v ?? '').trim()

export function validarEmpresa(e: EntradaEmpresa): Resultado<EntradaEmpresa> {
  const errores: Errores<EntradaEmpresa> = {}
  if (!recortar(e.razonSocial)) errores.razonSocial = 'Escribe la razón social de la empresa de transporte.'
  if (!/^\d{11}$/.test(recortar(e.ruc))) errores.ruc = 'El RUC tiene 11 dígitos.'
  if (Object.keys(errores).length) return { ok: false, errores }
  return { ok: true, datos: { razonSocial: recortar(e.razonSocial), ruc: recortar(e.ruc), contacto: recortar(e.contacto) || undefined } }
}

export function validarVehiculo(v: EntradaVehiculo): Resultado<EntradaVehiculo> {
  if (!/^[A-Z0-9]{5,8}$/.test(normalizarPlaca(v.placa))) return { ok: false, errores: { placa: 'La placa tiene entre 5 y 8 letras o números (por ejemplo ABC-123).' } }
  return { ok: true, datos: { placa: placaParaGuardar(v.placa), marca: recortar(v.marca) || undefined } }
}

export function validarConductor(c: EntradaConductor): Resultado<EntradaConductor> {
  const errores: Errores<EntradaConductor> = {}
  if (!recortar(c.nombre)) errores.nombre = 'Escribe el nombre del conductor.'
  if (!/^\d{8}$/.test(recortar(c.dni))) errores.dni = 'El DNI tiene 8 dígitos.'
  const lic = recortar(c.licencia).toUpperCase()
  if (lic && !/^[A-Z0-9-]{4,20}$/.test(lic)) errores.licencia = 'La licencia tiene entre 4 y 20 letras o números.'
  if (Object.keys(errores).length) return { ok: false, errores }
  return { ok: true, datos: { nombre: recortar(c.nombre), dni: recortar(c.dni), licencia: lic || undefined } }
}

/** Quién edita el maestro: el Jefe de Transporte y el Administrador (espejo de `wms.tiene_rol('jefe_transporte')`). */
export const puedeEditarTransportistas = (roles: readonly Rol[]) => roles.includes('jefe_transporte') || roles.includes('admin_wms')
/** Quién agrega desde el acta lo que falta: quien registra la firma del transportista (permiso `ejecutar`). */
export const puedeAgregarDesdeActa = (roles: readonly Rol[]) => puede(roles, 'ejecutar')
/** Quién ve la pantalla del maestro (lo lee todo el personal; en el menú, quien lo usa). */
export const puedeVerTransportistas = (roles: readonly Rol[]) =>
  esPersonal(roles) && roles.some((r) => ['jefe_transporte', 'admin_wms', 'jefe_almacen', 'direccion_tecnica', 'asistente_dt'].includes(r))

const normNombre = (s?: string) => (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()

/** ¿La empresa atiende a este proveedor? Por RUC, o por nombre cuando la solicitud no trae RUC. */
export function atiendeAProveedor(e: EmpresaTransportista, proveedor: { ruc?: string; nombre?: string }): boolean {
  if (proveedor.ruc && e.proveedores.some((p) => p.ruc === proveedor.ruc)) return true
  const n = normNombre(proveedor.nombre)
  return !!n && e.proveedores.some((p) => normNombre(p.nombre) === n)
}

/** La lista del acta: solo lo activo; primero las empresas del proveedor de la solicitud, después las demás, cada grupo por razón social. */
export function ordenarParaProveedor(empresas: readonly EmpresaTransportista[], proveedor: { ruc?: string; nombre?: string }): { empresa: EmpresaTransportista; delProveedor: boolean }[] {
  return empresas.filter((e) => e.activo)
    .map((e) => ({ empresa: { ...e, vehiculos: e.vehiculos.filter((v) => v.activo), conductores: e.conductores.filter((c) => c.activo) }, delProveedor: atiendeAProveedor(e, proveedor) }))
    .sort((a, b) => Number(b.delProveedor) - Number(a.delProveedor) || a.empresa.razonSocial.localeCompare(b.empresa.razonSocial, 'es'))
}

/**
 * ¿Lo escrito sigue siendo lo elegido del maestro? Si alguien cambia a mano el DNI o la placa, la elección de ese dato se suelta
 * (la base también lo exige: lo anotado siempre coincide con lo firmado).
 */
export function eleccionVigente(e: EleccionTransportista, escrito: { dni: string; placa: string }, empresas: readonly EmpresaTransportista[]): EleccionTransportista {
  const emp = empresas.find((x) => x.id === e.transportistaId)
  const con = emp?.conductores.find((c) => c.id === e.conductorId)
  const veh = emp?.vehiculos.find((v) => v.id === e.vehiculoId)
  const conductorId = con && con.dni === escrito.dni.trim() ? con.id : undefined
  const vehiculoId = veh && normalizarPlaca(veh.placa) === normalizarPlaca(escrito.placa) ? veh.id : undefined
  return { transportistaId: conductorId || vehiculoId ? emp?.id : undefined, conductorId, vehiculoId }
}

import 'server-only'

import type { SolicitudDetalle } from '@/domain/entradas-vistas'
import { validarTransportista } from '@/domain/entradas'
import {
  validarConductor, validarEmpresa, validarVehiculo,
  type EleccionTransportista, type EmpresaTransportista, type EntradaConductor, type EntradaEmpresa, type EntradaVehiculo,
} from '@/domain/transportistas'
import { guardarArchivo } from '../archivos'
import { procesarFirmaPng } from '../firma-imagen'
import type { Actor, ResultadoAccion } from '../repositorio'
import type { DatosAgregarDesdeActa, FirmaTransportista, RepositorioTransportistas } from '../repositorio-transportistas'
import { detallesDeSolicitudes } from './entradas-supabase'
import { StockClienteSupabase } from './stock-cliente-supabase'
import { mensajeHumano, rpc, s, traerTodo, type Fila } from './util'

// ESTE ADAPTADOR NO SE EJECUTÓ CONTRA UNA BASE REAL. Verificado contra el contrato de las funciones de la migración 0072 (probadas en Postgres local,
// tests/db/transportistas.test.ts) y por tipos. Las lecturas pasan por RLS (lee el personal); las escrituras, por las funciones (deciden el permiso).

const mal = (error: { code?: string; message: string }) => ({ ok: false as const, mensaje: mensajeHumano(error) })
const errores = (e: Record<string, string | undefined>) => ({ ok: false as const, mensaje: Object.values(e).find(Boolean) ?? 'Revisa los campos marcados.', errores: e as Record<string, string> })

export class TransportistasSupabase extends StockClienteSupabase implements RepositorioTransportistas {
  async listarTransportistas(): Promise<EmpresaTransportista[]> {
    const [emp, veh, con, prov] = await Promise.all([
      traerTodo('transportistas', 'wms', '*', ['razon_social']), traerTodo('transportista_vehiculos', 'wms', '*', ['placa']),
      traerTodo('transportista_conductores', 'wms', '*', ['nombre']), traerTodo('transportista_proveedores', 'wms'),
    ])
    return emp.map((e: Fila): EmpresaTransportista => {
      const id = String(e.id)
      return {
        id, razonSocial: String(e.razon_social), ruc: String(e.ruc), contacto: s(e.contacto), activo: e.activo !== false,
        vehiculos: veh.filter((v) => String(v.transportista_id) === id).map((v) => ({ id: String(v.id), transportistaId: id, placa: String(v.placa), marca: s(v.marca), activo: v.activo !== false })),
        conductores: con.filter((c) => String(c.transportista_id) === id).map((c) => ({ id: String(c.id), transportistaId: id, nombre: String(c.nombre), dni: String(c.dni), licencia: s(c.licencia), activo: c.activo !== false })),
        proveedores: prov.filter((p) => String(p.transportista_id) === id && p.activo !== false).map((p) => ({ ruc: String(p.ruc), nombre: s(p.nombre) })),
      }
    })
  }

  async guardarTransportista(id: string | undefined, e: EntradaEmpresa, activo: boolean, _actor: Actor): Promise<ResultadoAccion<{ id: string }>> {
    const v = validarEmpresa(e)
    if (!v.ok) return errores(v.errores)
    const { data, error } = await rpc('guardar_transportista', { p_id: id ?? null, p_razon_social: v.datos.razonSocial, p_ruc: v.datos.ruc, p_contacto: v.datos.contacto ?? null, p_activo: activo })
    return error ? mal(error) : { ok: true, id: String(data) }
  }

  async guardarVehiculoTransportista(transportistaId: string, id: string | undefined, x: EntradaVehiculo, activo: boolean, _actor: Actor): Promise<ResultadoAccion<{ id: string }>> {
    const v = validarVehiculo(x)
    if (!v.ok) return errores(v.errores)
    const { data, error } = await rpc('guardar_vehiculo_transportista', { p_id: id ?? null, p_transportista: transportistaId, p_placa: v.datos.placa, p_marca: v.datos.marca ?? null, p_activo: activo })
    return error ? mal(error) : { ok: true, id: String(data) }
  }

  async guardarConductorTransportista(transportistaId: string, id: string | undefined, x: EntradaConductor, activo: boolean, _actor: Actor): Promise<ResultadoAccion<{ id: string }>> {
    const v = validarConductor(x)
    if (!v.ok) return errores(v.errores)
    const { data, error } = await rpc('guardar_conductor_transportista', { p_id: id ?? null, p_transportista: transportistaId, p_nombre: v.datos.nombre, p_dni: v.datos.dni, p_licencia: v.datos.licencia ?? null, p_activo: activo })
    return error ? mal(error) : { ok: true, id: String(data) }
  }

  async asociarProveedorTransportista(transportistaId: string, ruc: string, nombre: string | undefined, activo: boolean, _actor: Actor): Promise<ResultadoAccion> {
    if (!/^\d{11}$/.test(ruc.trim())) return { ok: false, mensaje: 'El RUC del proveedor tiene 11 dígitos.' }
    const { error } = await rpc('asociar_proveedor_transportista', { p_transportista: transportistaId, p_ruc: ruc.trim(), p_nombre: nombre ?? null, p_activo: activo })
    return error ? mal(error) : { ok: true }
  }

  async agregarTransportistaDesdeActa(actaId: string, d: DatosAgregarDesdeActa, _actor: Actor): Promise<ResultadoAccion<{ transportistaId: string; vehiculoId?: string; conductorId?: string }>> {
    if (!d.transportistaId) { const v = validarEmpresa(d.empresa ?? { razonSocial: '', ruc: '' }); if (!v.ok) return errores(v.errores) }
    if (d.vehiculo) { const v = validarVehiculo(d.vehiculo); if (!v.ok) return errores(v.errores) }
    if (d.conductor) { const v = validarConductor(d.conductor); if (!v.ok) return errores(v.errores) }
    const { data, error } = await rpc('agregar_transportista_desde_acta', {
      p_acta: actaId, p_transportista: d.transportistaId ?? null, p_razon_social: d.empresa?.razonSocial ?? null, p_ruc: d.empresa?.ruc ?? null,
      p_placa: d.vehiculo?.placa ?? null, p_marca: d.vehiculo?.marca ?? null, p_nombre: d.conductor?.nombre ?? null, p_dni: d.conductor?.dni ?? null, p_licencia: d.conductor?.licencia ?? null,
    })
    if (error) return mal(error)
    const r = (data ?? {}) as Fila
    return { ok: true, transportistaId: String(r.transportista_id), vehiculoId: s(r.vehiculo_id), conductorId: s(r.conductor_id) }
  }

  async firmarActaTransportista(actaId: string, firma: FirmaTransportista, eleccion: EleccionTransportista, _actor: Actor): Promise<ResultadoAccion<{ completa: boolean }>> {
    const v = validarTransportista(firma)
    if (!v.ok) return errores(v.errores as Record<string, string>)
    // Igual que la firma de siempre: la imagen va al Storage y la base recibe su referencia (con la huella SHA-256).
    const png = procesarFirmaPng(firma.imagen)
    if ('error' in png) return { ok: false, mensaje: png.error, errores: { imagen: png.error } }
    let ref: string
    try { ref = (await guardarArchivo('firmas', `${png.hash}.png`, png.bytes, 'image/png')).ref } catch (e) { return { ok: false, mensaje: e instanceof Error ? e.message : 'No se pudo guardar la firma.' } }
    const { data, error } = await rpc('firmar_acta_transportista', {
      p_acta: actaId, p_transportista: eleccion.transportistaId ?? null, p_vehiculo: eleccion.vehiculoId ?? null, p_conductor: eleccion.conductorId ?? null,
      p_nombre: firma.nombre.trim(), p_dni: firma.dni.trim(), p_placa: firma.placa.trim(), p_imagen: ref,
    })
    return error ? mal(error) : { ok: true, completa: Boolean((data as { completa?: boolean } | null)?.completa) }
  }

  async expedientesDeIngreso(): Promise<SolicitudDetalle[]> {
    return detallesDeSolicitudes()
  }
}

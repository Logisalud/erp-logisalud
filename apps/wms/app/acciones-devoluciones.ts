'use server'

import { revalidatePath } from 'next/cache'
import { exigirContexto } from '@/lib/contexto'
import { repositorio } from '@/services/repositorio-actual'
import type { ConteoLinea, EntradaCanje, EntradaCaso, HitoGreen } from '@/domain/devoluciones'
import type { Actor } from '@/services/repositorio'
import type { NotaDevolucion } from '@/services/repositorio-devoluciones'

async function quien(): Promise<Actor> {
  const ctx = await exigirContexto()
  return { id: ctx.usuario.id, nombre: ctx.usuario.nombre, roles: ctx.roles }
}
const refrescar = () => revalidatePath('/devoluciones', 'layout')

export async function buscarOrdenDevolucionAccion(texto: string) { return repositorio().ordenesParaDevolucion(texto, await quien()) }
export async function ordenesRecientesDevolucionAccion() { return repositorio().ordenesRecientesParaDevolucion(await quien()) }
export async function crearCasoDevolucionAccion(e: EntradaCaso) { const r = await repositorio().crearCasoDevolucion(e, await quien()); refrescar(); return r }
export async function decidirExcepcionAccion(id: string, aprobar: boolean, motivo: string) { const r = await repositorio().decidirExcepcionDevolucion(id, aprobar, motivo, await quien()); refrescar(); return r }
export async function registrarConteoAccion(id: string, conteo: ConteoLinea[]) { const r = await repositorio().registrarConteoDevolucion(id, conteo, await quien()); refrescar(); return r }
export async function verificarConteoAccion(id: string) { const r = await repositorio().verificarConteoDevolucion(id, await quien()); refrescar(); return r }
export async function registrarNotaAccion(id: string, nota: NotaDevolucion) { const r = await repositorio().registrarNotaDevolucion(id, nota, await quien()); refrescar(); return r }
export async function cerrarBajaGuiaAccion(id: string, fecha: string) { const r = await repositorio().cerrarTareaBajaGuia(id, fecha, await quien()); refrescar(); return r }
export async function marcarAvisoAccion(id: string) { const r = await repositorio().marcarAvisoDevolucion(id, await quien()); refrescar(); return r }
/** 0092: sin factura o boleta, el caso aprobado no creó su solicitud de ingreso: se escribe aquí y se crea. */
export async function crearIngresoDevolucionAccion(id: string, docTipo: 'FACTURA' | 'BOLETA', docNumero: string) { const r = await repositorio().crearIngresoDeDevolucion(id, docTipo, docNumero, await quien()); refrescar(); revalidatePath('/entradas', 'layout'); return r }

// ── Fase B ──
export async function programarRecojoAccion(id: string, fecha: string) { const r = await repositorio().programarRecojoDevolucion(id, fecha, await quien()); refrescar(); return r }
export async function registrarRetiroAccion(id: string, fecha: string) { const r = await repositorio().registrarRetiroDevolucion(id, fecha, await quien()); refrescar(); return r }
export async function registrarHitoAccion(id: string, hito: HitoGreen, fecha: string, ticket: string) { const r = await repositorio().registrarHitoDevolucion(id, hito, fecha, ticket, await quien()); refrescar(); return r }
export async function registrarCanjeAccion(id: string, canje: EntradaCanje) { const r = await repositorio().registrarCanjeDevolucion(id, canje, await quien()); refrescar(); return r }
/** El token en claro vuelve una sola vez: la ficha arma el enlace y el mensaje para copiar. */
export async function crearEnlaceAccion(id: string) { const r = await repositorio().crearEnlaceDevolucion(id, await quien()); refrescar(); return r }

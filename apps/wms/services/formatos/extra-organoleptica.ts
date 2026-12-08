import 'server-only'
import type { OrganolepticaVista } from '@/domain/entradas-vistas'
import type { ExtraActaOrganoleptica } from '@/domain/acta-organoleptica-formato'
import { createHash } from 'node:crypto'
import { repositorio } from '@/services/repositorio-actual'
import { leerArchivo } from '@/services/archivos'

/** Lo que el formato LS-FR.55.02 pide y el acta no guarda: el proveedor o cliente y la cantidad pedida, que salen de la solicitud de ingreso. */
export async function extraOrganoleptica(a: OrganolepticaVista): Promise<ExtraActaOrganoleptica> {
  const sol = await repositorio().obtenerSolicitud(a.solicitudId).catch(() => null)
  const linea = sol?.lineas.find((l) => l.productoId === a.productoId && l.lote === a.lote) ?? sol?.lineas.find((l) => l.productoId === a.productoId)
  return { contraparte: sol?.contraparteNombre, cantidadPedida: linea ? (linea.inicial ?? linea.cantidad) : undefined, firmaDtPng: await firmaDt(a) }
}

/** La firma de Dirección Técnica, solo si el archivo coincide con la huella guardada al firmar. */
async function firmaDt(a: OrganolepticaVista): Promise<Uint8Array | undefined> {
  const f = a.firmaDt
  if (a.estado !== 'FIRMADA' || !f?.imagenRef || !f.imagenHash) return undefined
  const bytes = await leerArchivo(f.imagenRef).catch(() => null)
  return bytes && createHash('sha256').update(bytes).digest('hex') === f.imagenHash ? new Uint8Array(bytes) : undefined
}

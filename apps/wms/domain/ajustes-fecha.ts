// 0081 · Corrección de fecha y hora en actas ya firmadas (Sebas, 8-dic-2026).
// Lo firmado no se toca: cada corrección es una fila aparte (valor anterior, nuevo, motivo, quién y cuándo) y el acta se MUESTRA con la última de cada dato.
import type { ActaRecepcionVista, OrganolepticaVista } from './entradas-vistas'
import type { Rol } from './tipos'

export type ActaTipoAjuste = 'RECEPCION' | 'ORGANOLEPTICA'
export type CampoAjuste = 'FECHA_ACTA' | 'HORA_INICIO' | 'HORA_FIN' | 'FIRMA_JEFE_ALMACEN' | 'FIRMA_DIRECCION_TECNICA'

export interface AjusteFechaVista {
  campo: CampoAjuste
  valor: string
  anterior?: string
  motivo: string
  por: string
  creadoEn: string
}

export const ETIQUETA_CAMPO_AJUSTE: Record<CampoAjuste, string> = {
  FECHA_ACTA: 'Fecha del acta',
  HORA_INICIO: 'Hora de inicio',
  HORA_FIN: 'Hora final',
  FIRMA_JEFE_ALMACEN: 'Fecha y hora de la firma del Jefe de Almacén',
  FIRMA_DIRECCION_TECNICA: 'Fecha y hora de la firma de Dirección Técnica',
}

export const CAMPOS_POR_ACTA: Record<ActaTipoAjuste, CampoAjuste[]> = {
  RECEPCION: ['FECHA_ACTA', 'HORA_INICIO', 'HORA_FIN', 'FIRMA_JEFE_ALMACEN', 'FIRMA_DIRECCION_TECNICA'],
  ORGANOLEPTICA: ['FIRMA_DIRECCION_TECNICA'],
}

/** Quién corrige qué: Dirección Técnica, la hora de su firma; el Jefe de Almacén, lo demás del acta de recepción. El Administrador cuenta como los dos (como en la base). */
export function camposQuePuedeCorregir(tipo: ActaTipoAjuste, roles: readonly Rol[]): CampoAjuste[] {
  const admin = roles.includes('admin_wms')
  const dt = admin || roles.includes('direccion_tecnica')
  const jefe = admin || roles.includes('jefe_almacen')
  return CAMPOS_POR_ACTA[tipo].filter((c) => (c === 'FIRMA_DIRECCION_TECNICA' ? dt : jefe))
}

export const MOTIVO_MINIMO = 5

/** Las mismas reglas que la base: motivo, fecha válida, no futura y no de hace más de un año. */
export function validarAjusteFecha(valor: string, motivo: string, ahora = new Date()): string | null {
  if (motivo.trim().length < MOTIVO_MINIMO) return 'Cuéntanos por qué se corrige (al menos 5 letras)'
  const t = Date.parse(valor)
  if (!valor || Number.isNaN(t)) return 'Escribe la fecha y la hora correctas'
  if (t > ahora.getTime() + 5 * 60_000) return 'La fecha y hora no pueden ser futuras'
  if (t < ahora.getTime() - 366 * 86_400_000) return 'La fecha es de hace más de un año: revisa el año'
  return null
}

/** «2026-12-08T09:30» (hora de Lima, lo que da un <input type="datetime-local">) → ISO con zona. Lima no tiene horario de verano: siempre −05:00. */
export function limaAIso(local: string): string | null {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(local.trim())
  return m ? new Date(`${m[1]}T${m[2]}:00-05:00`).toISOString() : null
}
/** ISO → «2026-12-08T09:30» en hora de Lima (para precargar el campo). */
export function isoALima(iso?: string): string {
  if (!iso || Number.isNaN(Date.parse(iso))) return ''
  return new Date(Date.parse(iso) - 5 * 3_600_000).toISOString().slice(0, 16)
}

/** La última corrección de cada dato. Para las firmas, solo cuenta si se hizo después de esa firma (si el acta se volvió a firmar, la corrección vieja ya no aplica). */
export function vigentes(ajustes: readonly AjusteFechaVista[] = [], desde: Partial<Record<CampoAjuste, string>> = {}): Partial<Record<CampoAjuste, AjusteFechaVista>> {
  const out: Partial<Record<CampoAjuste, AjusteFechaVista>> = {}
  for (const a of [...ajustes].sort((x, y) => x.creadoEn.localeCompare(y.creadoEn))) {
    const d = desde[a.campo]
    if (d && Date.parse(a.creadoEn) < Date.parse(d)) continue
    out[a.campo] = a
  }
  return out
}

/** El acta de recepción como se muestra (pantalla, PDF y Excel): con la última corrección de cada dato. `fechaActa` es la fecha que va en el encabezado. */
export function actaRecepcionConAjustes<T extends ActaRecepcionVista>(acta: T): T & { fechaActa?: string } {
  if (!acta.ajustesFecha?.length) return acta
  const firmaJefe = acta.firmas.find((f) => f.rol === 'JEFE_ALMACEN')
  const firmaDt = acta.firmas.find((f) => f.rol === 'DIRECCION_TECNICA')
  const v = vigentes(acta.ajustesFecha, { FIRMA_JEFE_ALMACEN: firmaJefe?.firmadoEnOriginal ?? firmaJefe?.firmadoEn, FIRMA_DIRECCION_TECNICA: firmaDt?.firmadoEnOriginal ?? firmaDt?.firmadoEn })
  const firma = (rol: string) => (rol === 'JEFE_ALMACEN' ? v.FIRMA_JEFE_ALMACEN : rol === 'DIRECCION_TECNICA' ? v.FIRMA_DIRECCION_TECNICA : undefined)
  return {
    ...acta,
    fechaActa: v.FECHA_ACTA?.valor ?? acta.fechaActa,
    contenido: acta.contenido && {
      ...acta.contenido,
      ingreso: { ...acta.contenido.ingreso, horaInicio: v.HORA_INICIO?.valor ?? acta.contenido.ingreso.horaInicio, horaFin: v.HORA_FIN?.valor ?? acta.contenido.ingreso.horaFin },
    },
    firmas: acta.firmas.map((f) => { const a = firma(f.rol); return a ? { ...f, firmadoEn: a.valor, firmadoEnOriginal: f.firmadoEnOriginal ?? f.firmadoEn } : f }),
  }
}

/** El acta organoléptica como se muestra: la fecha y hora de la firma de DT con su última corrección. */
export function organolepticaConAjustes<T extends OrganolepticaVista>(o: T): T {
  const a = vigentes(o.ajustesFecha).FIRMA_DIRECCION_TECNICA
  return a ? { ...o, decididoEn: a.valor, decididoEnOriginal: o.decididoEnOriginal ?? o.decididoEn } : o
}

/** Nota corta para el pie del PDF: «Fecha y hora corregidas: … (motivo)». */
export function notaAjustes(ajustes?: readonly AjusteFechaVista[]): string | null {
  const v = Object.values(vigentes(ajustes))
  if (!v.length) return null
  return `Corregido después de firmar (queda el registro): ${v.map((a) => `${ETIQUETA_CAMPO_AJUSTE[a.campo].toLowerCase()} por ${a.por} — ${a.motivo}`).join('; ')}.`
}

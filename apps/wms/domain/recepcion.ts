// Recepción con stock (migración 0070): reglas puras para el saldo que espera en Recepción, la Cuarentena prevista,
// las líneas quitadas de una solicitud y el saldo pendiente de una línea de OC. La base de datos repite estas reglas.
//
// · Al verificar cada línea nace su saldo en la posición de Recepción elegida (A-1..A-5, A-M1) con estado Cuarentena: Recepción NUNCA es un estado.
// · Al emitirse el acta (cuarta firma) el saldo pasa solo a la posición de Cuarentena prevista; si el acta se anula, vuelve a Recepción.
// · Si un saldo pasa más de `plazo_en_recepcion_horas` (24) en Recepción, se avisa a Dirección Técnica y al Jefe de Almacén.

export const PLAZO_EN_RECEPCION_HORAS_DEFECTO = 24

/** ¿Lleva el saldo en Recepción más que el plazo? */
export function enRecepcionVencido(desdeIso: string | undefined, ahoraIso: string, plazoHoras = PLAZO_EN_RECEPCION_HORAS_DEFECTO): boolean {
  return !!desdeIso && Date.parse(ahoraIso) - Date.parse(desdeIso) > plazoHoras * 3_600_000
}

/** «hace 40 min», «hace 5 h», «hace 2 d». */
export function antiguedad(desdeIso: string | undefined, ahoraIso: string): string | null {
  if (!desdeIso) return null
  const min = Math.max(0, Math.floor((Date.parse(ahoraIso) - Date.parse(desdeIso)) / 60_000))
  if (min < 60) return `hace ${min} min`
  const h = Math.floor(min / 60)
  if (h < 48) return `hace ${h} h`
  return `hace ${Math.floor(h / 24)} d`
}

/** «En recepción · A-3 · hace 5 h»: cómo se muestra en el mapa y en los reportes un saldo que espera el acta. */
export function textoEnRecepcion(codigo: string, desdeIso: string | undefined, ahoraIso: string): string {
  const a = antiguedad(desdeIso, ahoraIso)
  return `En recepción · ${codigo}${a ? ` · ${a}` : ''}`
}

export interface OpcionCuarentena { id: string; codigo: string; ocupadas: number; prevista?: boolean }

/** La Cuarentena prevista por defecto: la primera libre (sin stock ni otra recepción que la tenga prevista); si no, la primera sin stock; si no, la primera. */
export function cuarentenaPorDefecto(opciones: readonly OpcionCuarentena[]): string | undefined {
  const orden = [...opciones].sort((a, b) => a.codigo.localeCompare(b.codigo, 'es', { numeric: true }))
  return (orden.find((o) => o.ocupadas === 0 && !o.prevista) ?? orden.find((o) => o.ocupadas === 0) ?? orden[0])?.id
}

// ── Quitar una línea de la solicitud ─────────────────────────────────────────────────────────────────────────────

export type MotivoQuitar = 'NO_FACTURADO' | 'PENDIENTE_LLEGADA' | 'OTRO'
export const MOTIVOS_QUITAR: readonly MotivoQuitar[] = ['NO_FACTURADO', 'PENDIENTE_LLEGADA', 'OTRO']
export const ETIQUETA_MOTIVO_QUITAR: Record<MotivoQuitar, string> = {
  NO_FACTURADO: 'No facturado',
  PENDIENTE_LLEGADA: 'Pendiente de llegada',
  OTRO: 'Otro',
}

export interface QuitarLinea { motivo: MotivoQuitar; detalle?: string; fechaEstimada?: string }

/** Lo que falta para quitar una línea (null si está completo). La fecha estimada es opcional. */
export function validarQuitar(q: Partial<QuitarLinea>): string | null {
  if (!q.motivo || !MOTIVOS_QUITAR.includes(q.motivo)) return 'Elige por qué se quita: no facturado, pendiente de llegada u otro motivo.'
  if (q.motivo === 'OTRO' && !q.detalle?.trim()) return 'Cuenta el motivo: con «Otro» hay que escribirlo.'
  if (q.fechaEstimada && !/^\d{4}-\d{2}-\d{2}$/.test(q.fechaEstimada)) return 'La fecha estimada no es válida.'
  return null
}

/** El texto del motivo para el historial: «No facturado · llegaría el 05/12/2026». */
export function textoQuitar(q: QuitarLinea): string {
  const base = q.motivo === 'OTRO' ? `Otro: ${q.detalle?.trim() ?? ''}` : ETIQUETA_MOTIVO_QUITAR[q.motivo]
  return q.fechaEstimada ? `${base} · llegaría el ${q.fechaEstimada.split('-').reverse().join('/')}` : base
}

// ── Saldo pendiente de una línea de OC ───────────────────────────────────────────────────────────────────────────

/**
 * Saldo pendiente = pedido − recibido − comprometido en solicitudes abiertas del WMS.
 * «Recibido» = lo mayor entre lo que Compras tiene registrado y lo confirmado en solicitudes cerradas del WMS: lo confirmado en el WMS que
 * Compras todavía no copió también cuenta (el WMS no escribe en Compras; cuando Compras lo copia, no se cuenta dos veces).
 * Una línea quitada (cantidad 0) no compromete nada: su saldo queda libre para una nueva solicitud.
 */
export function saldoPendienteOc(x: { pedida: number; recibidaCompras: number; recibidaWms: number; comprometidaWms: number }): number {
  return Math.max(0, x.pedida - Math.max(x.recibidaCompras, x.recibidaWms) - x.comprometidaWms)
}

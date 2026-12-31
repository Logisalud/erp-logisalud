import type { Regulatorio } from './tipos'

export type SituacionRS = 'VIGENTE' | 'POR_VENCER' | 'VENCIDO' | 'SIN_DATO' | 'NO_APLICA'

/**
 * «NO APLICA» en el registro sanitario = el producto no tiene registro sanitario (no lo necesita). Es un dato completo: no pide vencimiento
 * y no bloquea aprobar sus lotes (Gerencia, 16-dic-2026). La base aplica la misma regla (0091).
 */
export function rsNoAplica(registroSanitario: string | undefined | null): boolean {
  return (registroSanitario ?? '').trim().replace(/\s+/g, ' ').toUpperCase() === 'NO APLICA'
}

/** Días de aviso antes de que venza el registro sanitario. */
export const DIAS_AVISO_RS = 90

const MS_DIA = 86_400_000

export function diasHasta(fecha: string, hoy: string): number {
  return Math.round((Date.parse(`${fecha}T00:00:00Z`) - Date.parse(`${hoy}T00:00:00Z`)) / MS_DIA)
}

export function situacionRS(rsVence: string | undefined | null, hoy: string, registroSanitario?: string | null): SituacionRS {
  if (rsNoAplica(registroSanitario)) return 'NO_APLICA'
  if (!rsVence) return 'SIN_DATO'
  const d = diasHasta(rsVence, hoy)
  if (d < 0) return 'VENCIDO'
  if (d <= DIAS_AVISO_RS) return 'POR_VENCER'
  return 'VIGENTE'
}

/**
 * Piloto (PIL-8): los productos los crea Compras; el WMS los completa. Estos son los seis datos de la ficha que se completan.
 * 0071 (Gerencia, 27-nov-2026): solo BLOQUEAN aprobar un lote los del parámetro `ficha_campos_obligatorios` (por defecto el registro sanitario y su vencimiento;
 * Dirección Técnica o el Administrador suman otros). La base exige lo mismo con `wms.producto_completo`. Los demás datos se completan, pero no bloquean.
 */
export type CampoFicha = 'registro_sanitario' | 'rs_vence' | 'fabricante' | 'forma_presentacion' | 'concentracion' | 'condicion_almacenamiento'
export const DATOS_PARA_COMPLETAR: readonly { campo: CampoFicha; clave: 'registroSanitario' | 'rsVence' | 'fabricante' | 'formaPresentacion' | 'concentracion' | 'condicionAlmacenamiento'; etiqueta: string }[] = [
  { campo: 'registro_sanitario', clave: 'registroSanitario', etiqueta: 'Registro sanitario' },
  { campo: 'rs_vence', clave: 'rsVence', etiqueta: 'Vencimiento del registro' },
  { campo: 'fabricante', clave: 'fabricante', etiqueta: 'Fabricante' },
  { campo: 'forma_presentacion', clave: 'formaPresentacion', etiqueta: 'Forma farmacéutica' },
  { campo: 'concentracion', clave: 'concentracion', etiqueta: 'Concentración' },
  { campo: 'condicion_almacenamiento', clave: 'condicionAlmacenamiento', etiqueta: 'Condición de almacenamiento' },
]
/** El registro sanitario y su vencimiento bloquean siempre. */
export const CAMPOS_FICHA_SIEMPRE: readonly CampoFicha[] = ['registro_sanitario', 'rs_vence']
export const CAMPOS_FICHA_POR_DEFECTO: readonly CampoFicha[] = CAMPOS_FICHA_SIEMPRE

/** El valor del parámetro («registro_sanitario,rs_vence,fabricante») → la lista, en orden fijo, con los dos de siempre e ignorando nombres desconocidos. */
export function camposFichaDesdeTexto(valor: string | undefined | null): CampoFicha[] {
  const pedidos = new Set((valor ?? '').toLowerCase().replace(/\s+/g, '').split(',').filter(Boolean))
  return DATOS_PARA_COMPLETAR.map((d) => d.campo).filter((c) => CAMPOS_FICHA_SIEMPRE.includes(c) || pedidos.has(c))
}
export const camposFichaATexto = (campos: readonly CampoFicha[]) => camposFichaDesdeTexto(campos.join(',')).join(',')

/** Lo que falta para poder aprobar un lote (vacío = completo), según los campos que bloquean. */
export function datosFaltantes(reg: Regulatorio | undefined | null, obligatorios: readonly CampoFicha[] = CAMPOS_FICHA_POR_DEFECTO): string[] {
  const lista = camposFichaDesdeTexto(obligatorios.join(','))
  const sinRegistro = rsNoAplica(reg?.registroSanitario)
  return DATOS_PARA_COMPLETAR.filter((d) => lista.includes(d.campo) && !(d.campo === 'rs_vence' && sinRegistro) && !String(reg?.[d.clave] ?? '').trim()).map((d) => d.etiqueta)
}
/** Los datos de la ficha que siguen vacíos aunque no bloqueen (para invitar a completarlos). */
export function datosVacios(reg: Regulatorio | undefined | null): string[] {
  const sinRegistro = rsNoAplica(reg?.registroSanitario)
  return DATOS_PARA_COMPLETAR.filter((d) => !(d.campo === 'rs_vence' && sinRegistro) && !String(reg?.[d.clave] ?? '').trim()).map((d) => d.etiqueta)
}
export const productoCompleto = (reg: Regulatorio | undefined | null, obligatorios: readonly CampoFicha[] = CAMPOS_FICHA_POR_DEFECTO): boolean => datosFaltantes(reg, obligatorios).length === 0

/** 0094: el valor del parámetro `registro_sanitario_bloquea`. Solo un «no» explícito quita el freno. */
export const rsBloqueaDesdeTexto = (valor: string | undefined | null): boolean => (valor ?? '').trim().toLowerCase() !== 'no'
/** 0094: ¿la ficha deja aprobar lotes? Sin el freno del registro, solo cuentan los demás datos que Dirección Técnica marcó como obligatorios. */
export const fichaPermiteAprobar = (reg: Regulatorio | undefined | null, obligatorios: readonly CampoFicha[] = CAMPOS_FICHA_POR_DEFECTO, rsBloquea = true): boolean =>
  rsBloquea ? productoCompleto(reg, obligatorios)
    : DATOS_PARA_COMPLETAR.every((d) => CAMPOS_FICHA_SIEMPRE.includes(d.campo) || !obligatorios.includes(d.campo) || !!String(reg?.[d.clave] ?? '').trim())

export const MENSAJE_PENDIENTE_DT = 'El producto está pendiente de Dirección Técnica: faltan sus datos regulatorios. Complétalos en su ficha antes de aprobar sus lotes.'

export type BloqueoAprobacion =
  | { puede: true }
  | { puede: false; motivo: 'SIN_REGISTRO' | 'RS_VENCIDO' | 'SIN_VALIDAR' | 'INCOMPLETO'; mensaje: string }

/** Un lote solo puede aprobarse con el registro sanitario y su vencimiento cargados, y vigente (D-37: sin segunda validación); «NO APLICA» no pide vencimiento. */
export function puedeAprobarse(reg: Regulatorio | undefined, hoy: string, obligatorios: readonly CampoFicha[] = CAMPOS_FICHA_POR_DEFECTO): BloqueoAprobacion {
  if (!reg?.registroSanitario || (!reg.rsVence && !rsNoAplica(reg.registroSanitario))) {
    return {
      puede: false,
      motivo: 'SIN_REGISTRO',
      mensaje: 'El producto no tiene cargados su registro sanitario y su vencimiento. Dirección Técnica debe completarlos.',
    }
  }
  if (!productoCompleto(reg, obligatorios)) return { puede: false, motivo: 'INCOMPLETO', mensaje: MENSAJE_PENDIENTE_DT }
  if (reg.estadoValidacion === 'PENDIENTE' || reg.estadoValidacion === 'OBSERVADO') {
    return { puede: false, motivo: 'SIN_VALIDAR', mensaje: 'El producto todavía no está validado. Dirección Técnica debe validarlo antes de aprobar sus lotes.' }
  }
  if (situacionRS(reg.rsVence, hoy) === 'VENCIDO') {
    return {
      puede: false,
      motivo: 'RS_VENCIDO',
      mensaje: 'El registro sanitario está vencido. El lote no se puede aprobar hasta que Dirección Técnica lo resuelva.',
    }
  }
  return { puede: true }
}

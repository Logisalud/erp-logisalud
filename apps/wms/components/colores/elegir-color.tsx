'use client'

import { marcarColorStockAccion } from '@/app/acciones-colores'
import { COLORES_STOCK, type ColorStock } from '@/domain/colores-stock'
import type { Estado } from '@/domain/tipos'
import { useAccion } from '../usar-accion'

/** Cambia el color de un lote en un estado. Se guarda al elegir. */
export function ElegirColor({ loteId, estado, lote, color }: { loteId: string; estado: Estado; lote: string; color?: ColorStock }) {
  const { pendiente, mensaje, ejecutar } = useAccion()
  return (
    <div>
      <select className="campo" aria-label={`Color del lote ${lote}`} value={color ?? ''} disabled={pendiente} data-testid="elegir-color"
        onChange={(e) => { const c = (e.target.value || null) as ColorStock | null; ejecutar(() => marcarColorStockAccion(loteId, estado, c), { exito: 'Guardado' }) }}>
        <option value="">Sin color</option>
        {COLORES_STOCK.map((c) => <option key={c.color} value={c.color}>{c.etiqueta}</option>)}
      </select>
      <p className={`mt-1 text-xs ${mensaje?.tipo === 'error' ? 'text-red-800' : 'text-gray-600'}`} role="status">{pendiente ? 'Guardando…' : mensaje?.texto}</p>
    </div>
  )
}

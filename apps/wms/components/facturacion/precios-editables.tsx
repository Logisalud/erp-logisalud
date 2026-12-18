'use client'

import { useMemo, useState } from 'react'
import { aplicarValoresUnitarios, type LineaComprobante } from '@/domain/facturacion'
import type { ColumnaExtra } from './documento-comprobante'

/**
 * Cambiar el V/U (solo Facturación: Arlette y Marycielo). Una columna «Nuevo V/U» con el de lista como guía y, si algo cambia, el motivo.
 * El servidor vuelve a calcular y a validar: aquí solo se muestra cómo queda.
 */
export function usePreciosEditables(lineas: readonly LineaComprobante[], o: { activo: boolean; tope?: boolean; filtro?: (l: LineaComprobante) => boolean }) {
  const [valores, setValores] = useState<Record<number, string>>({})
  const [motivo, setMotivo] = useState('')
  const numericos = useMemo(() => {
    const m: Record<number, number> = {}
    for (const [k, v] of Object.entries(valores)) if (v.trim() !== '') m[Number(k)] = Number(v.replace(',', '.'))
    return m
  }, [valores])
  // La vista previa se calcula aunque falte el motivo; el motivo se exige aparte (errores).
  const vista = useMemo(() => aplicarValoresUnitarios(lineas, numericos, 'vista previa', { tope: o.tope }), [lineas, numericos, o.tope])
  const resultado = useMemo(() => aplicarValoresUnitarios(lineas, numericos, motivo, { tope: o.tope }), [lineas, numericos, motivo, o.tope])
  const cambiadas = vista.ok ? vista.cambiadas : Object.keys(numericos).length
  const columna: ColumnaExtra | undefined = !o.activo ? undefined : {
    titulo: 'Nuevo V/U',
    celda: (l) => l.bonificacion || (o.filtro && !o.filtro(l)) ? <span className="text-xs text-gray-500">—</span> : (
      <span className="inline-flex items-center gap-1">
        <label htmlFor={`vu-${l.item}`} className="sr-only">Nuevo V/U del ítem {l.item}</label>
        <input id={`vu-${l.item}`} type="text" inputMode="decimal" className="campo !w-24 text-right tabular" placeholder={(l.valorLista ?? l.valorUnitario).toFixed(3)}
          value={valores[l.item] ?? ''} onChange={(e) => setValores((x) => ({ ...x, [l.item]: e.target.value }))} data-testid="nuevo-vu" />
      </span>
    ),
  }
  const campoMotivo = o.activo && cambiadas > 0 ? (
    <div data-testid="motivo-precio-bloque">
      <label htmlFor="motivo-precio" className="etiqueta">¿Por qué cambias el precio?</label>
      <input id="motivo-precio" className="campo" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej.: precio pactado con el cliente" data-testid="motivo-precio" />
      <p className="mt-1 text-xs text-gray-600">Queda guardado en la línea junto con el precio de lista.</p>
    </div>
  ) : null
  return {
    columna, campoMotivo,
    lineas: vista.ok ? vista.lineas : [...lineas],
    errores: resultado.ok ? [] : resultado.errores,
    cambios: o.activo && Object.keys(numericos).length > 0 ? { valores: numericos, motivo } : undefined,
  }
}

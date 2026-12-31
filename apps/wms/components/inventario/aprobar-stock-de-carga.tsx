'use client'

import { useState } from 'react'
import { CheckCircle2 } from 'lucide-react'
import { aprobarStockDeCargaAccion } from '@/app/acciones-stock-de-carga'
import { textoVencimiento } from '@/domain/fechas'
import { errorDeAprobacion, type StockPorAprobar } from '@/domain/stock-de-carga'
import { ChipEstado } from '../chips'
import { Aviso } from '../entradas/aviso'
import { useAccion } from '../usar-accion'

/** 0094: la lista de lotes de la carga inicial que esperan decisión. Se aprueba uno por uno, eligiendo su rack. */
export function AprobarStockDeCarga({ filas, racks, hoy }: { filas: StockPorAprobar[]; racks: Record<string, { id: string; codigo: string }[]>; hoy: string }) {
  const { pendiente, mensaje, ejecutar, limpiar } = useAccion()
  const [abierta, setAbierta] = useState<string | null>(null)
  const [rack, setRack] = useState(''); const [cantidad, setCantidad] = useState(''); const [nota, setNota] = useState('')
  const [error, setError] = useState<string | null>(null)
  const abrir = (k: string, f: StockPorAprobar) => { limpiar(); setError(null); setRack(''); setCantidad(String(f.cantidad)); setNota(''); setAbierta(k) }

  function aprobar(f: StockPorAprobar) {
    const e = errorDeAprobacion(f, rack, Number(cantidad), hoy)
    setError(e)
    if (e) return
    const codigo = racks[f.propietarioId]?.find((r) => r.id === rack)?.codigo
    ejecutar(() => aprobarStockDeCargaAccion({ loteId: f.loteId, desdeId: f.posicionId, estado: f.estado, hastaId: rack, cantidad: Number(cantidad), nota: nota.trim() || undefined }),
      { exito: `Listo: ${Number(cantidad).toLocaleString('es-PE')} u del lote ${f.lote} aprobadas. Llévalas a ${codigo}.`, alExito: () => setAbierta(null) })
  }

  return (
    <div className="space-y-3">
      {mensaje?.tipo === 'ok' && <Aviso tipo="ok" testid="aprobar-ok">{mensaje.texto}</Aviso>}
      <ul className="divide-y divide-gray-200 rounded-lg border border-gray-200 bg-white" data-testid="lista-por-aprobar">
        {filas.map((f) => {
          const k = `${f.loteId}|${f.posicionId}|${f.estado}`
          const vencido = !!f.vence && f.vence < hoy
          return (
            <li key={k} className="p-4" data-testid="fila-por-aprobar">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 flex-1 basis-64">
                  <p className="font-medium text-gray-900">{f.producto}</p>
                  <p className="mt-0.5 text-sm text-gray-700"><span className="tabular">{f.codigo}</span> · lote <span className="tabular">{f.lote}</span> · vence {textoVencimiento(f.vence)} · está en <span className="tabular">{f.posicion}</span></p>
                </div>
                <strong className="tabular text-gray-900">{f.cantidad.toLocaleString('es-PE')} u</strong>
                <ChipEstado estado={f.estado} />
                {vencido ? <span className="text-sm text-red-800">Vencido: va a «Dar de baja»</span>
                  : abierta !== k && <button type="button" className="btn-secondary btn-sm" disabled={pendiente} onClick={() => abrir(k, f)} data-testid="abrir-aprobar" aria-label={`Aprobar el lote ${f.lote}`}>Aprobar</button>}
              </div>
              {abierta === k && (
                <div className="mt-3 space-y-3 rounded-md border border-gray-200 bg-gray-50 p-3" data-testid="form-aprobar">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <div><label htmlFor="rack" className="etiqueta">Rack al que va</label>
                      <select id="rack" className="campo" value={rack} onChange={(e) => setRack(e.target.value)}><option value="">Elige un rack</option>{(racks[f.propietarioId] ?? []).map((r) => <option key={r.id} value={r.id}>{r.codigo}</option>)}</select></div>
                    <div><label htmlFor="cantidad" className="etiqueta">Unidades</label><input id="cantidad" className="campo" type="number" inputMode="numeric" min={1} max={f.cantidad} value={cantidad} onChange={(e) => setCantidad(e.target.value)} /></div>
                    <div><label htmlFor="nota" className="etiqueta">Nota (opcional)</label><input id="nota" className="campo" value={nota} onChange={(e) => setNota(e.target.value)} /></div>
                  </div>
                  {(error || mensaje?.tipo === 'error') && <Aviso tipo="error" testid="aprobar-error">{error ?? mensaje!.texto}</Aviso>}
                  <div className="flex flex-wrap gap-2">
                    <button type="button" className="btn-primary btn-sm" disabled={pendiente} onClick={() => aprobar(f)} data-testid="confirmar-aprobar"><CheckCircle2 className="h-4 w-4" aria-hidden />{pendiente ? 'Aprobando…' : 'Aprobar y mover'}</button>
                    <button type="button" className="btn-secondary btn-sm" disabled={pendiente} onClick={() => setAbierta(null)}>Cancelar</button>
                  </div>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

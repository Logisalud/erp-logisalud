'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { Loader2, Search } from 'lucide-react'
import { buscarPedidosAccion } from '@/app/acciones-salida-manual'
import type { PedidoEncontrado } from '@/services/pedidos/buscar-pedidos'

const ESTADOS: Record<string, string> = {
  NEW_CUSTOMER_VALIDATION: 'Validando cliente nuevo', ADMINISTRATIVE_EXCEPTION: 'Excepción administrativa', COMMERCIAL_EXCEPTION: 'Excepción comercial',
  READY_FOR_OPERATIONS: 'Listo para operaciones', DISPATCHED: 'Despachado', SUBMITTED: 'Enviado',
}

/**
 * El campo «N.° de pedido» de la orden tipo A: se puede escribir el número tal cual o, desde 3 letras, buscar en Pedidos por número, RUC o
 * razón social y elegir. La lista solo aparece mientras se escribe y se cierra al elegir, con Escape o al salir del campo: no estorba a quien ya sabe el número.
 */
export function BuscadorPedido({ id, value, onChange, onElegir, invalido }: { id: string; value: string; onChange: (v: string) => void; onElegir: (p: PedidoEncontrado) => void; invalido?: boolean }) {
  const lista = useId()
  const [abierto, setAbierto] = useState(false)
  const [buscando, setBuscando] = useState(false)
  const [res, setRes] = useState<PedidoEncontrado[]>([])
  const [aviso, setAviso] = useState('')
  const [activo, setActivo] = useState(-1)
  const vez = useRef(0)
  const elegido = useRef('')

  useEffect(() => {
    const q = value.trim()
    if (q.length < 3 || q === elegido.current) { setRes([]); setAviso(''); setBuscando(false); return }
    const n = ++vez.current
    setBuscando(true)
    const t = setTimeout(async () => {
      const r = await buscarPedidosAccion(q).catch(() => ({ ok: false as const, mensaje: 'No se pudo buscar en Pedidos ahora. Puedes escribir el número del pedido.' }))
      if (n !== vez.current) return
      setBuscando(false); setActivo(-1)
      if (r.ok) { setRes(r.pedidos); setAviso(r.pedidos.length ? '' : 'Ningún pedido coincide en Pedidos. Revisa lo que escribiste o escribe el número completo.') } else { setRes([]); setAviso(r.mensaje) }
    }, 300)
    return () => clearTimeout(t)
  }, [value])

  const elegir = (p: PedidoEncontrado) => { elegido.current = p.numero; onChange(p.numero); onElegir(p); setAbierto(false); setRes([]) }
  const visible = abierto && value.trim().length >= 3 && value.trim() !== elegido.current && (buscando || res.length > 0 || !!aviso)

  return (
    <div className="relative">
      <div className="relative">
        <input id={id} className={`campo tabular pr-9 ${invalido ? '!border-red-500' : ''}`} value={value} autoComplete="off" placeholder="Número, RUC o nombre del cliente" data-testid="pedido-numero" aria-required
          role="combobox" aria-expanded={visible} aria-controls={lista} aria-autocomplete="list" aria-activedescendant={activo >= 0 ? `${lista}-${activo}` : undefined}
          onChange={(e) => { elegido.current = ''; onChange(e.target.value); setAbierto(true) }}
          onFocus={() => setAbierto(true)} onBlur={() => setTimeout(() => setAbierto(false), 150)}
          onKeyDown={(e) => {
            if (!visible) return
            if (e.key === 'ArrowDown') { e.preventDefault(); setActivo((a) => Math.min(res.length - 1, a + 1)) }
            else if (e.key === 'ArrowUp') { e.preventDefault(); setActivo((a) => Math.max(0, a - 1)) }
            else if (e.key === 'Enter' && activo >= 0 && res[activo]) { e.preventDefault(); elegir(res[activo]) }
            else if (e.key === 'Escape') setAbierto(false)
          }} />
        <span className="pointer-events-none absolute inset-y-0 right-3 flex items-center text-gray-500" aria-hidden>
          {buscando ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
        </span>
      </div>
      {visible && (
        <div className="absolute z-20 mt-1 w-full overflow-hidden rounded-lg border border-gray-200 bg-white shadow-md" data-testid="resultados-pedido">
          {buscando && res.length === 0 ? <p className="px-3 py-2 text-sm text-gray-600" role="status">Buscando en Pedidos…</p>
            : aviso ? <p className="px-3 py-2 text-sm text-gray-700" role="status" data-testid="pedido-sin-resultados">{aviso}</p>
            : (
              <ul id={lista} role="listbox" aria-label="Pedidos encontrados" className="max-h-72 overflow-y-auto">
                {res.map((p, i) => (
                  <li key={p.pedidoId} id={`${lista}-${i}`} role="option" aria-selected={i === activo} data-testid="opcion-pedido"
                    onMouseDown={(e) => { e.preventDefault(); elegir(p) }}
                    className={`cursor-pointer border-b border-gray-100 px-3 py-2 last:border-0 ${i === activo ? 'bg-logisalud-green/10' : 'hover:bg-gray-50'}`}>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <span className="font-medium text-gray-900"><span className="tabular">N.° {p.numero}</span> · {p.cliente.razonSocial || 'Sin razón social'}</span>
                      <span className="text-xs text-gray-600">{ESTADOS[p.estado] ?? p.estado}</span>
                    </div>
                    <p className="text-xs text-gray-600"><span className="tabular">RUC {p.cliente.ruc || '—'}</span>{p.vendedor ? ` · ${p.vendedor}` : ''}{p.fecha ? ` · ${p.fecha.split('-').reverse().join('/')}` : ''}</p>
                  </li>
                ))}
              </ul>
            )}
        </div>
      )}
    </div>
  )
}

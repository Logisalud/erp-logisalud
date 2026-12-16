'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { Search } from 'lucide-react'
import { SIN_PROVEEDOR } from '@/domain/lista-productos'

const RS = [
  ['', 'Todos'], ['VENCIDO', 'Vencido'], ['POR_VENCER', 'Por vencer'], ['VIGENTE', 'Vigente'], ['SIN_DATO', 'Sin registro'], ['NO_APLICA', 'No lleva registro'],
] as const

export function FiltrosProductos({ q, rs, prov, proveedores = [], sinProveedor = 0 }: {
  q: string
  rs?: string
  prov?: string
  proveedores?: { id: string; nombre: string; productos: number }[]
  sinProveedor?: number
}) {
  const router = useRouter()
  const [texto, setTexto] = useState(q)

  const ir = (nuevo: { q?: string; rs?: string; prov?: string }) => {
    const p = new URLSearchParams()
    const v = { q: texto, rs, prov, ...nuevo }
    if (v.q?.trim()) p.set('q', v.q.trim())
    if (v.rs) p.set('rs', v.rs)
    if (v.prov) p.set('prov', v.prov)
    const qs = p.toString()
    router.replace(qs ? `/productos?${qs}` : '/productos', { scroll: false })
  }

  useEffect(() => {
    if (texto.trim() === q) return
    const id = setTimeout(() => ir({ q: texto }), 250)
    return () => clearTimeout(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [texto])

  return (
    <div className="flex flex-col gap-3 md:flex-row md:flex-wrap md:items-end">
      <div className="relative md:w-80">
        <label htmlFor="q-productos" className="sr-only">Buscar producto</label>
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-500" aria-hidden />
        <input id="q-productos" data-testid="q-productos" value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Nombre, código, registro o proveedor" className="campo !pl-9" autoComplete="off" />
      </div>
      <div>
        <label htmlFor="f-rs" className="etiqueta">Registro sanitario</label>
        <select id="f-rs" className="campo md:w-48" value={rs ?? ''} onChange={(e) => ir({ rs: e.target.value })}>
          {RS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select>
      </div>
      {(proveedores.length > 0 || sinProveedor > 0) && (
        <div>
          <label htmlFor="f-prov" className="etiqueta">Proveedor</label>
          <select id="f-prov" data-testid="f-proveedor" className="campo md:w-72" value={prov ?? ''} onChange={(e) => ir({ prov: e.target.value })}>
            <option value="">Todos</option>
            {proveedores.map((o) => <option key={o.id} value={o.id}>{o.nombre} ({o.productos})</option>)}
            {sinProveedor > 0 && <option value={SIN_PROVEEDOR}>Sin proveedor en Compras ({sinProveedor})</option>}
          </select>
        </div>
      )}
    </div>
  )
}

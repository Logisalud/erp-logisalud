'use client'

import { useState } from 'react'
import { PackageOpen, UserCheck } from 'lucide-react'
import { autorizarSolicitudAccion, iniciarRecepcionAccion } from '@/app/acciones-entradas'
import type { PosicionDestino, SolicitudDetalle } from '@/domain/entradas-vistas'
import { useAccion } from '../usar-accion'
import { Aviso } from './aviso'

const num = (n: number) => n.toLocaleString('es-PE')

/** Elegir la posición de Cuarentena prevista: por defecto la primera libre. Muestra cuánto hay y si otra recepción ya la tiene prevista. */
export function SelectorCuarentena({ id, posiciones, valor, onChange }: { id: string; posiciones: PosicionDestino[]; valor: string; onChange: (v: string) => void }) {
  const p = posiciones.find((x) => x.id === valor)
  return (
    <div className="max-w-sm">
      <label htmlFor={id} className="etiqueta">Cuarentena prevista</label>
      <select id={id} className="campo" value={valor} onChange={(e) => onChange(e.target.value)} data-testid="cuarentena-prevista">
        {posiciones.map((o) => <option key={o.id} value={o.id}>{o.codigo}{o.ocupadas > 0 ? ` · ${num(o.ocupadas)} und.` : ' · libre'}{o.prevista ? ' · prevista para otra recepción' : ''}</option>)}
      </select>
      <p className="mt-1 text-xs text-gray-600">Lo que llega queda en Recepción mientras se revisa. Cuando el acta tenga las cuatro firmas, pasa solo a {p?.codigo ?? 'esta posición'}.</p>
    </div>
  )
}

/**
 * La acción del paso actual de un ingreso, en la propia pantalla (la caja «Dónde va el proceso y qué sigue» ya no lleva botones):
 * autorizar la solicitud, o registrar la llegada eligiendo la posición de Recepción (0075). La Cuarentena prevista la pone el sistema.
 * Si quien mira no hace ese paso, no se muestra nada.
 */
export function AccionDelPaso({ solicitud, puedePreparar, puedeRecibir, posiciones }: { solicitud: SolicitudDetalle; puedePreparar: boolean; puedeRecibir: boolean; posiciones: PosicionDestino[] }) {
  const { pendiente, mensaje, ejecutar } = useAccion()
  const [recepcion, setRecepcion] = useState(posiciones[0]?.id ?? '')
  const s = solicitud.estado
  let contenido: React.ReactNode = null
  if ((s === 'BORRADOR' || s === 'ENVIADA') && puedePreparar) {
    contenido = (
      <div className="space-y-2">
        <p className="text-sm text-gray-700">{s === 'ENVIADA' ? 'Esta solicitud espera tu autorización.' : 'Esta solicitud todavía no está autorizada.'} Al autorizarla queda programada («por llegar»). Se puede seguir corrigiendo hasta que el acta de recepción se emita.</p>
        <button type="button" className="btn-primary" disabled={pendiente} onClick={() => ejecutar(() => autorizarSolicitudAccion(solicitud.id), { exito: 'Solicitud autorizada: queda por llegar.' })} data-testid="autorizar-solicitud"><UserCheck className="h-5 w-5" aria-hidden />{pendiente ? 'Autorizando…' : 'Autorizar la solicitud'}</button>
      </div>
    )
  } else if (s === 'PROGRAMADA' && puedeRecibir) {
    const devolucion = solicitud.tipo === 'DEVOLUCION'
    const donde = posiciones.find((p) => p.id === recepcion)
    contenido = (
      <div className="space-y-3">
        <p className="text-sm text-gray-700">{devolucion ? 'Cuando llegue, registra la llegada: lo que dice la solicitud queda en el Área de Devoluciones.' : 'Cuando llegue la mercadería, registra la llegada: lo que dice la solicitud entra en la posición de Recepción que elijas. Después revisas contra la guía y corriges si algo no coincide.'}</p>
        <div className="max-w-sm">
          <label htmlFor={`recepcion-${solicitud.id}`} className="etiqueta">{devolucion ? 'Se deja en' : 'Posición de Recepción'}</label>
          <select id={`recepcion-${solicitud.id}`} className="campo" value={recepcion} onChange={(e) => setRecepcion(e.target.value)} data-testid="posicion-llegada">
            {posiciones.map((o) => <option key={o.id} value={o.id}>{o.codigo}{o.ocupadas > 0 ? ` · ${num(o.ocupadas)} und.` : ' · libre'}</option>)}
          </select>
          {!devolucion && <p className="mt-1 text-xs text-gray-600">La Cuarentena prevista la pone el sistema (la primera libre); se puede cambiar hasta que el acta se emita.{donde && donde.ocupadas > 0 ? ` Ya hay ${num(donde.ocupadas)} unidades en ${donde.codigo}.` : ''}</p>}
        </div>
        <button type="button" className="btn-primary" disabled={pendiente || !recepcion} onClick={() => ejecutar(() => iniciarRecepcionAccion(solicitud.id, undefined, recepcion), { exito: 'Llegada registrada: lo de la solicitud ya está en Recepción. Revisa contra la guía.' })} data-testid="iniciar-recepcion"><PackageOpen className="h-5 w-5" aria-hidden />{pendiente ? 'Registrando…' : 'Registrar la llegada'}</button>
      </div>
    )
  }
  if (!contenido) return null
  return (
    <section className="card space-y-2" aria-label="Qué hacer ahora" data-testid="accion-del-paso">
      {contenido}
      {mensaje && <Aviso tipo={mensaje.tipo === 'ok' ? 'ok' : 'error'}>{mensaje.texto}</Aviso>}
    </section>
  )
}

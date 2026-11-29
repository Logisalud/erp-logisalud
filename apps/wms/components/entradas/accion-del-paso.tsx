'use client'

import { useState } from 'react'
import { PackageOpen, UserCheck } from 'lucide-react'
import { autorizarSolicitudAccion, iniciarRecepcionAccion } from '@/app/acciones-entradas'
import type { PosicionDestino, SolicitudDetalle } from '@/domain/entradas-vistas'
import { cuarentenaPorDefecto } from '@/domain/recepcion'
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
      <p className="mt-1 text-xs text-gray-600">Lo que llega queda en Recepción mientras se verifica. Cuando el acta tenga las cuatro firmas, pasa solo a {p?.codigo ?? 'esta posición'}.</p>
    </div>
  )
}

/**
 * El botón real del paso actual de un ingreso. Vive SOLO dentro de «Dónde va este ingreso y qué sigue» (no se repite en otra parte de la página):
 * autorizar la solicitud, o registrar la llegada con su Cuarentena prevista. Si quien mira no hace ese paso, no se muestra nada (la caja dice quién lo hace).
 */
export function AccionDelPaso({ solicitud, puedePreparar, puedeRecibir, cuarentenas }: { solicitud: SolicitudDetalle; puedePreparar: boolean; puedeRecibir: boolean; cuarentenas: PosicionDestino[] }) {
  const { pendiente, mensaje, ejecutar } = useAccion()
  const [cuarentena, setCuarentena] = useState(cuarentenaPorDefecto(cuarentenas) ?? '')
  const s = solicitud.estado
  let contenido: React.ReactNode = null
  if ((s === 'BORRADOR' || s === 'ENVIADA') && puedePreparar) {
    contenido = (
      <div className="space-y-2">
        <p className="text-sm text-gray-700">{s === 'ENVIADA' ? 'Esta solicitud espera tu autorización.' : 'Esta solicitud todavía no está autorizada.'} Al autorizarla queda programada («por llegar») y lo anunciado ya no se reescribe.</p>
        <button type="button" className="btn-primary" disabled={pendiente} onClick={() => ejecutar(() => autorizarSolicitudAccion(solicitud.id), { exito: 'Solicitud autorizada: queda por llegar.' })} data-testid="autorizar-solicitud"><UserCheck className="h-5 w-5" aria-hidden />{pendiente ? 'Autorizando…' : 'Autorizar la solicitud'}</button>
      </div>
    )
  } else if (s === 'PROGRAMADA' && puedeRecibir) {
    const devolucion = solicitud.tipo === 'DEVOLUCION'
    contenido = (
      <div className="space-y-3">
        <p className="text-sm text-gray-700">{devolucion ? 'Cuando llegue, registra la llegada: verificas cada línea y se deja en el Área de Devoluciones.' : 'Cuando llegue el camión, registra la llegada: verificas cada línea y lo recibido queda en Recepción hasta que el acta se emite.'}</p>
        {!devolucion && cuarentenas.length > 0 && <SelectorCuarentena id={`cuarentena-${solicitud.id}`} posiciones={cuarentenas} valor={cuarentena} onChange={setCuarentena} />}
        <button type="button" className="btn-primary" disabled={pendiente || (!devolucion && !cuarentena)} onClick={() => ejecutar(() => iniciarRecepcionAccion(solicitud.id, devolucion ? undefined : cuarentena), { exito: 'Llegada registrada. Verifica cada línea.' })} data-testid="iniciar-recepcion"><PackageOpen className="h-5 w-5" aria-hidden />{pendiente ? 'Registrando…' : 'Registrar la llegada'}</button>
      </div>
    )
  }
  if (!contenido) return null
  return (
    <div className="space-y-2" data-testid="accion-del-paso">
      {contenido}
      {mensaje && <Aviso tipo={mensaje.tipo === 'ok' ? 'ok' : 'error'}>{mensaje.texto}</Aviso>}
    </div>
  )
}

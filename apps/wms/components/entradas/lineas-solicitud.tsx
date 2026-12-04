'use client'

import { CampoVencimiento } from '../campo-vencimiento'
import { useState } from 'react'
import { CircleSlash, Pencil, TriangleAlert } from 'lucide-react'
import { ajustarSolicitudAccion } from '@/app/acciones-entradas'
import { loteDeRelleno, MENSAJE_LOTE_RELLENO, textoDiferencia, type CambioEntrada } from '@/domain/entradas'
import { enRecepcionVencido, textoEnRecepcion, textoQuitar, validarQuitar, type QuitarLinea } from '@/domain/recepcion'
import type { LineaSolicitudVista, SolicitudDetalle } from '@/domain/entradas-vistas'
import { formatoFecha, parsearVencimiento, textoVencimiento } from '@/domain/fechas'
import { situacionRS } from '@/domain/regulatorio'
import { ChipEnRecepcion, ChipRS } from '../chips'
import { CamposQuitar } from './campos-quitar'
import { useAccion } from '../usar-accion'
import { Aviso } from './aviso'

const aTexto = (iso: string) => iso.split('-').reverse().join('/')
const num = (n: number) => n.toLocaleString('es-PE')

/** Ajustar una línea (antes de que llegue, en Recepción contra la guía o tras anular el acta). Queda en el historial; en Recepción el stock se corrige solo. */
function FormCambio({ solicitud, linea, alTerminar }: { solicitud: SolicitudDetalle; linea: LineaSolicitudVista; alTerminar: () => void }) {
  const modo = 'ajustar' as const
  const { pendiente, mensaje, ejecutar } = useAccion()
  const [cantidad, setCantidad] = useState(String(linea.cantidad))
  const [lote, setLote] = useState(linea.lote)
  const [vence, setVence] = useState(linea.venceTexto ?? aTexto(linea.vence))
  const [motivo, setMotivo] = useState('')
  const n = cantidad.trim() === '' ? NaN : Number(cantidad)
  const cambios: string[] = []
  if (Number.isInteger(n) && n !== linea.cantidad) cambios.push('cantidad')
  if (lote.trim() && lote.trim() !== linea.lote) cambios.push('lote')
  const f = vence.trim() ? parsearVencimiento(vence) : null
  if (f && f.fecha !== linea.vence) cambios.push('vencimiento')
  const motivoObligatorio = solicitud.estado !== 'BORRADOR'
  // 0070: «0», «-», «N/A»… no son lotes. Para que la línea no llegue se usa «Quitar de esta solicitud» (con su motivo), no la cantidad 0.
  const loteMal = cambios.includes('lote') && loteDeRelleno(lote)
  const puedeGuardar = cambios.length > 0 && Number.isInteger(n) && n > 0 && !loteMal && (!motivoObligatorio || motivo.trim().length > 0) && (!vence.trim() || !!f)

  const aviso = cambios.length === 0 ? null
    : cambios.length === 1 && cambios[0] === 'cantidad' ? textoDiferencia(linea.cantidad, n)
    : `Actualizaremos la Solicitud: ${[
        cambios.includes('cantidad') ? `cantidad ${linea.cantidad} → ${n}` : '', cambios.includes('lote') ? `lote ${linea.lote} → ${lote.trim()}` : '',
        cambios.includes('vencimiento') ? `vencimiento ${formatoFecha(linea.vence)} → ${formatoFecha(f!.fecha)}` : '',
      ].filter(Boolean).join(' · ')}. El cambio quedará registrado.`

  function guardar() {
    const ops: CambioEntrada[] = []
    if (cambios.includes('cantidad')) ops.push({ op: 'LINEA', lineaId: linea.id, campo: 'cantidad', valor: String(n) })
    if (cambios.includes('lote')) ops.push({ op: 'LINEA', lineaId: linea.id, campo: 'lote', valor: lote.trim() })
    if (cambios.includes('vencimiento')) ops.push({ op: 'LINEA', lineaId: linea.id, campo: 'vence', valor: vence })
    ejecutar(() => ajustarSolicitudAccion(solicitud.id, ops, motivo || undefined), { exito: solicitud.estado === 'EN_RECEPCION' ? 'Solicitud corregida. El stock de Recepción y el acta se actualizaron.' : 'Solicitud ajustada. El cambio quedó en el historial.', alExito: alTerminar })
  }

  const id = (c: string) => `${modo}-${linea.id}-${c}`
  return (
    <div className="mt-3 space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-3.5" data-testid="form-ajuste">
      <p className="text-sm font-medium text-amber-950">Ajustar esta línea</p>
      <div className="grid gap-3 sm:grid-cols-3">
        <div><label htmlFor={id('cantidad')} className="etiqueta">Cantidad</label><input id={id('cantidad')} className="campo tabular" inputMode="numeric" value={cantidad} onChange={(e) => setCantidad(e.target.value.replace(/\D/g, ''))} autoComplete="off" /></div>
        <div><label htmlFor={id('lote')} className="etiqueta">Lote</label><input id={id('lote')} className={`campo ${loteMal ? '!border-red-500' : ''}`} value={lote} onChange={(e) => setLote(e.target.value)} autoComplete="off" />{loteMal && <p role="alert" className="mt-1 text-xs text-red-700" data-testid="error-lote-relleno">{MENSAJE_LOTE_RELLENO}.</p>}</div>
        <div><label htmlFor={id('vence')} className="etiqueta">Vencimiento</label><CampoVencimiento id={id('vence')} value={vence} onChange={setVence} invalido={!!vence.trim() && !f} />{vence.trim() && !f && <p role="alert" className="mt-1 text-xs text-red-700">No entiendo esa fecha. Usa 30/06/2028 o 06/2028.</p>}</div>
      </div>
      <div><label htmlFor={id('motivo')} className="etiqueta">{motivoObligatorio ? '¿Por qué cambia? (queda en el historial)' : '¿Por qué cambia? (opcional)'}</label><input id={id('motivo')} className="campo" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ej.: la caja trae 5 unidades menos" autoComplete="off" /></div>
      {n === 0 && <p className="text-sm text-amber-950" data-testid="usa-quitar">Si esta línea no llega, usa «Quitar de esta solicitud» y elige el motivo: la orden de compra no cambia y su saldo queda para otra solicitud.</p>}
      {aviso && <p className="text-sm text-amber-950" data-testid="texto-diferencia"><TriangleAlert className="mr-1.5 inline h-4 w-4 align-text-bottom" aria-hidden />{aviso}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary btn-sm" disabled={pendiente || !puedeGuardar} onClick={guardar} data-testid="actualizar-continuar">{pendiente ? 'Guardando…' : 'Guardar el ajuste'}</button>
        <button type="button" className="btn-secondary btn-sm" onClick={alTerminar}>Cancelar</button>
      </div>
      {mensaje?.tipo === 'error' && <Aviso tipo="error">{mensaje.texto}</Aviso>}
    </div>
  )
}

/** «Quitar de esta solicitud» (0070): la línea queda en cero con su motivo; la OC no se toca y su saldo queda para una nueva solicitud. */
function FormQuitar({ solicitud, linea, alTerminar }: { solicitud: SolicitudDetalle; linea: LineaSolicitudVista; alTerminar: () => void }) {
  const { pendiente, mensaje, ejecutar } = useAccion()
  const [q, setQ] = useState<Partial<QuitarLinea>>({})
  const error = validarQuitar(q)
  function guardar() {
    if (error || !q.motivo) return
    const op: CambioEntrada = { op: 'QUITAR', lineaId: linea.id, motivo: q.motivo, detalle: q.detalle?.trim() || undefined, fechaEstimada: q.fechaEstimada }
    ejecutar(() => ajustarSolicitudAccion(solicitud.id, [op], `Quitada de la solicitud: ${textoQuitar(q as QuitarLinea)}`), { exito: 'Línea quitada. La orden de compra no cambia: su saldo queda para una nueva solicitud.', alExito: alTerminar })
  }
  return (
    <div className="mt-3 space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-3.5" data-testid="form-quitar">
      <p className="text-sm font-medium text-amber-950">Quitar {linea.descripcion}{linea.lote ? ` (lote ${linea.lote})` : ''} de esta solicitud</p>
      <p className="text-sm text-amber-950">La orden de compra en Compras no cambia. Lo que no llega queda como saldo pendiente para una nueva solicitud.</p>
      <CamposQuitar idBase={`quitar-${linea.id}`} valor={q} onChange={setQ} />
      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn-primary btn-sm" disabled={pendiente || !!error} onClick={guardar} data-testid="confirmar-quitar"><CircleSlash className="h-4 w-4" aria-hidden />{pendiente ? 'Quitando…' : 'Quitar de esta solicitud'}</button>
        <button type="button" className="btn-secondary btn-sm" onClick={alTerminar}>Cancelar</button>
      </div>
      {mensaje?.tipo === 'error' && <Aviso tipo="error">{mensaje.texto}</Aviso>}
    </div>
  )
}

function TarjetaLinea({ solicitud, linea, hoy, ajustable, quitable }: { solicitud: SolicitudDetalle; linea: LineaSolicitudVista; hoy: string; ajustable: boolean; quitable: boolean }) {
  const [panel, setPanel] = useState<'ninguno' | 'ajuste' | 'quitar'>('ninguno')
  const sit = situacionRS(linea.rsVence, hoy)
  const retirada = linea.cantidad === 0
  const cambio = linea.inicial != null && linea.inicial !== linea.cantidad

  return (
    <li className={`card ${retirada ? 'opacity-70' : ''}`} data-testid="linea-solicitud" data-verificacion={linea.verificacion ?? 'ninguna'}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-heading text-lg font-medium uppercase tracking-wide text-gray-900">{linea.descripcion}</h3>
          <p className="text-sm text-gray-600">{linea.codigo}{linea.registroSanitario ? ` · RS ${linea.registroSanitario}` : ''}</p>
          <p className="mt-1 text-sm text-gray-900" data-testid="vence-linea">{linea.lote ? <>Lote <strong>{linea.lote}</strong>{linea.vence ? <> · vence {textoVencimiento(linea.vence, linea.venceTexto)}</> : null}</> : 'Sin lote todavía'}</p>
          {retirada && linea.retiro && <p className="mt-1 text-sm text-amber-950" data-testid="motivo-quitada"><CircleSlash className="mr-1 inline h-4 w-4 align-text-bottom" aria-hidden />Quitada de esta solicitud: {textoQuitar(linea.retiro)}. Su saldo queda para una nueva solicitud.</p>}
          {linea.avisosVencimiento?.map((a) => <div key={a.tipo} className="mt-1.5"><Aviso tipo="atencion" testid={`aviso-${a.tipo}`}>{a.texto}</Aviso></div>)}
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5"><ChipRS situacion={sit} />{linea.estadoLinea !== 'ESPERADA' && <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-medium leading-none text-amber-900">{retirada ? (linea.retiro ? 'Quitada' : 'Ya no llega') : 'Ajustada'}</span>}{linea.enRecepcion && <ChipEnRecepcion texto={textoEnRecepcion(linea.enRecepcion.posicionCodigo, linea.enRecepcion.desde, new Date().toISOString())} vencido={enRecepcionVencido(linea.enRecepcion.desde, new Date().toISOString())} />}</div>
        </div>
        <div className="text-right" data-testid="cantidad-linea">
          <p className="tabular font-heading text-3xl font-semibold leading-none text-gray-900">{num(linea.cantidad)}</p>
          <p className="mt-1 text-xs text-gray-600">{solicitud.estado === 'EN_RECEPCION' ? 'esperamos' : solicitud.estado === 'CERRADA' ? 'recibidas' : 'unidades'}</p>
          {cambio && <p className="tabular mt-1 text-xs font-medium text-amber-900" data-testid="cambio-cantidad">inicial {num(linea.inicial!)} → final {num(linea.cantidad)}</p>}
        </div>
      </div>

      {linea.posicionCodigo && <p className="mt-2 text-sm text-gray-700" data-testid="posicion-linea">{solicitud.tipo === 'DEVOLUCION' ? 'Se deja en' : 'Está en'} <strong className="tabular">{linea.posicionCodigo}</strong></p>}

      {ajustable && !retirada && panel === 'ninguno' && (
        <div className="mt-3 flex flex-wrap gap-1">
          <button type="button" className="inline-flex min-h-10 items-center gap-1.5 rounded-md px-2 text-sm text-gray-800 hover:bg-gray-100" onClick={() => setPanel('ajuste')} data-testid="ajustar-linea"><Pencil className="h-4 w-4" aria-hidden />Ajustar esta línea</button>
          {quitable && <button type="button" className="inline-flex min-h-10 items-center gap-1.5 rounded-md px-2 text-sm text-gray-800 hover:bg-gray-100" onClick={() => setPanel('quitar')} data-testid="quitar-linea"><CircleSlash className="h-4 w-4" aria-hidden />Quitar de esta solicitud</button>}
        </div>
      )}
      {panel === 'ajuste' && <FormCambio solicitud={solicitud} linea={linea} alTerminar={() => setPanel('ninguno')} />}
      {panel === 'quitar' && <FormQuitar solicitud={solicitud} linea={linea} alTerminar={() => setPanel('ninguno')} />}
    </li>
  )
}

/**
 * Las líneas de la solicitud. Se corrigen («Ajustar» / «Quitar») hasta que el acta se emite (0075): antes de que llegue, en Recepción contra la guía
 * (el stock se corrige solo; si el acta en borrador tiene firmas, se reinician) y, tras anular un acta emitida, solo cantidad, lote o vencimiento.
 */
export function LineasSolicitud({ solicitud, hoy, puedeAjustar, corregible }: { solicitud: SolicitudDetalle; hoy: string; puedeAjustar: boolean; corregible: 'libre' | 'tras-anular' | null }) {
  const ajustable = puedeAjustar && !!corregible
  return (
    <ul className="space-y-3">
      {solicitud.lineas.map((l) => <TarjetaLinea key={`${l.id}:${l.cantidad}:${l.lote}:${l.vence}`} solicitud={solicitud} linea={l} hoy={hoy} ajustable={ajustable} quitable={corregible === 'libre'} />)}
    </ul>
  )
}

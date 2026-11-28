'use client'

import { useState } from 'react'
import { ClipboardPen } from 'lucide-react'
import { editarFichaDesdeActaAccion } from '@/app/acciones-entradas'
import { corrigeDatoExistente } from '@/domain/productos'
import { CampoVencimiento } from '../campo-vencimiento'
import { useAccion } from '../usar-accion'
import { Aviso } from '../entradas/aviso'

/**
 * 0071: Sandra o Katia completan (o corrigen) el registro sanitario, su vencimiento y el fabricante del producto ahí mismo, en el acta organoléptica. Es la ficha del producto
 * (misma regla y mismo historial): completar un dato vacío no pide motivo; corregir uno que ya tenía valor pide un motivo corto. Sin firma ni validación adicional.
 */
export function FichaEnActa({ productoId, registroSanitario, rsVence, fabricante, abiertoAlInicio }: {
  productoId: string; registroSanitario?: string; rsVence?: string; fabricante?: string; abiertoAlInicio: boolean
}) {
  const { pendiente, mensaje, ejecutar } = useAccion()
  const [abierto, setAbierto] = useState(abiertoAlInicio)
  const [rs, setRs] = useState(registroSanitario ?? '')
  const [vence, setVence] = useState(rsVence ?? '')
  const [fab, setFab] = useState(fabricante ?? '')
  const [motivo, setMotivo] = useState('')
  const datos = { registroSanitario: rs, rsVence: vence, fabricante: fab }
  const pideMotivo = corrigeDatoExistente({ registroSanitario, rsVence, fabricante }, datos)
  if (!abierto) {
    return <button type="button" className="btn-secondary btn-sm mt-2" onClick={() => setAbierto(true)} data-testid="abrir-ficha-acta"><ClipboardPen className="h-4 w-4" aria-hidden />Completar o corregir la ficha aquí</button>
  }
  return (
    <div className="mt-3 space-y-3 rounded-md border border-teal-300 bg-teal-50/50 p-3" data-testid="ficha-en-acta">
      <p className="text-sm text-gray-800"><strong>Ficha del producto.</strong> Lo que guardes aquí queda en la ficha y en su historial. Completar un dato vacío no pide motivo; si corriges uno que ya tenía valor, escribe un motivo corto.</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div><label htmlFor="acta-rs" className="etiqueta">Registro sanitario</label><input id="acta-rs" className="campo" value={rs} onChange={(e) => setRs(e.target.value)} autoComplete="off" data-testid="acta-rs" /></div>
        <div><label htmlFor="acta-rs-vence" className="etiqueta">Vencimiento del registro</label><CampoVencimiento id="acta-rs-vence" value={vence} onChange={setVence} /></div>
        <div className="sm:col-span-2"><label htmlFor="acta-fabricante" className="etiqueta">Laboratorio / fabricante</label><input id="acta-fabricante" className="campo" value={fab} onChange={(e) => setFab(e.target.value)} autoComplete="off" data-testid="acta-fabricante" /></div>
        {pideMotivo && <div className="sm:col-span-2"><label htmlFor="acta-ficha-motivo" className="etiqueta">Motivo de la corrección <span className="text-red-700">*</span></label><input id="acta-ficha-motivo" className="campo" value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Por ejemplo: error de tipeo." autoComplete="off" data-testid="acta-ficha-motivo" /></div>}
      </div>
      <button type="button" className="btn-primary btn-sm" disabled={pendiente} data-testid="guardar-ficha-acta"
        onClick={() => ejecutar(() => editarFichaDesdeActaAccion(productoId, datos, motivo), { exito: 'Listo. La ficha del producto quedó actualizada.' })}>Guardar en la ficha</button>
      {mensaje && <Aviso tipo={mensaje.tipo === 'ok' ? 'ok' : 'error'} testid={mensaje.tipo === 'ok' ? 'ficha-acta-ok' : 'ficha-acta-error'}>{mensaje.texto}</Aviso>}
    </div>
  )
}

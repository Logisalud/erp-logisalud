'use client'

import { ETIQUETA_MOTIVO_QUITAR, MOTIVOS_QUITAR, type QuitarLinea } from '@/domain/recepcion'

/**
 * «Quitar de esta solicitud» (0070): por qué no llega la línea (no facturado, pendiente de llegada u otro) y, si se sabe, cuándo llegaría.
 * La orden de compra no cambia: su saldo queda libre para una nueva solicitud. Lo usan la solicitud nueva y el detalle de la solicitud.
 */
export function CamposQuitar({ idBase, valor, onChange }: { idBase: string; valor: Partial<QuitarLinea>; onChange: (v: Partial<QuitarLinea>) => void }) {
  return (
    <div className="space-y-3" data-testid="campos-quitar">
      <fieldset>
        <legend className="etiqueta">¿Por qué se quita?</legend>
        <div className="mt-1 grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Motivo para quitar la línea">
          {MOTIVOS_QUITAR.map((m) => (
            <label key={m} className={`flex min-h-12 cursor-pointer items-center gap-2 rounded-lg border-2 px-3 text-sm ${valor.motivo === m ? 'border-logisalud-green bg-green-50 font-medium text-gray-900' : 'border-gray-200 bg-white text-gray-800'}`}>
              <input type="radio" name={`${idBase}-motivo`} value={m} checked={valor.motivo === m} onChange={() => onChange({ ...valor, motivo: m })} data-testid={`motivo-quitar-${m}`} />
              {ETIQUETA_MOTIVO_QUITAR[m]}
            </label>
          ))}
        </div>
      </fieldset>
      {valor.motivo === 'OTRO' && (
        <div><label htmlFor={`${idBase}-detalle`} className="etiqueta">Cuenta el motivo</label>
          <input id={`${idBase}-detalle`} className="campo" value={valor.detalle ?? ''} onChange={(e) => onChange({ ...valor, detalle: e.target.value })} autoComplete="off" data-testid="detalle-quitar" /></div>
      )}
      <div className="max-w-xs"><label htmlFor={`${idBase}-fecha`} className="etiqueta">Fecha estimada de llegada (opcional)</label>
        <input id={`${idBase}-fecha`} type="date" className="campo tabular" value={valor.fechaEstimada ?? ''} onChange={(e) => onChange({ ...valor, fechaEstimada: e.target.value || undefined })} data-testid="fecha-quitar" /></div>
    </div>
  )
}

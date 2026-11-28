'use client'

import { CampoVencimiento } from './campo-vencimiento'
import { useFormState, useFormStatus } from 'react-dom'
import { CheckCircle2, TriangleAlert } from 'lucide-react'
import { editarRegulatorioAccion, type EstadoFormulario } from '@/app/acciones'
import type { Regulatorio } from '@/domain/tipos'

function Guardar() {
  const { pending } = useFormStatus()
  return <button type="submit" disabled={pending} className="btn-primary" data-testid="guardar-regulatorio">{pending ? 'Guardando…' : 'Guardar los cambios'}</button>
}

function Campo({ nombre, etiqueta, valor, error, ayuda, fecha = false }: { nombre: string; etiqueta: string; valor?: string; error?: string; ayuda?: string; fecha?: boolean }) {
  const id = `reg-${nombre}`
  return (
    <div>
      <label htmlFor={id} className="etiqueta">{etiqueta}</label>
      {fecha ? (
        <CampoVencimiento id={id} name={nombre} defaultValue={valor ?? ''} className={`campo tabular ${error ? '!border-red-500' : ''}`} invalido={!!error} describedBy={error ? `${id}-e` : ayuda ? `${id}-a` : undefined} />
      ) : (
        <input id={id} name={nombre} defaultValue={valor ?? ''} className={`campo ${error ? '!border-red-500' : ''}`} autoComplete="off" aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-e` : ayuda ? `${id}-a` : undefined} />
      )}
      {error ? <p id={`${id}-e`} role="alert" className="mt-1 text-sm text-red-700">{error}</p> : ayuda ? <p id={`${id}-a`} className="mt-1 text-xs text-gray-600">{ayuda}</p> : null}
    </div>
  )
}

/** Katia o Sandra: editan los datos regulatorios; rige de inmediato (D-37). 0071: completar un dato vacío no pide motivo; corregir uno con valor, sí. */
export function FormRegulatorio({ productoId, reg, presentacion, principioActivo, puedeMarcarSinEnvase = false, catalogoEnCompras = false }: { productoId: string; reg?: Regulatorio; presentacion?: string; principioActivo?: string; puedeMarcarSinEnvase?: boolean; catalogoEnCompras?: boolean }) {
  const [estado, accion] = useFormState<EstadoFormulario, FormData>(editarRegulatorioAccion, {})
  const e = estado.errores ?? {}
  return (
    <form action={accion} className="space-y-4" noValidate>
      <input type="hidden" name="id" value={productoId} />
      <div className="grid gap-4 md:grid-cols-2">
        {catalogoEnCompras ? (
          <p className="rounded-md border border-gray-200 bg-gray-50 p-3 text-sm text-gray-700 md:col-span-2" data-testid="catalogo-en-compras">Presentación y principio activo vienen de Compras y en el piloto no se editan aquí: se corrigen en Compras.</p>
        ) : (<>
          <Campo nombre="presentacion" etiqueta="Presentación" valor={presentacion} error={e.presentacion} ayuda="Por ejemplo: Caja x 30 tabletas." />
          <Campo nombre="principioActivo" etiqueta="Principio activo" valor={principioActivo} error={e.principioActivo} />
        </>)}
        <Campo nombre="registroSanitario" etiqueta="Número de registro sanitario" valor={reg?.registroSanitario} error={e.registroSanitario} />
        <Campo nombre="rsVence" fecha etiqueta="Vencimiento del registro" valor={reg?.rsVence} error={e.rsVence} ayuda="30/06/2030, 2030-06-30 o 06/2030." />
        <Campo nombre="formaPresentacion" etiqueta="Forma farmacéutica" valor={reg?.formaPresentacion} error={e.formaPresentacion} />
        <Campo nombre="concentracion" etiqueta="Concentración" valor={reg?.concentracion} error={e.concentracion} />
        <Campo nombre="fabricante" etiqueta="Fabricante" valor={reg?.fabricante} error={e.fabricante} />
        <Campo nombre="condicionAlmacenamiento" etiqueta="Condición de almacenamiento" valor={reg?.condicionAlmacenamiento} error={e.condicionAlmacenamiento} />
      </div>
      {puedeMarcarSinEnvase && (
        <div className="flex items-start gap-3 rounded-md border border-gray-200 bg-gray-50 p-3">
          <input type="hidden" name="sinMaterialEnvaseEnviado" value="1" />
          <input id="reg-sin-envase" type="checkbox" name="sinMaterialEnvase" value="si" defaultChecked={!!reg?.sinMaterialEnvase} className="mt-1 h-5 w-5 shrink-0 rounded border-gray-400" data-testid="sin-material-envase" />
          <label htmlFor="reg-sin-envase" className="text-sm text-gray-900"><span className="font-medium">Sin material de envase.</span> Márcalo si este producto no trae envase de vidrio, plástico, tubo ni blíster. Con el formato del acta organoléptica en versión 2, ese punto deja de pedirse. Solo Dirección Técnica lo marca.</label>
        </div>
      )}
      <div>
        <label htmlFor="reg-motivo" className="etiqueta">Motivo (solo si corriges un dato que ya tenía valor)</label>
        <textarea id="reg-motivo" name="motivo" rows={2} className={`campo !min-h-20 py-2 ${e.motivo ? '!border-red-500' : ''}`} placeholder="Por ejemplo: renovación del registro ante DIGEMID. Si solo completas datos vacíos, déjalo en blanco." aria-invalid={e.motivo ? true : undefined} />
        {e.motivo && <p role="alert" className="mt-1 text-sm text-red-700">{e.motivo}</p>}
      </div>
      <Guardar />
      {estado.ok === true && estado.mensaje && <p role="status" className="flex items-center gap-2 text-sm font-medium text-green-800" data-testid="mensaje-ok"><CheckCircle2 className="h-4 w-4" aria-hidden />{estado.mensaje}</p>}
      {estado.ok === false && estado.mensaje && !estado.errores?.motivo && <p role="alert" className="flex items-start gap-2 text-sm text-amber-900" data-testid="mensaje-error"><TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />{estado.mensaje}</p>}
    </form>
  )
}

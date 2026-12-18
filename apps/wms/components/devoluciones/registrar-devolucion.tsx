'use client'

import { useState } from 'react'
import { PackageX, Repeat2, Truck } from 'lucide-react'
import type { MotivoDevolucion, ParametrosDevolucion } from '@/domain/devoluciones'
import { AYUDA_TIPO, ETIQUETA_RAZON, ETIQUETA_TIPO, type RazonCamion, type TipoDevolucion } from '@/domain/devoluciones-flujo'
import { FormCaso } from './form-caso'

const ICONO: Record<TipoDevolucion, typeof Truck> = { CAMION: Truck, RECOJO: PackageX, CAMBIO: Repeat2 }
const TIPOS: TipoDevolucion[] = ['CAMION', 'RECOJO', 'CAMBIO']
const RAZONES: RazonCamion[] = ['RECHAZADO', 'NO_ENTREGADO']

/** «Registrar devolución» en 3 pasos: ¿Qué pasó? · ¿De qué orden? · ¿Qué vuelve? Lo avisado por el conductor llega con el tipo, la razón y la orden. */
export function RegistrarDevolucion({ motivos, parametros, ahora, inicial }: {
  motivos: MotivoDevolucion[]; parametros: ParametrosDevolucion; ahora: string
  inicial?: { tipo?: TipoDevolucion; razon?: RazonCamion; q?: string; salida?: string }
}) {
  const [tipo, setTipo] = useState<TipoDevolucion | null>(inicial?.tipo ?? null)
  const [razon, setRazon] = useState<RazonCamion>(inicial?.razon ?? 'RECHAZADO')
  const listo = tipo !== null
  // cambiar la respuesta del paso 1 rearma el resto del formulario (su key)
  const clave = `${tipo}-${tipo === 'CAMION' ? razon : ''}`

  return (
    <div className="space-y-6" data-testid="registrar-devolucion">
      <section className="space-y-3" aria-labelledby="titulo-que-paso">
        <h2 id="titulo-que-paso" className="font-heading text-lg font-semibold uppercase tracking-wide text-gray-900">1. ¿Qué pasó?</h2>
        <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-labelledby="titulo-que-paso">
          {TIPOS.map((t) => {
            const Icono = ICONO[t]
            const activo = tipo === t
            return (
              <label key={t} className={`flex min-h-12 cursor-pointer items-start gap-3 rounded-lg border-2 bg-white p-3 ${activo ? 'border-logisalud-green' : 'border-gray-200 hover:border-gray-300'}`} data-testid={`tipo-${t}`}>
                <input type="radio" name="tipo" className="mt-1" checked={activo} onChange={() => setTipo(t)} />
                <span>
                  <span className="flex items-center gap-2 font-medium text-gray-900"><Icono className="h-4 w-4" aria-hidden />{ETIQUETA_TIPO[t]}</span>
                  <span className="mt-0.5 block text-sm text-gray-600">{AYUDA_TIPO[t]}</span>
                </span>
              </label>
            )
          })}
        </div>
        {tipo === 'CAMION' && (
          <fieldset className="flex flex-wrap gap-2" data-testid="razon-camion">
            <legend className="etiqueta">¿Por qué volvió?</legend>
            {RAZONES.map((r) => (
              <label key={r} className="flex min-h-11 items-center gap-2 rounded-md border border-gray-300 bg-white px-3 text-sm">
                <input type="radio" name="razon" checked={razon === r} onChange={() => setRazon(r)} data-testid={`razon-${r}`} />{ETIQUETA_RAZON[r]}
              </label>
            ))}
          </fieldset>
        )}
        <p className="text-sm text-gray-600">{tipo === 'CAMBIO' ? 'No lleva nota de crédito.' : listo ? 'Lleva nota de crédito por lo que vuelve.' : 'Elige una opción para seguir.'}</p>
      </section>

      {listo && (
        <FormCaso key={clave} numerar={2} origen={tipo === 'CAMION' ? 'RECHAZO_ENTREGA' : 'RECOJO_POSTERIOR'} razon={tipo === 'CAMION' ? razon : undefined} cambio={tipo === 'CAMBIO'}
          motivos={motivos} parametros={parametros} ahora={ahora} buscarInicial={inicial?.q} salidaInicial={inicial?.salida} />
      )}
    </div>
  )
}

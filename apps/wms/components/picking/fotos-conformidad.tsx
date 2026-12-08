'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { Camera, ImagePlus } from 'lucide-react'
import { registrarFotosConformidadAccion } from '@/app/acciones-picking'
import { MAX_FOTOS_CONFORMIDAD, type FotoConformidadVista } from '@/domain/despacho'
import { formatoFechaHora } from '@/domain/fechas'
import { Aviso } from '../entradas/aviso'

/**
 * 0081 · Fotos de la conformidad: quien da la conformidad adjunta fotos de la mercadería (las que quiera, antes o después de darla).
 * Se suben de a una (cada foto hasta 10 MB) y quedan guardadas: no se borran.
 */
export function FotosConformidad({ ordenId, fotos, puedeSubir, base }: { ordenId: string; fotos: FotoConformidadVista[]; puedeSubir: boolean; base: string }) {
  const router = useRouter()
  const [subiendo, setSubiendo] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [exito, setExito] = useState<string | null>(null)
  if (!puedeSubir && !fotos.length) return null

  async function subir(lista: FileList | null) {
    const archivos = Array.from(lista ?? [])
    if (!archivos.length) return
    setError(null); setExito(null)
    if (archivos.length > MAX_FOTOS_CONFORMIDAD) { setError(`Sube hasta ${MAX_FOTOS_CONFORMIDAD} fotos a la vez.`); return }
    let guardadas = 0
    for (const [i, a] of archivos.entries()) {
      setSubiendo(`Subiendo ${i + 1} de ${archivos.length}…`)
      const f = new FormData(); f.set('ordenId', ordenId); f.append('fotos', a)
      const r = await registrarFotosConformidadAccion(f).catch(() => ({ ok: false as const, mensaje: 'No se pudo subir la foto. Revisa la conexión e intenta de nuevo.' }))
      if (!r.ok) { setError(guardadas ? `Se guardaron ${guardadas}; ${a.name} no: ${r.mensaje}` : r.mensaje); break }
      guardadas += 1
    }
    setSubiendo(null)
    if (guardadas) { setExito(guardadas === 1 ? 'Foto guardada.' : `${guardadas} fotos guardadas.`); router.refresh() }
  }

  return (
    <section className="space-y-3 rounded-xl border border-gray-200 bg-white p-4" aria-labelledby="fotos-conformidad" data-testid="fotos-conformidad">
      <div>
        <h2 id="fotos-conformidad" className="flex items-center gap-1.5 font-medium text-gray-900"><Camera className="h-5 w-5" aria-hidden />Fotos de la mercadería{fotos.length > 0 && <span className="tabular text-sm font-normal text-gray-600">({fotos.length})</span>}</h2>
        <p className="text-sm text-gray-600">{puedeSubir ? 'Adjunta fotos de lo que revisaste (cajas, rótulos, lotes). Quedan guardadas con la conformidad.' : 'Las fotos que adjuntó quien dio la conformidad.'}</p>
      </div>
      {puedeSubir && (
        <div>
          {/* El input va antes que el rótulo para que el foco del teclado se vea en el botón (peer-focus-visible). */}
          <input id={`fc-${ordenId}`} type="file" accept="image/*" multiple className="peer sr-only" disabled={!!subiendo} onChange={(e) => { void subir(e.target.files); e.target.value = '' }} data-testid="fotos-conformidad-archivo" />
          <label className={`btn-secondary min-h-12 cursor-pointer max-sm:w-full peer-focus-visible:shadow-[0_0_0_3px_rgb(74_188_194_/_0.45)] ${subiendo ? 'pointer-events-none opacity-60' : ''}`} htmlFor={`fc-${ordenId}`}>
            <ImagePlus className="h-5 w-5" aria-hidden /><span aria-live="polite">{subiendo ?? (fotos.length ? 'Agregar más fotos' : 'Tomar o elegir fotos')}</span>
          </label>
          <p className="mt-1 text-xs text-gray-600">Puedes elegir varias a la vez (hasta {MAX_FOTOS_CONFORMIDAD}); cada una hasta 10 MB.</p>
        </div>
      )}
      {error && <Aviso tipo="error" testid="fotos-conformidad-error">{error}</Aviso>}
      {exito && !error && <Aviso tipo="ok" testid="fotos-conformidad-exito">{exito}</Aviso>}
      {fotos.length > 0 ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4" data-testid="fotos-conformidad-lista">
          {fotos.map((f) => (
            <li key={f.id} className="min-w-0">
              <a href={`${base}/foto/${f.id}`} target="_blank" rel="noopener" className="block overflow-hidden rounded-lg border border-gray-200 bg-gray-50">
                <img src={`${base}/foto/${f.id}`} alt={`Foto de la mercadería: ${f.nombre}`} className="aspect-square w-full object-cover" loading="lazy" />
              </a>
              <p className="mt-1 truncate text-xs text-gray-600">{f.por} · {formatoFechaHora(f.creadoEn)}</p>
            </li>
          ))}
        </ul>
      ) : puedeSubir && <p className="text-sm text-gray-600" data-testid="fotos-conformidad-vacio">Todavía no hay fotos.</p>}
    </section>
  )
}

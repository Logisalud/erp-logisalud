'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { PenLine, RefreshCw, Save, X } from 'lucide-react'
import { guardarMiFirmaAccion } from '@/app/acciones-firmas'
import type { ResultadoAccion } from '@/services/repositorio'
import { CuadroFirma } from './cuadro-firma'

/**
 * 0073 · Firma guardada (regla 6 de Gerencia). La primera vez la persona dibuja su firma y queda guardada en su perfil; después firma con un clic
 * («Firmar como [nombre]», con confirmación). La puede reemplazar. La firma la aplica el servidor con la sesión de quien está aquí (nunca un id
 * enviado desde la pantalla). Sirve igual en 390×844: el cuadro ocupa el ancho y los botones se apilan.
 */
export function FirmarConMiFirma({ nombre, tieneFirma, huella, prefijo, firmar, etiqueta = 'Firmar', deshabilitado = false, alFirmar, alCambiarGuardada }: {
  nombre: string
  tieneFirma: boolean
  huella?: string
  /** Base de las rutas (NEXT_PUBLIC_BASE_PATH). */
  prefijo: string
  /** Sin `firmar`, solo guarda o reemplaza la firma (la pantalla firma con sus propios botones, p. ej. el acta organoléptica). */
  firmar?: () => Promise<ResultadoAccion>
  etiqueta?: string
  deshabilitado?: boolean
  alFirmar?: () => void
  alCambiarGuardada?: (guardada: boolean) => void
}) {
  const router = useRouter()
  const [guardada, setGuardada] = useState(tieneFirma)
  const [version, setVersion] = useState(huella ?? '')
  const [dibujando, setDibujando] = useState(!tieneFirma)
  const [imagen, setImagen] = useState<string | null>(null)
  const [confirmando, setConfirmando] = useState(false)
  const [pendiente, setPendiente] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [hecho, setHecho] = useState(false)

  async function guardar() {
    if (!imagen) return
    setPendiente(true); setError(null)
    try {
      const r = await guardarMiFirmaAccion(imagen)
      if (!r.ok) { setError(r.mensaje); return }
      setGuardada(true); setDibujando(false); setImagen(null); setVersion(String(Date.now())); alCambiarGuardada?.(true)
    } finally { setPendiente(false) }
  }

  async function confirmar() {
    setPendiente(true); setError(null)
    try {
      if (!firmar) return
      const r = await firmar()
      if (!r.ok) { setError(r.mensaje); return }
      setHecho(true); setConfirmando(false); alFirmar?.(); router.refresh()
    } finally { setPendiente(false) }
  }

  if (hecho) return null
  return (
    <div className="mt-3 space-y-3 rounded-lg border border-gray-200 bg-gray-50 p-4" data-testid="firmar-con-mi-firma">
      {dibujando ? (
        <div className="space-y-2" data-testid="dibujar-mi-firma">
          <p className="text-sm text-gray-800">{guardada ? 'Dibuja tu firma nueva: reemplaza a la que tenías guardada.' : 'Es la primera vez: dibuja tu firma con el dedo o el mouse. Queda guardada en tu perfil y después firmas con un clic.'}</p>
          <CuadroFirma onListo={setImagen} descripcion="Espacio para tu firma: dibuja con el dedo o con el mouse" />
          <div className="flex flex-col gap-2 sm:flex-row">
            <button type="button" className="btn-primary btn-sm" disabled={!imagen || pendiente} onClick={() => void guardar()} data-testid="guardar-mi-firma"><Save className="h-4 w-4" aria-hidden />{pendiente ? 'Guardando…' : 'Guardar mi firma'}</button>
            {guardada && <button type="button" className="btn-secondary btn-sm" onClick={() => { setDibujando(false); setImagen(null) }} data-testid="cancelar-reemplazo"><X className="h-4 w-4" aria-hidden />Seguir con la que tengo</button>}
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`${prefijo}/mi-firma?v=${encodeURIComponent(version)}`} alt={`Tu firma guardada, ${nombre}`} className="h-14 max-w-full rounded border border-gray-200 bg-white p-1" data-testid="mi-firma-imagen" />
            <button type="button" className="inline-flex min-h-10 items-center gap-1.5 text-sm text-gray-800 underline underline-offset-2" onClick={() => { setDibujando(true); setConfirmando(false) }} data-testid="reemplazar-firma"><RefreshCw className="h-4 w-4" aria-hidden />Reemplazar mi firma</button>
          </div>
          {!firmar ? (
            <p className="text-sm text-gray-800" data-testid="firmaras-como">Firmarás como <strong>{nombre}</strong> con esta firma.</p>
          ) : !confirmando ? (
            <button type="button" className="btn-primary btn-sm w-full sm:w-auto" disabled={deshabilitado || pendiente} onClick={() => setConfirmando(true)} data-testid="firmar-como"><PenLine className="h-4 w-4" aria-hidden />Firmar como {nombre}</button>
          ) : (
            <div className="space-y-2 rounded-md border border-teal-200 bg-white p-3" role="alertdialog" aria-labelledby="confirmar-firma-texto" data-testid="confirmacion-firma">
              <p id="confirmar-firma-texto" className="text-sm text-gray-900">¿{etiqueta} como <strong>{nombre}</strong>? Queda tu firma guardada con tu usuario, la hora y la huella del documento. No se puede deshacer.</p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <button type="button" className="btn-primary btn-sm" disabled={pendiente} onClick={() => void confirmar()} data-testid="confirmar-firma"><PenLine className="h-4 w-4" aria-hidden />{pendiente ? 'Firmando…' : 'Sí, firmar'}</button>
                <button type="button" className="btn-secondary btn-sm" disabled={pendiente} onClick={() => setConfirmando(false)} data-testid="cancelar-firma">Cancelar</button>
              </div>
            </div>
          )}
        </div>
      )}
      {error && <p role="alert" className="text-sm text-red-700" data-testid="error-firma">{error}</p>}
    </div>
  )
}

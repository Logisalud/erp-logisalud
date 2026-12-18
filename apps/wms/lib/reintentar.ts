'use client'

import { useCallback, useEffect, useTransition } from 'react'
import { usePathname, useRouter } from 'next/navigation'

// «Reintentar» de las pantallas de error (2026-12-18). `reset()` solo vuelve a pintar la parte del navegador: si lo que falló fue la lectura en el
// servidor (por ejemplo, la sesión vencida al entrar después de un rato), mostraba el mismo error y había que ir a otro módulo. Ahora pide la
// pantalla de nuevo al servidor (`router.refresh()`) y además lo hace sola una vez: si vuelve a fallar en menos de 20 s, se queda el aviso.
const CLAVE = 'wms:reintento-automatico'
const VENTANA_MS = 20_000

export function useReintentar(reset: () => void) {
  const router = useRouter()
  const ruta = usePathname()
  const [reintentando, iniciar] = useTransition()
  const reintentar = useCallback(() => iniciar(() => { router.refresh(); reset() }), [router, reset])

  useEffect(() => {
    let previo: { ruta?: string; en?: number } = {}
    try { previo = JSON.parse(sessionStorage.getItem(CLAVE) ?? '{}') } catch { /* sin almacenamiento: se reintenta igual una vez */ }
    if (previo.ruta === ruta && previo.en && Date.now() - previo.en < VENTANA_MS) return
    try { sessionStorage.setItem(CLAVE, JSON.stringify({ ruta, en: Date.now() })) } catch { /* nada */ }
    const t = setTimeout(reintentar, 600)
    return () => clearTimeout(t)
  }, [ruta, reintentar])

  return { reintentar, reintentando }
}

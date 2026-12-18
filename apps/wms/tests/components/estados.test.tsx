// @vitest-environment jsdom
import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import Cargando from '@/app/(app)/loading'
import ErrorPantalla from '@/app/(app)/error'
import NoEncontrado from '@/app/(app)/not-found'

const refresh = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }), usePathname: () => '/' }))
vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }))

describe('estados de pantalla: cargando, error y no encontrado', () => {
  it('cargando muestra un esqueleto anunciado, no un spinner infinito', () => {
    render(<Cargando />)
    expect(screen.getByRole('status', { name: 'Cargando' })).toBeInTheDocument()
  })

  it('el error dice qué pasó, tranquiliza y deja reintentar: «Reintentar» vuelve a pedir la pantalla al servidor, no solo la repinta', async () => {
    const reset = vi.fn()
    render(<ErrorPantalla error={new Error('x')} reset={reset} />)
    expect(screen.getByRole('alert')).toHaveTextContent('No pudimos cargar esta pantalla')
    expect(screen.getByRole('alert')).toHaveTextContent('Tu información no se perdió')
    await userEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(reset).toHaveBeenCalled()
    expect(refresh).toHaveBeenCalled()
  })

  it('reintenta sola una vez (la sesión vencida al volver después de un rato); si falla de nuevo enseguida, se queda el aviso', async () => {
    vi.useFakeTimers()
    try {
      sessionStorage.clear(); refresh.mockClear()
      const primero = render(<ErrorPantalla error={new Error('x')} reset={vi.fn()} />)
      await vi.advanceTimersByTimeAsync(700)
      expect(refresh).toHaveBeenCalledTimes(1)
      primero.unmount()
      render(<ErrorPantalla error={new Error('x')} reset={vi.fn()} />)
      await vi.advanceTimersByTimeAsync(700)
      expect(refresh).toHaveBeenCalledTimes(1)
    } finally { vi.useRealTimers() }
  })

  it('no encontrado orienta y ofrece volver al inicio', () => {
    render(<NoEncontrado />)
    expect(screen.getByRole('heading', { name: 'No encontramos eso' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Volver al inicio' })).toHaveAttribute('href', '/')
  })
})

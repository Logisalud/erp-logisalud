// @vitest-environment jsdom
// Piloto · errores de la demo (E-4): el acta de una solicitud sin recepción iniciada explica qué falta. Desde la 0070 el botón para registrar
// la llegada vive SOLO en «Dónde va este ingreso y qué sigue» (AccionDelPaso), con la Cuarentena prevista: no se repite en el acta.
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const refrescar = vi.hoisted(() => vi.fn())
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: refrescar, push: () => {} }) }))
const acc = vi.hoisted(() => ({
  iniciarRecepcionAccion: vi.fn(async (..._a: unknown[]) => ({ ok: true as const }) as unknown),
  autorizarSolicitudAccion: vi.fn(async (..._a: unknown[]) => ({ ok: true as const }) as unknown),
}))
vi.mock('@/app/acciones-entradas', () => acc)
import { SinActa } from '@/components/entradas/sin-acta'
import { AccionDelPaso } from '@/components/entradas/accion-del-paso'
import { MENSAJE_SIN_RECEPCION, explicarSinActa } from '@/domain/entradas'
import type { PosicionDestino, SolicitudDetalle } from '@/domain/entradas-vistas'

beforeEach(() => { acc.iniciarRecepcionAccion.mockClear(); acc.autorizarSolicitudAccion.mockClear(); refrescar.mockClear() })

const cuarentenas: PosicionDestino[] = [
  { id: 'pos:A-6', codigo: 'A-6', area: 'Cuarentena', ocupadas: 40 },
  { id: 'pos:A-7', codigo: 'A-7', area: 'Cuarentena', ocupadas: 0, prevista: true },
  { id: 'pos:A-8', codigo: 'A-8', area: 'Cuarentena', ocupadas: 0 },
]
const sol = (estado: SolicitudDetalle['estado'], tipo: SolicitudDetalle['tipo'] = 'COMPRA_LOCAL') => ({ id: 'sol-1', estado, tipo }) as SolicitudDetalle

describe('qué se explica según el estado', () => {
  it('por llegar: explica y deja iniciar (solo a quien recibe)', () => {
    expect(explicarSinActa('PROGRAMADA', true)).toMatchObject({ puedeIniciar: true, texto: expect.stringContaining('la recepción no se inició') })
    expect(explicarSinActa('PROGRAMADA', true)?.texto).toMatch(/Dónde va este ingreso y qué sigue/)
    expect(explicarSinActa('PROGRAMADA', false)).toMatchObject({ puedeIniciar: false, texto: expect.stringContaining('personal de almacén') })
  })
  it('sin autorizar: dice que primero se autoriza, sin botón; anulada: no habrá acta; con recepción: nada', () => {
    for (const e of ['BORRADOR', 'ENVIADA'] as const) expect(explicarSinActa(e, true)).toMatchObject({ puedeIniciar: false, texto: expect.stringContaining('no está autorizada') })
    expect(explicarSinActa('ANULADA', true)).toMatchObject({ puedeIniciar: false })
    expect(explicarSinActa('EN_RECEPCION', true)).toBeNull()
    expect(explicarSinActa('CERRADA', true)).toBeNull()
  })
  it('el mensaje del servidor ya no es «Solicitud inexistente»', () => {
    expect(MENSAJE_SIN_RECEPCION).toMatch(/Registra la llegada/)
    expect(MENSAJE_SIN_RECEPCION).not.toMatch(/inexistente/i)
  })
})

describe('pantalla', () => {
  it('el acta sin recepción solo explica: ya no tiene su propio botón (no se duplica)', () => {
    render(<SinActa solicitudId="sol-1" estado="PROGRAMADA" puedeRecibir />)
    expect(screen.getByTestId('sin-acta-explicacion')).toHaveTextContent('la recepción no se inició')
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('«Registrar la llegada» pide solo la posición de Recepción (0075): por defecto la primera, editable', async () => {
    const recepciones = [{ id: 'pos:A-1', codigo: 'A-1', area: 'Recepción', ocupadas: 0 }, { id: 'pos:A-3', codigo: 'A-3', area: 'Recepción', ocupadas: 5 }]
    render(<AccionDelPaso solicitud={sol('PROGRAMADA')} puedePreparar={false} puedeRecibir posiciones={recepciones} />)
    expect(screen.queryByTestId('cuarentena-prevista')).toBeNull()
    expect(screen.getByTestId('posicion-llegada')).toHaveValue('pos:A-1')
    await userEvent.click(screen.getByTestId('iniciar-recepcion'))
    expect(acc.iniciarRecepcionAccion).toHaveBeenCalledWith('sol-1', undefined, 'pos:A-1')
    await waitFor(() => expect(screen.getByText(/Llegada registrada/)).toBeInTheDocument())
    expect(refrescar).toHaveBeenCalled()
    await userEvent.selectOptions(screen.getByTestId('posicion-llegada'), 'pos:A-3')
    await userEvent.click(screen.getByTestId('iniciar-recepcion'))
    expect(acc.iniciarRecepcionAccion).toHaveBeenLastCalledWith('sol-1', undefined, 'pos:A-3')
  })

  it('una devolución se deja en el Área de Devoluciones; si la acción falla, muestra el motivo', async () => {
    acc.iniciarRecepcionAccion.mockResolvedValueOnce({ ok: false, mensaje: 'La solicitud está cerrada' })
    render(<AccionDelPaso solicitud={sol('PROGRAMADA', 'DEVOLUCION')} puedePreparar={false} puedeRecibir posiciones={[{ id: 'pos:DEV', codigo: 'DEV-1', area: 'Devoluciones', ocupadas: 0 }]} />)
    await userEvent.click(screen.getByTestId('iniciar-recepcion'))
    expect(acc.iniciarRecepcionAccion).toHaveBeenCalledWith('sol-1', undefined, 'pos:DEV')
    expect(await screen.findByText('La solicitud está cerrada')).toBeInTheDocument()
  })

  it('sin permiso no hay botón; sin autorizar, quien prepara ve «Autorizar la solicitud»', async () => {
    const { rerender } = render(<AccionDelPaso solicitud={sol('PROGRAMADA')} puedePreparar={false} puedeRecibir={false} posiciones={cuarentenas} />)
    expect(screen.queryByTestId('iniciar-recepcion')).toBeNull()
    rerender(<AccionDelPaso solicitud={sol('ENVIADA')} puedePreparar puedeRecibir posiciones={cuarentenas} />)
    expect(screen.queryByTestId('iniciar-recepcion')).toBeNull()
    await userEvent.click(screen.getByTestId('autorizar-solicitud'))
    expect(acc.autorizarSolicitudAccion).toHaveBeenCalledWith('sol-1')
    rerender(<AccionDelPaso solicitud={sol('EN_RECEPCION')} puedePreparar puedeRecibir posiciones={cuarentenas} />)
    expect(screen.queryByTestId('accion-del-paso')).toBeNull()
  })
})

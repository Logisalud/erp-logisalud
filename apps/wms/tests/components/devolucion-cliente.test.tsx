// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const acciones = vi.hoisted(() => ({ abrirDevolucionAccion: vi.fn(), enviarDevolucionAccion: vi.fn() }))
vi.mock('@/app/devolucion/acciones', () => acciones)

import { FormDevolucionCliente } from '@/components/devolucion-cliente/form-devolucion-cliente'
import { CONDICIONES_ENLACE, MOTIVOS_DE_FABRICA } from '@/domain/devoluciones'

afterEach(() => { cleanup(); vi.clearAllMocks() })
const motivos = MOTIVOS_DE_FABRICA.map((m) => ({ codigo: m.codigo, nombre: m.nombre, requiereTexto: m.requiereTexto }))
const caso = { numero: 'DEV-2026-00007', cliente: 'Botica San Juan', guia: 'TTT1-00000100', lineas: [{ id: 'l1', productoCodigo: 'P-001', producto: 'Paracetamol 500 mg', lote: 'L1', vence: '2028-06-30', despachada: 10 }] }

describe('enlace público de devolución (provincia)', () => {
  it('pide el RUC; un enlace inválido o vencido responde igual que uno que no existe', async () => {
    acciones.abrirDevolucionAccion.mockResolvedValue({ estado: 'NO_ENCONTRADO' })
    render(<FormDevolucionCliente token="t" motivos={motivos} condiciones={CONDICIONES_ENLACE} />)
    expect(screen.getByTestId('abrir-devolucion')).toBeDisabled()
    fireEvent.change(screen.getByTestId('ruc-devolucion'), { target: { value: '20100000029' } })
    await act(async () => { fireEvent.click(screen.getByTestId('abrir-devolucion')) })
    expect(acciones.abrirDevolucionAccion).toHaveBeenCalledWith('t', '20100000029')
    expect(screen.getByTestId('devolucion-enlace-invalido')).toHaveTextContent('No encontramos una devolución')
  })
  it('con el RUC correcto marca lo que devuelve (lote y vencimiento de la guía), contacto y recojo, y envía', async () => {
    acciones.abrirDevolucionAccion.mockResolvedValue({ estado: 'OK', caso, correo: 'devoluciones@logisalud.com' })
    acciones.enviarDevolucionAccion.mockResolvedValueOnce({ estado: 'INVALIDO', mensaje: 'Acepta las condiciones para enviar.' }).mockResolvedValueOnce({ estado: 'OK', numero: caso.numero, resultado: 'AUTOMATICA', correo: 'devoluciones@logisalud.com' })
    render(<FormDevolucionCliente token="t" motivos={motivos} condiciones={CONDICIONES_ENLACE} />)
    fireEvent.change(screen.getByTestId('ruc-devolucion'), { target: { value: '20100000029' } })
    await act(async () => { fireEvent.click(screen.getByTestId('abrir-devolucion')) })
    fireEvent.change(screen.getByTestId('cantidad-cliente'), { target: { value: '3' } })
    expect((screen.getByTestId('lote-cliente') as HTMLInputElement).value).toBe('L1')
    expect((screen.getByLabelText('Vencimiento') as HTMLInputElement).value).toBe('30/06/2028')
    expect(screen.getByTestId('abrir-calendario')).toBeTruthy()
    fireEvent.change(screen.getByTestId('motivo-cliente'), { target: { value: 'ERROR_PEDIDO' } })
    fireEvent.change(screen.getByTestId('contacto-nombre-cliente'), { target: { value: 'Rosa' } })
    fireEvent.change(screen.getByTestId('contacto-celular-cliente'), { target: { value: '987654321' } })
    await act(async () => { fireEvent.click(screen.getByTestId('enviar-devolucion')) })
    expect(screen.getByTestId('devolucion-invalida')).toHaveTextContent('Acepta las condiciones')
    fireEvent.click(screen.getByTestId('acepta-condiciones'))
    await act(async () => { fireEvent.click(screen.getByTestId('enviar-devolucion')) })
    expect(acciones.enviarDevolucionAccion.mock.calls[1][1]).toMatchObject({ ruc: '20100000029', aceptaCondiciones: true, lineas: [{ lineaId: 'l1', cantidad: 3, lote: 'L1', vence: '2028-06-30', motivo: 'ERROR_PEDIDO' }] })
    expect(screen.getByTestId('devolucion-enviada')).toHaveTextContent('Recibimos tu devolución DEV-2026-00007')
  })
})

// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const push = vi.fn()
vi.mock('next/navigation', () => ({ useRouter: () => ({ push, refresh: vi.fn() }) }))
const crear = vi.fn(async (_d: unknown) => ({ ok: true as const, id: 'c-1' }))
vi.mock('@/app/acciones-facturacion', () => ({
  buscarClientesFacturaAccion: vi.fn(async () => ({ ok: true, clientes: [{ clienteId: 'cli-1', nombre: 'BOTICA SALUD TOTAL SAC', documento: '20512345671', direccion: 'AV. GIRALDEZ 480', tipoComprobante: 'FACTURA', vendedor: { nombre: 'Rosa', codigo: 'CRP1001' }, condicionPago: { nombre: 'Crédito 30 días', dias: 30 } }] })),
  productosFacturaAccion: vi.fn(async () => ({ ok: true, productos: [{ productoCodigo: 'DHP101', descripcion: 'GUANTES', unidad: 'BX', precioUnitario: 11.8, afectacion: 'GRAVADO', tasaIgv: 18 }] })),
  crearComprobanteManualAccion: (d: unknown) => crear(d),
}))

import { FormularioComprobanteManual } from '@/components/facturacion/comprobante-manual'

afterEach(() => { cleanup(); vi.useRealTimers(); push.mockReset(); crear.mockClear() })

async function elegir(testid: string, texto: string) {
  fireEvent.focus(screen.getByTestId(testid))
  fireEvent.change(screen.getByTestId(testid), { target: { value: texto } })
  const opcion = await screen.findByTestId(`${testid}-opcion`, undefined, { timeout: 2000 })
  fireEvent.mouseDown(opcion)
}

describe('Nueva factura sin pedido', () => {
  it('el cliente de Pedidos llena sus datos, el producto trae el precio de su lista (editable) y se crea el borrador', async () => {
    render(<FormularioComprobanteManual tipo="FACTURA" hoy="2026-12-15" observaciones="BCP" referencial={0.1} />)
    expect(screen.getByTestId('buscar-producto')).toBeDisabled()
    await elegir('buscar-cliente', 'botica')
    expect(screen.getByTestId('cli-ruc')).toHaveValue('20512345671')
    expect(screen.getByTestId('cli-direccion')).toHaveValue('AV. GIRALDEZ 480')
    expect(screen.getByTestId('cli-vendedor')).toHaveValue('CRP1001')
    expect(screen.getByTestId('cli-dias')).toHaveValue('30')
    await elegir('buscar-producto', 'guan')
    expect(screen.getByTestId('linea-precio')).toHaveValue('11.8')
    fireEvent.change(screen.getByTestId('linea-cantidad'), { target: { value: '2' } })
    expect(screen.getByTestId('total-manual')).toHaveTextContent('S/ 23.60')
    fireEvent.change(screen.getByTestId('linea-precio'), { target: { value: '10' } })
    expect(screen.getByTestId('precio-cambiado')).toHaveTextContent('Precio cambiado')
    await act(async () => { fireEvent.click(screen.getByTestId('crear-manual')) })
    await waitFor(() => expect(push).toHaveBeenCalledWith('/facturacion/c-1'))
    expect(crear.mock.calls[0][0]).toMatchObject({ tipo: 'FACTURA', diasCredito: 30, lineas: [{ productoCodigo: 'DHP101', cantidad: 2, precioUnitario: 10, precioLista: 11.8 }] })
  })

  it('sin completar dice qué falta y no guarda', async () => {
    render(<FormularioComprobanteManual tipo="FACTURA" hoy="2026-12-15" observaciones="" referencial={0.1} />)
    expect(screen.getByTestId('sin-lineas')).toBeInTheDocument()
    await act(async () => { fireEvent.click(screen.getByTestId('crear-manual')) })
    expect(screen.getByTestId('errores-manual')).toHaveTextContent('Agrega al menos un producto')
    expect(crear).not.toHaveBeenCalled()
  })
})

describe('Nueva nota de crédito de una factura externa', () => {
  it('pide la factura, la causa y el motivo SUNAT; «Otro motivo» se escribe', async () => {
    render(<FormularioComprobanteManual tipo="NOTA_CREDITO" hoy="2026-12-15" observaciones="" referencial={0.1} />)
    expect(screen.queryByTestId('cli-dias')).toBeNull()
    fireEvent.change(screen.getByTestId('causa-manual'), { target: { value: 'OTRO' } })
    expect(screen.getByLabelText('¿Cuál es el motivo?')).toBeInTheDocument()
    fireEvent.change(screen.getByTestId('detalle-manual'), { target: { value: 'Acuerdo comercial' } })
    expect(screen.getByTestId('sustento-manual-vista')).toHaveTextContent('«Acuerdo comercial»')
    await act(async () => { fireEvent.click(screen.getByTestId('crear-manual')) })
    expect(screen.getByTestId('errores-manual')).toHaveTextContent('Escribe la serie y número de la factura')
    expect(screen.getByTestId('errores-manual')).toHaveTextContent('Elige el motivo SUNAT')
  })
})

// @vitest-environment jsdom
// 0081 · Pantallas: corregir la fecha y hora de un acta firmada y las fotos de la conformidad.
import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }))
const ent = vi.hoisted(() => ({ ajustarFechaActaAccion: vi.fn() }))
vi.mock('@/app/acciones-entradas', () => ent)
const pick = vi.hoisted(() => ({ registrarFotosConformidadAccion: vi.fn() }))
vi.mock('@/app/acciones-picking', () => pick)
import { CorregirFechas } from '@/components/entradas/corregir-fechas'
import { FotosConformidad } from '@/components/picking/fotos-conformidad'

beforeEach(() => { ent.ajustarFechaActaAccion.mockReset().mockResolvedValue({ ok: true }); pick.registrarFotosConformidadAccion.mockReset().mockResolvedValue({ ok: true, guardadas: 1 }) })

describe('Corregir fecha y hora', () => {
  it('muestra el valor actual, pide motivo y envía la corrección; el historial queda a la vista', async () => {
    render(<CorregirFechas tipo="RECEPCION" actaId="a1" datos={[{ campo: 'FIRMA_DIRECCION_TECNICA', actual: '2026-12-08T16:00:00Z' }]}
      ajustes={[{ campo: 'FECHA_ACTA', valor: '2026-12-07T15:00:00Z', anterior: '2026-12-08T16:00:00Z', motivo: 'Se firmó en papel', por: 'Charlie', creadoEn: '2026-12-08T17:00:00Z' }]} />)
    expect(screen.getByTestId('ajustes-hechos')).toHaveTextContent('Se firmó en papel')
    await userEvent.click(screen.getByTestId('corregir-FIRMA_DIRECCION_TECNICA'))
    expect(screen.getByTestId('ajuste-valor')).toHaveValue('2026-12-08T11:00')
    expect(screen.getByTestId('guardar-ajuste')).toBeDisabled()
    await userEvent.type(screen.getByTestId('ajuste-motivo'), 'Firmó en papel a las 10')
    await userEvent.click(screen.getByTestId('guardar-ajuste'))
    await waitFor(() => expect(ent.ajustarFechaActaAccion).toHaveBeenCalledWith('RECEPCION', 'a1', 'FIRMA_DIRECCION_TECNICA', '2026-12-08T11:00', 'Firmó en papel a las 10'))
  })
  it('sin nada que corregir ni historial, no se muestra', () => {
    const { container } = render(<CorregirFechas tipo="ORGANOLEPTICA" actaId="o1" datos={[]} />)
    expect(container).toBeEmptyDOMElement()
  })
})

describe('Fotos de la conformidad', () => {
  it('quien da la conformidad sube varias fotos, de a una', async () => {
    render(<FotosConformidad ordenId="op1" fotos={[]} puedeSubir base="/conformidad/op1" />)
    expect(screen.getByTestId('fotos-conformidad-vacio')).toBeInTheDocument()
    const archivos = [new File(['a'], 'caja-1.jpg', { type: 'image/jpeg' }), new File(['b'], 'caja-2.jpg', { type: 'image/jpeg' })]
    await userEvent.upload(screen.getByTestId('fotos-conformidad-archivo'), archivos)
    await waitFor(() => expect(screen.getByTestId('fotos-conformidad-exito')).toHaveTextContent('2 fotos guardadas'))
    expect(pick.registrarFotosConformidadAccion).toHaveBeenCalledTimes(2)
  })
  it('quien no da la conformidad solo ve las fotos', () => {
    render(<FotosConformidad ordenId="op1" fotos={[{ id: 'f1', nombre: 'caja.jpg', por: 'Sandra', creadoEn: '2026-12-08T17:00:00Z' }]} puedeSubir={false} base="/conformidad/op1" />)
    expect(screen.queryByTestId('fotos-conformidad-archivo')).toBeNull()
    expect(screen.getByAltText('Foto de la mercadería: caja.jpg')).toHaveAttribute('src', '/conformidad/op1/foto/f1')
  })
})

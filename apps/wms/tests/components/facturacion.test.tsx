// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }))
vi.mock('@/app/acciones-facturacion', () => ({ crearFacturaAccion: vi.fn(), crearNotaCreditoAccion: vi.fn(), emitirComprobanteAccion: vi.fn(), descartarComprobanteAccion: vi.fn() }))

import { ListaFacturacion } from '@/components/facturacion/lista-facturacion'
import { DocumentoComprobante } from '@/components/facturacion/documento-comprobante'
import { AccionesComprobante, FormularioNotaCredito } from '@/components/facturacion/acciones-comprobante'
import { calcularLinea, calcularTotales, type ComprobanteVista, type PorFacturarVista } from '@/domain/facturacion'

afterEach(cleanup)

const lineas = [
  calcularLinea({ item: 1, productoCodigo: 'MED-001', descripcion: 'Paracetamol 500 mg', unidad: 'UND', cantidad: 10, lote: 'L1', vence: '2028-06-30', afectacion: 'GRAVADO', bonificacion: false, tasaIgv: 18, precioUnitario: 55.929 }),
  calcularLinea({ item: 2, productoCodigo: 'BO-001', descripcion: 'Paracetamol 500 mg', unidad: 'UND', cantidad: 2, afectacion: 'GRAVADO', bonificacion: true, tasaIgv: 18, precioUnitario: 0 }),
]
const comp = (o: Partial<ComprobanteVista> = {}): ComprobanteVista => ({
  id: 'c1', tipo: 'FACTURA', estado: 'EMITIDO', serie: 'FFF1', numero: 3315, numeroCompleto: 'FFF1-3315', salidaId: 's1', pedidoNumero: 'PED-9', guia: 'TTT1-77',
  cliente: { nombre: 'Botica Uno SAC', documento: '20123456789', direccion: 'Av. Lima 123' }, vendedorCodigo: 'RP07', formaPago: 'CREDITO', diasCredito: 30,
  fechaEmision: '2026-12-11', fechaVencimiento: '2027-01-10', observaciones: 'COD RP: RP07\nCuenta BCP', lineas, totales: calcularTotales(lineas), creadoPor: 'u', creadoEn: '2026-12-11T10:00:00Z', ...o,
})
const pf: PorFacturarVista = { salidaId: 's1', salidaNumero: 'SAL-1', pedidoNumero: 'PED-9', cliente: 'Botica Uno SAC', ruc: '20123456789', guia: 'TTT1-77', esPreGuia: true, fecha: '2026-12-11', unidades: 12, lineas: 2 }

describe('facturación — lista', () => {
  it('«Por facturar» se filtra por la fecha de la guía y se quitan los filtros', () => {
    render(<ListaFacturacion porFacturar={[pf, { ...pf, salidaId: 's2', salidaNumero: 'SAL-2', guia: 'TTT1-80', fecha: '2026-12-14' }]} comprobantes={[]} />)
    const guias = () => within(screen.getByTestId('tabla-por-facturar')).getAllByTestId('fila-por-facturar').map((x) => x.textContent?.match(/TTT1-\d+/)?.[0])
    expect(guias()).toEqual(['TTT1-77', 'TTT1-80'])
    fireEvent.change(screen.getByTestId('desde-por-facturar'), { target: { value: '2026-12-12' } })
    expect(guias()).toEqual(['TTT1-80'])
    fireEvent.change(screen.getByTestId('hasta-por-facturar'), { target: { value: '2026-12-13' } })
    expect(screen.getByTestId('por-facturar-sin-coincidencias')).toHaveTextContent('en esas fechas')
    fireEvent.click(screen.getByTestId('quitar-filtros-por-facturar'))
    expect(guias()).toEqual(['TTT1-77', 'TTT1-80'])
  })
  it('0086: la guía de un pedido dejado fuera dice «Pendiente anular esta guía» con el motivo y no ofrece facturar', () => {
    render(<ListaFacturacion porFacturar={[{ ...pf, pendienteAnular: { motivo: 'El cliente cerró el local', tipo: 'REPROGRAMADO' } }]} comprobantes={[]} />)
    const tabla = screen.getByTestId('tabla-por-facturar')
    expect(within(tabla).getByTestId('pendiente-anular')).toHaveTextContent('Pendiente anular esta guía')
    expect(within(tabla).getByTestId('pendiente-anular')).toHaveTextContent('Motivo: El cliente cerró el local')
    expect(within(tabla).queryByTestId('facturar-orden')).toBeNull()
    expect(within(tabla).getByTestId('anular-en-la-orden')).toHaveAttribute('href', `/salidas/${pf.salidaId}`)
  })

  it('«Por facturar» lleva a la vista previa; «Facturas» y «Notas de crédito» son tablas separadas', () => {
    render(<ListaFacturacion porFacturar={[pf]} comprobantes={[comp(), comp({ id: 'n1', tipo: 'NOTA_CREDITO', serie: 'FC01', numeroCompleto: 'FC01-370', referenciaId: 'c1', referenciaNumero: 'FFF1-3315', motivo: '07', estado: 'BORRADOR' })]} />)
    expect(within(screen.getByTestId('tabla-por-facturar')).getByTestId('facturar-orden')).toHaveAttribute('href', '/facturacion/nueva?salida=s1')
    expect(screen.getByTestId('tab-facturas')).toHaveTextContent('(1)')
    expect(screen.getByTestId('tab-notas')).toHaveTextContent('(1)')
    fireEvent.click(screen.getByTestId('tab-facturas'))
    expect(screen.getByTestId('tab-facturas')).toHaveAttribute('aria-selected', 'true')
    expect(within(screen.getByTestId('tabla-comprobantes')).getAllByTestId('comprobante-numero').map((x) => x.textContent)).toEqual(['FFF1-3315'])
    expect(screen.getByTestId('tabla-comprobantes')).toHaveTextContent('Crédito 30 d')
    expect(screen.getByTestId('comprobantes-contador')).toHaveTextContent('1 factura')
    expect(screen.getByTestId('comprobantes-total')).toHaveTextContent('S/')
    fireEvent.click(screen.getByTestId('tab-notas'))
    const notas = screen.getByTestId('tabla-comprobantes')
    expect(within(notas).getAllByTestId('comprobante-numero').map((x) => x.textContent)).toEqual(['FC01-370'])
    expect(notas).toHaveTextContent('FFF1-3315'); expect(notas).toHaveTextContent('07 · Devolución por ítem')
    fireEvent.change(screen.getByTestId('filtro-estado-comprobante'), { target: { value: 'EMITIDO' } })
    expect(screen.getByTestId('comprobantes-sin-coincidencias')).toBeInTheDocument()
  })
  it('estados vacíos con texto', () => {
    render(<ListaFacturacion porFacturar={[]} comprobantes={[]} />)
    expect(screen.getByTestId('por-facturar-vacio')).toHaveTextContent('No hay órdenes por facturar')
    fireEvent.click(screen.getByTestId('tab-facturas'))
    expect(screen.getByTestId('comprobantes-vacio')).toHaveTextContent('Todavía no hay facturas')
    fireEvent.click(screen.getByTestId('tab-notas'))
    expect(screen.getByTestId('comprobantes-vacio')).toHaveTextContent('Todavía no hay notas de crédito')
  })
})

describe('facturación — documento', () => {
  it('cabecera, ítems con lote y bonificación gratuita, y totales', () => {
    render(<DocumentoComprobante d={comp()} />)
    const doc = screen.getByTestId('documento-comprobante')
    expect(doc).toHaveTextContent('Crédito 30 días'); expect(doc).toHaveTextContent('TTT1-77'); expect(doc).toHaveTextContent('RP07')
    const filas = within(screen.getByTestId('tabla-items')).getAllByTestId('fila-item')
    expect(filas).toHaveLength(2)
    expect(filas[0]).toHaveTextContent('LT: L1 FV: 30/06/2028')
    expect(filas[1]).toHaveTextContent('bonificación (gratuita)')
    const t = screen.getByTestId('totales')
    expect(t).toHaveTextContent('Gravada'); expect(t).toHaveTextContent('Gratuita'); expect(t).toHaveTextContent('Total')
    expect(screen.getByTestId('observaciones')).toHaveTextContent('COD RP: RP07')
  })
})

describe('facturación — acciones', () => {
  it('borrador: emitir y descartar (con motivo); emitido: sin acciones', () => {
    const { unmount } = render(<AccionesComprobante c={{ id: 'c1', estado: 'BORRADOR', tipo: 'FACTURA' }} entorno="Nubefact (modo prueba)" />)
    expect(screen.getByTestId('emitir-comprobante')).toHaveTextContent('Emitir en Nubefact (modo prueba)')
    fireEvent.click(screen.getByTestId('descartar-comprobante'))
    expect(screen.getByTestId('confirmar-descarte')).toBeDisabled()
    fireEvent.change(screen.getByTestId('motivo-descarte'), { target: { value: 'Razón social equivocada' } })
    expect(screen.getByTestId('confirmar-descarte')).toBeEnabled()
    unmount()
    render(<AccionesComprobante c={{ id: 'c1', estado: 'EMITIDO', tipo: 'FACTURA' }} entorno="x" />)
    expect(screen.queryByTestId('acciones-comprobante')).toBeNull()
  })
  it('nota de crédito 07: cantidades por ítem hasta lo que queda; 06 toma todo', () => {
    render(<FormularioNotaCredito factura={comp()} devuelto={{ 1: 4 }} />)
    fireEvent.click(screen.getByTestId('abrir-nota-credito'))
    const campos = screen.getAllByTestId('cantidad-nc')
    expect(campos[0]).toHaveAttribute('max', '6')
    expect(screen.getByTestId('crear-nota-credito')).toBeDisabled()
    fireEvent.change(campos[0], { target: { value: '2' } })
    expect(screen.getByTestId('total-nc')).toHaveTextContent('S/ 111.86')
    expect(screen.getByTestId('crear-nota-credito')).toBeDisabled()
    fireEvent.change(screen.getByTestId('causa-nc'), { target: { value: 'PRODUCTO_DANADO' } })
    expect(screen.getByTestId('crear-nota-credito')).toBeEnabled()
    fireEvent.change(screen.getByTestId('sustento-nc'), { target: { value: '2 cajas rotas' } })
    expect(screen.getByTestId('sustento-vista')).toHaveTextContent('«Producto dañado o deteriorado: 2 cajas rotas»')
    fireEvent.change(screen.getByTestId('motivo-nc'), { target: { value: '06' } })
    expect(screen.queryAllByTestId('cantidad-nc')).toHaveLength(0)
    expect(screen.getByTestId('total-nc')).toHaveTextContent('S/ 335.57')
  })
  it('nota de crédito: «Otro motivo» obliga a escribirlo', () => {
    render(<FormularioNotaCredito factura={comp()} devuelto={{}} />)
    fireEvent.click(screen.getByTestId('abrir-nota-credito'))
    fireEvent.change(screen.getByTestId('motivo-nc'), { target: { value: '06' } })
    fireEvent.change(screen.getByTestId('causa-nc'), { target: { value: 'OTRO' } })
    expect(screen.getByLabelText('¿Cuál es el motivo?')).toBeRequired()
    expect(screen.getByTestId('crear-nota-credito')).toBeDisabled()
    fireEvent.change(screen.getByTestId('sustento-nc'), { target: { value: 'Cambio de sede del cliente' } })
    expect(screen.getByTestId('sustento-vista')).toHaveTextContent('«Cambio de sede del cliente»')
    expect(screen.getByTestId('crear-nota-credito')).toBeEnabled()
  })
  it('V/U: solo Facturación ve «Nuevo V/U»; cambiarlo recalcula el total y pide el porqué', () => {
    const { unmount } = render(<FormularioNotaCredito factura={comp()} devuelto={{}} />)
    fireEvent.click(screen.getByTestId('abrir-nota-credito'))
    expect(screen.queryAllByTestId('nuevo-vu')).toHaveLength(0)
    unmount()
    render(<FormularioNotaCredito factura={comp()} devuelto={{}} puedeCambiar />)
    fireEvent.click(screen.getByTestId('abrir-nota-credito'))
    expect(screen.queryByTestId('motivo-precio')).toBeNull()
    fireEvent.change(screen.getAllByTestId('cantidad-nc')[0], { target: { value: '2' } })
    fireEvent.change(screen.getAllByTestId('nuevo-vu')[0], { target: { value: '40' } })
    expect(screen.getByTestId('total-nc')).toHaveTextContent('S/ 94.40')
    expect(screen.getByTestId('motivo-precio')).toBeInTheDocument()
    expect(screen.getAllByTestId('precio-cambiado')[0]).toHaveTextContent('lista')
  })
})

// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }))
const acciones = vi.hoisted(() => ({
  buscarOrdenDevolucionAccion: vi.fn(), crearCasoDevolucionAccion: vi.fn(), decidirExcepcionAccion: vi.fn(), registrarConteoAccion: vi.fn(),
  verificarConteoAccion: vi.fn(), registrarNotaAccion: vi.fn(), cerrarBajaGuiaAccion: vi.fn(), marcarAvisoAccion: vi.fn(),
  programarRecojoAccion: vi.fn(), registrarRetiroAccion: vi.fn(), registrarHitoAccion: vi.fn(), registrarCanjeAccion: vi.fn(), crearEnlaceAccion: vi.fn(), crearIngresoDevolucionAccion: vi.fn(),
  ordenesRecientesDevolucionAccion: vi.fn(),
}))
vi.mock('@/app/acciones-devoluciones', () => acciones)

import { ListaCasos } from '@/components/devoluciones/lista-casos'
import { FormCaso } from '@/components/devoluciones/form-caso'
import { FormConteo, PanelVerificar } from '@/components/devoluciones/recepcion'
import { BandejaAvisos } from '@/components/devoluciones/avisos'
import { PistaFactura } from '@/components/devoluciones/nota'
import { FormCanje, FormHitoGreen, FormIngresoAMano, FormProgramarRecojo, GenerarEnlace } from '@/components/devoluciones/acciones-caso'
import { AvisadasPorConductor, TableroDevoluciones } from '@/components/devoluciones/tablero'
import { RegistrarDevolucion } from '@/components/devoluciones/registrar-devolucion'
import { LineaDePasos } from '@/components/devoluciones/linea-de-pasos'
import { pasosDelCaso } from '@/domain/devoluciones-flujo'
import { MOTIVOS_DE_FABRICA, PARAMETROS_DE_FABRICA, type CasoDevolucion } from '@/domain/devoluciones'
import type { OrdenOrigenDevolucion } from '@/services/repositorio-devoluciones'

afterEach(() => { cleanup(); vi.clearAllMocks() })

const caso = (extra: Partial<CasoDevolucion> = {}): CasoDevolucion => ({
  id: 'c1', numero: 'DEV-2026-00001', origen: 'RECOJO_POSTERIOR', estado: 'POR_APROBAR', ambito: 'LIMA', resolucion: 'NOTA_CREDITO', guia: 'TTT1-00000100', pedidoNumero: 'PED-100',
  cliente: { ruc: '20100000029', nombre: 'Botica San Juan' }, creadoEn: '2026-12-10T10:00:00Z', hitosGreen: [], tareas: [], eventos: [],
  lineas: [{ id: 'l1', productoCodigo: 'P-001', producto: 'Paracetamol 500 mg', lote: 'L1', despachada: 10, aDevolver: 4, motivo: 'ERROR_PEDIDO' }],
  ...extra,
})

describe('devoluciones — lista de casos', () => {
  it('busca por número, cliente, pedido y guía; sin coincidencias lo dice', () => {
    render(<ListaCasos casos={[caso(), caso({ id: 'c2', numero: 'DEV-2026-00002', guia: 'TTT1-00000200', pedidoNumero: 'PED-200', cliente: { ruc: '20600000011', nombre: 'Farmacia Norte' } })]} roles={['gestor_devoluciones']} actorId="u1" />)
    const numeros = () => within(screen.getByTestId('tabla-casos')).getAllByTestId('fila-caso').map((f) => f.textContent?.match(/DEV-\d{4}-\d{5}/)?.[0])
    expect(numeros()).toEqual(['DEV-2026-00001', 'DEV-2026-00002'])
    fireEvent.change(screen.getByTestId('buscar-casos'), { target: { value: 'Norte' } })
    expect(numeros()).toEqual(['DEV-2026-00002'])
    fireEvent.change(screen.getByTestId('buscar-casos'), { target: { value: 'PED-100' } })
    expect(numeros()).toEqual(['DEV-2026-00001'])
    fireEvent.change(screen.getByTestId('buscar-por'), { target: { value: 'GUIA' } })
    fireEvent.change(screen.getByTestId('buscar-casos'), { target: { value: 'TTT1-00000200' } })
    expect(numeros()).toEqual(['DEV-2026-00002'])
    fireEvent.change(screen.getByTestId('buscar-casos'), { target: { value: 'nada-que-ver' } })
    expect(screen.getByTestId('casos-sin-coincidencias')).toHaveTextContent('Ningún caso coincide')
  })
  it('sin casos muestra el vacío', () => {
    render(<ListaCasos casos={[]} roles={['gestor_devoluciones']} actorId="u1" />)
    expect(screen.getByTestId('casos-vacio')).toHaveTextContent('Todavía no hay casos')
  })
})

describe('devoluciones — nuevo caso y rechazo en la entrega', () => {
  const orden: OrdenOrigenDevolucion = {
    salidaId: 's1', salidaNumero: 'SAL-1', guia: 'TTT1-00000100', pedidoNumero: 'PED-100', cliente: 'Botica San Juan', ruc: '20100000029', entrega: '2026-12-13',
    lineas: [{ productoCodigo: 'P-001', producto: 'Paracetamol 500 mg', lote: 'L1', vence: '2028-06-30', cantidad: 10 }],
  }
  const elegirOrden = async () => {
    acciones.buscarOrdenDevolucionAccion.mockResolvedValue([orden])
    fireEvent.change(screen.getByTestId('buscar-orden'), { target: { value: 'TTT1-100' } })
    await act(async () => { fireEvent.click(screen.getByTestId('boton-buscar-orden')) })
    await act(async () => { fireEvent.click(await screen.findByTestId('elegir-orden')) })
  }
  it('la cantidad no pasa de lo despachado, el motivo es de lista y la matriz se ve antes de guardar', async () => {
    render(<FormCaso origen="RECHAZO_ENTREGA" motivos={[...MOTIVOS_DE_FABRICA]} parametros={PARAMETROS_DE_FABRICA} ahora="2026-12-14T10:00:00Z" />)
    await elegirOrden()
    expect(acciones.buscarOrdenDevolucionAccion).toHaveBeenCalledWith('TTT1-100')
    expect(screen.getByTestId('cantidad-linea')).toHaveAttribute('max', '10')
    const opciones = within(screen.getByTestId('motivo-linea')).getAllByRole('option').map((o) => o.textContent)
    expect(opciones).toEqual(expect.arrayContaining(['Error de despacho', 'Vencido', 'Otros']))
    fireEvent.change(screen.getByTestId('cantidad-linea'), { target: { value: '4' } })
    fireEvent.change(screen.getByTestId('motivo-linea'), { target: { value: 'ERROR_DESPACHO' } })
    expect(screen.getByTestId('resultado-matriz')).toHaveAttribute('data-resultado', 'AUTOMATICA')
    fireEvent.change(screen.getByTestId('motivo-linea'), { target: { value: 'VENCIDO' } })
    expect(screen.getByTestId('resultado-matriz')).toHaveAttribute('data-resultado', 'EXCEPCION')
    fireEvent.change(screen.getByTestId('cantidad-linea'), { target: { value: '10' } })
    expect(screen.getByTestId('aviso-rechazo-total')).toBeInTheDocument()
  })
  it('«Otros» obliga a escribir el motivo y guarda con el resultado de la base', async () => {
    acciones.crearCasoDevolucionAccion.mockResolvedValue({ ok: true, id: 'c9', numero: 'DEV-2026-00009', resultado: 'EXCEPCION', fuera72h: false, rechazoTotal: false })
    render(<FormCaso origen="RECOJO_POSTERIOR" motivos={[...MOTIVOS_DE_FABRICA]} parametros={PARAMETROS_DE_FABRICA} ahora="2026-12-14T10:00:00Z" />)
    await elegirOrden()
    fireEvent.change(screen.getByTestId('cantidad-linea'), { target: { value: '2' } })
    fireEvent.change(screen.getByTestId('motivo-linea'), { target: { value: 'OTROS' } })
    await act(async () => { fireEvent.click(screen.getByTestId('guardar-caso')) })
    expect(acciones.crearCasoDevolucionAccion).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('obliga a escribir el motivo')
    fireEvent.change(screen.getByTestId('motivo-texto-linea'), { target: { value: 'Pidió otra presentación' } })
    await act(async () => { fireEvent.click(screen.getByTestId('guardar-caso')) })
    expect(acciones.crearCasoDevolucionAccion).toHaveBeenCalledTimes(1)
    expect(acciones.crearCasoDevolucionAccion.mock.calls[0][0].lineas).toEqual([expect.objectContaining({ aDevolver: 2, motivo: 'OTROS', motivoTexto: 'Pidió otra presentación', despachada: 10 })])
    expect(await screen.findByTestId('caso-creado')).toHaveTextContent('DEV-2026-00009')
  })
})

describe('devoluciones — verificación por otra persona', () => {
  const contado = caso({ estado: 'CONTADO', conteo: { por: { id: 'u1', nombre: 'Ana' }, en: '2026-12-14T10:00:00Z' }, lineas: [{ ...caso().lineas[0], recibida: 3, estadoExterior: 'BUEN_ESTADO' }] })
  it('quien contó no ve el botón; marca la diferencia', () => {
    render(<PanelVerificar caso={contado} puedeVerificar={false} />)
    expect(screen.queryByTestId('verificar-conteo')).toBeNull()
    expect(screen.getByTestId('no-puedes-verificar')).toHaveTextContent('lo verifica otra persona')
    expect(screen.getByTestId('hay-diferencias')).toHaveTextContent('una diferencia')
  })
  it('otra persona verifica y se avisa a Facturación', async () => {
    acciones.verificarConteoAccion.mockResolvedValue({ ok: true })
    render(<PanelVerificar caso={contado} puedeVerificar />)
    await act(async () => { fireEvent.click(screen.getByTestId('verificar-conteo')) })
    expect(acciones.verificarConteoAccion).toHaveBeenCalledWith('c1')
    expect(await screen.findByRole('status')).toHaveTextContent('Le llegó el aviso a Facturación')
  })
})

describe('devoluciones — bandeja de avisos', () => {
  const avisos = [
    { id: 'a1', casoId: 'c1', casoNumero: 'DEV-2026-00001', tipo: 'CONTEO_VERIFICADO' as const, destino: 'facturacion' as const, mensaje: 'Conteo verificado: esperado 5, recibido 4.', creadoEn: '2026-12-14T10:00:00Z', leido: false },
    { id: 'a2', casoId: 'c1', casoNumero: 'DEV-2026-00001', tipo: 'CASO_NUEVO' as const, destino: 'facturacion' as const, mensaje: 'Caso nuevo.', creadoEn: '2026-12-13T10:00:00Z', leido: true },
  ]
  it('copia el mensaje (sin correo ni WhatsApp), marca leído y muestra los leídos a pedido', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    acciones.marcarAvisoAccion.mockResolvedValue({ ok: true })
    render(<BandejaAvisos avisos={avisos} />)
    expect(screen.getByTestId('avisos-nuevos')).toHaveTextContent('1 aviso nuevo')
    expect(screen.getAllByTestId('aviso')).toHaveLength(1)
    await act(async () => { fireEvent.click(screen.getByTestId('copiar-mensaje')) })
    expect(writeText).toHaveBeenCalledWith('Conteo verificado: esperado 5, recibido 4.')
    expect(screen.getByTestId('copiar-mensaje')).toHaveTextContent('Copiado')
    await act(async () => { fireEvent.click(screen.getByTestId('marcar-leido')) })
    await waitFor(() => expect(acciones.marcarAvisoAccion).toHaveBeenCalledWith('a1'))
    fireEvent.click(screen.getByTestId('ver-leidos'))
    expect(screen.getAllByTestId('aviso')).toHaveLength(2)
  })
  it('sin avisos, el vacío', () => {
    render(<BandejaAvisos avisos={[]} />)
    expect(screen.getByTestId('avisos-vacio')).toHaveTextContent('Todavía no hay avisos')
  })
})

describe('devoluciones — pista de la factura (regla de Mariela)', () => {
  it('con guía no sugiere: la factura sale de la guía', () => {
    render(<PistaFactura caso={caso()} candidatas={[]} hoy="2026-12-14" />)
    expect(screen.getByTestId('factura-de-la-guia')).toHaveTextContent('TTT1-00000100')
  })
  it('sin guía ordena del año → con saldo → saldo que cubre, y si faltan datos lo dice como pista', () => {
    const candidatas = [
      { numero: 'F001-1', fecha: '2025-01-10', clienteRuc: '20100000029', saldo: 500, productos: [{ codigo: 'P-001', pendiente: 10 }] },
      { numero: 'F001-2', fecha: '2026-11-10', clienteRuc: '20100000029', saldo: 50, productos: [{ codigo: 'P-001', pendiente: 10 }] },
      { numero: 'F001-3', fecha: '2026-10-10', clienteRuc: '20100000029', saldo: 300, productos: [{ codigo: 'P-001', pendiente: 10 }] },
      { numero: 'F001-4', fecha: '2026-09-10', clienteRuc: '20100000029', saldo: null, productos: null },
    ]
    render(<PistaFactura caso={caso({ guia: undefined })} candidatas={candidatas} hoy="2026-12-14" />)
    fireEvent.change(screen.getByTestId('monto-nota'), { target: { value: '100' } })
    const filas = screen.getAllByTestId('pista-factura-fila').map((f) => f.textContent?.match(/F001-\d/)?.[0])
    expect(filas[0]).toBe('F001-3')
    expect(filas.indexOf('F001-1')).toBeGreaterThan(filas.indexOf('F001-2'))
    expect(screen.getAllByTestId('pista-factura-fila')[0]).toHaveTextContent('Sugerida')
    expect(screen.getByTestId('pista-faltan-datos')).toHaveTextContent('tómalo solo como pista')
  })
})

describe('devoluciones — fase B en la ficha', () => {
  it('programar el recojo llama a la acción con la fecha', async () => {
    acciones.programarRecojoAccion.mockResolvedValue({ ok: true })
    render(<FormProgramarRecojo casoId="c1" hoy="2026-12-14" />)
    fireEvent.change(screen.getByTestId('fecha-recojo'), { target: { value: '2026-12-16' } })
    await act(async () => { fireEvent.click(screen.getByTestId('programar-recojo')) })
    expect(acciones.programarRecojoAccion).toHaveBeenCalledWith('c1', '2026-12-16')
    expect(await screen.findByRole('status')).toHaveTextContent('Recojo programado')
  })
  it('el hito de Green que toca, con ticket; el error de la base se muestra', async () => {
    acciones.registrarHitoAccion.mockResolvedValue({ ok: false, mensaje: 'La fecha del hito no puede ser futura' })
    render(<FormHitoGreen caso={{ id: 'c1', hitosGreen: [{ hito: 'SOLICITUD', fecha: '2026-12-10', ticket: 'G-1' }] }} hoy="2026-12-14" />)
    expect(screen.getByTestId('form-hito-green')).toHaveAttribute('data-hito', 'RECOJO')
    expect(screen.getByTestId('registrar-hito')).toBeDisabled()
    fireEvent.change(screen.getByTestId('ticket-hito'), { target: { value: 'G-2' } })
    await act(async () => { fireEvent.click(screen.getByTestId('registrar-hito')) })
    expect(acciones.registrarHitoAccion).toHaveBeenCalledWith('c1', 'RECOJO', '2026-12-14', 'G-2')
    expect(await screen.findByRole('alert')).toHaveTextContent('no puede ser futura')
  })
  it('el canje pide lo recogido, lo entregado y el documento', async () => {
    acciones.registrarCanjeAccion.mockResolvedValue({ ok: true })
    render(<FormCanje casoId="c1" />)
    expect(screen.getByTestId('registrar-canje')).toBeDisabled()
    fireEvent.change(screen.getByTestId('canje-recogido'), { target: { value: 'Paracetamol L1' } })
    fireEvent.change(screen.getByTestId('canje-entregado'), { target: { value: 'Paracetamol L9' } })
    fireEvent.change(screen.getByTestId('canje-documento'), { target: { value: 'TTT1-1' } })
    await act(async () => { fireEvent.click(screen.getByTestId('registrar-canje')) })
    expect(acciones.registrarCanjeAccion).toHaveBeenCalledWith('c1', { recogido: 'Paracetamol L1', entregado: 'Paracetamol L9', documento: 'TTT1-1' })
  })
  it('genera el enlace y lo muestra con el mensaje para copiar (vence y correo de devoluciones)', async () => {
    acciones.crearEnlaceAccion.mockResolvedValue({ ok: true, token: 'tok123', venceEn: '2026-12-21T10:00:00Z' })
    render(<GenerarEnlace caso={{ id: 'c1', numero: 'DEV-2026-00001', cliente: { ruc: '20100000029', nombre: 'Botica San Juan' }, enlace: null }} correo="devoluciones@logisalud.com" />)
    await act(async () => { fireEvent.click(screen.getByTestId('boton-generar-enlace')) })
    expect((screen.getByTestId('enlace-generado') as HTMLInputElement).value).toMatch(/\/devolucion\/tok123$/)
    expect(screen.getByTestId('copiar-enlace')).toHaveTextContent('Copiar enlace')
    expect(screen.getByTestId('mensaje-enlace')).toHaveTextContent('vence el 2026-12-21')
    expect(screen.getByTestId('mensaje-enlace')).toHaveTextContent('devoluciones@logisalud.com')
  })
  it('en la lista marca la nota demorada', () => {
    const verificado = caso({ estado: 'VERIFICADO', verificacion: { por: { nombre: 'X' }, en: '2026-12-01T10:00:00Z' } })
    render(<ListaCasos casos={[verificado]} roles={['gestor_devoluciones']} actorId="u1" hoy="2026-12-14" diasAlertaNc={2} />)
    expect(screen.getAllByTestId('chip-nota-demorada').length).toBeGreaterThan(0)
  })

  it('conteo: «=» pone lo esperado, avisa la diferencia, el estado exterior es de un toque y cuenta las líneas listas', async () => {
    acciones.registrarConteoAccion.mockResolvedValue({ ok: true })
    const c = caso({ estado: 'APROBADO', lineas: [
      { id: 'l1', productoCodigo: 'P-001', producto: 'Paracetamol 500 mg', lote: 'L1', despachada: 10, aDevolver: 4, motivo: 'ERROR_PEDIDO' },
      { id: 'l2', productoCodigo: 'P-002', producto: 'Ibuprofeno 400 mg', lote: 'L2', despachada: 5, aDevolver: 2, motivo: 'ERROR_PEDIDO' },
    ] })
    render(<FormConteo caso={c} />)
    expect(screen.getByTestId('progreso-conteo')).toHaveTextContent('0 de 2 líneas listas')
    const [l1, l2] = screen.getAllByTestId('linea-conteo')
    fireEvent.click(within(l1).getByTestId('llego-completo'))
    expect(within(l1).getByTestId('cantidad-recibida')).toHaveValue(4)
    expect(within(l1).getByTestId('diferencia-linea')).toHaveTextContent('Coincide con lo esperado')
    fireEvent.click(within(l1).getByLabelText(/Buen estado/))
    expect(within(l1).getByLabelText(/Buen estado/)).toBeChecked()
    fireEvent.change(within(l2).getByTestId('cantidad-recibida'), { target: { value: '1' } })
    expect(within(l2).getByTestId('diferencia-linea')).toHaveTextContent('Faltan 1')
    fireEvent.click(within(l2).getByLabelText(/Empaque dañado/))
    expect(screen.getByTestId('progreso-conteo')).toHaveTextContent('2 de 2 líneas listas')
    fireEvent.click(screen.getByTestId('guardar-conteo'))
    await waitFor(() => expect(acciones.registrarConteoAccion).toHaveBeenCalledWith('c1', [
      { lineaId: 'l1', recibida: 4, estadoExterior: 'BUEN_ESTADO' }, { lineaId: 'l2', recibida: 1, estadoExterior: 'EMPAQUE_DANADO' },
    ]))
  })
})

describe('devoluciones en un solo módulo (0092)', () => {
  const orden: OrdenOrigenDevolucion = {
    salidaId: 's1', salidaNumero: 'OS-2026-0001', guia: 'TTT1-100', pedidoNumero: 'PED-1', cliente: 'Botica San Juan', ruc: '20100000029', entrega: null,
    lineas: [{ productoCodigo: 'P-001', producto: 'Paracetamol 500 mg', lote: 'L1', vence: '2028-06-30', cantidad: 10 }],
  }
  it('el tablero ordena por etapa, cuenta por chip y dice qué sigue en cada caso', () => {
    render(<TableroDevoluciones roles={['facturacion']} actorId="u1" casos={[
      caso({ id: 'a', numero: 'DEV-2026-00001', origen: 'RECHAZO_ENTREGA', estado: 'APROBADO', solicitudId: 's', solicitudNumero: 'SI-2026-0001', solicitudEstado: 'ENVIADA' }),
      caso({ id: 'b', numero: 'DEV-2026-00002', estado: 'VERIFICADO' }),
    ]} />)
    const filas = screen.getAllByTestId('fila-devolucion')
    expect(filas.map((f) => f.getAttribute('data-caso'))).toEqual(['DEV-2026-00002', 'DEV-2026-00001'])
    expect(within(filas[0]).getByTestId('etapa-caso')).toHaveTextContent('Nota por emitir')
    expect(within(filas[0]).getByTestId('que-sigue')).toHaveTextContent('Te toca: Emitir la nota de crédito')
    expect(within(filas[1]).getByTestId('que-sigue')).toHaveTextContent('Autorizar la solicitud · Sandra')
    expect(screen.getByTestId('filtro-POR_LLEGAR')).toHaveTextContent('1')
    fireEvent.click(screen.getByTestId('filtro-POR_APROBAR'))
    expect(screen.getByTestId('sin-devoluciones-filtro')).toHaveTextContent('Nada en esta etapa')
  })
  it('lo avisado por el conductor se registra con un toque (tipo, razón y orden precargados)', () => {
    render(<AvisadasPorConductor puedeRegistrar avisadas={[{ paradaId: 'p1', evento: 'NO_ENTREGADO', motivo: 'Local cerrado', hora: '2026-12-18T15:00:00Z', ruta: 'R-1', salidaId: 's1', salidaNumero: 'OS-2026-0001', cliente: 'Botica San Juan' }]} />)
    expect(screen.getByTestId('avisada')).toHaveTextContent('No se pudo entregar: Local cerrado')
    expect(screen.getByTestId('registrar-avisada').getAttribute('href')).toBe('/devoluciones/nuevo?tipo=CAMION&razon=NO_ENTREGADO&salida=s1&q=OS-2026-0001')
  })
  it('«No se pudo entregar»: vuelve todo con ese motivo y se puede marcar «lo quiere otro día»', async () => {
    acciones.buscarOrdenDevolucionAccion.mockResolvedValue([orden])
    acciones.crearCasoDevolucionAccion.mockResolvedValue({ ok: true, id: 'c9', numero: 'DEV-2026-00009', resultado: 'AUTOMATICA', fuera72h: false, rechazoTotal: true })
    await act(async () => { render(<RegistrarDevolucion motivos={[...MOTIVOS_DE_FABRICA]} parametros={PARAMETROS_DE_FABRICA} ahora="2026-12-18T10:00:00Z" inicial={{ tipo: 'CAMION', razon: 'NO_ENTREGADO', q: 'OS-2026-0001', salida: 's1' }} />) })
    expect(await screen.findByTestId('orden-elegida')).toHaveTextContent('OS-2026-0001')
    expect(screen.getByTestId('cantidad-linea')).toHaveValue(10)
    expect(screen.getByTestId('motivo-linea')).toHaveValue('NO_ENTREGADO')
    expect(screen.getByTestId('motivo-linea')).toBeDisabled()
    expect(screen.queryByTestId('resolucion-CANJE')).toBeNull()
    fireEvent.click(screen.getByTestId('reprogramar'))
    await act(async () => { fireEvent.click(screen.getByTestId('guardar-caso')) })
    expect(acciones.crearCasoDevolucionAccion.mock.calls[0][0]).toMatchObject({ origen: 'RECHAZO_ENTREGA', resolucion: 'NOTA_CREDITO', reprogramar: true, lineas: [expect.objectContaining({ aDevolver: 10, motivo: 'NO_ENTREGADO' })] })
    expect(await screen.findByTestId('caso-creado')).toHaveTextContent('solicitud de ingreso')
  })
  it('paso 2: las últimas órdenes que salieron se eligen con un toque; sin ninguna, lo dice; si falla, se busca', async () => {
    const reciente: OrdenOrigenDevolucion = {
      salidaId: 's9', salidaNumero: 'OS-2026-0009', guia: 'TTT1-00000109', pedidoNumero: 'PED-109', cliente: 'Botica Los Olivos', ruc: '20100000037', entrega: '2026-12-19',
      lineas: [{ productoCodigo: 'P-002', producto: 'Ibuprofeno 400 mg', lote: 'L9', vence: '2028-01-31', cantidad: 6 }],
    }
    acciones.ordenesRecientesDevolucionAccion.mockResolvedValue([reciente])
    await act(async () => { render(<FormCaso origen="RECOJO_POSTERIOR" motivos={[...MOTIVOS_DE_FABRICA]} parametros={PARAMETROS_DE_FABRICA} ahora="2026-12-20T10:00:00Z" numerar={2} />) })
    const lista = await screen.findByTestId('lista-recientes')
    expect(lista).toHaveTextContent('TTT1-00000109')
    expect(lista).toHaveTextContent('Botica Los Olivos')
    await act(async () => { fireEvent.click(screen.getByTestId('elegir-reciente')) })
    expect(screen.getByTestId('orden-elegida')).toHaveTextContent('TTT1-00000109')
    expect(screen.queryByTestId('ordenes-recientes')).not.toBeInTheDocument()
    expect(screen.getAllByTestId('linea-caso')).toHaveLength(1)
    cleanup()

    acciones.ordenesRecientesDevolucionAccion.mockResolvedValue([])
    await act(async () => { render(<FormCaso origen="RECOJO_POSTERIOR" motivos={[...MOTIVOS_DE_FABRICA]} parametros={PARAMETROS_DE_FABRICA} ahora="2026-12-20T10:00:00Z" numerar={2} />) })
    expect(await screen.findByTestId('recientes-vacio')).toHaveTextContent('Búscala por guía')
    cleanup()

    acciones.ordenesRecientesDevolucionAccion.mockRejectedValue(new Error('caída'))
    await act(async () => { render(<FormCaso origen="RECOJO_POSTERIOR" motivos={[...MOTIVOS_DE_FABRICA]} parametros={PARAMETROS_DE_FABRICA} ahora="2026-12-20T10:00:00Z" numerar={2} />) })
    expect(await screen.findByTestId('recientes-error')).toHaveTextContent('No pudimos traer')
  })

  it('«Cambio mano a mano» no pide resolución ni dice «canje»', () => {
    render(<RegistrarDevolucion motivos={[...MOTIVOS_DE_FABRICA]} parametros={PARAMETROS_DE_FABRICA} ahora="2026-12-18T10:00:00Z" />)
    expect(screen.queryByTestId('form-caso')).toBeNull()
    fireEvent.click(within(screen.getByTestId('tipo-CAMBIO')).getByRole('radio'))
    expect(screen.getByTestId('registrar-devolucion')).toHaveTextContent('No lleva nota de crédito')
    expect(screen.getByTestId('registrar-devolucion').textContent).not.toMatch(/canje/i)
  })
  it('sin factura, se escribe y se crea la solicitud de ingreso', async () => {
    acciones.crearIngresoDevolucionAccion.mockResolvedValue({ ok: true, id: 'sol1' })
    render(<FormIngresoAMano casoId="c1" motivo="Falta la factura o boleta de origen" />)
    fireEvent.click(screen.getByTestId('doc-BOLETA'))
    fireEvent.change(screen.getByTestId('doc-numero'), { target: { value: 'b001-45' } })
    await act(async () => { fireEvent.click(screen.getByTestId('crear-ingreso')) })
    expect(acciones.crearIngresoDevolucionAccion).toHaveBeenCalledWith('c1', 'BOLETA', 'b001-45')
    expect(await screen.findByRole('status')).toHaveTextContent('se creó la solicitud de ingreso')
  })
  it('la línea de pasos marca con texto lo hecho y lo de ahora', () => {
    render(<LineaDePasos pasos={pasosDelCaso(caso({ estado: 'APROBADO', solicitudId: 's', solicitudEstado: 'EN_RECEPCION' }))} />)
    const ahora = screen.getAllByTestId('paso').find((p) => p.getAttribute('aria-current') === 'step')
    expect(ahora).toHaveTextContent('Conteo')
    expect(ahora).toHaveTextContent('(ahora)')
  })
})

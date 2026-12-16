// DEV-01 (fases A y B) en la demo, con aserciones (sin capturas): rechazo en la entrega aprobado por la matriz, excepción aprobada por Natalia con el recojo en
// Lima, conteo verificado por otra persona con aviso a Arlette, enlace de provincia en el teléfono y baja de guía de un rechazo total.
// Usa las órdenes de ejemplo de devoluciones (TTT1-0009000x, siempre presentes en la demo). 1440x900 para todo salvo el enlace de provincia (390x844).
import { expect, test, type Page } from '@playwright/test'
import { entrarComo, sinDesborde } from './ayudas'

test.describe.configure({ mode: 'serial' })

const ESCRITORIO = 'desktop-1440x900'
const TELEFONO = 'telefono-390x844'

/** Busca la orden de ejemplo y llena la primera línea; devuelve la dirección de la ficha del caso creado. */
async function abrirCaso(page: Page, ruta: '/wms/devoluciones/rechazo' | '/wms/devoluciones/nuevo', guia: string, cantidad: string, motivo: string, resultado: 'AUTOMATICA' | 'EXCEPCION') {
  await page.goto(ruta)
  await page.getByTestId('buscar-orden').fill(guia)
  await page.getByTestId('boton-buscar-orden').click()
  await page.getByTestId('elegir-orden').first().click()
  await expect(page.getByTestId('orden-elegida')).toContainText(guia)
  await page.getByTestId('cantidad-linea').first().fill(cantidad)
  await page.getByTestId('motivo-linea').first().selectOption(motivo)
  await expect(page.getByTestId('resultado-matriz')).toHaveAttribute('data-resultado', resultado)
  await page.getByTestId('guardar-caso').click()
  await expect(page.getByTestId('caso-creado')).toBeVisible()
  const href = await page.getByTestId('ver-caso-creado').getAttribute('href')
  const numero = (await page.getByTestId('caso-creado').textContent())?.match(/DEV-\d{4}-\d{5}/)?.[0] ?? ''
  return { url: href!, numero }
}

test.describe('devoluciones DEV-01', () => {
  test('1. rechazo en la entrega: formato prellenado y la matriz lo aprueba sola', async ({ page }, info) => {
    test.skip(info.project.name !== ESCRITORIO, 'solo en 1440x900')
    await entrarComo(page, 'gestor_devoluciones')
    await page.goto('/wms/devoluciones/rechazo')
    await page.getByTestId('buscar-orden').fill('TTT1-00090001')
    await page.getByTestId('boton-buscar-orden').click()
    await page.getByTestId('elegir-orden').first().click()
    const pdf = page.getByTestId('pdf-formato-prellenado')
    await expect(pdf).toBeVisible()
    const resp = await page.request.get((await pdf.getAttribute('href'))!)
    expect(resp.status()).toBe(200)
    expect(resp.headers()['content-type']).toContain('application/pdf')

    const c = await abrirCaso(page, '/wms/devoluciones/rechazo', 'TTT1-00090001', '2', 'ERROR_DESPACHO', 'AUTOMATICA')
    await expect(page.getByTestId('caso-creado')).toContainText('aprobó sola')
    await page.goto(c.url)
    await expect(page.getByTestId('caso-titulo')).toHaveText(c.numero)
    await expect(page.getByTestId('estado-caso')).toHaveAttribute('data-estado', 'APROBADO')
    await expect(page.getByTestId('paso-siguiente')).toHaveAttribute('data-accion', 'CONTAR')
    const formato = await page.request.get((await page.getByTestId('pdf-formato').getAttribute('href'))!)
    expect(formato.headers()['content-type']).toContain('application/pdf')
    await sinDesborde(page)
  })

  test('2. excepción «Fuera de 72 h» aprobada por Natalia; luego el recojo en Lima: programar y registrar el retiro', async ({ page }, info) => {
    test.skip(info.project.name !== ESCRITORIO, 'solo en 1440x900')
    await entrarComo(page, 'gestor_devoluciones')
    const c = await abrirCaso(page, '/wms/devoluciones/nuevo', 'TTT1-00090002', '3', 'ERROR_PEDIDO', 'EXCEPCION')
    await expect(page.getByTestId('caso-creado')).toContainText('Natalia')

    await entrarComo(page, 'aprobador_devoluciones')
    await page.goto('/wms/devoluciones/avisos')
    await expect(page.getByTestId('aviso-mensaje').filter({ hasText: c.numero })).toContainText('espera tu aprobación')
    await page.goto(c.url)
    await expect(page.getByTestId('paso-siguiente')).toHaveAttribute('data-accion', 'APROBAR')
    await page.getByTestId('aprobar-excepcion').click()
    await expect(page.getByTestId('estado-caso')).toHaveAttribute('data-estado', 'APROBADO')

    await entrarComo(page, 'gestor_devoluciones')
    await page.goto(c.url)
    await expect(page.getByTestId('paso-siguiente')).toHaveAttribute('data-accion', 'PROGRAMAR_RECOJO')
    await page.getByTestId('programar-recojo').click()
    await expect(page.getByTestId('paso-siguiente')).toHaveAttribute('data-accion', 'REGISTRAR_RETIRO')
    await page.getByTestId('registrar-retiro').click()
    await expect(page.getByTestId('paso-siguiente')).toHaveAttribute('data-accion', 'CONTAR')
    await expect(page.getByTestId('recojo-del-caso')).toContainText('Retirado')
  })

  test('3. conteo verificado por otra persona: le llega el aviso a Arlette', async ({ page }, info) => {
    test.skip(info.project.name !== ESCRITORIO, 'solo en 1440x900')
    await entrarComo(page, 'gestor_devoluciones')
    const c = await abrirCaso(page, '/wms/devoluciones/rechazo', 'TTT1-00090001', '1', 'ERROR_DESPACHO', 'AUTOMATICA')
    const id = c.url.split('/').pop()
    await page.goto(`/wms/devoluciones/recepcion?caso=${id}`)
    await page.getByTestId('cantidad-recibida').first().fill('1')
    await page.getByTestId('estado-exterior').first().getByTestId('exterior-BUEN_ESTADO').click()
    await page.getByTestId('guardar-conteo').click()
    await expect(page.getByTestId('panel-verificar')).toBeVisible()
    await expect(page.getByTestId('no-puedes-verificar')).toBeVisible()

    await entrarComo(page, 'auxiliar')
    await page.goto(`/wms/devoluciones/recepcion?caso=${id}`)
    await page.getByTestId('verificar-conteo').click()
    await expect(page.getByRole('status').filter({ hasText: 'Facturación' })).toBeVisible()

    await entrarComo(page, 'facturacion')
    await page.goto('/wms/devoluciones/avisos')
    const aviso = page.getByTestId('aviso').filter({ hasText: c.numero })
    await expect(aviso).toHaveCount(1)
    await expect(aviso.getByTestId('aviso-mensaje')).toContainText('conteo verificado')
  })

  test('4. provincia en el teléfono: el cliente llena el enlace con su RUC y la matriz lo aprueba', async ({ page }, info) => {
    test.skip(info.project.name !== TELEFONO, 'solo en 390x844')
    await entrarComo(page, 'gestor_devoluciones')
    await page.goto('/wms/devoluciones/nuevo')
    await page.getByTestId('buscar-orden').fill('TTT1-00090001')
    await page.getByTestId('boton-buscar-orden').click()
    await page.getByTestId('elegir-orden').first().click()
    await page.getByTestId('ambito-PROVINCIA').check()
    await expect(page.getByTestId('esperar-cliente')).toBeChecked()
    await expect(page.getByTestId('lo-llena-el-cliente')).toBeVisible()
    await page.getByTestId('guardar-caso').click()
    await expect(page.getByTestId('caso-creado')).toContainText('Espera al cliente')
    const numero = (await page.getByTestId('caso-creado').textContent())?.match(/DEV-\d{4}-\d{5}/)?.[0] ?? ''
    const ficha = (await page.getByTestId('ver-caso-creado').getAttribute('href'))!
    await page.goto(ficha)
    await expect(page.getByTestId('paso-siguiente')).toHaveAttribute('data-accion', 'COPIAR_ENLACE')
    await page.getByTestId('boton-generar-enlace').click()
    const enlace = await page.getByTestId('enlace-generado').inputValue()
    expect(enlace).toMatch(/\/wms\/devolucion\/[0-9a-f]{20,}$/)
    await expect(page.getByTestId('copiar-enlace')).toHaveText(/Copiar enlace/)
    await expect(page.getByTestId('mensaje-enlace')).toContainText('devoluciones@logisalud.com')
    await sinDesborde(page)

    // el cliente, sin sesión
    await page.context().clearCookies()
    await page.goto(new URL(enlace).pathname)
    await expect(page.getByTestId('marco-publico')).toBeVisible()
    await page.getByTestId('ruc-devolucion').fill('20999999999')
    await page.getByTestId('abrir-devolucion').click()
    await expect(page.getByTestId('devolucion-enlace-invalido')).toBeVisible()
    await page.getByTestId('ruc-devolucion').fill('20100000029')
    await page.getByTestId('abrir-devolucion').click()
    await expect(page.getByTestId('devolucion-formulario')).toContainText(numero)
    await page.getByTestId('cantidad-cliente').first().fill('2')
    await expect(page.getByTestId('lote-cliente').first()).toHaveValue('LEJ-001')
    await page.getByTestId('motivo-cliente').first().selectOption('ERROR_PEDIDO')
    await page.getByTestId('contacto-nombre-cliente').fill('Rosa Quispe')
    await page.getByTestId('contacto-celular-cliente').fill('987654321')
    await page.getByTestId('recojo-direccion').fill('Jr. Lima 123')
    await page.getByTestId('recojo-distrito').fill('Tarapoto')
    await page.getByTestId('recojo-provincia').fill('San Martín')
    await page.getByTestId('enviar-devolucion').click()
    await expect(page.getByTestId('devolucion-invalida')).toContainText('Acepta las condiciones')
    await page.getByTestId('acepta-condiciones').check()
    await page.getByTestId('enviar-devolucion').click()
    await expect(page.getByTestId('devolucion-enviada')).toContainText(numero)
    await expect(page.getByTestId('devolucion-enviada')).toContainText('devoluciones@logisalud.com')
    await sinDesborde(page)

    // de vuelta en el WMS: aprobado y a la espera de Green
    await entrarComo(page, 'gestor_devoluciones')
    await page.goto(ficha)
    await expect(page.getByTestId('estado-caso')).toHaveAttribute('data-estado', 'APROBADO')
    await expect(page.getByTestId('paso-siguiente')).toHaveAttribute('data-accion', 'HITO_GREEN')
    await expect(page.getByTestId('contacto-del-caso')).toContainText('Rosa Quispe')
    await page.getByTestId('ticket-hito').fill('G-0001')
    await page.getByTestId('registrar-hito').click()
    await expect(page.getByTestId('hito-green').first()).toHaveAttribute('data-hecho', 'si')
    await expect(page.getByTestId('form-hito-green')).toHaveAttribute('data-hito', 'RECOJO')
    await sinDesborde(page)
  })

  test('5. rechazo total: queda la tarea de baja de guía y un gestor la registra', async ({ page }, info) => {
    test.skip(info.project.name !== ESCRITORIO, 'solo en 1440x900')
    await entrarComo(page, 'gestor_devoluciones')
    await page.goto('/wms/devoluciones/rechazo')
    await page.getByTestId('buscar-orden').fill('TTT1-00090003')
    await page.getByTestId('boton-buscar-orden').click()
    await page.getByTestId('elegir-orden').first().click()
    await page.getByTestId('cantidad-linea').first().fill('4')
    await page.getByTestId('motivo-linea').first().selectOption('DETERIORADO')
    await expect(page.getByTestId('aviso-rechazo-total')).toContainText('TTT1-00090003')
    await page.getByTestId('guardar-caso').click()
    await expect(page.getByTestId('caso-creado')).toContainText('Dar de baja la guía')
    await page.goto((await page.getByTestId('ver-caso-creado').getAttribute('href'))!)
    await expect(page.getByTestId('paso-siguiente')).toHaveAttribute('data-accion', 'BAJA_GUIA')
    await page.getByTestId('registrar-baja-guia').click()
    await expect(page.getByTestId('baja-registrada')).toContainText('TTT1-00090003')
    await expect(page.getByTestId('paso-siguiente')).toHaveAttribute('data-accion', 'CONTAR')
  })
})

// Maestro de transportistas de proveedores (0072) y las listas de actas del menú Entradas. Corre al final de la suite (en serie, sobre la demo):
// usa la OC-DEMO-0007 (Distribuidora Andina), que ninguna otra prueba recibe, y crea su propia empresa de transporte.
import { expect, test, type Page } from '@playwright/test'
import { entrarComo, esTelefono, sinDesborde } from './ayudas'

test.describe.configure({ mode: 'serial' })

const EMPRESA = 'Transportes Prueba E2E S.A.C.'
const visibles = (page: Page, testid: string) => page.getByTestId(testid).filter({ visible: true })

async function firmarEnPantalla(page: Page) {
  const lienzo = page.getByTestId('lienzo-firma')
  await lienzo.scrollIntoViewIfNeeded()
  const caja = (await lienzo.boundingBox())!
  await page.mouse.move(caja.x + 20, caja.y + 40)
  await page.mouse.down()
  await page.mouse.move(caja.x + 90, caja.y + 100, { steps: 6 })
  await page.mouse.move(caja.x + 150, caja.y + 50, { steps: 6 })
  await page.mouse.up()
  await page.getByTestId('firma-lista').click()
}

async function pdfOk(page: Page, href: string | null) {
  expect(href).toBeTruthy()
  const r = await page.request.get(href!)
  expect(r.status()).toBe(200)
  expect(r.headers()['content-type']).toContain('application/pdf')
}

test.describe('maestro de transportistas de proveedores', () => {
  test('el Jefe de Transporte crea la empresa, su vehículo y su conductor, y la asocia al proveedor', async ({ page }) => {
    await entrarComo(page, 'jefe_transporte')
    await page.goto('/wms/transportistas')
    await expect(page.getByRole('heading', { name: 'Transportistas de proveedores' })).toBeVisible()
    await expect(page.getByTestId('empresa-razon').filter({ hasText: 'Transportes Rápidos del Sur S.A.C.' })).toBeVisible()   // la sembrada
    await page.getByTestId('nueva-empresa').click()
    await page.locator('#nueva-razon').fill(EMPRESA)
    await page.locator('#nueva-ruc').fill('123')
    await page.getByTestId('guardar-empresa').click()
    await expect(page.getByText('El RUC tiene 11 dígitos.')).toBeVisible()
    await page.locator('#nueva-ruc').fill('20555555555')
    await page.getByTestId('guardar-empresa').click()
    const card = page.getByTestId('empresa-transportista').filter({ hasText: EMPRESA })
    await expect(card).toBeVisible()
    await card.getByLabel('Placa', { exact: true }).fill('trp-101')
    await card.getByLabel('Marca', { exact: true }).fill('Isuzu')
    await card.getByTestId('agregar-vehiculo-maestro').click()
    await expect(card.getByTestId('lista-vehiculos')).toContainText('TRP-101')
    await card.getByLabel('Nombre del conductor').fill('Juan Pérez')
    await card.getByLabel('DNI', { exact: true }).fill('12345678')
    await card.getByLabel('Licencia', { exact: true }).fill('q12345678')
    await card.getByTestId('agregar-conductor-maestro').click()
    await expect(card.getByTestId('lista-conductores')).toContainText('Juan Pérez · DNI 12345678 · licencia Q12345678')
    await card.getByTestId('sel-proveedor-asociar').selectOption({ label: 'Distribuidora Andina S.A.C. · 20100000001' })
    await card.getByTestId('asociar-proveedor').click()
    await expect(card.getByTestId('lista-proveedores')).toContainText('Distribuidora Andina S.A.C.')
    await sinDesborde(page)
  })

  test('Dirección Técnica ve el maestro sin editarlo', async ({ page }) => {
    await entrarComo(page, 'direccion_tecnica')
    await page.goto('/wms/transportistas')
    await expect(page.getByText('Lo llena el Jefe de Transporte')).toBeVisible()
    await expect(page.getByTestId('nueva-empresa')).toHaveCount(0)
    await expect(page.getByTestId('agregar-vehiculo-maestro')).toHaveCount(0)
  })

  test('en el acta se elige del maestro y se autocompletan nombre, DNI y placa; un conductor nuevo se agrega ahí mismo', async ({ page }) => {
    await entrarComo(page, 'jefe_almacen')
    await page.goto('/wms/entradas')
    await page.getByRole('link', { name: /OC-DEMO-0007/ }).filter({ visible: true }).first().click()
    await expect(page.getByTestId('titulo-solicitud')).toBeVisible()
    await page.getByLabel(/Temperatura/).fill('20')
    await page.getByLabel('Placa del vehículo').fill('TRP-101')
    await page.getByTestId('guardar-datos').click()
    await expect(page.getByText('Datos de la recepción guardados.')).toBeVisible()
    await page.getByTestId('generar-acta').click()
    await expect(page.getByTestId('numero-acta')).toHaveText(/^I-\d{6}-\d{4}$/)
    await page.getByTestId('abrir-transportista').click()
    // La empresa recién creada atiende a Distribuidora Andina: aparece en el grupo del proveedor
    await expect(page.getByTestId('sel-empresa').locator('optgroup[label="Atienden a Distribuidora Andina S.A.C."] option', { hasText: EMPRESA })).toHaveCount(1)
    await page.getByTestId('sel-empresa').selectOption({ label: EMPRESA })
    await expect(page.locator('#t-nombre')).toHaveValue('Juan Pérez')
    await expect(page.locator('#t-dni')).toHaveValue('12345678')
    await expect(page.locator('#t-placa')).toHaveValue('TRP-101')
    // Llegó otro conductor: se agrega aquí mismo y queda elegido
    await page.getByTestId('agregar-conductor').click()
    await page.locator('#nt-nombre').fill('Rosa Díaz')
    await page.locator('#nt-dni').fill('87654321')
    await page.getByTestId('guardar-nuevo').click()
    await expect(page.locator('#t-nombre')).toHaveValue('Rosa Díaz')
    await expect(page.locator('#t-dni')).toHaveValue('87654321')
    await expect(page.getByTestId('sel-conductor')).toHaveValue(/.+/)
    await firmarEnPantalla(page)
    await page.getByTestId('firmar-transportista').click()
    await expect(page.getByTestId('firma-TRANSPORTISTA')).toContainText('Firmó')
    await expect(page.getByTestId('firma-TRANSPORTISTA')).toContainText('Rosa Díaz · DNI 87654321 · TRP-101')
    await sinDesborde(page)
    // El expediente de la solicitud lista sus documentos
    await expect(page.getByTestId('documentos-solicitud').getByTestId('doc-acta-recepcion')).toHaveCount(1)
  })

  test('el conductor agregado desde el acta quedó en el maestro', async ({ page }) => {
    await entrarComo(page, 'jefe_transporte')
    await page.goto('/wms/transportistas')
    await expect(page.getByTestId('empresa-transportista').filter({ hasText: EMPRESA }).getByTestId('lista-conductores')).toContainText('Rosa Díaz · DNI 87654321')
  })
})

test.describe('listas de Entradas: solicitudes, actas de recepción y actas organolépticas', () => {
  test('el menú Entradas trae las tres listas', async ({ page }, info) => {
    test.skip(esTelefono(info), 'en el teléfono el menú completo está en «Más»')
    await entrarComo(page, 'jefe_almacen')
    for (const [id, texto] of [['nav-entradas', 'Solicitudes de ingreso'], ['nav-entradas-actas', 'Actas de recepción'], ['nav-entradas-organolepticas', 'Actas organolépticas']]) {
      await expect(page.getByTestId(id).first()).toContainText(texto)
    }
  })

  test('Solicitudes de ingreso (la lista de siempre) se busca por OC y por guía', async ({ page }) => {
    await entrarComo(page, 'jefe_almacen')
    await page.goto('/wms/entradas?oc=OC-DEMO-0007')
    await expect(page.getByRole('heading', { name: 'Solicitudes de ingreso' })).toBeVisible()
    await expect(page.getByRole('link', { name: /OC-DEMO-0007/ }).filter({ visible: true }).first()).toBeVisible()
    await expect(page.getByRole('link', { name: /OC-DEMO-0001/ }).filter({ visible: true })).toHaveCount(0)
    await page.goto('/wms/entradas?guia=no-existe-esta-guia')
    await expect(page.getByTestId('entradas-vacio')).toContainText('Nada en esta lista')
    await sinDesborde(page)
  })

  test('Actas de recepción: filtro por OC, PDF y «Firmar» solo a quien le toca (responsable de conteo)', async ({ page }) => {
    await entrarComo(page, 'auxiliar')
    await page.goto('/wms/entradas/actas')
    await expect(page.getByRole('heading', { name: 'Actas de recepción' })).toBeVisible()
    await page.getByTestId('filtro-q').fill('OC-DEMO-0007')
    await page.getByTestId('aplicar-filtros').click()
    await expect(visibles(page, 'fila-acta')).toHaveCount(1)
    const fila = visibles(page, 'fila-acta').first()
    await expect(fila).toContainText('Le toca: Responsable de conteo')
    await expect(fila.getByTestId('firmar')).toBeVisible()
    await pdfOk(page, await fila.getByTestId('ver-pdf').getAttribute('href'))
    await sinDesborde(page)
    // Estado: entre las firmadas no está
    await page.goto('/wms/entradas/actas?oc=OC-DEMO-0007&estado=FIRMADA')
    await expect(page.getByTestId('actas-vacio')).toContainText('Ninguna acta con esos filtros')
    // Dirección Técnica la ve, pero no le toca
    await entrarComo(page, 'direccion_tecnica')
    await page.goto('/wms/entradas/actas?oc=OC-DEMO-0007')
    await expect(visibles(page, 'fila-acta')).toHaveCount(1)
    await expect(visibles(page, 'fila-acta').first().getByTestId('firmar')).toHaveCount(0)
  })

  test('Actas organolépticas: «Firmar» solo para Dirección Técnica en las listas para firma; PDF y filtros', async ({ page }) => {
    await entrarComo(page, 'direccion_tecnica')
    await page.goto('/wms/entradas/organolepticas?estado=PENDIENTE_DT')
    await expect(page.getByRole('heading', { name: 'Actas organolépticas' })).toBeVisible()
    const filas = visibles(page, 'fila-organoleptica-lista')
    await expect(filas.first()).toBeVisible()
    const n = await filas.count()
    await expect(page.getByTestId('firmar').filter({ visible: true })).toHaveCount(n)
    await expect(filas.first()).toContainText('Lista para firma')
    await pdfOk(page, await filas.first().getByTestId('ver-pdf').getAttribute('href'))
    await sinDesborde(page)
    await page.goto('/wms/entradas/organolepticas?producto=producto-que-no-existe')
    await expect(page.getByTestId('organolepticas-vacio')).toContainText('Ninguna acta con esos filtros')
    // El Jefe de Almacén las ve, pero no firma organolépticas
    await entrarComo(page, 'jefe_almacen')
    await page.goto('/wms/entradas/organolepticas?estado=PENDIENTE_DT')
    await expect(visibles(page, 'fila-organoleptica-lista').first()).toBeVisible()
    await expect(page.getByTestId('firmar').filter({ visible: true })).toHaveCount(0)
  })
})

import { expect, test } from '@playwright/test'
import { entrarComo, esTelefono, sinDesborde } from './ayudas'

// Facturación (0085): Arlette y Marycielo entran a «Facturación», ven lo que falta facturar y sus comprobantes. Sin capturas: solo aserciones.
test('Facturación: menú propio, pestañas, estados vacíos y sin desborde', async ({ page }, info) => {
  await entrarComo(page, 'facturacion')
  await page.goto('/wms/facturacion')
  await expect(page.getByRole('heading', { name: 'Facturación' })).toBeVisible()
  await expect(page.getByTestId('facturacion-entorno')).toContainText('Se emite en:')
  await expect(page.getByTestId('tab-por-facturar')).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByTestId('por-facturar-vacio').or(page.getByTestId(esTelefono(info) ? 'filas-por-facturar-telefono' : 'tabla-por-facturar'))).toBeVisible()
  for (const t of ['facturas', 'notas']) {
    await page.getByTestId(`tab-${t}`).click()
    await expect(page.getByTestId(`tab-${t}`)).toHaveAttribute('aria-selected', 'true')
    await expect(page.getByTestId('comprobantes-vacio')).toBeVisible()
  }
  await sinDesborde(page)
  await page.goto('/wms/facturacion/nueva?salida=00000000-0000-0000-0000-000000000000')
  await expect(page.getByTestId('factura-no-se-puede')).toBeVisible()
  await sinDesborde(page)
})

test('Facturación: quien no factura vuelve al inicio', async ({ page }) => {
  await entrarComo(page, 'auxiliar')
  await page.goto('/wms/facturacion')
  await expect(page).toHaveURL(/\/wms\/?$/)
})

// 0090: «Nueva factura» sin orden (no mueve stock) y «Nueva nota de crédito» de una factura que no está en el WMS; el cliente y el precio salen de Pedidos.
test('Facturación: nueva factura sin pedido y nueva nota de crédito de una factura externa', async ({ page }) => {
  await entrarComo(page, 'facturacion')
  await page.goto('/wms/facturacion')
  await page.getByTestId('nueva-factura').click()
  await expect(page.getByRole('heading', { name: 'Nueva factura' })).toBeVisible()
  await page.getByTestId('buscar-cliente').fill('botica')
  await page.getByTestId('buscar-cliente-opcion').first().click()
  await expect(page.getByTestId('cli-ruc')).toHaveValue('20512345671')
  await page.getByTestId('buscar-producto').fill('guantes')
  await page.getByTestId('buscar-producto-opcion').first().click()
  await expect(page.getByTestId('linea-manual')).toHaveCount(1)
  await page.getByTestId('linea-cantidad').fill('3')
  await expect(page.getByTestId('total-manual')).toBeVisible()
  await sinDesborde(page)
  await page.getByTestId('crear-manual').click()
  await expect(page).toHaveURL(/\/wms\/facturacion\/[^/?]+$/)
  await expect(page.getByTestId('sin-orden')).toBeVisible()

  await page.goto('/wms/facturacion/nueva?tipo=nota')
  await expect(page.getByRole('heading', { name: 'Nueva nota de crédito' })).toBeVisible()
  await page.getByTestId('ref-numero').fill('F001-1234')
  await page.getByTestId('ref-fecha').fill('2026-12-01')
  await page.getByTestId('causa-manual').selectOption('ERROR_PRECIO')
  await page.getByTestId('motivo-manual').selectOption('07')
  await page.getByTestId('buscar-cliente').fill('20512')
  await page.getByTestId('buscar-cliente-opcion').first().click()
  await page.getByTestId('agregar-linea').click()
  await page.getByTestId('linea-codigo').fill('DHP101')
  await page.getByTestId('linea-descripcion').fill('GUANTES')
  await page.getByTestId('linea-precio').fill('2')
  await sinDesborde(page)
  await page.getByTestId('crear-manual').click()
  await expect(page).toHaveURL(/\/wms\/facturacion\/[^/?]+$/)
  await expect(page.getByText('Factura F001-1234')).toBeVisible()
})

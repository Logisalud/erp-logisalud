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

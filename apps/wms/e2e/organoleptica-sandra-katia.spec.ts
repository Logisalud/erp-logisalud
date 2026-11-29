// 0071 · Reglas 8 a 11 de Gerencia: el acta organoléptica de Sandra llega a la firma de Katia, con la ficha editada ahí mismo. Solo aserciones (sin capturas).
// Corre en escritorio 1440×900 (la pantalla es la misma en los demás tamaños; los E2E de calidad de siempre cubren los 4 viewports).
import { expect, test, type Page } from '@playwright/test'
import { entrarComo, enDias, firmarConMiFirma, sinDesborde } from './ayudas'

test.describe.configure({ mode: 'serial' })

let url = ''
const fichaDe = (page: Page) => page.getByTestId('ficha-en-acta')
const fecha = (iso: string) => { const [a, m, d] = iso.split('-'); return `${d}/${m}/${a}` }

test.describe('acta organoléptica de Sandra a la firma de Katia con ficha editada ahí', () => {
  test.beforeEach(({}, info) => { test.skip(info.project.name !== 'desktop-1440x900', 'solo escritorio 1440×900') })

  test('Sandra la guarda como Borrador y la deja «Lista para firma de DT», sin firmar', async ({ page }) => {
    await entrarComo(page, 'asistente_dt')
    await page.goto('/wms/calidad')
    const fila = page.locator('section[aria-labelledby="por-llenar"]').getByTestId('fila-organoleptica').filter({ hasText: 'OC-' }).filter({ hasNot: page.getByTestId('chip-de-cliente') }).first()
    await fila.click()
    await page.waitForURL(/\/calidad\/[^/]+$/)
    url = new URL(page.url()).pathname
    await expect(page.getByTestId('estado-acta')).toContainText('Borrador')
    // Campos del acta (regla 9): la OC en su propio campo, la guía del proveedor, el proveedor (nunca «Propietario» para Logissa) y el fabricante
    await expect(page.getByTestId('dato-oc')).toContainText('OC-')
    await expect(page.getByTestId('dato-contraparte')).toContainText('Proveedor')
    await expect(page.getByTestId('dato-producto')).not.toContainText('Propietario')
    await expect(page.getByText('Propietario', { exact: true })).toHaveCount(0)
    await expect(page.getByTestId('dato-guia')).toContainText('N.° de guía/DAM')
    await expect(page.getByTestId('dato-fabricante')).toContainText('Laboratorio / fabricante')
    await expect(page.getByTestId('panel-decision')).toHaveCount(0)
    // Borrador
    await page.getByLabel('Observación', { exact: true }).fill('Revisado por Sandra')
    await page.getByTestId('guardar-borrador').click()
    await expect(page.getByText('Borrador guardado.')).toBeVisible()
    await expect(page.getByTestId('estado-acta')).toContainText('Borrador')
    // Lista para firma de DT: Sandra propone «Devolución»
    await page.getByTestId('marcar-conformes').click()
    await page.locator('fieldset', { hasText: 'Trae certificado de análisis' }).getByRole('radio', { name: 'Sí' }).click()
    await page.locator('fieldset', { hasText: 'Destino que propones' }).getByRole('radio', { name: 'Devolución' }).click()
    await page.getByTestId('conclusion-CONFORME').click()
    await expect(page.getByTestId('enviar-dt')).toHaveText(/Dejar lista para firma de DT/)
    await page.getByTestId('enviar-dt').click()
    await expect(page.getByTestId('estado-acta')).toContainText('Lista para firma de DT')
    await expect(page.getByTestId('lista-para-firma')).toBeVisible()
    await expect(page.getByTestId('panel-decision')).toHaveCount(0)   // Sandra no firma
    await expect(page.getByTestId('resultado-acta')).toHaveCount(0)
    await sinDesborde(page)
  })

  test('Katia la ve en «Listas para firma de DT», completa la ficha ahí mismo, cambia el destino y firma', async ({ page }) => {
    expect(url).not.toBe('')
    await entrarComo(page, 'direccion_tecnica')
    await page.goto('/wms/calidad')
    await expect(page.getByTestId('cola-dt')).toContainText('Listas para firma de DT')
    await page.goto(url)
    await expect(page.getByTestId('panel-decision')).toBeVisible()
    await expect(page.getByTestId('destino-propuesto')).toContainText('Devolución')

    // El nombre del producto (excepción PIL-8): lo cambia Katia con motivo
    const nombreAntes = (await page.getByTestId('nombre-producto').innerText()).trim()
    await page.getByTestId('cambiar-nombre').click()
    await page.getByTestId('nombre-nuevo').fill(`${nombreAntes} (corregido)`)
    await page.getByTestId('guardar-nombre').click()
    await expect(page.getByTestId('nombre-error')).toContainText('motivo')
    await page.getByTestId('nombre-motivo').fill('Como figura en el registro sanitario')
    await page.getByTestId('guardar-nombre').click()
    await expect(page.getByTestId('nombre-producto')).toHaveText(`${nombreAntes} (corregido)`)

    // Sin registro sanitario no se aprueba: se quita (corregir pide motivo) y el botón se bloquea
    if (!(await fichaDe(page).isVisible())) await page.getByTestId('abrir-ficha-acta').click()
    await expect(fichaDe(page).getByTestId('abrir-calendario')).toBeVisible()   // el vencimiento usa CampoVencimiento
    await page.getByTestId('acta-rs').fill('')
    await page.locator('#acta-rs-vence').fill('')
    await expect(page.getByTestId('acta-ficha-motivo')).toBeVisible()
    await page.getByTestId('acta-ficha-motivo').fill('Registro por confirmar')
    await page.getByTestId('guardar-ficha-acta').click()
    await expect(page.getByTestId('falta-ficha')).toContainText('Registro sanitario')
    await expect(page.getByTestId('aprobar')).toBeDisabled()
    await expect(page.getByTestId('motivo-no-aprobar')).toContainText('pendiente de Dirección Técnica')

    // Katia lo completa ahí mismo (dato vacío: sin motivo) y corrige el fabricante (con motivo)
    await expect(fichaDe(page)).toBeVisible()
    await page.getByTestId('acta-rs').fill('EG-0071-2026')
    await page.locator('#acta-rs-vence').fill(fecha(enDias(900)))
    await expect(page.getByTestId('acta-ficha-motivo')).toHaveCount(0)
    await page.getByTestId('guardar-ficha-acta').click()
    await expect(page.getByTestId('dato-rs')).toContainText('EG-0071-2026')
    await expect(page.getByTestId('falta-ficha')).toHaveCount(0)
    await expect(page.getByTestId('aprobar')).toBeEnabled()
    if (!(await fichaDe(page).isVisible())) await page.getByTestId('abrir-ficha-acta').click()
    await page.getByTestId('acta-fabricante').fill('Intipharma Lab S.A.C.')
    await page.getByTestId('acta-ficha-motivo').fill('Fabricante según el rótulo')
    await page.getByTestId('guardar-ficha-acta').click()
    await expect(page.getByTestId('dato-fabricante')).toContainText('Intipharma Lab S.A.C.')

    // Katia cambia el destino que propuso Sandra (Devolución) y aprueba con su firma
    await firmarConMiFirma(page, page.getByTestId('panel-decision'))   // 0073: la primera vez Katia dibuja su firma y queda guardada
    await page.getByTestId('aprobar').click()
    await expect(page.getByTestId('resultado-acta')).toContainText('Aprobado')
    await expect(page.getByTestId('destino-final')).toContainText('Aprobado')
    await expect(page.getByTestId('destino-final')).toContainText('Devolución')
    await expect(page.getByTestId('panel-decision')).toHaveCount(0)
    await expect(page.getByTestId('cambiar-nombre')).toHaveCount(0)   // firmada: ya no se edita desde el acta
    await sinDesborde(page)
  })

  test('el nombre nuevo y su historial están en la ficha del producto; se puede volver al anterior', async ({ page }) => {
    await entrarComo(page, 'asistente_dt')
    await page.goto(url)
    const nombre = (await page.getByTestId('nombre-producto').innerText()).trim()
    await page.goto(`/wms/productos?q=${encodeURIComponent(nombre)}`)
    await page.getByRole('link', { name: nombre }).first().click()
    await expect(page.getByTestId('ficha-nombre')).toHaveText(nombre)
    await expect(page.getByTestId('historial-nombre').getByTestId('cambio-nombre').first()).toContainText('Como figura en el registro sanitario')
    await page.getByTestId('volver-nombre').first().click()
    await expect(page.getByTestId('ficha-nombre')).toHaveText(nombre.replace(' (corregido)', ''))
    await expect(page.getByTestId('historial-nombre').getByTestId('cambio-nombre')).toHaveCount(2)
  })
})

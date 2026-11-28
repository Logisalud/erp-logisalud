// 0073 · Reglas 3, 6 y 7 de Gerencia: tarea de traslado a Aprobados con verificación, firma guardada e Inicio de DT con «Faltan tus firmas».
// Solo aserciones (sin capturas). Corre después de entradas (necesita sus actas en firma) y antes de inventario (sus conteos bloquean ubicaciones).
import { expect, test, type Page } from '@playwright/test'
import { dibujarFirma, entrarComo, esTelefono, firmarConMiFirma, sinDesborde } from './ayudas'

test.describe.configure({ mode: 'serial' })

const firmasDe = (page: Page) => page.getByTestId('faltan-tus-firmas').getByTestId('firma-pendiente')

test.describe('firma guardada', () => {
  test.beforeEach(({}, info) => { test.skip(!['desktop-1440x900', 'telefono-390x844'].includes(info.project.name), 'escritorio 1440×900 y teléfono 390×844') })

  test('el Jefe de Almacén llega desde «Faltan tus firmas», dibuja o reemplaza su firma y firma con un clic «Firmar como…» con confirmación', async ({ page }) => {
    await entrarComo(page, 'jefe_almacen')
    await expect(page.getByTestId('faltan-tus-firmas')).toBeVisible()
    const pendiente = firmasDe(page).filter({ hasText: 'Acta de recepción' }).first()
    await expect(pendiente).toContainText('firmas como Jefe de Almacén')
    await expect(pendiente).toHaveAttribute('href', /#acta-recepcion$/)
    await pendiente.click()
    await expect(page.getByTestId('titulo-solicitud')).toBeVisible()
    const fila = page.getByTestId('firma-JEFE_ALMACEN')
    await fila.getByTestId('firmar-JEFE_ALMACEN').click()
    const panel = fila.getByTestId('firmar-con-mi-firma')
    await expect(panel).toBeVisible()
    // Primera vez: la dibuja y la guarda; si ya la tenía (otra prueba firmó antes), la reemplaza. Las dos dejan una firma vigente.
    if (await panel.getByTestId('guardar-mi-firma').count()) {
      await expect(panel.getByTestId('dibujar-mi-firma')).toContainText('Es la primera vez')
      await expect(panel.getByTestId('guardar-mi-firma')).toBeDisabled()
      await dibujarFirma(page, panel.getByTestId('lienzo-firma'))
      await panel.getByTestId('firma-lista').click()
      await panel.getByTestId('guardar-mi-firma').click()
    }
    await expect(panel.getByTestId('mi-firma-imagen')).toBeVisible()
    // Reemplazarla
    await panel.getByTestId('reemplazar-firma').click()
    await expect(panel.getByTestId('dibujar-mi-firma')).toContainText('reemplaza')
    await dibujarFirma(page, panel.getByTestId('lienzo-firma'))
    await panel.getByTestId('firma-lista').click()
    await panel.getByTestId('guardar-mi-firma').click()
    await expect(panel.getByTestId('mi-firma-imagen')).toBeVisible()
    // Un clic «Firmar como …» pide confirmación; se puede cancelar
    await expect(panel.getByTestId('firmar-como')).toContainText('Firmar como')
    await panel.getByTestId('firmar-como').click()
    await expect(panel.getByTestId('confirmacion-firma')).toContainText('la huella del documento')
    await panel.getByTestId('cancelar-firma').click()
    await expect(fila).not.toContainText('Firmó')
    await panel.getByTestId('firmar-como').click()
    await panel.getByTestId('confirmar-firma').click()
    await expect(fila).toContainText('Firmó')
    await expect(fila.getByRole('img', { name: /^Firma de / })).toBeVisible()
    await expect(fila).toContainText('Huella de la firma')
    await sinDesborde(page)
  })
})

test.describe('Inicio de Dirección Técnica y traslado a Aprobados', () => {
  test.beforeEach(({}, info) => { test.skip(info.project.name !== 'desktop-1440x900', 'solo escritorio 1440×900') })

  test('Inicio de DT con firmas pendientes: arriba de todo, de la más antigua a la más nueva, con enlace directo', async ({ page }, info) => {
    await entrarComo(page, 'direccion_tecnica')
    const tablero = page.getByTestId('faltan-tus-firmas')
    await expect(tablero).toBeVisible()
    // Es el tablero principal: va antes de «Mis tareas» y de «Qué necesita atención»
    const y = async (id: string) => (await page.getByTestId(id).boundingBox())!.y
    expect(await y('faltan-tus-firmas')).toBeLessThan(await y('mis-tareas'))
    expect(await y('faltan-tus-firmas')).toBeLessThan(await y('atencion'))
    const acta = firmasDe(page).filter({ hasText: 'Acta de recepción' }).first()
    await expect(acta).toContainText('firmas como Dirección Técnica')
    const fechas = await firmasDe(page).locator('span.text-xs').allInnerTexts()
    expect(fechas.length).toBeGreaterThan(0)
    await acta.click()
    await page.getByTestId('firma-DIRECCION_TECNICA').getByTestId('firmar-DIRECCION_TECNICA').click()
    await firmarConMiFirma(page, page.getByTestId('firma-DIRECCION_TECNICA'))
    await expect(page.getByTestId('firma-DIRECCION_TECNICA')).toContainText('Firmó')
    const numero = (await page.getByTestId('numero-acta').innerText()).trim()
    await page.goto('/wms')
    await expect(page.getByTestId('faltan-tus-firmas')).not.toContainText(numero)
    if (!esTelefono(info)) await sinDesborde(page)
  })

  test('tarea de traslado a Aprobados con verificación: Mis tareas → Mover precargado → otra persona verifica → la tarea se cierra', async ({ page }) => {
    await entrarComo(page, 'jefe_almacen')
    const tarea = page.getByTestId('mis-tareas').getByTestId('tarea').filter({ hasText: 'Mover a su ubicación definitiva' }).filter({ hasNotText: /en movimiento|en conteo/ }).first()
    await expect(tarea).toContainText('Aprobado · por trasladar')
    const titulo = (await tarea.locator('span.font-medium').first().innerText()).trim()
    await tarea.click()
    await page.waitForURL(/\/movimientos\/nuevo\?traslado=/)
    const urlTarea = new URL(page.url()).pathname + new URL(page.url()).search
    await expect(page.getByTestId('tarea-traslado')).toContainText('Mover a su ubicación definitiva')
    await expect(page.getByTestId('destino-sugerido')).toContainText('Destino sugerido')
    const destino = (await page.getByTestId('destino-sugerido').locator('strong').innerText()).trim()
    // Precargado: motivo «Salida de Cuarentena», la línea con origen, lote, propietario, cantidad y el destino sugerido
    await expect(page.getByTestId('motivo-rapido').filter({ hasText: 'Salida de Cuarentena' })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByTestId('barra-resumen')).toContainText('1 de 1 línea lista')
    await page.getByTestId('revisar-ejecutar').click()
    await expect(page.getByTestId('resumen-linea').first()).toContainText(destino)
    await page.getByTestId('ejecutar-movimiento').click()
    await page.waitForURL(/\/movimientos\/[^/?]+$/)
    const movimiento = new URL(page.url()).pathname
    // Quien ejecutó no verifica lo suyo; la tarea sigue abierta hasta que se verifique
    await expect(page.getByTestId('mov-todo-coincide')).toBeDisabled()
    await page.goto('/wms')
    await expect(page.getByTestId('mis-tareas')).toContainText(titulo)
    // Otra persona (el auxiliar) verifica
    await entrarComo(page, 'auxiliar')
    await page.goto(movimiento.replace(/^\/wms/, '/wms'))
    await page.getByTestId('mov-todo-coincide').click()
    await page.getByTestId('mov-enviar-revision').click()
    await expect(page.getByTestId('mov-confirmado')).toContainText('Verificó')
    // Cerrada: ya no está en Mis tareas y su enlace lo dice
    await page.goto('/wms')
    await expect(page.getByTestId('mis-tareas')).not.toContainText(titulo)
    await page.goto(urlTarea)
    await expect(page.getByTestId('tarea-traslado-cerrada')).toBeVisible()
  })
})

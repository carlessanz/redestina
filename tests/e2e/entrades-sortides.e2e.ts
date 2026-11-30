// «Entrades i sortides» (punto 6.7): la tabla de salidas, un filtro, la ficha por URL, el Resum
// y la exportación a Excel. Fase 4 (25-11-2026): la modalidad es la real (sin «espigolada») y el
// tipus d'operació es un filtro, una agrupación del Resum y una etiqueta en la fila. Solo lectura,
// pero cuenta con las salidas del clon (donación, venta, maquila y espigolada), así que corre
// contra el clon.
//
// Fase 5 del feedback (30-11-2026): los filtros son el panel de casillas (`PanellFiltres`): en
// escritorio, una columna; en móvil, una hoja que se abre con «Filtres» y se cierra con «Mostra N
// sortides». Lo que se prueba a fondo del panel, las columnas y el Excel está en
// `sortides-filtres.e2e.ts`.

import { expect, test, type Page } from '@playwright/test'
import { entra, motiuSaltClon, tria } from './ajuda'

test.beforeEach(() => {
  const m = motiuSaltClon('super_admin')
  test.skip(m !== null, m ?? '')
})

/** La cifra de una casilla de la franja (`es-xifra-<clau>`), como número. */
async function xifra(page: Page, clau: string): Promise<number> {
  const text = (await page.getByTestId(`es-xifra-${clau}`).locator('dd').textContent()) ?? ''
  return Number(text.replace(/[^\d,]/g, '').replace(',', '.'))
}

/** Marca una opción del panel de filtros (en móvil, abriendo y cerrando la hoja). */
async function marca(page: Page, mobil: boolean, dim: string, valor: string): Promise<void> {
  if (mobil) await page.getByTestId('pf-boto').click()
  const op = page.locator(`[data-testid="pf-opcio"][data-dim="${dim}"][data-valor="${valor}"]`)
  await expect(op).toBeVisible({ timeout: 30_000 })
  await op.click()
  if (mobil) await page.getByTestId('pf-veure').click()
}

test('la tabla carga y un filtro de modalidad reduce las filas y la cifra', async ({ page }, info) => {
  await entra(page, 'super_admin')
  await page.goto('/equip/entrades-sortides')
  const files = page.getByTestId('es-fila')
  await expect(files.first()).toBeVisible()
  const total = await xifra(page, 'sortides')
  expect(total).toBeGreaterThan(0)
  const filesAbans = await files.count()
  expect(filesAbans).toBe(Math.min(25, total))

  await marca(page, info.project.name === 'mobil', 'modalitat', 'venda')
  await expect.poll(() => xifra(page, 'sortides')).toBeLessThan(total)
  const ambFiltre = await xifra(page, 'sortides')
  await expect(files).toHaveCount(Math.min(25, ambFiltre))
  // Todas las filas que quedan son ventas. En escritorio, con el panel plegado cabe la columna de
  // modalidad (con el panel abierto, a 1280 px, no: las columnas que no caben no se pintan).
  if (info.project.name !== 'mobil' && ambFiltre > 0) {
    await page.getByTestId('pf-boto').click()
    const cella = files.first().locator('td[data-col="modalitat"]')
    await expect(cella).toBeVisible()
    await expect(cella).toContainText(/Venda|Venta/)
  }
})

test('clicar una fila abre la ficha de la operación y la URL lo lleva', async ({ page }) => {
  await entra(page, 'super_admin')
  await page.goto('/equip/entrades-sortides')
  const fila = page.getByTestId('es-fila').first()
  await expect(fila).toBeVisible()
  // El clic en la fila (no en el título): la fila entera abre el detalle.
  await fila.locator('td:visible').first().click()
  await expect(page.getByTestId('es-dialeg')).toBeVisible()
  await expect(page.getByTestId('fitxa-operacio')).toBeVisible()
  await expect(page).toHaveURL(/canalitzacio=[0-9a-f-]{36}/)
  // Con la URL, el diálogo se abre solo (enlace compartido) y lleva a la oferta.
  const url = page.url()
  await page.goto(url)
  await expect(page.getByTestId('fitxa-operacio')).toBeVisible()
  await expect(page.getByTestId('es-enllacos').getByRole('link', { name: /Obre l’oferta|Abre la oferta/ })).toBeVisible()
  // Los albaranes (o los documentos de una venta) dentro del diálogo, sin enlaces sueltos (30-11-2026).
  await expect(page.getByTestId('es-albarans')).toBeVisible()
  await expect(page.getByTestId('es-enllacos').getByRole('link')).toHaveCount(1)
})

test('la pestaña Resum agrupa por entidad productora', async ({ page }) => {
  await entra(page, 'super_admin')
  await page.goto('/equip/entrades-sortides')
  await page.getByTestId('es-tab-resum').click()
  await expect(page).toHaveURL(/pestanya=resum/)
  await tria(page.locator('#es-per'), 'ofertant')
  await expect(page).toHaveURL(/per=ofertant/)
  const taula = page.getByTestId('es-resum')
  await expect(taula.locator('thead')).toContainText(/Entitat productora|Entidad productora/)
  await expect(page.getByTestId('es-grup').first()).toBeVisible()
  // Tantos grupos como entidades productoras dice la franja.
  const ofertants = await xifra(page, 'ofertants')
  await expect(page.getByTestId('es-grup')).toHaveCount(ofertants)
})

test('la modalidad ya no ofrece «espigolada»: es un tipus d\'operació, filtro y agrupación', async ({ page }, info) => {
  await entra(page, 'super_admin')
  // `?tipus=espigolada` fija el filtro al llegar.
  await page.goto('/equip/entrades-sortides?tipus=espigolada')
  const files = page.getByTestId('es-fila')
  await expect(files.first()).toBeVisible()
  await expect.poll(() => xifra(page, 'sortides')).toBeGreaterThan(0)
  const n = await files.count()
  // Cada fila que queda lleva la etiqueta «Espigolada» bajo el producto (a todos los anchos).
  await expect(page.getByTestId('es-tipus-espigolada')).toHaveCount(n)

  // El enlace de antes pasa a ser el filtro del panel (chip y URL nueva).
  await expect(page).toHaveURL(/f_tipus_operacio=espigolada/)
  await expect(page.getByTestId('pf-xip')).toHaveCount(1)
  const mobil = info.project.name === 'mobil'
  if (mobil) await page.getByTestId('pf-boto').click()
  const opcio = (v: string) => page.locator(`[data-testid="pf-opcio"][data-dim="modalitat"][data-valor="${v}"]`)
  await expect(opcio('donacio')).toHaveCount(1, { timeout: 30_000 })
  await expect(opcio('espigolada')).toHaveCount(0)
  if (mobil) await page.getByTestId('pf-veure').click()
  await page.getByTestId('pf-neteja').click()
  await expect(page.getByTestId('pf-xip')).toHaveCount(0)

  // El Resum, agrupado por tipus d'operació: dos grupos como mucho, con su nombre traducido.
  await page.getByTestId('es-tab-resum').click()
  await tria(page.locator('#es-per'), 'tipus_operacio')
  await expect(page).toHaveURL(/per=tipus_operacio/)
  const grups = page.getByTestId('es-grup')
  await expect(grups.first()).toBeVisible()
  expect(await grups.count()).toBeLessThanOrEqual(2)
  await expect(page.getByTestId('es-resum').locator('tbody')).toContainText(/Excedent ja collit|Excedente ya cosechado|Espigolada/)
})

test('«Exporta a Excel» descarga un .xlsx', async ({ page }) => {
  await entra(page, 'super_admin')
  await page.goto('/equip/entrades-sortides')
  await expect(page.getByTestId('es-fila').first()).toBeVisible()
  const [descarrega] = await Promise.all([
    page.waitForEvent('download'),
    page.getByTestId('es-exporta').click(),
  ])
  expect(descarrega.suggestedFilename()).toMatch(/^entrades-sortides-\d{4}-\d{2}-\d{2}\.xlsx$/)
})

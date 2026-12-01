// Fase 6 de la revisión del cliente del 08-10-2026: filtros y orden comunes en los listados.
// Solo lectura: corre contra el clon o contra producción.

import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { entra, marcaFiltre, motiuSalt, netejaFiltres, obreFiltres, xipsActius } from './ajuda'

test.beforeEach(() => {
  const m = motiuSalt('productor')
  test.skip(m !== null, m ?? '')
})

/**
 * La primera opción de una faceta del panel (abierto): su `data-valor` y su contador. Lee la
 * sección `dim`, que tiene que estar desplegada de entrada.
 */
async function primeraOpcio(page: Page, dim: string): Promise<{ valor: string; n: number }> {
  const opcio = page.locator(`[data-testid="pf-seccio"][data-dim="${dim}"] [data-testid="pf-opcio"]`).first()
  await expect(opcio).toBeVisible()
  const valor = (await opcio.getAttribute('data-valor')) ?? ''
  const n = Number((await opcio.getByTestId('pf-n').innerText()).replace(/\D/g, ''))
  return { valor, n }
}

test('«Les meves ofertes»: el panel nace plegado; una opción reduce la lista a su contador, con chip, y «Neteja-ho tot» la devuelve', async ({ page }) => {
  await entra(page, 'productor')
  await page.goto('/productor/ofertes')
  const files = page.locator('a[href^="/productor/ofertes/"]:not([href$="/nova"])')
  await expect(files.first()).toBeVisible()
  // Filtros unificados (01-12-2026): plegado de entrada, con el buscador a la vista.
  await expect(page.getByTestId('pf-boto')).toBeVisible()
  await expect(page.getByTestId('pf-panell')).toBeHidden()
  await expect(page.getByTestId('pf-cerca')).toBeVisible()
  const total = await files.count()
  await obreFiltres(page)
  const { valor, n } = await primeraOpcio(page, 'estat')
  await marcaFiltre(page, 'estat', valor)
  await expect(files).toHaveCount(n)
  expect(await xipsActius(page)).toHaveLength(1)
  await expect(page.getByTestId('pf-recompte')).toContainText(new RegExp(`${n}\\D+${total}`))
  await expect(page.getByTestId('pf-boto')).toContainText(/\(1\)|Amaga|Ocultar/)
  await netejaFiltres(page)
  await expect(files).toHaveCount(total)
  expect(await xipsActius(page)).toHaveLength(0)
})

test('«Històric» del receptor: el panel filtra las entregas y el buscador las acota', async ({ page }) => {
  const m = motiuSalt('receptor')
  test.skip(m !== null, m ?? '')
  await entra(page, 'receptor')
  await page.goto('/receptor/historic')
  await expect(page.getByRole('heading').first()).toBeVisible()
  await page.waitForLoadState('networkidle')
  const files = page.getByTestId('hist-entrega')
  test.skip(!(await page.getByTestId('pf-boto').count()), 'El receptor de prova no té cap entrega rebuda')
  await expect(page.getByTestId('pf-panell')).toBeHidden()
  const total = await files.count()
  await obreFiltres(page)
  await expect(page.getByTestId('pf-desde')).toBeVisible()
  await expect(page.getByTestId('pf-rapid-aquest_any')).toBeVisible()
  const { valor, n } = await primeraOpcio(page, 'modalitat')
  await marcaFiltre(page, 'modalitat', valor)
  await expect(files).toHaveCount(n)
  expect(await xipsActius(page)).toHaveLength(1)
  await netejaFiltres(page)
  await expect(files).toHaveCount(total)
  // Un texto que no casa con nada vacía la lista y lo dice.
  await page.getByTestId('pf-cerca').fill('zzzz-res-no-hi-casa')
  await expect(files).toHaveCount(0)
  await expect(page.getByText(/Cap entrega amb aquests filtres|Ninguna entrega con estos filtros/)).toBeVisible()
  await netejaFiltres(page)
  await expect(files).toHaveCount(total)
})

test('las ofertas en marcha salen por disponibilidad: la que se acaba antes, arriba', async ({ page }) => {
  await entra(page, 'productor')
  await page.goto('/productor/ofertes')
  const files = page.locator('a[href^="/productor/ofertes/"]:not([href$="/nova"])')
  await expect(files.first()).toBeVisible()
  // Las primeras filas con fecha de disponibilidad, en el orden en que salen.
  const textos = await files.allTextContents()
  const dates: string[] = []
  for (const tx of textos) {
    const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(tx)
    if (!m) break
    dates.push(`${m[3]}-${m[2]}-${m[1]}`)
  }
  test.skip(dates.length < 2, 'Menys de dues ofertes amb data: res a comparar')
  // Dentro del bloque «en marcha» el orden es ascendente; al pasar a las cerradas puede
  // volver a empezar, así que se mira solo el primer tramo ascendente no vacío.
  let i = 1
  while (i < dates.length && dates[i] >= dates[i - 1]) i++
  expect(i).toBeGreaterThanOrEqual(2)
})

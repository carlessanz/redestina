// «Entrades i sortides» analizable (fase 5 del feedback Dani & Sebas, 4.3-4.4, 30-11-2026):
//
//   1. Panel lateral de filtros tipo tienda online: marcar DOS comarcas → la faceta de comarca
//      conserva los contadores de todas (se cuenta sin su propio filtro); marcar una modalidad → el
//      total cuadra con la suma de los contadores de las comarcas marcadas, con el contador de la
//      modalidad, con la tabla y con la base (`sortides_llistat`).
//   2. Quitar un chip devuelve el total de antes.
//   3. Elegir columnas (responsable, família) y que aparezcan; se recuerdan al volver.
//   4. «Exporta a Excel»: el fichero lleva SOLO las filas filtradas (y las cinco hojas).
//
// Solo lectura en la base, pero cuenta con las salidas del clon (varias comarcas y modalidades),
// así que corre contra el clon y en escritorio (el panel lateral es de `lg`):
//
//   E2E_CLON=1 npx playwright test tests/e2e/sortides-filtres.e2e.ts --project escriptori

import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import readXlsxFile from 'read-excel-file/node'
import { expect, test, type Page } from '@playwright/test'
import { entra, motiuSaltClon, sql } from './ajuda'

test.describe.configure({ mode: 'serial' })

test.beforeEach(({}, info) => {
  const m = motiuSaltClon('super_admin')
  test.skip(m !== null, m ?? '')
  test.skip(info.project.name !== 'escriptori', 'El panell lateral és d’escriptori (la fulla de mòbil la prova entrades-sortides)')
})

/** La cifra de una casilla de la franja (`es-xifra-<clau>`), como número. */
async function xifra(page: Page, clau: string): Promise<number> {
  const text = (await page.getByTestId(`es-xifra-${clau}`).locator('dd').textContent()) ?? ''
  return Number(text.replace(/[^\d,]/g, '').replace(',', '.'))
}

const opcio = (page: Page, dim: string, valor: string) =>
  page.locator(`[data-testid="pf-opcio"][data-dim="${dim}"][data-valor="${valor.replace(/"/g, '\\"')}"]`)

/**
 * Los contadores de una faceta: valor → n. Se leen de una vez (`evaluateAll`): leerlos opción a
 * opción se queda esperando si la lista cambia a media lectura (de tres opciones a dos).
 */
async function comptadors(page: Page, dim: string): Promise<Map<string, number>> {
  const parells = await page.locator(`[data-testid="pf-opcio"][data-dim="${dim}"]`).evaluateAll((els) => els.map((e) => [
    e.getAttribute('data-valor') ?? '',
    Number((e.querySelector('[data-testid="pf-n"]')?.textContent ?? '').replace(/\D/g, '')),
  ] as [string, number]))
  return new Map(parells)
}

/** Espera a que la tabla y las facetas hayan acabado de cargar. */
async function quiet(page: Page): Promise<void> {
  await expect(page.getByTestId('es-taula')).not.toHaveAttribute('aria-busy', 'true')
  await page.waitForLoadState('networkidle')
}

let zones: string[] = []
let modalitat = ''

test('filtres múltiples: dues comarques i una modalitat; els comptadors i el total quadren; treure un xip', async ({ page }) => {
  await entra(page, 'super_admin')
  await page.goto('/equip/entrades-sortides')
  await expect(page.getByTestId('pf-panell')).toBeVisible({ timeout: 30_000 })
  await expect(page.locator('[data-testid="pf-opcio"][data-dim="zona"]').first()).toBeVisible({ timeout: 30_000 })
  await quiet(page)
  const totalInicial = await xifra(page, 'sortides')

  // Las dos comarcas con más salidas (las facetas abiertas van por número).
  const abans = await comptadors(page, 'zona')
  zones = [...abans.entries()].filter(([v, n]) => v !== '' && n > 0).slice(0, 2).map(([v]) => v)
  expect(zones, 'cal que el clon tingui sortides a dues comarques').toHaveLength(2)

  for (const z of zones) await opcio(page, 'zona', z).click()
  await expect(page).toHaveURL(/f_zona=/)
  await quiet(page)
  // La faceta de comarca NO se cuenta con su propio filtro: las demás conservan sus contadores.
  await expect.poll(() => comptadors(page, 'zona').then((m) => JSON.stringify([...m])), { timeout: 15_000 }).toBe(JSON.stringify([...abans]))
  const sumaZones = zones.reduce((s, z) => s + (abans.get(z) ?? 0), 0)
  await expect.poll(() => xifra(page, 'sortides')).toBe(sumaZones)
  expect(sumaZones).toBeLessThanOrEqual(totalInicial)

  // Una modalidad que tenga salidas en esas comarcas. La faceta de modalidad ya cuenta con ellas:
  // cada salida tiene una sola modalidad, así que sus contadores suman el total (se espera a la relectura).
  const suma = (m: Map<string, number>) => [...m.values()].reduce((a, b) => a + b, 0)
  await expect.poll(() => comptadors(page, 'modalitat').then(suma), { timeout: 15_000 }).toBe(sumaZones)
  const mods = await comptadors(page, 'modalitat')
  modalitat = [...mods.entries()].filter(([, n]) => n > 0).sort((a, b) => a[1] - b[1])[0][0]
  const nMod = mods.get(modalitat) ?? 0
  await opcio(page, 'modalitat', modalitat).click()
  await quiet(page)
  await expect.poll(() => xifra(page, 'sortides')).toBe(nMod)

  // La suma de los contadores de las comarcas marcadas (contados con la modalidad) = el total.
  // (Las facetas se releen con una pequeña espera: se espera a que lleguen.)
  await expect.poll(async () => {
    const ara = await comptadors(page, 'zona')
    return zones.reduce((s, z) => s + (ara.get(z) ?? 0), 0)
  }, { timeout: 15_000 }).toBe(nMod)
  // La tabla: tantas filas como el total (hasta 25 por página).
  await expect(page.getByTestId('es-fila')).toHaveCount(Math.min(25, nMod))
  // Y la base, con los mismos filtros.
  const filtres = JSON.stringify({ zona: zones, modalitat: [modalitat] }).replace(/'/g, "''")
  expect(Number(sql(`select (public.sortides_llistat('${filtres}'::jsonb, null, 1, 0))->>'total'`))).toBe(nMod)

  // Los chips: dos comarcas y una modalidad. Quitar el de la modalidad devuelve el total de antes.
  await expect(page.getByTestId('pf-xip')).toHaveCount(3)
  await page.locator(`[data-testid="pf-xip"][data-id="modalitat:${modalitat}"]`).getByTestId('pf-xip-treu').click()
  await expect(page.getByTestId('pf-xip')).toHaveCount(2)
  await expect(opcio(page, 'modalitat', modalitat).locator('input')).not.toBeChecked()
  await expect.poll(() => xifra(page, 'sortides')).toBe(sumaZones)

  // «Neteja-ho tot»: sin chips y el total de entrada.
  await page.getByTestId('pf-neteja').click()
  await expect(page.getByTestId('pf-xip')).toHaveCount(0)
  await expect.poll(() => xifra(page, 'sortides')).toBe(totalInicial)
})

test('columnes: responsable i família apareixen, i es recorden', async ({ page }) => {
  await entra(page, 'super_admin')
  await page.goto('/equip/entrades-sortides')
  await expect(page.getByTestId('es-fila').first()).toBeVisible({ timeout: 30_000 })
  // Más ancho para la tabla: se pliega el panel.
  await page.getByTestId('pf-boto').click()
  await expect(page.getByTestId('pf-panell')).toHaveCount(0)

  await page.getByTestId('es-columnes').click()
  for (const c of ['responsable', 'familia']) await page.getByTestId(`es-col-${c}`).click()
  // Se hace sitio quitando cuatro de las de siempre.
  for (const c of ['kg_recollits', 'modalitat', 'estat', 'receptor']) await page.getByTestId(`es-col-${c}`).click()
  await page.keyboard.press('Escape')

  const th = (c: string) => page.locator(`[data-testid="es-th"][data-col="${c}"]`)
  await expect(th('responsable')).toBeVisible()
  await expect(th('familia')).toBeVisible()
  await expect(th('modalitat')).toHaveCount(0)
  await expect(page.getByTestId('es-columnes-avis')).toHaveCount(0)
  // Sin scroll horizontal.
  const desborda = await page.getByTestId('es-taula').evaluate((t) => t.parentElement!.scrollWidth > t.parentElement!.clientWidth)
  expect(desborda).toBe(false)

  // Al volver, las mismas (por usuario, en este navegador).
  await page.reload()
  await expect(page.getByTestId('es-fila').first()).toBeVisible({ timeout: 30_000 })
  await expect(th('responsable')).toBeVisible()
  await expect(th('familia')).toBeVisible()
})

test('Excel: només les files filtrades, amb les cinc fulles', async ({ page }) => {
  test.skip(zones.length < 2 || !modalitat, 'Cal la prova de filtres')
  await entra(page, 'super_admin')
  // El filtro llega por la URL (también sirve para compartir una vista).
  await page.goto(`/equip/entrades-sortides?${zones.map((z) => `f_zona=${encodeURIComponent(z)}`).join('&')}&f_modalitat=${modalitat}`)
  await expect(page.getByTestId('pf-xip')).toHaveCount(3, { timeout: 30_000 })
  await expect(page.getByTestId('es-fila').first()).toBeVisible({ timeout: 30_000 })
  await quiet(page)
  const total = await xifra(page, 'sortides')
  expect(total).toBeGreaterThan(0)

  const [baixada] = await Promise.all([page.waitForEvent('download'), page.getByTestId('es-exporta').click()])
  expect(baixada.suggestedFilename()).toMatch(/^entrades-sortides-\d{4}-\d{2}-\d{2}\.xlsx$/)
  const cami = join(mkdtempSync(join(tmpdir(), 'sortides-')), baixada.suggestedFilename())
  await baixada.saveAs(cami)

  const fulles = await readXlsxFile(cami)
  expect(fulles.map((f) => f.sheet)).toEqual(['Sortides', 'Resum', 'Espigolades', 'Envasos', 'Filtres'])
  const sortides = fulles[0].data
  const cap = sortides[0].map(String)
  const files = sortides.slice(1).filter((r) => r.some((c) => c !== null))
  expect(files).toHaveLength(total)
  // Solo las comarcas y la modalidad filtradas, con TODAS las columnas (también las no visibles).
  const iZona = cap.indexOf('Àrea (comarca)')
  expect(iZona).toBeGreaterThanOrEqual(0)
  for (const r of files) expect(zones).toContain(String(r[iZona]))
  expect(cap).toContain('Responsable')
  expect(cap).toContain('Família')
  expect(cap).toContain('Valor (€)')
  // La hoja «Filtres» dice qué se ha filtrado.
  expect(fulles[4].data.slice(1).map((r) => String(r[1]))).toEqual(expect.arrayContaining(zones))
})

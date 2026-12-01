// Fase 1 de filtros (revisión del feedback del 08-10-2026, informe del 16-11-2026): Provincia y
// Municipi en los listados, la barra común en «Excedents disponibles» y los filtros de
// modalidad y kilos habituales del ranking. SOLO LECTURA. (Los de la fase 6, en `filtres.e2e.ts`.)

import { expect, test } from '@playwright/test'
import { CLON, entra, marcaFiltre, motiuSalt, netejaFiltres, obreFiltres, opcionsDe, sql, xipsActius } from './ajuda'

test('Ofertes (equip) ofrece Provincia y Municipi', async ({ page }) => {
  const m = motiuSalt('super_admin')
  test.skip(m !== null, m ?? '')
  await entra(page, 'super_admin')
  await page.goto('/equip/ofertes')
  await expect(page.locator('tbody tr').first()).toBeVisible()
  // Filtros unificados (01-12-2026): el panel nace plegado; Província y Municipi son secciones.
  await expect(page.getByTestId('pf-panell')).toBeHidden()
  await obreFiltres(page)
  const provincia = page.locator('[data-testid="pf-seccio"][data-dim="provincia"]').first()
  await expect(provincia).toBeVisible()
  await provincia.locator('button').first().click()
  const provincies = await provincia.locator('[data-testid="pf-opcio"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-valor') ?? ''))
  expect(provincies.some((p) => /Barcelona|Girona|Lleida|Tarragona/.test(p))).toBe(true)
  await expect(page.locator('[data-testid="pf-seccio"][data-dim="municipi"]').first()).toBeVisible()
})

test('Excedents disponibles: el panel común (plegado) con Província, el rango «Disponible fins» y la URL', async ({ page }) => {
  const m = motiuSalt('receptor')
  test.skip(m !== null, m ?? '')
  await entra(page, 'receptor')
  await page.goto('/receptor/mercat')
  await expect(page.getByRole('heading').first()).toBeVisible()
  await page.waitForLoadState('networkidle')
  // Sin ofertas compatibles no hay nada que filtrar y la pantalla enseña el vacío.
  test.skip(!(await page.getByTestId('pf-boto').count()), 'El receptor de prueba no tiene ofertas en el Mercat')
  const files = page.getByTestId('mk-oferta')
  const total = await files.count()
  // Filtros unificados (01-12-2026): nace plegado, con el buscador a la vista.
  await expect(page.getByTestId('pf-panell')).toBeHidden()
  await expect(page.getByTestId('pf-cerca')).toBeVisible()
  await obreFiltres(page)
  await expect(page.getByTestId('pf-desde')).toBeAttached()
  await expect(page.getByTestId('pf-hasta')).toBeAttached()
  await expect(page.locator('[data-testid="pf-seccio"][data-dim="provincia"]')).toBeVisible()
  // Una categoría (sección desplegada de entrada): la lista baja a su contador y la URL lo lleva.
  const opcio = page.locator('[data-testid="pf-seccio"][data-dim="categoria"] [data-testid="pf-opcio"]').first()
  const valor = (await opcio.getAttribute('data-valor')) ?? ''
  const n = Number((await opcio.getByTestId('pf-n').innerText()).replace(/\D/g, ''))
  await marcaFiltre(page, 'categoria', valor)
  await expect(files).toHaveCount(n)
  expect(await xipsActius(page)).toHaveLength(1)
  await expect(page).toHaveURL(new RegExp(`f_categoria=${valor}`))
  // Al volver a entrar con esa URL, el filtro sigue puesto.
  await page.reload()
  await expect(files).toHaveCount(n)
  await netejaFiltres(page)
  await expect(files).toHaveCount(total)
  await expect(page).not.toHaveURL(/f_categoria=/)
})

test('el ranking de una oferta con dos modalidades filtra por modalidad', async ({ page }) => {
  const m = motiuSalt('super_admin')
  test.skip(m !== null || !CLON, m ?? 'Necesita el clon para elegir la oferta')
  const oferta = sql(`select id from excedentes where estado in ('publicada','parcial')
    and cardinality(modalitats) > 1 order by created_at desc limit 1`).trim()
  test.skip(!oferta, 'No hay ninguna oferta abierta con dos modalidades en el clon')
  await entra(page, 'super_admin')
  await page.goto(`/equip/ofertes/${oferta}`)
  const filtre = page.locator('#od-filtre-modalitat')
  await expect(filtre).toBeVisible({ timeout: 20_000 })
  const opcions = await opcionsDe(filtre)
  expect(opcions.length).toBeGreaterThan(1)
})

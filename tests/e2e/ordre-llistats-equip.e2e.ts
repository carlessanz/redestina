// Filtros unificados y flechas en la cabecera (fase 3, 01-12-2026) en los listados del equipo que no
// son de servidor: Productes (Catàleg, Preus de referència, Càrregues), Albarans, Canalització,
// Plans, Projectes, Tancament y los donantes del detalle de un cierre. Contra el CLON, de solo
// lectura (nada se escribe), con el super_admin:
//
//   1. Preus: el panel nace plegado; «Estat: Validat» deja solo lo validado, con su chip y el
//      recuento; la flecha de «Producte» ordena en los dos sentidos.
//   2. Càrregues: «Font: Gencat» deja solo Gencat; al entrar manda «Baixada» descendente; la
//      flecha de «Data de la font» ordena en los dos sentidos.
//   3. Catàleg: «Cost de referència: Amb cost»; la flecha de «Producte» en los dos sentidos.
//   4. Albarans: el orden va en la URL y sobrevive al cambio de pestaña.
//   5. Canalització, Plans, Projectes, Tancament y donantes: el orden por defecto y una flecha en
//      los dos sentidos.
//   6. A 360 px, sin scroll horizontal, con el desplegable «Ordena» en lugar de las flechas escondidas.

import { expect, test } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import { entra, marcaFiltre, motiuSaltClon, netejaFiltres, obreFiltres, ordenaPer, sql, tancaFiltres, tria, xipsActius } from './ajuda'

const COLLATOR = new Intl.Collator('ca', { sensitivity: 'base', numeric: true })

/** ¿Los textos están en ese orden? (vacíos fuera: van siempre al final). */
function ordenat(textos: string[], dir: 'asc' | 'desc'): boolean {
  const t = textos.map((x) => x.trim()).filter((x) => x !== '' && x !== '—')
  for (let i = 1; i < t.length; i++) {
    const c = COLLATOR.compare(t[i - 1], t[i])
    if (dir === 'asc' ? c > 0 : c < 0) return false
  }
  return true
}

async function ariaSort(page: Page, col: string): Promise<string | null> {
  return page.getByTestId(`ordre-${col}`).first().locator('xpath=ancestor::th').getAttribute('aria-sort')
}

async function textos(loc: Locator): Promise<string[]> {
  return loc.allInnerTexts()
}

async function senseScrollHoritzontal(page: Page): Promise<{ doc: boolean; out: string[] }> {
  return page.evaluate(() => {
    const out: string[] = []
    const main = document.querySelector('main')
    if (main && main.scrollWidth > main.clientWidth + 1) out.push(`MAIN ${main.scrollWidth}>${main.clientWidth}`)
    for (const el of document.querySelectorAll('main *')) {
      const h = el as HTMLElement
      // Fuera los botones de `CapOrdenable`: su área táctil (`after:-inset-x-1`) suma 4 px al
      // `scrollWidth` sin ocupar sitio (pendiente en el componente común).
      if (h.closest('[data-testid^="ordre-"]')) continue
      if (h.clientWidth > 0 && h.scrollWidth > h.clientWidth + 1 && getComputedStyle(h).overflowX === 'visible') {
        out.push(`${h.tagName} ${h.scrollWidth}>${h.clientWidth} «${(h.textContent ?? '').slice(0, 40)}»`.slice(0, 160))
      }
    }
    // Una tabla que hace scroll dentro de su contenedor también cuenta (§2: sin scroll horizontal).
    for (const t of document.querySelectorAll('main table')) {
      const pare = t.parentElement as HTMLElement
      if (pare.scrollWidth > pare.clientWidth + 1) out.push(`TABLE ${pare.scrollWidth}>${pare.clientWidth}`)
    }
    return { doc: document.documentElement.scrollWidth > document.documentElement.clientWidth, out }
  })
}

test.beforeEach(({}, info) => {
  const motiu = motiuSaltClon('super_admin')
  test.skip(motiu !== null, motiu ?? '')
  test.skip(info.project.name !== 'escriptori', 'Només a escriptori (el mòbil es mesura a 360 px dins la prova)')
})

test('1 · Preus: el panel, un filtre amb el seu xip i l’ordre per producte', async ({ page }) => {
  const n = Number(sql(`select count(*) from preus_calcula_mes(2026, 9) where validat_eur_kg is not null`))
  const total = Number(sql(`select count(*) from preus_calcula_mes(2026, 9)`))
  test.skip(n < 2, 'Cal el setembre de 2026 validat al clon')
  await entra(page, 'super_admin')
  await page.goto('/equip/productes?pestanya=preus')
  await tria(page.getByTestId('preu-any'), '2026')
  await tria(page.getByTestId('preu-mes'), '9')
  await expect(page.getByTestId('preu-taula')).toBeVisible()
  // Nace plegado: el botón, sí; el panel, no.
  await expect(page.getByTestId('pf-boto')).toBeVisible()
  await expect(page.getByTestId('pf-panell')).toBeHidden()
  await marcaFiltre(page, 'estat', 'validat')
  expect((await xipsActius(page)).join(' | ')).toMatch(/Estat: Validat|Estado: Validado/)
  await expect(page.getByTestId('pf-recompte')).toHaveText(new RegExp(`${n} de ${total}`))
  await expect(page.locator('[data-producte]')).toHaveCount(n)
  // Las flechas de «Producte».
  expect(await ariaSort(page, 'producte')).toBe('none')
  expect(await ordenaPer(page, 'producte', 'asc')).toBe('ascending')
  expect(ordenat(await textos(page.locator('[data-producte] td:first-child a')), 'asc')).toBe(true)
  expect(await ordenaPer(page, 'producte', 'desc')).toBe('descending')
  expect(ordenat(await textos(page.locator('[data-producte] td:first-child a')), 'desc')).toBe(true)
  // «Neteja-ho tot» vuelve a todas.
  await netejaFiltres(page)
  await expect(page.locator('[data-producte]')).toHaveCount(total)
})

test('2 · Càrregues: «Font» al panel i l’ordre per data', async ({ page }) => {
  // La pantalla lee las 400 más recientes.
  const gencat = Number(sql(`select count(*) from (select font from preus_carregues order by created_at desc limit 400) x where font = 'gencat'`))
  test.skip(gencat === 0, 'Cap càrrega de Gencat al clon')
  await entra(page, 'super_admin')
  await page.goto('/equip/productes?pestanya=carregues')
  await expect(page.getByTestId('carregues-taula')).toBeVisible()
  // Al entrar, la más reciente primero: «Baixada» descendente.
  expect(await ariaSort(page, 'baixada')).toBe('descending')
  await marcaFiltre(page, 'font', 'gencat')
  expect((await xipsActius(page)).join(' | ')).toMatch(/Font: Gencat|Fuente: Gencat/)
  const files = page.locator('[data-carrega]')
  await expect(files).toHaveCount(gencat)
  for (const t of await textos(files.locator('td:first-child'))) expect(t).toContain('Gencat')
  expect(await ordenaPer(page, 'data_font', 'asc')).toBe('ascending')
  expect(await ordenaPer(page, 'data_font', 'desc')).toBe('descending')
  expect(await ariaSort(page, 'baixada')).toBe('none')
})

test('3 · Catàleg: «Amb cost» al panel i l’ordre per producte', async ({ page }) => {
  await entra(page, 'super_admin')
  await page.goto('/equip/productes')
  const noms = page.locator('table a.font-medium')
  await expect(noms.first()).toBeVisible()
  await marcaFiltre(page, 'cost', 'amb')
  expect((await xipsActius(page)).join(' | ')).toMatch(/Amb cost|Con coste/)
  await expect(page.getByTestId('pf-recompte')).toBeVisible()
  expect(await ordenaPer(page, 'producte', 'asc')).toBe('ascending')
  expect(ordenat(await textos(noms), 'asc')).toBe(true)
  expect(await ordenaPer(page, 'producte', 'desc')).toBe('descending')
  expect(ordenat(await textos(noms), 'desc')).toBe(true)
})

test('4 · Albarans: l’ordre a la URL, també en canviar de pestanya', async ({ page }) => {
  test.skip(Number(sql(`select count(*) from albaranes where numero_completo is not null`)) < 2, 'Calen albarans numerats')
  await entra(page, 'super_admin')
  await page.goto('/equip/albarans')
  // Solo los numerados: los borradores («Esborrany») van al final en los dos sentidos.
  const numeros = page.locator('tbody tr td:first-child a.font-medium').filter({ hasNotText: /^(Esborrany|Borrador)$/ })
  await expect(numeros.first()).toBeVisible()
  expect(await ordenaPer(page, 'numero', 'asc')).toBe('ascending')
  await expect(page).toHaveURL(/[?&]ordre=numero\.asc/)
  expect(ordenat(await textos(numeros), 'asc')).toBe(true)
  expect(await ordenaPer(page, 'numero', 'desc')).toBe('descending')
  expect(ordenat(await textos(numeros), 'desc')).toBe(true)
  await page.getByRole('tab', { name: /^Conciliats|^Conciliados/ }).click()
  await expect(page).toHaveURL(/[?&]tab=tancats/)
  await expect(page).toHaveURL(/[?&]ordre=numero\.desc/)
})

test('5 · Canalització, Plans, Projectes i Tancament: l’ordre per defecte i una fletxa', async ({ page }) => {
  await entra(page, 'super_admin')
  const casos: { ruta: string; defecte?: [string, string]; col: string }[] = [
    { ruta: '/equip/canalitzacio', col: 'ref' },
    { ruta: '/equip/plans', defecte: ['actualitzat', 'descending'], col: 'organitzacio' },
    { ruta: '/equip/projectes', defecte: ['codi', 'ascending'], col: 'espigolades' },
    { ruta: '/equip/tancament', defecte: ['exercici', 'descending'], col: 'valor' },
  ]
  for (const c of casos) {
    await page.goto(c.ruta)
    await page.waitForLoadState('networkidle')
    if (await page.getByTestId(`ordre-${c.col}`).count() === 0) continue // sin filas en el clon
    if (c.defecte) expect(await ariaSort(page, c.defecte[0]), c.ruta).toBe(c.defecte[1])
    expect(await ordenaPer(page, c.col, 'asc'), c.ruta).toBe('ascending')
    await expect(page, c.ruta).toHaveURL(new RegExp(`[?&]ordre=${c.col}\\.asc`))
    expect(await ordenaPer(page, c.col, 'desc'), c.ruta).toBe('descending')
    await expect(page, c.ruta).toHaveURL(new RegExp(`[?&]ordre=${c.col}\\.desc`))
  }
})

test('6 · Donants d’un tancament: ordre per valor', async ({ page }) => {
  const id = sql(`select cierre_id from cierres_donante where tipo = 'donacio' group by cierre_id having count(*) > 1 limit 1`)
  test.skip(!id, 'Cap tancament amb més d’un donant al clon')
  await entra(page, 'super_admin')
  await page.goto(`/equip/tancament/${id}`)
  await expect(page.getByTestId('ordre-valor')).toBeVisible()
  expect(await ariaSort(page, 'valor')).toBe('none')
  expect(await ordenaPer(page, 'valor', 'desc')).toBe('descending')
  expect(await ordenaPer(page, 'valor', 'asc')).toBe('ascending')
  await expect(page).toHaveURL(/[?&]ordre=valor\.asc/)
})

test('7 · A 360 px: sense scroll horitzontal i amb el desplegable «Ordena»', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 780 })
  await entra(page, 'super_admin')
  const rutes = [
    '/equip/productes', '/equip/productes?pestanya=preus', '/equip/productes?pestanya=carregues',
    '/equip/albarans', '/equip/canalitzacio', '/equip/plans', '/equip/projectes', '/equip/tancament',
  ]
  for (const ruta of rutes) {
    await page.goto(ruta)
    await page.waitForLoadState('networkidle')
    const d = await senseScrollHoritzontal(page)
    expect(d.doc, `${ruta}: la pàgina desborda`).toBe(false)
    expect(d.out, ruta).toEqual([])
    // Con el panel abierto (hoja) tampoco.
    if (await page.getByTestId('pf-boto').isVisible().catch(() => false)) {
      await obreFiltres(page)
      const f = await senseScrollHoritzontal(page)
      expect(f.doc, `${ruta} (filtres): la pàgina desborda`).toBe(false)
      await tancaFiltres(page)
    }
  }
  // El desplegable ordena igual que la flecha (Projectes: el nombre no tiene columna en móvil).
  await page.goto('/equip/projectes')
  await page.waitForLoadState('networkidle')
  const selector = page.getByTestId('ordre-selector')
  if (await selector.isVisible().catch(() => false) && await page.locator('[data-testid="proj-fila"]').count() > 1) {
    await tria(selector, 'nom.desc')
    await expect(page).toHaveURL(/[?&]ordre=nom\.desc/)
  }
})

test('8 · A 768, 1024 i 1280 px (amb el panell de filtres obert on n’hi ha), les taules no desborden', async ({ page }) => {
  await entra(page, 'super_admin')
  for (const ample of [768, 1024, 1280]) {
    await page.setViewportSize({ width: ample, height: 900 })
    for (const ruta of [
      '/equip/productes', '/equip/productes?pestanya=preus', '/equip/productes?pestanya=carregues',
      '/equip/albarans', '/equip/canalitzacio', '/equip/plans', '/equip/projectes', '/equip/tancament',
    ]) {
      await page.goto(ruta)
      await page.waitForLoadState('networkidle')
      const ambPanell = await page.getByTestId('pf-boto').isVisible().catch(() => false)
      // El panel lateral sale desde `lg`; por debajo es una hoja (no ocupa la página).
      if (ambPanell && ample >= 1024) await obreFiltres(page)
      const d = await senseScrollHoritzontal(page)
      expect(d.doc, `${ruta} a ${ample}: la pàgina desborda`).toBe(false)
      expect(d.out, `${ruta} a ${ample}`).toEqual([])
      // Con columnas escondidas por el panel, el desplegable «Ordena» está.
      const amagades = await page.locator('main table th').evaluateAll((ths) => ths.some((h) => getComputedStyle(h).display === 'none'))
      if (amagades) await expect(page.getByTestId('ordre-selector'), `${ruta} a ${ample}`).toBeVisible()
      // El panel se recuerda desplegado: se pliega para la ruta siguiente.
      if (ambPanell && ample >= 1024) await page.getByTestId('pf-boto').click()
    }
  }
})

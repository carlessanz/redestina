// Filtros unificados y orden por columna en los listados del equipo que tenían desplegables
// sueltos (fase 3 del plan de filtros, 01-12-2026): Convenis, Campanya de signatura,
// Diagnòstics, Documents (› Signatures y las demás tablas) y Missatgeria.
//
// Por pantalla: el panel nace plegado → «Filtres» → marcar una opción → chip y recuento («Mostrant
// n de m») cuadran con la tabla y con la base; la dimensión marcada conserva los contadores de sus
// otras opciones; ordenar por una columna en los dos sentidos (`aria-sort`) y que la tabla salga
// en ese orden. Además: Signatures nace con su filtro por defecto como chip («Neteja-ho tot» lo
// quita y vuelve al entrar), Missatgeria abre el panel como hoja sin romper el scroll de la lista,
// y ninguna pantalla desborda en horizontal.
//
// Solo lectura (los filtros se guardan en el navegador de la prueba). Contra el clon:
//
//   E2E_CLON=1 npx playwright test tests/e2e/llistats-equip.e2e.ts

import { expect, test, type Locator, type Page } from '@playwright/test'
import {
  entra, marcaFiltre, motiuSaltClon, netejaFiltres, obreFiltres, ordenaPer, sql, tancaFiltres, tria,
} from './ajuda'

test.describe.configure({ mode: 'serial' })

test.beforeEach(() => {
  const m = motiuSaltClon('super_admin')
  test.skip(m !== null, m ?? '')
})

const COLLATOR = new Intl.Collator('ca', { sensitivity: 'base', numeric: true })

/** El número de «Mostrant n de m» (o «n resultats»). */
async function recompte(page: Page, dins?: Locator): Promise<number> {
  const text = (await (dins ?? page).getByTestId('pf-recompte').first().textContent()) ?? ''
  return Number(text.replace(/\./g, '').match(/\d+/)?.[0] ?? NaN)
}

/** Los contadores de una faceta (valor → n), leídos de una vez. */
async function comptadors(page: Page, dim: string): Promise<Map<string, number>> {
  const parells = await page.locator(`[data-testid="pf-opcio"][data-dim="${dim}"]`).evaluateAll((els) => els.map((e) => [
    e.getAttribute('data-valor') ?? '',
    Number((e.querySelector('[data-testid="pf-n"]')?.textContent ?? '').replace(/\D/g, '')),
  ] as [string, number]))
  return new Map(parells)
}

/** Ningún desborde horizontal de la página. */
async function senseDesbord(page: Page): Promise<void> {
  const d = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(d, 'desbordament horitzontal').toBeLessThanOrEqual(0)
}

/** Los textos de la columna `i` (0 = la primera del DOM, también las escondidas) de una tabla. */
async function columna(taula: Locator, i: number): Promise<string[]> {
  return taula.locator('tbody tr').evaluateAll((files, idx) =>
    files.map((f) => ((f.querySelectorAll('td')[idx] as HTMLElement | undefined)?.querySelector('a, button, span')?.textContent ?? '').trim()), i)
}

/** ¿Están en ese orden? (Por parejas: los empates pueden salir en cualquier orden.) */
function esOrdenat(xs: string[], dir: 'asc' | 'desc'): boolean {
  return xs.every((x, i) => i === 0 || (dir === 'asc' ? COLLATOR.compare(xs[i - 1], x) <= 0 : COLLATOR.compare(xs[i - 1], x) >= 0))
}

test('Convenis: panell plegat, estat «vigent» amb xip i recompte; ordena per organització', async ({ page }) => {
  await entra(page, 'super_admin')
  await page.goto('/equip/convenis')
  const taula = page.getByTestId('conv-taula')
  await expect(taula).toBeVisible({ timeout: 30_000 })
  await netejaFiltres(page)
  await expect(page.getByTestId('pf-boto')).toBeVisible()
  await expect(page.getByTestId('pf-panell')).toHaveCount(0)
  const total = Number(sql('select count(*) from convenios'))
  await expect.poll(() => recompte(page)).toBe(total)

  await obreFiltres(page)
  const abans = await comptadors(page, 'estat')
  const vigents = Number(sql("select count(*) from convenios where estado = 'vigent'"))
  expect(abans.get('vigent'), 'cal algun conveni vigent al clon').toBe(vigents)
  await marcaFiltre(page, 'estat', 'vigent')
  await expect(page.locator('[data-testid="pf-xip"][data-id="estat:vigent"]')).toBeVisible()
  await expect.poll(() => recompte(page)).toBe(vigents)
  await expect(taula.locator('tbody tr')).toHaveCount(vigents)
  // La dimensión marcada se cuenta sin su propio filtro: las otras opciones conservan su número.
  await obreFiltres(page)
  expect(JSON.stringify([...(await comptadors(page, 'estat'))])).toBe(JSON.stringify([...abans]))
  await tancaFiltres(page)

  // Se recuerda al volver.
  await page.reload()
  await expect(page.locator('[data-testid="pf-xip"][data-id="estat:vigent"]')).toBeVisible({ timeout: 30_000 })

  // Orden por organización (2.ª columna del DOM), en los dos sentidos.
  expect(await ordenaPer(page, 'org', 'asc')).toBe('ascending')
  const asc = await columna(taula, 1)
  expect(esOrdenat(asc, 'asc'), asc.join(' | ')).toBe(true)
  expect(await ordenaPer(page, 'org', 'desc')).toBe('descending')
  const desc = await columna(taula, 1)
  expect(esOrdenat(desc, 'desc'), desc.join(' | ')).toBe(true)
  expect([...desc].sort()).toEqual([...asc].sort())
  await senseDesbord(page)

  await netejaFiltres(page)
  await expect(page.getByTestId('pf-xip')).toHaveCount(0)
  await expect.poll(() => recompte(page)).toBe(total)
})

test('Diagnòstics: filtre d’estat al panell i ordre per organització', async ({ page }) => {
  await entra(page, 'super_admin')
  await page.goto('/equip/diagnostics')
  const taula = page.getByTestId('diagl-taula')
  await expect(taula).toBeVisible({ timeout: 30_000 })
  await netejaFiltres(page)
  await expect(page.getByTestId('pf-panell')).toHaveCount(0)
  await obreFiltres(page)
  const facetes = await comptadors(page, 'estat')
  const [estat, n] = [...facetes.entries()].find(([, x]) => x > 0) ?? ['', 0]
  expect(n, 'cal algun diagnòstic al clon').toBeGreaterThan(0)
  await marcaFiltre(page, 'estat', estat)
  await expect(page.locator(`[data-testid="pf-xip"][data-id="estat:${estat}"]`)).toBeVisible()
  await expect.poll(() => recompte(page)).toBe(n)
  await expect(taula.locator('tbody tr')).toHaveCount(n)
  await netejaFiltres(page)

  expect(await ordenaPer(page, 'org', 'asc')).toBe('ascending')
  const asc = await columna(taula, 0)
  expect(esOrdenat(asc, 'asc'), asc.join(' | ')).toBe(true)
  expect(await ordenaPer(page, 'org', 'desc')).toBe('descending')
  const desc = await columna(taula, 0)
  expect(esOrdenat(desc, 'desc'), desc.join(' | ')).toBe(true)
  await senseDesbord(page)
})

test('Documents: Signatures neix amb «Rebudes» com a xip; les taules ordenen per columna', async ({ page }) => {
  await entra(page, 'super_admin')
  await page.goto('/equip/documents?tab=signatures')
  const xip = page.locator('[data-testid="pf-xip"][data-id="estat:signat"]')
  // Al entrar sin nada guardado: el filtro por defecto, como chip.
  await page.evaluate(() => localStorage.removeItem('redestina-filtres:equip-documents-signatures:v2'))
  await page.reload()
  await expect(xip).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('pf-panell')).toHaveCount(0)
  const ambDefecte = await recompte(page)
  // «Neteja-ho tot» lo quita: salen todas («Mostrant n de n»), que son al menos las de antes.
  await netejaFiltres(page)
  await expect(page.getByTestId('pf-xip')).toHaveCount(0)
  await expect.poll(async () => {
    const [n, m] = ((await page.getByTestId('pf-recompte').first().textContent()) ?? '').replace(/\./g, '').match(/\d+/g) ?? []
    return n !== undefined && n === m && Number(n) >= ambDefecte
  }).toBe(true)
  // …y vuelve al entrar otra vez.
  await page.reload()
  await expect(xip).toBeVisible({ timeout: 30_000 })

  // «Tots»: nace ordenada por fecha, la más reciente primero; se puede ordenar por número.
  await page.goto('/equip/documents')
  await expect(page.getByTestId('ordre-numero').first()).toBeVisible({ timeout: 30_000 })
  const th = (col: string) => page.getByTestId(`ordre-${col}`).first().locator('xpath=ancestor::th')
  await expect(th('numero')).toHaveAttribute('aria-sort', 'none')
  // `ordre-data` existe aunque esté escondida en móvil: su `aria-sort` lo dice igual.
  await expect(th('data')).toHaveAttribute('aria-sort', 'descending')
  const taula = page.locator('table').first()
  expect(await ordenaPer(page, 'numero', 'asc')).toBe('ascending')
  const asc = (await columna(taula, 0)).filter((x) => x !== '—')
  expect(esOrdenat(asc, 'asc'), asc.join(' | ')).toBe(true)
  expect(await ordenaPer(page, 'numero', 'desc')).toBe('descending')
  await expect(th('data')).toHaveAttribute('aria-sort', 'none')
  await senseDesbord(page)
})

test('Campanya: la vista segueix sent un selector; comarca al panell; ordre per organització', async ({ page }) => {
  await entra(page, 'super_admin')
  await page.goto('/equip/convenis/campanya')
  await expect(page.getByTestId('camp-vista')).toBeVisible({ timeout: 30_000 })
  await tria(page.getByTestId('camp-vista'), 'totes')
  const taula = page.getByTestId('camp-taula')
  await expect(taula).toBeVisible({ timeout: 30_000 })
  await netejaFiltres(page)
  const total = await recompte(page)
  await obreFiltres(page)
  const comarques = await comptadors(page, 'comarca')
  const [comarca, n] = [...comarques.entries()].filter(([v, x]) => v !== '' && x > 0).sort((a, b) => a[1] - b[1])[0] ?? ['', 0]
  expect(n, 'cal alguna fitxa amb comarca al clon').toBeGreaterThan(0)
  await marcaFiltre(page, 'comarca', comarca)
  await expect.poll(() => recompte(page)).toBe(n)
  await expect(taula.locator('tbody tr')).toHaveCount(n)
  await netejaFiltres(page)
  await expect.poll(() => recompte(page)).toBe(total)

  // Nace por nombre (ascendente); al revés con un clic.
  const th = page.getByTestId('ordre-org').last().locator('xpath=ancestor::th')
  await expect(th).toHaveAttribute('aria-sort', 'ascending')
  expect(await ordenaPer(page, 'org', 'desc', taula)).toBe('descending')
  const desc = await columna(taula, 1)
  expect(esOrdenat(desc, 'desc'), desc.join(' | ')).toBe(true)
  await senseDesbord(page)
})

test('Missatgeria: el panell s’obre com a fulla; consentiment «sí» filtra la llista i aquesta segueix fent scroll', async ({ page }) => {
  await entra(page, 'super_admin')
  await page.goto('/equip/missatgeria')
  const llista = page.getByTestId('msg-llista')
  await expect(page.getByTestId('msg-contacte').first()).toBeVisible({ timeout: 30_000 })
  await netejaFiltres(page)
  const total = Number(sql('select count(*) from wa_contacts'))
  await expect(page.getByTestId('msg-contacte')).toHaveCount(total)

  // Siempre hoja, también en escritorio: el botón abre un diálogo lateral, no una columna.
  await obreFiltres(page)
  await expect(page.getByRole('dialog')).toBeVisible()
  await marcaFiltre(page, 'consentiment', 'si')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  const ambOptIn = Number(sql('select count(*) from wa_contacts where opt_in'))
  await expect(page.locator('[data-testid="pf-xip"][data-id="consentiment:si"]')).toBeVisible()
  await expect(page.getByTestId('msg-contacte')).toHaveCount(ambOptIn)
  await expect.poll(() => recompte(page)).toBe(ambOptIn)

  // El contrato de alturas: la lista es la que scrollea, con sitio dentro de la columna.
  const caixa = await llista.evaluate((e) => ({ h: e.clientHeight, oy: getComputedStyle(e).overflowY }))
  expect(caixa.h).toBeGreaterThan(100)
  expect(caixa.oy).toBe('auto')
  await senseDesbord(page)
  await netejaFiltres(page)
  await expect(page.getByTestId('msg-contacte')).toHaveCount(total)
})

test('360 px: cap de les pantalles desborda', async ({ page }, info) => {
  test.skip(info.project.name !== 'mobil', 'Només a mòbil')
  await page.setViewportSize({ width: 360, height: 780 })
  await entra(page, 'super_admin')
  for (const ruta of ['/equip/convenis', '/equip/convenis/campanya', '/equip/diagnostics', '/equip/documents?tab=signatures', '/equip/documents', '/equip/missatgeria']) {
    await page.goto(ruta)
    await expect(page.getByTestId('pf-boto').or(page.getByTestId('ordre-numero')).first()).toBeVisible({ timeout: 30_000 })
    await page.waitForLoadState('networkidle')
    await senseDesbord(page)
    // Y ningún hijo del contenido más ancho que su contenedor (AGENTS.md §2).
    const desbordats = await page.evaluate(() => [...document.querySelectorAll('main *')]
      // (Fuera los botones de las cabeceras que ordenan: su área táctil es un `::after` que
      // sobresale 4 px a cada lado sin ocupar sitio, a propósito —`CapOrdenable`—.)
      .filter((e) => e instanceof HTMLElement && e.offsetParent !== null && e.scrollWidth > e.clientWidth + 1
        && !(e.getAttribute('data-testid') ?? '').startsWith('ordre-')
        && getComputedStyle(e).overflowX === 'visible' && e.clientWidth > 0)
      .map((e) => `${e.tagName}.${(e as HTMLElement).className.toString().slice(0, 60)}`).slice(0, 5))
    expect(desbordats, `${ruta}: fills que desborden`).toEqual([])
  }
})

test('escriptori amb el panell obert (1024 i 1280 px): les taules no desborden', async ({ page }, info) => {
  test.skip(info.project.name !== 'escriptori', 'El panell lateral és d’escriptori')
  await entra(page, 'super_admin')
  for (const ample of [1024, 1280]) {
    await page.setViewportSize({ width: ample, height: 900 })
    for (const ruta of ['/equip/convenis', '/equip/convenis/campanya', '/equip/diagnostics', '/equip/documents?tab=signatures']) {
      await page.goto(ruta)
      await expect(page.getByTestId('pf-boto')).toBeVisible({ timeout: 30_000 })
      if (ruta.endsWith('signatures')) await netejaFiltres(page)
      await obreFiltres(page)
      await expect(page.getByTestId('pf-panell')).toBeVisible()
      await page.waitForLoadState('networkidle')
      await senseDesbord(page)
      const desbordats = await page.evaluate(() => [...document.querySelectorAll('main table, main table *')]
        .filter((e) => e instanceof HTMLElement && e.offsetParent !== null && e.scrollWidth > e.clientWidth + 1
          && !(e.getAttribute('data-testid') ?? '').startsWith('ordre-') && getComputedStyle(e).overflowX === 'visible' && e.clientWidth > 0)
        .map((e) => `${e.tagName}.${(e as HTMLElement).className.toString().slice(0, 60)}`).slice(0, 5))
      expect(desbordats, `${ruta} a ${ample} px: taula que desborda`).toEqual([])
      // La tabla cabe en su columna (el contenedor no scrollea en horizontal).
      const taulaCap = await page.locator('main table').first().evaluate((t) => {
        const pare = t.parentElement as HTMLElement
        return pare.scrollWidth <= pare.clientWidth + 1
      })
      expect(taulaCap, `${ruta} a ${ample} px`).toBe(true)
    }
  }
})

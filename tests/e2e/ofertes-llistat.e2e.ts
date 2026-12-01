// El listado de ofertas del equipo (`/equip/ofertes`). Desde la fase 4 (25-11-2026): la
// DISPONIBILIDAD como columna y como orden por defecto (las vencidas sin resolver arriba, después
// la que se acaba antes y sin fecha al final), sin la referencia (`E-…`, que vive en el detalle y
// el buscador sigue encontrando), el ofertante con más presencia y el badge «Espigolada». SIN
// receptores en el listado (van en el detalle).
//
// FILTROS UNIFICADOS (01-12-2026): el panel lateral (plegado al entrar), flechas en todas las
// cabeceras y exportar a Excel y PDF exactamente lo que se ve. Las pestañas vivas filtran y ordenan
// en el navegador; el Històric, en la base (`ofertes_historic_llistat`).
//
// Las primeras pruebas son de solo lectura y corren contra el clon o contra producción; las de
// filtros y exportación comparan con la base, así que piden el clon y el escritorio:
//
//   E2E_CLON=1 npx playwright test tests/e2e/ofertes-llistat.e2e.ts

import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inflateSync } from 'node:zlib'
import readXlsxFile from 'read-excel-file/node'
import { PDFDocument } from 'pdf-lib'
import { expect, test, type Page } from '@playwright/test'
import { entra, marcaFiltre, motiuSalt, motiuSaltClon, obreFiltres, ordenaPer, sql, xipsActius } from './ajuda'

test.beforeEach(() => {
  const m = motiuSalt('super_admin')
  test.skip(m !== null, m ?? '')
})

/** «dd/mm/aaaa» → «aaaa-mm-dd»; «—» (sin fecha) → ''. */
const iso = (d: string) => (/^\d{2}\/\d{2}\/\d{4}$/.test(d.trim()) ? d.trim().split('/').reverse().join('-') : '')

/** Las fechas de la columna «Disponibilitat», con la marca de vencida sin resolver. */
async function disponibilitats(page: Page): Promise<{ data: string; vencuda: boolean }[]> {
  const celles = page.getByTestId('oferta-disponibilitat')
  const n = await celles.count()
  const out: { data: string; vencuda: boolean }[] = []
  for (let i = 0; i < n; i++) {
    const c = celles.nth(i)
    out.push({ data: iso(await c.innerText()), vencuda: (await c.getAttribute('data-vencuda')) !== null })
  }
  return out
}

test('cada fila dice hasta cuándo, quién la hizo, cuánto había y cuánto se ha colocado', async ({ page }, info) => {
  await entra(page, 'super_admin')
  await page.goto('/equip/ofertes')
  const files = page.locator('tbody tr')
  await expect(files.first()).toBeVisible()
  const primera = files.first()

  // La cantidad inicial siempre a la vista; la referencia ya no se pinta en ninguna fila.
  await expect(primera.getByTestId('oferta-kg-oferts')).toContainText(/kg (oferts|ofrecidos)/)
  await expect(page.locator('tbody')).not.toContainText(/\bE-(\d{6}|E2E)-/)

  // Filtros unificados: el panel nace plegado y el buscador está a la vista.
  await expect(page.getByTestId('pf-boto')).toBeVisible()
  await expect(page.getByTestId('pf-panell')).toBeHidden()
  await expect(page.getByTestId('pf-cerca')).toBeVisible()
  // El aviso de la exportación, antes de pulsar nada.
  await expect(page.getByTestId('exp-avis')).toContainText(/S’exportaran|Se exportarán|S’exportarà|Se exportará/)

  if (info.project.name === 'escriptori') {
    const caps = await page.locator('thead th:visible').allInnerTexts()
    expect(caps.some((c) => /^(Disponibilitat|Disponibilidad)/.test(c.trim()))).toBe(true)
    expect(caps.join('|')).not.toMatch(/Referència|Referencia|Receptor|Entitat receptora|Entidad receptora/i)
    await expect(primera.getByTestId('oferta-disponibilitat')).toBeVisible()
    await expect(primera.getByTestId('oferta-kg-sortida')).toContainText(/\d.* de .*\d.* kg (amb sortida|con salida)/)
    await expect(primera.getByTestId('oferta-kg-falten')).toContainText(/falten|faltan|complet/)
    await expect(primera.getByRole('progressbar')).toHaveAttribute('aria-valuenow', /^\d+$/)
    // Flechas en todas las cabeceras menos la de la acción.
    await expect(page.locator('thead th:visible [data-testid^="ordre-"]')).toHaveCount(5)
  } else {
    // En móvil la disponibilidad va bajo el producto, y el orden es un desplegable.
    await expect(primera).toContainText(/Disponible (fins|hasta)|Sense data de disponibilitat|Sin fecha de disponibilidad/)
    await expect(page.getByTestId('ordre-selector')).toBeVisible()
  }

  // Sin scroll horizontal, en cualquier ancho (la página y ningún hijo de la tarjeta).
  const desborda = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)
  expect(desborda).toBe(false)
})

test('por defecto, por disponibilidad: las vencidas sin resolver arriba; la cabecera invierte', async ({ page }, info) => {
  test.skip(info.project.name !== 'escriptori', 'La cabecera ordenable solo está desde `md`')
  await entra(page, 'super_admin')
  await page.goto('/equip/ofertes?tab=esborranys')
  await expect(page).toHaveURL(/tab=esborranys/)
  await page.goto('/equip/ofertes')
  await expect(page.locator('tbody tr').first()).toBeVisible()

  const boto = page.getByTestId('ordre-disponibilitat')
  const cap = boto.locator('xpath=ancestor::th')
  await expect(cap).toHaveAttribute('aria-sort', 'ascending')

  const asc = await disponibilitats(page)
  // Las vencidas sin resolver forman el primer tramo; después, las fechas en orden ascendente y
  // las que no tienen fecha, al final.
  const primeraNoVencuda = asc.findIndex((x) => !x.vencuda)
  const tram = primeraNoVencuda === -1 ? [] : asc.slice(primeraNoVencuda)
  expect(tram.every((x) => !x.vencuda)).toBe(true)
  const ambData = tram.filter((x) => x.data).map((x) => x.data)
  expect(ambData).toEqual([...ambData].sort())
  const primeraSense = tram.findIndex((x) => !x.data)
  if (primeraSense !== -1) expect(tram.slice(primeraSense).every((x) => !x.data)).toBe(true)

  // Un clic: la más lejana arriba (sin fecha, siempre al final).
  await boto.click()
  await expect(cap).toHaveAttribute('aria-sort', 'descending')
  const desc = (await disponibilitats(page)).filter((x) => x.data).map((x) => x.data)
  expect(desc).toEqual([...desc].sort().reverse())
  await boto.click()
  await expect(cap).toHaveAttribute('aria-sort', 'ascending')

  // El Històric ordena por su fecha de cierre (la última arriba): es su primera columna.
  await page.getByRole('tab', { name: /Històric|Histórico/ }).click()
  await expect(page).toHaveURL(/tab=historic/)
  await expect(page.getByTestId('ordre-tancada').locator('xpath=ancestor::th')).toHaveAttribute('aria-sort', 'descending')
  await expect(page.getByTestId('ordre-disponibilitat').locator('xpath=ancestor::th')).toHaveAttribute('aria-sort', 'none')
})

test('el buscador sigue encontrando una oferta por su referencia', async ({ page }) => {
  await entra(page, 'super_admin')
  await page.goto('/equip/ofertes')
  const primera = page.locator('tbody tr').first()
  await expect(primera).toBeVisible()
  // La referencia de la primera fila, leída del detalle (el listado ya no la enseña).
  await primera.locator('button, a').filter({ hasText: /\S/ }).first().click()
  await expect(page).toHaveURL(/\/equip\/ofertes\/[0-9a-f-]{36}/)
  // El título del detalle es la referencia (`<h1><code>E-…</code></h1>`).
  const ref = (await page.locator('h1 code').first().textContent().catch(() => null))?.trim()
  test.skip(!ref, 'La primera oferta no té referència visible (esborrany)')
  await page.goBack()
  await page.getByRole('searchbox').fill(ref!)
  await expect(page.locator('tbody tr')).toHaveCount(1)
})

test('el filtro de tipus d\'operació deja solo las espigolades, con su badge', async ({ page }) => {
  await entra(page, 'super_admin')
  await page.goto('/equip/ofertes')
  await expect(page.locator('tbody tr').first()).toBeVisible()
  await obreFiltres(page)
  const opcio = page.locator('[data-testid="pf-opcio"][data-dim="tipus_operacio"][data-valor="espigolada"]')
  const hiHa = await opcio.count()
  test.skip(hiHa === 0, 'Cap oferta activa d\'espigolada al clon')
  await marcaFiltre(page, 'tipus_operacio', 'espigolada')
  const files = page.locator('tbody tr')
  await expect(files.first()).toBeVisible()
  const n = await files.count()
  await expect(page.getByTestId('oferta-espigolada')).toHaveCount(n)
  expect(await xipsActius(page)).toHaveLength(1)
  await page.getByTestId('pf-neteja').click()
})

test('clicar el título abre el detalle de la oferta, donde van los receptores', async ({ page }) => {
  await entra(page, 'super_admin')
  await page.goto('/equip/ofertes')
  const primera = page.locator('tbody tr').first()
  await expect(primera).toBeVisible()
  await primera.locator('button, a').filter({ hasText: /\S/ }).first().click()
  await expect(page).toHaveURL(/\/equip\/ofertes\/[0-9a-f-]{36}/)
})

// ---------------------------------------------------------------------------------------------
// Filtros, orden y exportación contra la base del clon (escritorio: el panel lateral es de `lg`)
// ---------------------------------------------------------------------------------------------

const ESTATS_ACTIUS = ['borrador', 'pendent_validacio', 'publicada', 'parcial', 'bloqueada', 'no_colocada']
const COLLATOR = new Intl.Collator('ca', { sensitivity: 'base', numeric: true })
const lit = (s: string) => `'${s.replace(/'/g, "''")}'`

/** Los contadores de una faceta (valor → n), leídos de una vez. */
async function comptadors(page: Page, dim: string): Promise<Map<string, number>> {
  const parells = await page.locator(`[data-testid="pf-opcio"][data-dim="${dim}"]`).evaluateAll((els) => els.map((e) => [
    e.getAttribute('data-valor') ?? '',
    Number((e.querySelector('[data-testid="pf-n"]')?.textContent ?? '').replace(/\D/g, '')),
  ] as [string, number]))
  return new Map(parells)
}

/** El producto de cada fila, como se ve («Pera · Conference»), en el orden de la tabla. */
function productesTaula(page: Page): Promise<string[]> {
  return page.getByTestId('oferta-producte').allInnerTexts().then((xs) => xs.map((x) => x.trim()))
}

/** El número de «Mostrant N de M». */
async function recompte(page: Page): Promise<{ n: number; m: number }> {
  const text = (await page.getByTestId('pf-recompte').innerText()).replace(/\./g, '')
  const [n, m] = (text.match(/\d+/g) ?? []).map(Number)
  return { n, m }
}

/** Los textos que dibuja un PDF de pdf-lib (Helvetica estándar, WinAnsi ≈ latin1). */
function textosPdf(bytes: Buffer): string[] {
  const raw = bytes.toString('latin1')
  const out: string[] = []
  const re = /stream\r?\n/g
  let m: RegExpExecArray | null
  while ((m = re.exec(raw)) !== null) {
    const inici = m.index + m[0].length
    const fi = raw.indexOf('endstream', inici)
    if (fi < 0) break
    let contingut: string
    try {
      contingut = inflateSync(bytes.subarray(inici, fi)).toString('latin1')
    } catch {
      continue
    }
    for (const t of contingut.matchAll(/<([0-9A-Fa-f]*)>\s*Tj/g)) out.push(Buffer.from(t[1], 'hex').toString('latin1'))
  }
  return out
}

/** Descarga el Excel y devuelve los productos («Pera · X») de la hoja de datos, en su orden. */
async function productesExcel(page: Page, prefix: string): Promise<string[]> {
  const dir = mkdtempSync(join(tmpdir(), 'ofertes-exp-'))
  const [xlsx] = await Promise.all([page.waitForEvent('download'), page.getByTestId('exp-excel').click()])
  expect(xlsx.suggestedFilename()).toMatch(new RegExp(`^${prefix}-\\d{4}-\\d{2}-\\d{2}\\.xlsx$`))
  const cami = join(dir, xlsx.suggestedFilename())
  await xlsx.saveAs(cami)
  const fulles = await readXlsxFile(cami)
  const dades = fulles[0].data
  const cap = dades[0].map(String)
  const iProd = cap.findIndex((c) => /^(Producte|Producto)$/.test(c))
  const iVar = cap.findIndex((c) => /^(Varietat|Variedad)$/.test(c))
  expect(iProd).toBeGreaterThanOrEqual(0)
  expect(iVar).toBeGreaterThanOrEqual(0)
  return dades.slice(1).filter((r) => r.some((c) => c !== null)).map((r) =>
    `${r[iProd] === null ? '—' : String(r[iProd])}${r[iVar] ? ` · ${String(r[iVar])}` : ''}`)
}

/** Descarga el PDF, lo abre y devuelve sus textos. */
async function textosPdfDescarregat(page: Page, prefix: string): Promise<string[]> {
  const dir = mkdtempSync(join(tmpdir(), 'ofertes-pdf-'))
  const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByTestId('exp-pdf').click()])
  expect(pdf.suggestedFilename()).toMatch(new RegExp(`^${prefix}-\\d{4}-\\d{2}-\\d{2}\\.pdf$`))
  const cami = join(dir, pdf.suggestedFilename())
  await pdf.saveAs(cami)
  const bytes = readFileSync(cami)
  expect((await PDFDocument.load(bytes)).getPageCount()).toBeGreaterThanOrEqual(1)
  return textosPdf(bytes)
}

test.describe('filtros, orden y exportación (clon, escritorio)', () => {
  test.beforeEach(({}, info) => {
    const m = motiuSaltClon('super_admin')
    test.skip(m !== null, m ?? '')
    test.skip(info.project.name !== 'escriptori', 'El panell lateral és d’escriptori')
  })

  test('Actives: dos comarcas y una modalidad; chips, recuento y filas cuadran con la base; Producte en los dos sentidos; Excel y PDF con esas filas', async ({ page }) => {
    await entra(page, 'super_admin')
    await page.goto('/equip/ofertes')
    await expect(page.locator('tbody tr').first()).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId('pf-panell')).toHaveCount(0)
    await obreFiltres(page)

    // Las dos comarcas con más ofertas activas.
    const comarques = [...(await comptadors(page, 'comarca')).entries()]
      .filter(([v, n]) => v !== '' && n > 0).slice(0, 2).map(([v]) => v)
    test.skip(comarques.length < 2, 'Cal que el clon tingui ofertes actives a dues comarques')
    for (const c of comarques) await marcaFiltre(page, 'comarca', c, { tanca: false })
    // Una modalidad que dé resultado con esas comarcas.
    await expect(page.locator('[data-testid="pf-opcio"][data-dim="modalitat"]').first()).toBeVisible()
    const mods = [...(await comptadors(page, 'modalitat')).entries()].filter(([v, n]) => v !== '' && n > 0)
    expect(mods.length).toBeGreaterThan(0)
    const [modalitat, nMod] = mods[0]
    await marcaFiltre(page, 'modalitat', modalitat, { tanca: false })

    // Tres chips; el recuento, la tabla, el contador de la modalidad y la base dicen lo mismo.
    expect(await xipsActius(page)).toHaveLength(3)
    await expect(page.getByTestId('pf-boto')).toBeVisible()
    const files = page.locator('tbody tr')
    await expect(files).toHaveCount(nMod)
    const { n, m } = await recompte(page)
    expect(n).toBe(nMod)
    const base = Number(sql(`select count(*) from excedentes
      where estado in (${ESTATS_ACTIUS.map(lit).join(',')})
        and comarca in (${comarques.map(lit).join(',')})
        and (case when cardinality(modalitats) > 0 then modalitats else array[modalitat] end) && array[${lit(modalitat)}, 'totes']`))
    expect(n).toBe(base)
    expect(m).toBe(Number(sql(`select count(*) from excedentes where estado in (${ESTATS_ACTIUS.map(lit).join(',')})`)))

    // Producto, ascendente y descendente (la flecha y el orden real de las filas).
    expect(await ordenaPer(page, 'producte', 'asc')).toBe('ascending')
    await expect(page).toHaveURL(/ordre=producte\.asc/)
    await expect(page.getByTestId('ordre-disponibilitat').locator('xpath=ancestor::th')).toHaveAttribute('aria-sort', 'none')
    const asc = await productesTaula(page)
    expect(asc).toEqual([...asc].sort(COLLATOR.compare))
    expect(await ordenaPer(page, 'producte', 'desc')).toBe('descending')
    const desc = await productesTaula(page)
    expect(desc).toEqual([...asc].sort(COLLATOR.compare).reverse())

    // El aviso, a la vista antes de pulsar; Excel y PDF con exactamente esas filas y ese orden.
    await expect(page.getByTestId('exp-avis')).toContainText(String(n))
    await expect(page.getByTestId('exp-avis')).toContainText(/filtres actuals|filtros actuales/)
    expect(await productesExcel(page, 'ofertes-actives')).toEqual(desc)
    const textos = await textosPdfDescarregat(page, 'ofertes-actives')
    expect(textos.some((x) => x.includes(n === 1 ? '1 fila' : `${n} files`))).toBe(true)

    // «Neteja-ho tot» devuelve todas.
    await page.getByTestId('pf-neteja').click()
    await expect(files).toHaveCount(m)
  })

  test('Històric: filtros y orden en la base; Producte en los dos sentidos; Excel y PDF con todas las filas filtradas', async ({ page }) => {
    await entra(page, 'super_admin')
    await page.goto('/equip/ofertes?tab=historic')
    await expect(page.locator('tbody tr').first()).toBeVisible({ timeout: 30_000 })
    await expect(page.getByTestId('pf-panell')).toHaveCount(0)
    await obreFiltres(page)
    await expect(page.locator('[data-testid="pf-opcio"][data-dim="comarca"]').first()).toBeVisible({ timeout: 30_000 })

    const comarques = [...(await comptadors(page, 'comarca')).entries()]
      .filter(([v, n]) => v !== '' && n > 0).slice(0, 2).map(([v]) => v)
    expect(comarques.length).toBeGreaterThan(0)
    for (const c of comarques) await marcaFiltre(page, 'comarca', c, { tanca: false })
    await page.waitForLoadState('networkidle')
    const mods = [...(await comptadors(page, 'modalitat')).entries()].filter(([v, n]) => v !== '' && n > 0)
    expect(mods.length).toBeGreaterThan(0)
    const [modalitat, nMod] = mods[0]
    await marcaFiltre(page, 'modalitat', modalitat, { tanca: false })
    await page.waitForLoadState('networkidle')

    const filtres = JSON.stringify({ comarca: comarques, modalitat: [modalitat] })
    const total = Number(sql(`select (public.ofertes_historic_llistat(${lit(filtres)}::jsonb, null, 1, 0))->>'total'`))
    expect(total).toBe(nMod)
    expect(await xipsActius(page)).toHaveLength(comarques.length + 1)
    await expect.poll(async () => (await recompte(page)).n).toBe(total)
    await expect(page.locator('tbody tr')).toHaveCount(Math.min(total, 25))

    /** Los productos que da la base para un orden (como se ven en la tabla). */
    const productesBase = (ordre: string, limit = 25) => {
      const out = sql(`select coalesce(string_agg(coalesce(f->>'producto', '—') || coalesce(' · ' || nullif(f->>'variedad', ''), ''), '|' order by o), '')
        from jsonb_array_elements((public.ofertes_historic_llistat(${lit(filtres)}::jsonb, ${lit(ordre)}, ${limit}, 0))->'files') with ordinality x(f, o)`)
      return out === '' ? [] : out.split('|')
    }
    // Por defecto, el último cierre arriba.
    await expect(page.getByTestId('ordre-tancada').locator('xpath=ancestor::th')).toHaveAttribute('aria-sort', 'descending')
    await expect.poll(() => productesTaula(page)).toEqual(productesBase('tancada_desc'))
    // Producto, en los dos sentidos: lo ordena la base.
    expect(await ordenaPer(page, 'producte', 'asc')).toBe('ascending')
    await expect(page).toHaveURL(/ordre_h=producte\.asc/)
    await expect.poll(() => productesTaula(page)).toEqual(productesBase('producte_asc'))
    expect(await ordenaPer(page, 'producte', 'desc')).toBe('descending')
    await expect.poll(() => productesTaula(page)).toEqual(productesBase('producte_desc'))

    // Exportar: TODAS las filas filtradas (no solo la página), en el orden de la tabla.
    await expect(page.getByTestId('exp-avis')).toContainText(String(total))
    expect(await productesExcel(page, 'ofertes-historic')).toEqual(productesBase('producte_desc', 1000))
    const textos = await textosPdfDescarregat(page, 'ofertes-historic')
    expect(textos.some((x) => x.includes(total === 1 ? '1 fila' : `${total} files`))).toBe(true)

    // Un enlace con el orden de antes (`recent`/`antiga`) se entiende.
    await page.goto('/equip/ofertes?tab=historic&ordre_h=antiga')
    await expect(page.getByTestId('ordre-tancada').locator('xpath=ancestor::th')).toHaveAttribute('aria-sort', 'ascending', { timeout: 30_000 })
  })
})

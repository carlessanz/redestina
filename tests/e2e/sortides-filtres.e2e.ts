// «Entrades i sortides» analizable (fase 5 del feedback Dani & Sebas, 4.3-4.4, 30-11-2026):
//
//   1. Panel lateral de filtros tipo tienda online: marcar DOS comarcas → la faceta de comarca
//      conserva los contadores de todas (se cuenta sin su propio filtro); marcar una modalidad → el
//      total cuadra con la suma de los contadores de las comarcas marcadas, con el contador de la
//      modalidad, con la tabla y con la base (`sortides_llistat`).
//   2. Quitar un chip devuelve el total de antes.
//   3. Elegir columnas (responsable, família) y que aparezcan; se recuerdan al volver.
//   4. «Exporta a Excel»: el fichero lleva SOLO las filas filtradas (y las cinco hojas).
//   5. (01-12-2026) Flechas en la cabecera: ordenar por una columna en los dos sentidos (`aria-sort`
//      y el orden real de las filas, el de `sortides_llistat`), y los enlaces de antes (`?ordre=kg_desc`).
//   6. (01-12-2026) Excel y PDF con un filtro y un orden: el aviso dice cuántas filas saldrán, el
//      Excel las lleva todas en el orden de la tabla y el PDF se abre, dice cuántas son y no trae
//      ninguna de otra modalidad.
//
// Solo lectura en la base, pero cuenta con las salidas del clon (varias comarcas y modalidades),
// así que corre contra el clon y en escritorio (el panel lateral es de `lg`; nace plegado):
//
//   E2E_CLON=1 npx playwright test tests/e2e/sortides-filtres.e2e.ts --project escriptori

import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { inflateSync } from 'node:zlib'
import readXlsxFile from 'read-excel-file/node'
import { PDFDocument } from 'pdf-lib'
import { expect, test, type Page } from '@playwright/test'
import { entra, motiuSaltClon, obreFiltres, sql } from './ajuda'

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

/** Los productos de la página de la tabla, en el orden en que se ven («—» = sin producto). */
function productesTaula(page: Page): Promise<string[]> {
  return page.locator('[data-testid="es-fila"] td[data-col="producte"] > button')
    .evaluateAll((els) => els.map((e) => (e.textContent ?? '').trim()))
}

/** Los productos que da la base para unos filtros y un orden (`p_ordre`), los `limit` primeros. */
function productesBase(filtres: object, ordre: string, limit = 25): string[] {
  const f = JSON.stringify(filtres).replace(/'/g, "''")
  const out = sql(`select coalesce(string_agg(coalesce(f->>'producto', '—'), '|' order by o), '')
    from jsonb_array_elements((public.sortides_llistat('${f}'::jsonb, '${ordre}', ${limit}, 0))->'files') with ordinality x(f, o)`)
  return out === '' ? [] : out.split('|')
}

/**
 * Los textos que dibuja un PDF de pdf-lib: inflar cada `stream` y leer los `<hex> Tj` (Helvetica
 * estándar, WinAnsi ≈ latin1). Basta para buscar una cifra o una etiqueta.
 */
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

/**
 * Pulsa la flecha de una columna hasta dejarla en `dir`, esperando a que cada clic se vea en el
 * `aria-sort` antes del siguiente. (El orden va a la URL y se aplica en el render siguiente: leer
 * el atributo justo tras el clic puede dar el de antes, y un segundo clic lo invertiría.)
 */
async function ordena(page: Page, col: string, dir: 'asc' | 'desc'): Promise<void> {
  const th = page.locator(`[data-testid="es-th"][data-col="${col}"]`)
  const objectiu = dir === 'asc' ? 'ascending' : 'descending'
  for (let i = 0; i < 2 && (await th.getAttribute('aria-sort')) !== objectiu; i++) {
    const abans = await th.getAttribute('aria-sort')
    await page.getByTestId(`ordre-${col}`).click()
    await expect(th).not.toHaveAttribute('aria-sort', abans ?? '')
  }
  await expect(th).toHaveAttribute('aria-sort', objectiu)
}

let zones: string[] = []
let modalitat = ''

test('filtres múltiples: dues comarques i una modalitat; els comptadors i el total quadren; treure un xip', async ({ page }) => {
  await entra(page, 'super_admin')
  await page.goto('/equip/entrades-sortides')
  // El panel nace plegado (filtros unificados, 01-12-2026): se despliega con «Filtres».
  await expect(page.getByTestId('pf-boto')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByTestId('pf-panell')).toHaveCount(0)
  await obreFiltres(page)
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
  // El panel nace plegado: toda la anchura es para la tabla.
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

test('ordenar per columna: fletxes a la capçalera, els dos sentits i els enllaços d’abans', async ({ page }) => {
  await entra(page, 'super_admin')
  await page.goto('/equip/entrades-sortides')
  await expect(page.getByTestId('es-fila').first()).toBeVisible({ timeout: 30_000 })
  const th = (c: string) => page.locator(`[data-testid="es-th"][data-col="${c}"]`)
  // De entrada, la fecha, más recientes primero; el desplegable de antes ya no está en escritorio.
  await expect(th('data')).toHaveAttribute('aria-sort', 'descending')
  await expect(th('producte')).toHaveAttribute('aria-sort', 'none')
  await expect(page.locator('#es-ordre')).toBeHidden()
  // Todas las columnas visibles llevan su flecha.
  const nTh = await page.getByTestId('es-th').count()
  await expect(page.locator('[data-testid="es-th"] [data-testid^="ordre-"]')).toHaveCount(nTh)

  // Producto, ascendente: la tabla sigue a la base (que ordena sin acentos ni mayúsculas).
  await ordena(page, 'producte', 'asc')
  await expect(page).toHaveURL(/ordre=producte\.asc/)
  await expect(th('data')).toHaveAttribute('aria-sort', 'none')
  await quiet(page)
  await expect.poll(() => productesTaula(page)).toEqual(productesBase({}, 'producte_asc'))
  // Y al revés.
  await ordena(page, 'producte', 'desc')
  await expect(page).toHaveURL(/ordre=producte\.desc/)
  await quiet(page)
  await expect.poll(() => productesTaula(page)).toEqual(productesBase({}, 'producte_desc'))

  // Una cifra: el primer clic, de más a menos.
  await page.getByTestId('ordre-kg_sortida').click()
  await expect(th('kg_sortida')).toHaveAttribute('aria-sort', 'descending')
  await expect(page).toHaveURL(/ordre=kg_sortida\.desc/)
  await quiet(page)
  await expect.poll(() => productesTaula(page)).toEqual(productesBase({}, 'kg_sortida_desc'))

  // Un enlace de antes del desplegable (`?ordre=kg_desc`) ordena igual.
  await page.goto('/equip/entrades-sortides?ordre=kg_desc')
  await expect(page.getByTestId('es-fila').first()).toBeVisible({ timeout: 30_000 })
  await expect(th('kg_sortida')).toHaveAttribute('aria-sort', 'descending')
  await expect(th('data')).toHaveAttribute('aria-sort', 'none')
})

test('Excel i PDF: les files filtrades, en l’ordre de la taula, amb l’avís abans de prémer', async ({ page }) => {
  test.skip(zones.length < 2 || !modalitat, 'Cal la prova de filtres')
  await entra(page, 'super_admin')
  await page.goto(`/equip/entrades-sortides?${zones.map((z) => `f_zona=${encodeURIComponent(z)}`).join('&')}&f_modalitat=${modalitat}&ordre=producte.asc`)
  await expect(page.getByTestId('pf-xip')).toHaveCount(3, { timeout: 30_000 })
  await expect(page.getByTestId('es-fila').first()).toBeVisible({ timeout: 30_000 })
  await quiet(page)
  const total = await xifra(page, 'sortides')
  expect(total).toBeGreaterThan(0)
  const filtres = { zona: zones, modalitat: [modalitat] }
  // El «N resultats» del panel no se repite (ya lo dice la franja).
  await expect(page.getByTestId('pf-recompte')).toHaveCount(0)
  // El aviso, a la vista antes de pulsar.
  await expect(page.getByTestId('exp-avis')).toContainText(String(total))
  await expect(page.getByTestId('exp-avis')).toContainText(/filtres actuals|filtros actuales/)

  // Excel: tantas filas como el total filtrado, en el orden de la tabla (el de la base).
  const dir = mkdtempSync(join(tmpdir(), 'sortides-exp-'))
  const [xlsx] = await Promise.all([page.waitForEvent('download'), page.getByTestId('es-exporta').click()])
  expect(xlsx.suggestedFilename()).toMatch(/^entrades-sortides-[\w-]+\.xlsx$/)
  const camiXlsx = join(dir, xlsx.suggestedFilename())
  await xlsx.saveAs(camiXlsx)
  const fulles = await readXlsxFile(camiXlsx)
  const dades = fulles[0].data
  const cap = dades[0].map(String)
  const files = dades.slice(1).filter((r) => r.some((c) => c !== null))
  expect(files).toHaveLength(total)
  const iProd = cap.indexOf('Producte')
  expect(iProd).toBeGreaterThanOrEqual(0)
  expect(files.map((r) => (r[iProd] === null ? '—' : String(r[iProd])))).toEqual(productesBase(filtres, 'producte_asc', 5000))

  // PDF: se descarga, se abre, dice cuántas filas lleva y no trae ninguna de otra modalidad.
  const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByTestId('exp-pdf').click()])
  expect(pdf.suggestedFilename()).toMatch(/^entrades-sortides-\d{4}-\d{2}-\d{2}\.pdf$/)
  const camiPdf = join(dir, pdf.suggestedFilename())
  await pdf.saveAs(camiPdf)
  const bytes = readFileSync(camiPdf)
  const doc = await PDFDocument.load(bytes)
  expect(doc.getPageCount()).toBeGreaterThanOrEqual(1)
  const textos = textosPdf(bytes)
  expect(textos.some((x) => x.includes(total === 1 ? '1 fila' : `${total} files`))).toBe(true)
  // Las celdas de modalidad (columna de serie): ninguna de otra modalidad. Se mira la primera
  // palabra (la de maquila parte en varias líneas); la cabecera del documento cita la filtrada
  // como «Modalitat: …», que no empieza así.
  const PRIMERA: Record<string, string> = { donacio: 'Donació', venda: 'Venda', maquila: 'Transformació' }
  for (const [v, paraula] of Object.entries(PRIMERA)) {
    if (v !== modalitat) expect(textos.filter((x) => x.startsWith(paraula)), `cap fila de ${v}`).toEqual([])
  }
  expect(textos.filter((x) => x.startsWith(PRIMERA[modalitat])).length).toBe(total)
})

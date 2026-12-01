// «Entrades i sortides › Espigolades» con el sistema de filtros unificado (01-12-2026):
//
//   1. El panel nace PLEGADO; el buscador, a la vista (`esp-cerca`).
//   2. Marcar «Participants: amb» → chip, recuento «Mostrant 1 de N», la URL (`fg_participants`);
//      quitar el chip devuelve las tres.
//   3. Ordenar por kg en los dos sentidos (`aria-sort`, `fg_ordre`): ordena el servidor.
//   4. Exportar: el aviso dice 3 filas; el Excel trae 3 espigolades en el orden de la tabla, la
//      hoja de salidas y la de filtros; el PDF se descarga.
//   5. La ficha por URL (`?espigolada=<id>`) sigue abriéndose.
//   6. Lo guardado por la barra de antes (v1, `redestina-filtres:equip-espigolades`) se migra.
//
// Solo contra el CLON LOCAL y en escritorio (escribe: tres ofertas espigoladas «[E2E]», que se
// borran al final).
//
//   E2E_CLON=1 E2E_ESCRIU=1 npx playwright test tests/e2e/espigolades-filtres.e2e.ts --project escriptori

import { expect, test } from '@playwright/test'
import readXlsxFile from 'read-excel-file/node'
import {
  asseguraConveniVigent, compte, entra, marcaFiltre, motiuSaltClon, netejaFiltres, ordenaPer, productorDe, sql, xipsActius,
} from './ajuda'

test.describe.configure({ mode: 'serial' })

const OFERTANT = 'productor'
const marca = Date.now()
const PREFIX = `E-E2E-ESPF-${marca}`

/** Las tres ofertas (id de la fila) por kilos: 10, 20 y 30. */
const ofertes: Record<number, string> = {}

test.beforeAll(({}, info) => {
  if (motiuSaltClon('super_admin', OFERTANT) || info.project.name !== 'escriptori') return
  if (process.env.E2E_ESCRIU !== '1') return
  const prod = productorDe(OFERTANT)
  asseguraConveniVigent('productor', prod)
  const c = compte('super_admin')!
  const superUid = sql(`select id from auth.users where email = '${c.email.replace(/'/g, "''")}'`)
  for (const kgs of [10, 20, 30]) {
    ofertes[kgs] = sql(`insert into excedentes (id_excedente, productor_id, producto, kg_total, estado, origen, modalitat,
        modalitats, disponible_desde, disponible_hasta, espigolada_demanada, producte_al_camp, responsable_id, observacions,
        texto_oferta)
      values ('${PREFIX}-${kgs}', '${prod}', 'Carbassa', ${kgs}, 'publicada', 'asistido', 'donacio', '{donacio}',
        current_date, current_date + 7, true, true, '${superUid}', '[E2E] espigolades filtres ${marca}', '[E2E] Carbassa')
      returning id`).split('\n')[0]
  }
  // Solo la de 20 kg tiene participantes.
  sql(`insert into espigolada_dades (excedente_id, participants_totals) values ('${ofertes[20]}', 8)`)
})

test.afterAll(({}, info) => {
  if (motiuSaltClon('super_admin', OFERTANT) || info.project.name !== 'escriptori') return
  if (process.env.E2E_ESCRIU !== '1') return
  try {
    sql(`delete from excedentes where id_excedente like '${PREFIX}-%'`)
  } catch {
    // Si algo lo impide, quedan marcadas «[E2E]», como las de `espigolades.e2e.ts`.
  }
})

test.beforeEach(({}, info) => {
  const m = motiuSaltClon('super_admin', OFERTANT)
  test.skip(m !== null, m ?? '')
  test.skip(process.env.E2E_ESCRIU !== '1', 'Escriu al clon: només amb E2E_ESCRIU=1')
  test.skip(info.project.name !== 'escriptori', 'Escriu al clon: una sola passada, a escriptori')
})

test('espigolades: panell plegat, faceta, xip, recompte, ordre, exportació i fitxa per URL', async ({ page }) => {
  const files = page.getByTestId('esp-fila')
  const ordre = () => files.evaluateAll((els) => els.map((e) => e.getAttribute('data-excedent')))

  await entra(page, 'super_admin')
  await page.goto('/equip/entrades-sortides?pestanya=espigolades')
  await expect(page.getByTestId('esp-pestanya')).toBeVisible({ timeout: 30_000 })

  // 1. Plegado, con el buscador a la vista.
  await expect(page.getByTestId('pf-boto')).toBeVisible()
  await expect(page.getByTestId('pf-panell')).toBeHidden()
  await page.getByTestId('esp-cerca').fill(PREFIX)
  await expect(files).toHaveCount(3, { timeout: 30_000 })
  await expect(page.getByTestId('pf-recompte')).toHaveText(/(Mostrant|Mostrando) 3 de \d+/)
  await expect(page).toHaveURL(/fg_cerca=/)

  // 2. Una faceta: «Participants: amb».
  await marcaFiltre(page, 'participants', 'amb')
  await expect(files).toHaveCount(1, { timeout: 30_000 })
  await expect(files.first()).toHaveAttribute('data-excedent', ofertes[20])
  expect((await xipsActius(page)).some((x) => /Amb participants|Con participantes/.test(x))).toBe(true)
  await expect(page.getByTestId('pf-recompte')).toHaveText(/(Mostrant|Mostrando) 1 de \d+/)
  await expect(page).toHaveURL(/fg_participants=amb/)
  // El contador de la opción contraria: las otras dos (cuenta con los demás filtros).
  await expect(page.locator('[data-testid="pf-seccio"][data-dim="participants"] [data-testid="pf-opcio"][data-valor="sense"]'))
    .toContainText('2', { timeout: 30_000 })
  await page.locator('[data-testid="pf-xip"][data-id="participants:amb"]').getByTestId('pf-xip-treu').click()
  await expect(files).toHaveCount(3, { timeout: 30_000 })
  await expect(page).not.toHaveURL(/fg_participants/)

  // 3. Ordenar por kg, en los dos sentidos (el servidor). El primer clic en un número: de mayor a
  //    menor. Clic a clic, esperando el `aria-sort` (con el orden en la URL la navegación es
  //    asíncrona); al final, con el ayudante común `ordenaPer`.
  const kgBoto = page.getByTestId('ordre-kg')
  const kgTh = kgBoto.locator('xpath=ancestor::th')
  await expect(kgTh).toHaveAttribute('aria-sort', 'none')
  await kgBoto.click()
  await expect(kgTh).toHaveAttribute('aria-sort', 'descending')
  await expect.poll(ordre, { timeout: 30_000 }).toEqual([ofertes[30], ofertes[20], ofertes[10]])
  await expect(page).toHaveURL(/fg_ordre=kg\.desc/)
  await kgBoto.click()
  await expect(kgTh).toHaveAttribute('aria-sort', 'ascending')
  await expect.poll(ordre, { timeout: 30_000 }).toEqual([ofertes[10], ofertes[20], ofertes[30]])
  await expect(page).toHaveURL(/fg_ordre=kg\.asc/)
  await expect(page.getByTestId('ordre-data').locator('xpath=ancestor::th')).toHaveAttribute('aria-sort', 'none')
  // De vuelta a descendente (lo que se exporta), con el ayudante común.
  expect(await ordenaPer(page, 'kg', 'desc')).toBe('descending')
  await expect(kgTh).toHaveAttribute('aria-sort', 'descending')
  await expect.poll(ordre, { timeout: 30_000 }).toEqual([ofertes[30], ofertes[20], ofertes[10]])

  // 4. Exportar: el aviso, el Excel (en el orden de la tabla) y el PDF.
  await expect(page.getByTestId('exp-avis')).toContainText(/3 (files|filas)/)
  const [xlsx] = await Promise.all([page.waitForEvent('download'), page.getByTestId('exp-excel').click()])
  expect(xlsx.suggestedFilename()).toMatch(/^espigolades-\d{4}-\d{2}-\d{2}\.xlsx$/)
  const cami = test.info().outputPath('espigolades.xlsx')
  await xlsx.saveAs(cami)
  const fulles = await readXlsxFile(cami)
  expect(fulles.map((f) => f.sheet)).toHaveLength(3)
  const [dades, sortides] = fulles
  expect(dades.data).toHaveLength(4)
  const iOferta = dades.data[0].map(String).findIndex((h) => h === 'Oferta')
  expect(iOferta).toBeGreaterThanOrEqual(0)
  expect(dades.data.slice(1).map((r) => r[iOferta])).toEqual([`${PREFIX}-30`, `${PREFIX}-20`, `${PREFIX}-10`])
  expect(sortides.data).toHaveLength(1) // sin salidas: solo la cabecera
  const [pdf] = await Promise.all([page.waitForEvent('download'), page.getByTestId('exp-pdf').click()])
  expect(pdf.suggestedFilename()).toMatch(/^espigolades-\d{4}-\d{2}-\d{2}\.pdf$/)

  // 5. La ficha por URL.
  await page.goto(`/equip/entrades-sortides?pestanya=espigolades&espigolada=${ofertes[10]}`)
  await expect(page.getByTestId('esp-dialeg')).toBeVisible({ timeout: 30_000 })
  await page.keyboard.press('Escape')
  await expect(page.getByTestId('esp-dialeg')).toBeHidden()

  // 6. Lo guardado por la barra de antes (v1) se lee como filtro.
  await netejaFiltres(page)
  await page.evaluate(() => {
    localStorage.removeItem('redestina-filtres:equip-espigolades:v2')
    localStorage.setItem('redestina-filtres:equip-espigolades', JSON.stringify({ valors: { participants: 'sense' }, desDe: '', finsA: '' }))
  })
  await page.goto('/equip/entrades-sortides?pestanya=espigolades')
  await expect(page.locator('[data-testid="pf-xip"][data-id="participants:sense"]')).toBeVisible({ timeout: 30_000 })
  await netejaFiltres(page)
  await expect(page.getByTestId('pf-xip')).toHaveCount(0)
})

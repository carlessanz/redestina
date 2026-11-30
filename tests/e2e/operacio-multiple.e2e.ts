// «Registrar operació realitzada» con VARIOS productos (feedback Dani & Sebas 3.6; fase 6 de
// diciembre, `registrar_operacio_realitzada_multiple()`, 20270626100000).
//
//   1. El super_admin abre el diálogo desde Ofertes y rellena una DONACIÓN de tres productos
//      (Carbassa, Porro, Col) a dos entidades sociales; el segundo y el tercero heredan las
//      entidades del anterior y los de antes se pliegan con su resumen. La Col no cuadra: el
//      error sale EN SU TARJETA, el pie dice a cuál ir y no se crea nada.
//   2. Corrige la Col y registra: toast con el `D-…` y las tres ofertas; en la base, tres ofertas
//      `origen='registre'` `cerrada` en UNA disponibilitat con ese código, seis canalizaciones
//      conciliadas con la fecha real y los albaranes (ENT + REC) con esa fecha.
//   3. A 360 px, con dos productos, el diálogo no desborda.
//
// Solo contra el CLON LOCAL y en escritorio: emite numeración legal de albaranes (ENT/REC).
//
//   E2E_CLON=1 E2E_ESCRIU=1 npx playwright test tests/e2e/operacio-multiple.e2e.ts --project escriptori
//   (con E2E_CAPTURES=<carpeta>, una captura por paso)

import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'
import { join } from 'node:path'
import {
  asseguraConveniVigent, entidadDe, entra, motiuSaltClon, productorDe, sql, triaCercador,
} from './ajuda'

test.describe.configure({ mode: 'serial' })

const OFERTANT = 'productor'
const SOCIAL = 'receptor-social'
/** La segunda entidad social de prueba (la del doble rol). */
const DOBLE_ROL = 'Doble rol de prova'
const BOTO = /^Registrar operació realitzada$|^Registrar operación realizada$/
const inici = new Date().toISOString()

let prod = ''
let social = ''
let dobleRol = ''
/**
 * El día de la operación: el más reciente del ejercicio, antes de hoy, que no cae en un periodo
 * certificado del donante ni de las dos entidades (el clon tiene certificados de recepción que
 * cubren días recientes; `periode_certificat` lo rechazaría). Como `prova-operacio-multiple.sql`.
 */
let dia = ''

async function captura(page: Page, nom: string) {
  const dir = process.env.E2E_CAPTURES
  if (dir) await page.screenshot({ path: join(dir, `operacio-multiple-${nom}.png`), fullPage: true })
}

/** Abre el diálogo desde Ofertes. */
async function obreDialeg(page: Page) {
  await page.goto('/equip/ofertes')
  await page.getByRole('button', { name: BOTO }).click()
  const dlg = page.getByTestId('dialeg-operacio-realitzada')
  await expect(dlg).toBeVisible()
  return dlg
}

test.beforeAll(({}, info) => {
  if (motiuSaltClon('super_admin', OFERTANT, SOCIAL) || info.project.name !== 'escriptori') return
  if (process.env.E2E_ESCRIU !== '1') return
  prod = productorDe(OFERTANT)
  social = entidadDe(SOCIAL)
  dobleRol = sql(`select id from entidades where nombre = '${DOBLE_ROL}' and activo limit 1`)
  asseguraConveniVigent('productor', prod)
  asseguraConveniVigent('entidad', social)
  if (dobleRol) asseguraConveniVigent('entidad', dobleRol)
  dia = sql(`
    with c as (select (now() at time zone 'Europe/Madrid')::date as hoy)
    select d::date
      from c, generate_series(c.hoy - 1, date_trunc('year', c.hoy)::date, interval '-1 day') d
     where not exists (select 1 from cierres_periodo cp
                        where cp.productor_id = '${prod}' and cp.certificado_numero is not null
                          and d::date between cp.periodo_desde and cp.periodo_hasta)
       and not exists (select 1 from cierres_receptor cr
                        where cr.entidad_id in ('${social}', '${dobleRol || social}')
                          and cr.certificado_numero is not null
                          and d::date between cr.periodo_desde and cr.periodo_hasta)
     order by d desc limit 1`)
})

test.beforeEach(({}, info) => {
  const m = motiuSaltClon('super_admin', OFERTANT, SOCIAL)
  test.skip(m !== null, m ?? '')
  test.skip(info.project.name !== 'escriptori', 'Emet numeració: una sola passada, a escriptori')
})

test('1-2. tres productes a dues entitats: l’error surt a la seva targeta i després es registra tot junt', async ({ page }) => {
  test.skip(process.env.E2E_ESCRIU !== '1', 'Escriu al clon: només amb E2E_ESCRIU=1')
  expect(dobleRol, 'cal la segona entitat social de prova').toMatch(/^[0-9a-f-]{36}$/)
  expect(dia, 'cal un dia de l’exercici sense període certificat').toMatch(/^\d{4}-\d{2}-\d{2}$/)
  // Sense CD anual amb número del donant a l'exercici (si n'hi hagués, tota data xocaria).
  expect(sql(`select count(*) from cierres_donante cd join cierres_ejercicio ce on ce.id = cd.cierre_id
               where cd.productor_id = '${prod}' and ce.ejercicio = ${dia.slice(0, 4)}
                 and cd.certificado_numero is not null`)).toBe('0')

  await entra(page, 'super_admin')
  const dlg = await obreDialeg(page)
  await triaCercador(dlg.locator('#opr-productor'), 'Ofertant de prova', prod)
  await expect(dlg.locator('#opr-producte')).toBeEnabled({ timeout: 30_000 })
  await dlg.locator('#opr-data').fill(dia)

  // Producte 1: Carbassa, 120 kg = 80 + 40.
  await triaCercador(dlg.locator('#opr-producte'), 'Carbassa', 'Carbassa')
  await dlg.locator('#opr-kg').fill('120')
  await triaCercador(dlg.locator('#opr-ent-0'), 'Entitat social receptora', social)
  await dlg.locator('#opr-ent-kg-0').fill('80')
  await dlg.getByRole('button', { name: /^Afegeix una entitat$|^Añadir una entidad$/ }).click()
  await triaCercador(dlg.locator('#opr-ent-1'), 'Doble rol', dobleRol)
  await dlg.locator('#opr-ent-kg-1').fill('40')

  // Producte 2: Porro, 40 kg = 20 + 20. Hereta les dues entitats i el primer es plega.
  await dlg.getByTestId('opm-afegeix-producte').click()
  const targetes = dlg.getByTestId('opm-producte')
  await expect(targetes).toHaveCount(2)
  await expect(targetes.nth(0).getByTestId('opm-resum')).toHaveText(/Carbassa · 120 kg · 2 entitats|Carbassa · 120 kg · 2 entidades/)
  await expect(dlg.locator('#opr-p2-ent-kg-1')).toBeVisible()
  await triaCercador(dlg.locator('#opr-p2-producte'), 'Porro', 'Porro')
  await dlg.locator('#opr-p2-kg').fill('40')
  await dlg.locator('#opr-p2-ent-kg-0').fill('20')
  await dlg.locator('#opr-p2-ent-kg-1').fill('20')

  // Producte 3: Col, 30 kg… però 20 + 15 = 35: no quadra.
  await dlg.getByTestId('opm-afegeix-producte').click()
  await expect(targetes).toHaveCount(3)
  await triaCercador(dlg.locator('#opr-p3-producte'), 'Col', 'Col')
  await dlg.locator('#opr-p3-kg').fill('30')
  await dlg.locator('#opr-p3-ent-kg-0').fill('20')
  await dlg.locator('#opr-p3-ent-kg-1').fill('15')
  await expect(dlg.getByTestId('opr-queden')).toContainText(/3 productes · 190 kg|3 productos · 190 kg/)

  await dlg.getByTestId('opr-registra').click()
  const col = dlg.locator('[data-testid="opm-producte"][data-linia="3"]')
  await expect(col.getByTestId('opm-error-producte')).toContainText(/assignats més kg|asignado más kg|Has assignat|Has asignado/)
  for (const n of [1, 2]) {
    await expect(dlg.locator(`[data-testid="opm-producte"][data-linia="${n}"]`).getByTestId('opm-error-producte')).toHaveCount(0)
  }
  await expect(dlg.getByTestId('opr-error')).toContainText(/Revisa el product[eo] 3 \(Col\)/)
  expect(sql(`select count(*) from excedentes where productor_id = '${prod}' and origen = 'registre' and created_at >= '${inici}'`)).toBe('0')
  await captura(page, '1-error-targeta')

  // Es corregeix la Col (20 + 10) i es registra.
  await dlg.locator('#opr-p3-ent-kg-1').fill('10')
  await expect(col.getByTestId('opm-error-producte')).toHaveCount(0)
  await expect(dlg.getByTestId('opr-queden')).toContainText(/tots els kg assignats|todos los kg asignados/)
  await captura(page, '2-quadra')
  await dlg.getByTestId('opr-registra').click()

  const meves = `from excedentes where productor_id = '${prod}' and origen = 'registre' and created_at >= '${inici}'`
  await expect.poll(() => sql(`select count(*) ${meves}`), { timeout: 20_000 }).toBe('3')
  const disp = sql(`select string_agg(distinct disponibilitat_id::text, ',') ${meves}`)
  expect(disp).toMatch(/^[0-9a-f-]{36}$/)
  const codi = sql(`select codi from disponibilitats where id = '${disp}'`)
  expect(codi).toMatch(new RegExp(`^D-${dia.slice(2).replaceAll('-', '')}-`))
  const toast = page.locator('[data-sonner-toast]').filter({ hasText: codi })
  await expect(toast).toBeVisible()
  await expect(toast).toContainText(/3 ofertes|3 ofertas/)
  await captura(page, '3-toast')

  // Tres ofertes tancades, una per producte, amb els seus kg.
  expect(sql(`select string_agg(producto || ':' || estado || ':' || kg_total::numeric(12,0), ',' order by producto) ${meves}`))
    .toBe('Carbassa:cerrada:120,Col:cerrada:30,Porro:cerrada:40')
  // Sis canalitzacions conciliades, amb la data real.
  const canals = `from canalizaciones c join excedentes e on e.id = c.excedente_id where e.disponibilitat_id = '${disp}'`
  expect(sql(`select count(*) ${canals} and c.kg_conciliados is not null`)).toBe('6')
  expect(sql(`select string_agg(distinct (c.data_hora_recollida at time zone 'Europe/Madrid')::date::text, ',') ${canals}`)).toBe(dia)
  // ENT + REC per canalització, conciliats i amb la data de l'operació.
  const albs = `from albaranes a join canalizaciones c on c.id = a.canalizacion_id join excedentes e on e.id = c.excedente_id
                where e.disponibilitat_id = '${disp}'`
  expect(sql(`select a.tipo || ':' || count(*) ${albs} group by a.tipo order by a.tipo`)).toBe('ENT:6\nREC:6')
  expect(sql(`select string_agg(distinct a.estado, ',') ${albs}`)).toBe('conciliado')
  expect(sql(`select string_agg(distinct ((a.recogida->>'fecha_hora')::timestamptz at time zone 'Europe/Madrid')::date::text, ',') ${albs}`))
    .toBe(dia)

  // El toast porta a la primera oferta.
  await toast.getByRole('button', { name: /^Obre l’oferta$|^Abrir la oferta$/ }).click()
  await expect(page).toHaveURL(/\/equip\/ofertes\/[0-9a-f-]{36}/)
  await expect(page.getByTestId('badge-registre-posteriori')).toBeVisible({ timeout: 30_000 })
  await captura(page, '4-fitxa')
})

test('3. a 360 px, amb dos productes, el diàleg no desborda', async ({ page }) => {
  await entra(page, 'super_admin')
  await page.setViewportSize({ width: 360, height: 780 })
  const dlg = await obreDialeg(page)
  await triaCercador(dlg.locator('#opr-productor'), 'Ofertant de prova', productorDe(OFERTANT))
  await expect(dlg.locator('#opr-producte')).toBeEnabled({ timeout: 30_000 })
  await triaCercador(dlg.locator('#opr-producte'), 'Carbassa', 'Carbassa')
  await dlg.locator('#opr-kg').fill('120')
  await dlg.getByTestId('opm-afegeix-producte').click()
  await expect(dlg.getByTestId('opm-producte')).toHaveCount(2)
  await dlg.getByRole('button', { name: /^Afegeix un destí final$|^Añadir un destino final$/ }).click()
  const desborda = await dlg.evaluate((el) => [el, ...el.querySelectorAll('*')]
    .filter((n) => {
      const r = n.getBoundingClientRect()
      return r.width > 0 && r.right > window.innerWidth + 1
    })
    .map((n) => `${n.tagName}.${(n as HTMLElement).className}`.slice(0, 120)))
  expect(desborda, `Desborden a 360 px:\n${desborda.join('\n')}`).toEqual([])
  const [sw, cw] = await dlg.evaluate((el) => [el.scrollWidth, el.clientWidth])
  expect(sw).toBeLessThanOrEqual(cw)
  await captura(page, '5-dialeg-360')
})

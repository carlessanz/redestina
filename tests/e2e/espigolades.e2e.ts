// Espigolades (fase 4 de diciembre, 30-11-2026; `20270624100000_espigolades.sql`):
//
//   1. «Projectes i subvencions»: el super_admin da de alta un proyecto desde el catálogo.
//   2. Una oferta ESPIGOLADA (por SQL, con el super_admin de responsable) con dos salidas a dos
//      entidades sociales (`assignar_directe` desde su sesión, como en `envasos.e2e.ts`).
//   3. «Entrades i sortides › Espigolades»: sale UNA fila con dos salidas (el desglose las enseña).
//   4. La ficha: proyecto y entidad social; participantes incoherentes (nous > total) → error y nada
//      guardado; bien → guardado. La fila los enseña.
//   5. Cambiar el responsable (a la cuenta `equip`) desde la ficha; el detalle de la oferta lo dice.
//   6. Borrar el proyecto desde el catálogo: como lo lleva una espigolada, se DESACTIVA.
//
// Solo contra el CLON LOCAL y en escritorio: escribe; la oferta queda marcada «[E2E]», como en
// `envasos.e2e.ts`.
//
//   E2E_CLON=1 E2E_ESCRIU=1 npx playwright test tests/e2e/espigolades.e2e.ts --project escriptori

import { expect, test } from '@playwright/test'
import {
  asseguraConveniVigent, compte, entidadDe, entra, motiuSaltClon, productorDe, sql, sqlCom, tria, triaCercador,
} from './ajuda'

test.describe.configure({ mode: 'serial' })

const OFERTANT = 'productor'
const RECEPTOR = 'receptor-social'
const marca = Date.now()
const ID_OFERTA = `E-E2E-ESP-${marca}`
const CODI = `E2E-${marca}`
const NOM = `[E2E] Projecte espigolades ${marca}`

/** El `auth.users.id` de una cuenta del arnés. */
function uidDe(rol: string): string {
  const c = compte(rol)!
  return sql(`select id from auth.users where email = '${c.email.replace(/'/g, "''")}'`)
}

/** Una segunda entidad SOCIAL activa (distinta de la del receptor de prueba), para la otra salida. */
function altraEntitatSocial(ent: string): string {
  return sql(`select id from entidades where tipo_receptor = 'social' and activo and id <> '${ent}'
               order by es_test desc, created_at limit 1`)
}

/** Los enlaces de albaranes viejos sin usar bloquean a la receptora (G1): no es lo que se prueba. */
function desbloqueja(ent: string) {
  sql(`update enlaces_token t set estado = 'revocado'
         from albaranes a join canalizaciones c on c.id = a.canalizacion_id
        where t.objeto_tipo = 'albaran' and t.objeto_id = a.id and t.estado = 'activo'
          and t.usado_at is null and c.entidad_id = '${ent}'`)
}

test.beforeAll(({}, info) => {
  if (motiuSaltClon('super_admin', 'equip', OFERTANT, RECEPTOR) || info.project.name !== 'escriptori') return
  if (process.env.E2E_ESCRIU !== '1') return
  asseguraConveniVigent('productor', productorDe(OFERTANT))
  const ent = entidadDe(RECEPTOR)
  asseguraConveniVigent('entidad', ent)
  desbloqueja(ent)
  const altra = altraEntitatSocial(ent)
  if (altra) {
    asseguraConveniVigent('entidad', altra)
    desbloqueja(altra)
  }
})

test.beforeEach(({}, info) => {
  const m = motiuSaltClon('super_admin', 'equip', OFERTANT, RECEPTOR)
  test.skip(m !== null, m ?? '')
  test.skip(process.env.E2E_ESCRIU !== '1', 'Escriu al clon: només amb E2E_ESCRIU=1')
  test.skip(info.project.name !== 'escriptori', 'Escriu al clon: una sola passada, a escriptori')
})

test('espigolades: projecte, una fila amb dues sortides, dades, participants i responsable', async ({ page }) => {
  const prod = productorDe(OFERTANT)
  const ent1 = entidadDe(RECEPTOR)
  const ent2 = altraEntitatSocial(ent1)
  expect(ent2, 'cal una segona entitat social activa al clon').toMatch(/^[0-9a-f-]{36}$/)
  const nomEnt1 = sql(`select nombre from entidades where id = '${ent1}'`)
  const superUid = uidDe('super_admin')
  const equipUid = uidDe('equip')

  // 1. El proyecto, desde el catálogo.
  await entra(page, 'super_admin')
  await page.goto('/equip/projectes')
  await page.getByTestId('proj-nou').click()
  const dProj = page.getByTestId('proj-dialeg')
  await expect(dProj).toBeVisible({ timeout: 30_000 })
  // Sin nombre no se crea (lo dice antes de llamar).
  await dProj.locator('#proj-codi').fill(CODI)
  await dProj.getByTestId('proj-desa').click()
  await expect(dProj.getByRole('alert')).toBeVisible()
  await dProj.locator('#proj-nom').fill(NOM)
  await dProj.getByTestId('proj-desa').click()
  await expect(dProj).toBeHidden({ timeout: 30_000 })
  const filaProj = page.locator(`[data-testid="proj-fila"][data-codi="${CODI}"]`)
  await expect(filaProj).toBeVisible({ timeout: 30_000 })
  await expect(filaProj).toHaveAttribute('data-actiu', 'true')
  const projId = sql(`select id from projectes_subvencions where codi = '${CODI}'`)
  expect(projId).toMatch(/^[0-9a-f-]{36}$/)

  // 2. La oferta espigolada y sus dos salidas.
  const oferta = sql(`insert into excedentes (id_excedente, productor_id, producto, kg_total, estado, origen, modalitat, modalitats,
      disponible_desde, disponible_hasta, espigolada_demanada, producte_al_camp, responsable_id, observacions, texto_oferta)
    values ('${ID_OFERTA}', '${prod}', 'Carbassa', 100, 'publicada', 'asistido', 'donacio', '{donacio}',
      current_date, current_date + 7, true, true, '${superUid}', '[E2E] espigolades ${marca}', '[E2E] Carbassa')
    returning id`).split('\n')[0]
  expect(sql(`select tipus_operacio from excedentes where id = '${oferta}'`)).toBe('espigolada')
  for (const [ent, kgs] of [[ent1, 30], [ent2, 20]] as const) {
    const canal = sqlCom('super_admin', `select (assignar_directe('${oferta}', '${ent}', ${kgs}, 'donacio')).id`)
    expect(canal).toMatch(/^[0-9a-f-]{36}$/)
  }

  // 3. La pestaña: UNA fila con dos salidas.
  await page.goto('/equip/entrades-sortides?pestanya=espigolades')
  await expect(page.getByTestId('esp-pestanya')).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('esp-cerca').fill(ID_OFERTA)
  const files = page.getByTestId('esp-fila')
  await expect(files).toHaveCount(1, { timeout: 30_000 })
  const fila = page.locator(`[data-testid="esp-fila"][data-excedent="${oferta}"]`)
  await expect(fila).toHaveAttribute('data-sortides', '2')
  await expect(fila).toHaveAttribute('data-participants', '')
  await expect(fila).toHaveAttribute('data-responsable', superUid)
  await expect(page.getByTestId('es-xifra-esp-espigolades')).toContainText('1')
  await fila.getByTestId('esp-desplega').click()
  const desglossament = page.getByTestId('esp-desglossament')
  await expect(desglossament.getByTestId('esp-fila-sortida')).toHaveCount(2)
  await expect(desglossament).toContainText(nomEnt1)

  // 4. La ficha: proyecto, entidad social y participantes.
  await fila.getByRole('button', { name: /^Carbassa/ }).click()
  const dlg = page.getByTestId('esp-dialeg')
  await expect(dlg.getByTestId('esp-form-dades')).toBeVisible({ timeout: 30_000 })
  await expect(dlg.getByTestId('esp-fitxa-sortida')).toHaveCount(2)
  await tria(dlg.locator('#esp-fitxa-projecte'), projId)
  await triaCercador(dlg.locator('#esp-fitxa-entitat'), nomEnt1.slice(0, 12), ent1)
  // Incoherentes: más nuevos que el total → error y nada guardado.
  await dlg.locator('#esp-fitxa-totals').fill('10')
  await dlg.locator('#esp-fitxa-nous').fill('12')
  await dlg.getByTestId('esp-desa-dades').click()
  await expect(dlg.getByTestId('esp-form-error')).toBeVisible()
  expect(sql(`select count(*) from espigolada_dades where excedente_id = '${oferta}'`)).toBe('0')
  // Bien.
  await dlg.locator('#esp-fitxa-nous').fill('4')
  await dlg.locator('#esp-fitxa-homes').fill('5')
  await dlg.locator('#esp-fitxa-dones').fill('5')
  await dlg.locator('#esp-fitxa-observacions').fill(`[E2E] jornada ${marca}`)
  await dlg.getByTestId('esp-desa-dades').click()
  await expect.poll(() => sql(`select concat_ws('|', participants_totals, participants_nous, participants_homes,
      participants_dones, projecte_id, entitat_social_id) from espigolada_dades where excedente_id = '${oferta}'`),
  { timeout: 30_000 }).toBe(`10|4|5|5|${projId}|${ent1}`)
  await expect(dlg.getByTestId('esp-form-error')).toHaveCount(0)

  // 5. El responsable, desde la ficha.
  await dlg.getByTestId('esp-fitxa-canvia-responsable').click()
  await tria(dlg.locator('#esp-fitxa-responsable-tria'), equipUid)
  await dlg.getByTestId('esp-fitxa-responsable-desa').click()
  await expect.poll(() => sql(`select responsable_id from excedentes where id = '${oferta}'`), { timeout: 30_000 }).toBe(equipUid)
  await expect(dlg.getByTestId('esp-fitxa-responsable')).toHaveAttribute('data-responsable', equipUid, { timeout: 30_000 })

  // La fila, al cerrar la ficha: participantes, proyecto y responsable.
  await page.keyboard.press('Escape')
  await expect(dlg).toBeHidden()
  await expect(fila).toHaveAttribute('data-participants', '10', { timeout: 30_000 })
  await expect(fila).toHaveAttribute('data-projecte', projId)
  await expect(fila).toHaveAttribute('data-responsable', equipUid)
  await expect(fila.getByTestId('esp-participants')).toContainText('10')
  await expect(fila.getByTestId('esp-projecte')).toContainText(CODI)

  // El detalle de la oferta: el responsable y el enlace a la ficha.
  await page.goto(`/equip/ofertes/${oferta}`)
  await expect(page.getByTestId('od-responsable')).toHaveAttribute('data-responsable', equipUid, { timeout: 30_000 })
  await page.getByTestId('od-dades-espigolada').click()
  await expect(page.getByTestId('esp-dialeg').locator('#esp-fitxa-totals')).toHaveValue('10', { timeout: 30_000 })
  await expect(page.getByTestId('esp-obre-oferta')).toHaveCount(0)
  await page.keyboard.press('Escape')

  // 6. Borrar el proyecto en uso → se desactiva.
  await page.goto('/equip/projectes')
  await expect(filaProj).toBeVisible({ timeout: 30_000 })
  await filaProj.getByTestId('proj-esborra').click()
  await page.getByRole('dialog').getByRole('button', { name: /^Desactiva$/ }).click()
  await expect(filaProj).toHaveAttribute('data-actiu', 'false', { timeout: 30_000 })
  expect(sql(`select actiu from projectes_subvencions where id = '${projId}'`)).toBe('f')
})

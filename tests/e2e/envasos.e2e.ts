// Envases con retorno (fase 3 de diciembre, 30-11-2026; `20270623100000_envasos_retorn.sql`):
//
//   1. Una oferta de DONACIÓN con retorno de envases (por SQL; el trigger le pone el propietario
//      `ofertant`) y una asignación aprobada con 6 cajas (la canalización nace con 6 envases).
//   2. El super_admin registra la recogida ASISTIDA desde el detalle de la oferta: el bloque
//      «Envasos amb retorn» sale con las 6 cajas puestas; se corrige a 5, con fecha prevista y una
//      nota, y se valida. El ENT y el REC salen con `num_cajas = 5`.
//   3. En «Entrades i sortides › Envasos pendents de retorn», la entrega sale `pendent`; «Registrar
//      retorn» de 2 → `parcial`; el resto (3) → `retornat`; anular el primer movimiento → `parcial`
//      (tachado, con su motivo). La ficha de la operación dice los envases en solo lectura.
//
// Solo contra el CLON LOCAL y en escritorio: emite numeración legal (ENT/REC); la oferta queda
// marcada «[E2E]», como en `dates-passades.e2e.ts`.
//
//   E2E_CLON=1 E2E_ESCRIU=1 npx playwright test tests/e2e/envasos.e2e.ts --project escriptori

import { expect, test } from '@playwright/test'
import { asseguraConveniVigent, entidadDe, entra, motiuSaltClon, productorDe, sql, sqlCom } from './ajuda'

test.describe.configure({ mode: 'serial' })

const OFERTANT = 'productor'
const RECEPTOR = 'receptor-social'
const BOTO_REGISTRAR = /^Registrar la recollida$|^Registrar la recogida$/
const marca = Date.now()
const ID_OFERTA = `E-E2E-ENV-${marca}`

/** El día local dentro de `n` días, `AAAA-MM-DD`. */
function diaEn(n: number): string {
  const d = new Date()
  d.setDate(d.getDate() + n)
  const mes = String(d.getMonth() + 1).padStart(2, '0')
  const dia = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mes}-${dia}`
}

/** Los enlaces de albaranes viejos sin usar bloquean a la receptora (G1): no es lo que se prueba. */
function desbloqueja(ent: string) {
  sql(`update enlaces_token t set estado = 'revocado'
         from albaranes a join canalizaciones c on c.id = a.canalizacion_id
        where t.objeto_tipo = 'albaran' and t.objeto_id = a.id and t.estado = 'activo'
          and t.usado_at is null and c.entidad_id = '${ent}'`)
}

test.beforeAll(({}, info) => {
  if (motiuSaltClon('super_admin', OFERTANT, RECEPTOR) || info.project.name !== 'escriptori') return
  if (process.env.E2E_ESCRIU !== '1') return
  asseguraConveniVigent('productor', productorDe(OFERTANT))
  asseguraConveniVigent('entidad', entidadDe(RECEPTOR))
  desbloqueja(entidadDe(RECEPTOR))
})

test.beforeEach(({}, info) => {
  const m = motiuSaltClon('super_admin', OFERTANT, RECEPTOR)
  test.skip(m !== null, m ?? '')
  test.skip(process.env.E2E_ESCRIU !== '1', 'Escriu al clon: només amb E2E_ESCRIU=1')
  test.skip(info.project.name !== 'escriptori', 'Emet numeració: una sola passada, a escriptori')
})

test('envasos amb retorn: recollida assistida, retorn parcial, total i anul·lació', async ({ page }) => {
  const prod = productorDe(OFERTANT)
  const ent = entidadDe(RECEPTOR)
  const previst = diaEn(7)

  // 1. La oferta (donación con retorno) y la asignación aprobada con 6 cajas, hace dos horas.
  const oferta = sql(`insert into excedentes (id_excedente, productor_id, producto, kg_total, estado, origen, modalitat, modalitats,
      coste_kg, disponible_desde, disponible_hasta, retorn_envasos, observacions, texto_oferta)
    values ('${ID_OFERTA}', '${prod}', 'Carbassa', 60, 'publicada', 'asistido', 'donacio', '{donacio}',
      0.5, current_date - 1, current_date + 5, 'Sí', '[E2E] envasos ${marca}', '[E2E] Carbassa')
    returning id`).split('\n')[0]
  expect(sql(`select envasos_propietari from excedentes where id = '${oferta}'`)).toBe('ofertant')
  const canal = sqlCom('super_admin', `select (assignar_directe('${oferta}', '${ent}', 60, 'donacio',
      now() - interval '2 hours', 6, null, false, 'Prova E2E envasos')).id`)
  expect(canal).toMatch(/^[0-9a-f-]{36}$/)
  expect(sql(`select caixes_entregades from canalizaciones where id = '${canal}'`)).toBe('6')

  // 2. La recogida asistida, con los envases.
  await entra(page, 'super_admin')
  await page.goto(`/equip/ofertes/${oferta}`)
  const fila = page.getByTestId('od-canalitzacio').first()
  await fila.getByRole('button', { name: BOTO_REGISTRAR }).click({ timeout: 30_000 })
  const dReg = page.getByRole('dialog')
  const reg = dReg.getByTestId('registra-recollida')
  await expect(reg).toBeVisible({ timeout: 30_000 })
  const bloc = reg.getByTestId('rrec-envasos')
  await expect(bloc).toBeVisible()
  const nEnv = bloc.locator('#rrec-envasos-assistit')
  await expect(nEnv).toHaveValue('6')
  // Vacío no deja enviar: es obligatorio en la interfaz.
  await nEnv.fill('')
  await reg.getByRole('button', { name: /^Registra i valida$|^Registra y valida$/ }).click()
  await expect(reg.getByRole('alert')).toBeVisible()
  await nEnv.fill('5')
  await bloc.locator('#rrec-envasos-previst-assistit').fill(previst)
  await bloc.locator('#rrec-envasos-obs-assistit').fill(`[E2E] caixes verdes ${marca}`)
  await reg.getByRole('button', { name: /^Registra i valida$|^Registra y valida$/ }).click()
  await expect(dReg.getByTestId('recollida-validada')).toBeVisible({ timeout: 30_000 })

  expect(sql(`select caixes_entregades || '|' || envasos_retorn_previst || '|' || envasos_observacions
    from canalizaciones where id = '${canal}'`)).toBe(`5|${previst}|[E2E] caixes verdes ${marca}`)
  // El ENT y el REC de esa recogida, emitidos con 5 envases.
  expect(sql(`select string_agg(distinct l.num_cajas::text, ',') from albaran_lineas l
      join albaranes a on a.id = l.albaran_id
     where a.canalizacion_id = '${canal}' and a.tipo in ('ENT', 'REC') and a.estado <> 'anulado'`)).toBe('5')

  // 3. La pestaña de envases.
  await page.goto('/equip/entrades-sortides?pestanya=envasos')
  await expect(page.getByTestId('env-pestanya')).toBeVisible({ timeout: 30_000 })
  await page.getByTestId('env-cerca').fill(ID_OFERTA)
  const filaEnv = page.locator(`[data-testid="env-fila"][data-canalitzacio="${canal}"]`)
  await expect(filaEnv).toBeVisible({ timeout: 30_000 })
  await expect(filaEnv).toHaveAttribute('data-estat', 'pendent')
  await expect(filaEnv.getByTestId('env-pendents')).toContainText('5')

  // «Registrar retorn» de 2 → parcial.
  await filaEnv.getByTestId('env-accio-retorn').click()
  const dlg = page.getByTestId('env-dialeg')
  await expect(dlg.getByTestId('env-form-retorn')).toBeVisible({ timeout: 30_000 })
  await expect(dlg.locator('#env-ret-q')).toHaveValue('5')
  await dlg.locator('#env-ret-q').fill('2')
  await dlg.getByTestId('env-ret-desa').click()
  await expect(dlg.getByTestId('env-dialeg-estat')).toHaveAttribute('data-estat', 'parcial', { timeout: 30_000 })
  await expect(dlg.getByTestId('env-xifra-pendents')).toContainText('3')
  expect(sql(`select caixes_retornades from canalizaciones where id = '${canal}'`)).toBe('2')
  await expect(filaEnv).toHaveAttribute('data-estat', 'parcial', { timeout: 30_000 })

  // El resto (3, el valor propuesto) → retornat.
  await dlg.getByTestId('env-obre-retorn').click()
  await expect(dlg.locator('#env-ret-q')).toHaveValue('3')
  await dlg.getByTestId('env-ret-desa').click()
  await expect(dlg.getByTestId('env-dialeg-estat')).toHaveAttribute('data-estat', 'retornat', { timeout: 30_000 })
  expect(sql(`select caixes_retornades from canalizaciones where id = '${canal}'`)).toBe('5')
  await expect(dlg.getByTestId('env-moviment')).toHaveCount(2)

  // Anular el primer movimiento (el de 2) → parcial; se queda tachado y con su motivo.
  const primer = dlg.getByTestId('env-moviment').first()
  await primer.getByTestId('env-mov-anula').click()
  await primer.getByTestId('env-form-anula').getByRole('textbox').fill('[E2E] recompte equivocat')
  await primer.getByTestId('env-anula-confirma').click()
  await expect(dlg.getByTestId('env-dialeg-estat')).toHaveAttribute('data-estat', 'parcial', { timeout: 30_000 })
  await expect(dlg.locator('[data-testid="env-moviment"][data-anulat="true"]')).toHaveCount(1)
  await expect(dlg.getByTestId('env-mov-motiu')).toContainText('[E2E] recompte equivocat')
  expect(sql(`select caixes_retornades from canalizaciones where id = '${canal}'`)).toBe('3')
  expect(sql(`select count(*) filter (where anulat_at is not null) || '/' || count(*) from envasos_retorns
    where canalizacion_id = '${canal}'`)).toBe('1/2')

  // La ficha de la operación: los envases, en solo lectura.
  await dlg.getByTestId('env-obre-operacio').click()
  const fitxa = page.getByTestId('es-dialeg')
  await expect(fitxa).toBeVisible({ timeout: 30_000 })
  await expect(fitxa.getByTestId('op-envasos')).toContainText('5')
  await expect(fitxa.getByTestId('op-envasos')).toContainText('3')
})

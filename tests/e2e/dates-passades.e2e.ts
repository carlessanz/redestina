// El EQUIPO registra a posteriori (fase 2 del plan de diciembre, 30-11-2026;
// `20270622200000_dates_passades_equip.sql`):
//
//   a. El super_admin da de alta una oferta ASISTIDA con la disponibilidad de hace 3 días (la nota
//      «Data ja passada» sale bajo el campo), la asigna en un acto con la recogida de hace 2 días
//      (fuera de la disponibilidad: solo un aviso; y la nota «Registre a posteriori»), registra la
//      recogida con esa fecha y la valida. Los albaranes llevan ESA fecha y la entidad no recibe
//      ningún aviso desde que empezó la prueba.
//   b. Una entidad, en el Mercat, no puede elegir un día pasado: el calendario empieza hoy, no hay
//      nota de registro a posteriori y la base se lo rechaza (`hora_passada`); al equipo, no.
//
// Solo contra el CLON LOCAL y en escritorio: el caso a emite numeración legal (ENT/REC); la oferta
// queda cerrada y marcada «[E2E]», como en `recollida-un-acte.e2e.ts`. La del caso b se cancela.
//
//   E2E_CLON=1 E2E_ESCRIU=1 npx playwright test tests/e2e/dates-passades.e2e.ts --project escriptori

import { expect, test } from '@playwright/test'
import {
  asseguraConveniVigent, compte, entidadDe, entra, motiuSaltClon, productorDe, sql, sqlCom, tria, triaCercador,
} from './ajuda'

test.describe.configure({ mode: 'serial' })

const OFERTANT = 'productor'
const RECEPTOR = 'receptor-social'
const BOTO_ASSIGNAR = /Registrar i confirmar recollida|Registrar y confirmar recogida/
const BOTO_REGISTRAR = /^Registrar la recollida$|^Registrar la recogida$/
const marca = Date.now()
const OBSERVACIONS = `[E2E] dates passades ${marca}`

let ofertaB: string | null = null

/** El día local de hace `n` días, `AAAA-MM-DD` (el navegador y la prueba, en la misma máquina). */
function diaFa(n: number): string {
  const d = new Date()
  d.setDate(d.getDate() - n)
  const mes = String(d.getMonth() + 1).padStart(2, '0')
  const dia = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mes}-${dia}`
}

/** `AAAA-MM-DD` → `dd/mm/aaaa` (lo que guarda el formulario de la oferta). */
function ddmmaaaa(iso: string): string {
  return iso.split('-').reverse().join('/')
}

/** Los enlaces de albaranes viejos sin usar bloquean a la receptora (G1): no es lo que se prueba. */
function desbloqueja(ent: string) {
  sql(`update enlaces_token t set estado = 'revocado'
         from albaranes a join canalizaciones c on c.id = a.canalizacion_id
        where t.objeto_tipo = 'albaran' and t.objeto_id = a.id and t.estado = 'activo'
          and t.usado_at is null and c.entidad_id = '${ent}'`)
}

/** Ejecuta una consulta COMO una cuenta y la DESHACE: devuelve el error o null (`dies-recollida`). */
function provaCom(rol: string, consulta: string): string | null {
  const c = compte(rol)!
  const uid = sql(`select id from auth.users where email = '${c.email.replace(/'/g, "''")}'`)
  try {
    sql(`begin;
      set local role authenticated;
      select set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', true);
      ${consulta};
      rollback;`)
    return null
  } catch (e) {
    return e instanceof Error ? e.message : String(e)
  }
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

test.afterAll(() => {
  if (motiuSaltClon('super_admin', OFERTANT, RECEPTOR) || !ofertaB) return
  sql(`update excedentes set estado = 'cancelada', motivo_no_colocada = 'Prova E2E' where id = '${ofertaB}'`)
})

test('a. l’equip dona d’alta, assigna i registra a posteriori: albarans amb la data real i cap avís a l’entitat', async ({ page }) => {
  // Del 1 al 3 de enero, «hace 3 días» es del ejercicio anterior (`fora_exercici`): otra prueba.
  const avui = new Date()
  test.skip(avui.getMonth() === 0 && avui.getDate() <= 3, 'els primers dies de gener, la data passada és d’un altre exercici')
  const inici = new Date().toISOString()
  const any = String(avui.getFullYear())
  const disponible = diaFa(3)
  const recollida = diaFa(2)
  const prod = productorDe(OFERTANT)
  const ent = entidadDe(RECEPTOR)
  const lloc = sql(`select id from productor_ubicaciones where productor_id = '${prod}' and es_principal`)
  expect(lloc, 'la ofertante necesita un lugar principal').toMatch(/^[0-9a-f-]{36}$/)
  const familia = sql(`select familia from productos where nombre = 'Carbassa'`)

  await entra(page, 'super_admin')
  // El alta a medias en este navegador (lo que hace el propio formulario al escribir), con la
  // disponibilidad de hace tres días.
  await page.evaluate(([k, l, f, obs, disp]) => {
    localStorage.setItem(k, JSON.stringify({
      datos: {
        familia: f, producte: 'Carbassa', producte_al_camp: 'no', kg: 60, format_entrega: 'caixes', retorn: 'No',
        ubicacio: l, horari: { inici: '08:00', fi: '13:00' }, disponible_fins: disp, causa: 'C4.2',
        observacions: obs,
      },
      pas: 0, pasMaxim: 99, costTocat: true, proposats: [], canviaLloc: false, desat: Date.now(),
    }))
  }, [`redestina-oferta-esborrany:${prod}`, lloc, familia, OBSERVACIONS, ddmmaaaa(disponible)])

  // 1. Alta asistida: el calendario empieza el 1 de enero y la fecha pasada se dice.
  await page.goto('/equip/ofertes')
  await page.getByRole('button', { name: /^Nova oferta assistida$|^Nueva oferta asistida$/ }).first().click()
  const dlg = page.getByRole('dialog')
  await triaCercador(dlg.locator('#dnoa-productor'), sql(`select coalesce(empresa, name) from productores where id = '${prod}'`), prod)
  await expect(dlg.getByTestId('formulari-oferta')).toBeVisible({ timeout: 30_000 })
  const camp = dlg.locator('#of-disponible_fins')
  await expect(camp).toHaveAttribute('min', `${any}-01-01`)
  await expect(camp).toHaveValue(disponible)
  await expect(dlg.getByTestId('avis-posteriori')).toBeVisible()
  // La ofertante de prueba no tiene modalidades en su Operativa: se marca la donación.
  const donacio = dlg.getByRole('checkbox', { name: /^Donaci(ó|ón) / })
  if (!(await donacio.isChecked())) await donacio.click()
  await dlg.getByRole('button', { name: /^Publicar oferta$/ }).click()

  const meva = `from excedentes where productor_id = '${prod}' and observacions = '${OBSERVACIONS}' and created_at >= '${inici}'`
  await expect.poll(() => sql(`select count(*) ${meva}`), { timeout: 20_000 }).toBe('1')
  const oferta = sql(`select id ${meva}`)
  expect(sql(`select estado || '|' || disponible_hasta from excedentes where id = '${oferta}'`)).toBe(`publicada|${disponible}`)

  // 2. Asignación en un acto con la recogida de hace dos días: fuera de la disponibilidad (solo
  //    un aviso) y registro a posteriori (la nota).
  await expect(page).toHaveURL(new RegExp(`/equip/ofertes/${oferta}`), { timeout: 30_000 })
  const form = page.locator('#od-interes')
  await expect(form.getByRole('button', { name: BOTO_ASSIGNAR })).toBeVisible({ timeout: 30_000 })
  await triaCercador(form.locator('#od-interes-entitat'), sql(`select nombre from entidades where id = '${ent}'`), ent)
  await form.locator('#od-interes-kg').fill('60')
  const dia = form.locator('#od-interes-dia')
  await expect(dia).toHaveAttribute('min', `${any}-01-01`)
  await dia.fill(recollida)
  await tria(form.locator('#od-interes-hora'), '10:00')
  await expect(form.getByTestId('od-interes-dia-fora-disp')).toBeVisible()
  await expect(form.getByTestId('avis-posteriori')).toBeVisible()
  await form.getByRole('button', { name: BOTO_ASSIGNAR }).click()
  await expect(page.getByText(/Assignació registrada i confirmada|Asignación registrada y confirmada/)).toBeVisible()
  const canal = sql(`select id from canalizaciones where excedente_id = '${oferta}' and estado <> 'anulada'`)
  expect(canal).toMatch(/^[0-9a-f-]{36}$/)
  expect(sql(`select to_char(data_hora_recollida at time zone 'Europe/Madrid', 'YYYY-MM-DD HH24:MI')
    from canalizaciones where id = '${canal}'`)).toBe(`${recollida} 10:00`)

  // 3. «Registrar la recollida» con esa fecha, y validar en el mismo acto.
  const fila = page.getByTestId('od-canalitzacio').first()
  await fila.getByRole('button', { name: BOTO_REGISTRAR }).click()
  const dReg = page.getByRole('dialog')
  const reg = dReg.getByTestId('registra-recollida')
  await expect(reg).toBeVisible({ timeout: 30_000 })
  const data = reg.locator('#rrec-data-assistit')
  await expect(data).toHaveAttribute('min', `${any}-01-01T00:00`)
  await data.fill(`${recollida}T10:00`)
  await expect(reg.getByTestId('avis-posteriori')).toBeVisible()
  await reg.getByRole('button', { name: /^Registra i valida$|^Registra y valida$/ }).click()
  await expect(dReg.getByTestId('recollida-validada')).toBeVisible({ timeout: 30_000 })

  // Los albaranes de esa recogida, emitidos y conciliados CON LA FECHA REAL.
  expect(sql(`select string_agg(tipo || ':' || estado || ':' || (((recogida->>'fecha_hora')::timestamptz at time zone 'Europe/Madrid')::date = date '${recollida}'), ',' order by tipo)
    from albaranes where excedente_id = '${oferta}' and estado <> 'anulado'`)).toBe('ENT:conciliado:true,REC:conciliado:true')
  expect(sql(`select estado || ':' || (kg_conciliados = 60) from canalizaciones where id = '${canal}'`)).toBe('conciliada:true')
  await expect.poll(() => sql(`select estado from excedentes where id = '${oferta}'`)).toBe('cerrada')

  // Ni un aviso a la entidad: es un registro a posteriori.
  expect(sql(`select count(*) from avisos where destinatari_tipo = 'entidad' and destinatari_id = '${ent}'
    and created_at >= '${inici}'`)).toBe('0')
})

test('b. una entitat, al Mercat, no pot triar un dia passat', async ({ page }) => {
  const prod = productorDe(OFERTANT)
  const ent = entidadDe(RECEPTOR)
  ofertaB = sql(`insert into excedentes (id_excedente, productor_id, producto, kg_total, estado, origen, modalitat, modalitats,
      coste_kg, disponible_hasta, hora_recollida_inici, hora_recollida_fi, observacions, texto_oferta)
    values ('E-E2E-DP-${marca}', '${prod}', 'Carbassa', 80, 'publicada', 'asistido', 'donacio', '{donacio}',
      0.5, current_date + 5, '08:00', '13:00', '[E2E] dates passades (Mercat)', '[E2E] Carbassa')
    returning id`).split('\n')[0]
  // La receptora tiene que poder verla (RLS). Un SELECT: el `commit` de `sqlCom` no escribe nada.
  test.skip(sqlCom(RECEPTOR, `select count(*) from excedentes where id = '${ofertaB}'`) !== '1',
    'la receptora de prova no veu una donació al clon')

  await entra(page, RECEPTOR)
  await page.goto(`/receptor/mercat?oferta=${ofertaB}&accio=interes`)
  const dialeg = page.getByRole('dialog')
  await expect(dialeg).toBeVisible({ timeout: 30_000 })
  // El calendario empieza hoy, y con un día pasado no hay nota de registro a posteriori.
  const dia = dialeg.locator('#mk-dia')
  await expect(dia).toHaveAttribute('min', diaFa(0))
  await dia.fill(diaFa(1))
  await tria(dialeg.locator('#mk-hora'), '10:00')
  await expect(dialeg.getByTestId('avis-posteriori')).toHaveCount(0)

  // La base se lo rechaza a la entidad; al equipo, no por la fecha pasada.
  const ahir = `((current_date - 1) + time '10:00') at time zone 'Europe/Madrid'`
  expect(provaCom(RECEPTOR, `select manifestar_interes('${ofertaB}', '${ent}', 10, null, null, null, ${ahir})`))
    .toMatch(/hora_passada/)
  expect(provaCom('super_admin', `select manifestar_interes_assistit('${ofertaB}', '${ent}', 10, null, null, null, ${ahir})`) ?? '')
    .not.toMatch(/hora_passada/)
})

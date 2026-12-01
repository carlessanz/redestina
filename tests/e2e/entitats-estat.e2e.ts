// Plan 1 CRM y registro de entidades, rebanada 1A (20270501100000): el estado de las fichas.
// Una entidad INACTIVA no ve el Mercat ni puede mostrar interés (tampoco asistido), el equipo
// no la encuentra en su selector, y activar exige NIF válido y razón social. Las RPC se llaman
// COMO cada cuenta (`sqlCom`), igual que desde su sesión.
//
// Solo contra el CLON LOCAL y en escritorio: desactiva fichas de prueba compartidas y las
// deja como estaban al acabar.

import { expect, test } from '@playwright/test'
import {
  entidadDe, entra, marcaFiltre, motiuSaltClon, netejaFiltres, productorDe, sql, sqlCom, suggerimentsDe, tria,
  xipsActius,
} from './ajuda'

test.describe.configure({ mode: 'serial' })

const SOCIAL = 'receptor-social'
const COMERCIAL = 'receptor-comercial'
const marca = Date.now()

let social = ''
let nomSocial = ''
let comercial = ''
let nifComercial = ''
let ofertaId = ''
let orgDoble = ''

/**
 * Vuelve una entidad a `activo = true` con su NIF original sin pasar por el trigger (la prueba del
 * NIF le deja uno inválido o ninguno).
 * Desde B1 (20270518100000) el estado CRM manda: se repone también `estat_crm = 'actiu'`, que el
 * trigger no deriva con él apagado.
 */
function reactivaSenseTrigger(id: string, nif: string) {
  sql(`begin; set local session_replication_role = replica;
       update entidades set activo = true, estat_crm = 'actiu', nif = '${nif}' where id = '${id}'; commit;`)
}

test.beforeEach(({}, info) => {
  const m = motiuSaltClon('productor', SOCIAL, COMERCIAL, 'super_admin', 'equip')
  test.skip(m !== null, m ?? '')
  test.skip(info.project.name !== 'escriptori', 'Desactiva fitxes de prova compartides: només a escriptori')
})

test.beforeAll(() => {
  if (motiuSaltClon('productor', SOCIAL, COMERCIAL, 'super_admin', 'equip') !== null) return
  social = entidadDe(SOCIAL)
  comercial = entidadDe(COMERCIAL)
  nomSocial = sql(`select nombre from entidades where id = '${social}'`)
  nifComercial = sql(`select coalesce(nif, '') from entidades where id = '${comercial}'`)
  // Activar exige razón social (P9): la ficha social de prueba no la tiene.
  sql(`update entidades set razon_social = coalesce(razon_social, nombre) where id = '${social}'`)
  const prod = productorDe('productor')
  ofertaId = sql(`insert into excedentes (id_excedente, productor_id, producto, kg_total, estado, origen, modalitat, modalitats, coste_kg, disponible_hasta, observacions, texto_oferta)
    values ('E-E2E-EST-${marca}', '${prod}', 'Carbassa', 100, 'publicada', 'asistido', 'donacio', '{donacio}', 0.5, current_date + 5, '[E2E] estat', '[E2E]')
    returning id`).split('\n')[0]
})

test.afterAll(() => {
  if (!social) return
  // Lo que se tocó vuelve a estar activo, pase lo que pase en las pruebas.
  if (sql(`select activo from entidades where id = '${social}'`) === 'f') {
    sqlCom('super_admin', `select activar_fitxa('entidad', '${social}')`)
  }
  if (sql(`select activo from entidades where id = '${comercial}'`) === 'f') reactivaSenseTrigger(comercial, nifComercial)
  if (ofertaId) {
    try { sql(`delete from excedentes where id = '${ofertaId}'`) } catch { sql(`update excedentes set estado = 'cancelada' where id = '${ofertaId}'`) }
  }
  if (orgDoble) {
    const p = sql(`select coalesce((select id::text from productores where organizacion_id = '${orgDoble}'), '')`)
    if (p) sqlCom('super_admin', `select borrar_ficha_completa('productor', '${p}', true)`)
  }
})

test('el super_admin desactiva una entidad: queda en el historial con su autor', () => {
  // `sqlCom` descarta las líneas que empiezan por «{»: se piden los campos, no el jsonb.
  const r = sqlCom('super_admin', `select r->>'tipus' || '|' || (r->>'activo') || '|' || (r->>'canviat') from desactivar_fitxa('entidad', '${social}') r`)
  expect(r).toBe('entidad|false|true')
  expect(sql(`select activo from entidades where id = '${social}'`)).toBe('f')
  expect(sql(`select h.activo || '|' || u.email from fitxa_estat_hist h join auth.users u on u.id = h.per
               where h.entidad_id = '${social}' order by h.at desc limit 1`)).toMatch(/^false\|/)
  // Idempotente: repetir no escribe otra fila.
  const n = sql(`select count(*) from fitxa_estat_hist where entidad_id = '${social}'`)
  expect(sqlCom('super_admin', `select desactivar_fitxa('entidad', '${social}')->>'canviat'`)).toBe('false')
  expect(sql(`select count(*) from fitxa_estat_hist where entidad_id = '${social}'`)).toBe(n)
  // (Aquí se comprobaba que un `tecnic` no podía activarla: el rol se retiró el 25-11-2026 y la
  // cuenta `equip` es un Dinamitzador, que sí puede. La activaría de verdad: se quita.)
})

// Lo que deja de ver es la rama del Mercat (`modalitats_compatibles_meves()` vacía): las
// ofertas con las que YA tiene relación (interés, canalización, un envío pendiente) siguen
// en su lista por la rama de historial, y ahí el interés lo corta `comprova_interes()`.
test('una entidad inactiva ve el aviso en el Mercat y no ve las ofertas nuevas', async ({ page }) => {
  expect(sqlCom(SOCIAL, `select count(*) from excedentes where id = '${ofertaId}'`)).toBe('0')
  await entra(page, SOCIAL)
  await page.goto('/receptor/mercat')
  await expect(page.getByTestId('mercat-inactiva')).toBeVisible()
})

test('ni el interés propio ni el asistido entran para una entidad inactiva', () => {
  expect(() => sqlCom(SOCIAL, `select manifestar_interes('${ofertaId}', '${social}', 10)`)).toThrow(/entitat_inactiva/)
  expect(() => sqlCom('super_admin', `select manifestar_interes_assistit('${ofertaId}', '${social}', 10)`)).toThrow(/entitat_inactiva/)
})

test('el selector del interés asistido del equipo no ofrece la entidad inactiva', async ({ page }) => {
  await entra(page, 'super_admin')
  await page.goto(`/equip/ofertes/${ofertaId}`)
  const sel = page.locator('#od-interes-entitat')
  await expect(sel).toBeVisible()
  // Cargadas las opciones (hay otras entidades activas), la inactiva no está: es un buscador
  // (19-11-2026), así que se busca por su nombre y no debe salir ninguna sugerencia suya.
  await expect.poll(async () => (await suggerimentsDe(sel)).length).toBeGreaterThan(1)
  expect((await suggerimentsDe(sel, nomSocial)).filter((o) => o.includes(nomSocial))).toHaveLength(0)
})

test('reactivarla le devuelve las ofertas nuevas del Mercat', async ({ page }) => {
  expect(sqlCom('super_admin', `select (r->>'activo') || '|' || (r->>'canviat') from activar_fitxa('entidad', '${social}') r`)).toBe('true|true')
  await entra(page, SOCIAL)
  await page.goto('/receptor/mercat')
  expect(sqlCom(SOCIAL, `select count(*) from excedentes where id = '${ofertaId}'`)).toBe('1')
  await page.waitForLoadState('networkidle')
  await expect(page.getByTestId('mercat-inactiva')).toHaveCount(0)
})

test('activar exige un NIF válido y, si no hay, el NIF', () => {
  sqlCom('super_admin', `select desactivar_fitxa('entidad', '${comercial}')`)
  // Un NIF que no pasa el dígito de control. Desde la siembra de la fase 6 la comercial de prueba
  // lo tiene VÁLIDO, así que se le pone uno inválido sin el trigger (`entidades_nif` lo rechazaría);
  // `reactivaSenseTrigger` le devuelve el suyo al acabar.
  sql(`begin; set local session_replication_role = replica;
       update entidades set nif = 'B00000001' where id = '${comercial}'; commit;`)
  expect(sql(`select nif_valid('B00000001')`)).toBe('f')
  expect(() => sqlCom('super_admin', `select activar_fitxa('entidad', '${comercial}')`)).toThrow(/nif_invalid/)
  sql(`update entidades set nif = null where id = '${comercial}'`)
  expect(() => sqlCom('super_admin', `select activar_fitxa('entidad', '${comercial}')`)).toThrow(/falta_nif/)
  expect(sql(`select activo from entidades where id = '${comercial}'`)).toBe('f')
  reactivaSenseTrigger(comercial, nifComercial)
  expect(sql(`select activo from entidades where id = '${comercial}'`)).toBe('t')
})

test('la búsqueda del equipo encuentra por NIF y por nombre; un externo no busca', () => {
  const porNif = sqlCom('equip', `select count(*) from cerca_entitats('B0000')`)
  expect(Number(porNif)).toBeGreaterThan(0)
  const porNom = sqlCom('equip', `select string_agg(nom_comercial, ',') from cerca_entitats('${nomSocial.slice(0, 8).replace(/'/g, "''")}')`)
  expect(porNom).toContain(nomSocial)
  expect(sqlCom('equip', `select count(*) from cerca_entitats('ab')`)).toBe('0')
  expect(() => sqlCom(SOCIAL, `select * from cerca_entitats('B0000')`)).toThrow(/Nomes l'equip pot cercar/)
})

// ---------------------------------------------------------------------------
// Plan 2, B1 (20270518100000): el ESTADO CRM por papel manda y `activo` se deriva (D8).
// ---------------------------------------------------------------------------

test('B1 · «En desenvolupament» saca a la entidad del Mercat y del interés; Actiu la devuelve', () => {
  sqlCom('super_admin', `select fixar_estat_crm('entidad', '${social}', 'en_desenvolupament')`)
  expect(sql(`select estat_crm || '|' || activo from entidades where id = '${social}'`)).toBe('en_desenvolupament|false')
  expect(sql(`select estat_crm || '|' || activo from fitxa_estat_hist where entidad_id = '${social}' order by at desc limit 1`))
    .toBe('en_desenvolupament|false')
  expect(sqlCom(SOCIAL, `select count(*) from excedentes where id = '${ofertaId}'`)).toBe('0')
  expect(() => sqlCom(SOCIAL, `select manifestar_interes('${ofertaId}', '${social}', 10)`)).toThrow(/entitat_inactiva/)

  sqlCom('super_admin', `select fixar_estat_crm('entidad', '${social}', 'actiu')`)
  expect(sql(`select estat_crm || '|' || activo from entidades where id = '${social}'`)).toBe('actiu|true')
  expect(sqlCom(SOCIAL, `select count(*) from excedentes where id = '${ofertaId}'`)).toBe('1')
})

test('B1 · Actiu sin NIF → falta_nif; el camino legado (desactivar_fitxa) deja Inactiu', () => {
  // Desactivar por la RPC de siempre: el trigger lo traduce a `inactiu` (estaba `actiu`).
  sqlCom('super_admin', `select desactivar_fitxa('entidad', '${comercial}')`)
  expect(sql(`select estat_crm || '|' || activo from entidades where id = '${comercial}'`)).toBe('inactiu|false')
  sql(`update entidades set nif = null where id = '${comercial}'`)
  expect(() => sqlCom('super_admin', `select fixar_estat_crm('entidad', '${comercial}', 'actiu')`)).toThrow(/falta_nif/)
  expect(sql(`select estat_crm || '|' || activo from entidades where id = '${comercial}'`)).toBe('inactiu|false')
  expect(() => sqlCom('super_admin', `select fixar_estat_crm('entidad', '${comercial}', 'activa')`)).toThrow(/estat_desconegut/)
  reactivaSenseTrigger(comercial, nifComercial)
  expect(sql(`select estat_crm || '|' || activo from entidades where id = '${comercial}'`)).toBe('actiu|true')
})

test('B1 · doble rol: dos estados independientes en «Estat i papers», y el listado por defecto solo enseña Actiu', async ({ page }) => {
  const nom = `E2E B1 doble ${marca}`
  // Una organización con los dos papeles, sin NIF: ofertante Potencial, receptora En desenvolupament.
  orgDoble = sql(`insert into productores (name, empresa, es_test, estat_crm)
    values ('Persona E2E', '${nom}', true, 'potencial') returning organizacion_id`).split('\n')[0]
  sql(`insert into entidades (nombre, tipo_receptor, es_test, organizacion_id, estat_crm)
    values ('${nom}', 'social', true, '${orgDoble}', 'en_desenvolupament')`)
  expect(sql(`select productor_estat_crm || '|' || entidad_estat_crm || '|' || estat_crm || '|' || activa
                from v_entitats_llistat where id = '${orgDoble}'`)).toBe('potencial|en_desenvolupament|en_desenvolupament|false')

  await entra(page, 'super_admin')
  await page.goto(`/equip/entitats/${orgDoble}?pestanya=intern`)
  await expect(page.getByTestId('rols-productor-badge')).toHaveText(/^Potencial$/, { timeout: 20_000 })
  await expect(page.getByTestId('rols-entidad-badge')).toHaveText(/^(En desenvolupament|En desarrollo)$/)
  await expect(page.getByTestId('capcalera-estat-ofertant')).toContainText(/potencial/i)

  // Cambiar uno no toca el otro.
  await tria(page.getByTestId('rols-entidad-estat'), 'inactiu')
  await expect(page.getByTestId('rols-entidad-badge')).toHaveText(/^(Inactiu|Inactivo)$/)
  await expect(page.getByTestId('rols-productor-badge')).toHaveText(/^Potencial$/)
  expect(sql(`select p.estat_crm || '|' || e.estat_crm from productores p join entidades e using (organizacion_id)
               where p.organizacion_id = '${orgDoble}'`)).toBe('potencial|inactiu')

  // Actiu sin NIF: el trigger lo corta y la pantalla lo dice; el estado no cambia.
  await tria(page.getByTestId('rols-productor-estat'), 'actiu')
  await expect(page.getByText(/Cal el NIF per activar-la|Hace falta el NIF para activarla/)).toBeVisible()
  await expect(page.getByTestId('rols-productor-badge')).toHaveText(/^Potencial$/)
  expect(sql(`select estat_crm from productores where organizacion_id = '${orgDoble}'`)).toBe('potencial')

  // El listado abre con «Estat: Actiu» (un chip, con el panel plegado): la organización no sale
  // hasta pedir su estado.
  await page.goto('/equip/entitats')
  await expect(page.getByTestId('entitat-fila').first()).toBeVisible({ timeout: 20_000 })
  await expect(page.getByTestId('pf-panell')).toBeHidden()
  expect(await xipsActius(page)).toEqual([expect.stringMatching(/^Estat: Actiu|^Estado: Activo/)])
  await page.getByRole('searchbox').fill(nom)
  await expect(page.getByTestId('entitat-fila')).toHaveCount(0)
  await marcaFiltre(page, 'estat', 'actiu')
  await marcaFiltre(page, 'estat', 'potencial')
  await expect(page.getByTestId('entitat-fila')).toHaveCount(1)
  await expect(page.getByTestId('entitat-fila').getByTestId('entitat-estat')).toHaveText(/^Potencial$/)
  // Con UN papel marcado manda el estado de ese papel: como receptora está Inactiu.
  await marcaFiltre(page, 'rol', 'receptor')
  await expect(page.getByTestId('entitat-fila')).toHaveCount(0)
  await marcaFiltre(page, 'estat', 'inactiu')
  await expect(page.getByTestId('entitat-fila')).toHaveCount(1)
})

test('Entitats · panel plegado, filtro con chip y recuento, orden por columna en los dos sentidos y PDF de lo filtrado', async ({ page }) => {
  await entra(page, 'super_admin')
  await page.goto('/equip/entitats')
  await expect(page.getByTestId('entitat-fila').first()).toBeVisible({ timeout: 20_000 })
  // Nace plegado; «Filtres (1)» por el «Actiu» de entrada.
  await expect(page.getByTestId('pf-panell')).toBeHidden()
  await expect(page.getByTestId('pf-boto')).toContainText('(1)')
  const actives = Number(sql(`select count(*) from v_entitats_llistat where estat_crm = 'actiu'`))
  const total = Number(sql(`select count(*) from v_entitats_llistat`))
  await expect(page.getByTestId('pf-recompte')).toHaveText(new RegExp(`(Mostrant|Mostrando) ${actives} de ${total}`))

  // Marcar «Receptor»: chip nuevo y el recuento cuadra con la base y con las filas.
  const receptores = Number(sql(`select count(*) from v_entitats_llistat where es_receptora and entidad_estat_crm = 'actiu'`))
  await marcaFiltre(page, 'rol', 'receptor')
  // En escritorio el panel se queda abierto como columna (el botón dice «Amaga els filtres»).
  await expect(page.getByTestId('pf-xip')).toHaveCount(2)
  expect(await xipsActius(page)).toContainEqual(expect.stringMatching(/^Rol: Receptor/))
  await expect(page.getByTestId('pf-recompte')).toHaveText(new RegExp(`(Mostrant|Mostrando) ${receptores} de ${total}`))
  await expect(page.getByTestId('entitat-fila')).toHaveCount(receptores)
  await expect(page.getByTestId('exp-avis')).toHaveText(new RegExp(`${receptores}`))

  // Orden: por defecto, por nombre; la flecha lo invierte y vuelve.
  const th = page.getByTestId('ordre-nom').first().locator('xpath=ancestor::th')
  await expect(th).toHaveAttribute('aria-sort', 'ascending')
  const noms = () => page.getByTestId('entitat-fila').locator('td:first-child a').allInnerTexts()
  const abans = await noms()
  // Un clic por sentido, esperando el `aria-sort` (la flecha de cualquiera de las dos tablas).
  await page.getByTestId('ordre-nom').first().click()
  await expect(th).toHaveAttribute('aria-sort', 'descending')
  await expect(page).toHaveURL(/ordre=nom\.desc/)
  const despres = await noms()
  expect(despres[0]).not.toBe(abans[0])
  await page.getByTestId('ordre-nom').first().click()
  await expect(th).toHaveAttribute('aria-sort', 'ascending')
  await expect(page).not.toHaveURL(/ordre=/)
  // Otra columna («Conveni»: primero las que los tienen todos). Con el panel abierto las fechas no
  // caben (se esconden por el ancho del contenedor) y el desplegable «Ordena» las ofrece.
  await page.getByTestId('ordre-conveni').first().click()
  await expect(page.getByTestId('ordre-conveni').first().locator('xpath=ancestor::th')).toHaveAttribute('aria-sort', 'ascending')
  await expect(th).toHaveAttribute('aria-sort', 'none')
  await expect(page.getByTestId('ordre-activitat').first()).toBeHidden()
  await expect(page.locator('#ent-ordre')).toBeVisible()
  await page.getByTestId('ordre-nom').first().click()
  await expect(th).toHaveAttribute('aria-sort', 'ascending')

  // El PDF de lo filtrado.
  const [baixada] = await Promise.all([page.waitForEvent('download'), page.getByTestId('exp-pdf').click()])
  expect(baixada.suggestedFilename()).toMatch(/^entitats-\d{4}-\d{2}-\d{2}\.pdf$/)

  // «Neteja-ho tot» quita también el «Actiu»; al volver a entrar, reaparece.
  await netejaFiltres(page)
  await expect(page.getByTestId('pf-recompte')).toHaveText(new RegExp(`(Mostrant|Mostrando) ${total} de ${total}`))
  await page.reload()
  await expect(page.getByTestId('pf-xip')).toHaveCount(1)
  await expect(page.getByTestId('pf-recompte')).toHaveText(new RegExp(`(Mostrant|Mostrando) ${actives} de ${total}`))
})


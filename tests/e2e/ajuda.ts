// Utilidades de las E2E: cuentas, cortina y entrar.

import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { expect, type Locator, type Page } from '@playwright/test'

export interface Compte { etiqueta: string; email: string; password: string; rol: string }

/** Las cuentas de `scripts/data/cuentas-prueba.json` (o `CUENTAS_PRUEBA`); vacío si no hay. */
export function comptes(): Compte[] {
  try {
    const raw = process.env.CUENTAS_PRUEBA ?? readFileSync('scripts/data/cuentas-prueba.json', 'utf8')
    return JSON.parse(raw) as Compte[]
  } catch {
    return []
  }
}

/** Por etiqueta (`receptor-carles`) o, si no, la primera con ese rol (`receptor`). */
export function compte(rol: string): Compte | undefined {
  return comptes().find((c) => c.etiqueta === rol) ?? comptes().find((c) => c.rol === rol)
}

/** ¿Corremos contra el clon local? (`E2E_CLON=1`, ver `playwright.config.ts`). */
export const CLON = process.env.E2E_CLON === '1'

/** ¿Hay lo necesario para correr? Si no, la prueba se salta con el motivo. */
export function motiuSalt(rol: string): string | null {
  if (!CLON && !process.env.E2E_CORTINA) return 'Falta E2E_CORTINA (la contrasenya de la cortina)'
  if (!compte(rol)) return `Falta una compte «${rol}» a scripts/data/cuentas-prueba.json`
  return null
}

/**
 * Las pruebas que ESCRIBEN de verdad (emitir, cerrar, registrar destinos) solo corren contra
 * el clon local, y lo comprueban dos veces: la variable y que el frontend del clon apunte a
 * 127.0.0.1 (misma defensa que `scripts/local/*`). Contra producción se saltan.
 */
export function motiuSaltClon(...rols: string[]): string | null {
  if (!CLON) return 'Només contra el clon local (E2E_CLON=1)'
  const env = existsSync('.env.supabase-local.local') ? readFileSync('.env.supabase-local.local', 'utf8') : ''
  if (!/VITE_SUPABASE_URL=http:\/\/(127\.0\.0\.1|localhost)/.test(env)) {
    return 'El frontend del clon no apunta a 127.0.0.1 (.env.supabase-local.local)'
  }
  for (const r of rols) {
    const m = motiuSalt(r)
    if (m) return m
  }
  return null
}

/**
 * SQL contra la base del CLON (como `postgres`, así que `auth.uid()` es nulo y los jobs pasan
 * su guarda). Devuelve la salida de `psql -At`. Solo con `motiuSaltClon()` resuelto: es la
 * forma de preparar datos y de disparar `marcar_excedentes_vencidos()` sin esperar a cron.
 */
export function sql(consulta: string): string {
  if (!CLON) throw new Error('sql() només contra el clon local')
  return execFileSync('docker', [
    'exec', '-i', 'supabase_db_Redestina', 'psql', '-U', 'postgres', '-At', '-v', 'ON_ERROR_STOP=1', '-c', consulta,
  ], { encoding: 'utf8' }).trim()
}

/** El `productor_id` de la cuenta con ese rol (por su membresía activa). */
export function productorDe(rol: string): string {
  const c = compte(rol)!
  return sql(`select m.productor_id from membresias m join auth.users u on u.id = m.user_id
               where u.email = '${c.email.replace(/'/g, "''")}' and m.productor_id is not null and m.activo
               limit 1`)
}

/** Pasa la cortina de contraseña (§9). La cookie dura 7 días en el contexto de la prueba. */
export async function passaCortina(page: Page): Promise<void> {
  await page.goto('/')
  if (CLON) return
  const camp = page.locator('input[type="password"]').first()
  if (await camp.isVisible().catch(() => false)) {
    await camp.fill(process.env.E2E_CORTINA ?? '')
    await camp.press('Enter')
    await page.waitForLoadState('networkidle')
  }
}

/** Entra con una cuenta: /admin para el equipo, /login para el resto. */
export async function entra(page: Page, rol: string): Promise<void> {
  const c = compte(rol)!
  await passaCortina(page)
  const esEquip = ['equip', 'super_admin'].includes(c.rol)
  await page.goto(esEquip ? '/admin' : '/login')
  await page.locator('input[type="email"]').first().fill(c.email)
  await page.locator('input[type="password"]').first().fill(c.password)
  await page.locator('button[type="submit"]').first().click()
  await page.waitForURL((u) => !/\/(login|admin)$/.test(u.pathname), { timeout: 30_000 })
}

/** El `entidad_id` de la cuenta (por etiqueta o rol), por su membresía activa. */
export function entidadDe(rol: string): string {
  const c = compte(rol)!
  return sql(`select m.entidad_id from membresias m join auth.users u on u.id = m.user_id
               where u.email = '${c.email.replace(/'/g, "''")}' and m.entidad_id is not null and m.activo
               limit 1`)
}

/**
 * Ejecuta SQL COMO una cuenta (rol `authenticated` y su `sub` en los claims), en una
 * transacción: es como llamar a una RPC desde su sesión, sin pasar por la pantalla. Sirve
 * para preparar lo que en la vida real haría otra persona (el equipo aprobando, p. ej.).
 */
export function sqlCom(rol: string, consulta: string): string {
  const c = compte(rol)!
  const uid = sql(`select id from auth.users where email = '${c.email.replace(/'/g, "''")}'`)
  const sortida = sql(`begin;
    set local role authenticated;
    select set_config('request.jwt.claims', '{"sub":"${uid}","role":"authenticated"}', true);
    ${consulta};
    commit;`)
  // La última línea con contenido es el resultado de la consulta (antes van los de set_config).
  return sortida.split('\n').filter((l) => l && !l.startsWith('{') && l !== 'BEGIN' && l !== 'COMMIT' && l !== 'SET').pop() ?? ''
}

/**
 * Desde la siembra de la fase 6 de los puntos 4-6 TODAS las fichas de prueba tienen su Conveni de
 * col·laboració DECLARAT vigente, y las pruebas que asignan donaciones lo necesitan. Una prueba que
 * quiera recorrer el camino que lo crea (declararlo, firmarlo) se lo quita antes con
 * `resolConveniVigent` y, al acabar, `asseguraConveniVigent` lo repone si ella no llegó a hacerlo:
 * contrafirma el que se quedó firmado o, si no hay, declara uno (como el super_admin en la ficha).
 */
function tipusConveni(tipoOrg: 'productor' | 'entidad'): string {
  return tipoOrg === 'productor' ? 'col_productor' : 'col_receptor'
}
function columnaOrg(tipoOrg: 'productor' | 'entidad'): string {
  return tipoOrg === 'productor' ? 'productor_id' : 'entidad_id'
}

/** Resuelve el Conveni de col·laboració vigente de la ficha (si lo tiene). */
export function resolConveniVigent(tipoOrg: 'productor' | 'entidad', id: string): void {
  sql(`update convenios set estado = 'resolt', motivo_resolucion = 'Prova E2E'
        where ${columnaOrg(tipoOrg)} = '${id}' and tipo = '${tipusConveni(tipoOrg)}' and estado = 'vigent'`)
}

/** Deja la ficha con su Conveni de col·laboració vigente: no toca nada si ya lo tiene. */
export function asseguraConveniVigent(tipoOrg: 'productor' | 'entidad', id: string): void {
  const on = `${columnaOrg(tipoOrg)} = '${id}' and tipo = '${tipusConveni(tipoOrg)}'`
  if (sql(`select count(*) from convenios where ${on} and estado = 'vigent'`) !== '0') return
  const signat = sql(`select id from convenios where ${on} and estado = 'firmat' order by created_at desc limit 1`)
  if (signat) {
    sqlCom('super_admin', `select contrafirmar_convenio('${signat}')`)
    return
  }
  sqlCom('super_admin', `select (declarar_conveni('${tipoOrg}', '${id}', '${tipusConveni(tipoOrg)}', 'Persona de Prova', 'Gerent', null, 'Prova E2E', null)).id`)
}

/**
 * Elige una opción de un `Desplegable` (el Select de Radix, `components/Desplegable.tsx`):
 * `selectOption` solo sirve para `<select>` nativos. Por valor (string, el `data-valor` de la
 * opción), por texto o por posición (la 0 es la opción vacía si la hay, como en el nativo).
 */
/**
 * La ficha de una entidad del equipo va por pestañas (03-11-2026), y la del actor también
 * (04-11-2026, `dades` · `contacte` · `operativa`); las que no tocan están ocultas: antes de
 * mirar o tocar un bloque, se abre la suya. Ir directo con `?pestanya=<nom>` hace lo mismo sin
 * el clic.
 */
const NOMS_PESTANYA = {
  dades: /^Dades de l’entitat|^Datos de la entidad/,
  // «Contacte» a secas en la ficha del actor («La meva organització»).
  contacte: /^Contacte|^Contacto/,
  operativa: /^Operativa/,
  diagnostic: /^Diagnòstic i perfil|^Diagnóstico y perfil/,
  documentacio: /^Documentaci[óo]/,
  intern: /^Gesti[óo]n? interna/,
} as const
export async function pestanya(page: Page, nom: keyof typeof NOMS_PESTANYA): Promise<void> {
  await page.getByRole('tab', { name: NOMS_PESTANYA[nom] }).click()
}

export async function tria(
  control: Locator,
  opcio: string | { text: string | RegExp } | { index: number },
): Promise<void> {
  await control.click()
  const llista = control.page().getByRole('listbox')
  const op = typeof opcio === 'string'
    ? llista.locator(`[data-valor="${opcio}"]`)
    : 'text' in opcio
      ? llista.getByRole('option', { name: opcio.text })
      : llista.getByRole('option').nth(opcio.index)
  await op.click()
  await llista.waitFor({ state: 'hidden' })
}

/**
 * Elige una sugerencia de un buscador predictivo (`CercadorOpcions`/`SelectorEntitat`, 19-11-2026):
 * no es un `Desplegable`, así que `tria()` no sirve. Escribe `escriu` en el campo y pulsa la
 * sugerencia con ese `valor` (su `data-valor`, p. ej. el id de la ficha) o, sin él, la primera.
 */
export async function triaCercador(control: Locator, escriu: string, valor?: string): Promise<void> {
  await control.click()
  await control.fill(escriu)
  const id = await control.getAttribute('id')
  const llista = control.page().locator(`[id="${id}-llista"]`)
  const op = valor !== undefined ? llista.locator(`[data-valor="${valor}"]`) : llista.getByRole('option').first()
  await op.click()
  await llista.waitFor({ state: 'hidden' })
}

/**
 * Los textos de las sugerencias de un buscador predictivo (nombre y detalle juntos), tras
 * escribir `escriu` (vacío = la lista sin filtrar, hasta el máximo del componente).
 */
export async function suggerimentsDe(control: Locator, escriu = ''): Promise<string[]> {
  // Desde el 25-11-2026 un clic con el foco puesto también reabre la lista (antes, tras un
  // «Escape» el campo conservaba el foco y el clic no hacía nada). Se sigue partiendo de un foco
  // nuevo para que lo escrito antes no cuente como consulta.
  await control.blur()
  await control.click()
  await control.fill(escriu)
  // Con el campo vacío, la flecha abajo abre la lista aunque `fill('')` no haya cambiado nada.
  if (!escriu) await control.press('ArrowDown')
  const id = await control.getAttribute('id')
  const opcions = control.page().locator(`[id="${id}-llista"] [role="option"]`)
  await opcions.first().waitFor({ timeout: 2_000 }).catch(() => { /* sin sugerencias */ })
  const textos = await opcions.allTextContents()
  await control.page().keyboard.press('Escape')
  await control.blur()
  return textos
}

/** Los textos de las opciones de un `Desplegable` (abre la lista y la vuelve a cerrar). */
export async function opcionsDe(control: Locator): Promise<string[]> {
  await control.click()
  const llista = control.page().getByRole('listbox')
  const textos = await llista.getByRole('option').allTextContents()
  await control.page().keyboard.press('Escape')
  await llista.waitFor({ state: 'hidden' })
  return textos
}

// ---------------------------------------------------------------------------
// Panel de filtros, ordenación y exportación (filtros unificados, 01-12-2026). El panel nace
// PLEGADO en todas las pantallas: en escritorio es una columna lateral que se despliega con
// «Filtres» (`pf-boto`); por debajo de `lg`, una hoja que se cierra con «Mostra N…» (`pf-veure`).
// ---------------------------------------------------------------------------

/** Despliega el panel (columna u hoja) si no está ya a la vista. `dins` acota a una pestaña o zona. */
export async function obreFiltres(page: Page, dins?: Locator): Promise<void> {
  const arrel = dins ?? page
  if (await arrel.getByTestId('pf-panell').first().isVisible().catch(() => false)) return
  await arrel.getByTestId('pf-boto').first().click()
  await arrel.getByTestId('pf-panell').first().waitFor({ state: 'visible' })
}

/** Cierra la hoja del móvil si está abierta (en escritorio la columna se queda: no molesta). */
export async function tancaFiltres(page: Page): Promise<void> {
  const veure = page.getByTestId('pf-veure')
  if (await veure.isVisible().catch(() => false)) {
    await veure.click()
    await veure.waitFor({ state: 'hidden' })
  }
}

/**
 * Marca (o desmarca) una opción de una faceta: abre el panel, despliega la sección si hace falta,
 * pulsa «Mostra'n més» si la opción está escondida y cierra la hoja en móvil. `valor` es el
 * `data-valor` de la opción ('' = «sense valor»).
 */
export async function marcaFiltre(page: Page, dim: string, valor: string, opcions: { dins?: Locator; tanca?: boolean } = {}): Promise<void> {
  const arrel = opcions.dins ?? page
  await obreFiltres(page, opcions.dins)
  const seccio = arrel.locator(`[data-testid="pf-seccio"][data-dim="${dim}"]`).first()
  const opcio = seccio.locator(`[data-testid="pf-opcio"][data-valor="${valor}"]`)
  if (!(await opcio.isVisible().catch(() => false))) {
    const capcalera = seccio.locator('button').first()
    if ((await capcalera.getAttribute('aria-expanded')) !== 'true') await capcalera.click()
  }
  if (!(await opcio.isVisible().catch(() => false))) {
    const mes = seccio.getByTestId('pf-mes')
    if (await mes.isVisible().catch(() => false)) await mes.click()
  }
  await opcio.click()
  if (opcions.tanca !== false) await tancaFiltres(page)
}

/** «Neteja-ho tot» de los chips (no hace falta abrir el panel). */
export async function netejaFiltres(page: Page, dins?: Locator): Promise<void> {
  const boto = (dins ?? page).getByTestId('pf-neteja').first()
  if (await boto.isVisible().catch(() => false)) await boto.click()
}

/** Los textos de los chips de filtros activos. */
export async function xipsActius(page: Page, dins?: Locator): Promise<string[]> {
  return ((dins ?? page).getByTestId('pf-xip')).allInnerTexts()
}

/**
 * Ordena una tabla por una columna con la flecha de la cabecera (`ordre-<col>`), hasta dejarla en
 * `dir` si se indica. Devuelve el `aria-sort` final del `th`.
 */
export async function ordenaPer(page: Page, col: string, dir?: 'asc' | 'desc', dins?: Locator): Promise<string | null> {
  const boto = (dins ?? page).getByTestId(`ordre-${col}`).first()
  const th = boto.locator('xpath=ancestor::th')
  const objectiu = dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : null
  for (let i = 0; i < 3; i++) {
    const abans = await th.getAttribute('aria-sort')
    await boto.click()
    // Espera al nuevo render: el clic siempre cambia el `aria-sort` de la columna pulsada.
    await expect(th).not.toHaveAttribute('aria-sort', abans ?? 'none')
    const actual = await th.getAttribute('aria-sort')
    if (!objectiu || actual === objectiu) return actual
  }
  return th.getAttribute('aria-sort')
}

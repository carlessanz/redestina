// «Entrades i sortides» (punto 6.7 del Excel de la Fundació, 20-11-2026): el vocabulario común de
// las salidas de producto, sin React ni red.
//
// FASE 4 (25-11-2026): la espigolada deja de ser una pseudo-modalidad. La modalidad es la REAL de
// la salida (donació · venda · maquila, `canalizaciones.valorizacion`) y el TIPUS D'OPERACIÓ es
// otra dimensión, la de la oferta (`excedentes.tipus_operacio`: excedent ja collit · espigolada).
//
// FASE 5 DEL FEEDBACK (30-11-2026): la pestaña de salidas pasa a `sortides_llistat`,
// `sortides_resum` y `sortides_facetes`; su lógica (lectura, agrupaciones, columnas, Excel) vive en
// `lib/sortidesAnalisi.ts` y la de los filtros múltiples en `lib/filtresMultiples.ts`. Aquí queda
// lo que comparten otras pantallas: las etiquetas de modalidad, tipo y estado (por clave i18n,
// literales: los ve `tests/cobertura.test.ts`), la pestaña de la URL, los días, los meses y las
// celdas de Excel.
//
// Puro: se prueba desde Vitest (`tests/sortides.test.ts`).

import type { EstatSortida, ModalitatSortida, TipusOperacio } from '../types'

type T = (clau: string, params?: Record<string, string | number>) => string

// ---------------------------------------------------------------------------
// Vocabulario
// ---------------------------------------------------------------------------

export const MODALITATS_SORTIDA: readonly ModalitatSortida[] = ['donacio', 'venda', 'maquila']
/** El tipus d'operació de la oferta: ya cosechado o espigolada (una donación normal). */
export const TIPUS_OPERACIO: readonly TipusOperacio[] = ['excedent', 'espigolada']
export const ESTATS_SORTIDA: readonly EstatSortida[] = [
  'pendent', 'programada', 'registrada', 'entregada', 'confirmada', 'conciliada', 'anulada',
]

/**
 * La modalidad en la interfaz: las tres reales, con sus claves (`od.mod_*`: la maquila es
 * «Transformació en obrador (maquila)»).
 */
const CLAU_MODALITAT: Record<ModalitatSortida, string> = {
  donacio: 'od.mod_donacio',
  venda: 'od.mod_venda',
  maquila: 'od.mod_maquila',
}

/** El nombre corto de la modalidad, para las columnas del Resum. */
const CLAU_MODALITAT_CURTA: Record<ModalitatSortida, string> = {
  donacio: 'sort.curt_donacio',
  venda: 'sort.curt_venda',
  maquila: 'sort.curt_maquila',
}

/** El tipus d'operació en la interfaz (filtro, columna, grupo y Excel; también el listado de ofertas). */
const CLAU_TIPUS_OPERACIO: Record<TipusOperacio, string> = {
  excedent: 'tipop.excedent',
  espigolada: 'tipop.espigolada',
}

/**
 * El estado de la recogida: el de la ficha de la operación (`op.estat_*`), salvo `programada`.
 * En la ficha, `pendent` y `programada` se leen igual («Recollida pendent»: a quien mira le da
 * lo mismo), pero aquí son dos opciones del filtro y dos valores del Excel, y tienen que poder
 * distinguirse. `anulada` no sale nunca en la ficha (`operacio_detall` no la conoce).
 */
const CLAU_ESTAT: Record<EstatSortida, string> = {
  pendent: 'op.estat_pendent',
  programada: 'sort.estat_programada',
  registrada: 'op.estat_registrada',
  entregada: 'op.estat_entregada',
  confirmada: 'op.estat_confirmada',
  conciliada: 'op.estat_conciliada',
  anulada: 'op.estat_anulada',
}

/** Las clases del badge del estado, las de la ficha de la operación (§2bis, solo tokens). */
const CLASSE_ESTAT: Record<EstatSortida, string> = {
  pendent: 'bg-aviso-fondo text-aviso',
  programada: 'bg-aviso-fondo text-aviso',
  registrada: 'bg-secondary text-secondary-foreground',
  entregada: 'bg-muted text-foreground',
  confirmada: 'bg-exito-fondo text-exito',
  conciliada: 'border border-input bg-background text-muted-foreground',
  anulada: 'bg-error-fondo text-error',
}

/** Los meses (`preu.mes_1…12`, ya en minúscula en los dos idiomas). */
const CLAU_MES = [
  'preu.mes_1', 'preu.mes_2', 'preu.mes_3', 'preu.mes_4', 'preu.mes_5', 'preu.mes_6',
  'preu.mes_7', 'preu.mes_8', 'preu.mes_9', 'preu.mes_10', 'preu.mes_11', 'preu.mes_12',
] as const

export function esModalitatSortida(v: unknown): v is ModalitatSortida {
  return typeof v === 'string' && (MODALITATS_SORTIDA as readonly string[]).includes(v)
}
export function esTipusOperacio(v: unknown): v is TipusOperacio {
  return typeof v === 'string' && (TIPUS_OPERACIO as readonly string[]).includes(v)
}
export function esEstatSortida(v: unknown): v is EstatSortida {
  return typeof v === 'string' && (ESTATS_SORTIDA as readonly string[]).includes(v)
}

export function clauModalitat(m: string): string {
  return esModalitatSortida(m) ? CLAU_MODALITAT[m] : 'sort.desconegut'
}
export function clauModalitatCurta(m: ModalitatSortida): string {
  return CLAU_MODALITAT_CURTA[m]
}
export function clauTipusOperacio(x: string): string {
  return esTipusOperacio(x) ? CLAU_TIPUS_OPERACIO[x] : 'sort.desconegut'
}
export function clauEstat(e: string): string {
  return esEstatSortida(e) ? CLAU_ESTAT[e] : 'sort.desconegut'
}
export function classeEstat(e: string): string {
  return esEstatSortida(e) ? CLASSE_ESTAT[e] : 'bg-muted text-muted-foreground'
}

// ---------------------------------------------------------------------------
// La URL: la pestaña
// ---------------------------------------------------------------------------

/**
 * `envasos` (fase 3 de diciembre, 30-11-2026): «Envasos pendents de retorn». `espigolades` (fase 4,
 * 30-11-2026): una fila por espigolada con sus salidas, proyecto y participantes.
 */
export type PestanyaSortides = 'sortides' | 'resum' | 'envasos' | 'espigolades'

export function llegeixPestanyaSortides(v: string | null | undefined): PestanyaSortides {
  return v === 'resum' || v === 'envasos' || v === 'espigolades' ? v : 'sortides'
}

// ---------------------------------------------------------------------------
// Días
// ---------------------------------------------------------------------------

/** Un día `AAAA-MM-DD` que existe (el 31 de febrero no), o null. */
export function diaValid(s: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((s ?? '').trim())
  if (!m) return null
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  return d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]) ? m[0] : null
}

/**
 * «22/11/2026» de `2026-11-22`, sin pasar por `Date`: la fecha de salida ya es un día de Madrid,
 * y convertirla a instante la movería de día en un navegador al oeste de Greenwich. Lo que no
 * sea un día se devuelve tal cual (o «—» si no hay nada).
 */
export function textDia(s: string | null | undefined): string {
  const d = diaValid(s)
  if (!d) return (s ?? '').trim() || '—'
  const [a, m, dia] = d.split('-')
  return `${dia}/${m}/${a}`
}

// ---------------------------------------------------------------------------
// Meses
// ---------------------------------------------------------------------------

/** «novembre 2026» de `2026-11`; null si no es un mes. */
export function textMes(clau: string | null | undefined, t: T): string | null {
  const m = /^(\d{4})-(\d{2})$/.exec(clau ?? '')
  if (!m) return null
  const mes = Number(m[2])
  if (mes < 1 || mes > 12) return null
  return `${t(CLAU_MES[mes - 1])} ${m[1]}`
}

// ---------------------------------------------------------------------------
// Celdas de Excel (las usan las hojas de `lib/sortidesAnalisi`)
// ---------------------------------------------------------------------------

/** Una celda de `write-excel-file`: texto, número o fecha (null = vacía). */
export type CellaSortides =
  | { value: string; fontWeight?: 'bold' }
  | { value: number; type: NumberConstructor; format?: string; fontWeight?: 'bold' }
  | { value: Date; type: DateConstructor; format: string }
  | null

/** Un día `AAAA-MM-DD` como fecha de Excel (`dd/mm/yyyy`); lo que no lo sea, como texto. */
export function cellaDia(s: string | null | undefined): CellaSortides {
  const d = diaValid(s)
  if (!d) return s ? { value: s } : null
  const [a, m, dia] = d.split('-').map(Number)
  return { value: new Date(Date.UTC(a, m - 1, dia)), type: Date, format: 'dd/mm/yyyy' }
}

// Filtros de selección múltiple «tipo tienda online» (fase 5 del feedback Dani & Sebas, 30-11-2026):
// la lógica pura del panel lateral de «Entrades i sortides» (`components/filtres/PanellFiltres`),
// sin React ni red.
//
// El estado es un `SortidesFiltres` —el mismo objeto que reciben `sortides_llistat`,
// `sortides_resum` y `sortides_facetes` (`p_filtres`)—, siempre NORMALIZADO por `normalitzaFiltres`:
//   · solo las claves que la base conoce (otra daría `22023 filtre_desconegut`);
//   · listas sin repetidos, sin vacías (una lista vacía es «sin filtro»), uuid en minúscula y las
//     listas cerradas (modalitat, tipus_operacio, estat) solo con sus valores;
//   · `null` dentro de una lista ABIERTA = «sense valor» (la base filtra las filas sin ese dato);
//     en una cerrada no tiene sentido y se quita;
//   · días `AAAA-MM-DD` que existen; el buscador recortado.
// Así lo que se guarda en el `localStorage` o llega por la URL nunca llega roto a la base.
//
// Aquí vive también la persistencia (versionada `…:v2`, leyendo la versión 1 —un valor por
// dimensión— sin pisarla), el reflejo en la URL (`f_<dim>` repetidos), los chips de los filtros
// activos y los periodos rápidos. Se prueba en `tests/filtresMultiples.test.ts`.

import type { SortidesDimensio, SortidesFiltres } from '../types'
import { diaValid as diaValidText } from './sortides'

// ---------------------------------------------------------------------------
// Vocabulario
// ---------------------------------------------------------------------------

/** Las dimensiones con opciones, en el orden del panel. */
export const DIMENSIONS_SORTIDES: readonly SortidesDimensio[] = [
  'modalitat', 'tipus_operacio', 'zona', 'producte', 'familia', 'ofertant', 'receptor',
  'causa', 'estat', 'responsable', 'projecte',
]

/** Las que llevan uuid (la base los valida: uno mal formado da `22023`). */
const DIMS_UUID: ReadonlySet<SortidesDimensio> = new Set(['ofertant', 'receptor', 'responsable', 'projecte'])

/** Las listas cerradas, con sus valores en el orden en que se enseñan. */
export const VALORS_TANCATS = {
  modalitat: ['donacio', 'venda', 'maquila'],
  tipus_operacio: ['excedent', 'espigolada'],
  estat: ['pendent', 'programada', 'registrada', 'entregada', 'confirmada', 'conciliada', 'anulada'],
} as const satisfies Partial<Record<SortidesDimensio, readonly string[]>>

type DimTancada = keyof typeof VALORS_TANCATS

export function esDimTancada(d: SortidesDimensio): d is DimTancada {
  return d === 'modalitat' || d === 'tipus_operacio' || d === 'estat'
}

export function esDimensio(v: unknown): v is SortidesDimensio {
  return typeof v === 'string' && (DIMENSIONS_SORTIDES as readonly string[]).includes(v)
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** El tope del buscador (la base no tiene, pero una URL no debería poder mandar un libro). */
export const MAX_CERCA = 200

/** Un día `AAAA-MM-DD` que existe (el de `lib/sortides`), o null; acepta cualquier cosa. */
export function diaValid(s: unknown): string | null {
  return typeof s === 'string' ? diaValidText(s) : null
}

// ---------------------------------------------------------------------------
// Normalizar
// ---------------------------------------------------------------------------

/** Un valor de una dimensión, normalizado; `undefined` si no vale (se descarta). */
function valorNet(dim: SortidesDimensio, v: unknown): string | null | undefined {
  if (v === null) return esDimTancada(dim) ? undefined : null
  if (typeof v !== 'string') return undefined
  const s = v.trim()
  if (esDimTancada(dim)) return (VALORS_TANCATS[dim] as readonly string[]).includes(s) ? s : undefined
  if (DIMS_UUID.has(dim)) return UUID.test(s) ? s.toLowerCase() : undefined
  return s === '' ? undefined : s
}

/**
 * Cualquier cosa (el `localStorage`, la URL, un estado a medio construir) → filtros válidos.
 * Las claves salen siempre en el mismo orden: `JSON.stringify` sirve de clave estable.
 */
export function normalitzaFiltres(v: unknown): SortidesFiltres {
  const o = (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as Record<string, unknown>
  const out: SortidesFiltres = {}
  const desde = diaValid(o.desde)
  const hasta = diaValid(o.hasta)
  if (desde) out.desde = desde
  if (hasta) out.hasta = hasta
  if (typeof o.cerca === 'string') {
    const c = o.cerca.trim().slice(0, MAX_CERCA)
    if (c) out.cerca = c
  }
  for (const dim of DIMENSIONS_SORTIDES) {
    const llista = o[dim]
    if (!Array.isArray(llista)) continue
    const vists = new Set<string>()
    const net: (string | null)[] = []
    for (const x of llista) {
      const n = valorNet(dim, x)
      if (n === undefined) continue
      const k = n ?? '\u0000'
      if (vists.has(k)) continue
      vists.add(k)
      net.push(n)
    }
    if (net.length > 0) (out as Record<string, unknown>)[dim] = net
  }
  return out
}

/** La clave estable de unos filtros (para dependencias de efectos y comparaciones). */
export function clauFiltres(f: SortidesFiltres): string {
  return JSON.stringify(normalitzaFiltres(f))
}

// ---------------------------------------------------------------------------
// Leer y cambiar
// ---------------------------------------------------------------------------

export function valorsDe(f: SortidesFiltres, dim: SortidesDimensio): (string | null)[] {
  return ((f as Record<string, unknown>)[dim] as (string | null)[] | undefined) ?? []
}

export function estaSeleccionat(f: SortidesFiltres, dim: SortidesDimensio, valor: string | null): boolean {
  return valorsDe(f, dim).some((x) => x === valor)
}

/** Las listas de una dimensión, sustituidas (vacía = sin filtro en esa dimensión). */
export function posaValors(f: SortidesFiltres, dim: SortidesDimensio, valors: readonly (string | null)[]): SortidesFiltres {
  return normalitzaFiltres({ ...f, [dim]: [...valors] })
}

/** Marca o desmarca una opción. */
export function commutaValor(f: SortidesFiltres, dim: SortidesDimensio, valor: string | null): SortidesFiltres {
  const actuals = valorsDe(f, dim)
  return posaValors(f, dim, estaSeleccionat(f, dim, valor)
    ? actuals.filter((x) => x !== valor)
    : [...actuals, valor])
}

export function posaRang(f: SortidesFiltres, desde: string, hasta: string): SortidesFiltres {
  return normalitzaFiltres({ ...f, desde, hasta })
}

export function posaCerca(f: SortidesFiltres, cerca: string): SortidesFiltres {
  return normalitzaFiltres({ ...f, cerca })
}

/**
 * Cuántos filtros hay puestos: cada opción marcada cuenta uno; el periodo (una o dos fechas),
 * uno; el buscador, uno. Es el número del botón «Filtres (n)».
 */
export function nombreFiltresActius(f: SortidesFiltres): number {
  const n = normalitzaFiltres(f)
  let total = (n.desde || n.hasta ? 1 : 0) + (n.cerca ? 1 : 0)
  for (const dim of DIMENSIONS_SORTIDES) total += valorsDe(n, dim).length
  return total
}

export function ambFiltresMultiples(f: SortidesFiltres): boolean {
  return nombreFiltresActius(f) > 0
}

/** ¿El rango está al revés? La base lo rechaza (`rang_invertit`); la pantalla lo dice antes. */
export function rangInvertitFiltres(f: SortidesFiltres): boolean {
  return !!f.desde && !!f.hasta && f.desde > f.hasta
}

// ---------------------------------------------------------------------------
// Chips de los filtros activos
// ---------------------------------------------------------------------------

export type Xip =
  | { id: string; tipus: 'valor'; dim: SortidesDimensio; valor: string | null }
  | { id: string; tipus: 'periode'; desde: string | null; hasta: string | null }
  | { id: string; tipus: 'cerca'; text: string }

/** Un chip por opción marcada, uno por el periodo y uno por el buscador, en el orden del panel. */
export function xipsDeFiltres(f: SortidesFiltres): Xip[] {
  const n = normalitzaFiltres(f)
  const out: Xip[] = []
  if (n.desde || n.hasta) out.push({ id: 'periode', tipus: 'periode', desde: n.desde ?? null, hasta: n.hasta ?? null })
  if (n.cerca) out.push({ id: 'cerca', tipus: 'cerca', text: n.cerca })
  for (const dim of DIMENSIONS_SORTIDES) {
    for (const valor of valorsDe(n, dim)) out.push({ id: `${dim}:${valor ?? '∅'}`, tipus: 'valor', dim, valor })
  }
  return out
}

/** Los filtros sin lo que dice el chip. */
export function treuXip(f: SortidesFiltres, x: Xip): SortidesFiltres {
  if (x.tipus === 'periode') return posaRang(f, '', '')
  if (x.tipus === 'cerca') return posaCerca(f, '')
  return posaValors(f, x.dim, valorsDe(f, x.dim).filter((v) => v !== x.valor))
}

// ---------------------------------------------------------------------------
// La URL: `?f_zona=Garraf&f_zona=…&f_desde=2026-01-01`
// ---------------------------------------------------------------------------

/** El prefijo de los parámetros de filtro (no choca con `pestanya`, `per`, `canalitzacio`…). */
export const PREFIX_URL = 'f_'
/** «Sense valor» en la URL: el parámetro vacío (`f_zona=`). */
const BUIT_URL = ''

/** Los parámetros que esta lógica escribe y borra (`tipus` es el enlace de antes, `?tipus=espigolada`). */
function esParamPropi(k: string): boolean {
  return k.startsWith(PREFIX_URL) || k === 'tipus'
}

/**
 * Los filtros de la URL, o null si no trae ninguno (entonces mandan los guardados). `?tipus=` (el
 * enlace de la fase 4 a «solo las espigolades») se entiende como `f_tipus_operacio`.
 */
export function filtresDeUrl(params: URLSearchParams): SortidesFiltres | null {
  const o: Record<string, unknown> = {}
  let hiHa = false
  for (const [k, v] of params) {
    if (k === 'tipus') {
      hiHa = true
      o.tipus_operacio = [...((o.tipus_operacio as unknown[]) ?? []), v]
      continue
    }
    if (!k.startsWith(PREFIX_URL)) continue
    hiHa = true
    const clau = k.slice(PREFIX_URL.length)
    if (clau === 'desde' || clau === 'hasta' || clau === 'cerca') { o[clau] = v; continue }
    if (!esDimensio(clau)) continue
    o[clau] = [...((o[clau] as unknown[]) ?? []), v === BUIT_URL ? null : v]
  }
  return hiHa ? normalitzaFiltres(o) : null
}

/** Una copia de los parámetros con los filtros escritos (y nada más tocado). */
export function escriuFiltresUrl(params: URLSearchParams, f: SortidesFiltres): URLSearchParams {
  const out = new URLSearchParams()
  for (const [k, v] of params) if (!esParamPropi(k)) out.append(k, v)
  const n = normalitzaFiltres(f)
  if (n.desde) out.set(`${PREFIX_URL}desde`, n.desde)
  if (n.hasta) out.set(`${PREFIX_URL}hasta`, n.hasta)
  if (n.cerca) out.set(`${PREFIX_URL}cerca`, n.cerca)
  for (const dim of DIMENSIONS_SORTIDES) {
    for (const v of valorsDe(n, dim)) out.append(`${PREFIX_URL}${dim}`, v ?? BUIT_URL)
  }
  return out
}

// ---------------------------------------------------------------------------
// El `localStorage`, versionado
// ---------------------------------------------------------------------------

export const VERSIO_DESAT = 2

/** La clave de la versión 2 (la 1 es `redestina-filtres:<clau>`, de `useFiltresLlistat`). */
export function clauDesatV2(clau: string): string {
  return `redestina-filtres:${clau}:v${VERSIO_DESAT}`
}
export function clauDesatV1(clau: string): string {
  return `redestina-filtres:${clau}`
}

/** Lo que se guarda (null = nada que guardar: se borra la entrada). */
export function serialitzaDesat(f: SortidesFiltres): string | null {
  const n = normalitzaFiltres(f)
  return Object.keys(n).length === 0 ? null : JSON.stringify({ v: VERSIO_DESAT, filtres: n })
}

/** La versión 2 guardada; null si no hay o no se entiende. */
export function llegeixDesatV2(raw: string | null | undefined): SortidesFiltres | null {
  if (!raw) return null
  try {
    const o = JSON.parse(raw) as { v?: unknown; filtres?: unknown }
    if (!o || o.v !== VERSIO_DESAT) return null
    return normalitzaFiltres(o.filtres)
  } catch {
    return null
  }
}

/**
 * La versión 1 (`useFiltresLlistat`: un valor por dimensión, `desDe`/`finsA`) traducida a listas.
 * Se lee pero no se reescribe: la versión anterior del frontend sigue pudiendo usarla.
 */
export function migraDesatV1(raw: string | null | undefined): SortidesFiltres | null {
  if (!raw) return null
  try {
    const o = JSON.parse(raw) as { valors?: Record<string, unknown>; desDe?: unknown; finsA?: unknown }
    if (!o || typeof o !== 'object') return null
    const valors = o.valors && typeof o.valors === 'object' ? o.valors : {}
    const llistes: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(valors)) {
      if (esDimensio(k) && typeof v === 'string' && v !== '') llistes[k] = [v]
    }
    const f = normalitzaFiltres({ ...llistes, desde: o.desDe, hasta: o.finsA })
    return Object.keys(f).length > 0 ? f : null
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// Periodos rápidos
// ---------------------------------------------------------------------------

export const PRESETS_PERIODE = ['aquest_mes', 'aquest_trimestre', 'aquest_any', 'any_passat', 'darrers_12_mesos'] as const
export type PresetPeriode = typeof PRESETS_PERIODE[number]

/** Su etiqueta (literales: los ve `tests/cobertura.test.ts`). */
const CLAU_PRESET: Record<PresetPeriode, string> = {
  aquest_mes: 'es2.p_aquest_mes',
  aquest_trimestre: 'es2.p_aquest_trimestre',
  aquest_any: 'es2.p_aquest_any',
  any_passat: 'es2.p_any_passat',
  darrers_12_mesos: 'es2.p_darrers_12_mesos',
}
export function clauPreset(p: PresetPeriode): string {
  return CLAU_PRESET[p]
}

const dos = (n: number) => String(n).padStart(2, '0')
const dia = (a: number, m: number, d: number) => `${a}-${dos(m)}-${dos(d)}`
/** El último día del mes `m` (1-12) del año `a`. */
const ultimDia = (a: number, m: number) => new Date(Date.UTC(a, m, 0)).getUTCDate()

/** El rango de un periodo rápido, a partir de hoy (`AAAA-MM-DD`). Inclusivo por los dos lados. */
export function rangPreset(p: PresetPeriode, avui: string): { desde: string; hasta: string } {
  const d = diaValid(avui) ?? '1970-01-01'
  const [a, m] = d.split('-').map(Number)
  switch (p) {
    case 'aquest_mes': return { desde: dia(a, m, 1), hasta: dia(a, m, ultimDia(a, m)) }
    case 'aquest_trimestre': {
      const m0 = Math.floor((m - 1) / 3) * 3 + 1
      return { desde: dia(a, m0, 1), hasta: dia(a, m0 + 2, ultimDia(a, m0 + 2)) }
    }
    case 'aquest_any': return { desde: dia(a, 1, 1), hasta: dia(a, 12, 31) }
    case 'any_passat': return { desde: dia(a - 1, 1, 1), hasta: dia(a - 1, 12, 31) }
    case 'darrers_12_mesos': {
      // Del día siguiente de hace un año hasta hoy (desde un 29 de febrero, el 2 de marzo del año anterior).
      const ini = new Date(Date.UTC(a - 1, m - 1, Number(d.slice(8, 10)) + 1))
      return { desde: dia(ini.getUTCFullYear(), ini.getUTCMonth() + 1, ini.getUTCDate()), hasta: d }
    }
  }
}

/** El periodo rápido que coincide con el rango de los filtros (para marcarlo), o null. */
export function presetActiu(f: SortidesFiltres, avui: string): PresetPeriode | null {
  if (!f.desde || !f.hasta) return null
  return PRESETS_PERIODE.find((p) => {
    const r = rangPreset(p, avui)
    return r.desde === f.desde && r.hasta === f.hasta
  }) ?? null
}

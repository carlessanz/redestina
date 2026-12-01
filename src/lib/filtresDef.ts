// Filtros de selección múltiple GENÉRICOS (filtros unificados, 01-12-2026): la lógica pura del
// panel lateral de filtros (`components/filtres/PanellFiltres` + `LlistatAmbFiltres`) para
// cualquier listado, sin React ni red. Nació atada a «Entrades i sortides» (fase 5 del feedback
// Dani & Sebas, `lib/filtresMultiples.ts`, que ahora es solo su LIGADURA: `DEF_SORTIDES`).
//
// Cada pantalla DECLARA sus filtros con una `DefinicioFiltres` (dimensiones, rangos de fechas,
// buscador, valores por defecto, prefijo de la URL) y todo lo demás sale de aquí. El estado es un
// objeto plano (`FiltresGen`), el mismo que recibirán las RPC como `p_filtres`, siempre NORMALIZADO
// por `normalitza`:
//   · solo las claves que la definición conoce (otra daría `22023 filtre_desconegut` en la base);
//   · listas sin repetidos, sin vacías (una lista vacía es «sin filtro»), uuid en minúscula y las
//     listas cerradas solo con sus valores;
//   · `null` dentro de una lista = «sense valor» (filas sin ese dato), salvo donde no tiene sentido
//     (por defecto, las cerradas);
//   · días `AAAA-MM-DD` que existen; el buscador recortado y con tope.
// Así lo que se guarda en el `localStorage` o llega por la URL nunca llega roto a la base.
//
// Aquí vive también la persistencia (versionada `…:v2`, leyendo la versión 1 de `lib/filtres.ts`
// —un valor por dimensión— sin pisarla), el reflejo en la URL (`<prefix><dim>` repetidos), los
// chips de los filtros activos y los periodos rápidos. Se prueba en `tests/filtresDef.test.ts`.
//
// Precedencia al entrar (`inicial`): URL `<prefix>*` > guardado v2 > v1 migrado > `perDefecte`;
// después, los alias de la URL que FUSIONAN (`urlAlias.fusiona`), que pisan solo su dimensión.
// «Neteja-ho tot» deja `{}`, que borra lo guardado: al volver a entrar reaparece `perDefecte`.

// ---------------------------------------------------------------------------
// Tipos
// ---------------------------------------------------------------------------

/** El estado de los filtros: rangos y buscador como texto; dimensiones como listas. */
export type FiltresGen = Record<string, string | (string | null)[] | undefined>

export interface DimDef<D extends string = string> {
  clau: D
  /** `oberta`: texto libre; `tancada`: solo `valors`; `uuid`: identificadores (minúscula). */
  tipus: 'oberta' | 'tancada' | 'uuid'
  /** Tancada: los valores válidos y el orden en que se enseñan. */
  valors?: readonly string[]
  /** Admite «sense valor» (`null`). Por defecto, sí salvo en las cerradas. */
  ambNull?: boolean
  /** Cómo se lee lo guardado en la versión 1 (selección única): su clave y la traducción del valor. */
  v1?: { clau?: string; valors?: (v: string) => readonly (string | null)[] }
  /**
   * Un parámetro de URL de antes que se entiende como esta dimensión (`?tipus=espigolada`,
   * `?rol=productor`). `fusiona: false` = cuenta como filtro de URL (los guardados no se leen);
   * `fusiona: true` = se aplica DESPUÉS, pisando solo esta dimensión de lo que tocara.
   */
  urlAlias?: { param: string; fusiona: boolean }
}

export interface RangDef {
  /** Identifica el rango (chip, `posaRang`, ids del panel). */
  clau: string
  /** Las claves del estado (y de la URL, con el prefijo) para cada extremo. */
  desde: string
  hasta: string
  /** Dónde estaban en la versión 1: en la raíz del objeto o dentro de `valors`. */
  v1?: { desde: string; hasta: string; dins: 'arrel' | 'valors' }
}

export interface DefinicioFiltres<D extends string = string> {
  dimensions: readonly DimDef<D>[]
  /** Por defecto: un rango `periode` sobre `desde`/`hasta` (v1: `desDe`/`finsA` en la raíz). */
  rangs?: readonly RangDef[]
  /** Buscador libre (`cerca`). Por defecto, sí. */
  cerca?: boolean
  /** Lo que se ve al entrar sin nada en la URL ni guardado. Cuenta como activo (sale de chip). */
  perDefecte?: FiltresGen
  /** Prefijo de los parámetros en la URL. Por defecto, `f_`. */
  prefixUrl?: string
}

/** Un chip de filtro activo. `id` es estable (clave de React, `data-id` del chip). */
export type XipDef =
  | { id: string; tipus: 'valor'; dim: string; valor: string | null }
  | { id: string; tipus: 'rang'; rang: string; desde: string | null; hasta: string | null }
  | { id: string; tipus: 'cerca'; text: string }

// ---------------------------------------------------------------------------
// Constantes y ayudas
// ---------------------------------------------------------------------------

export const RANG_PER_DEFECTE: RangDef = {
  clau: 'periode', desde: 'desde', hasta: 'hasta', v1: { desde: 'desDe', hasta: 'finsA', dins: 'arrel' },
}

/** El tope del buscador (la base no tiene, pero una URL no debería poder mandar un libro). */
export const MAX_CERCA = 200
/** La clave del buscador en el estado (y `<prefix>cerca` en la URL). */
export const CLAU_CERCA = 'cerca'
export const PREFIX_URL_PER_DEFECTE = 'f_'
/** «Sense valor» en la URL: el parámetro vacío (`f_zona=`). */
const BUIT_URL = ''

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function rangsDe(def: DefinicioFiltres): readonly RangDef[] {
  return def.rangs ?? [RANG_PER_DEFECTE]
}
export function ambCerca(def: DefinicioFiltres): boolean {
  return def.cerca !== false
}
export function prefixUrl(def: DefinicioFiltres): string {
  return def.prefixUrl ?? PREFIX_URL_PER_DEFECTE
}
export function dimDe(def: DefinicioFiltres, clau: string): DimDef | undefined {
  return def.dimensions.find((d) => d.clau === clau)
}
function admetNull(d: DimDef): boolean {
  return d.ambNull ?? d.tipus !== 'tancada'
}

/** Un día `AAAA-MM-DD` que existe, o null; acepta cualquier cosa. */
export function diaValid(s: unknown): string | null {
  if (typeof s !== 'string') return null
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim())
  if (!m) return null
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  return d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]) ? m[0] : null
}

/** «22/11/2026» de `2026-11-22` (sin pasar por `Date`); lo que no sea un día, tal cual. */
export function textDiaFiltre(s: string | null | undefined): string {
  const d = diaValid(s)
  if (!d) return (s ?? '').trim()
  const [a, m, dia] = d.split('-')
  return `${dia}/${m}/${a}`
}

// ---------------------------------------------------------------------------
// Normalizar
// ---------------------------------------------------------------------------

/** Un valor de una dimensión, normalizado; `undefined` si no vale (se descarta). */
function valorNet(d: DimDef, v: unknown): string | null | undefined {
  if (v === null) return admetNull(d) ? null : undefined
  if (typeof v !== 'string') return undefined
  const s = v.trim()
  if (s === '') return undefined
  if (d.tipus === 'tancada') return !d.valors || d.valors.includes(s) ? s : undefined
  if (d.tipus === 'uuid') return UUID.test(s) ? s.toLowerCase() : undefined
  return s
}

/**
 * Cualquier cosa (el `localStorage`, la URL, un estado a medio construir) → filtros válidos.
 * Las claves salen siempre en el mismo orden (rangos, buscador, dimensiones en el orden de la
 * definición): `JSON.stringify` sirve de clave estable.
 */
export function normalitza(def: DefinicioFiltres, v: unknown): FiltresGen {
  const o = (v && typeof v === 'object' && !Array.isArray(v) ? v : {}) as Record<string, unknown>
  const out: FiltresGen = {}
  for (const r of rangsDe(def)) {
    const desde = diaValid(o[r.desde])
    const hasta = diaValid(o[r.hasta])
    if (desde) out[r.desde] = desde
    if (hasta) out[r.hasta] = hasta
  }
  if (ambCerca(def) && typeof o[CLAU_CERCA] === 'string') {
    const c = (o[CLAU_CERCA] as string).trim().slice(0, MAX_CERCA)
    if (c) out[CLAU_CERCA] = c
  }
  for (const d of def.dimensions) {
    const llista = o[d.clau]
    if (!Array.isArray(llista)) continue
    const vists = new Set<string>()
    const net: (string | null)[] = []
    for (const x of llista) {
      const n = valorNet(d, x)
      if (n === undefined) continue
      const k = n ?? '\u0000'
      if (vists.has(k)) continue
      vists.add(k)
      net.push(n)
    }
    if (net.length > 0) out[d.clau] = net
  }
  return out
}

/** La clave estable de unos filtros (para dependencias de efectos y comparaciones). */
export function clauDe(def: DefinicioFiltres, f: FiltresGen): string {
  return JSON.stringify(normalitza(def, f))
}

// ---------------------------------------------------------------------------
// Leer y cambiar
// ---------------------------------------------------------------------------

export function valorsDe(_def: DefinicioFiltres, f: FiltresGen, dim: string): (string | null)[] {
  const v = f[dim]
  return Array.isArray(v) ? v : []
}

export function estaSeleccionat(def: DefinicioFiltres, f: FiltresGen, dim: string, valor: string | null): boolean {
  return valorsDe(def, f, dim).some((x) => x === valor)
}

/** Las listas de una dimensión, sustituidas (vacía = sin filtro en esa dimensión). */
export function posaValors(def: DefinicioFiltres, f: FiltresGen, dim: string, valors: readonly (string | null)[]): FiltresGen {
  return normalitza(def, { ...f, [dim]: [...valors] })
}

/** Marca o desmarca una opción. */
export function commuta(def: DefinicioFiltres, f: FiltresGen, dim: string, valor: string | null): FiltresGen {
  const actuals = valorsDe(def, f, dim)
  return posaValors(def, f, dim, estaSeleccionat(def, f, dim, valor)
    ? actuals.filter((x) => x !== valor)
    : [...actuals, valor])
}

/** Un rango (por su `clau`); vacío = sin ese extremo. Un rango desconocido no cambia nada. */
export function posaRang(def: DefinicioFiltres, f: FiltresGen, rang: string, desde: string, hasta: string): FiltresGen {
  const r = rangsDe(def).find((x) => x.clau === rang)
  if (!r) return normalitza(def, f)
  return normalitza(def, { ...f, [r.desde]: desde, [r.hasta]: hasta })
}

export function posaCerca(def: DefinicioFiltres, f: FiltresGen, cerca: string): FiltresGen {
  return normalitza(def, { ...f, [CLAU_CERCA]: cerca })
}

/** Los extremos de un rango (cadena vacía si no hay). */
export function rangDe(def: DefinicioFiltres, f: FiltresGen, rang: string): { desde: string; hasta: string } {
  const r = rangsDe(def).find((x) => x.clau === rang)
  const s = (k: string | undefined) => (k && typeof f[k] === 'string' ? (f[k] as string) : '')
  return { desde: s(r?.desde), hasta: s(r?.hasta) }
}

/** El texto del buscador ('' si no hay). */
export function cercaDe(f: FiltresGen): string {
  return typeof f[CLAU_CERCA] === 'string' ? (f[CLAU_CERCA] as string) : ''
}

/**
 * Cuántos filtros hay puestos: cada opción marcada cuenta uno; cada rango (una o dos fechas), uno;
 * el buscador, uno. Es el número del botón «Filtres (n)». Lo de `perDefecte` también cuenta.
 */
export function actius(def: DefinicioFiltres, f: FiltresGen): number {
  const n = normalitza(def, f)
  let total = n[CLAU_CERCA] ? 1 : 0
  for (const r of rangsDe(def)) if (n[r.desde] || n[r.hasta]) total += 1
  for (const d of def.dimensions) total += valorsDe(def, n, d.clau).length
  return total
}

/** Los rangos al revés (sus `clau`). La base los rechaza (`rang_invertit`); la pantalla lo dice antes. */
export function rangsInvertits(def: DefinicioFiltres, f: FiltresGen): string[] {
  return rangsDe(def).filter((r) => {
    const d = f[r.desde]
    const h = f[r.hasta]
    return typeof d === 'string' && typeof h === 'string' && d !== '' && h !== '' && d > h
  }).map((r) => r.clau)
}

// ---------------------------------------------------------------------------
// Chips de los filtros activos
// ---------------------------------------------------------------------------

/** Un chip por rango, uno por el buscador y uno por opción marcada, en ese orden. */
export function xipsDe(def: DefinicioFiltres, f: FiltresGen): XipDef[] {
  const n = normalitza(def, f)
  const out: XipDef[] = []
  for (const r of rangsDe(def)) {
    const desde = (n[r.desde] as string | undefined) ?? null
    const hasta = (n[r.hasta] as string | undefined) ?? null
    if (desde || hasta) out.push({ id: r.clau, tipus: 'rang', rang: r.clau, desde, hasta })
  }
  const c = cercaDe(n)
  if (c) out.push({ id: CLAU_CERCA, tipus: 'cerca', text: c })
  for (const d of def.dimensions) {
    for (const valor of valorsDe(def, n, d.clau)) out.push({ id: `${d.clau}:${valor ?? '∅'}`, tipus: 'valor', dim: d.clau, valor })
  }
  return out
}

/** Los filtros sin lo que dice el chip. */
export function treuXip(def: DefinicioFiltres, f: FiltresGen, x: XipDef): FiltresGen {
  if (x.tipus === 'rang') return posaRang(def, f, x.rang, '', '')
  if (x.tipus === 'cerca') return posaCerca(def, f, '')
  return posaValors(def, f, x.dim, valorsDe(def, f, x.dim).filter((v) => v !== x.valor))
}

// ---------------------------------------------------------------------------
// La URL: `?f_zona=Garraf&f_zona=…&f_desde=2026-01-01`
// ---------------------------------------------------------------------------

/** Los parámetros que esta definición escribe y borra (con el prefijo, y los alias). */
function paramsPropis(def: DefinicioFiltres): Set<string> {
  const p = prefixUrl(def)
  const out = new Set<string>()
  for (const r of rangsDe(def)) { out.add(p + r.desde); out.add(p + r.hasta) }
  if (ambCerca(def)) out.add(p + CLAU_CERCA)
  for (const d of def.dimensions) {
    out.add(p + d.clau)
    if (d.urlAlias) out.add(d.urlAlias.param)
  }
  return out
}

/**
 * Los filtros de la URL, o null si no trae ninguno (entonces mandan los guardados). Los alias
 * con `fusiona: false` cuentan como filtro de URL; los que fusionan, no (`fusionaAlias`).
 */
export function deUrl(def: DefinicioFiltres, params: URLSearchParams): FiltresGen | null {
  const p = prefixUrl(def)
  const o: Record<string, unknown> = {}
  let hiHa = false
  const afegeix = (dim: string, v: string) => { o[dim] = [...((o[dim] as unknown[]) ?? []), v === BUIT_URL ? null : v] }
  const escalars = new Map<string, string>()
  for (const r of rangsDe(def)) { escalars.set(p + r.desde, r.desde); escalars.set(p + r.hasta, r.hasta) }
  if (ambCerca(def)) escalars.set(p + CLAU_CERCA, CLAU_CERCA)
  const dims = new Map(def.dimensions.map((d) => [p + d.clau, d.clau]))
  const alias = new Map(def.dimensions.filter((d) => d.urlAlias && !d.urlAlias.fusiona).map((d) => [d.urlAlias!.param, d.clau]))
  for (const [k, v] of params) {
    if (escalars.has(k)) { hiHa = true; o[escalars.get(k)!] = v; continue }
    if (dims.has(k)) { hiHa = true; afegeix(dims.get(k)!, v); continue }
    if (alias.has(k)) { hiHa = true; afegeix(alias.get(k)!, v) }
  }
  return hiHa ? normalitza(def, o) : null
}

/** Los alias que fusionan, aplicados sobre `f`: cada uno pisa solo su dimensión. */
export function fusionaAlias(def: DefinicioFiltres, f: FiltresGen, params: URLSearchParams | null | undefined): FiltresGen {
  let out = normalitza(def, f)
  if (!params) return out
  for (const d of def.dimensions) {
    if (!d.urlAlias?.fusiona) continue
    const vals = params.getAll(d.urlAlias.param)
    if (vals.length === 0) continue
    out = posaValors(def, out, d.clau, vals.map((v) => (v === BUIT_URL ? null : v)))
  }
  return out
}

/** Una copia de los parámetros con los filtros escritos (los demás parámetros, intactos). */
export function aUrl(def: DefinicioFiltres, params: URLSearchParams, f: FiltresGen): URLSearchParams {
  const p = prefixUrl(def)
  const propis = paramsPropis(def)
  const out = new URLSearchParams()
  for (const [k, v] of params) if (!propis.has(k)) out.append(k, v)
  const n = normalitza(def, f)
  for (const r of rangsDe(def)) {
    if (n[r.desde]) out.set(p + r.desde, n[r.desde] as string)
    if (n[r.hasta]) out.set(p + r.hasta, n[r.hasta] as string)
  }
  const c = cercaDe(n)
  if (c) out.set(p + CLAU_CERCA, c)
  for (const d of def.dimensions) {
    for (const v of valorsDe(def, n, d.clau)) out.append(p + d.clau, v ?? BUIT_URL)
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
export function serialitza(def: DefinicioFiltres, f: FiltresGen): string | null {
  const n = normalitza(def, f)
  return Object.keys(n).length === 0 ? null : JSON.stringify({ v: VERSIO_DESAT, filtres: n })
}

/** La versión 2 guardada; null si no hay o no se entiende. */
export function llegeixV2(def: DefinicioFiltres, raw: string | null | undefined): FiltresGen | null {
  if (!raw) return null
  try {
    const o = JSON.parse(raw) as { v?: unknown; filtres?: unknown }
    if (!o || o.v !== VERSIO_DESAT) return null
    return normalitza(def, o.filtres)
  } catch {
    return null
  }
}

/**
 * La versión 1 (`lib/filtres.ts`: `{valors: {dim: valor}, desDe, finsA}`) traducida a listas. Se
 * lee pero no se reescribe: la versión anterior del frontend sigue pudiendo usarla. Cada dimensión
 * puede decir con qué clave estaba (`v1.clau`) y cómo se traduce su valor (`v1.valors`).
 */
export function migraV1(def: DefinicioFiltres, raw: string | null | undefined): FiltresGen | null {
  if (!raw) return null
  try {
    const o = JSON.parse(raw) as Record<string, unknown> | null
    if (!o || typeof o !== 'object') return null
    const valors = (o.valors && typeof o.valors === 'object' ? o.valors : {}) as Record<string, unknown>
    const brut: Record<string, unknown> = {}
    for (const d of def.dimensions) {
      const v = valors[d.v1?.clau ?? d.clau]
      if (typeof v !== 'string' || v === '') continue
      brut[d.clau] = d.v1?.valors ? [...d.v1.valors(v)] : [v]
    }
    for (const r of rangsDe(def)) {
      if (!r.v1) continue
      const font = r.v1.dins === 'valors' ? valors : o
      brut[r.desde] = font[r.v1.desde]
      brut[r.hasta] = font[r.v1.hasta]
    }
    const f = normalitza(def, brut)
    return Object.keys(f).length > 0 ? f : null
  } catch {
    return null
  }
}

/**
 * El estado al entrar: URL `<prefix>*` > v2 > v1 migrado > `perDefecte`; después, los alias que
 * fusionan. `url` null/ausente = no se mira la URL (ni los alias).
 */
export function inicial(
  def: DefinicioFiltres,
  o: { url?: URLSearchParams | null; v2?: string | null; v1?: string | null } = {},
): FiltresGen {
  const base = (o.url ? deUrl(def, o.url) : null)
    ?? llegeixV2(def, o.v2)
    ?? migraV1(def, o.v1)
    ?? normalitza(def, def.perDefecte ?? {})
  return fusionaAlias(def, base, o.url)
}

// ---------------------------------------------------------------------------
// Periodos rápidos (para cualquier rango)
// ---------------------------------------------------------------------------

export const PRESETS_PERIODE = ['aquest_mes', 'aquest_trimestre', 'aquest_any', 'any_passat', 'darrers_12_mesos'] as const
export type PresetPeriode = typeof PRESETS_PERIODE[number]

/** Su etiqueta (literales: los ve `tests/cobertura.test.ts`). */
const CLAU_PRESET: Record<PresetPeriode, string> = {
  aquest_mes: 'pf.p_aquest_mes',
  aquest_trimestre: 'pf.p_aquest_trimestre',
  aquest_any: 'pf.p_aquest_any',
  any_passat: 'pf.p_any_passat',
  darrers_12_mesos: 'pf.p_darrers_12_mesos',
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

/** El periodo rápido que coincide con un rango (para marcarlo), o null. */
export function presetDeRang(desde: string | null | undefined, hasta: string | null | undefined, avui: string): PresetPeriode | null {
  if (!desde || !hasta) return null
  return PRESETS_PERIODE.find((p) => {
    const r = rangPreset(p, avui)
    return r.desde === desde && r.hasta === hasta
  }) ?? null
}

// ---------------------------------------------------------------------------
// Errores de la base
// ---------------------------------------------------------------------------

/** La clave del mensaje de un filtro rechazado por la base (`22023 filtre_desconegut…`), o null. */
export function clauErrorFiltres(missatge: string | null | undefined): string | null {
  return /filtre_desconegut|filtre_invalid/.test(missatge ?? '') ? 'pf.err_filtre' : null
}

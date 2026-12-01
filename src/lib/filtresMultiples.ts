// Filtros de selección múltiple de «Entrades i sortides» (fase 5 del feedback Dani & Sebas,
// 30-11-2026): la LIGADURA de la pestaña de salidas con la lógica genérica de `lib/filtresDef.ts`
// (filtros unificados, 01-12-2026). Aquí solo vive lo propio de las salidas —sus once dimensiones
// (`DEF_SORTIDES`), sus listas cerradas— y los nombres de siempre, implementados sobre el núcleo
// genérico para que `sortidesApi`, `sortidesAnalisi` y sus pruebas no cambien.
//
// El estado es un `SortidesFiltres` —el mismo objeto que reciben `sortides_llistat`,
// `sortides_resum` y `sortides_facetes` (`p_filtres`)—, siempre NORMALIZADO por `normalitzaFiltres`
// (las reglas, en la cabecera de `lib/filtresDef.ts`). `?tipus=espigolada`, el enlace de la fase 4,
// es un alias de `tipus_operacio` que cuenta como filtro de URL. Se prueba en
// `tests/filtresMultiples.test.ts`.

import type { SortidesDimensio, SortidesFiltres } from '../types'
import {
  actius, aUrl, clauDe, commuta, deUrl, estaSeleccionat as estaSeleccionatDef, llegeixV2, migraV1, normalitza,
  posaCerca as posaCercaDef, posaRang as posaRangDef, posaValors as posaValorsDef, presetDeRang, rangsInvertits,
  serialitza, treuXip as treuXipDef, valorsDe as valorsDeDef, xipsDe,
  type DefinicioFiltres, type FiltresGen, type PresetPeriode, type XipDef,
} from './filtresDef'

export {
  MAX_CERCA, PRESETS_PERIODE, VERSIO_DESAT, clauDesatV1, clauDesatV2, clauPreset, diaValid, rangPreset,
  type PresetPeriode,
} from './filtresDef'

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

/** La definición de los filtros de la pestaña de salidas (para `useFiltresMultiples` y el panel). */
export const DEF_SORTIDES: DefinicioFiltres<SortidesDimensio> = {
  dimensions: DIMENSIONS_SORTIDES.map((clau) => {
    if (esDimTancada(clau)) {
      return {
        clau,
        tipus: 'tancada' as const,
        valors: VALORS_TANCATS[clau],
        // El enlace de la fase 4 a «solo las espigolades» (`?tipus=espigolada`).
        ...(clau === 'tipus_operacio' ? { urlAlias: { param: 'tipus', fusiona: false } } : {}),
      }
    }
    return { clau, tipus: DIMS_UUID.has(clau) ? ('uuid' as const) : ('oberta' as const) }
  }),
}

/** Lo genérico, visto como `SortidesFiltres` (la normalización solo deja sus claves). */
const S = (f: FiltresGen) => f as SortidesFiltres
const G = (f: SortidesFiltres) => f as FiltresGen

// ---------------------------------------------------------------------------
// Normalizar, leer y cambiar
// ---------------------------------------------------------------------------

/** Cualquier cosa → filtros válidos, con las claves en orden estable. */
export function normalitzaFiltres(v: unknown): SortidesFiltres {
  return S(normalitza(DEF_SORTIDES, v))
}

/** La clave estable de unos filtros (para dependencias de efectos y comparaciones). */
export function clauFiltres(f: SortidesFiltres): string {
  return clauDe(DEF_SORTIDES, G(f))
}

export function valorsDe(f: SortidesFiltres, dim: SortidesDimensio): (string | null)[] {
  return valorsDeDef(DEF_SORTIDES, G(f), dim)
}

export function estaSeleccionat(f: SortidesFiltres, dim: SortidesDimensio, valor: string | null): boolean {
  return estaSeleccionatDef(DEF_SORTIDES, G(f), dim, valor)
}

/** Las listas de una dimensión, sustituidas (vacía = sin filtro en esa dimensión). */
export function posaValors(f: SortidesFiltres, dim: SortidesDimensio, valors: readonly (string | null)[]): SortidesFiltres {
  return S(posaValorsDef(DEF_SORTIDES, G(f), dim, valors))
}

/** Marca o desmarca una opción. */
export function commutaValor(f: SortidesFiltres, dim: SortidesDimensio, valor: string | null): SortidesFiltres {
  return S(commuta(DEF_SORTIDES, G(f), dim, valor))
}

export function posaRang(f: SortidesFiltres, desde: string, hasta: string): SortidesFiltres {
  return S(posaRangDef(DEF_SORTIDES, G(f), 'periode', desde, hasta))
}

export function posaCerca(f: SortidesFiltres, cerca: string): SortidesFiltres {
  return S(posaCercaDef(DEF_SORTIDES, G(f), cerca))
}

/** Cuántos filtros hay puestos (opciones, el periodo y el buscador): el número de «Filtres (n)». */
export function nombreFiltresActius(f: SortidesFiltres): number {
  return actius(DEF_SORTIDES, G(f))
}

export function ambFiltresMultiples(f: SortidesFiltres): boolean {
  return nombreFiltresActius(f) > 0
}

/** ¿El rango está al revés? La base lo rechaza (`rang_invertit`); la pantalla lo dice antes. */
export function rangInvertitFiltres(f: SortidesFiltres): boolean {
  return rangsInvertits(DEF_SORTIDES, G(f)).length > 0
}

// ---------------------------------------------------------------------------
// Chips de los filtros activos
// ---------------------------------------------------------------------------

/** El chip genérico (`tipus`: 'valor' · 'rang' · 'cerca'); el del periodo tiene `id` 'periode'. */
export type Xip = XipDef

/** Uno por el periodo, uno por el buscador y uno por opción marcada, en el orden del panel. */
export function xipsDeFiltres(f: SortidesFiltres): Xip[] {
  return xipsDe(DEF_SORTIDES, G(f))
}

/** Los filtros sin lo que dice el chip. */
export function treuXip(f: SortidesFiltres, x: Xip): SortidesFiltres {
  return S(treuXipDef(DEF_SORTIDES, G(f), x))
}

// ---------------------------------------------------------------------------
// La URL: `?f_zona=Garraf&f_zona=…&f_desde=2026-01-01`
// ---------------------------------------------------------------------------

/** El prefijo de los parámetros de filtro (no choca con `pestanya`, `per`, `canalitzacio`…). */
export const PREFIX_URL = 'f_'

/** Los filtros de la URL, o null si no trae ninguno. `?tipus=` se entiende como `f_tipus_operacio`. */
export function filtresDeUrl(params: URLSearchParams): SortidesFiltres | null {
  const f = deUrl(DEF_SORTIDES, params)
  return f ? S(f) : null
}

/** Una copia de los parámetros con los filtros escritos (y nada más tocado; `tipus` desaparece). */
export function escriuFiltresUrl(params: URLSearchParams, f: SortidesFiltres): URLSearchParams {
  return aUrl(DEF_SORTIDES, params, G(f))
}

// ---------------------------------------------------------------------------
// El `localStorage`, versionado
// ---------------------------------------------------------------------------

/** Lo que se guarda (null = nada que guardar: se borra la entrada). */
export function serialitzaDesat(f: SortidesFiltres): string | null {
  return serialitza(DEF_SORTIDES, G(f))
}

/** La versión 2 guardada; null si no hay o no se entiende. */
export function llegeixDesatV2(raw: string | null | undefined): SortidesFiltres | null {
  const f = llegeixV2(DEF_SORTIDES, raw)
  return f ? S(f) : null
}

/** La versión 1 (`useFiltresLlistat`: un valor por dimensión, `desDe`/`finsA`) traducida a listas. */
export function migraDesatV1(raw: string | null | undefined): SortidesFiltres | null {
  const f = migraV1(DEF_SORTIDES, raw)
  return f ? S(f) : null
}

// ---------------------------------------------------------------------------
// Periodos rápidos
// ---------------------------------------------------------------------------

/** El periodo rápido que coincide con el rango de los filtros (para marcarlo), o null. */
export function presetActiu(f: SortidesFiltres, avui: string): PresetPeriode | null {
  return presetDeRang(f.desde, f.hasta, avui)
}

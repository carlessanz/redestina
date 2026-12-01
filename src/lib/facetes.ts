// Las facetas del panel de filtros (filtros unificados, 01-12-2026), sin React ni red: los tipos
// de una sección y de una opción ya traducidas (los pinta `components/filtres/PanellFiltres`),
// su orden y qué opciones se enseñan («Mostra'n més» y el buscador de dentro de la faceta).
// Salió de `lib/sortidesAnalisi.ts` (fase 5 de Entrades i sortides), que lo reexporta.

import { senseAccents } from './cerca'

/** Una opción de una faceta tal como llega (del servidor o de `facetesClient`). */
export interface FacetaOpcioGen {
  valor: string | null
  n: number
  kg?: number
  etiqueta?: string | null
}

/** Las facetas de un listado: por dimensión, sus opciones con contador. */
export type FacetesGen = Partial<Record<string, readonly FacetaOpcioGen[]>>

/** Una opción de una faceta, ya traducida. `valor: null` = «sense valor». */
export interface OpcioFaceta {
  valor: string | null
  text: string
  n: number
  kg?: number
  seleccionat: boolean
}

export interface SeccioFacetaDef {
  /** La dimensión (`data-dim` de las opciones). */
  clau: string
  etiqueta: string
  opcions: OpcioFaceta[]
  /** Desplegada al entrar (las marcadas también lo están). */
  oberta?: boolean
}

/** Un rango de fechas del panel (puede haber varios: fecha y previsión en Interaccions). */
export interface PeriodeFiltre {
  /** El rango (`RangDef.clau`): ids y testids (`pf-desde`; los siguientes, `pf-desde-<clau>`). */
  clau: string
  etiqueta: string
  desde: string
  hasta: string
  onCanvi: (desde: string, hasta: string) => void
  /** Periodos rápidos: «Aquest any», «Any passat»… */
  rapids?: { clau: string; text: string; actiu: boolean; onTria: () => void }[]
}

/**
 * El orden de las opciones: con lista cerrada (`valorsTancats`), el suyo (lo desconocido, al
 * final); si no, las que más filas tienen primero (como una tienda), luego por nombre; «sense
 * valor», la última.
 */
export function ordenaOpcionsFaceta<O extends { valor: string | null; n: number; text: string }>(
  opcions: readonly O[], valorsTancats?: readonly string[],
): O[] {
  if (valorsTancats) {
    const pos = (v: string | null) => {
      const i = valorsTancats.indexOf(v ?? '')
      return i < 0 ? valorsTancats.length + (v === null ? 1 : 0) : i
    }
    return [...opcions].sort((a, b) => pos(a.valor) - pos(b.valor))
  }
  return [...opcions].sort((a, b) => {
    if ((a.valor === null) !== (b.valor === null)) return a.valor === null ? 1 : -1
    if (b.n !== a.n) return b.n - a.n
    return a.text.localeCompare(b.text, 'ca')
  })
}

/** Más opciones que esto y la faceta lleva buscador y «Mostra'n més». */
export const LIMIT_OPCIONS_FACETA = 8

/**
 * Lo que se enseña de una faceta: con texto en su buscador, todo lo que casa (sin acentos); si no,
 * las primeras `limit` (o todas con `totes`) y, además, las marcadas que queden más abajo (una
 * opción marcada no se esconde nunca).
 */
export function opcionsVisibles<O extends { text: string; seleccionat: boolean }>(
  opcions: readonly O[], o: { cerca?: string; totes?: boolean; limit?: number } = {},
): { visibles: O[]; amagades: number } {
  const q = senseAccents(o.cerca ?? '')
  if (q) {
    const visibles = opcions.filter((x) => x.seleccionat || senseAccents(x.text).includes(q))
    return { visibles, amagades: 0 }
  }
  const limit = o.limit ?? LIMIT_OPCIONS_FACETA
  if (o.totes || opcions.length <= limit) return { visibles: [...opcions], amagades: 0 }
  const visibles = opcions.filter((x, i) => i < limit || x.seleccionat)
  return { visibles, amagades: opcions.length - visibles.length }
}

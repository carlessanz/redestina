// El estado de los filtros de selección múltiple de un listado (filtros unificados, 01-12-2026;
// nació en la fase 5 del feedback Dani & Sebas para la pestaña de salidas de «Entrades i
// sortides»). La lógica es pura y genérica (`lib/filtresDef.ts`); aquí solo el estado de React,
// la persistencia y la URL. La pantalla pasa su `DefinicioFiltres` (una CONSTANTE de módulo).
//
// · Se recuerda en este navegador, VERSIONADO (`redestina-filtres:<clau>:v2`). Si no hay versión 2
//   se lee la 1 (`useFiltresLlistat`: un valor por dimensión) y se traduce a listas, sin borrarla
//   ni reescribirla. Sin nada guardado, `def.perDefecte`.
// · `clau: null` (la organización aún no se sabe) = nada se lee ni se guarda: `perDefecte` (y la
//   URL, si `url`). Al cambiar la `clau` (Mercat, productor: otra organización) se recarga lo de la
//   nueva SIN guardar la anterior encima; la URL solo cuenta para la primera `clau` real.
// · Con `url: true` se refleja en la URL (`?<prefix><dim>=…`) para poder compartir una vista
//   filtrada: al llegar, la URL manda sobre lo guardado. Los alias de antes (`?tipus=espigolada`)
//   se entienden como su filtro; con `url: true` desaparecen de la URL al reescribirla. Los que
//   FUSIONAN (`?rol=` de Entitats) se leen también sin `url`, y entonces se quedan en la URL.
//
// ⚠️ Actualizaciones FUNCIONALES (como `useFiltresLlistat`): dos cambios seguidos no se pisan.
// ⚠️ La URL se escribe con `replace` y sin subir la página: filtrar no es navegar.

import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import {
  actius as nombreActius, aUrl, clauDe, clauDesatV1, clauDesatV2, commuta as commutaDef, fusionaAlias, inicial,
  normalitza, posaCerca as posaCercaDef, posaRang as posaRangDef, posaValors as posaValorsDef, serialitza,
  treuXip as treuXipDef, xipsDe, type DefinicioFiltres, type FiltresGen, type XipDef,
} from '../lib/filtresDef'

/** Comodidad, no estado: si `localStorage` falla, nada guardado. */
function llegeix(k: string): string | null {
  try { return localStorage.getItem(k) } catch { return null }
}

function desa(def: DefinicioFiltres, clau: string, f: FiltresGen): void {
  try {
    const s = serialitza(def, f)
    if (s === null) localStorage.removeItem(clauDesatV2(clau))
    else localStorage.setItem(clauDesatV2(clau), s)
    // Lo del formato viejo ya está migrado: si se quedara, «Neteja-ho tot» lo resucitaría al volver a entrar.
    localStorage.removeItem(clauDesatV1(clau))
  } catch {
    // Navegación privada o cuota llena: los filtros valen para la sesión y ya está.
  }
}

interface Estat {
  /** La `clau` para la que se cargó (si cambia, se recarga). */
  clau: string | null
  filtres: FiltresGen
  /** La URL ya se usó para una `clau` real (las siguientes no la miran). */
  urlUsada: boolean
}

function carrega(def: DefinicioFiltres, clau: string | null, ambUrl: boolean, urlUsada: boolean): Estat {
  const params = new URLSearchParams(window.location.search)
  const mirarUrl = ambUrl && !urlUsada
  const v2 = clau ? llegeix(clauDesatV2(clau)) : null
  const v1 = clau ? llegeix(clauDesatV1(clau)) : null
  const base = inicial(def, { url: mirarUrl ? params : null, v2, v1 })
  // Los alias que fusionan se aplican aunque la pantalla no refleje los filtros en la URL.
  const filtres = !mirarUrl && !urlUsada ? fusionaAlias(def, base, params) : base
  return { clau, filtres, urlUsada: urlUsada || clau !== null }
}

export interface FiltresMultiples<F extends FiltresGen = FiltresGen> {
  /** La definición con la que se creó (la usa `LlistatAmbFiltres`). */
  def: DefinicioFiltres
  filtres: F
  /** La clave estable (para dependencias de efectos y para `useLlistatServidor`). */
  clau: string
  /** Cuántos hay puestos (el número de «Filtres (n)»). */
  actius: number
  /** Los chips de lo activo, en el orden del panel. */
  xips: XipDef[]
  setFiltres: (f: F | ((actual: F) => F)) => void
  commuta: (dim: string, valor: string | null) => void
  posaValors: (dim: string, valors: readonly (string | null)[]) => void
  posaRang: (rang: string, desde: string, hasta: string) => void
  posaCerca: (cerca: string) => void
  treuXip: (x: XipDef) => void
  /** «Neteja-ho tot»: `{}` (y lo guardado se borra: al volver, `perDefecte`). */
  neteja: () => void
}

export function useFiltresMultiples<F extends FiltresGen = FiltresGen>(
  clau: string | null, def: DefinicioFiltres, opcions: { url?: boolean } = {},
): FiltresMultiples<F> {
  const ambUrl = opcions.url === true
  const [, setParams] = useSearchParams()
  const [estat, setEstat] = useState<Estat>(() => carrega(def, clau, ambUrl, false))
  // Otra `clau`: se recarga durante el render (sin un render con los filtros de la anterior, que
  // el efecto de guardar escribiría en la clave nueva).
  let actual = estat
  if (estat.clau !== clau) {
    actual = carrega(def, clau, ambUrl, estat.urlUsada)
    setEstat(actual)
  }
  const filtres = actual.filtres
  const clauF = clauDe(def, filtres)
  const clauDesat = actual.clau
  const urlActiva = ambUrl && actual.clau !== null

  // Guardar en el navegador.
  useEffect(() => {
    if (clauDesat !== null) desa(def, clauDesat, JSON.parse(clauF) as FiltresGen)
  }, [def, clauDesat, clauF])

  // Reflejar en la URL (solo si cambia algo: si no, cada render reescribiría la historia).
  const ultimaUrl = useRef<string | null>(null)
  useEffect(() => {
    if (!urlActiva) return
    const f = JSON.parse(clauF) as FiltresGen
    const ara = new URLSearchParams(window.location.search)
    const nova = aUrl(def, ara, f)
    if (nova.toString() === ara.toString() || ultimaUrl.current === `${clauF}|${nova.toString()}`) return
    ultimaUrl.current = `${clauF}|${nova.toString()}`
    setParams((prev) => aUrl(def, prev, f), { replace: true, preventScrollReset: true })
  }, [def, urlActiva, clauF, setParams])

  const canvia = useCallback((fn: (a: FiltresGen) => FiltresGen) => {
    setEstat((e) => ({ ...e, filtres: fn(e.filtres) }))
  }, [])

  return {
    def,
    filtres: filtres as F,
    clau: clauF,
    actius: nombreActius(def, filtres),
    xips: xipsDe(def, filtres),
    setFiltres: useCallback((f: F | ((a: F) => F)) => {
      canvia((a) => normalitza(def, typeof f === 'function' ? f(a as F) : f))
    }, [canvia, def]),
    commuta: useCallback((dim: string, valor: string | null) => canvia((a) => commutaDef(def, a, dim, valor)), [canvia, def]),
    posaValors: useCallback((dim: string, valors: readonly (string | null)[]) => canvia((a) => posaValorsDef(def, a, dim, valors)), [canvia, def]),
    posaRang: useCallback((rang: string, desde: string, hasta: string) => canvia((a) => posaRangDef(def, a, rang, desde, hasta)), [canvia, def]),
    posaCerca: useCallback((cerca: string) => canvia((a) => posaCercaDef(def, a, cerca)), [canvia, def]),
    treuXip: useCallback((x: XipDef) => canvia((a) => treuXipDef(def, a, x)), [canvia, def]),
    neteja: useCallback(() => canvia(() => ({})), [canvia]),
  }
}

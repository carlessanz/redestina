// El estado de los filtros de selección múltiple de un listado (fase 5 del feedback Dani & Sebas,
// 30-11-2026; primera pantalla: la pestaña de salidas de «Entrades i sortides»).
//
// · Se recuerda en este navegador, VERSIONADO (`redestina-filtres:<clau>:v2`). Si no hay versión 2
//   se lee la 1 (`useFiltresLlistat`: un valor por dimensión) y se traduce a listas, sin borrarla
//   ni reescribirla: el frontend anterior, si alguien lo tiene abierto, sigue con lo suyo.
// · Con `url: true` se refleja en la URL (`?f_zona=…&f_desde=…`, `lib/filtresMultiples`) para poder
//   compartir una vista filtrada: al llegar, la URL manda sobre lo guardado. `?tipus=espigolada`, el
//   enlace de la fase 4, se entiende como el filtro de tipus d'operació (y desaparece de la URL).
//
// ⚠️ Actualizaciones FUNCIONALES (como `useFiltresLlistat`): dos cambios seguidos no se pisan.
// ⚠️ La URL se escribe con `replace` y sin subir la página: filtrar no es navegar.

import { useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import type { SortidesDimensio, SortidesFiltres } from '../types'
import {
  clauDesatV1, clauDesatV2, clauFiltres, commutaValor, escriuFiltresUrl, filtresDeUrl, llegeixDesatV2, migraDesatV1,
  nombreFiltresActius, normalitzaFiltres, posaCerca, posaRang, posaValors, serialitzaDesat,
} from '../lib/filtresMultiples'

/** Comodidad, no estado: si `localStorage` falla, sin filtros. */
function llegeixDesat(clau: string): SortidesFiltres {
  try {
    return llegeixDesatV2(localStorage.getItem(clauDesatV2(clau)))
      ?? migraDesatV1(localStorage.getItem(clauDesatV1(clau)))
      ?? {}
  } catch {
    return {}
  }
}

function desa(clau: string, f: SortidesFiltres): void {
  try {
    const s = serialitzaDesat(f)
    if (s === null) localStorage.removeItem(clauDesatV2(clau))
    else localStorage.setItem(clauDesatV2(clau), s)
  } catch {
    // Navegación privada o cuota llena: los filtros valen para la sesión y ya está.
  }
}

export interface FiltresMultiples {
  filtres: SortidesFiltres
  /** La clave estable (para dependencias de efectos). */
  clau: string
  /** Cuántos hay puestos (el número de «Filtres (n)»). */
  actius: number
  setFiltres: (f: SortidesFiltres | ((actual: SortidesFiltres) => SortidesFiltres)) => void
  commuta: (dim: SortidesDimensio, valor: string | null) => void
  posaValors: (dim: SortidesDimensio, valors: readonly (string | null)[]) => void
  posaRang: (desde: string, hasta: string) => void
  posaCerca: (cerca: string) => void
  neteja: () => void
}

export function useFiltresMultiples(clau: string, opcions: { url?: boolean } = {}): FiltresMultiples {
  const ambUrl = opcions.url === true
  const [params, setParams] = useSearchParams()
  const [filtres, setEstat] = useState<SortidesFiltres>(() => (ambUrl ? filtresDeUrl(params) : null) ?? llegeixDesat(clau))
  const clauF = clauFiltres(filtres)

  // Guardar en el navegador.
  useEffect(() => { desa(clau, JSON.parse(clauF) as SortidesFiltres) }, [clau, clauF])

  // Reflejar en la URL (solo si cambia algo: si no, cada render reescribiría la historia).
  const ultimaUrl = useRef<string | null>(null)
  useEffect(() => {
    if (!ambUrl) return
    const actual = new URLSearchParams(window.location.search)
    const nova = escriuFiltresUrl(actual, JSON.parse(clauF) as SortidesFiltres)
    if (nova.toString() === actual.toString() || ultimaUrl.current === `${clauF}|${nova.toString()}`) return
    ultimaUrl.current = `${clauF}|${nova.toString()}`
    setParams((prev) => escriuFiltresUrl(prev, JSON.parse(clauF) as SortidesFiltres), { replace: true, preventScrollReset: true })
  }, [ambUrl, clauF, setParams])

  const setFiltres = useCallback((f: SortidesFiltres | ((actual: SortidesFiltres) => SortidesFiltres)) => {
    setEstat((actual) => normalitzaFiltres(typeof f === 'function' ? f(actual) : f))
  }, [])

  return {
    filtres,
    clau: clauF,
    actius: nombreFiltresActius(filtres),
    setFiltres,
    commuta: useCallback((dim: SortidesDimensio, valor: string | null) => setEstat((a) => commutaValor(a, dim, valor)), []),
    posaValors: useCallback((dim: SortidesDimensio, valors: readonly (string | null)[]) => setEstat((a) => posaValors(a, dim, valors)), []),
    posaRang: useCallback((desde: string, hasta: string) => setEstat((a) => posaRang(a, desde, hasta)), []),
    posaCerca: useCallback((cerca: string) => setEstat((a) => posaCerca(a, cerca)), []),
    neteja: useCallback(() => setEstat({}), []),
  }
}

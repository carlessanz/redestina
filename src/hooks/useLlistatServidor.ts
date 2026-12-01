// Un listado paginado EN EL SERVIDOR con facetas (filtros unificados, 01-12-2026): el patrón que
// estrenó la pestaña de salidas de «Entrades i sortides», para Sortides, Envasos, Espigolades,
// Interaccions y el Històric de ofertes.
//
//   · La página va atada a `clau` (filtros + orden + lo que deba volver a la primera): cambiarla
//     vuelve a la 1 sin un efecto que la resetee.
//   · Cada petición lleva su número: una respuesta lenta no pisa a una nueva.
//   · Si la página se queda más allá del final (algo se ha anulado), va a la última.
//   · Las facetas se releen con 250 ms de espera (varios clics seguidos, una sola lectura) y solo
//     si la pantalla sigue viva (`viu`).
//   · Se acumulan las etiquetas vistas (`dim:valor` → nombre) para los chips y el Excel: una opción
//     marcada que ya no sale en la faceta conserva su nombre.
//
// Las funciones de carga pueden cambiar en cada render (cierran sobre los filtros): se leen de una
// referencia; lo que dispara la relectura es `clau`, la página, `actiu` y `recarrega()`.

import { useCallback, useEffect, useRef, useState } from 'react'
import { clauErrorFiltres } from '../lib/filtresDef'

/** Lo que devuelven las llamadas de `src/lib` (nunca lanzan). */
export type ResultatCrida<T> = { ok: true; data: T } | { ok: false; missatge: string }

/** La espera antes de releer las facetas tras un cambio de filtros. */
export const ESPERA_FACETES_MS = 250

export interface OpcionsLlistatServidor<R extends { total: number; files: readonly unknown[] }, Fac> {
  /** Filtros + orden (+ lo que deba volver a la primera página). Para las facetas, `clauFacetes`. */
  clau: string
  /** Una página. */
  pagina: (offset: number, limit: number) => Promise<ResultatCrida<R>>
  mida: number
  /** Las facetas (opcional). */
  facetes?: () => Promise<ResultatCrida<Fac>>
  /** Lo que relee las facetas (por defecto, `clau`; normalmente solo la de los filtros, sin el orden). */
  clauFacetes?: string
  /** Las etiquetas de unas facetas: pares `dim:valor` → nombre (para los chips). */
  etiquetesDe?: (f: Fac) => Iterable<readonly [string, string]>
  /** false = no se carga nada (otra pestaña). Por defecto, true. */
  actiu?: boolean
  /** false = las facetas no se cargan (por defecto, como `actiu`). */
  facetesActives?: boolean
  /** Un error sin preguntar (p. ej. el rango al revés): no se llama y se enseña esta clave. */
  errorPrevi?: string | null
  /** La clave i18n de un error de la base (por defecto: `pf.err_filtre` o `c.load_error`). */
  clauError?: (missatge: string) => string
}

export interface LlistatServidor<R, Fac> {
  dades: R | null
  carregant: boolean
  /** Clave i18n del error, o null. */
  error: string | null
  pagina: number
  nPagines: number
  anaAPagina: (n: number) => void
  facetes: Fac | null
  carregantFacetes: boolean
  /** `dim:valor` → nombre, de todas las facetas vistas. */
  etiquetes: Record<string, string>
  /** Relee la página y las facetas (tras un cambio en una ficha). */
  recarrega: () => void
}

const errorPerDefecte = (m: string) => clauErrorFiltres(m) ?? 'c.load_error'

export function useLlistatServidor<R extends { total: number; files: readonly unknown[] }, Fac = never>(
  o: OpcionsLlistatServidor<R, Fac>,
): LlistatServidor<R, Fac> {
  const actiu = o.actiu ?? true
  const facetesActives = (o.facetesActives ?? actiu) && !!o.facetes
  const errorPrevi = o.errorPrevi ?? null
  const clauFacetes = o.clauFacetes ?? o.clau
  const { mida } = o

  // Las funciones de esta pasada, para los efectos (que solo dependen de las claves).
  const fns = useRef(o)
  useEffect(() => { fns.current = o })

  const [versio, setVersio] = useState(0)
  const recarrega = useCallback(() => setVersio((v) => v + 1), [])

  // --- La página, atada a la clave ---------------------------------------------------------------
  const [paginaClau, setPaginaClau] = useState({ clau: o.clau, n: 0 })
  const pagina = paginaClau.clau === o.clau ? paginaClau.n : 0
  const clauActual = o.clau
  const anaAPagina = useCallback((n: number) => setPaginaClau({ clau: clauActual, n }), [clauActual])

  const [dades, setDades] = useState<R | null>(null)
  const [carregant, setCarregant] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const peticio = useRef(0)

  useEffect(() => {
    if (!actiu) return
    const meva = ++peticio.current
    if (errorPrevi) { setError(errorPrevi); setCarregant(false); return }
    setError(null)
    setCarregant(true)
    const { pagina: carregaPagina, clauError } = fns.current
    void carregaPagina(pagina * mida, mida).then((r) => {
      if (meva !== peticio.current) return
      if (!r.ok) { setError((clauError ?? errorPerDefecte)(r.missatge)); setDades(null); setCarregant(false); return }
      if (r.data.files.length === 0 && pagina > 0 && r.data.total > 0) {
        setPaginaClau({ clau: clauActual, n: Math.max(0, Math.ceil(r.data.total / mida) - 1) })
        return
      }
      setError(null)
      setDades(r.data)
      setCarregant(false)
    })
  }, [actiu, clauActual, pagina, mida, errorPrevi, versio])

  // --- Las facetas, con espera -------------------------------------------------------------------
  const [facetes, setFacetes] = useState<Fac | null>(null)
  const [carregantFacetes, setCarregantFacetes] = useState(true)
  const [etiquetes, setEtiquetes] = useState<Record<string, string>>({})
  useEffect(() => {
    if (!facetesActives || errorPrevi) return
    let viu = true
    setCarregantFacetes(true)
    const h = setTimeout(() => {
      const { facetes: carregaFacetes, etiquetesDe } = fns.current
      if (!carregaFacetes) return
      void carregaFacetes().then((r) => {
        if (!viu) return
        setCarregantFacetes(false)
        if (!r.ok) return
        setFacetes(r.data)
        if (etiquetesDe) {
          setEtiquetes((prev) => {
            const n = { ...prev }
            for (const [k, v] of etiquetesDe(r.data)) if (v) n[k] = v
            return n
          })
        }
      })
    }, ESPERA_FACETES_MS)
    return () => { viu = false; clearTimeout(h) }
  }, [facetesActives, clauFacetes, errorPrevi, versio])

  return {
    dades,
    carregant,
    error,
    pagina,
    nPagines: Math.max(1, Math.ceil((dades?.total ?? 0) / mida)),
    anaAPagina,
    facetes,
    carregantFacetes,
    etiquetes,
    recarrega,
  }
}

// El orden de una tabla por columna (01-12-2026), con o sin la URL.
//
// Sin `url`, el orden vive en memoria (se pierde al salir de la pantalla). Con `url` (el
// nombre del parámetro, p. ej. 'ordre'), vive en la query como `col.dir`: un enlace o el botón
// «enrere» conservan el orden. El orden por defecto BORRA el parámetro (la URL limpia es la
// pantalla tal como se abre), y los demás parámetros (filtros, pestaña, diálogos) se conservan.
//
// ⚠️ `replace: true` y `preventScrollReset`, como `useDialegPerUrl`: reordenar no es navegar
//    (con `push`, «enrere» desharía clics de cabecera) y no debe subir la página.
//
// `cols` y `perDefecte` se comparan por valor en cada render, así que pueden escribirse en
// línea; aun así, mejor fuera del componente o en un `useMemo` para no rehacer los callbacks.

import { useCallback, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import {
  aParamOrdre, alterna as alternaOrdre, llegeixOrdreUrl, mateixOrdre, type ColOrdre, type Ordre,
} from '@/lib/ordreTaula'

export interface OpcionsOrdreTaula<T> {
  cols: readonly ColOrdre<T>[]
  perDefecte: Ordre
  /** Nombre del parámetro de la URL (opt-in). Sin él, estado en memoria. */
  url?: string
  /** Valores viejos del parámetro que siguen valiendo (`kg_desc` → `{ col: 'kg_sortida', dir: 'desc' }`). */
  equivalencies?: Readonly<Record<string, Ordre>>
}

export interface OrdreTaula {
  ordre: Ordre
  /** El clic en la cabecera de `col`. */
  alterna: (col: string) => void
  posa: (o: Ordre) => void
  esPerDefecte: boolean
}

export function useOrdreTaula<T>({ cols, perDefecte, url, equivalencies }: OpcionsOrdreTaula<T>): OrdreTaula {
  const [params, setParams] = useSearchParams()
  const [enMemoria, setEnMemoria] = useState<Ordre>(perDefecte)

  // Claves de texto para las dependencias: los objetos los crea quien llama en cada render.
  const clauCols = JSON.stringify(cols.map((c) => ({ col: c.col, tipus: c.tipus, primer: c.primer })))
  const clauDefecte = JSON.stringify({ col: perDefecte.col, dir: perDefecte.dir })
  const clauEquiv = equivalencies ? JSON.stringify(equivalencies) : ''
  // Lo mínimo que necesitan `alterna` y `llegeixOrdreUrl`, estable mientras no cambien las claves.
  const colsMin = useMemo(
    () => JSON.parse(clauCols) as Pick<ColOrdre<T>, 'col' | 'tipus' | 'primer'>[],
    [clauCols],
  )
  const defecte = useMemo(() => JSON.parse(clauDefecte) as Ordre, [clauDefecte])
  const equiv = useMemo<Readonly<Record<string, Ordre>> | undefined>(
    () => (clauEquiv ? (JSON.parse(clauEquiv) as Record<string, Ordre>) : undefined),
    [clauEquiv],
  )

  const llegeix = useCallback(
    (p: URLSearchParams) => llegeixOrdreUrl(url ? p.get(url) : null, colsMin, { perDefecte: defecte, equivalencies: equiv }),
    [url, colsMin, defecte, equiv],
  )

  // Memorizado: una tabla de servidor lo pone en las dependencias de su carga, y un objeto
  // nuevo en cada render la repetiría sin fin.
  const ordre = useMemo(() => (url ? llegeix(params) : enMemoria), [url, llegeix, params, enMemoria])

  const escriu = useCallback((calcula: (actual: Ordre) => Ordre) => {
    if (!url) {
      setEnMemoria(calcula)
      return
    }
    setParams((prev) => {
      const n = new URLSearchParams(prev)
      const nou = calcula(llegeix(prev))
      if (mateixOrdre(nou, defecte)) n.delete(url)
      else n.set(url, aParamOrdre(nou))
      return n
    }, { replace: true, preventScrollReset: true })
  }, [url, setParams, llegeix, defecte])

  const alterna = useCallback((col: string) => escriu((actual) => alternaOrdre(actual, col, colsMin)), [escriu, colsMin])
  const posa = useCallback((o: Ordre) => escriu(() => o), [escriu])

  return { ordre, alterna, posa, esPerDefecte: mateixOrdre(ordre, defecte) }
}

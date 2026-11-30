// Las columnas elegidas de la tabla de salidas de «Entrades i sortides» (fase 5, 30-11-2026),
// recordadas POR USUARIO en este navegador (`redestina-columnes-sortides:v1:<uid>`): dos personas
// del equipo que comparten ordenador no se cambian las columnas. Comodidad, no estado: si el
// `localStorage` falla o guarda algo raro, las de siempre (`SELECCIO_PER_DEFECTE`).

import { useCallback, useEffect, useState } from 'react'
import { useSessio } from './useSessio'
import {
  SELECCIO_PER_DEFECTE, commutaColumna, normalitzaSeleccio, type ClauColumna,
} from '../lib/sortidesAnalisi'

const clauDesat = (uid: string) => `redestina-columnes-sortides:v1:${uid}`

function llegeix(uid: string): ClauColumna[] {
  try {
    const raw = localStorage.getItem(clauDesat(uid))
    return raw ? normalitzaSeleccio(JSON.parse(raw)) : [...SELECCIO_PER_DEFECTE]
  } catch {
    return [...SELECCIO_PER_DEFECTE]
  }
}

export function useColumnesSortides() {
  const { session } = useSessio()
  const uid = session?.user.id ?? 'anonim'
  const [estat, setEstat] = useState(() => ({ uid, seleccio: llegeix(uid) }))
  // Cambiar de cuenta recupera lo suyo (patrón «guardar lo de renders anteriores»).
  if (estat.uid !== uid) setEstat({ uid, seleccio: llegeix(uid) })

  useEffect(() => {
    try { localStorage.setItem(clauDesat(estat.uid), JSON.stringify(estat.seleccio)) } catch { /* sin persistencia */ }
  }, [estat])

  const commuta = useCallback((c: ClauColumna) => setEstat((e) => ({ ...e, seleccio: commutaColumna(e.seleccio, c) })), [])
  const restableix = useCallback(() => setEstat((e) => ({ ...e, seleccio: [...SELECCIO_PER_DEFECTE] })), [])
  return { seleccio: estat.seleccio, commuta, restableix }
}

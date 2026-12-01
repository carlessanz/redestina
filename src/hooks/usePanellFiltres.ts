// ¿Está desplegado el panel lateral de filtros? (fase 5 de Entrades i sortides, 30-11-2026;
// filtros unificados, 01-12-2026). Desde `lg` el panel es una columna que se puede desplegar; se
// recuerda por pantalla en este navegador. 🔴 NACE PLEGADO en todas las pantallas: solo está
// desplegado si se guardó `'desplegat'` en la clave `:v2` (la clave vieja, sin versión, nacía
// desplegada y ya no se lee: así también nace plegado para quien la tenía). En móvil el panel es
// una hoja (`ui/sheet`) que nace cerrada y no se recuerda.

import { useCallback, useState } from 'react'

export function clauPanellFiltres(id: string): string {
  return `redestina-panell-filtres:${id}:v2`
}

export function usePanellFiltres(id: string) {
  const clau = clauPanellFiltres(id)
  const [desplegat, setDesplegat] = useState(() => {
    try { return localStorage.getItem(clau) === 'desplegat' } catch { return false }
  })
  const canvia = useCallback((v: boolean) => {
    setDesplegat(v)
    try { localStorage.setItem(clau, v ? 'desplegat' : 'plegat') } catch { /* sin persistencia */ }
  }, [clau])
  // La hoja del móvil: abierta o no (no se recuerda).
  const [fullaOberta, setFullaOberta] = useState(false)
  return { desplegat, setDesplegat: canvia, fullaOberta, setFullaOberta }
}

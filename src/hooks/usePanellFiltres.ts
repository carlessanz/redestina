// ¿Está desplegado el panel lateral de filtros? (fase 5 de Entrades i sortides, 30-11-2026). Desde
// `lg` el panel es una columna que se puede plegar para dar ancho a la tabla; se recuerda por
// pantalla en este navegador. En móvil el panel es una hoja (`ui/sheet`) que nace cerrada.

import { useCallback, useState } from 'react'

export function usePanellFiltres(id: string) {
  const clau = `redestina-panell-filtres:${id}`
  const [desplegat, setDesplegat] = useState(() => {
    try { return localStorage.getItem(clau) !== 'plegat' } catch { return true }
  })
  const canvia = useCallback((v: boolean) => {
    setDesplegat(v)
    try { localStorage.setItem(clau, v ? 'desplegat' : 'plegat') } catch { /* sin persistencia */ }
  }, [clau])
  // La hoja del móvil: abierta o no (no se recuerda).
  const [fullaOberta, setFullaOberta] = useState(false)
  return { desplegat, setDesplegat: canvia, fullaOberta, setFullaOberta }
}

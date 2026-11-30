// El ancho real de un elemento, en px, al día con `ResizeObserver` (fase 5 de Entrades i sortides,
// 30-11-2026). Lo usa la tabla de salidas para decidir cuántas columnas caben SIN scroll horizontal
// (AGENTS.md §2): el punto de corte de la ventana no basta, porque el panel de filtros y el menú
// lateral se comen un ancho que la ventana no ve. 0 = aún sin medir.
//
// Devuelve una REF DE CALLBACK (no un `useRef`): el elemento puede desmontarse y volver (las
// pestañas de Radix desmontan la inactiva) y hay que volver a observarlo cada vez.

import { useEffect, useState } from 'react'

export function useAmpleElement<E extends HTMLElement = HTMLDivElement>(): [(el: E | null) => void, number] {
  const [el, setEl] = useState<E | null>(null)
  const [ample, setAmple] = useState(0)
  useEffect(() => {
    if (!el) return
    const mesura = () => setAmple(Math.floor(el.getBoundingClientRect().width))
    mesura()
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(mesura)
    ro.observe(el)
    return () => ro.disconnect()
  }, [el])
  return [setEl, ample]
}

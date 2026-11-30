// Los catálogos del formulario de una espigolada (fase 4 de diciembre, 30-11-2026): los proyectos
// y subvenciones (todos: el que ya lleva la espigolada puede estar desactivado) y las entidades
// sociales que pueden acompañar. Se piden solo con `actiu` (el bloque abierto, la ficha abierta).
// Nunca lanza: si algo falla, lista vacía y el formulario sigue funcionando.

import { useEffect, useMemo, useState } from 'react'
import { carregaEntitatsSocials, carregaProjectes } from '../lib/espigoladesApi'
import { opcioFitxa, type FitxaSelector, type OpcioSelector } from '../lib/opcionsSelector'
import type { ProjecteSubvencio } from '../types'

export function useCatalegsEspigolada(actiu: boolean): {
  projectes: ProjecteSubvencio[]
  opcionsEntitat: OpcioSelector[]
  carregat: boolean
} {
  const [estat, setEstat] = useState<{ projectes: ProjecteSubvencio[]; entitats: FitxaSelector[]; carregat: boolean }>({
    projectes: [], entitats: [], carregat: false,
  })
  useEffect(() => {
    if (!actiu) return
    let viu = true
    void Promise.all([carregaProjectes(), carregaEntitatsSocials()]).then(([p, e]) => {
      if (!viu) return
      setEstat({ projectes: p.ok ? p.data : [], entitats: e, carregat: true })
    })
    return () => { viu = false }
  }, [actiu])
  const opcionsEntitat = useMemo(() => estat.entitats.map(opcioFitxa), [estat.entitats])
  return { projectes: estat.projectes, opcionsEntitat, carregat: estat.carregat }
}

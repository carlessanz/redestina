// El bloque «Dades de l'espigolada» del alta y la edición de la oferta (fase 4 de diciembre,
// 30-11-2026): solo cuando quien la hace es el EQUIPO y la oferta es Espigolada. Opcional y
// plegado: proyecto o subvención, entidad social que acompaña, participantes (se completan después
// de la actividad, desde la ficha) y observaciones.
//
// Controlado: el estado lo lleva `FormulariNovaOferta`, que lo guarda con `desar_dades_espigolada`
// DESPUÉS de crear, publicar o editar la oferta (si falla, avisa y la oferta queda creada).

import { useState } from 'react'
import { ChevronDown } from 'lucide-react'
import { useT } from '../../lib/i18n'
import { cn } from '../../lib/utils'
import type { EntradaEspigolada, ErrorEspigolada } from '../../lib/espigolades'
import { useCatalegsEspigolada } from '../../hooks/useCatalegsEspigolada'
import CampsDadesEspigolada from './CampsDadesEspigolada'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'

interface Props {
  valor: EntradaEspigolada
  onChange: (e: EntradaEspigolada) => void
  /** El proyecto que ya llevaba (editando): si está desactivado, sigue en la lista. */
  projecteActual?: string | null
  problema?: ErrorEspigolada | null
  /** Abierto al montarse (editando con datos, o con un problema que enseñar). */
  obertInicial?: boolean
}

export default function BlocDadesEspigolada({ valor, onChange, projecteActual, problema, obertInicial = false }: Props) {
  const { t } = useT()
  const [obert, setObert] = useState(obertInicial)
  // Con un problema, abierto: si no, el error del pie señalaría algo que no se ve.
  const visible = obert || !!problema
  const { projectes, opcionsEntitat } = useCatalegsEspigolada(visible)
  return (
    <Collapsible open={visible} onOpenChange={setObert}>
      {/* Tarjeta a mano y no `Card`: el disparador lleva ÉL el relleno, y el área táctil es la fila. */}
      <div className="rounded-xl border bg-card shadow-sm" data-testid="of-dades-espigolada">
        <CollapsibleTrigger className="flex min-h-11 w-full items-center justify-between gap-2 p-4 text-left">
          <span className="min-w-0">
            <span className="font-titulos text-base font-semibold">{t('esp.dades_titol')}</span>{' '}
            <span className="text-sm font-normal text-muted-foreground">{t('po.optional')}</span>
            <span className="block text-xs text-muted-foreground">{t('esp.dades_oferta_d')}</span>
          </span>
          <ChevronDown className={cn('size-4 shrink-0 transition-transform', visible && 'rotate-180')} aria-hidden />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="px-4 pb-4">
            <CampsDadesEspigolada id="of-esp" valor={valor} onChange={onChange} projectes={projectes}
              opcionsEntitat={opcionsEntitat} projecteActual={projecteActual} problema={problema} />
          </div>
        </CollapsibleContent>
      </div>
    </Collapsible>
  )
}

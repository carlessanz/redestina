// La nota del registro a posteriori (fase 2 del plan de diciembre, 30-11-2026): cuando el equipo
// elige una fecha ya pasada, la base admite la operación y NO avisa a la entidad. Se dice antes de
// pulsar, discreto (`aviso`, como las demás notas de los formularios). Lógica en `lib/datesPassades.ts`.

import { useT } from '../lib/i18n'
import { cn } from '../lib/utils'

export default function AvisPosteriori({ visible, className, clau = 'post.avis' }: {
  visible: boolean
  className?: string
  /** El texto: por defecto, el de una asignación o recogida («no s'avisarà l'entitat»). */
  clau?: 'post.avis' | 'post.avis_oferta'
}) {
  const { t } = useT()
  if (!visible) return null
  return (
    <p role="status" data-testid="avis-posteriori" className={cn('mt-1 text-xs text-aviso', className)}>
      {t(clau)}
    </p>
  )
}

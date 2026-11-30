// Las salidas de una espigolada (fase 4 de diciembre, 30-11-2026): una línea por canalización, con
// la entidad, los kilos, el estado de la recogida y sus albaranes ENT y REC (enlace al albarán).
// Es la MISMA fila que «Entrades i sortides» (`sortides_base`). Las anuladas se ven tachadas: no
// cuentan. Lo usan el desglose de la tabla y la ficha.

import { Link } from 'react-router'
import { useT } from '../../lib/i18n'
import { kg } from '../../lib/format'
import { classeEstat, clauEstat, textDia } from '../../lib/sortides'
import { textAlbara } from '../../lib/espigolades'
import type { EspigoladaSortida } from '../../types'
import { cn } from '../../lib/utils'
import { Badge } from '@/components/ui/badge'

export default function SortidesEspigolada({ sortides, id }: { sortides: readonly EspigoladaSortida[]; id: string }) {
  const { t } = useT()
  if (sortides.length === 0) {
    return <p className="text-sm text-muted-foreground" data-testid={`${id}-sense-sortides`}>{t('esp.sense_sortides')}</p>
  }
  return (
    <ul className="space-y-2" data-testid={`${id}-sortides`}>
      {sortides.map((s) => {
        const anulada = s.estat === 'anulada'
        const albarans = [s.albara_ent, s.albara_rec].filter((a): a is NonNullable<typeof a> => a !== null)
        return (
          <li key={s.canalizacion_id} className="rounded-md border bg-background px-3 py-2" data-testid={`${id}-sortida`}
            data-canalitzacio={s.canalizacion_id} data-estat={s.estat}>
            <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
              <div className={cn('min-w-0 text-sm', anulada && 'text-muted-foreground line-through')}>
                <span className="font-medium wrap-anywhere">{s.entitat_nom ?? '—'}</span>
                <span className="block text-xs text-muted-foreground tabular-nums">
                  {textDia(s.data)} · {kg(s.kg)} kg
                  {s.kg_recollits != null && Number(s.kg_recollits) !== Number(s.kg)
                    ? ` · ${t('esp.kg_recollits', { kg: kg(s.kg_recollits) })}` : ''}
                </span>
              </div>
              <Badge className={`${classeEstat(s.estat)} max-w-full whitespace-normal`}>{t(clauEstat(s.estat))}</Badge>
            </div>
            {albarans.length > 0 && (
              <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs">
                {albarans.map((a) => (
                  <Link key={a.id} to={`/equip/albarans/${a.id}`} className="text-primary hover:underline tabular-nums"
                    data-testid={`${id}-albara`}>
                    {textAlbara(a, (tipus) => t('esp.albara_esborrany', { tipus }))}
                  </Link>
                ))}
              </div>
            )}
          </li>
        )
      })}
    </ul>
  )
}

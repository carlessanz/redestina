// «Ordena» como desplegable (01-12-2026), para el móvil.
//
// Por debajo de `md` las columnas `hidden md:table-cell` no se ven, y sus flechas tampoco: este
// desplegable ofrece las MISMAS columnas × sentido (`ord.opcio`, valor `col.dir`). Cuándo se
// enseña lo decide la pantalla (p. ej. `md:hidden`, o `usePuntTall('md')`).
//
// Con `perDefecte`, la primera opción es «Ordre per defecte» y es la que se lee cuando el orden
// vigente es ese; elegirla devuelve `perDefecte`.

import Desplegable, { type OpcioDesplegable } from '@/components/Desplegable'
import { useT } from '@/lib/i18n'
import { aParamOrdre, llegeixOrdreUrl, mateixOrdre, type Ordre } from '@/lib/ordreTaula'
import { cn } from '@/lib/utils'

export interface ColSelectorOrdre {
  col: string
  /** El nombre de la columna, ya traducido. */
  etiqueta: string
}

interface Props {
  id: string
  cols: readonly ColSelectorOrdre[]
  ordre: Ordre
  onCanvi: (o: Ordre) => void
  /** Si se da, añade la opción «Ordre per defecte». */
  perDefecte?: Ordre
  className?: string
  'data-testid'?: string
}

export default function SelectorOrdre({
  id, cols, ordre, onCanvi, perDefecte, className, 'data-testid': testid = 'ordre-selector',
}: Props) {
  const { t } = useT()
  const opcions: OpcioDesplegable[] = cols.flatMap((c) => (['asc', 'desc'] as const).map((dir) => ({
    valor: aParamOrdre({ col: c.col, dir }),
    text: t('ord.opcio', { col: c.etiqueta, dir: t(dir === 'asc' ? 'ord.asc' : 'ord.desc') }),
  })))
  const valor = perDefecte && mateixOrdre(ordre, perDefecte) ? '' : aParamOrdre(ordre)
  // Las columnas del selector solo necesitan existir para leer `col.dir`; el tipo no cuenta aquí.
  const colsMin = cols.map((c) => ({ col: c.col, tipus: 'text' as const }))
  return (
    <div className={cn('flex min-w-0 items-center gap-2', className)}>
      <label htmlFor={id} className="shrink-0 text-sm text-muted-foreground">{t('ord.ordena')}</label>
      <Desplegable
        id={id}
        mida="sm"
        value={valor}
        buit={perDefecte ? t('ord.per_defecte') : undefined}
        opcions={opcions}
        onChange={(v) => {
          const fallback = perDefecte ?? ordre
          onCanvi(v === '' ? fallback : llegeixOrdreUrl(v, colsMin, { perDefecte: fallback }))
        }}
        data-testid={testid}
      />
    </div>
  )
}

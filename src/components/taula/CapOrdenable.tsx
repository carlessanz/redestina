// La cabecera de una columna que ordena (01-12-2026): un `TableHead` con un botón dentro.
//
// Accesibilidad (la misma que tenía «Disponibilitat» en `OffersList`): el sentido va en
// `aria-sort` del `<th>` —`ascending`/`descending` en la activa, `none` en las demás—, y el
// botón dice qué hará (`ord.a_ordena`) o cómo está ordenado (`ord.a_ordenat`). Teclado y foco
// visible, como cualquier botón.
//
// El criterio de las tablas (AGENTS.md §2): el título sigue centrado y parte en dos líneas si
// no cabe; la flecha no se separa del texto (`shrink-0`) y solo añade `AMPLE_FLETXA_PX` al
// ancho mínimo de la columna. El área táctil se agranda con un pseudoelemento que no ocupa
// sitio, así que en móvil la cabecera no ensancha la tabla.

import type { ComponentProps, ReactNode } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react'
import { TableHead } from '@/components/ui/table'
import { useT } from '@/lib/i18n'
import type { Ordre } from '@/lib/ordreTaula'
import { cn } from '@/lib/utils'

/** El ancho que la flecha añade a la cabecera: icono `size-3.5` (14 px) + `gap-1` (4 px). */
export const AMPLE_FLETXA_PX = 18

type Props = Omit<ComponentProps<typeof TableHead>, 'children' | 'aria-sort'> & {
  /** Identificador de la columna (el de `ColOrdre.col`). */
  col: string
  /** La etiqueta visible de la cabecera. */
  children: ReactNode
  /** El nombre de la columna para el lector y el `title`, si `children` no es texto. */
  etiqueta?: string
  ordre: Ordre
  onAlterna: (col: string) => void
  alinea?: 'centre' | 'dreta'
}

export default function CapOrdenable({
  col, children, etiqueta, ordre, onAlterna, alinea = 'centre', className, ...props
}: Props) {
  const { t } = useT()
  const activa = ordre.col === col
  const nom = etiqueta ?? (typeof children === 'string' || typeof children === 'number' ? String(children) : col)
  const rotul = activa
    ? t('ord.a_ordenat', { col: nom, dir: t(ordre.dir === 'asc' ? 'ord.asc' : 'ord.desc') })
    : t('ord.a_ordena', { col: nom })
  const Icona = !activa ? ArrowUpDown : ordre.dir === 'asc' ? ArrowUp : ArrowDown
  return (
    <TableHead
      {...props}
      aria-sort={activa ? (ordre.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={cn(alinea === 'dreta' && 'text-right', className)}
    >
      <button
        type="button"
        onClick={() => onAlterna(col)}
        data-testid={`ordre-${col}`}
        aria-label={rotul}
        title={rotul}
        className={cn(
          'group relative inline-flex max-w-full items-center gap-1 rounded-sm font-medium whitespace-normal',
          'after:absolute after:inset-x-0 after:-inset-y-2.5',
          'hover:text-primary focus-visible:outline-2 focus-visible:outline-ring',
          alinea === 'dreta' ? 'justify-end text-right' : 'justify-center text-center',
        )}
      >
        <span className="min-w-0">{children}</span>
        <Icona
          className={cn('size-3.5 shrink-0', !activa && 'text-muted-foreground group-hover:text-primary')}
          aria-hidden
        />
      </button>
    </TableHead>
  )
}

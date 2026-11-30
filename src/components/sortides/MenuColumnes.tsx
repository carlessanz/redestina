// El menú «Columnes» de la tabla de salidas (fase 5 de «Entrades i sortides», 30-11-2026): qué
// columnas se ven, del registro de `lib/sortidesAnalisi` (`COLUMNES_TAULA`). Se recuerda por usuario
// (`useColumnesSortides`).
//
// 🔴 Sin scroll horizontal (AGENTS.md §2): si se marcan más columnas de las que caben en el ancho
// de ahora, las que sobran no se pintan y aquí se dice («Hi caben N en aquesta pantalla»), con las
// que se quedan fuera marcadas. El Excel lleva siempre TODAS las columnas, se vean o no.

import { Columns3 } from 'lucide-react'
import { useT } from '../../lib/i18n'
import { COLUMNES_TAULA, type ClauColumna } from '../../lib/sortidesAnalisi'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'

interface Props {
  seleccio: readonly ClauColumna[]
  /** Las marcadas que no caben en el ancho de ahora. */
  amagades: readonly ClauColumna[]
  /** Cuántas se pintan. */
  visibles: number
  onCommuta: (c: ClauColumna) => void
  onRestableix: () => void
}

export default function MenuColumnes({ seleccio, amagades, visibles, onCommuta, onRestableix }: Props) {
  const { t } = useT()
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="h-11 shrink-0 whitespace-nowrap md:h-8" data-testid="es-columnes">
          <Columns3 className="size-4" aria-hidden /> {t('es2.columnes')}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-[70dvh] w-72 max-w-[calc(100vw-1rem)] overflow-y-auto">
        <DropdownMenuLabel className="text-xs font-normal whitespace-normal text-muted-foreground" data-testid="es-columnes-caben">
          {amagades.length > 0
            ? t('es2.columnes_caben', { n: visibles })
            : t('es2.columnes_hint')}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {COLUMNES_TAULA.map((c) => {
          const marcada = seleccio.includes(c.clau)
          const fora = amagades.includes(c.clau)
          return (
            <DropdownMenuCheckboxItem key={c.clau} checked={marcada} disabled={c.obligatoria}
              // El menú no se cierra al marcar: se eligen varias de una vez.
              onSelect={(e) => e.preventDefault()}
              onCheckedChange={() => onCommuta(c.clau)}
              className="min-h-11 whitespace-normal md:min-h-8"
              data-testid={`es-col-${c.clau}`}>
              <span className="min-w-0 flex-1 break-words">{t(c.etiqueta)}</span>
              {fora && <span className="shrink-0 text-xs text-muted-foreground">{t('es2.columna_no_hi_cap')}</span>}
            </DropdownMenuCheckboxItem>
          )
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={onRestableix} className="min-h-11 md:min-h-8" data-testid="es-columnes-restableix">
          {t('es2.columnes_restableix')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

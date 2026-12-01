// La tabla de la pestaña «Sortides» de «Entrades i sortides» (punto 6.7): una fila por salida.
//
// FASE 5 DEL FEEDBACK (30-11-2026): COLUMNAS ELEGIBLES. Quien llama decide qué columnas se pintan
// (`visibles`, de `columnesVisibles()` en `lib/sortidesAnalisi`: el registro, la elección del
// usuario, el tope por punto de corte y el ancho medido). 🔴 Sin scroll horizontal (AGENTS.md §2):
// las que no caben no se pintan, y lo esencial de las escondidas baja a la celda del producto
// (la fecha, la variedad, «ofertante → receptor», la etiqueta de espigolada), como hacía la tabla
// fija en móvil. La fila entera abre la ficha de la operación (`FilaClicable` + `TitolFila` en el
// producto, que es la columna obligatoria y da el teclado).
//
// FLECHAS EN LA CABECERA (01-12-2026): toda columna visible ordena (`CapOrdenable`, con
// `aria-sort`). El orden lo hace el SERVIDOR (la tabla va paginada): aquí solo se pinta el vigente
// y se avisa del clic; la pantalla lo pasa a `sortides_llistat` y vuelve a la página 1.

import type { ReactNode } from 'react'
import { useT } from '../../lib/i18n'
import { kg, preu } from '../../lib/format'
import { classeEstat, clauEstat, clauModalitat, clauTipusOperacio, textDia } from '../../lib/sortides'
import { columna, textProjecteONull, type ClauColumna } from '../../lib/sortidesAnalisi'
import BadgeEspigolada from '../BadgeEspigolada'
import BadgeRegistrePosteriori from '../BadgeRegistrePosteriori'
import type { SortidaFila } from '../../types'
import type { Ordre } from '../../lib/ordreTaula'
import CapOrdenable from '../taula/CapOrdenable'
import { FilaClicable, TitolFila } from '../FilaClicable'
import BadgeEstat from '../proces/BadgeEstat'
import { cn } from '../../lib/utils'
import { Badge } from '@/components/ui/badge'
import {
  Table, TableBody, TableCell, TableHeader, TableRow,
} from '@/components/ui/table'

type T = (clau: string, params?: Record<string, string | number>) => string

interface Props {
  files: readonly SortidaFila[]
  /** Las columnas que se pintan, en orden (siempre con `producte`). */
  visibles: readonly ClauColumna[]
  /** Clave i18n del mensaje sin filas (sin filtros o con filtros). */
  buitKey: string
  onObre: (f: SortidaFila) => void
  carregant?: boolean
  /** El orden vigente (el del servidor). */
  ordre: Ordre
  /** El clic en la flecha de una cabecera. */
  onAlterna: (col: string) => void
}

const euros = (v: number | null) => (v === null ? '—' : `${preu(v)} €`)

/** La etiqueta de espigolada (con el testid que cuentan las E2E). */
function badgeEspigolada(): ReactNode {
  return (
    <span className="mt-1 block" data-testid="es-tipus-espigolada">
      <BadgeEspigolada className="max-w-full whitespace-normal" />
    </span>
  )
}

/** El contenido de una celda. */
function contingut(c: ClauColumna, f: SortidaFila, vis: ReadonlySet<ClauColumna>, t: T, onObre: () => void): ReactNode {
  switch (c) {
    case 'data': return textDia(f.data_sortida)
    case 'ofertant': return (
      <>
        <span className="break-words">{f.productor_nom ?? '—'}</span>
        {/* Sin columna de receptor, va aquí: «ofertante → receptor». */}
        {!vis.has('receptor') && <span className="block text-xs break-words text-muted-foreground">→ {f.entidad_nom ?? '—'}</span>}
      </>
    )
    case 'producte': return (
      <>
        <TitolFila onObre={onObre} className="break-words">{f.producto ?? '—'}</TitolFila>
        {!vis.has('varietat') && f.variedad && <span className="block text-xs break-words text-muted-foreground">{f.variedad}</span>}
        {!vis.has('data') && <span className="block text-xs text-muted-foreground tabular-nums">{textDia(f.data_sortida)}</span>}
        {!vis.has('ofertant') && (
          <span className="block text-xs break-words text-muted-foreground">
            {f.productor_nom ?? '—'}{!vis.has('receptor') && <> → {f.entidad_nom ?? '—'}</>}
          </span>
        )}
        {!vis.has('tipus_operacio') && f.tipus_operacio === 'espigolada' && badgeEspigolada()}
        {/* Proceso 3.7: la oferta se registró a posteriori (`origen = 'registre'`). */}
        {f.registre_posteriori && (
          <span className="mt-1 block" data-testid="es-registre-posteriori">
            <BadgeRegistrePosteriori className="max-w-full whitespace-normal" />
          </span>
        )}
      </>
    )
    case 'varietat': return <span className="break-words">{f.variedad ?? '—'}</span>
    case 'familia': return <span className="break-words">{f.familia ?? '—'}</span>
    case 'receptor': return <span className="break-words">{f.entidad_nom ?? '—'}</span>
    case 'kg_sortida': return kg(f.kg_sortida)
    case 'kg_recollits': return kg(f.kg_recollits)
    case 'modalitat': return <Badge variant="outline" className="max-w-full whitespace-normal">{t(clauModalitat(f.modalitat))}</Badge>
    case 'tipus_operacio': return f.tipus_operacio === 'espigolada'
      ? badgeEspigolada()
      : <span className="break-words">{t(clauTipusOperacio(f.tipus_operacio))}</span>
    case 'estat': return <BadgeEstat clase={`${classeEstat(f.estat)} max-w-full whitespace-normal`}>{t(clauEstat(f.estat))}</BadgeEstat>
    case 'causa': return <span className="break-words">{f.causa_nom ?? f.causa_codigo ?? '—'}</span>
    case 'subcausa': return <span className="break-words">{f.subcausa_nom ?? f.subcausa_codigo ?? '—'}</span>
    case 'zona': return <span className="break-words">{f.zona ?? '—'}</span>
    case 'responsable': return <span className="break-words">{f.responsable_nom ?? '—'}</span>
    case 'projecte': return <span className="break-words">{textProjecteONull(f.projecte_codi, f.projecte_nom) ?? '—'}</span>
    case 'coste_kg': return f.coste_kg === null ? '—' : preu(f.coste_kg)
    case 'valor_cost': return euros(f.valor_cost)
  }
}

export default function TaulaSortides({ files, visibles, buitKey, onObre, carregant, ordre, onAlterna }: Props) {
  const { t } = useT()
  const vis = new Set(visibles)
  return (
    <Table data-testid="es-taula" aria-busy={carregant || undefined} className={carregant ? 'opacity-60' : undefined}>
      <TableHeader>
        <TableRow>
          {visibles.map((c) => {
            const col = columna(c)
            return (
              <CapOrdenable key={c} col={c} ordre={ordre} onAlterna={onAlterna} etiqueta={t(col.etiqueta)}
                alinea={col.numerica ? 'dreta' : 'centre'} data-testid="es-th" data-col={c} className="whitespace-normal">
                {/* Los kilos de salida en móvil: la unidad sola (la cabecera larga partía en tres líneas). */}
                {c === 'kg_sortida' ? (
                  <>
                    <span className="hidden md:inline">{t(col.etiqueta)}</span>
                    <span className="md:hidden">kg</span>
                  </>
                ) : t(col.etiqueta)}
              </CapOrdenable>
            )
          })}
        </TableRow>
      </TableHeader>
      <TableBody>
        {files.length === 0 ? (
          <TableRow>
            <TableCell colSpan={visibles.length} className="py-6 text-center text-sm whitespace-normal text-muted-foreground" data-testid="es-buit">
              {t(buitKey)}
            </TableCell>
          </TableRow>
        ) : files.map((f) => (
          <FilaClicable key={f.canalizacion_id} onObre={() => onObre(f)} data-testid="es-fila">
            {visibles.map((c) => {
              const col = columna(c)
              return (
                <TableCell key={c} data-col={c}
                  className={cn('align-top', col.numerica || c === 'data' ? 'whitespace-nowrap tabular-nums' : 'whitespace-normal', col.numerica && 'text-right')}>
                  {contingut(c, f, vis, t, () => onObre(f))}
                </TableCell>
              )
            })}
          </FilaClicable>
        ))}
      </TableBody>
    </Table>
  )
}

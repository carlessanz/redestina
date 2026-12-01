// La tabla de la pestaña «Resum» de «Entrades i sortides» (punto 6.7): un grupo por fila
// (entidad productora, receptora, producto, modalidad, mes, zona o estado) con sus salidas, sus
// kilos y los kilos recogidos de cada modalidad, como la hoja «Indicadors» del ARA. Al pie, el
// total de lo filtrado. En móvil, solo el grupo, las salidas y los kilos de salida.
//
// FASE 4 (25-11-2026): las columnas de modalidad son las tres REALES y la cuarta es la de las
// espigolades (`per_tipus_operacio.espigolada`, que también son donación: no se suman aparte).
// `per_modalitat.espigolada`, que la RPC aún manda, no se lee.
//
// FASE 5 DEL FEEDBACK (30-11-2026): sobre `sortides_resum`, con las agrupaciones nuevas (família,
// causa, comarca, responsable, projecte, trimestre, any); la agrupación viene en el propio resumen.
//
// Sin detalle: un grupo no abre nada (AGENTS.md §2, «sin detalle, no»).
//
// FLECHAS EN LA CABECERA (01-12-2026): el resumen llega entero (un grupo por fila, sin páginas),
// así que se ordena EN EL NAVEGADOR (`ordenaFiles`). De entrada, el orden de la base (cronológico
// en mes, trimestre y año; si no, más kilos primero): un `Ordre` sobre una columna que no existe
// deja las filas como llegan y ninguna flecha activa. El total, al pie, no se mueve.

import { useMemo } from 'react'
import { useT } from '../../lib/i18n'
import { kg, nombre } from '../../lib/format'
import { MODALITATS_SORTIDA, clauModalitatCurta, clauTipusOperacio } from '../../lib/sortides'
import { clauPer, textGrupPer } from '../../lib/sortidesAnalisi'
import { ordenaFiles, type ColOrdre, type Ordre } from '../../lib/ordreTaula'
import type { SortidesPer, SortidesResum, SortidesXifres } from '../../types'
import { usePuntTall } from '../../hooks/usePuntTall'
import { useOrdreTaula } from '../../hooks/useOrdreTaula'
import CapOrdenable from '../taula/CapOrdenable'
import {
  Table, TableBody, TableCell, TableFooter, TableHeader, TableRow,
} from '@/components/ui/table'

type T = (clau: string, params?: Record<string, string | number>) => string
type Grup = SortidesResum['grups'][number]

/** El orden de la base: ninguna columna se llama así, así que `ordenaFiles` no toca nada. */
const ORDRE_BASE: Ordre = { col: 'base', dir: 'asc' }

/** Las agrupaciones temporales se ordenan por su clave (`2026-01`, `2026-T1`, `2026`), no por el texto. */
const PER_TEMPORAL: readonly SortidesPer[] = ['mes', 'trimestre', 'any']

/** Las columnas que ordenan: el grupo (por su texto o su clave) y las cifras. */
function colsResum(per: SortidesPer, t: T): ColOrdre<Grup>[] {
  return [
    {
      col: 'grup', tipus: 'text',
      valor: (g) => (PER_TEMPORAL.includes(per) ? g.clau : g.clau === null && g.etiqueta === null ? null : textGrupPer(per, g, t)),
    },
    { col: 'sortides', tipus: 'nombre', valor: (g) => g.sortides },
    { col: 'kg_sortida', tipus: 'nombre', valor: (g) => g.kg_sortida },
    { col: 'kg_recollits', tipus: 'nombre', valor: (g) => g.kg_recollits },
    ...MODALITATS_SORTIDA.map((m): ColOrdre<Grup> => ({ col: `mod_${m}`, tipus: 'nombre', valor: (g) => g.per_modalitat[m].kg_recollits })),
    { col: 'espigolada', tipus: 'nombre', valor: (g) => g.per_tipus_operacio.espigolada.kg_recollits },
  ]
}

interface Props {
  resum: SortidesResum
  buitKey: string
  carregant?: boolean
}

/** Las celdas de cifras de una fila (grupo o total). */
function celles(x: SortidesXifres) {
  return (
    <>
      <TableCell className="text-right whitespace-nowrap tabular-nums">{nombre(x.sortides, 0)}</TableCell>
      <TableCell className="text-right whitespace-nowrap tabular-nums">{kg(x.kg_sortida)}</TableCell>
      <TableCell className="hidden text-right whitespace-nowrap tabular-nums md:table-cell">{kg(x.kg_recollits)}</TableCell>
      {MODALITATS_SORTIDA.map((m) => (
        <TableCell key={m} className="hidden text-right whitespace-nowrap tabular-nums xl:table-cell">{kg(x.per_modalitat[m].kg_recollits)}</TableCell>
      ))}
      <TableCell className="hidden text-right whitespace-nowrap tabular-nums xl:table-cell">{kg(x.per_tipus_operacio.espigolada.kg_recollits)}</TableCell>
    </>
  )
}

export default function TaulaResum({ resum, buitKey, carregant }: Props) {
  const { t } = useT()
  const md = usePuntTall('md')
  const xl = usePuntTall('xl')
  const nCols = xl ? 8 : md ? 4 : 3
  const cols = useMemo(() => colsResum(resum.per, t), [resum.per, t])
  const { ordre, alterna } = useOrdreTaula({ cols, perDefecte: ORDRE_BASE })
  const grups = useMemo(() => ordenaFiles(resum.grups, cols, ordre), [resum.grups, cols, ordre])
  const cap = { ordre, onAlterna: alterna }
  return (
    <Table data-testid="es-resum" aria-busy={carregant || undefined} className={carregant ? 'opacity-60' : undefined}>
      <TableHeader>
        <TableRow>
          <CapOrdenable col="grup" {...cap}>{t(clauPer(resum.per))}</CapOrdenable>
          <CapOrdenable col="sortides" alinea="dreta" {...cap}>{t('sort.x_sortides')}</CapOrdenable>
          {/* En móvil, la unidad sola (con la flecha, la cabecera larga desbordaba a 360 px). */}
          <CapOrdenable col="kg_sortida" alinea="dreta" etiqueta={t('sort.x_kg_sortida')} {...cap}>
            <span className="hidden md:inline">{t('sort.x_kg_sortida')}</span>
            <span className="md:hidden">kg</span>
          </CapOrdenable>
          <CapOrdenable col="kg_recollits" alinea="dreta" className="hidden md:table-cell" {...cap}>{t('sort.x_kg_recollits')}</CapOrdenable>
          {MODALITATS_SORTIDA.map((m) => (
            <CapOrdenable key={m} col={`mod_${m}`} alinea="dreta" className="hidden xl:table-cell" {...cap}>{t(clauModalitatCurta(m))}</CapOrdenable>
          ))}
          <CapOrdenable col="espigolada" alinea="dreta" className="hidden xl:table-cell" {...cap}>{t(clauTipusOperacio('espigolada'))}</CapOrdenable>
        </TableRow>
      </TableHeader>
      <TableBody>
        {grups.length === 0 ? (
          <TableRow>
            <TableCell colSpan={nCols} className="py-6 text-center text-sm whitespace-normal text-muted-foreground" data-testid="es-buit">
              {t(buitKey)}
            </TableCell>
          </TableRow>
        ) : grups.map((g) => (
          <TableRow key={g.clau ?? '∅'} data-testid="es-grup">
            <TableCell className="whitespace-normal"><span className="break-words">{textGrupPer(resum.per, g, t)}</span></TableCell>
            {celles(g)}
          </TableRow>
        ))}
      </TableBody>
      {resum.grups.length > 0 && (
        <TableFooter>
          <TableRow>
            <TableCell className="font-semibold">{t('sort.total')}</TableCell>
            {celles(resum.total)}
          </TableRow>
        </TableFooter>
      )}
    </Table>
  )
}

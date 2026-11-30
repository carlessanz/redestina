// La tabla de la pestaña «Espigolades» (fase 4 de diciembre, 30-11-2026): una fila por espigolada
// (`espigolades_llistat()`), la más reciente arriba, con el DESGLOSE DESPLEGABLE de sus salidas.
//
// El criterio de las tablas (AGENTS.md §2): sin scroll horizontal. En móvil quedan tres columnas
// —el producto (con la fecha, el productor, el lugar, el proyecto, los participantes y el estado
// debajo), los kilos y el desplegable—; la fecha, el proyecto y los participantes aparecen desde
// `md`; el productor y el estado desde `lg`; el lugar y el responsable desde `xl`. La fila entera
// abre la ficha (`FilaClicable` + `TitolFila` en el producto); el chevron solo despliega las
// salidas (es un control: no abre la fila).

import { Fragment } from 'react'
import { ChevronDown } from 'lucide-react'
import { useT } from '../../lib/i18n'
import { kg, nombre } from '../../lib/format'
import { textDia } from '../../lib/sortides'
import { etiquetaEstatOferta } from '../../lib/procesOferta'
import { sortidesVives, textParticipants, textProjecte } from '../../lib/espigolades'
import type { EspigoladaFila } from '../../types'
import { cn } from '../../lib/utils'
import { usePuntTall } from '../../hooks/usePuntTall'
import { FilaClicable, TitolFila } from '../FilaClicable'
import BotoIcona from '../BotoIcona'
import SortidesEspigolada from './SortidesEspigolada'
import { Badge } from '@/components/ui/badge'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'

interface Props {
  files: readonly EspigoladaFila[]
  /** Clave i18n del mensaje sin filas (sin filtros o con filtros). */
  buitKey: string
  onObre: (f: EspigoladaFila) => void
  /** Las espigolades con el desglose abierto. */
  oberts: ReadonlySet<string>
  onDesplega: (id: string) => void
  carregant?: boolean
}

/** «Jornada antiga · N voluntaris» (deuda 192): el registro de una jornada del modelo anterior. */
function BadgeJornada({ f }: { f: EspigoladaFila }) {
  const { t } = useT()
  if (!f.jornada_heretada) return null
  const n = f.jornada_heretada.num_voluntarios
  return (
    <Badge variant="outline" className="mt-1 max-w-full whitespace-normal" data-testid="esp-jornada-heretada">
      {n != null ? t('esp.jornada_heretada_n', { n }) : t('esp.jornada_heretada')}
    </Badge>
  )
}

export default function TaulaEspigolades({ files, buitKey, onObre, oberts, onDesplega, carregant }: Props) {
  const { t } = useT()
  // Las columnas VISIBLES: la fila del mensaje vacío y la del desglose las ocupan todas (§2).
  const md = usePuntTall('md')
  const lg = usePuntTall('lg')
  const xl = usePuntTall('xl')
  const nCols = 3 + (md ? 3 : 0) + (lg ? 2 : 0) + (xl ? 2 : 0)
  return (
    <Table data-testid="esp-taula" aria-busy={carregant || undefined} className={carregant ? 'opacity-60' : undefined}>
      <TableHeader>
        <TableRow>
          <TableHead className="hidden w-24 md:table-cell">{t('esp.c_data')}</TableHead>
          <TableHead>{t('esp.c_producte')}</TableHead>
          <TableHead className="hidden lg:table-cell">{t('esp.c_productor')}</TableHead>
          <TableHead className="hidden xl:table-cell">{t('esp.c_lloc')}</TableHead>
          <TableHead className="text-right">{t('esp.c_kg')}</TableHead>
          <TableHead className="hidden md:table-cell">{t('esp.c_projecte')}</TableHead>
          <TableHead className="hidden text-right md:table-cell">{t('esp.c_participants')}</TableHead>
          <TableHead className="hidden xl:table-cell">{t('esp.c_responsable')}</TableHead>
          <TableHead className="hidden lg:table-cell">{t('esp.c_estat')}</TableHead>
          <TableHead className="w-12"><span className="sr-only">{t('esp.c_sortides')}</span></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {files.length === 0 ? (
          <TableRow>
            <TableCell colSpan={nCols} className="py-6 text-center text-sm whitespace-normal text-muted-foreground" data-testid="esp-buit">
              {t(buitKey)}
            </TableCell>
          </TableRow>
        ) : files.map((f) => {
          const obert = oberts.has(f.excedente_id)
          const estat = etiquetaEstatOferta(f.estado)
          const participants = textParticipants(f, t)
          const lloc = [f.municipi, f.comarca].filter(Boolean).join(' · ')
          const nSortides = sortidesVives(f.sortides).length
          return (
            <Fragment key={f.excedente_id}>
              <FilaClicable onObre={() => onObre(f)} data-testid="esp-fila" data-excedent={f.excedente_id}
                data-sortides={f.sortides.length} data-participants={f.participants_totals ?? ''}
                data-projecte={f.projecte_id ?? ''} data-responsable={f.responsable_id ?? ''}
                className={obert ? 'bg-muted/50' : undefined}>
                <TableCell className="hidden align-top whitespace-nowrap tabular-nums md:table-cell">{textDia(f.data)}</TableCell>
                <TableCell className="align-top whitespace-normal">
                  <TitolFila onObre={() => onObre(f)} className="wrap-anywhere">
                    {f.producto}{f.variedad ? ` · ${f.variedad}` : ''}
                  </TitolFila>
                  {f.id_excedente && <span className="block text-xs text-muted-foreground tabular-nums">{f.id_excedente}</span>}
                  {/* Hasta `md`, la fecha; hasta `lg`, el productor; hasta `xl`, el lugar. */}
                  <span className="block text-xs wrap-anywhere text-muted-foreground lg:hidden">
                    {[md ? null : textDia(f.data), f.productor_nom].filter(Boolean).join(' · ')}
                  </span>
                  {lloc && <span className="block text-xs wrap-anywhere text-muted-foreground xl:hidden">{lloc}</span>}
                  {/* Hasta `md`, el proyecto y los participantes. */}
                  <span className="block text-xs wrap-anywhere md:hidden">
                    {[f.projecte_codi, participants ? t('esp.n_participants', { p: participants }) : null].filter(Boolean).join(' · ')}
                  </span>
                  {/* Hasta `lg`, el estado. */}
                  <span className={cn('mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-medium lg:hidden', estat.clase)}>
                    {t(estat.key)}
                  </span>
                  <BadgeJornada f={f} />
                </TableCell>
                <TableCell className="hidden align-top whitespace-normal lg:table-cell">
                  <span className="wrap-anywhere">{f.productor_nom ?? '—'}</span>
                </TableCell>
                <TableCell className="hidden align-top whitespace-normal xl:table-cell">
                  <span className="wrap-anywhere">{lloc || '—'}</span>
                </TableCell>
                <TableCell className="text-right align-top whitespace-nowrap tabular-nums" data-testid="esp-kg">
                  <span className="font-medium">{kg(f.kg_total)}</span>
                  <span className="block text-xs text-muted-foreground">{t('esp.kg_canalitzats_curt', { kg: kg(f.kg_canalitzats) })}</span>
                  <span className="block text-xs text-muted-foreground">{t('esp.kg_conciliats_curt', { kg: kg(f.kg_conciliats) })}</span>
                </TableCell>
                <TableCell className="hidden align-top whitespace-normal md:table-cell" data-testid="esp-projecte">
                  {f.projecte_id
                    ? <span className="wrap-anywhere" title={textProjecte({ codi: f.projecte_codi, nom: f.projecte_nom })}>{f.projecte_codi}</span>
                    : <span className="text-muted-foreground">—</span>}
                  {f.entitat_social_nom && (
                    <span className="block text-xs wrap-anywhere text-muted-foreground">{f.entitat_social_nom}</span>
                  )}
                </TableCell>
                <TableCell className="hidden text-right align-top tabular-nums md:table-cell" data-testid="esp-participants">
                  {f.participants_totals != null
                    ? nombre(f.participants_totals, 0)
                    : <Badge className="bg-aviso-fondo text-aviso whitespace-normal">{t('esp.pendents')}</Badge>}
                </TableCell>
                <TableCell className="hidden align-top whitespace-normal xl:table-cell" data-testid="esp-responsable">
                  <span className="wrap-anywhere">{f.responsable_nom ?? '—'}</span>
                </TableCell>
                <TableCell className="hidden align-top lg:table-cell">
                  <span className={cn('inline-block rounded-full px-2 py-0.5 text-xs font-medium', estat.clase)}>{t(estat.key)}</span>
                </TableCell>
                <TableCell className="align-top">
                  <BotoIcona icona={ChevronDown} etiqueta={t(obert ? 'esp.amaga_sortides' : 'esp.mostra_sortides', { n: nSortides })}
                    aria-expanded={obert} data-testid="esp-desplega" onClick={() => onDesplega(f.excedente_id)}
                    className={cn('transition-transform', obert && 'rotate-180')} />
                </TableCell>
              </FilaClicable>
              {obert && (
                <TableRow className="bg-muted/50 hover:bg-muted/50" data-testid="esp-desglossament">
                  <TableCell colSpan={nCols} className="whitespace-normal">
                    <SortidesEspigolada sortides={f.sortides} id="esp-fila" />
                  </TableCell>
                </TableRow>
              )}
            </Fragment>
          )
        })}
      </TableBody>
    </Table>
  )
}

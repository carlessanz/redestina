// La tabla de la pestaña «Espigolades» (fase 4 de diciembre, 30-11-2026): una fila por espigolada
// (`espigolades_llistat()`), la más reciente arriba, con el DESGLOSE DESPLEGABLE de sus salidas.
//
// El criterio de las tablas (AGENTS.md §2): sin scroll horizontal. Las columnas que se pintan las
// decide el ANCHO DEL CONTENEDOR (`nivell`, de `nivellColumnesEspigolades`): con el panel de
// filtros desplegado la tabla tiene ~270 px menos de lo que diría la ventana. En lo más estrecho
// quedan tres columnas —el producto (con la fecha, el productor, el lugar, el proyecto, los
// participantes y el estado debajo), los kilos y el desplegable—; con más ancho, la fecha, el
// proyecto y los participantes; luego el productor y el estado; y al final el lugar y el
// responsable. La fila entera abre la ficha (`FilaClicable` + `TitolFila` en el producto); el
// chevron solo despliega las salidas (es un control: no abre la fila).
//
// Ordenar (filtros unificados, 01-12-2026): las cabeceras de la fila de la espigolada son flechas
// (`CapOrdenable`, testid `ordre-<col>`) y ordena el SERVIDOR (`espigolades_llistat(p_ordre)`);
// el desglose de salidas de cada fila no se ordena. El chevron no ordena.

import { Fragment } from 'react'
import { ChevronDown } from 'lucide-react'
import { useT } from '../../lib/i18n'
import { kg, nombre } from '../../lib/format'
import { textDia } from '../../lib/sortides'
import { etiquetaEstatOferta } from '../../lib/procesOferta'
import { sortidesVives, textParticipants, textProjecte, type NivellColumnes } from '../../lib/espigolades'
import type { EspigoladaFila } from '../../types'
import type { Ordre } from '../../lib/ordreTaula'
import { cn } from '../../lib/utils'
import { FilaClicable, TitolFila } from '../FilaClicable'
import BotoIcona from '../BotoIcona'
import SortidesEspigolada from './SortidesEspigolada'
import CapOrdenable from '../taula/CapOrdenable'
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
  /** El orden vigente (lo aplica el servidor) y el clic en una cabecera. */
  ordre: Ordre
  onAlterna: (col: string) => void
  /** Cuántas columnas caben (0-3), del ancho del contenedor. */
  nivell: NivellColumnes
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

export default function TaulaEspigolades({ files, buitKey, onObre, oberts, onDesplega, carregant, ordre, onAlterna, nivell }: Props) {
  const { t } = useT()
  // Las columnas VISIBLES: la fila del mensaje vacío y la del desglose las ocupan todas (§2).
  const n1 = nivell >= 1 // fecha, proyecto y participantes
  const n2 = nivell >= 2 // productor y estado
  const n3 = nivell >= 3 // lugar y responsable
  const nCols = 3 + (n1 ? 3 : 0) + (n2 ? 2 : 0) + (n3 ? 2 : 0)
  const cap = { ordre, onAlterna }
  return (
    <Table data-testid="esp-taula" data-nivell={nivell} aria-busy={carregant || undefined} className={carregant ? 'opacity-60' : undefined}>
      <TableHeader>
        <TableRow>
          {n1 && <CapOrdenable col="data" {...cap} className="w-24">{t('esp.c_data')}</CapOrdenable>}
          <CapOrdenable col="producte" {...cap}>{t('esp.c_producte')}</CapOrdenable>
          {n2 && <CapOrdenable col="productor" {...cap}>{t('esp.c_productor')}</CapOrdenable>}
          {n3 && <CapOrdenable col="lloc" {...cap}>{t('esp.c_lloc')}</CapOrdenable>}
          <CapOrdenable col="kg" {...cap} alinea="dreta">{t('esp.c_kg')}</CapOrdenable>
          {n1 && <CapOrdenable col="projecte" {...cap}>{t('esp.c_projecte')}</CapOrdenable>}
          {n1 && <CapOrdenable col="participants" {...cap} alinea="dreta">{t('esp.c_participants')}</CapOrdenable>}
          {n3 && <CapOrdenable col="responsable" {...cap}>{t('esp.c_responsable')}</CapOrdenable>}
          {n2 && <CapOrdenable col="estat" {...cap}>{t('esp.c_estat')}</CapOrdenable>}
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
          // Lo que no tiene columna propia va debajo del producto.
          const sotaProducte = [n1 ? null : textDia(f.data), n2 ? null : f.productor_nom].filter(Boolean).join(' · ')
          const sotaProjecte = n1 ? '' : [f.projecte_codi, participants ? t('esp.n_participants', { p: participants }) : null].filter(Boolean).join(' · ')
          return (
            <Fragment key={f.excedente_id}>
              <FilaClicable onObre={() => onObre(f)} data-testid="esp-fila" data-excedent={f.excedente_id}
                data-sortides={f.sortides.length} data-participants={f.participants_totals ?? ''}
                data-projecte={f.projecte_id ?? ''} data-responsable={f.responsable_id ?? ''}
                className={obert ? 'bg-muted/50' : undefined}>
                {n1 && <TableCell className="align-top whitespace-nowrap tabular-nums">{textDia(f.data)}</TableCell>}
                <TableCell className="align-top whitespace-normal">
                  <TitolFila onObre={() => onObre(f)} className="wrap-anywhere">
                    {f.producto}{f.variedad ? ` · ${f.variedad}` : ''}
                  </TitolFila>
                  {f.id_excedente && <span className="block text-xs text-muted-foreground tabular-nums">{f.id_excedente}</span>}
                  {sotaProducte && <span className="block text-xs wrap-anywhere text-muted-foreground">{sotaProducte}</span>}
                  {!n3 && lloc && <span className="block text-xs wrap-anywhere text-muted-foreground">{lloc}</span>}
                  {sotaProjecte && <span className="block text-xs wrap-anywhere">{sotaProjecte}</span>}
                  {!n2 && (
                    <span className={cn('mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-medium', estat.clase)}>
                      {t(estat.key)}
                    </span>
                  )}
                  <BadgeJornada f={f} />
                </TableCell>
                {n2 && (
                  <TableCell className="align-top whitespace-normal">
                    <span className="wrap-anywhere">{f.productor_nom ?? '—'}</span>
                  </TableCell>
                )}
                {n3 && (
                  <TableCell className="align-top whitespace-normal">
                    <span className="wrap-anywhere">{lloc || '—'}</span>
                  </TableCell>
                )}
                <TableCell className="text-right align-top whitespace-nowrap tabular-nums" data-testid="esp-kg">
                  <span className="font-medium">{kg(f.kg_total)}</span>
                  <span className="block text-xs text-muted-foreground">{t('esp.kg_canalitzats_curt', { kg: kg(f.kg_canalitzats) })}</span>
                  <span className="block text-xs text-muted-foreground">{t('esp.kg_conciliats_curt', { kg: kg(f.kg_conciliats) })}</span>
                </TableCell>
                {n1 && (
                  <TableCell className="align-top whitespace-normal" data-testid="esp-projecte">
                    {f.projecte_id
                      ? <span className="wrap-anywhere" title={textProjecte({ codi: f.projecte_codi, nom: f.projecte_nom })}>{f.projecte_codi}</span>
                      : <span className="text-muted-foreground">—</span>}
                    {f.entitat_social_nom && (
                      <span className="block text-xs wrap-anywhere text-muted-foreground">{f.entitat_social_nom}</span>
                    )}
                  </TableCell>
                )}
                {n1 && (
                  <TableCell className="text-right align-top tabular-nums" data-testid="esp-participants">
                    {f.participants_totals != null
                      ? nombre(f.participants_totals, 0)
                      : <Badge className="bg-aviso-fondo text-aviso whitespace-normal">{t('esp.pendents')}</Badge>}
                  </TableCell>
                )}
                {n3 && (
                  <TableCell className="align-top whitespace-normal" data-testid="esp-responsable">
                    <span className="wrap-anywhere">{f.responsable_nom ?? '—'}</span>
                  </TableCell>
                )}
                {n2 && (
                  <TableCell className="align-top">
                    <span className={cn('inline-block rounded-full px-2 py-0.5 text-xs font-medium', estat.clase)}>{t(estat.key)}</span>
                  </TableCell>
                )}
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

// La tabla del listado de ofertas del equipo (`OffersList`), común a las cuatro pestañas.
//
// El criterio de las tablas (03-11-2026, AGENTS.md §2): cabe sin scroll horizontal. Orden de
// aparición al ensanchar (fase 4): en móvil quedan producto (con kilos ofrecidos, ofertante y
// disponibilidad debajo), estado y la acción; la fecha gana columna desde `md`, junto con el
// progreso, y el ofertante desde `xl` (con el menú lateral abierto, a 1024 px la tabla solo tiene
// ~700 px: más columnas dejarían el producto en 90 px). La miniatura aparece desde `sm`. Los
// receptores NO tienen columna: una oferta se reparte entre varios y eso se consulta en el detalle.
//
// ANCHO DEL CONTENEDOR, NO DE LA VENTANA (01-12-2026): con el panel de filtros abierto (256 px desde
// `lg`) los puntos de corte de la ventana dejaban columnas que ya no cabían. Las columnas se esconden
// por el ancho del `@container` que pone `OffersList` alrededor de la tabla, calibrado para que con
// el panel cerrado se vea lo mismo que antes: `md` de la ventana ≈ `@2xl` (672 px), `xl` ≈ `@4xl`
// (896 px), `2xl` ≈ `@6xl` (1152 px), `sm` ≈ `@lg` (512 px).
//
// CABECERAS QUE ORDENAN (filtros unificados, 01-12-2026): todas menos la de la acción
// (`CapOrdenable`, `aria-sort`). En las pestañas vivas la primera columna es la DISPONIBILIDAD (el
// orden por defecto, con las vencidas arriba); en el Històric es la fecha de CIERRE (su orden por
// defecto) y la disponibilidad pasa a `2xl`, donde sobra sitio.

import { Eye } from 'lucide-react'
import { useT } from '../lib/i18n'
import { dataCurta, kg as fmtKg } from '../lib/format'
import { textDia } from '../lib/sortides'
import { etiquetaEstatOferta } from '../lib/procesOferta'
import {
  ESTATS_ACTIUS, kgDeLaFila, nomOfertant, pasDeLaFila, tipusOperacioDe, vencudaSenseResoldre,
  type FilaOfertaLlistat, type ResumOferta,
} from '../lib/llistatOfertes'
import { midaGrupDeFila } from '../lib/disponibilitat'
import type { Ordre } from '../lib/ordreTaula'
import type { Excedente } from '../types'
import BadgeEspigolada from './BadgeEspigolada'
import BadgeRegistrePosteriori from './BadgeRegistrePosteriori'
import BadgeMultiproducte from './BadgeMultiproducte'
import BotoIcona from './BotoIcona'
import CapOrdenable from './taula/CapOrdenable'
import { FilaClicable, TitolFila } from './FilaClicable'
import { FotoOfertaResolta, type FotoResolta } from './FotosOferta'
import { Badge } from '@/components/ui/badge'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

interface Props {
  files: readonly FilaOfertaLlistat[]
  buitKey: string
  /** Los kilos con salida de cada oferta (vivas: el resumen; Històric: la fila). */
  kgDe: (o: FilaOfertaLlistat) => number
  /** El paso del proceso bajo el badge y la marca de vencida (Per validar y Actives). */
  ambPas: boolean
  /** El Històric: la primera columna es la fecha de cierre. */
  historic: boolean
  resum: Record<string, ResumOferta>
  ordre: Ordre
  onAlterna: (col: string) => void
  onOpen: (o: Excedente) => void
  foto: (o: FilaOfertaLlistat) => FotoResolta
  mides: Record<string, number>
  /** Mientras se lee otra página u otro orden: la tabla se queda, atenuada. */
  carregant?: boolean
}

export default function TaulaOfertes({
  files, buitKey, kgDe, ambPas, historic, resum, ordre, onAlterna, onOpen, foto, mides, carregant,
}: Props) {
  const { t } = useT()
  if (files.length === 0) return <p className="text-sm text-muted-foreground">{t(buitKey)}</p>
  const ara = new Date()
  return (
    <Table className={carregant ? 'opacity-60 transition-opacity' : undefined} aria-busy={carregant || undefined}>
      <TableHeader>
        <TableRow>
          {historic && (
            <CapOrdenable col="tancada" ordre={ordre} onAlterna={onAlterna} className="hidden w-28 @2xl:table-cell">
              {t('off.r_tancament')}
            </CapOrdenable>
          )}
          <CapOrdenable col="disponibilitat" ordre={ordre} onAlterna={onAlterna}
            className={historic ? 'hidden w-28 @6xl:table-cell' : 'hidden w-28 @2xl:table-cell'}>
            {t('off.c_disponibilitat')}
          </CapOrdenable>
          <CapOrdenable col="ofertant" ordre={ordre} onAlterna={onAlterna} className="hidden @4xl:table-cell">
            {t('off.c_ofertant')}
          </CapOrdenable>
          <CapOrdenable col="producte" ordre={ordre} onAlterna={onAlterna}>{t('off.c_product')}</CapOrdenable>
          <CapOrdenable col="progres" ordre={ordre} onAlterna={onAlterna} className="hidden w-44 @2xl:table-cell">
            {t('off.c_progress')}
          </CapOrdenable>
          <CapOrdenable col="estat" ordre={ordre} onAlterna={onAlterna} className="w-28 @lg:w-40">{t('off.c_state')}</CapOrdenable>
          <TableHead className="w-15 @2xl:w-16"><span className="sr-only">{t('doc.c_actions')}</span></TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {files.map((o) => {
          const esEsborrany = o.estado === 'esborrany'
          const kgs = kgDeLaFila(o.kg_total, kgDe(o))
          const est = etiquetaEstatOferta(o.estado)
          const ofertant = nomOfertant(o.productores)
          // La disponibilidad (`disponible_hasta`, un día): «—» sin fecha. Vencida sin resolver
          // en `aviso` (le toca al equipo), solo en las pestañas vivas.
          const disp = textDia(o.disponible_hasta)
          const vencuda = ambPas && (ESTATS_ACTIUS as readonly string[]).includes(o.estado)
            && vencudaSenseResoldre(o, kgDe(o), ara)
          const espigolada = tipusOperacioDe(o) === 'espigolada'
          const midaGrup = midaGrupDeFila(o, mides)
          // Los kilos con salida y los que faltan, en dos frases que sirven igual bajo el
          // producto (móvil) que bajo la barra (desde `md`). Un esborrany no tiene progreso.
          const textSortida = t('off.kg_sortida', { a: fmtKg(kgs.canalitzats), b: fmtKg(kgs.total) })
          const textFalten = kgs.falten > 0 ? t('off.falten', { n: `${fmtKg(kgs.falten)} kg` }) : t('off.complet')
          // El paso del proceso (Actives y Per validar).
          const pas = ambPas ? pasDeLaFila(o, resum[o.id], ara) : null
          const tancada = o.estado === 'cerrada' && o.tancada_at ? dataCurta(o.tancada_at) : null
          return (
            <FilaClicable key={o.id} onObre={() => onOpen(o)}>
              {historic && (
                <TableCell className="hidden whitespace-nowrap tabular-nums @2xl:table-cell" data-testid="oferta-tancament">
                  {tancada ?? '—'}
                </TableCell>
              )}
              <TableCell className={`hidden whitespace-nowrap tabular-nums ${historic ? '@6xl:table-cell' : '@2xl:table-cell'} ${vencuda ? 'font-medium text-aviso' : ''}`}
                data-testid="oferta-disponibilitat" data-vencuda={vencuda || undefined}>{disp}</TableCell>
              <TableCell className="hidden font-medium break-words @4xl:table-cell" data-testid="oferta-ofertant">{ofertant}</TableCell>
              <TableCell>
                <div className="flex items-center gap-3">
                  <span className="hidden shrink-0 @lg:block">
                    <FotoOfertaResolta foto={foto(o)} alt={o.producto ?? ''} className="size-10" />
                  </span>
                  <div className="min-w-0">
                    <TitolFila onObre={() => onOpen(o)}>
                      <span data-testid="oferta-producte">{o.producto ?? '—'}{o.variedad ? ` · ${o.variedad}` : ''}</span>
                    </TitolFila>
                    {/* La cantidad que se ofreció al principio, siempre a la vista. */}
                    {kgs.total > 0 && (
                      <span className="block text-xs text-muted-foreground tabular-nums" data-testid="oferta-kg-oferts">
                        {t('off.kg_oferts', { n: fmtKg(kgs.total) })}
                      </span>
                    )}
                    {!esEsborrany && (
                      <span className="block text-xs text-muted-foreground @2xl:hidden">{textSortida} · {textFalten}</span>
                    )}
                    {/* Lo que no tiene columna todavía va bajo el nombre: el ofertante hasta `xl`,
                        en el color del texto (es quien la hizo: se reconoce por él); la
                        disponibilidad, mientras no tenga columna. */}
                    <span className="block text-sm font-medium break-words @4xl:hidden">{ofertant}</span>
                    <span className={`block text-xs tabular-nums ${historic ? '@6xl:hidden' : '@2xl:hidden'} ${vencuda ? 'font-medium text-aviso' : 'text-muted-foreground'}`}>
                      {o.disponible_hasta ? t('off.disponible_fins', { data: disp }) : t('off.sense_disponibilitat')}
                    </span>
                  </div>
                </div>
              </TableCell>
              <TableCell className="hidden @2xl:table-cell">
                {!esEsborrany && (
                  <>
                    <div className="mx-auto h-2 w-36 max-w-full overflow-hidden rounded-full bg-muted"
                      role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={kgs.pct}
                      aria-label={`${textSortida} · ${textFalten}`}>
                      <div className="h-full bg-exito" style={{ width: `${kgs.pct}%` }} />
                    </div>
                    <span className="mt-1 block text-center text-xs text-muted-foreground tabular-nums" data-testid="oferta-kg-sortida">{textSortida}</span>
                    <span className="block text-center text-xs text-muted-foreground tabular-nums" data-testid="oferta-kg-falten">{textFalten}</span>
                  </>
                )}
              </TableCell>
              <TableCell className="text-center">
                <div className="flex flex-col items-center gap-1">
                  {/* `Badge` y no un `span` a mano (§2bis). Parte línea si no cabe. */}
                  <Badge className={`${est.clase} max-w-full whitespace-normal`}>{t(est.key)}</Badge>
                  {/* Lo que está pasando, en una frase: en `aviso` si le toca al equipo,
                      neutro si espera a otra parte (§6ter). */}
                  {pas && (
                    <span className={`text-xs ${pas.emToca ? 'text-aviso' : 'text-muted-foreground'}`} data-testid="pas-proces">
                      {t(pas.clau, pas.vars)}
                    </span>
                  )}
                  {/* En el Històric, cuándo se cerró (con sitio tiene su columna). */}
                  {historic && tancada && (
                    <span className="text-xs text-muted-foreground @2xl:hidden">{t('off.tancada_el', { data: tancada })}</span>
                  )}
                  {/* Fase 4: el tipus d'operació, solo cuando no es el normal (excedent ja collit). */}
                  {espigolada && (
                    <span data-testid="oferta-espigolada" className="max-w-full">
                      <BadgeEspigolada className="max-w-full whitespace-normal" />
                    </span>
                  )}
                  {/* Fase 6a: publicada junto con otras del mismo productor (una por producto). */}
                  {midaGrup > 0 && (
                    <span data-testid="oferta-multiproducte" className="max-w-full">
                      <BadgeMultiproducte n={midaGrup} className="max-w-full whitespace-normal" />
                    </span>
                  )}
                  {/* Proceso 3.7: registrada por el equipo después de hacerse. */}
                  {o.origen === 'registre' && (
                    <span data-testid="oferta-registre-posteriori" className="max-w-full">
                      <BadgeRegistrePosteriori className="max-w-full whitespace-normal" />
                    </span>
                  )}
                </div>
              </TableCell>
              <TableCell>
                <div className="flex flex-col items-center justify-center gap-1 @2xl:flex-row">
                  <BotoIcona icona={Eye} etiqueta={t('off.a_open')} onClick={() => onOpen(o)} />
                </div>
              </TableCell>
            </FilaClicable>
          )
        })}
      </TableBody>
    </Table>
  )
}

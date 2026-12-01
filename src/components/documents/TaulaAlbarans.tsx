// La tabla de albaranes de una organización, compartida por los dos paneles externos.
//
// Al productor le enseña los REC (lo que se le recogió) y al receptor los ENT y los OPE (lo
// que se le entregó), y en ninguno de los dos casos hay una sola columna de dinero — `albaran_lineas`
// no la tiene, a propósito: un albarán con un precio convierte una donación en una venta a
// ojos de quien lo lea.
//
// Vivía dentro de `productor/Documents.tsx` y el panel del receptor la importaba de allí,
// cruzando los dos paneles. Aquí no le pertenece a ninguno.
//
// Flechas en la cabecera (01-12-2026): la usan tres sitios (Documents del productor y del
// receptor, y la ficha de la entidad), así que el orden vive AQUÍ y en memoria, sin URL. Al
// entrar, el orden en que llegan las filas (el de quien la monta); por debajo de `lg`, el
// desplegable «Ordena» por las columnas escondidas.

import { useId, useMemo } from 'react'
import { Download, FileText, Loader2 } from 'lucide-react'
import { useT } from '../../lib/i18n'
import { useDescarregaDocument } from '../../hooks/useDescarregaDocument'
import { dataCurta, estilEstatAlbara, kg } from '../../lib/albarans'
import type { AlbaranBandeja } from '../../lib/albarans'
import { ordenaFiles, type ColOrdre, type Ordre } from '../../lib/ordreTaula'
import { useOrdreTaula } from '../../hooks/useOrdreTaula'
import type { Documento } from '../../types'
import BotoIcona from '../BotoIcona'
import { FilaClicable, TitolFila } from '../FilaClicable'
import BadgeSignatura from '../BadgeSignatura'
import AccionsSignatura, { type SignaturaFila } from '../AccionsSignatura'
import CapOrdenable from '../taula/CapOrdenable'
import SelectorOrdre from '../taula/SelectorOrdre'
import { Badge } from '@/components/ui/badge'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'

type FilaAlbara = Pick<
  AlbaranBandeja,
  'id' | 'numero_completo' | 'producto' | 'estado' | 'emitido_at'
  | 'kg_validados' | 'kg_confirmados' | 'kg_neto' | 'kg_previstos'
>

/** Los kilos que se enseñan: el mejor dato que haya (validados → confirmados → neto → previstos). */
const kilosDe = (f: FilaAlbara) => f.kg_validados ?? f.kg_confirmados ?? f.kg_neto ?? f.kg_previstos

/** Los estados en el orden del circuito (ordenar por «Estat» sigue el camino, no el alfabeto). */
const ORDRE_ESTATS = ['borrador', 'emitido', 'entregado', 'confirmado', 'conciliado', 'anulado', 'rectificado']

/** El de quien la monta: no es ninguna columna, así que ninguna flecha sale activa al entrar. */
const ORDRE_DEFECTE: Ordre = { col: 'defecte', dir: 'asc' }
const COLS: readonly ColOrdre<FilaAlbara>[] = [
  { col: 'numero', tipus: 'text', valor: (f) => f.numero_completo },
  { col: 'producte', tipus: 'text', valor: (f) => f.producto },
  { col: 'kg', tipus: 'nombre', valor: kilosDe },
  { col: 'estat', tipus: 'nombre', primer: 'asc', valor: (f) => ORDRE_ESTATS.indexOf(f.estado) },
  { col: 'data', tipus: 'data', valor: (f) => f.emitido_at },
]

/**
 * Tabla de albaranes de una organización. La comparten los dos paneles: al productor le
 * enseña los REC (lo que se le recogió) y al receptor los ENT (lo que se le entregó), y en
 * ninguno de los dos casos hay una sola columna de dinero — `albaran_lineas` no la tiene, a
 * propósito: un albarán con un precio convierte una donación en una venta a ojos de quien
 * lo lea.
 */
export default function TaulaAlbarans({
  files, docs, descarregador, signatures, onSignatura, perspectiva = 'usuari',
}: {
  // Solo lo que se pinta: el panel del receptor no pide a la bandeja las columnas que
  // nombran a la productora (D3), y no tiene por qué para usar esta tabla.
  files: FilaAlbara[]
  docs: Pick<Documento, 'id' | 'objeto_id' | 'objeto_tipo' | 'numero_completo' | 'estado' | 'vigente'>[]
  descarregador: ReturnType<typeof useDescarregaDocument>
  /** El estado de firma del PDF vigente de cada albarán, por id de documento (05-11-2026). */
  signatures?: Record<string, SignaturaFila>
  onSignatura?: () => void
  /** El equipo (ficha de la entidad) lee el mismo estado al revés: «espera a l'entitat». */
  perspectiva?: 'usuari' | 'equip'
}) {
  const { t } = useT()
  const idSelector = useId()
  const ord = useOrdreTaula({ cols: COLS, perDefecte: ORDRE_DEFECTE })
  const ordenades = useMemo(() => ordenaFiles(files, COLS, ord.ordre), [files, ord.ordre])
  const perAlbara = useMemo(() => {
    const mapa: Record<string, string> = {}
    for (const d of docs) {
      if (d.objeto_tipo === 'albaran' && d.vigente) mapa[d.objeto_id] = d.id
    }
    return mapa
  }, [docs])

  // El criterio de las tablas (03-11-2026, AGENTS.md §2): cabe sin scroll horizontal. En
  // móvil quedan el número (con el producto, los kilos y la fecha debajo), el estado y las
  // acciones en icono, apiladas; los kilos salen desde `sm`, la fecha desde `md` y el
  // producto desde `lg`.
  return (
    <div className="min-w-0 space-y-2">
      {files.length > 1 && (
        <SelectorOrdre id={idSelector} className="w-full sm:w-72 lg:hidden" ordre={ord.ordre} onCanvi={ord.posa}
          perDefecte={ORDRE_DEFECTE} data-testid="alb-ordre-selector" cols={[
            { col: 'numero', etiqueta: t('alb.c_number') },
            { col: 'producte', etiqueta: t('alb.c_product') },
            { col: 'kg', etiqueta: t('alb.c_kg') },
            { col: 'estat', etiqueta: t('alb.c_status') },
            { col: 'data', etiqueta: t('doc.c_date') },
          ]} />
      )}
      <Table>
        <TableHeader>
          <TableRow>
            <CapOrdenable col="numero" ordre={ord.ordre} onAlterna={ord.alterna}>{t('alb.c_number')}</CapOrdenable>
            <CapOrdenable col="producte" ordre={ord.ordre} onAlterna={ord.alterna} className="hidden lg:table-cell">
              {t('alb.c_product')}
            </CapOrdenable>
            <CapOrdenable col="kg" ordre={ord.ordre} onAlterna={ord.alterna} className="hidden w-24 sm:table-cell">
              {t('alb.c_kg')}
            </CapOrdenable>
            <CapOrdenable col="estat" ordre={ord.ordre} onAlterna={ord.alterna} className="w-24 sm:w-32">
              {t('alb.c_status')}
            </CapOrdenable>
            <CapOrdenable col="data" ordre={ord.ordre} onAlterna={ord.alterna} className="hidden w-28 md:table-cell">
              {t('doc.c_date')}
            </CapOrdenable>
            <TableHead className="w-15 md:w-24"><span className="sr-only md:not-sr-only">{t('doc.c_actions')}</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {ordenades.map((f) => {
            const docId = perAlbara[f.id]
            const kilos = kg(kilosDe(f))
            return (
              // El detalle de un albarán, para quien no es del equipo, es su PDF: la fila lo
              // abre igual que «Veure el PDF». Sin PDF no hay nada que abrir.
              <FilaClicable key={f.id} onObre={docId ? () => void descarregador.mostra(docId) : undefined}>
                <TableCell>
                  <TitolFila onObre={docId ? () => void descarregador.mostra(docId) : undefined}
                    className="tabular-nums sm:whitespace-nowrap">
                    {f.numero_completo ?? t('alb.no_number')}
                  </TitolFila>
                  <span className="block text-xs text-muted-foreground lg:hidden">{f.producto ?? '—'}</span>
                  <span className="block text-xs text-muted-foreground tabular-nums md:hidden">
                    <span className="sm:hidden">{kilos} kg · </span>{dataCurta(f.emitido_at)}
                  </span>
                </TableCell>
                <TableCell className="hidden text-muted-foreground lg:table-cell">{f.producto ?? '—'}</TableCell>
                <TableCell className="hidden text-center tabular-nums whitespace-nowrap sm:table-cell">
                  {kilos}
                </TableCell>
                <TableCell className="text-center">
                  <div className="flex flex-col items-center gap-1">
                    <Badge className={`${estilEstatAlbara(f.estado)} max-w-full whitespace-normal`}>{t(`alb.st_${f.estado}`)}</Badge>
                    {docId && <BadgeSignatura estat={signatures?.[docId]?.estat} perspectiva={perspectiva} />}
                  </div>
                </TableCell>
                <TableCell className="hidden text-center whitespace-nowrap tabular-nums text-muted-foreground md:table-cell">
                  {dataCurta(f.emitido_at)}
                </TableCell>
                <TableCell>
                  {/* «Veure» delante de «Descarrega»: repasar un albarán es lo que se hace
                      a diario, guardarlo es la excepción. Sin PDF no hay ninguno de los dos. */}
                  {docId
                    ? (
                      <div className="flex flex-col items-center justify-center gap-1 md:flex-row">
                        <BotoIcona
                          icona={FileText}
                          etiqueta={t('alb.a_view_pdf')}
                          disabled={descarregador.ocupat === docId}
                          onClick={() => void descarregador.mostra(docId)}
                        />
                        <BotoIcona
                          icona={descarregador.generant === docId ? Loader2 : Download}
                          etiqueta={t('alb.a_download_pdf')}
                          className={descarregador.generant === docId ? '[&_svg]:animate-spin' : undefined}
                          disabled={descarregador.ocupat === docId}
                          motiu={descarregador.generant === docId ? t('doc.generating') : undefined}
                          onClick={() => void descarregador.descarrega(docId)}
                        />
                        <AccionsSignatura sig={signatures?.[docId]} variant="icones" ambBadge={false}
                          onCanvi={onSignatura} />
                      </div>
                    )
                    : <p className="text-center text-xs text-muted-foreground">{t('mydoc.no_pdf')}</p>}
                </TableCell>
              </FilaClicable>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}

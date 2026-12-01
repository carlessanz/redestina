// Una lista simple de documentos emitidos: número, tipo, estado, fecha y descarga.
//
// La usan las secciones del panel externo que no necesitan nada más que eso —el plan de
// prevención y los certificados a demanda—, donde el documento ES la fila: no hay un objeto
// de dominio que enseñar al lado, como sí lo hay en albaranes o convenios.
//
// `extra` existe para el único caso que sí tiene algo que añadir: un certificado a demanda
// cubre un periodo concreto, y sin esa línea dos certificados del mismo año serían
// indistinguibles.
//
// La tabla ordena por columna (01-12-2026, `CapOrdenable`; «Ordena» en móvil). El orden de
// entrada es el que trae la pantalla (`LlistaPlans` pone el plan vigente primero). Sin panel de
// filtros: son pocas filas.

import { useMemo, type ReactNode } from 'react'
import { Download, FileText, Loader2 } from 'lucide-react'
import { useT } from '../../lib/i18n'
import BotoIcona from '../BotoIcona'
import { FilaClicable, TitolFila } from '../FilaClicable'
import BadgeSignatura from '../BadgeSignatura'
import AccionsSignatura, { type SignaturaFila } from '../AccionsSignatura'
import { useDescarregaDocument } from '../../hooks/useDescarregaDocument'
import { etiquetaTipusDocument } from '../../lib/documentsPanell'
import { dataCurta } from '../../lib/albarans'
import { ordenaFiles, type ColOrdre, type Ordre } from '../../lib/ordreTaula'
import { useOrdreTaula } from '../../hooks/useOrdreTaula'
import CapOrdenable from '../taula/CapOrdenable'
import SelectorOrdre from '../taula/SelectorOrdre'
import type { Documento, DocumentoEstado } from '../../types'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'

export type DocFila = Pick<
  Documento,
  'id' | 'objeto_id' | 'objeto_tipo' | 'tipo' | 'numero_completo' | 'estado' | 'vigente' | 'ejercicio' | 'emitido_at'
>

/**
 * Esta lista solo la montan los paneles EXTERNOS, y ahí «Error» o «Pendent de PDF» no
 * dicen nada útil a quien mira: el documento existe, su PDF se está preparando o el
 * equipo lo está reintentando (el job reencola los fallidos, §4). Las dos cosas se dicen
 * igual, «En preparació», en ámbar. La bandeja del equipo conserva los estados finos.
 */
const CLAU_ESTAT: Record<DocumentoEstado, string> = {
  emitido: 'doc.st_emitido',
  pendiente_fichero: 'doc.st_preparant',
  error: 'doc.st_preparant',
}

const ESTIL_ESTAT: Record<DocumentoEstado, string> = {
  emitido: 'bg-exito-fondo text-exito',
  pendiente_fichero: 'bg-aviso-fondo text-aviso',
  error: 'bg-aviso-fondo text-aviso',
}

/** El orden de entrada: el que trae la pantalla (ninguna columna lo enseña). */
const ORDRE_DEFECTE: Ordre = { col: 'defecte', dir: 'asc' }

const COLS: ColOrdre<DocFila>[] = [
  { col: 'numero', tipus: 'text', valor: (d) => d.numero_completo },
  { col: 'tipus', tipus: 'text', valor: (d) => d.tipo },
  { col: 'estat', tipus: 'text', valor: (d) => d.estado },
  { col: 'data', tipus: 'data', valor: (d) => d.emitido_at },
]

export default function LlistaDocuments({
  files, descarregador, titolKey, buitKey, descKey, extra, substituit, accio, signatures, onSignatura,
}: {
  files: DocFila[]
  descarregador: ReturnType<typeof useDescarregaDocument>
  titolKey: string
  buitKey: string
  /** Una frase bajo el título que diga PARA QUÉ sirve la sección, si no es obvio. */
  descKey?: string
  extra?: (d: DocFila) => ReactNode
  /** Un documento que sigue vigente como PDF pero cuyo objeto ya se sustituyó (un plan de
      prevención reemplazado por otro): sin esto salía «Emès» igual que el bueno. */
  substituit?: (d: DocFila) => boolean
  /** Un enlace junto al título: a la pantalla donde ese documento se trabaja. */
  accio?: ReactNode
  /**
   * El estado de firma de cada documento, por id (circuito de firma, 05-11-2026). Con él, la
   * fila dice si falta su firma y ofrece «Signa» / «Puja'l signat».
   */
  signatures?: Record<string, SignaturaFila>
  /** Tras firmar o subir: la pantalla relee documentos y firmas. */
  onSignatura?: () => void
}) {
  const { t } = useT()
  const ot = useOrdreTaula({ cols: COLS, perDefecte: ORDRE_DEFECTE })
  const ordenades = useMemo(() => ordenaFiles(files, COLS, ot.ordre), [files, ot.ordre])

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <CardTitle className="text-base">{t(titolKey)}</CardTitle>
          {accio}
        </div>
        {descKey && <p className="mt-1 text-sm text-muted-foreground">{t(descKey)}</p>}
      </CardHeader>
      <CardContent>
        {files.length === 0
          ? <p className="text-sm text-muted-foreground">{t(buitKey)}</p>
          : (
            // Criterio de las tablas (03-11-2026, AGENTS.md §2): a 360 px quedan número,
            // estado y acciones; el tipo (con su `extra`) y la fecha van bajo el número hasta
            // que tienen columna —la fecha desde `md`, el tipo desde `lg`—.
            <>
            {files.length > 1 && (
              <SelectorOrdre id={`ordre-${titolKey.replace(/\W/g, '-')}`} className="mb-2 w-full md:hidden" ordre={ot.ordre}
                onCanvi={ot.posa} perDefecte={ORDRE_DEFECTE}
                cols={[
                  { col: 'numero', etiqueta: t('alb.c_number') },
                  { col: 'estat', etiqueta: t('alb.c_status') },
                  { col: 'data', etiqueta: t('doc.c_date') },
                  { col: 'tipus', etiqueta: t('doc.c_type') },
                ]} />
            )}
            <Table>
              <TableHeader>
                <TableRow>
                  <CapOrdenable col="numero" ordre={ot.ordre} onAlterna={ot.alterna}>{t('alb.c_number')}</CapOrdenable>
                  <CapOrdenable col="tipus" ordre={ot.ordre} onAlterna={ot.alterna} className="hidden lg:table-cell">{t('doc.c_type')}</CapOrdenable>
                  <CapOrdenable col="estat" ordre={ot.ordre} onAlterna={ot.alterna}>{t('alb.c_status')}</CapOrdenable>
                  <CapOrdenable col="data" ordre={ot.ordre} onAlterna={ot.alterna} className="hidden md:table-cell">{t('doc.c_date')}</CapOrdenable>
                  <TableHead className="w-15 md:w-22">
                    <span className="sr-only md:not-sr-only">{t('doc.c_actions')}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ordenades.map((d) => {
                  const gris = descarregador.ocupat === d.id || d.estado === 'error'
                  // Clicar la fila es «Veure el PDF» (§2, «Tablas»); con el PDF en error, nada.
                  const obre = d.estado === 'error' ? undefined : () => void descarregador.mostra(d.id)
                  return (
                    <FilaClicable key={d.id} onObre={obre}>
                      <TableCell>
                        <TitolFila onObre={obre} className="whitespace-nowrap tabular-nums">{d.numero_completo}</TitolFila>
                        {/* El tipo se esconde en `lg` y la fecha en `md`: por eso el «·» va
                            delante de la fecha y nunca queda colgando. */}
                        <span className="block text-xs text-muted-foreground lg:hidden">
                          {t(etiquetaTipusDocument(d.tipo))}
                          <span className="md:hidden"> · {dataCurta(d.emitido_at)}</span>
                        </span>
                        {extra && <div className="text-muted-foreground lg:hidden">{extra(d)}</div>}
                      </TableCell>
                      <TableCell className="hidden text-muted-foreground lg:table-cell">
                        <div>{t(etiquetaTipusDocument(d.tipo))}</div>
                        {extra?.(d)}
                      </TableCell>
                      <TableCell className="text-center">
                        <div className="flex flex-col items-center gap-1">
                          {substituit?.(d)
                            ? <Badge className="whitespace-normal bg-secondary text-secondary-foreground">{t('tan.ds_substituit')}</Badge>
                            : <Badge className={`whitespace-normal ${ESTIL_ESTAT[d.estado]}`}>{t(CLAU_ESTAT[d.estado])}</Badge>}
                          <BadgeSignatura estat={signatures?.[d.id]?.estat} perspectiva="usuari" />
                        </div>
                      </TableCell>
                      <TableCell className="hidden text-center whitespace-nowrap text-muted-foreground md:table-cell">
                        {dataCurta(d.emitido_at)}
                      </TableCell>
                      <TableCell>
                        {/* «Veure el PDF» va primero: mirar el documento es lo frecuente y
                            guardarlo la excepción. Se apagan los dos a la vez, porque los
                            dos piden la misma URL firmada. */}
                        <div className="flex flex-col items-center justify-center gap-1 md:flex-row">
                          <BotoIcona
                            icona={FileText}
                            etiqueta={t('doc.a_view_pdf')}
                            disabled={gris}
                            onClick={() => void descarregador.mostra(d.id)}
                          />
                          <BotoIcona
                            icona={descarregador.generant === d.id ? Loader2 : Download}
                            etiqueta={t('doc.download')}
                            className={descarregador.generant === d.id ? '[&_svg]:animate-spin' : undefined}
                            disabled={gris}
                            onClick={() => void descarregador.descarrega(d.id)}
                          />
                          <AccionsSignatura sig={signatures?.[d.id]} variant="icones" ambBadge={false}
                            onCanvi={onSignatura} />
                        </div>
                      </TableCell>
                    </FilaClicable>
                  )
                })}
              </TableBody>
            </Table>
            </>
          )}
      </CardContent>
    </Card>
  )
}

// La tabla de «Envasos pendents de retorn» (fase 3 de diciembre, 30-11-2026): una fila por entrega
// con envases de vuelta (`envasos_seguiment()`), en el orden del servidor: por defecto lo pendiente
// primero; con la flecha de una cabecera (`CapOrdenable`, 01-12-2026), por esa columna (`p_ordre`).
// Las columnas que no caben se ordenan con el `SelectorOrdre` de la pantalla.
//
// El criterio de las tablas (AGENTS.md §2): sin scroll horizontal. Cuántas columnas caben lo decide
// el ANCHO MEDIDO del contenedor (`nivell`, `nivellColumnesEnvasos`), no la ventana: el menú
// lateral y el panel de filtros se comen un ancho que la ventana no ve.
//   · nivel 0: el producto (con el ofertante, la entidad, la fecha, el retorno previsto y el
//     propietario debajo), los pendientes y el estado;
//   · nivel 1: + la entidad y las acciones;
//   · nivel 2: + el ofertante, la fecha de recogida y el retorno previsto;
//   · nivel 3: + los lliurats, los retornats y el propietario.
// La fila entera abre el detalle con los movimientos (`FilaClicable` + `TitolFila` en el producto,
// que da el teclado); los iconos de «Registrar retorn» y «Corregir envasos» abren el mismo detalle
// con su formulario.

import { PackageCheck, Pencil } from 'lucide-react'
import { useT } from '../../lib/i18n'
import { nombre } from '../../lib/format'
import { textDia } from '../../lib/sortides'
import { classeEstatEnvasos, clauEstatEnvasos, clauPropietari } from '../../lib/envasos'
import { nombreColumnesEnvasos, type NivellColumnesEnvasos } from '../../lib/envasosLlistat'
import type { EnvasosSeguimentFila } from '../../types'
import type { Ordre } from '../../lib/ordreTaula'
import { FilaClicable, TitolFila } from '../FilaClicable'
import BotoIcona from '../BotoIcona'
import CapOrdenable from '../taula/CapOrdenable'
import { Badge } from '@/components/ui/badge'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'

export type AccioEnvasos = 'retorn' | 'corregir'

interface Props {
  files: readonly EnvasosSeguimentFila[]
  /** Clave i18n del mensaje sin filas (sin filtros o con filtros). */
  buitKey: string
  /** Abre el detalle (y, con `accio`, su formulario). */
  onObre: (f: EnvasosSeguimentFila, accio?: AccioEnvasos) => void
  carregant?: boolean
  /** El orden de la tabla (en el servidor) y el clic en una cabecera. */
  ordre: Ordre
  onAlterna: (col: string) => void
  /** Cuántas columnas caben en el ancho medido (0-3). */
  nivell: NivellColumnesEnvasos
}

const n = (v: number | null) => (v == null ? '—' : nombre(v, 0))

export default function TaulaEnvasos({ files, buitKey, onObre, carregant, ordre, onAlterna, nivell }: Props) {
  const { t } = useT()
  // Las columnas que se pintan; la fila del mensaje vacío las ocupa todas (§2).
  const n1 = nivell >= 1
  const n2 = nivell >= 2
  const n3 = nivell >= 3
  const nCols = nombreColumnesEnvasos(nivell)
  return (
    <Table data-testid="env-taula" aria-busy={carregant || undefined} className={carregant ? 'opacity-60' : undefined}>
      <TableHeader>
        <TableRow>
          <CapOrdenable col="producte" ordre={ordre} onAlterna={onAlterna}>{t('env.c_producte')}</CapOrdenable>
          {n2 && <CapOrdenable col="ofertant" ordre={ordre} onAlterna={onAlterna}>{t('env.c_ofertant')}</CapOrdenable>}
          {n1 && <CapOrdenable col="entitat" ordre={ordre} onAlterna={onAlterna}>{t('env.c_entitat')}</CapOrdenable>}
          {n2 && <CapOrdenable col="data" ordre={ordre} onAlterna={onAlterna} className="w-24">{t('env.c_data')}</CapOrdenable>}
          {n3 && <CapOrdenable col="lliurats" ordre={ordre} onAlterna={onAlterna} alinea="dreta">{t('env.c_lliurats')}</CapOrdenable>}
          {n3 && <CapOrdenable col="retornats" ordre={ordre} onAlterna={onAlterna} alinea="dreta">{t('env.c_retornats')}</CapOrdenable>}
          <CapOrdenable col="pendents" ordre={ordre} onAlterna={onAlterna} alinea="dreta">{t('env.c_pendents')}</CapOrdenable>
          {n2 && <CapOrdenable col="previst" ordre={ordre} onAlterna={onAlterna} className="w-24">{t('env.c_previst')}</CapOrdenable>}
          {n3 && <CapOrdenable col="propietari" ordre={ordre} onAlterna={onAlterna}>{t('env.c_propietari')}</CapOrdenable>}
          <CapOrdenable col="estat" ordre={ordre} onAlterna={onAlterna}>{t('env.c_estat')}</CapOrdenable>
          {n1 && <TableHead className="w-20"><span className="sr-only">{t('env.c_accions')}</span></TableHead>}
        </TableRow>
      </TableHeader>
      <TableBody>
        {files.length === 0 ? (
          <TableRow>
            <TableCell colSpan={nCols} className="py-6 text-center text-sm whitespace-normal text-muted-foreground" data-testid="env-buit">
              {t(buitKey)}
            </TableCell>
          </TableRow>
        ) : files.map((f) => {
          const potRetornar = f.pendents != null && f.pendents > 0
          return (
            <FilaClicable key={f.canalizacion_id} onObre={() => onObre(f)} data-testid="env-fila"
              data-canalitzacio={f.canalizacion_id} data-estat={f.estat}>
              <TableCell className="align-top whitespace-normal">
                <TitolFila onObre={() => onObre(f)} className="wrap-anywhere">{f.producto ?? '—'}</TitolFila>
                {f.id_excedente && <span className="block text-xs text-muted-foreground tabular-nums">{f.id_excedente}</span>}
                {/* Lo que no tiene columna propia, debajo del producto. */}
                {!n2 && (
                  <span className="block text-xs wrap-anywhere text-muted-foreground">
                    {[f.ofertant_nom, textDia(f.data_recollida)].filter(Boolean).join(' · ')}
                  </span>
                )}
                {!n1 && <span className="block text-xs wrap-anywhere">{f.entitat_nom ?? '—'}</span>}
                {!n2 && f.envasos_retorn_previst && (
                  <span className={`block text-xs ${f.endarrerit ? 'text-aviso' : 'text-muted-foreground'}`}>
                    {t('env.previst_curt', { data: textDia(f.envasos_retorn_previst) })}
                  </span>
                )}
                {!n3 && f.propietari && (
                  <span className="block text-xs text-muted-foreground">{t(clauPropietari(f.propietari))}</span>
                )}
              </TableCell>
              {n2 && (
                <TableCell className="align-top whitespace-normal">
                  <span className="wrap-anywhere">{f.ofertant_nom ?? '—'}</span>
                </TableCell>
              )}
              {n1 && (
                <TableCell className="align-top whitespace-normal">
                  <span className="wrap-anywhere">{f.entitat_nom ?? '—'}</span>
                </TableCell>
              )}
              {n2 && <TableCell className="align-top whitespace-nowrap tabular-nums">{textDia(f.data_recollida)}</TableCell>}
              {n3 && <TableCell className="text-right align-top tabular-nums">{n(f.lliurats)}</TableCell>}
              {n3 && <TableCell className="text-right align-top tabular-nums">{n(f.retornats)}</TableCell>}
              <TableCell className="text-right align-top whitespace-nowrap tabular-nums" data-testid="env-pendents">
                <span className="font-medium">{n(f.pendents)}</span>
                {/* Sin la columna de lliurats, de cuántos. */}
                {!n3 && f.lliurats != null && (
                  <span className="block text-xs text-muted-foreground">{t('env.de_n', { n: n(f.lliurats) })}</span>
                )}
              </TableCell>
              {n2 && (
                <TableCell className={`align-top whitespace-nowrap tabular-nums ${f.endarrerit ? 'text-aviso' : ''}`}>
                  {textDia(f.envasos_retorn_previst)}
                </TableCell>
              )}
              {n3 && (
                <TableCell className="align-top whitespace-normal">
                  {f.propietari ? t(clauPropietari(f.propietari)) : '—'}
                </TableCell>
              )}
              <TableCell className="align-top">
                <Badge className={`${classeEstatEnvasos(f.estat, f.endarrerit)} max-w-full whitespace-normal`}
                  data-testid="env-estat" data-estat={f.estat}>
                  {t(clauEstatEnvasos(f.estat))}
                </Badge>
                {f.endarrerit && <span className="mt-1 block text-xs text-aviso">{t('env.endarrerit')}</span>}
              </TableCell>
              {n1 && (
                <TableCell className="align-top">
                  <div className="flex justify-end gap-1">
                    <BotoIcona icona={PackageCheck} etiqueta={t('env.registra_retorn')} data-testid="env-accio-retorn"
                      disabled={!potRetornar} motiu={t('env.res_per_retornar')}
                      onClick={() => onObre(f, 'retorn')} />
                    <BotoIcona icona={Pencil} etiqueta={t('env.corregeix')} data-testid="env-accio-corregir"
                      onClick={() => onObre(f, 'corregir')} />
                  </div>
                </TableCell>
              )}
            </FilaClicable>
          )
        })}
      </TableBody>
    </Table>
  )
}

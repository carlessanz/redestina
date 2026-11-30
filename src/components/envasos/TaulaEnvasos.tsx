// La tabla de «Envasos pendents de retorn» (fase 3 de diciembre, 30-11-2026): una fila por entrega
// con envases de vuelta (`envasos_seguiment()`), en el orden del servidor (lo pendiente primero).
//
// El criterio de las tablas (AGENTS.md §2): sin scroll horizontal. En móvil quedan tres columnas
// —el producto (con el ofertante, la entidad, la fecha y el propietario debajo), los pendientes y el
// estado—; la entidad y las acciones aparecen desde `md`; el ofertante, la fecha de recogida y el
// retorno previsto desde `lg`, y los lliurats, los retornats y el propietario desde `xl` (los puntos
// de corte miran la ventana y el menú lateral se come una parte). La fila entera abre el detalle con
// los movimientos (`FilaClicable` + `TitolFila` en el producto, que da el teclado); los iconos de
// «Registrar retorn» y «Corregir envasos» abren el mismo detalle con su formulario.

import { PackageCheck, Pencil } from 'lucide-react'
import { useT } from '../../lib/i18n'
import { nombre } from '../../lib/format'
import { textDia } from '../../lib/sortides'
import { classeEstatEnvasos, clauEstatEnvasos, clauPropietari } from '../../lib/envasos'
import type { EnvasosSeguimentFila } from '../../types'
import { usePuntTall } from '../../hooks/usePuntTall'
import { FilaClicable, TitolFila } from '../FilaClicable'
import BotoIcona from '../BotoIcona'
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
}

const n = (v: number | null) => (v == null ? '—' : nombre(v, 0))

export default function TaulaEnvasos({ files, buitKey, onObre, carregant }: Props) {
  const { t } = useT()
  // Las columnas VISIBLES: la fila del mensaje vacío las ocupa todas (§2, `usePuntTall`).
  const md = usePuntTall('md')
  const lg = usePuntTall('lg')
  const xl = usePuntTall('xl')
  const nCols = 3 + (md ? 2 : 0) + (lg ? 3 : 0) + (xl ? 3 : 0)
  return (
    <Table data-testid="env-taula" aria-busy={carregant || undefined} className={carregant ? 'opacity-60' : undefined}>
      <TableHeader>
        <TableRow>
          <TableHead>{t('env.c_producte')}</TableHead>
          <TableHead className="hidden lg:table-cell">{t('env.c_ofertant')}</TableHead>
          <TableHead className="hidden md:table-cell">{t('env.c_entitat')}</TableHead>
          <TableHead className="hidden w-24 lg:table-cell">{t('env.c_data')}</TableHead>
          <TableHead className="hidden text-right xl:table-cell">{t('env.c_lliurats')}</TableHead>
          <TableHead className="hidden text-right xl:table-cell">{t('env.c_retornats')}</TableHead>
          <TableHead className="text-right">{t('env.c_pendents')}</TableHead>
          <TableHead className="hidden w-24 lg:table-cell">{t('env.c_previst')}</TableHead>
          <TableHead className="hidden xl:table-cell">{t('env.c_propietari')}</TableHead>
          <TableHead>{t('env.c_estat')}</TableHead>
          <TableHead className="hidden w-20 md:table-cell"><span className="sr-only">{t('env.c_accions')}</span></TableHead>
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
                {/* Hasta `lg`, el ofertante y la fecha; hasta `md`, la entidad; hasta `xl`, el propietario. */}
                <span className="block text-xs wrap-anywhere text-muted-foreground lg:hidden">
                  {[f.ofertant_nom, textDia(f.data_recollida)].filter(Boolean).join(' · ')}
                </span>
                <span className="block text-xs wrap-anywhere md:hidden">{f.entitat_nom ?? '—'}</span>
                {f.envasos_retorn_previst && (
                  <span className={`block text-xs lg:hidden ${f.endarrerit ? 'text-aviso' : 'text-muted-foreground'}`}>
                    {t('env.previst_curt', { data: textDia(f.envasos_retorn_previst) })}
                  </span>
                )}
                {f.propietari && (
                  <span className="block text-xs text-muted-foreground xl:hidden">{t(clauPropietari(f.propietari))}</span>
                )}
              </TableCell>
              <TableCell className="hidden align-top whitespace-normal lg:table-cell">
                <span className="wrap-anywhere">{f.ofertant_nom ?? '—'}</span>
              </TableCell>
              <TableCell className="hidden align-top whitespace-normal md:table-cell">
                <span className="wrap-anywhere">{f.entitat_nom ?? '—'}</span>
              </TableCell>
              <TableCell className="hidden align-top whitespace-nowrap tabular-nums lg:table-cell">{textDia(f.data_recollida)}</TableCell>
              <TableCell className="hidden text-right align-top tabular-nums xl:table-cell">{n(f.lliurats)}</TableCell>
              <TableCell className="hidden text-right align-top tabular-nums xl:table-cell">{n(f.retornats)}</TableCell>
              <TableCell className="text-right align-top whitespace-nowrap tabular-nums" data-testid="env-pendents">
                <span className="font-medium">{n(f.pendents)}</span>
                {/* Hasta `xl`, de cuántos. */}
                {f.lliurats != null && (
                  <span className="block text-xs text-muted-foreground xl:hidden">{t('env.de_n', { n: n(f.lliurats) })}</span>
                )}
              </TableCell>
              <TableCell className={`hidden align-top whitespace-nowrap tabular-nums lg:table-cell ${f.endarrerit ? 'text-aviso' : ''}`}>
                {textDia(f.envasos_retorn_previst)}
              </TableCell>
              <TableCell className="hidden align-top whitespace-normal xl:table-cell">
                {f.propietari ? t(clauPropietari(f.propietari)) : '—'}
              </TableCell>
              <TableCell className="align-top">
                <Badge className={`${classeEstatEnvasos(f.estat, f.endarrerit)} max-w-full whitespace-normal`}
                  data-testid="env-estat" data-estat={f.estat}>
                  {t(clauEstatEnvasos(f.estat))}
                </Badge>
                {f.endarrerit && <span className="mt-1 block text-xs text-aviso">{t('env.endarrerit')}</span>}
              </TableCell>
              <TableCell className="hidden align-top md:table-cell">
                <div className="flex justify-end gap-1">
                  <BotoIcona icona={PackageCheck} etiqueta={t('env.registra_retorn')} data-testid="env-accio-retorn"
                    disabled={!potRetornar} motiu={t('env.res_per_retornar')}
                    onClick={() => onObre(f, 'retorn')} />
                  <BotoIcona icona={Pencil} etiqueta={t('env.corregeix')} data-testid="env-accio-corregir"
                    onClick={() => onObre(f, 'corregir')} />
                </div>
              </TableCell>
            </FilaClicable>
          )
        })}
      </TableBody>
    </Table>
  )
}

// Un PRODUCTO de «Registrar operació realitzada» (proceso 3.7; varios productos: feedback Dani &
// Sebas 3.6, fase 6 de diciembre): producto, variedad y kg recogidos, las entidades que lo
// recibieron (kg, precio si es venta, cajas) y el destino final del sobrante.
//
// Con UN producto, el diálogo lo pinta tal cual (sin marco ni cabecera: es el formulario de
// siempre). Con varios, cada uno es una tarjeta que se pliega y, plegada, enseña su resumen
// («Carbassa · 120 kg · 2 entitats») y su error, si lo tiene.
//
// Los `id` del primer producto son los de siempre (`opr-producte`, `opr-kg`, `opr-ent-0`…: los
// usan las pruebas); los de los siguientes llevan su número (`opr-p2-producte`, `opr-p2-ent-0`…).

import { ChevronDown, Plus, Trash2 } from 'lucide-react'
import { useT } from '../../lib/i18n'
import { nombre } from '../../lib/format'
import type { DestiCataleg } from '../../lib/ofertes'
import {
  FILA_DESTI_BUIDA, FILA_DESTINATARI_BUIDA, resumKg, resumProducte,
} from '../../lib/operacioRealitzada'
import type { FilaDestiOperacio, FilaDestinatari, ProducteOperacio } from '../../lib/operacioRealitzada'
import { cn } from '../../lib/utils'
import CercadorOpcions from '../CercadorOpcions'
import type { OpcioCercador } from '../CercadorOpcions'
import SelectorEntitat from '../SelectorEntitat'
import Desplegable from '../Desplegable'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

/** La etiqueta de un campo (DESIGN.md «Formulario»), y «(opcional)» al lado, en gris. */
export const ETIQUETA = 'mb-1.5 block leading-snug'
export const OPCIONAL = 'ml-1 font-normal text-muted-foreground'

/** El `id` de un campo del producto `idx` (0-based): el primero conserva los de siempre. */
export function idCamp(idx: number, nom: string): string {
  return idx === 0 ? `opr-${nom}` : `opr-p${idx + 1}-${nom}`
}

/** Una fila de entidad destinataria: entidad, kg, precio (venta) y cajas. */
export function FilaEntitat({
  base, i, fila, opcions, venda, onCanvia, onTreu,
}: {
  /** Prefijo de los `id` (`opr-ent`, `opr-p2-ent`…). */
  base: string
  i: number
  fila: FilaDestinatari
  opcions: readonly OpcioCercador[]
  venda: boolean
  onCanvia: (camp: keyof FilaDestinatari, v: string) => void
  onTreu: () => void
}) {
  const { t } = useT()
  return (
    <div data-testid="opr-destinatari"
      className={cn('grid grid-cols-1 gap-2 rounded-md border p-3 sm:items-end',
        venda ? 'sm:grid-cols-[3fr_1fr_1fr_1fr_auto]' : 'sm:grid-cols-[3fr_1fr_1fr_auto]')}>
      <div className="min-w-0">
        <Label htmlFor={`${base}-${i}`} className={ETIQUETA}>{t('opr.f_entitat')}</Label>
        {/* Sin el municipio debajo: descuadraba la fila (el buscador ya lo enseña al elegir). */}
        <SelectorEntitat id={`${base}-${i}`} valor={fila.entitat} opcions={opcions} detallSota={false}
          placeholder={t('sel.entitat')} onChange={(v) => onCanvia('entitat', v)} />
      </div>
      <div className="min-w-0">
        <Label htmlFor={`${base}-kg-${i}`} className={ETIQUETA}>{t('desti.f_kg')}</Label>
        <Input id={`${base}-kg-${i}`} inputMode="decimal" value={fila.kg} className="h-11 md:h-8"
          onChange={(e) => onCanvia('kg', e.target.value)} />
      </div>
      {venda && (
        <div className="min-w-0">
          <Label htmlFor={`${base}-preu-${i}`} className={ETIQUETA}>{t('asg.preu_acordat')}</Label>
          <Input id={`${base}-preu-${i}`} inputMode="decimal" value={fila.preu} className="h-11 md:h-8"
            onChange={(e) => onCanvia('preu', e.target.value)} />
        </div>
      )}
      <div className="min-w-0">
        <Label htmlFor={`${base}-caixes-${i}`} className={ETIQUETA}>{t('canalz.interes_caixes')}</Label>
        <Input id={`${base}-caixes-${i}`} inputMode="numeric" value={fila.caixes} className="h-11 md:h-8"
          onChange={(e) => onCanvia('caixes', e.target.value)} />
      </div>
      <Button variant="ghost" size="icon" type="button" className="size-11 justify-self-end md:size-8"
        aria-label={t('opr.treu_entitat')} onClick={onTreu}>
        <Trash2 className="size-4" />
      </Button>
    </div>
  )
}

/** Una fila de destino final del sobrante: destino, kg y a quién. */
export function FilaDesti({
  base, i, fila, cataleg, onCanvia, onTreu,
}: {
  /** Prefijo de los `id` (`opr-desti`, `opr-p2-desti`…). */
  base: string
  i: number
  fila: FilaDestiOperacio
  cataleg: readonly DestiCataleg[]
  onCanvia: (camp: keyof FilaDestiOperacio, v: string) => void
  onTreu: () => void
}) {
  const { t, lang } = useT()
  return (
    <div data-testid="opr-desti"
      className="grid grid-cols-1 gap-2 rounded-md border p-3 sm:grid-cols-[2fr_1fr_2fr_auto] sm:items-end">
      <div className="min-w-0">
        <Label htmlFor={`${base}-${i}`} className={ETIQUETA}>{t('desti.f_desti')}</Label>
        <Desplegable id={`${base}-${i}`} value={fila.desti} buit={t('desti.tria')}
          opcions={cataleg.map((c) => ({ valor: c.codi, text: lang === 'es' ? c.nom_es : c.nom_ca }))}
          onChange={(v) => onCanvia('desti', v)} />
      </div>
      <div className="min-w-0">
        <Label htmlFor={`${base}-kg-${i}`} className={ETIQUETA}>{t('desti.f_kg')}</Label>
        <Input id={`${base}-kg-${i}`} inputMode="decimal" value={fila.kg} className="h-11 md:h-8"
          onChange={(e) => onCanvia('kg', e.target.value)} />
      </div>
      <div className="min-w-0">
        <Label htmlFor={`${base}-rec-${i}`} className={ETIQUETA}>{t('desti.f_receptor')}</Label>
        <Input id={`${base}-rec-${i}`} value={fila.receptor} maxLength={200} className="h-11 md:h-8"
          placeholder={t('desti.f_receptor_ph')} onChange={(e) => onCanvia('receptor', e.target.value)} />
      </div>
      <Button variant="ghost" size="icon" type="button" className="size-11 justify-self-end md:size-8"
        aria-label={t('desti.treu')} onClick={onTreu}>
        <Trash2 className="size-4" />
      </Button>
    </div>
  )
}

/** Los kg que quedan de un producto, en una frase y con su color. */
export function textQueden(t: (k: string, p?: Record<string, string | number>) => string, queden: number): string {
  return queden > 0
    ? t('opr.queden', { kg: nombre(queden, 2) })
    : queden < 0
      ? t('opr.sobren', { kg: nombre(-queden, 2) })
      : t('opr.quadra')
}

export function colorQueden(queden: number): string {
  return queden === 0 ? 'text-exito' : queden < 0 ? 'text-error' : 'text-aviso'
}

interface Props {
  /** Posición (0-based). */
  idx: number
  /** ¿Hay más de un producto? Entonces es una tarjeta con cabecera, plegable y con «Treu». */
  multi: boolean
  producte: ProducteOperacio
  plegat: boolean
  onPlega: () => void
  /** Recibe una función: el estado se actualiza sobre el último valor. */
  onCanvia: (fn: (p: ProducteOperacio) => ProducteOperacio) => void
  onTreu: () => void
  opcionsProducte: readonly OpcioCercador[]
  /** Sin el catálogo de la productora no se puede elegir el producto. */
  catalegCarregat: boolean
  teProductor: boolean
  opcionsEntitat: readonly OpcioCercador[]
  venda: boolean
  destinsCat: readonly DestiCataleg[]
  intentat: boolean
  /** El error de ESTE producto (ya traducido), del cliente o de la base. */
  error: string | null
  kgInvalid: boolean
}

export default function TargetaProducteOperacio({
  idx, multi, producte: p, plegat, onPlega, onCanvia, onTreu, opcionsProducte, catalegCarregat,
  teProductor, opcionsEntitat, venda, destinsCat, intentat, error, kgInvalid,
}: Props) {
  const { t } = useT()
  const num = idx + 1
  const cos = `${idCamp(idx, 'cos')}`
  const resum = resumProducte(p)
  const queden = resumKg(p).queden
  const textResum = resum.producte
    ? t('opm.resum', { producte: resum.producte, kg: nombre(resum.kg, 2), n: resum.entitats })
    : t('opm.sense_producte')

  const canviaDestinatari = (i: number, camp: keyof FilaDestinatari, v: string) =>
    onCanvia((x) => ({ ...x, destinataris: x.destinataris.map((d, j) => (j === i ? { ...d, [camp]: v } : d)) }))
  const canviaDesti = (i: number, camp: keyof FilaDestiOperacio, v: string) =>
    onCanvia((x) => ({ ...x, destins: x.destins.map((d, j) => (j === i ? { ...d, [camp]: v } : d)) }))

  return (
    <section data-testid="opm-producte" data-linia={num}
      className={cn('min-w-0 space-y-3', multi && 'rounded-lg border p-3 sm:p-4', multi && error && 'border-error')}>
      {multi && (
        <div className="flex items-start gap-2">
          <button type="button" data-testid="opm-plega" aria-expanded={!plegat} aria-controls={cos}
            className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-md text-left md:min-h-8"
            onClick={onPlega}>
            <ChevronDown className={cn('size-4 shrink-0 transition-transform', plegat && '-rotate-90')} />
            <span className="min-w-0">
              <span className="block font-titulos text-base font-semibold">{t('opm.producte_num', { num })}</span>
              {plegat && (
                <span data-testid="opm-resum" className="block break-words text-sm text-muted-foreground">{textResum}</span>
              )}
            </span>
          </button>
          <Button variant="ghost" size="icon" type="button" data-testid="opm-treu-producte"
            className="size-11 shrink-0 md:size-8" aria-label={t('opm.treu_producte', { num })} onClick={onTreu}>
            <Trash2 className="size-4" />
          </Button>
        </div>
      )}
      {multi && error && (
        <p role="alert" data-testid="opm-error-producte" className="break-words text-sm text-error">{error}</p>
      )}

      {!plegat && (
        <div id={cos} className="space-y-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="min-w-0 sm:col-span-2">
              <Label htmlFor={idCamp(idx, 'producte')} className={ETIQUETA}>{t('opr.f_producte')}</Label>
              <CercadorOpcions id={idCamp(idx, 'producte')} opcions={opcionsProducte}
                valor={p.producte || null} onChange={(v) => onCanvia((x) => ({ ...x, producte: v }))}
                placeholder={t(teProductor ? 'opr.f_producte_ph' : 'opr.tria_productor')}
                disabled={!catalegCarregat} invalid={intentat && teProductor && !p.producte} />
            </div>
            <div className="min-w-0">
              <Label htmlFor={idCamp(idx, 'varietat')} className={ETIQUETA}>
                {t('opr.f_varietat')}<span className={OPCIONAL}>{t('po.optional')}</span>
              </Label>
              <Input id={idCamp(idx, 'varietat')} value={p.varietat} maxLength={120} className="h-11 md:h-8"
                onChange={(e) => onCanvia((x) => ({ ...x, varietat: e.target.value }))} />
            </div>
            <div className="min-w-0">
              <Label htmlFor={idCamp(idx, 'kg')} className={ETIQUETA}>{t('opr.f_kg')}</Label>
              <Input id={idCamp(idx, 'kg')} inputMode="decimal" value={p.kg} className="h-11 md:h-8"
                aria-invalid={kgInvalid} onChange={(e) => onCanvia((x) => ({ ...x, kg: e.target.value }))} />
            </div>
          </div>

          {/* A qué entidades fue */}
          <div className="space-y-3">
            <h4 className="text-sm font-semibold">{t('opr.s_destinataris')}</h4>
            {p.destinataris.map((d, i) => (
              <FilaEntitat key={i} base={idCamp(idx, 'ent')} i={i} fila={d} opcions={opcionsEntitat} venda={venda}
                onCanvia={(camp, v) => canviaDestinatari(i, camp, v)}
                onTreu={() => onCanvia((x) => ({
                  ...x,
                  destinataris: x.destinataris.length > 1
                    ? x.destinataris.filter((_, j) => j !== i) : [{ ...FILA_DESTINATARI_BUIDA }],
                }))} />
            ))}
            <Button variant="outline" type="button" className="h-11 w-full whitespace-normal sm:w-auto md:h-8"
              onClick={() => onCanvia((x) => ({ ...x, destinataris: [...x.destinataris, { ...FILA_DESTINATARI_BUIDA }] }))}>
              <Plus className="size-4" /> {t('opr.afegeix_entitat')}
            </Button>
          </div>

          {/* Lo que sobró: destino final */}
          <div className="space-y-3">
            <h4 className="text-sm font-semibold">{t('opr.s_destins')}</h4>
            <p className="text-sm text-muted-foreground">{t('opr.destins_hint')}</p>
            {p.destins.map((d, i) => (
              <FilaDesti key={i} base={idCamp(idx, 'desti')} i={i} fila={d} cataleg={destinsCat}
                onCanvia={(camp, v) => canviaDesti(i, camp, v)}
                onTreu={() => onCanvia((x) => ({ ...x, destins: x.destins.filter((_, j) => j !== i) }))} />
            ))}
            <Button variant="outline" type="button" className="h-11 w-full whitespace-normal sm:w-auto md:h-8"
              onClick={() => onCanvia((x) => {
                // Se propone lo que queda, que es lo que suele ir a un destino.
                const q = resumKg(x).queden
                return { ...x, destins: [...x.destins, { ...FILA_DESTI_BUIDA, kg: q > 0 ? String(q).replace('.', ',') : '' }] }
              })}>
              <Plus className="size-4" /> {t('opr.afegeix_desti')}
            </Button>
          </div>

          {/* Con varios productos, cada uno dice lo que le queda (el pie da el total). */}
          {multi && resum.kg > 0 && (
            <p data-testid="opm-queden" className={cn('text-sm font-medium', colorQueden(queden))}>
              {textQueden(t, queden)}
            </p>
          )}
        </div>
      )}
    </section>
  )
}

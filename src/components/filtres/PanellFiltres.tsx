// El panel de filtros «tipo tienda online» (fase 5 del feedback Dani & Sebas, 4.3-4.4, 30-11-2026).
// Primera pantalla que lo usa: la pestaña de salidas de «Entrades i sortides».
//
// Una sección plegable por dimensión con sus opciones como casillas, cada una con su contador
// (salidas y, en gris, kilos), MULTISELECCIÓN combinable: dentro de una dimensión las opciones
// suman (o), entre dimensiones restringen (y). Los contadores los da la base contando cada
// dimensión con todos los demás filtros menos el suyo, así que marcar una comarca no pone a cero
// las otras. Arriba, el periodo (con periodos rápidos) y el buscador libre (con espera).
//
// Desde `lg` es una columna lateral que se puede plegar; por debajo, una hoja (`ui/sheet`) que se
// abre con «Filtres (n)» (`BotoFiltres`) y se cierra con «Mostra N resultats». Genérico: recibe las
// secciones ya traducidas; la pantalla decide de dónde salen y qué hacer al marcar.
//
// Los controles: `Casella`, `ui/input` y `Button` (§2bis: ningún control estilado a mano). En
// móvil, filas de 44 px y texto de 16 px en los campos (`ui/input` ya lo hace).

import { useEffect, useState } from 'react'
import { ChevronDown, Filter, PanelLeftClose, PanelLeftOpen, X } from 'lucide-react'
import { useT } from '../../lib/i18n'
import { kg as textKg, nombre } from '../../lib/format'
import { cn } from '../../lib/utils'
import { opcionsVisibles, LIMIT_OPCIONS_FACETA } from '../../lib/sortidesAnalisi'
import { Casella } from '../Casella'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import {
  Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle,
} from '@/components/ui/sheet'

/** Una opción de una faceta, ya traducida. `valor: null` = «sense valor». */
export interface OpcioFaceta {
  valor: string | null
  text: string
  n: number
  kg?: number
  seleccionat: boolean
}

export interface SeccioFacetaDef {
  /** La dimensión (`data-dim` de las opciones). */
  clau: string
  etiqueta: string
  opcions: OpcioFaceta[]
  /** Desplegada al entrar (las marcadas también lo están). */
  oberta?: boolean
}

export interface PeriodeFiltre {
  etiqueta: string
  desde: string
  hasta: string
  onCanvi: (desde: string, hasta: string) => void
  /** Periodos rápidos: «Aquest any», «Any passat»… */
  rapids?: { clau: string; text: string; actiu: boolean; onTria: () => void }[]
}

interface PropsContingut {
  id: string
  seccions: readonly SeccioFacetaDef[]
  onCommuta: (dim: string, valor: string | null) => void
  periode?: PeriodeFiltre
  cerca?: { valor: string; placeholder: string; onCanvi: (v: string) => void }
  /** Las facetas se están recargando: se atenúan sin desaparecer. */
  carregant?: boolean
}

interface Props extends PropsContingut {
  /** Desde `lg`: columna lateral; por debajo, hoja. Lo decide quien llama (`usePuntTall('lg')`). */
  lateral: boolean
  /** Columna desplegada (lateral) u hoja abierta (móvil). */
  obert: boolean
  onObert: (v: boolean) => void
  /** El texto del botón que cierra la hoja: «Mostra 23 sortides». */
  textResultats: string
}

/** Lo que el buscador espera antes de filtrar (como los demás buscadores de listados). */
const ESPERA_CERCA_MS = 300
const id = (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, '_')

/** El buscador libre: escribe al momento, filtra con espera. Si los filtros lo vacían (un chip), se vacía. */
function CampCerca({ idCamp, valor, placeholder, onCanvi }: { idCamp: string; valor: string; placeholder: string; onCanvi: (v: string) => void }) {
  const [text, setText] = useState(valor)
  const [ultim, setUltim] = useState(valor)
  if (valor !== ultim) { setUltim(valor); setText(valor) }
  useEffect(() => {
    if (text.trim() === valor.trim()) return
    const h = setTimeout(() => onCanvi(text), ESPERA_CERCA_MS)
    return () => clearTimeout(h)
  }, [text, valor, onCanvi])
  return (
    <Input id={idCamp} type="search" value={text} placeholder={placeholder} aria-label={placeholder}
      onChange={(e) => setText(e.target.value)} data-testid="pf-cerca" />
  )
}

/** Una dimensión: cabecera plegable, buscador si hay muchas opciones, casillas con contador. */
function SeccioFaceta({ idPanell, s, onCommuta, carregant }: {
  idPanell: string; s: SeccioFacetaDef; onCommuta: (dim: string, valor: string | null) => void; carregant?: boolean
}) {
  const { t } = useT()
  const marcades = s.opcions.filter((o) => o.seleccionat).length
  const [oberta, setOberta] = useState(!!s.oberta || marcades > 0)
  const [cerca, setCerca] = useState('')
  const [totes, setTotes] = useState(false)
  const ambCercador = s.opcions.length > LIMIT_OPCIONS_FACETA
  const { visibles, amagades } = opcionsVisibles(s.opcions, { cerca, totes })
  const idSeccio = `${idPanell}-${id(s.clau)}`

  return (
    <Collapsible open={oberta} onOpenChange={setOberta} className="border-b py-1 last:border-b-0"
      data-testid="pf-seccio" data-dim={s.clau}>
      <CollapsibleTrigger asChild>
        <button type="button"
          className="flex min-h-11 w-full items-center justify-between gap-2 rounded-md px-1 text-left text-sm font-medium hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:min-h-9">
          <span className="min-w-0 break-words">
            {s.etiqueta}
            {marcades > 0 && (
              <span className="ml-2 rounded-full bg-primary px-1.5 py-0.5 text-xs text-primary-foreground tabular-nums" data-testid="pf-marcades">
                {marcades}
              </span>
            )}
          </span>
          <ChevronDown className={cn('size-4 shrink-0 text-muted-foreground transition-transform', oberta && 'rotate-180')} aria-hidden />
        </button>
      </CollapsibleTrigger>
      <CollapsibleContent className={cn('space-y-1 pb-2', carregant && 'opacity-60')}>
        {ambCercador && (
          <Input type="search" value={cerca} onChange={(e) => setCerca(e.target.value)}
            placeholder={t('es2.cerca_opcio')} aria-label={t('es2.cerca_opcio_a', { dim: s.etiqueta })}
            className="my-1" data-testid="pf-cerca-opcio" />
        )}
        {visibles.length === 0 ? (
          <p className="px-1 py-2 text-xs text-muted-foreground">{t('es2.cap_opcio')}</p>
        ) : (
          <ul className="space-y-0.5">
            {visibles.map((o) => {
              const idOpcio = `${idSeccio}-${id(o.valor ?? 'sense')}`
              return (
                <li key={o.valor ?? '∅'}>
                  <label htmlFor={idOpcio} data-testid="pf-opcio" data-dim={s.clau} data-valor={o.valor ?? ''}
                    className={cn(
                      'flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-1 text-sm hover:bg-muted/50 md:min-h-8',
                      o.n === 0 && !o.seleccionat && 'opacity-60',
                    )}>
                    <Casella id={idOpcio} checked={o.seleccionat} onChange={() => onCommuta(s.clau, o.valor)} />
                    <span className={cn('min-w-0 flex-1 break-words', o.valor === null && 'italic text-muted-foreground')}>{o.text}</span>
                    <span className="shrink-0 text-right leading-tight tabular-nums">
                      <span className="block text-xs" data-testid="pf-n">{nombre(o.n, 0)}</span>
                      {o.kg !== undefined && <span className="block text-xs text-muted-foreground">{textKg(o.kg)} kg</span>}
                    </span>
                  </label>
                </li>
              )
            })}
          </ul>
        )}
        {!cerca && (amagades > 0 || totes) && (
          <Button type="button" variant="link" size="sm" className="h-auto min-h-11 px-1 whitespace-normal md:min-h-8"
            onClick={() => setTotes((x) => !x)} data-testid="pf-mes">
            {totes ? t('es2.mostra_menys') : t('es2.mostra_mes', { n: amagades })}
          </Button>
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}

/** El contenido del panel (el mismo en la columna y en la hoja). */
function ContingutPanell({ id: idPanell, seccions, onCommuta, periode, cerca, carregant }: PropsContingut) {
  const { t } = useT()
  return (
    <div className="space-y-3">
      {cerca && (
        <div className="space-y-1">
          <Label htmlFor={`${idPanell}-cerca`} className="text-xs font-normal text-muted-foreground">{t('es2.cerca')}</Label>
          <CampCerca idCamp={`${idPanell}-cerca`} valor={cerca.valor} placeholder={cerca.placeholder} onCanvi={cerca.onCanvi} />
        </div>
      )}
      {periode && (
        <fieldset className="space-y-2">
          <legend className="text-xs text-muted-foreground">{periode.etiqueta}</legend>
          <div className="grid grid-cols-2 gap-2">
            <div className="min-w-0 space-y-1">
              <Label htmlFor={`${idPanell}-des`} className="text-xs font-normal text-muted-foreground">{t('fl.des_de')}</Label>
              <Input id={`${idPanell}-des`} type="date" value={periode.desde}
                onChange={(e) => periode.onCanvi(e.target.value, periode.hasta)} data-testid="pf-desde" />
            </div>
            <div className="min-w-0 space-y-1">
              <Label htmlFor={`${idPanell}-fins`} className="text-xs font-normal text-muted-foreground">{t('fl.fins_a')}</Label>
              <Input id={`${idPanell}-fins`} type="date" value={periode.hasta}
                onChange={(e) => periode.onCanvi(periode.desde, e.target.value)} data-testid="pf-hasta" />
            </div>
          </div>
          {periode.rapids && periode.rapids.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {periode.rapids.map((r) => (
                <Button key={r.clau} type="button" size="sm" variant={r.actiu ? 'default' : 'outline'} aria-pressed={r.actiu}
                  className="h-auto min-h-11 whitespace-normal md:min-h-7" onClick={r.onTria} data-testid={`pf-rapid-${r.clau}`}>
                  {r.text}
                </Button>
              ))}
            </div>
          )}
        </fieldset>
      )}
      <div>
        {seccions.map((s) => (
          <SeccioFaceta key={s.clau} idPanell={idPanell} s={s} onCommuta={onCommuta} carregant={carregant} />
        ))}
      </div>
    </div>
  )
}

/** El botón que abre la hoja (móvil) o despliega la columna (desde `lg`). */
export function BotoFiltres({ n, lateral, obert, onClick }: { n: number; lateral: boolean; obert: boolean; onClick: () => void }) {
  const { t } = useT()
  const Icona = lateral ? (obert ? PanelLeftClose : PanelLeftOpen) : Filter
  return (
    <Button type="button" variant="outline" className="h-11 shrink-0 whitespace-nowrap md:h-8" onClick={onClick}
      aria-expanded={obert} data-testid="pf-boto">
      <Icona className="size-4" aria-hidden />
      {lateral && obert ? t('es2.plega_filtres') : n > 0 ? t('fl.btn_n', { n }) : t('fl.btn')}
    </Button>
  )
}

export default function PanellFiltres({ lateral, obert, onObert, textResultats, ...contingut }: Props) {
  const { t } = useT()
  if (lateral) {
    if (!obert) return null
    return (
      <aside className="w-64 shrink-0 self-start" aria-label={t('fl.btn')} data-testid="pf-panell">
        <ContingutPanell {...contingut} />
      </aside>
    )
  }
  return (
    <Sheet open={obert} onOpenChange={onObert}>
      <SheetContent side="left" className="w-full gap-0 sm:max-w-sm" data-testid="pf-panell">
        <SheetHeader className="border-b">
          <SheetTitle>{t('fl.btn')}</SheetTitle>
          <SheetDescription className="sr-only">{t('es2.panell_desc')}</SheetDescription>
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
          <ContingutPanell {...contingut} />
        </div>
        <SheetFooter className="border-t pb-[max(1rem,env(safe-area-inset-bottom))]">
          <Button type="button" className="h-11 w-full whitespace-normal" onClick={() => onObert(false)} data-testid="pf-veure">
            {textResultats}
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  )
}

/** Un chip de filtro activo con su ×. */
export interface XipFiltre { id: string; text: string; onTreu: () => void }

/** Los filtros activos como chips, con «Neteja-ho tot». */
export function XipsFiltres({ xips, onNeteja }: { xips: readonly XipFiltre[]; onNeteja: () => void }) {
  const { t } = useT()
  if (xips.length === 0) return null
  return (
    <ul className="flex min-w-0 flex-wrap items-center gap-1.5" aria-label={t('es2.filtres_actius')} data-testid="pf-xips">
      {xips.map((x) => (
        <li key={x.id} className="min-w-0 max-w-full">
          <span className="inline-flex max-w-full items-center gap-1 rounded-full border bg-secondary py-0.5 pr-0.5 pl-2.5 text-xs text-secondary-foreground"
            data-testid="pf-xip" data-id={x.id}>
            <span className="min-w-0 break-words">{x.text}</span>
            <button type="button" onClick={x.onTreu} aria-label={t('es2.treu_filtre', { filtre: x.text })}
              className="-my-2 inline-flex size-11 shrink-0 items-center justify-center rounded-full hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none md:my-0 md:size-6"
              data-testid="pf-xip-treu">
              <X className="size-3.5" aria-hidden />
            </button>
          </span>
        </li>
      ))}
      <li>
        <Button type="button" variant="ghost" size="sm" className="h-11 whitespace-normal text-muted-foreground md:h-7"
          onClick={onNeteja} data-testid="pf-neteja">
          <X className="size-4" aria-hidden /> {t('es2.neteja_tot')}
        </Button>
      </li>
    </ul>
  )
}

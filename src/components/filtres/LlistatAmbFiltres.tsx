// Un listado con el panel de filtros unificado (filtros unificados, 01-12-2026): el cableado que
// repetía la pestaña de salidas de «Entrades i sortides», para que cada pantalla solo declare lo
// suyo (definición, secciones, textos de los chips y la tabla).
//
//   ┌ barra: [buscador, siempre a la vista] [Filtres (n)] [eines: exportar, columnas, orden…] ┐
//   │ chips de lo activo + «Neteja-ho tot» · «Mostrant n de m»                               │
//   └ [panel lateral desde `lg`, plegado de entrada] [children: la tabla]                    ┘
//
// En `mode='auto'` el panel es columna desde `lg` (`usePuntTall('lg')`) y hoja por debajo; en
// `mode='fulla'`, siempre hoja (columnas estrechas como la de Missatgeria). Que esté desplegado se
// recuerda por pantalla (`usePanellFiltres`), y nace plegado.
//
// §2: un solo ancho (ningún `max-w` de página), controles de 16 px en móvil (`ui/input`) y 32 px
// en escritorio, botones `whitespace-nowrap shrink-0`, sin desbordes a 360 px.

import type { ReactNode } from 'react'
import { useT } from '../../lib/i18n'
import { ambCerca, cercaDe, type DefinicioFiltres, type XipDef } from '../../lib/filtresDef'
import type { PeriodeFiltre, SeccioFacetaDef } from '../../lib/facetes'
import type { FiltresMultiples } from '../../hooks/useFiltresMultiples'
import { usePanellFiltres } from '../../hooks/usePanellFiltres'
import { usePuntTall } from '../../hooks/usePuntTall'
import PanellFiltres, { BotoFiltres, CampCerca, XipsFiltres } from './PanellFiltres'

export interface PropsLlistatAmbFiltres {
  /** Prefijo de los ids del panel (`<id>-cerca`, `<id>-des`…). */
  id: string
  /** Dónde se recuerda si el panel está desplegado (por defecto, `id`). */
  clauPanell?: string
  /** El resultado de `useFiltresMultiples`. */
  fm: FiltresMultiples
  /** La definición (por defecto, la de `fm`). */
  def?: DefinicioFiltres
  /** Las secciones (`seccionsDe`). */
  seccions: readonly SeccioFacetaDef[]
  /** El texto de cada chip («Comarca: Garraf»; `partsXip` + `textXipDe`). */
  textXip: (x: XipDef) => string
  /** Los rangos de fechas del panel (`periodeDe`). */
  periodes?: readonly PeriodeFiltre[]
  /** El buscador (fuera del panel, siempre visible). Sin él (o con `def.cerca: false`), no hay buscador. */
  cerca?: { placeholder: string; testid?: string }
  /** Las filas que salen con los filtros (null = aún no se sabe: no se pinta el recuento). */
  n: number | null
  /** Las filas sin filtrar: «Mostrant n de m». Sin él: «N resultats». */
  total?: number | null
  /** El botón que cierra la hoja del móvil (por defecto, «Mostra N resultats»). */
  textResultats?: string
  carregantFacetes?: boolean
  /** A la derecha de la barra (exportar, columnas, orden). Van como hijos directos de la barra. */
  eines?: ReactNode
  mode?: 'auto' | 'fulla'
  /** El testid del recuento (por defecto, `pf-recompte`). */
  testidRecompte?: string
  children: ReactNode
}

export default function LlistatAmbFiltres({
  id, clauPanell, fm, def, seccions, textXip, periodes, cerca, n, total, textResultats, carregantFacetes, eines,
  mode = 'auto', testidRecompte = 'pf-recompte', children,
}: PropsLlistatAmbFiltres) {
  const { t } = useT()
  const definicio = def ?? fm.def
  const lg = usePuntTall('lg')
  const panell = usePanellFiltres(clauPanell ?? id)
  const lateral = mode === 'auto' && lg
  const obert = lateral ? panell.desplegat : panell.fullaOberta
  const xips = fm.xips
  const recompte = n === null
    ? null
    : total !== undefined && total !== null
      ? t('pf.recompte', { n, m: total })
      : t('pf.recompte_tot', { n })

  return (
    <div className="min-w-0 space-y-3">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        {cerca && ambCerca(definicio) && (
          <div className="w-full min-w-0 sm:w-64">
            <CampCerca idCamp={`${id}-cerca`} valor={cercaDe(fm.filtres)} placeholder={cerca.placeholder}
              onCanvi={fm.posaCerca} testid={cerca.testid} />
          </div>
        )}
        <BotoFiltres n={fm.actius} lateral={lateral} obert={obert}
          onClick={() => (lateral ? panell.setDesplegat(!panell.desplegat) : panell.setFullaOberta(true))} />
        {eines}
      </div>

      {(xips.length > 0 || recompte !== null) && (
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5">
          <XipsFiltres
            xips={xips.map((x) => ({ id: x.id, text: textXip(x), onTreu: () => fm.treuXip(x) }))}
            onNeteja={fm.neteja}
          />
          {recompte !== null && (
            <p className="text-xs text-muted-foreground tabular-nums" aria-live="polite" data-testid={testidRecompte}>{recompte}</p>
          )}
        </div>
      )}

      <div className="flex min-w-0 gap-4">
        <PanellFiltres
          id={id}
          lateral={lateral}
          obert={obert}
          onObert={lateral ? panell.setDesplegat : panell.setFullaOberta}
          textResultats={textResultats ?? t('pf.veure_resultats', { n: n ?? 0 })}
          seccions={seccions}
          carregant={carregantFacetes}
          onCommuta={fm.commuta}
          periodes={periodes}
        />
        <div className="min-w-0 flex-1 space-y-3">{children}</div>
      </div>
    </div>
  )
}

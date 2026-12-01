// «Espigolades» (fase 4 de diciembre, 30-11-2026; feedback Dani & Sebas 4.1-4.2): la pestaña de
// «Entrades i sortides» (`?pestanya=espigolades`) que sustituye el seguimiento de jornadas del ARA.
// Una fila por espigolada (oferta de tipo espigolada) con sus salidas desplegables.
//
//   · Totales arriba (de TODO lo filtrado): espigolades, kilos, participantes y cuántas no los
//     tienen todavía.
//   · Clicar la fila abre la ficha (`DialegEspigolada`, `?espigolada=<id>`); el chevron despliega
//     las salidas con sus albaranes.
//
// FILTROS UNIFICADOS (01-12-2026): el panel lateral de facetas (`components/filtres/LlistatAmbFiltres`,
// que nace PLEGADO) sustituye a la barra de desplegables. Dimensiones: proyecto, responsable,
// productor, comarca, estado de la oferta y participantes (`sense` · `amb`), más el periodo
// (sobre la fecha de la espigolada) con periodos rápidos y el buscador, siempre a la vista. Los
// contadores los da la base (`espigolades_facetes`); lo marcado se recuerda con la MISMA clave de
// antes (`equip-espigolades`, la versión 1 se migra al leer) y viaja en la URL con su prefijo
// (`?fg_projecte=…`), para no chocar con los filtros de «Sortides» (`f_`).
//
//   · Flechas en las cabeceras (orden en el SERVIDOR, `p_ordre`; `?fg_ordre=col.dir`); por
//     defecto, el de siempre (la más reciente arriba). Las columnas que se pintan dependen del
//     ANCHO de la zona de la tabla (`useAmpleElement`; con el panel abierto caben menos); si hay
//     alguna escondida, el desplegable «Ordena» ofrece todas.
//   · Exportar (`BotonsExporta`): Excel y PDF de TODO lo filtrado en el orden de la tabla, con el
//     aviso «S'exportaran N files…»; el Excel lleva además la hoja de las salidas
//     (`lib/espigoladesExport.ts`).
//
// Datos: `espigolades_llistat()` y `espigolades_facetes()` (solo el equipo), por
// `hooks/useLlistatServidor` (página atada a filtros + orden, cada petición con su número,
// facetas con espera). La lógica pura vive en `lib/espigolades.ts`.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useT } from '../../lib/i18n'
import { avuiLocal, kg, nombre } from '../../lib/format'
import { descarregarBlob } from '../../lib/tancament'
import { textPagina } from '../../lib/llistatOfertes'
import { etiquetaEstatOferta } from '../../lib/procesOferta'
import { rangsInvertits, type XipDef } from '../../lib/filtresDef'
import type { FacetesGen } from '../../lib/facetes'
import { partsXip, periodeDe, seccionsDe, textXipDe } from '../../lib/seccionsFiltres'
import { nomFitxer, textosExport, type ContextExport } from '../../lib/exportLlistat'
import { blobPdfLlistat } from '../../lib/pdfLlistat'
import {
  CLAU_COL_ESPIGOLADES, CLAU_DIM_ESPIGOLADES, COLS_ORDRE_ESPIGOLADES, DEF_ESPIGOLADES, DIMENSIONS_ESPIGOLADES,
  MIDA_PAGINA_ESPIGOLADES, ORDRE_PER_DEFECTE_ESPIGOLADES, clauErrorEspigolades, clauFiltreParticipants,
  nivellColumnesEspigolades, ordreServidorEspigolades, type DimEspigolades, type PaginaEspigolades,
} from '../../lib/espigolades'
import { blobExcelEspigolades, defExportEspigolades, defExportSortidesEspigolades } from '../../lib/espigoladesExport'
import { carregaEspigolades, carregaFacetesEspigolades, carregaTotesEspigolades } from '../../lib/espigoladesApi'
import type { EspigoladaFila, EstadoExcedente } from '../../types'
import { useFiltresMultiples } from '../../hooks/useFiltresMultiples'
import { useLlistatServidor } from '../../hooks/useLlistatServidor'
import { useOrdreTaula } from '../../hooks/useOrdreTaula'
import { useDialegPerUrl } from '../../hooks/useDialegPerUrl'
import { useAmpleElement } from '../../hooks/useAmpleElement'
import { usePuntTall } from '../../hooks/usePuntTall'
import CarregantSeccio from '../CarregantSeccio'
import LlistatAmbFiltres from '../filtres/LlistatAmbFiltres'
import BotonsExporta from '../exporta/BotonsExporta'
import SelectorOrdre from '../taula/SelectorOrdre'
import FranjaXifres from '../sortides/FranjaXifres'
import TaulaEspigolades from './TaulaEspigolades'
import DialegEspigolada from './DialegEspigolada'
import { Button } from '@/components/ui/button'

/** La clave de lo recordado (la misma de `useFiltresLlistat`: la versión 1 se migra al leer). */
const CLAU_FILTRES = 'equip-espigolades'
/** El parámetro del orden en la URL (`?ordre=` ya es de «Sortides», en la misma ruta). */
const PARAM_ORDRE = 'fg_ordre'
/** Las secciones del panel que se abren desplegadas (las cortas y las que más se usan). */
const OBERTES: readonly DimEspigolades[] = ['projecte', 'estat', 'participants']

export default function PestanyaEspigolades() {
  const { t } = useT()

  // --- La ficha de una espigolada, en la URL (`?espigolada=<excedente_id>`) -----------------
  const dialeg = useDialegPerUrl(['espigolada'] as const)
  const oberta = dialeg.valors.espigolada

  // --- Filtros y orden ------------------------------------------------------------------------
  const fm = useFiltresMultiples(CLAU_FILTRES, DEF_ESPIGOLADES, { url: true })
  const filtres = fm.filtres
  const invertit = rangsInvertits(DEF_ESPIGOLADES, filtres).length > 0
  const filtrat = fm.actius > 0
  const ord = useOrdreTaula<EspigoladaFila>({
    cols: COLS_ORDRE_ESPIGOLADES, perDefecte: ORDRE_PER_DEFECTE_ESPIGOLADES, url: PARAM_ORDRE,
  })
  const pOrdre = ordreServidorEspigolades(ord.ordre)

  // --- La página (atada a filtros y orden) y las facetas, con espera -------------------------
  const llistat = useLlistatServidor<PaginaEspigolades, FacetesGen>({
    clau: `${fm.clau}|${pOrdre ?? ''}`,
    clauFacetes: fm.clau,
    mida: MIDA_PAGINA_ESPIGOLADES,
    errorPrevi: invertit ? 'esp.err_rang' : null,
    clauError: (m) => clauErrorEspigolades(m) ?? 'esp.err_carrega',
    pagina: (offset, limit) => carregaEspigolades(filtres, limit, offset, pOrdre),
    facetes: () => carregaFacetesEspigolades(filtres),
    // Las etiquetas vistas (`dim:valor` → nombre), para los chips y la hoja «Filtres».
    etiquetesDe: (f) => DIMENSIONS_ESPIGOLADES.flatMap((d) => (f[d] ?? []).map((o) => [`${d}:${o.valor ?? ''}`, o.etiqueta ?? ''] as const)),
  })
  const { dades, carregant, error: errorKey, pagina, nPagines, anaAPagina, facetes, carregantFacetes, etiquetes } = llistat

  // --- «Mostrant n de m»: cuántas hay sin filtros (las que se ven al entrar sin nada marcado) --
  const [versio, setVersio] = useState(0)
  const [totalSenseFiltres, setTotalSenseFiltres] = useState<number | null>(null)
  useEffect(() => {
    let viu = true
    void carregaEspigolades({}, 1, 0).then((r) => { if (viu && r.ok) setTotalSenseFiltres(r.data.total) })
    return () => { viu = false }
  }, [versio])
  // Tras guardar en la ficha: todo se relee.
  const recarregaLlistat = llistat.recarrega
  const recarrega = useCallback(() => { setVersio((v) => v + 1); recarregaLlistat() }, [recarregaLlistat])

  // --- Textos de las opciones, de los chips y de la hoja «Filtres» ---------------------------
  const textValor = useCallback((dim: string, valor: string | null, etiqueta?: string | null): string => {
    if (valor === null) return t('pf.sense_valor')
    if (dim === 'estat') return t(etiquetaEstatOferta(valor as EstadoExcedente).key)
    if (dim === 'participants') return t(clauFiltreParticipants(valor))
    return etiqueta || etiquetes[`${dim}:${valor}`] || valor
  }, [etiquetes, t])
  const etiquetaDim = useCallback((dim: string) => t(CLAU_DIM_ESPIGOLADES[dim as DimEspigolades] ?? dim), [t])
  const parts = (x: XipDef): [string, string] =>
    partsXip(x, { etiqueta: etiquetaDim, text: textValor, etiquetaRang: () => t('esp.r_data'), t })

  const seccions = useMemo(
    () => seccionsDe(DEF_ESPIGOLADES, facetes, filtres, { etiqueta: etiquetaDim, text: textValor, obertes: OBERTES }),
    [facetes, filtres, etiquetaDim, textValor],
  )
  const periode = periodeDe(DEF_ESPIGOLADES, fm, 'periode', { t, etiqueta: t('esp.r_data'), rapids: true, avui: avuiLocal() })

  // --- El orden: las columnas para el desplegable y el texto para el fichero -----------------
  const colsSelector = COLS_ORDRE_ESPIGOLADES.map((c) => ({ col: c.col, etiqueta: t(CLAU_COL_ESPIGOLADES[c.col] ?? c.col) }))
  const textOrdre = t('ord.opcio', {
    col: t(CLAU_COL_ESPIGOLADES[ord.ordre.col] ?? ord.ordre.col),
    dir: t(ord.ordre.dir === 'asc' ? 'ord.asc' : 'ord.desc'),
  })

  // --- Exportar: todo lo filtrado, en el orden de la tabla ------------------------------------
  const context = (): ContextExport => ({
    filtres: fm.xips.map((x) => {
      const [filtre, valor] = parts(x)
      return { filtre, valor }
    }),
    ordre: textOrdre,
    generat: new Date(),
    textos: textosExport(t),
  })
  async function totes(): Promise<EspigoladaFila[]> {
    const files = await carregaTotesEspigolades(filtres, pOrdre)
    // Una página que falla o más filas que el tope: error (nunca un fichero a medias).
    if (!files) throw new Error('esp.export')
    return files
  }
  async function exportaExcel(): Promise<number> {
    const files = await totes()
    if (files.length === 0) return 0
    const ctx = context()
    const def = defExportEspigolades(t)
    const blob = await blobExcelEspigolades(def, defExportSortidesEspigolades(t), files, ctx)
    descarregarBlob(nomFitxer(def, 'xlsx', ctx.generat), blob)
    return files.length
  }
  async function exportaPdf(): Promise<number> {
    const files = await totes()
    if (files.length === 0) return 0
    const ctx = context()
    const def = defExportEspigolades(t)
    const blob = await blobPdfLlistat(def, files, ctx)
    descarregarBlob(nomFitxer(def, 'pdf', ctx.generat), blob)
    return files.length
  }

  // --- Cuántas columnas caben: del ancho de la zona de la tabla (con el panel abierto, menos) ----
  const md = usePuntTall('md')
  const lg = usePuntTall('lg')
  const xl = usePuntTall('xl')
  const [refTaula, ampleTaula] = useAmpleElement()
  const nivell = nivellColumnesEspigolades(ampleTaula, xl ? 3 : lg ? 2 : md ? 1 : 0)

  // --- El desglose de las salidas: qué filas están abiertas -----------------------------------
  const [oberts, setOberts] = useState<Set<string>>(new Set())
  const desplega = (id: string) => setOberts((ant) => {
    const n = new Set(ant)
    if (n.has(id)) n.delete(id); else n.add(id)
    return n
  })

  // --- Lo que se pinta -----------------------------------------------------------------------
  const files = dades?.files ?? []
  const total = dades?.total ?? 0
  const pag = textPagina(pagina, files.length, total, MIDA_PAGINA_ESPIGOLADES)
  const buitKey = filtrat ? 'esp.no_match' : 'esp.buit'
  const n = dades && !errorKey ? total : null

  return (
    <div className="space-y-4" data-testid="esp-pestanya">
      <p className="text-sm text-muted-foreground">{t('esp.subtitle')}</p>

      <LlistatAmbFiltres
        id="esp-pf"
        clauPanell={CLAU_FILTRES}
        fm={fm}
        seccions={seccions}
        carregantFacetes={carregantFacetes}
        textXip={(x) => textXipDe(x, parts(x))}
        periodes={[periode]}
        cerca={{ placeholder: t('esp.search'), testid: 'esp-cerca' }}
        n={n}
        total={totalSenseFiltres}
        textResultats={t('esp.veure_resultats', { n: total })}
        eines={(
          <>
            <BotonsExporta n={n} ambFiltres={filtrat} onExcel={exportaExcel} onPdf={exportaPdf} />
            {/* Si hay columnas escondidas (y sus flechas con ellas), el orden también por desplegable. */}
            {nivell < 3 && (
              <SelectorOrdre id="esp-ordre" cols={colsSelector} ordre={ord.ordre} onCanvi={ord.posa}
                perDefecte={ORDRE_PER_DEFECTE_ESPIGOLADES} className="w-full sm:w-auto" />
            )}
          </>
        )}
      >
        <div ref={refTaula} className="min-w-0 space-y-3">
          {errorKey ? (
            <p className="text-sm text-error" role="alert">{t(errorKey)}</p>
          ) : !dades ? (
            <CarregantSeccio files={5} ambCapcalera={false} />
          ) : (
            <>
              <FranjaXifres contenidor carregant={carregant} xifres={[
                { clau: 'esp-espigolades', etiqueta: t('esp.x_espigolades'), valor: nombre(dades.totals.espigolades, 0) },
                { clau: 'esp-kg', etiqueta: t('esp.x_kg'), valor: `${kg(dades.totals.kg_total)} kg` },
                { clau: 'esp-kg-canalitzats', etiqueta: t('esp.x_kg_canalitzats'), valor: `${kg(dades.totals.kg_canalitzats)} kg` },
                { clau: 'esp-kg-conciliats', etiqueta: t('esp.x_kg_conciliats'), valor: `${kg(dades.totals.kg_conciliats)} kg` },
                { clau: 'esp-participants', etiqueta: t('esp.x_participants'), valor: nombre(dades.totals.participants_totals, 0) },
                { clau: 'esp-sense-participants', etiqueta: t('esp.x_sense_participants'), valor: nombre(dades.totals.sense_participants, 0) },
              ]} />
              <TaulaEspigolades files={files} buitKey={buitKey} carregant={carregant} oberts={oberts} onDesplega={desplega}
                ordre={ord.ordre} onAlterna={ord.alterna} nivell={nivell}
                onObre={(x) => dialeg.obre({ espigolada: x.excedente_id })} />
              {total > MIDA_PAGINA_ESPIGOLADES && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2" data-testid="esp-paginacio">
                  <span className="text-sm text-muted-foreground tabular-nums" aria-live="polite">
                    {t('off.pag_rang', { a: pag.a, b: pag.b, total: pag.total })}
                  </span>
                  <div className="flex gap-2">
                    <Button variant="outline" className="h-11 shrink-0 whitespace-nowrap md:h-8" disabled={pagina === 0 || carregant}
                      onClick={() => anaAPagina(pagina - 1)}>
                      <ChevronLeft className="size-4" aria-hidden /> {t('off.pag_anterior')}
                    </Button>
                    <Button variant="outline" className="h-11 shrink-0 whitespace-nowrap md:h-8" disabled={pagina >= nPagines - 1 || carregant}
                      onClick={() => anaAPagina(pagina + 1)}>
                      {t('off.pag_seguent')} <ChevronRight className="size-4" aria-hidden />
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </LlistatAmbFiltres>

      <DialegEspigolada excedenteId={oberta} onTanca={dialeg.tanca} onCanvi={recarrega} />
    </div>
  )
}

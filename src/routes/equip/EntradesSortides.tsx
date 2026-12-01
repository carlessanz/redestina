// «Entrades i sortides» (punto 6.7 del Excel de la Fundació, 20-11-2026): la vista global de
// las SALIDAS de producto, la hoja «Aprofitat» del Excel ARA con el que trabaja hoy el equipo.
//
//   · «Sortides»: una fila por salida de un ofertante a un receptor (una canalización), sin
//     agrupar, paginada en el servidor de 25 en 25, ordenada por la columna que se pulse
//     (`?ordre=col.dir`). Clicar la fila abre la ficha de la operación (`?canalitzacio=<id>`,
//     para poder compartirla).
//   · «Resum»: los indicadores agrupados (`?per=`).
//   · Exportar: el Excel lleva SOLO lo filtrado y TODAS las columnas, en el orden de la tabla, con
//     las hojas Sortides, Resum (la agrupación elegida), Espigolades y Envasos (del periodo) y
//     Filtres; el PDF, las filas filtradas en el mismo orden con las columnas elegidas en
//     «Columnes» y los filtros en la cabecera.
//
// FASE 5 DEL FEEDBACK DANI & SEBAS (4.3-4.4, 30-11-2026): la pestaña pasa a ser ANALIZABLE, para
// sustituir las tablas dinámicas del ARA. Las RPC nuevas (`sortides_llistat`, `sortides_resum`,
// `sortides_facetes`; migración 20270625100000) reciben un solo objeto de filtros con LISTAS, y:
//   · el PANEL LATERAL de filtros tipo tienda online (`components/filtres/PanellFiltres`): una
//     sección por dimensión con casillas y contadores que la base cuenta sin el filtro de la propia
//     dimensión, periodo con periodos rápidos y buscador; en móvil, una hoja. Chips de lo activo.
//     El estado (`useFiltresMultiples`) se recuerda versionado y viaja en la URL (`?f_zona=…`);
//   · COLUMNAS ELEGIBLES (`MenuColumnes`), por usuario y sin scroll horizontal: las que no caben en
//     el ancho medido no se pintan, y se dice;
//   · las agrupaciones nuevas del Resum: família, causa, comarca, responsable, projecte, trimestre, any.
//
// Las pestañas «Envasos» (`?pestanya=envasos`) y «Espigolades» (`?pestanya=espigolades`) llevan sus
// propios filtros, totales, tabla y ficha, y no se tocan aquí.
//
// FILTROS UNIFICADOS (01-12-2026): la pestaña es el primer consumidor del sistema genérico. El
// cableado del panel (buscador siempre a la vista, «Filtres (n)», chips, recuento y panel lateral,
// que nace PLEGADO) es `components/filtres/LlistatAmbFiltres`; la página, las facetas con espera y
// las etiquetas vistas, `hooks/useLlistatServidor`; las secciones, `lib/seccionsFiltres`. Aquí solo
// queda lo propio: la definición (`DEF_SORTIDES`), los textos y las tablas.
//
// ORDEN Y EXPORTACIÓN (01-12-2026): flechas en todas las cabeceras (`CapOrdenable`; orden en el
// servidor, `useOrdreTaula` con `?ordre=`, y los enlaces viejos `?ordre=kg_desc`… siguen valiendo);
// por debajo de `md`, además, el desplegable «Ordena» (`SelectorOrdre`). Cambiar el orden vuelve a
// la página 1 (va en la clave de `useLlistatServidor`). Exportar es `BotonsExporta`, con el aviso
// «S'exportaran N files amb els filtres actuals» a la vista. El «N resultats» del panel no se pinta:
// repetiría la primera cifra de la franja.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useT } from '../../lib/i18n'
import { avuiLocal, kg, nombre, preu } from '../../lib/format'
import { descarregarBlob } from '../../lib/tancament'
import { aParamServidor } from '../../lib/ordreTaula'
import { carregaTot, nomFitxer, textosExport } from '../../lib/exportLlistat'
import { MAX_FILES_PDF, blobPdfLlistat } from '../../lib/pdfLlistat'
import { nombrePagines, textPagina } from '../../lib/llistatOfertes'
import { llegeixPestanyaSortides, type PestanyaSortides } from '../../lib/sortides'
import { DEF_SORTIDES, DIMENSIONS_SORTIDES, rangInvertitFiltres } from '../../lib/filtresMultiples'
import type { XipDef } from '../../lib/filtresDef'
import { partsXip, periodeDe, seccionsDe, textXipDe } from '../../lib/seccionsFiltres'
import {
  AGRUPACIONS, COLS_ORDRE_SORTIDES, EQUIVALENCIES_ORDRE_SORTIDES, MIDA_PAGINA, ORDRE_SORTIDES_PER_DEFECTE,
  PAGINA_EXPORTACIO, SELECCIO_PER_DEFECTE, blobAnalisi, clauDimensio, clauErrorSortides, clauPer, columna,
  columnesVisibles, defPdfSortides, llegeixPer, nomFitxerAnalisi, puntDe, textOpcio, textOrdreSortides,
  type ClauColumna,
} from '../../lib/sortidesAnalisi'
import {
  carregaEnvasosPeriode, carregaEspigoladesPeriode, carregaFacetesSortides, carregaLlistatSortides,
  carregaResumSortides, carregaTotesSortides,
} from '../../lib/sortidesApi'
import type { SortidesDimensio, SortidesFacetes, SortidesFiltres, SortidesLlistat, SortidesResum } from '../../types'
import { useFiltresMultiples } from '../../hooks/useFiltresMultiples'
import { useLlistatServidor } from '../../hooks/useLlistatServidor'
import { useColumnesSortides } from '../../hooks/useColumnesSortides'
import { useAmpleElement } from '../../hooks/useAmpleElement'
import { usePuntTall } from '../../hooks/usePuntTall'
import { useDialegPerUrl } from '../../hooks/useDialegPerUrl'
import { useOrdreTaula } from '../../hooks/useOrdreTaula'
import Desplegable from '../../components/Desplegable'
import CarregantSeccio from '../../components/CarregantSeccio'
import LlistatAmbFiltres from '../../components/filtres/LlistatAmbFiltres'
import FranjaXifres from '../../components/sortides/FranjaXifres'
import TaulaSortides from '../../components/sortides/TaulaSortides'
import TaulaResum from '../../components/sortides/TaulaResum'
import DialegSortida from '../../components/sortides/DialegSortida'
import MenuColumnes from '../../components/sortides/MenuColumnes'
import BotonsExporta from '../../components/exporta/BotonsExporta'
import { AMPLE_FLETXA_PX } from '../../components/taula/CapOrdenable'
import SelectorOrdre from '../../components/taula/SelectorOrdre'
import EnvasosPendents from '../../components/envasos/EnvasosPendents'
import PestanyaEspigolades from '../../components/espigolades/PestanyaEspigolades'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

/** La clave de lo recordado (la misma que la versión 1, que `useFiltresMultiples` lee si no hay la 2). */
const CLAU_FILTRES = 'equip-entrades-sortides'
/** Las secciones que se abren desplegadas. */
const OBERTES: readonly SortidesDimensio[] = ['modalitat', 'tipus_operacio', 'zona']

export default function EntradesSortides() {
  const { t } = useT()

  // --- La pestaña, la agrupación y el orden, en la URL --------------------------------------
  const [params, setParams] = useSearchParams()
  const pestanya = llegeixPestanyaSortides(params.get('pestanya'))
  const per = llegeixPer(params.get('per'))
  // El orden de la tabla, en `?ordre=col.dir` (los seis valores de antes siguen valiendo).
  const ord = useOrdreTaula({
    cols: COLS_ORDRE_SORTIDES, perDefecte: ORDRE_SORTIDES_PER_DEFECTE, url: 'ordre', equivalencies: EQUIVALENCIES_ORDRE_SORTIDES,
  })
  const pOrdre = aParamServidor(ord.ordre)
  const posaParam = (clau: string, valor: string | null) => {
    setParams((prev) => {
      const n = new URLSearchParams(prev)
      if (valor) n.set(clau, valor)
      else n.delete(clau)
      return n
    }, { replace: true, preventScrollReset: true })
  }
  // Los valores por defecto no se escriben: la URL limpia es la pestaña «Sortides».
  const canviaPestanya = (v: string) => {
    const p: PestanyaSortides = llegeixPestanyaSortides(v)
    posaParam('pestanya', p === 'sortides' ? null : p)
  }
  // Envases y espigolades llevan sus propios filtros, buscador, tabla y exportación.
  const pestanyaPropia = pestanya === 'envasos' || pestanya === 'espigolades'

  // --- La ficha de una salida, en la URL (`?canalitzacio=`) ----------------------------------
  const dialeg = useDialegPerUrl(['canalitzacio'] as const)
  const canalOberta = dialeg.valors.canalitzacio

  // --- Filtros ---------------------------------------------------------------------------------
  const fm = useFiltresMultiples(CLAU_FILTRES, DEF_SORTIDES, { url: true })
  // El estado genérico, ya normalizado con `DEF_SORTIDES`: es un `SortidesFiltres`.
  const filtres = fm.filtres as SortidesFiltres
  const invertit = rangInvertitFiltres(filtres)
  const filtrat = fm.actius > 0
  // Sube tras un cambio en la ficha (registrar una recogida): todo se relee.
  const [versio, setVersio] = useState(0)

  const md = usePuntTall('md')
  const lg = usePuntTall('lg')
  const xl = usePuntTall('xl')

  // --- «Sortides»: la página (atada a filtros y orden) y las facetas, con espera ----------------
  const llistat = useLlistatServidor<SortidesLlistat, SortidesFacetes>({
    // El orden va en la clave: cambiarlo vuelve a la página 1.
    clau: `${fm.clau}|${pOrdre}`,
    clauFacetes: fm.clau,
    mida: MIDA_PAGINA,
    actiu: pestanya === 'sortides',
    facetesActives: !pestanyaPropia,
    errorPrevi: invertit ? 'sort.err_periode' : null,
    clauError: clauErrorSortides,
    pagina: (offset, limit) => carregaLlistatSortides(filtres, pOrdre, limit, offset),
    facetes: () => carregaFacetesSortides(filtres),
    // Las etiquetas vistas (`dim:valor` → nombre), para los chips y la hoja «Filtres» del Excel.
    etiquetesDe: (f) => DIMENSIONS_SORTIDES.flatMap((d) => f[d].map((o) => [`${d}:${o.valor ?? ''}`, o.etiqueta ?? ''] as const)),
  })
  const { dades, carregant, error: errorKey, pagina, anaAPagina, facetes, carregantFacetes, etiquetes } = llistat
  const recarregaLlistat = llistat.recarrega
  const recarrega = useCallback(() => { setVersio((v) => v + 1); recarregaLlistat() }, [recarregaLlistat])

  // --- «Resum» -------------------------------------------------------------------------------
  const [resum, setResum] = useState<SortidesResum | null>(null)
  const [carregantResum, setCarregantResum] = useState(true)
  const [errorResum, setErrorResum] = useState<string | null>(null)
  const peticioResum = useRef(0)
  useEffect(() => {
    if (pestanya !== 'resum') return
    const meva = ++peticioResum.current
    if (invertit) { setErrorResum('sort.err_periode'); setCarregantResum(false); return }
    setErrorResum(null)
    setCarregantResum(true)
    void carregaResumSortides(JSON.parse(fm.clau) as SortidesFiltres, per).then((r) => {
      if (meva !== peticioResum.current) return
      if (!r.ok) { setErrorResum(clauErrorSortides(r.missatge)); setResum(null); setCarregantResum(false); return }
      setErrorResum(null)
      setResum(r.data)
      setCarregantResum(false)
    })
  }, [pestanya, fm.clau, invertit, per, versio])

  // --- Columnas: las elegidas que caben en el ancho de ahora -----------------------------------
  const cols = useColumnesSortides()
  const [refTaula, ampleTaula] = useAmpleElement()
  // Cada cabecera lleva su flecha de ordenar: con ella, la cabecera también cuenta para decidir qué
  // cabe (la de los kilos de salida, en móvil, es «kg»: la que pinta `TaulaSortides`).
  const textCapcalera = (c: string) => (c === 'kg_sortida' && !md ? 'kg' : t(columna(c as ClauColumna).etiqueta))
  const { visibles, amagades } = columnesVisibles(cols.seleccio, ampleTaula, puntDe(md, lg, xl),
    { text: textCapcalera, ampleFletxa: AMPLE_FLETXA_PX })
  // El aviso bajo las cifras, solo por las columnas que el usuario ha AÑADIDO y no caben: las de
  // siempre que no caben en un móvil no son ninguna sorpresa (el menú «Columnes» lo dice igualmente).
  const amagadesTriades = amagades.filter((c) => !SELECCIO_PER_DEFECTE.includes(c))

  // --- Textos de los filtros activos (chips y hoja «Filtres») ---------------------------------
  const textValor = useCallback((dim: string, valor: string | null, etiqueta?: string | null) =>
    textOpcio(dim as SortidesDimensio, { valor, etiqueta: etiqueta || etiquetes[`${dim}:${valor ?? ''}`] || null }, t), [etiquetes, t])
  const etiquetaDim = useCallback((dim: string) => t(clauDimensio(dim as SortidesDimensio)), [t])
  const xips = fm.xips
  const parts = (x: XipDef): [string, string] =>
    partsXip(x, { etiqueta: etiquetaDim, text: textValor, etiquetaRang: () => t('sort.r_data'), t })

  // --- Las secciones del panel ---------------------------------------------------------------
  const seccions = useMemo(
    () => seccionsDe(DEF_SORTIDES, facetes, fm.filtres, { etiqueta: etiquetaDim, text: textValor, obertes: OBERTES }),
    [facetes, fm.filtres, etiquetaDim, textValor],
  )

  // --- Exportar: Excel (las cinco hojas) y PDF (las columnas elegidas) ---------------------------
  // Los dos, SOLO lo filtrado y en el orden de la tabla. Lanzan si algo falla: `BotonsExporta`
  // pone el toast (y avisa de antemano de cuántas filas saldrán).
  const contextExport = () => ({
    filtres: xips.map(parts).map(([filtre, valor]) => ({ filtre, valor })),
    ordre: textOrdreSortides(ord.ordre, t),
    generat: new Date(),
    textos: textosExport(t),
  })
  async function exportaExcel(): Promise<number> {
    if (invertit) throw new Error('rang_invertit')
    const f = JSON.parse(fm.clau) as SortidesFiltres
    const desde = f.desde ?? null
    const hasta = f.hasta ?? null
    // Solo lo filtrado, de 5.000 en 5.000; las espigolades y los envases, del mismo periodo.
    const [rs, rr, re, rv] = await Promise.all([
      carregaTotesSortides(f, pOrdre),
      carregaResumSortides(f, per),
      carregaEspigoladesPeriode(desde, hasta),
      carregaEnvasosPeriode(desde, hasta),
    ])
    if (!rs.ok || !rr.ok || !re.ok || !rv.ok) throw new Error('carrega')
    if (rs.data.length === 0) return 0
    const blob = await blobAnalisi({
      files: rs.data, resum: rr.data, espigolades: re.data, envasos: rv.data, filtres: xips.map(parts),
    }, t)
    if (!blob) throw new Error('excel')
    descarregarBlob(nomFitxerAnalisi(f, avuiLocal()), blob)
    return rs.data.length
  }
  async function exportaPdf(): Promise<number> {
    if (invertit) throw new Error('rang_invertit')
    const f = JSON.parse(fm.clau) as SortidesFiltres
    const files = await carregaTot(
      async (limit, offset) => {
        const r = await carregaLlistatSortides(f, pOrdre, limit, offset)
        return r.ok ? r.data : null
      },
      { mida: PAGINA_EXPORTACIO, tope: MAX_FILES_PDF },
    )
    if (!files) throw new Error('carrega')
    if (files.length === 0) return 0
    const def = defPdfSortides(cols.seleccio, t)
    const ara = new Date()
    descarregarBlob(nomFitxer(def, 'pdf', ara), await blobPdfLlistat(def, files, { ...contextExport(), generat: ara }))
    return files.length
  }

  // --- Lo que se pinta -----------------------------------------------------------------------
  const files = dades?.files ?? []
  const fila = canalOberta ? files.find((x) => x.canalizacion_id === canalOberta) : undefined
  const total = dades?.total ?? 0
  const nPagines = nombrePagines(total, MIDA_PAGINA)
  const pag = textPagina(pagina, files.length, total, MIDA_PAGINA)
  const buitKey = filtrat ? 'sort.no_match' : 'sort.empty'
  const resultats = pestanya === 'resum' ? (resum?.total.sortides ?? 0) : total
  // Las filas que saldrían al exportar: el total filtrado de la pestaña que se ve (null = cargando).
  const nExport = pestanya === 'resum'
    ? (resum && !carregantResum && !errorResum ? resum.total.sortides : null)
    : (dades && !errorKey ? dades.total : null)
  const botonsExporta = (
    <BotonsExporta n={nExport} ambFiltres={filtrat} onExcel={exportaExcel} onPdf={exportaPdf} testidExcel="es-exporta"
      className="order-4 w-full sm:order-none sm:w-auto" />
  )
  // El desplegable «Ordena» del móvil: las columnas elegidas (y la del orden vigente, si no lo está).
  const colsSelector = [...new Set([...cols.seleccio, ord.ordre.col])]
    .filter((c) => COLS_ORDRE_SORTIDES.some((x) => x.col === c))
    .map((c) => ({ col: c, etiqueta: t(columna(c as ClauColumna).etiqueta) }))
  const periode = periodeDe(DEF_SORTIDES, fm, 'periode', { t, etiqueta: t('sort.r_data'), rapids: true, avui: avuiLocal() })

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('sort.title')}</CardTitle>
        <p className="mt-1 text-sm text-muted-foreground">{t('sort.subtitle')}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <Tabs value={pestanya} onValueChange={canviaPestanya}>
          {/* Cuatro pestañas: en móvil, los nombres cortos de envases y espigolades para que
              quepan a 360 px; si aun así no cupieran, la barra se desliza sin desbordar la página. */}
          <div className="min-w-0 overflow-x-auto">
            <TabsList className="w-full min-w-max sm:w-fit">
              <TabsTrigger value="sortides" className="px-1 sm:px-2" data-testid="es-tab-sortides">{t('sort.tab_sortides')}</TabsTrigger>
              <TabsTrigger value="resum" className="px-1 sm:px-2" data-testid="es-tab-resum">{t('sort.tab_resum')}</TabsTrigger>
              <TabsTrigger value="envasos" className="px-1 sm:px-2" data-testid="es-tab-envasos">
                <span className="hidden sm:inline">{t('env.tab')}</span>
                <span className="sm:hidden">{t('env.tab_curt')}</span>
              </TabsTrigger>
              <TabsTrigger value="espigolades" className="px-1 sm:px-2" data-testid="es-tab-espigolades">
                <span className="hidden sm:inline">{t('esp.tab')}</span>
                <span className="sm:hidden">{t('esp.tab_curt')}</span>
              </TabsTrigger>
            </TabsList>
          </div>

          {!pestanyaPropia && (
            <div className="mt-2">
              <LlistatAmbFiltres
                id="es-pf"
                clauPanell={CLAU_FILTRES}
                fm={fm}
                seccions={seccions}
                carregantFacetes={carregantFacetes}
                textXip={(x) => textXipDe(x, parts(x))}
                periodes={[periode]}
                cerca={{ placeholder: t('sort.search') }}
                // El recuento repetiría la primera cifra de la franja: no se pinta.
                n={null}
                textResultats={t('es2.veure_resultats', { n: resultats })}
                eines={pestanya === 'sortides' ? (
                  <>
                    <MenuColumnes seleccio={cols.seleccio} amagades={amagades} visibles={visibles.length}
                      onCommuta={cols.commuta} onRestableix={cols.restableix} />
                    {/* Por debajo de `md`, el orden también como desplegable, en su propia fila. */}
                    <SelectorOrdre id="es-ordre" cols={colsSelector} ordre={ord.ordre} onCanvi={ord.posa}
                      perDefecte={ORDRE_SORTIDES_PER_DEFECTE} className="order-3 w-full md:hidden" />
                    {botonsExporta}
                  </>
                ) : pestanya === 'resum' ? (
                  <>
                    <div className="order-3 w-full min-w-0 sm:order-none sm:w-72">
                      <Desplegable id="es-per" mida="sm" value={per} aria-label={t('sort.agrupa')}
                        onChange={(v) => posaParam('per', llegeixPer(v))}
                        opcions={AGRUPACIONS.map((a) => ({ valor: a, text: `${t('sort.agrupa')}: ${t(clauPer(a))}` }))} />
                    </div>
                    {botonsExporta}
                  </>
                ) : null}
              >
                <TabsContent value="sortides" className="space-y-4">
                  <div ref={refTaula} className="min-w-0 space-y-3">
                    {errorKey ? (
                      <p className="text-sm text-error" role="alert">{t(errorKey)}</p>
                    ) : !dades ? (
                      <CarregantSeccio files={5} ambCapcalera={false} />
                    ) : (
                      <>
                        <FranjaXifres contenidor carregant={carregant} xifres={[
                          { clau: 'sortides', etiqueta: t('sort.x_sortides'), valor: nombre(dades.total, 0) },
                          { clau: 'kg_sortida', etiqueta: t('sort.x_kg_sortida'), valor: `${kg(dades.totals.kg_sortida)} kg` },
                          { clau: 'kg_recollits', etiqueta: t('sort.x_kg_recollits'), valor: `${kg(dades.totals.kg_recollits)} kg` },
                          { clau: 'ofertants', etiqueta: t('sort.x_ofertants'), valor: nombre(dades.totals.ofertants, 0) },
                          { clau: 'receptors', etiqueta: t('sort.x_receptors'), valor: nombre(dades.totals.receptors, 0) },
                          { clau: 'valor_cost', etiqueta: t('es2.c_valor_cost'), valor: preu(dades.totals.valor_cost) },
                        ]} />
                        {amagadesTriades.length > 0 && (
                          <p className="text-xs text-muted-foreground" data-testid="es-columnes-avis">
                            {t('es2.columnes_no_caben', { n: amagadesTriades.length, m: visibles.length })}
                          </p>
                        )}
                        <TaulaSortides files={files} visibles={visibles} buitKey={buitKey} carregant={carregant}
                          ordre={ord.ordre} onAlterna={ord.alterna}
                          onObre={(x) => dialeg.obre({ canalitzacio: x.canalizacion_id })} />
                        {total > MIDA_PAGINA && (
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2" data-testid="es-paginacio">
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
                </TabsContent>

                <TabsContent value="resum" className="space-y-4">
                  {errorResum ? (
                    <p className="text-sm text-error" role="alert">{t(errorResum)}</p>
                  ) : !resum ? (
                    <CarregantSeccio files={5} ambCapcalera={false} />
                  ) : (
                    <>
                      <FranjaXifres contenidor carregant={carregantResum} xifres={[
                        { clau: 'sortides', etiqueta: t('sort.x_sortides'), valor: nombre(resum.total.sortides, 0) },
                        { clau: 'kg_sortida', etiqueta: t('sort.x_kg_sortida'), valor: `${kg(resum.total.kg_sortida)} kg` },
                        { clau: 'kg_recollits', etiqueta: t('sort.x_kg_recollits'), valor: `${kg(resum.total.kg_recollits)} kg` },
                        { clau: 'ofertants', etiqueta: t('sort.x_ofertants'), valor: nombre(resum.total.ofertants, 0) },
                        { clau: 'receptors', etiqueta: t('sort.x_receptors'), valor: nombre(resum.total.receptors, 0) },
                        { clau: 'espigolades', etiqueta: t('sort.x_espigolades'), valor: nombre(resum.total.espigolades, 0) },
                      ]} />
                      <p className="hidden text-xs text-muted-foreground xl:block">{t('sort.resum_hint')}</p>
                      <TaulaResum resum={resum} buitKey={buitKey} carregant={carregantResum} />
                    </>
                  )}
                </TabsContent>
              </LlistatAmbFiltres>
            </div>
          )}

          <TabsContent value="envasos" className="space-y-4">
            {/* Montada solo en su pestaña: sus filtros y su lectura no corren con las otras. */}
            {pestanya === 'envasos' && <EnvasosPendents />}
          </TabsContent>

          <TabsContent value="espigolades" className="space-y-4">
            {pestanya === 'espigolades' && <PestanyaEspigolades />}
          </TabsContent>
        </Tabs>
      </CardContent>
      <DialegSortida canalizacionId={canalOberta} fila={fila} onTanca={dialeg.tanca} onCanvi={recarrega} />
    </Card>
  )
}

// «Entrades i sortides» (punto 6.7 del Excel de la Fundació, 20-11-2026): la vista global de
// las SALIDAS de producto, la hoja «Aprofitat» del Excel ARA con el que trabaja hoy el equipo.
//
//   · «Sortides»: una fila por salida de un ofertante a un receptor (una canalización), sin
//     agrupar, paginada en el servidor de 25 en 25, con el orden elegible (`?ordre=`). Clicar la
//     fila abre la ficha de la operación (`?canalitzacio=<id>`, para poder compartirla).
//   · «Resum»: los indicadores agrupados (`?per=`).
//   · «Exporta a Excel»: SOLO lo filtrado y TODAS las columnas, con las hojas Sortides, Resum (la
//     agrupación elegida), Espigolades y Envasos (del periodo) y Filtres.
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
// Patrones de siempre: la página va atada a la clave de los filtros (cambiar un filtro vuelve a la
// 1 sin un efecto que la resetee) y cada petición lleva su número para que una respuesta lenta no
// pise a una nueva.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { ChevronLeft, ChevronRight, FileDown } from 'lucide-react'
import { toast } from 'sonner'
import { useT } from '../../lib/i18n'
import { avuiLocal, kg, nombre, preu } from '../../lib/format'
import { descarregarBlob } from '../../lib/tancament'
import { nombrePagines, textPagina } from '../../lib/llistatOfertes'
import { llegeixPestanyaSortides, textDia, type PestanyaSortides } from '../../lib/sortides'
import {
  DIMENSIONS_SORTIDES, PRESETS_PERIODE, clauPreset, estaSeleccionat, presetActiu, rangInvertitFiltres, rangPreset,
  xipsDeFiltres, treuXip, type Xip,
} from '../../lib/filtresMultiples'
import {
  AGRUPACIONS, MIDA_PAGINA, ORDRES, SELECCIO_PER_DEFECTE, blobAnalisi, clauDimensio, clauErrorSortides, clauOrdre, clauPer,
  columnesVisibles, llegeixOrdre, llegeixPer, nomFitxerAnalisi, ordenaOpcions, puntDe, textOpcio,
} from '../../lib/sortidesAnalisi'
import {
  carregaEnvasosPeriode, carregaEspigoladesPeriode, carregaFacetesSortides, carregaLlistatSortides,
  carregaResumSortides, carregaTotesSortides,
} from '../../lib/sortidesApi'
import type { SortidesDimensio, SortidesFacetes, SortidesFiltres, SortidesLlistat, SortidesResum } from '../../types'
import { useFiltresMultiples } from '../../hooks/useFiltresMultiples'
import { useColumnesSortides } from '../../hooks/useColumnesSortides'
import { usePanellFiltres } from '../../hooks/usePanellFiltres'
import { useAmpleElement } from '../../hooks/useAmpleElement'
import { usePuntTall } from '../../hooks/usePuntTall'
import { useDialegPerUrl } from '../../hooks/useDialegPerUrl'
import Desplegable from '../../components/Desplegable'
import CarregantSeccio from '../../components/CarregantSeccio'
import PanellFiltres, { BotoFiltres, XipsFiltres, type SeccioFacetaDef } from '../../components/filtres/PanellFiltres'
import FranjaXifres from '../../components/sortides/FranjaXifres'
import TaulaSortides from '../../components/sortides/TaulaSortides'
import TaulaResum from '../../components/sortides/TaulaResum'
import DialegSortida from '../../components/sortides/DialegSortida'
import MenuColumnes from '../../components/sortides/MenuColumnes'
import EnvasosPendents from '../../components/envasos/EnvasosPendents'
import PestanyaEspigolades from '../../components/espigolades/PestanyaEspigolades'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

/** La espera antes de releer las facetas tras un cambio de filtros (varios clics seguidos = una lectura). */
const ESPERA_FACETES_MS = 250
/** La clave de lo recordado (la misma que la versión 1, que `useFiltresMultiples` lee si no hay la 2). */
const CLAU_FILTRES = 'equip-entrades-sortides'
/** Las secciones que se abren desplegadas. */
const OBERTES: readonly SortidesDimensio[] = ['modalitat', 'tipus_operacio', 'zona']

type T = (clau: string, params?: Record<string, string | number>) => string

/** «01/01/2026 – 31/12/2026», «des del 01/01/2026» o «fins al 31/12/2026». */
function textPeriode(desde: string | null, hasta: string | null, t: T): string {
  if (desde && hasta) return `${textDia(desde)} – ${textDia(hasta)}`
  if (desde) return t('es2.des_del', { data: textDia(desde) })
  return t('es2.fins_al', { data: textDia(hasta) })
}

export default function EntradesSortides() {
  const { t } = useT()

  // --- La pestaña, la agrupación y el orden, en la URL --------------------------------------
  const [params, setParams] = useSearchParams()
  const pestanya = llegeixPestanyaSortides(params.get('pestanya'))
  const per = llegeixPer(params.get('per'))
  const ordre = llegeixOrdre(params.get('ordre'))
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
  // Envases y espigolades llevan sus propios filtros, buscador y tabla (y no se exportan aquí).
  const pestanyaPropia = pestanya === 'envasos' || pestanya === 'espigolades'

  // --- La ficha de una salida, en la URL (`?canalitzacio=`) ----------------------------------
  const dialeg = useDialegPerUrl(['canalitzacio'] as const)
  const canalOberta = dialeg.valors.canalitzacio

  // --- Filtros ---------------------------------------------------------------------------------
  const fm = useFiltresMultiples(CLAU_FILTRES, { url: true })
  const invertit = rangInvertitFiltres(fm.filtres)
  const filtrat = fm.actius > 0
  // Sube tras un cambio en la ficha (registrar una recogida): todo se relee.
  const [versio, setVersio] = useState(0)
  const recarrega = useCallback(() => setVersio((v) => v + 1), [])

  const md = usePuntTall('md')
  const lg = usePuntTall('lg')
  const xl = usePuntTall('xl')
  const panell = usePanellFiltres(CLAU_FILTRES)

  // --- Las facetas (con espera: varios clics seguidos, una sola lectura) ----------------------
  const [facetes, setFacetes] = useState<SortidesFacetes | null>(null)
  const [carregantFacetes, setCarregantFacetes] = useState(true)
  // Las etiquetas vistas (`dim:valor` → nombre), para los chips y la hoja «Filtres» del Excel.
  const [etiquetes, setEtiquetes] = useState<Record<string, string>>({})
  useEffect(() => {
    if (pestanyaPropia || invertit) return
    let viu = true
    setCarregantFacetes(true)
    const h = setTimeout(() => {
      void carregaFacetesSortides(JSON.parse(fm.clau) as SortidesFiltres).then((r) => {
        if (!viu) return
        setCarregantFacetes(false)
        if (!r.ok) return
        setFacetes(r.data)
        setEtiquetes((prev) => {
          const n = { ...prev }
          for (const d of DIMENSIONS_SORTIDES) for (const o of r.data[d]) if (o.etiqueta) n[`${d}:${o.valor ?? ''}`] = o.etiqueta
          return n
        })
      })
    }, ESPERA_FACETES_MS)
    return () => { viu = false; clearTimeout(h) }
  }, [fm.clau, invertit, pestanyaPropia, versio])

  // --- «Sortides»: la página, atada a la clave de los filtros y al orden -----------------------
  const clauPagina = `${fm.clau}|${ordre}`
  const [paginaFiltres, setPaginaFiltres] = useState({ clau: clauPagina, n: 0 })
  const pagina = paginaFiltres.clau === clauPagina ? paginaFiltres.n : 0
  const anaAPagina = (n: number) => setPaginaFiltres({ clau: clauPagina, n })
  const [dades, setDades] = useState<SortidesLlistat | null>(null)
  const [carregant, setCarregant] = useState(true)
  const [errorKey, setErrorKey] = useState<string | null>(null)
  const peticio = useRef(0)

  useEffect(() => {
    if (pestanya !== 'sortides') return
    const meva = ++peticio.current
    if (invertit) { setErrorKey('sort.err_periode'); setCarregant(false); return }
    setErrorKey(null)
    setCarregant(true)
    void carregaLlistatSortides(JSON.parse(fm.clau) as SortidesFiltres, ordre, MIDA_PAGINA, pagina * MIDA_PAGINA).then((r) => {
      if (meva !== peticio.current) return
      if (!r.ok) { setErrorKey(clauErrorSortides(r.missatge)); setDades(null); setCarregant(false); return }
      // La página se ha quedado más allá del final (algo se ha anulado): a la última.
      if (r.data.files.length === 0 && pagina > 0 && r.data.total > 0) {
        setPaginaFiltres({ clau: clauPagina, n: nombrePagines(r.data.total, MIDA_PAGINA) - 1 })
        return
      }
      setErrorKey(null)
      setDades(r.data)
      setCarregant(false)
    })
  }, [pestanya, fm.clau, ordre, clauPagina, invertit, pagina, versio])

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
  const { visibles, amagades } = columnesVisibles(cols.seleccio, ampleTaula, puntDe(md, lg, xl))
  // El aviso bajo las cifras, solo por las columnas que el usuario ha AÑADIDO y no caben: las de
  // siempre que no caben en un móvil no son ninguna sorpresa (el menú «Columnes» lo dice igualmente).
  const amagadesTriades = amagades.filter((c) => !SELECCIO_PER_DEFECTE.includes(c))

  // --- Textos de los filtros activos (chips y hoja «Filtres») ---------------------------------
  const textValor = useCallback((dim: SortidesDimensio, valor: string | null) =>
    textOpcio(dim, { valor, etiqueta: etiquetes[`${dim}:${valor ?? ''}`] ?? null }, t), [etiquetes, t])
  const xips = xipsDeFiltres(fm.filtres)
  const textXip = (x: Xip): [string, string] => {
    if (x.tipus === 'periode') return [t('sort.r_data'), textPeriode(x.desde, x.hasta, t)]
    if (x.tipus === 'cerca') return [t('es2.cerca'), `«${x.text}»`]
    return [t(clauDimensio(x.dim)), textValor(x.dim, x.valor)]
  }

  // --- Las secciones del panel ---------------------------------------------------------------
  const seccions: SeccioFacetaDef[] = useMemo(() => {
    if (!facetes) return []
    return DIMENSIONS_SORTIDES.map((dim) => {
      const opcions = facetes[dim].map((o) => ({
        valor: o.valor,
        text: textOpcio(dim, o, t),
        n: o.n,
        kg: o.kg,
        // Lo marcado, del estado de AHORA (las facetas llegan con espera).
        seleccionat: estaSeleccionat(fm.filtres, dim, o.valor),
      }))
      // Una opción recién marcada que aún no está en la faceta (la lectura va con espera).
      for (const v of (fm.filtres[dim] as (string | null)[] | undefined) ?? []) {
        if (!opcions.some((o) => o.valor === v)) opcions.push({ valor: v, text: textValor(dim, v), n: 0, kg: 0, seleccionat: true })
      }
      return { clau: dim, etiqueta: t(clauDimensio(dim)), opcions: ordenaOpcions(dim, opcions), oberta: OBERTES.includes(dim) }
    }).filter((s) => s.opcions.length > 0)
  }, [facetes, fm.filtres, t, textValor])

  // --- Exporta a Excel -----------------------------------------------------------------------
  const [exportant, setExportant] = useState(false)
  async function exporta() {
    if (invertit) { toast.error(t('sort.err_periode')); return }
    setExportant(true)
    const id = toast.loading(t('sort.export_inici'))
    try {
      const f = JSON.parse(fm.clau) as SortidesFiltres
      const desde = f.desde ?? null
      const hasta = f.hasta ?? null
      // Solo lo filtrado, de 5.000 en 5.000; las espigolades y los envases, del mismo periodo.
      const [rs, rr, re, rv] = await Promise.all([
        carregaTotesSortides(f, ordre),
        carregaResumSortides(f, per),
        carregaEspigoladesPeriode(desde, hasta),
        carregaEnvasosPeriode(desde, hasta),
      ])
      if (!rs.ok || !rr.ok || !re.ok || !rv.ok) { toast.error(t('sort.export_err'), { id }); return }
      if (rs.data.length === 0) { toast.info(t('sort.export_buit'), { id }); return }
      const blob = await blobAnalisi({
        files: rs.data, resum: rr.data, espigolades: re.data, envasos: rv.data, filtres: xips.map(textXip),
      }, t)
      if (!blob) { toast.error(t('sort.export_err'), { id }); return }
      descarregarBlob(nomFitxerAnalisi(f, avuiLocal()), blob)
      toast.success(t('sort.export_ok', { n: rs.data.length }), { id })
    } finally {
      setExportant(false)
    }
  }

  // --- Lo que se pinta -----------------------------------------------------------------------
  const files = dades?.files ?? []
  const fila = canalOberta ? files.find((x) => x.canalizacion_id === canalOberta) : undefined
  const total = dades?.total ?? 0
  const nPagines = nombrePagines(total, MIDA_PAGINA)
  const pag = textPagina(pagina, files.length, total, MIDA_PAGINA)
  const buitKey = filtrat ? 'sort.no_match' : 'sort.empty'
  const resultats = pestanya === 'resum' ? (resum?.total.sortides ?? 0) : total
  const avui = avuiLocal()
  const rapidActiu = presetActiu(fm.filtres, avui)
  const panellObert = lg ? panell.desplegat : panell.fullaOberta

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <CardTitle>{t('sort.title')}</CardTitle>
          {!pestanyaPropia && (
            <Button variant="outline" className="h-11 shrink-0 whitespace-nowrap md:h-8" onClick={() => void exporta()}
              disabled={exportant} data-testid="es-exporta">
              <FileDown className="size-4" aria-hidden /> {t('sort.exporta')}
            </Button>
          )}
        </div>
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
            <div className="mt-2 flex min-w-0 gap-4">
              <PanellFiltres
                id="es-pf"
                lateral={lg}
                obert={panellObert}
                onObert={lg ? panell.setDesplegat : panell.setFullaOberta}
                textResultats={t('es2.veure_resultats', { n: resultats })}
                seccions={seccions}
                carregant={carregantFacetes}
                onCommuta={(dim, valor) => fm.commuta(dim as SortidesDimensio, valor)}
                cerca={{ valor: fm.filtres.cerca ?? '', placeholder: t('sort.search'), onCanvi: fm.posaCerca }}
                periode={{
                  etiqueta: t('sort.r_data'),
                  desde: fm.filtres.desde ?? '',
                  hasta: fm.filtres.hasta ?? '',
                  onCanvi: fm.posaRang,
                  rapids: PRESETS_PERIODE.map((p) => ({
                    clau: p,
                    text: t(clauPreset(p)),
                    actiu: rapidActiu === p,
                    onTria: () => {
                      if (rapidActiu === p) { fm.posaRang('', ''); return }
                      const r = rangPreset(p, avui)
                      fm.posaRang(r.desde, r.hasta)
                    },
                  })),
                }}
              />

              <div className="min-w-0 flex-1 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  {/* En móvil, el desplegable (orden o agrupación) baja a su propia fila, a todo el ancho. */}
                  <div className="order-1">
                    <BotoFiltres n={fm.actius} lateral={lg} obert={panellObert}
                      onClick={() => (lg ? panell.setDesplegat(!panell.desplegat) : panell.setFullaOberta(true))} />
                  </div>
                  {pestanya === 'sortides' && (
                    <>
                      <div className="order-3 w-full min-w-0 sm:order-2 sm:w-64">
                        <Desplegable id="es-ordre" mida="sm" value={ordre} aria-label={t('es2.ordena')}
                          onChange={(v) => posaParam('ordre', v === 'data_desc' ? null : llegeixOrdre(v))}
                          opcions={ORDRES.map((o) => ({ valor: o, text: t(clauOrdre(o)) }))} />
                      </div>
                      <div className="order-2 sm:order-3">
                        <MenuColumnes seleccio={cols.seleccio} amagades={amagades} visibles={visibles.length}
                          onCommuta={cols.commuta} onRestableix={cols.restableix} />
                      </div>
                    </>
                  )}
                  {pestanya === 'resum' && (
                    <div className="order-3 w-full min-w-0 sm:order-2 sm:w-72">
                      <Desplegable id="es-per" mida="sm" value={per} aria-label={t('sort.agrupa')}
                        onChange={(v) => posaParam('per', llegeixPer(v))}
                        opcions={AGRUPACIONS.map((a) => ({ valor: a, text: `${t('sort.agrupa')}: ${t(clauPer(a))}` }))} />
                    </div>
                  )}
                </div>
                <XipsFiltres
                  xips={xips.map((x) => {
                    const [a, b] = textXip(x)
                    return { id: x.id, text: x.tipus === 'cerca' ? b : `${a}: ${b}`, onTreu: () => fm.setFiltres((f) => treuXip(f, x)) }
                  })}
                  onNeteja={fm.neteja}
                />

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
              </div>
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

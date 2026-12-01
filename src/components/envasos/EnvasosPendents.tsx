// «Envasos pendents de retorn» (fase 3 de diciembre, 30-11-2026; feedback Dani & Sebas 3.5.A-C):
// la pestaña de «Entrades i sortides» (`?pestanya=envasos`) que sustituye el seguimiento de cajas
// del ARA. Una fila por entrega de una oferta con retorno de envases, con lo lliurat, lo retornat y
// lo pendiente, la fecha prevista y de quién son.
//
//   · Totales arriba (de TODO lo filtrado) y paginación de 25.
//   · Clicar la fila abre el detalle con los movimientos (`DialegEnvasos`, `?envasos=<id>`); los
//     iconos de la fila lo abren ya con «Registrar retorn» o «Corregir envasos» (`&accio=`).
//
// FILTROS UNIFICADOS (01-12-2026): el panel lateral de facetas (`LlistatAmbFiltres`, nace plegado,
// buscador siempre a la vista) sobre `envasos_seguiment` + `envasos_facetes`: estat, propietari,
// entitat, ofertant y producte, con contadores, y la fecha de recogida con periodos rápidos. Por
// defecto, «per retornar» (pendent + parcial), que se ve como chip. Se recuerda con la clave de la
// barra vieja (migrando lo guardado) y viaja en la URL con el prefijo `fe_` (la ruta lleva ya los
// `f_` de Sortides). Flechas en todas las cabeceras (orden en el servidor, `fe_ordre`; si no caben
// todas las columnas, también `SelectorOrdre`), columnas según el ANCHO MEDIDO y exportación a Excel y PDF de lo filtrado, en ese orden.
//
// Datos: `lib/envasosApi.ts` (solo el equipo); la definición, las columnas y el fichero,
// `lib/envasosLlistat.ts`; la página y las facetas, `hooks/useLlistatServidor`.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useT } from '../../lib/i18n'
import { avuiLocal, nombre } from '../../lib/format'
import { nombrePagines, textPagina } from '../../lib/llistatOfertes'
import { descarregarBlob } from '../../lib/tancament'
import { clauDe, rangsInvertits, type XipDef } from '../../lib/filtresDef'
import { partsXip, periodeDe, seccionsDe, textXipDe } from '../../lib/seccionsFiltres'
import { blobExcelLlistat, carregaTot, nomFitxer, textosExport, type ContextExport } from '../../lib/exportLlistat'
import { blobPdfLlistat } from '../../lib/pdfLlistat'
import { MIDA_PAGINA_ENVASOS, type FiltresEnvasos, type PaginaEnvasos } from '../../lib/envasos'
import {
  CLAU_FILTRES_ENVASOS, COLS_ORDRE_ENVASOS, DEF_FILTRES_ENVASOS, MIDA_EXPORT_ENVASOS, ORDRE_ENVASOS_PER_DEFECTE,
  PARAM_ORDRE_ENVASOS, TOPE_EXPORT_ENVASOS, clauColEnvasos, clauDimEnvasos, clauErrorLlistatEnvasos,
  defExportEnvasos, etiquetesFacetesEnvasos, nivellColumnesEnvasos, ordreServidorEnvasos, textOpcioEnvasos,
  textOrdreEnvasos, type FacetesEnvasos,
} from '../../lib/envasosLlistat'
import { carregaFacetesEnvasos, carregaSeguimentEnvasos } from '../../lib/envasosApi'
import type { EnvasosSeguimentFila } from '../../types'
import { useFiltresMultiples } from '../../hooks/useFiltresMultiples'
import { useLlistatServidor } from '../../hooks/useLlistatServidor'
import { useOrdreTaula } from '../../hooks/useOrdreTaula'
import { useDialegPerUrl } from '../../hooks/useDialegPerUrl'
import { useAmpleElement } from '../../hooks/useAmpleElement'
import CarregantSeccio from '../CarregantSeccio'
import LlistatAmbFiltres from '../filtres/LlistatAmbFiltres'
import BotonsExporta from '../exporta/BotonsExporta'
import SelectorOrdre from '../taula/SelectorOrdre'
import FranjaXifres from '../sortides/FranjaXifres'
import TaulaEnvasos, { type AccioEnvasos } from './TaulaEnvasos'
import DialegEnvasos from './DialegEnvasos'
import { Button } from '@/components/ui/button'

/** Las secciones del panel que se abren desplegadas. */
const OBERTES: readonly string[] = ['estat', 'propietari']
/** «Sin más filtros que el de por defecto»: la tabla vacía dice «no hi ha res pendent». */
const CLAU_PER_DEFECTE = clauDe(DEF_FILTRES_ENVASOS, DEF_FILTRES_ENVASOS.perDefecte ?? {})

function esAccio(v: string | null): v is AccioEnvasos {
  return v === 'retorn' || v === 'corregir'
}

export default function EnvasosPendents() {
  const { t } = useT()
  const [, setParams] = useSearchParams()

  // --- El detalle de una entrega, en la URL (`?envasos=<id>&accio=retorn|corregir`) ----------
  const dialeg = useDialegPerUrl(['envasos', 'accio'] as const)
  const obert = dialeg.valors.envasos
  const accio = esAccio(dialeg.valors.accio) ? dialeg.valors.accio : null
  // «Obre l'operació»: cierra este y abre la ficha de la salida, en UNA escritura de la URL.
  const obreOperacio = (id: string) => setParams((prev) => {
    const n = new URLSearchParams(prev)
    n.delete('envasos')
    n.delete('accio')
    n.set('canalitzacio', id)
    return n
  }, { replace: true, preventScrollReset: true })

  // --- Filtros y orden -----------------------------------------------------------------------
  const fm = useFiltresMultiples(CLAU_FILTRES_ENVASOS, DEF_FILTRES_ENVASOS, { url: true })
  // El estado genérico, ya normalizado con `DEF_FILTRES_ENVASOS`: es un `FiltresEnvasos`.
  const filtres = fm.filtres as FiltresEnvasos
  const invertit = rangsInvertits(DEF_FILTRES_ENVASOS, fm.filtres).length > 0
  const ord = useOrdreTaula({ cols: COLS_ORDRE_ENVASOS, perDefecte: ORDRE_ENVASOS_PER_DEFECTE, url: PARAM_ORDRE_ENVASOS })
  const ordreServ = ordreServidorEnvasos(ord.ordre)

  // --- La página (atada a filtros y orden) y las facetas, con espera --------------------------
  const llistat = useLlistatServidor<PaginaEnvasos, FacetesEnvasos>({
    clau: `${fm.clau}|${ordreServ ?? ''}`,
    clauFacetes: fm.clau,
    mida: MIDA_PAGINA_ENVASOS,
    errorPrevi: invertit ? 'env.err_rang' : null,
    clauError: clauErrorLlistatEnvasos,
    pagina: (offset, limit) => carregaSeguimentEnvasos(filtres, limit, offset, ordreServ),
    facetes: () => carregaFacetesEnvasos(filtres),
    etiquetesDe: etiquetesFacetesEnvasos,
  })
  const { dades, carregant, error: errorKey, pagina, anaAPagina, facetes, carregantFacetes, etiquetes } = llistat

  // Sube tras registrar, anular o corregir: todo se relee (también el total sin filtros).
  const [versio, setVersio] = useState(0)
  const recarregaLlistat = llistat.recarrega
  const recarrega = useCallback(() => { setVersio((v) => v + 1); recarregaLlistat() }, [recarregaLlistat])

  // --- El total sin filtros («Mostrant n de m»): una fila basta ------------------------------
  const [totalSenseFiltres, setTotalSenseFiltres] = useState<number | null>(null)
  useEffect(() => {
    let viu = true
    void carregaSeguimentEnvasos({}, 1, 0).then((r) => {
      if (viu && r.ok) setTotalSenseFiltres(r.data.total)
    })
    return () => { viu = false }
  }, [versio])

  // --- Textos de los filtros activos (chips y hoja «Filtres») ---------------------------------
  const textValor = useCallback((dim: string, valor: string | null, etiqueta?: string | null) =>
    textOpcioEnvasos(dim, valor, etiqueta || etiquetes[`${dim}:${valor ?? ''}`] || null, t), [etiquetes, t])
  const etiquetaDim = useCallback((dim: string) => t(clauDimEnvasos(dim)), [t])
  const parts = (x: XipDef): [string, string] =>
    partsXip(x, { etiqueta: etiquetaDim, text: textValor, etiquetaRang: () => t('env.c_data'), t })

  // --- Las secciones del panel ---------------------------------------------------------------
  const seccions = useMemo(
    () => seccionsDe(DEF_FILTRES_ENVASOS, facetes, fm.filtres, { etiqueta: etiquetaDim, text: textValor, obertes: OBERTES }),
    [facetes, fm.filtres, etiquetaDim, textValor],
  )
  const periode = periodeDe(DEF_FILTRES_ENVASOS, fm, 'periode', { t, etiqueta: t('env.c_data'), rapids: true, avui: avuiLocal() })

  // --- Exportar: TODO lo filtrado, en el orden de la tabla ------------------------------------
  const defExport = useMemo(() => defExportEnvasos(t), [t])
  async function totesLesFiles(): Promise<EnvasosSeguimentFila[]> {
    const files = await carregaTot<EnvasosSeguimentFila>(
      (limit, offset) => carregaSeguimentEnvasos(filtres, limit, offset, ordreServ).then((r) => (r.ok ? r.data : null)),
      { mida: MIDA_EXPORT_ENVASOS, tope: TOPE_EXPORT_ENVASOS },
    )
    if (!files) throw new Error('env_export')
    return files
  }
  function contextExport(): ContextExport {
    return {
      filtres: fm.xips.map((x) => { const [filtre, valor] = parts(x); return { filtre, valor } }),
      ordre: textOrdreEnvasos(ord.ordre, t),
      generat: new Date(),
      textos: textosExport(t),
    }
  }
  async function exporta(format: 'xlsx' | 'pdf'): Promise<number> {
    const files = await totesLesFiles()
    if (files.length === 0) return 0
    const ctx = contextExport()
    const blob = format === 'xlsx'
      ? await blobExcelLlistat(defExport, files, ctx)
      : await blobPdfLlistat(defExport, files, ctx)
    descarregarBlob(nomFitxer(defExport, format, ctx.generat), blob)
    return files.length
  }

  // --- Las columnas que caben en el ancho de ahora (el panel abierto se come una parte) --------
  const [refTaula, ampleTaula] = useAmpleElement()
  const nivell = nivellColumnesEnvasos(ampleTaula)

  // --- Lo que se pinta -----------------------------------------------------------------------
  const files = dades?.files ?? []
  const total = dades?.total ?? 0
  const nPagines = nombrePagines(total, MIDA_PAGINA_ENVASOS)
  const pag = textPagina(pagina, files.length, total, MIDA_PAGINA_ENVASOS)
  // Sin filtros o con solo el de por defecto (lo que falta por volver), «no hi ha res pendent».
  const buitKey = fm.actius > 0 && fm.clau !== CLAU_PER_DEFECTE ? 'env.no_match' : 'env.buit'
  const nResultats = errorKey ? null : dades ? total : null

  return (
    <div className="space-y-4" data-testid="env-pestanya">
      <p className="text-sm text-muted-foreground">{t('env.subtitle')}</p>
      <LlistatAmbFiltres
        id="env-pf"
        clauPanell={CLAU_FILTRES_ENVASOS}
        fm={fm}
        seccions={seccions}
        carregantFacetes={carregantFacetes}
        textXip={(x) => textXipDe(x, parts(x))}
        periodes={[periode]}
        cerca={{ placeholder: t('env.search'), testid: 'env-cerca' }}
        n={nResultats}
        total={totalSenseFiltres}
        eines={(
          <>
            <BotonsExporta n={nResultats} ambFiltres={fm.actius > 0}
              onExcel={() => exporta('xlsx')} onPdf={() => exporta('pdf')} />
            {/* Si no caben todas las columnas (ni sus flechas), el orden también como desplegable. */}
            {nivell < 3 && (
              <div className="order-3 w-full min-w-0 sm:order-none sm:w-72">
                <SelectorOrdre id="env-ordre" data-testid="env-ordre" className="w-full"
                  cols={COLS_ORDRE_ENVASOS.map((c) => ({ col: c.col, etiqueta: t(clauColEnvasos(c.col)) }))}
                  ordre={ord.ordre} onCanvi={ord.posa} perDefecte={ORDRE_ENVASOS_PER_DEFECTE} />
              </div>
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
                { clau: 'env-lliurats', etiqueta: t('env.x_lliurats'), valor: nombre(dades.totals.lliurats, 0) },
                { clau: 'env-retornats', etiqueta: t('env.x_retornats'), valor: nombre(dades.totals.retornats, 0) },
                { clau: 'env-pendents', etiqueta: t('env.x_pendents'), valor: nombre(dades.totals.pendents, 0) },
              ]} />
              <TaulaEnvasos files={files} buitKey={buitKey} carregant={carregant}
                ordre={ord.ordre} onAlterna={ord.alterna} nivell={nivell}
                onObre={(x, a) => dialeg.obre({ envasos: x.canalizacion_id, accio: a ?? null })} />
              {total > MIDA_PAGINA_ENVASOS && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2" data-testid="env-paginacio">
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

      <DialegEnvasos canalizacionId={obert} accio={accio}
        onAccio={(a) => dialeg.obre({ envasos: obert, accio: a })}
        onTanca={dialeg.tanca} onCanvi={recarrega} onObreOperacio={obreOperacio} />
    </div>
  )
}

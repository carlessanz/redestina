// «Interaccions i seguiment» (proceso 1.2 del cliente, 25-11-2026): la sección de Organitzacions
// que centraliza las interacciones del equipo con las entidades.
//
// No hay tabla nueva ni copia: son las MISMAS filas de `notes_internes` que se registran en la
// ficha de cada entidad (pestaña «Gestió interna»), donde el hilo se sigue viendo. Tres vistas,
// en `?vista=` (la URL limpia es «Pendents»):
//   · Pendents: los próximos pasos sin hacer, lo vencido primero (en `aviso`); «Fet» pide el
//     resultado (`DialegSeguimentFet`) y la fila pasa al Historial.
//   · Historial: todas las interacciones, la más reciente arriba, con su próximo paso y resultado.
//   · Previsions de producte: las interacciones con previsión, por fecha prevista. 🔴 Una
//     previsión NO crea oferta: la fila lleva a la ficha de la entidad.
// «Afegir interacció» abre el mismo formulario de la ficha (`FormulariInteraccio`) en un diálogo,
// con la entidad a elegir.
//
// FILTROS UNIFICADOS (01-12-2026): el panel lateral de «Entrades i sortides»
// (`LlistatAmbFiltres`, plegado de entrada, buscador siempre a la vista) sobre las RPC nuevas
// `interaccions_filtrades` (la página, con `p_ordre`) e `interaccions_facetes` (los contadores por
// opción y, en la misma llamada, los de las tres pestañas). Dos rangos de fechas: el de la
// interacción y el de la disponibilidad prevista. Los filtros viajan en la URL (`?f_tipus=…`) y se
// recuerdan con la clave de siempre (lo guardado por la barra de antes se traduce al entrar). El
// orden por columna también va en la URL (`?ordre=col.dir`) y vuelve al de la vista al cambiarla.
// Excel y PDF de la vista filtrada y ordenada, con la marca de uso interno y confirmación previa.
// 🔴 Nada de aquí sale por ningún canal (AGENTS §8); la descarga manual del equipo es la excepción.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useT } from '../../lib/i18n'
import { avuiLocal } from '../../lib/format'
import { descarregarBlob } from '../../lib/tancament'
import { nombrePagines, textPagina } from '../../lib/llistatOfertes'
import { rangsInvertits, type FiltresGen, type XipDef } from '../../lib/filtresDef'
import { partsXip, periodeDe, seccionsDe, textXipDe } from '../../lib/seccionsFiltres'
import { aParamServidor } from '../../lib/ordreTaula'
import { blobExcelLlistat, carregaTot, nomFitxer, textosExport, type ContextExport } from '../../lib/exportLlistat'
import { blobPdfLlistat } from '../../lib/pdfLlistat'
import {
  COLS_ORDRE_INTERACCIONS, DEF_INTERACCIONS, DIMENSIONS_INTERACCIONS, MIDA_PAGINA_INTERACCIONS, ORDRE_PER_DEFECTE_INTERACCIONS,
  RANG_DATA, RANG_PREVISIO, VISTES_INTERACCIONS,
  clauBuit, clauColOrdreInteraccions, clauDimInteraccions, clauErrorInteraccions, clauRangInteraccions, clauVista,
  ambColumnesOrdreAmagades, defExportInteraccions, llegeixFacetesInteraccions, llegeixPaginaInteraccions, llegeixVista, textOpcioInteraccions,
  type FacetesInteraccions,
} from '../../lib/interaccions'
import type { FilaInteraccio, PaginaInteraccions, VistaInteraccions } from '../../types'
import { useFiltresMultiples } from '../../hooks/useFiltresMultiples'
import { useLlistatServidor, type ResultatCrida } from '../../hooks/useLlistatServidor'
import { useOrdreTaula } from '../../hooks/useOrdreTaula'
import { useAmpleElement } from '../../hooks/useAmpleElement'
import CarregantSeccio from '../../components/CarregantSeccio'
import LlistatAmbFiltres from '../../components/filtres/LlistatAmbFiltres'
import SelectorOrdre from '../../components/taula/SelectorOrdre'
import BotonsExporta from '../../components/exporta/BotonsExporta'
import FormulariInteraccio from '../../components/fitxa/FormulariInteraccio'
import DialegSeguimentFet, { type SeguimentPerTancar } from '../../components/fitxa/DialegSeguimentFet'
import TaulaInteraccions from '../../components/interaccions/TaulaInteraccions'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'

/** La clave de lo recordado: la MISMA de la barra de antes (su versión 1 se traduce al entrar). */
const CLAU_FILTRES = 'equip-interaccions'
/** Filas por petición al exportar (el tope de `interaccions_filtrades`) y tope de filas. */
const MIDA_EXPORT = 1000
const TOPE_EXPORT = 20_000

/** La página de una vista, con la vista a la que pertenece (la tabla no mezcla columnas). */
type PaginaVista = PaginaInteraccions & { vista: VistaInteraccions }

/** Una página de una vista. Nunca lanza. */
async function carregaPagina(
  vista: VistaInteraccions, filtres: FiltresGen, ordre: string, limit: number, offset: number,
): Promise<ResultatCrida<PaginaVista>> {
  try {
    const { data, error } = await supabase.rpc('interaccions_filtrades', {
      p_vista: vista, p_filtres: filtres, p_ordre: ordre, p_limit: limit, p_offset: offset,
    })
    if (error) return { ok: false, missatge: error.message ?? '' }
    return { ok: true, data: { ...llegeixPaginaInteraccions(data), vista } }
  } catch (e) {
    return { ok: false, missatge: e instanceof Error ? e.message : String(e) }
  }
}

/** Las facetas de una vista y los totales de las tres. Nunca lanza. */
async function carregaFacetes(vista: VistaInteraccions, filtres: FiltresGen): Promise<ResultatCrida<FacetesInteraccions>> {
  try {
    const { data, error } = await supabase.rpc('interaccions_facetes', { p_vista: vista, p_filtres: filtres })
    if (error) return { ok: false, missatge: error.message ?? '' }
    return { ok: true, data: llegeixFacetesInteraccions(data) }
  } catch (e) {
    return { ok: false, missatge: e instanceof Error ? e.message : String(e) }
  }
}

export default function Interaccions() {
  const { t } = useT()

  // --- La vista, en la URL -----------------------------------------------------------------
  const [params, setParams] = useSearchParams()
  const vista = llegeixVista(params.get('vista'))
  const canviaVista = (v: string) => {
    const nova = llegeixVista(v)
    setParams((prev) => {
      const n = new URLSearchParams(prev)
      if (nova === 'pendents') n.delete('vista')
      else n.set('vista', nova)
      // Cada vista ordena por sus columnas: al cambiarla, vuelve a su orden de siempre.
      n.delete('ordre')
      return n
    }, { replace: true, preventScrollReset: true })
  }

  // --- Filtros y orden -------------------------------------------------------------------------
  const fm = useFiltresMultiples(CLAU_FILTRES, DEF_INTERACCIONS, { url: true })
  const filtres = fm.filtres
  const invertit = rangsInvertits(DEF_INTERACCIONS, filtres).length > 0
  const filtrat = fm.actius > 0
  const ordreTaula = useOrdreTaula<FilaInteraccio>({
    cols: COLS_ORDRE_INTERACCIONS[vista], perDefecte: ORDRE_PER_DEFECTE_INTERACCIONS[vista], url: 'ordre',
  })
  const ordre = ordreTaula.ordre
  const ordreServ = aParamServidor(ordre)

  // --- La página (atada a vista, filtros y orden) y las facetas, con espera --------------------
  const llistat = useLlistatServidor<PaginaVista, FacetesInteraccions>({
    clau: `${vista}|${fm.clau}|${ordreServ}`,
    clauFacetes: `${vista}|${fm.clau}`,
    mida: MIDA_PAGINA_INTERACCIONS,
    errorPrevi: invertit ? 'ixs.err_rang' : null,
    clauError: clauErrorInteraccions,
    pagina: (offset, limit) => carregaPagina(vista, filtres, ordreServ, limit, offset),
    facetes: () => carregaFacetes(vista, filtres),
    etiquetesDe: (f) => DIMENSIONS_INTERACCIONS.flatMap((d) =>
      (f.facetes[d] ?? []).map((o) => [`${d}:${o.valor ?? ''}`, o.etiqueta ?? ''] as const)),
  })
  const { dades, carregant, error: errorKey, pagina, anaAPagina, facetes, carregantFacetes, etiquetes } = llistat

  // --- Cuántas hay en cada vista sin filtros («Mostrant n de m») --------------------------------
  // Sube tras añadir una interacción o cerrar un seguimiento: todo se relee.
  const [versio, setVersio] = useState(0)
  const recarregaLlistat = llistat.recarrega
  const recarrega = useCallback(() => { setVersio((v) => v + 1); recarregaLlistat() }, [recarregaLlistat])
  const [totalsSenseFiltres, setTotalsSenseFiltres] = useState<FacetesInteraccions['comptes'] | null>(null)
  useEffect(() => {
    let viu = true
    void carregaFacetes('historial', {}).then((r) => { if (viu && r.ok) setTotalsSenseFiltres(r.data.comptes) })
    return () => { viu = false }
  }, [versio])

  // --- Textos de las opciones y de los chips ----------------------------------------------------
  const textValor = useCallback((dim: string, valor: string | null, etiqueta?: string | null) =>
    textOpcioInteraccions(dim, valor, etiqueta || etiquetes[`${dim}:${valor ?? ''}`] || null, t), [etiquetes, t])
  const etiquetaDim = useCallback((dim: string) => t(clauDimInteraccions(dim)), [t])
  const parts = useCallback((x: XipDef): [string, string] =>
    partsXip(x, { etiqueta: etiquetaDim, text: textValor, etiquetaRang: (r) => t(clauRangInteraccions(r)), t }),
  [etiquetaDim, textValor, t])

  const seccions = useMemo(
    () => seccionsDe(DEF_INTERACCIONS, facetes?.facetes, fm.filtres, { etiqueta: etiquetaDim, text: textValor, obertes: ['tipus', 'estat'] }),
    [facetes, fm.filtres, etiquetaDim, textValor],
  )
  const avui = avuiLocal()
  const periodes = [
    periodeDe(DEF_INTERACCIONS, fm, RANG_DATA, { t, etiqueta: t('ixs.r_data'), rapids: true, avui }),
    periodeDe(DEF_INTERACCIONS, fm, RANG_PREVISIO, { t, etiqueta: t('ixs.r_prev') }),
  ]

  // --- Exportar: la vista actual, filtrada y ordenada, todas las páginas ------------------------
  async function exporta(format: 'xlsx' | 'pdf'): Promise<number> {
    const files = await carregaTot<FilaInteraccio>(async (limit, offset) => {
      const r = await carregaPagina(vista, filtres, ordreServ, limit, offset)
      return r.ok ? r.data : null
    }, { mida: MIDA_EXPORT, tope: TOPE_EXPORT })
    if (!files) throw new Error('export_interaccions')
    if (files.length === 0) return 0
    const def = defExportInteraccions(vista, t)
    const ctx: ContextExport = {
      filtres: [
        { filtre: t('ixs.f_vista'), valor: t(clauVista(vista)) },
        ...fm.xips.map((x) => { const [filtre, valor] = parts(x); return { filtre, valor } }),
      ],
      ordre: t('ord.opcio', { col: t(clauColOrdreInteraccions(ordre.col)), dir: t(ordre.dir === 'asc' ? 'ord.asc' : 'ord.desc') }),
      generat: new Date(),
      textos: textosExport(t),
    }
    const blob = format === 'xlsx' ? await blobExcelLlistat(def, files, ctx) : await blobPdfLlistat(def, files, ctx)
    descarregarBlob(nomFitxer(def, format, ctx.generat), blob)
    return files.length
  }

  // --- Añadir y cerrar -----------------------------------------------------------------------
  const [nova, setNova] = useState(false)
  const [perTancar, setPerTancar] = useState<SeguimentPerTancar | null>(null)

  // --- Lo que se pinta -----------------------------------------------------------------------
  // Mientras llega la vista nueva, la tabla de la anterior se queda (atenuada) en vez de pintar
  // sus filas con las columnas de la otra; los recuentos solo valen si son de esta vista.
  const dadesVista = dades?.vista ?? vista
  const actual = dades && dades.vista === vista ? dades : null
  const files: FilaInteraccio[] = dades?.files ?? []
  const total = dades?.total ?? 0
  const nPagines = nombrePagines(total, MIDA_PAGINA_INTERACCIONS)
  const pag = textPagina(pagina, files.length, total, MIDA_PAGINA_INTERACCIONS)
  const buitKey = filtrat ? 'ixs.no_match' : clauBuit(vista)
  const comptes = facetes?.comptes ?? null
  const n = actual ? actual.total : null
  // «Ordena» como desplegable solo si alguna columna que ordena no cabe en el ancho de la tabla
  // (el del contenedor: con el panel abierto, también en escritorio).
  const [refCos, ampleCos] = useAmpleElement()
  const ordreAmagat = ambColumnesOrdreAmagades(dadesVista, ampleCos)
  const colsSelector = COLS_ORDRE_INTERACCIONS[vista].map((c) => ({ col: c.col, etiqueta: t(clauColOrdreInteraccions(c.col)) }))

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <CardTitle>{t('ixs.title')}</CardTitle>
          <Button className="h-11 shrink-0 whitespace-nowrap md:h-8" onClick={() => setNova(true)} data-testid="int-afegir">
            <Plus className="size-4" aria-hidden /> {t('ixs.afegir')}
          </Button>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">{t('ixs.subtitle')}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <Tabs value={vista} onValueChange={canviaVista}>
          {/* Tres pestañas: en móvil, el nombre corto de las previsiones para que quepan a 360 px.
              El contador de cada una, con todos los filtros puestos (`interaccions_facetes`). */}
          <TabsList className="w-full sm:w-fit">
            {VISTES_INTERACCIONS.map((v) => (
              <TabsTrigger key={v} value={v} className="px-1 sm:px-2" data-testid={`int-tab-${v}`}>
                {v === 'previsions' ? (
                  <>
                    <span className="hidden sm:inline">{t('ixs.tab_previsions')}</span>
                    <span className="sm:hidden">{t('ixs.tab_previsions_curt')}</span>
                  </>
                ) : t(clauVista(v))}
                <span className="text-xs tabular-nums text-muted-foreground" data-testid={`int-compte-${v}`}>
                  {comptes ? comptes[v] : ''}
                </span>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>

        <LlistatAmbFiltres
          id="int-pf"
          clauPanell={CLAU_FILTRES}
          fm={fm}
          seccions={seccions}
          carregantFacetes={carregantFacetes}
          textXip={(x) => textXipDe(x, parts(x))}
          periodes={periodes}
          cerca={{ placeholder: t('ixs.search'), testid: 'int-cerca' }}
          n={n}
          total={totalsSenseFiltres ? totalsSenseFiltres[vista] : null}
          eines={(
            <>
              <BotonsExporta n={n} ambFiltres={filtrat} usIntern
                onExcel={() => exporta('xlsx')} onPdf={() => exporta('pdf')} />
              {/* Con columnas escondidas (y sus flechas), el orden como desplegable. */}
              {ordreAmagat && (
                <SelectorOrdre id="int-ordre" cols={colsSelector} ordre={ordre} onCanvi={ordreTaula.posa}
                  perDefecte={ORDRE_PER_DEFECTE_INTERACCIONS[vista]} className="w-full" />
              )}
            </>
          )}
        >
          <div ref={refCos} className="min-w-0 space-y-3">
          {errorKey ? (
            <p className="text-sm text-error" role="alert">{t(errorKey)}</p>
          ) : !dades ? (
            <CarregantSeccio files={5} ambCapcalera={false} />
          ) : (
            <>
              <TaulaInteraccions vista={dadesVista} files={files} buitKey={buitKey}
                carregant={carregant} onFet={(x) => setPerTancar({ id: x.id, propera_accio: x.propera_accio })}
                ordre={ordre} onAlterna={ordreTaula.alterna} />
              {total > MIDA_PAGINA_INTERACCIONS && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2" data-testid="int-paginacio">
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
      </CardContent>

      <Dialog open={nova} onOpenChange={setNova}>
        <DialogContent className="max-h-[85dvh] overflow-y-auto" data-testid="int-dialeg">
          <DialogHeader>
            <DialogTitle>{t('ixs.afegir')}</DialogTitle>
            <DialogDescription>{t('ixs.afegir_d')}</DialogDescription>
          </DialogHeader>
          <FormulariInteraccio idPrefix="int-nova" estret onCancel={() => setNova(false)}
            onDesat={() => { setNova(false); recarrega() }} />
        </DialogContent>
      </Dialog>
      <DialegSeguimentFet seguiment={perTancar} onTanca={() => setPerTancar(null)} onFet={recarrega} />
    </Card>
  )
}

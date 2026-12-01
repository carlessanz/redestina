// El listado de ofertas del equipo.
//
// HASTA HOY SOLO ENSEÑABA LAS ACTIVAS, y esa era la única puerta: una oferta cerrada,
// cancelada o no colocada **no era accesible desde ninguna pantalla** de la aplicación.
// Desaparecía del listado el día que se resolvía y, con ella, su texto, sus respuestas y
// sus canalizaciones; para volver a verla había que conocer su UUID. Las pestañas de abajo
// no añaden una vista nueva: recuperan el archivo que ya existía en la base.
//
// EL BADGE SALE DE `etiquetaEstatOferta` (`procesOferta.ts`) y ya no de una copia local:
// había dos mapas idénticos —uno aquí, otro en el panel del productor— y dos sitios donde
// un estado nuevo podía caer en el color equivocado. La leyenda plegada explica los siete.
//
// ESBORRANYS (fase C del punto 3, 17-11-2026, fila 3.1.2): las ofertas a medio rellenar, del
// equipo (alta asistida) y de los productores, en su propia pestaña. No son ofertas todavía
// (no circulan, no tienen `E-…`). Abrir una lleva al formulario.
//
// PUNTOS 4-6, FASE 1 (19-11-2026):
//   · Cuatro pestañas —Per validar · Actives · Esborranys · Històric— y la pestaña vive en la
//     URL (`?tab=`, como Albarans), así que «atrás» desde el detalle vuelve a la misma.
//   · `no_colocada` es ACTIVA: todavía falta decir qué pasó con el producto.
//   · Bajo el badge, el PASO DEL PROCESO (`lib/llistatOfertes.ts`, que se apoya en `puntOferta`).
//   · Los kilos canalizados ya no suman las canalizaciones anuladas.
//
// COLUMNAS (fase 4, 25-11-2026; `TaulaOfertes`): disponibilidad · ofertante · producto (con los kg
// ofrecidos) · progreso · estado (badge y el paso debajo). La REFERENCIA no se enseña: vive en el
// detalle y el buscador la sigue encontrando.
//
// FILTROS UNIFICADOS (01-12-2026), lo que pidió Carles:
//   · El PANEL LATERAL de filtros (`LlistatAmbFiltres`), plegado al entrar, con multiselección y
//     contadores, el buscador siempre a la vista y los chips de lo activo.
//       - Pestañas vivas: todo en el navegador (`calculaFacetes` sobre las filas cargadas; cada
//         pestaña cuenta sobre las suyas). Dimensiones de `DEF_OFERTES`.
//       - Històric: en el servidor (`ofertes_historic_llistat` + `_facetes`, `useLlistatServidor`),
//         paginado de 25 en 25. Las opciones ya no salen de las 1.000 más recientes.
//     Lo recordado se lee con las claves de antes (`equip-ofertes`, `equip-ofertes-historic`).
//   · FLECHAS en todas las cabeceras (`CapOrdenable`): las vivas ordenan en el navegador
//     (`ordenaFiles`; «Disponibilitat» conserva `ordenaPerDisponibilitat`, vencidas arriba, que es
//     el orden por defecto); el Històric, en la base (por defecto, el último cierre arriba). El orden
//     va en la URL (`?ordre=`, `?ordre_h=`). Por debajo de `xl` (columnas escondidas), «Ordena».
//   · EXPORTAR a Excel y PDF (`BotonsExporta`) exactamente lo que se ve: en las vivas, las filas
//     filtradas y ordenadas que ya están en memoria; en el Històric, todas las páginas del resultado
//     filtrado (`carregaTotHistoric`), en el orden de la tabla.

import { useSearchParams } from 'react-router'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import type { ReactNode } from 'react'
import { supabase } from '../lib/supabase'
import { useT } from '../lib/i18n'
import { categoriaDeFamilia } from '../lib/filtresMercat'
import { modalitatsOferta } from '../lib/modalitats'
import { provinciesDe } from '../lib/territori'
import { useTerritori } from '../hooks/useTerritori'
import { etiquetaEstatOferta, llegendaOferta } from '../lib/procesOferta'
import { calculaFacetes, type DefClient } from '../lib/facetesClient'
import { rangsInvertits, type XipDef } from '../lib/filtresDef'
import { partsXip, periodeDe, seccionsDe, textXipDe } from '../lib/seccionsFiltres'
import { ordenaFiles, type Ordre } from '../lib/ordreTaula'
import { blobExcelLlistat, nomFitxer, textosExport, type ContextExport } from '../lib/exportLlistat'
import { blobPdfLlistat } from '../lib/pdfLlistat'
import { descarregarBlob } from '../lib/tancament'
import { avuiLocal } from '../lib/format'
import {
  CLAU_FILTRES_HISTORIC, CLAU_FILTRES_OFERTES, COLS_HISTORIC, DEF_HISTORIC, DEF_OFERTES, EQUIVALENCIES_ORDRE_HISTORIC,
  ESTATS_ACTIUS, ESTATS_REC_VIU, ETIQUETA_COL_OFERTES, ETIQUETA_DIM_OFERTES, MIDA_PAGINA_HISTORIC, OBERTES_OFERTES,
  ORDRE_HISTORIC_PER_DEFECTE, ORDRE_PER_DEFECTE, colsOfertes, defExportOfertes, llegeixPestanya, nombrePagines,
  nomOfertant, resumPerOferta, senseNulsTancats, textPagina, textValorOferta, tipusOperacioDe, vencudaSenseResoldre,
  type CanalLlistat, type FilaOfertaLlistat, type HistoricLlistat, type OpcioFacetaHistoric, type RecLlistat,
  type RespostaLlistat, type ResumOferta,
} from '../lib/llistatOfertes'
import { carregaFacetesHistoric, carregaHistoricOfertes, carregaTotHistoric } from '../lib/ofertesHistoricApi'
import { useFiltresMultiples } from '../hooks/useFiltresMultiples'
import { useLlistatServidor } from '../hooks/useLlistatServidor'
import { useOrdreTaula } from '../hooks/useOrdreTaula'
import LlegendaEstats from './proces/LlegendaEstats'
import { useMidesGrups } from '../hooks/useDisponibilitat'
import { useAmpleElement } from '../hooks/useAmpleElement'
import type { Excedente } from '../types'
import CarregantSeccio from './CarregantSeccio'
import LlistatAmbFiltres from './filtres/LlistatAmbFiltres'
import SelectorOrdre from './taula/SelectorOrdre'
import BotonsExporta from './exporta/BotonsExporta'
import TaulaOfertes from './TaulaOfertes'
import { useFotosOfertes } from './FotosOferta'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

interface Props {
  onOpen: (excedente: Excedente) => void
  /** Un botón de cabecera opcional: «Nova oferta» en el panel del equipo (05-10-2026). */
  accio?: ReactNode
}

/**
 * Cuánto se espera antes de recargar por un evento de Realtime (§12.5).
 *
 * Una sola acción del equipo escribe VARIAS filas seguidas —aprobar un interés toca
 * `canalizaciones` y `excedentes` en la misma transacción, y repartir una espigolada
 * inserta una canalización por lote—, así que con una recarga por evento la pantalla
 * pedía tres consultas completas por cada fila que cambiaba. Se coalescen: solo se
 * recarga una vez, tras el último evento de la ráfaga.
 *
 * ⚠️ No afecta a la carga inicial, que sigue siendo inmediata: el debounce vive solo en
 * el manejador de la suscripción.
 */
const ESPERA_RECARREGA_MS = 400

/** Las columnas del desplegable «Ordena» (vivas y Històric). */
const COLS_SELECTOR_VIVES = ['disponibilitat', 'ofertant', 'producte', 'progres', 'estat'] as const
const COLS_SELECTOR_HISTORIC = ['tancada', 'disponibilitat', 'ofertant', 'producte', 'progres', 'estat'] as const
/**
 * Desde este ancho del CONTENEDOR de la tabla se ven todas las columnas (`TaulaOfertes`: `@4xl` en
 * las vivas; `@6xl` en el Històric, por la disponibilidad); por debajo, «Ordena» como desplegable.
 */
const AMPLE_TOTES_VIVES = 896
const AMPLE_TOTES_HISTORIC = 1152

export default function OffersList({ onOpen, accio }: Props) {
  const { t } = useT()
  const [actives, setActives] = useState<FilaOfertaLlistat[]>([])
  const [esborranys, setEsborranys] = useState<FilaOfertaLlistat[]>([])
  const [resum, setResum] = useState<Record<string, ResumOferta>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  // Cada evento de Realtime sube la versión: el Històric la escucha para releer su página.
  const [versio, setVersio] = useState(0)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    // Las canalizaciones, las respuestas y el REC, SOLO de las ofertas activas (el filtro va
    // por el embebido `excedentes!inner`): son los hechos del paso del proceso.
    // ⚠️ Cada lista de columnas, en UN literal (§7).
    const [ofertas, canals, respostes, recs, esb] = await Promise.all([
      supabase.from('excedentes').select('*, productores(name, empresa)').in('estado', ESTATS_ACTIUS).order('created_at', { ascending: false }),
      supabase.from('canalizaciones')
        .select('excedente_id, estado, kg_confirmados, recollida_registrada_at, recollida_validada_at, recollida_retornada_at, excedentes!inner(estado)')
        .in('excedentes.estado', ESTATS_ACTIUS),
      supabase.from('oferta_respuestas')
        .select('excedente_id, estado, aprovacio, excedentes!inner(estado)')
        .in('excedentes.estado', ESTATS_ACTIUS),
      supabase.from('albaranes')
        .select('excedente_id, estado, numero_completo, entregado_at, excedentes!inner(estado)')
        .eq('tipo', 'REC')
        .in('estado', ESTATS_REC_VIU)
        .in('excedentes.estado', ESTATS_ACTIUS)
        .order('created_at', { ascending: false }),
      supabase.from('excedentes').select('*, productores(name, empresa)').eq('estado', 'esborrany').order('created_at', { ascending: false }),
    ])
    if (ofertas.error) { setError(ofertas.error.message); setActives([]) }
    else setActives((ofertas.data ?? []) as unknown as FilaOfertaLlistat[])
    setEsborranys((esb.data ?? []) as unknown as FilaOfertaLlistat[])
    // Si falla alguna de las tres, la fila se queda sin su línea de proceso, no sin la lista.
    setResum(resumPerOferta(
      (canals.data ?? []) as CanalLlistat[],
      (respostes.data ?? []) as RespostaLlistat[],
      (recs.data ?? []) as RecLlistat[],
    ))
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
    // Una ráfaga de eventos = una sola recarga, la de después del último (ESPERA_RECARREGA_MS).
    let temporitzador: ReturnType<typeof setTimeout> | undefined
    const recarrega = () => {
      if (temporitzador !== undefined) clearTimeout(temporitzador)
      temporitzador = setTimeout(() => {
        void load()
        setVersio((v) => v + 1)
      }, ESPERA_RECARREGA_MS)
    }
    const channel = supabase
      .channel('redestina-ofertas')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'excedentes' }, recarrega)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'canalizaciones' }, recarrega)
      .subscribe()
    return () => {
      // El timeout también se limpia al desmontar: si no, una recarga pendiente llamaría a
      // `load()` con el componente fuera y dejaría estado escrito sobre nada.
      if (temporitzador !== undefined) clearTimeout(temporitzador)
      void supabase.removeChannel(channel)
    }
  }, [load])

  // --- La pestaña, en la URL -------------------------------------------------------------
  const [params, setParams] = useSearchParams()
  const tabParam = params.get('tab')
  const pestanya = llegeixPestanya(tabParam)
  const enHistoric = pestanya === 'historic'
  // Lo último que escribió ESTA pantalla en `?tab=`. Si cambia por otro lado —el diálogo de
  // alta navega a `?tab=esborranys` sin desmontar la lista—, hay una fila nueva que leer.
  const ultimaPestanya = useRef(tabParam)
  useEffect(() => {
    if (tabParam === ultimaPestanya.current) return
    ultimaPestanya.current = tabParam
    void load()
  }, [tabParam, load])
  const canviaPestanya = (v: string) => {
    const p = llegeixPestanya(v)
    // `actives` es la de por defecto: sin parámetro, como Albarans con «tots».
    const valor = p === 'actives' ? null : p
    ultimaPestanya.current = valor
    setParams((prev) => {
      const nous = new URLSearchParams(prev)
      if (valor) nous.set('tab', valor)
      else nous.delete('tab')
      return nous
    }, { replace: true, preventScrollReset: true })
  }

  // --- Pestañas vivas: filtros, facetas y orden en el navegador ------------------------------
  const fm = useFiltresMultiples(CLAU_FILTRES_OFERTES, DEF_OFERTES)
  const territori = useTerritori()
  const kgViu = useCallback((o: FilaOfertaLlistat) => resum[o.id]?.kgCanalitzats ?? 0, [resum])
  const defClient = useMemo<DefClient<FilaOfertaLlistat>>(() => ({
    dims: [
      // La modalidad mira TODAS las de la oferta (`modalitats`), no solo la primera.
      { clau: 'modalitat', valor: (o) => modalitatsOferta(o) },
      { clau: 'tipus_operacio', valor: (o) => tipusOperacioDe(o) },
      { clau: 'estat', valor: (o) => o.estado },
      // Provincia y municipio (16-11-2026), del `municipi_ine` de la oferta y del catálogo.
      { clau: 'provincia', valor: (o) => provinciesDe(o.municipi_ine, o.comarca, territori.perComarca) },
      { clau: 'comarca', valor: (o) => o.comarca },
      { clau: 'municipi', valor: (o) => territori.nomMunicipi(o.municipi_ine) },
      { clau: 'categoria', valor: (o) => categoriaDeFamilia(o.familia) },
      { clau: 'producte', valor: (o) => o.producto },
      { clau: 'productor', valor: (o) => o.productor_id },
    ],
    rangs: [{ clau: 'disponibilitat', data: (o) => o.disponible_hasta }],
    // El buscador también encuentra por ofertante (20-11-2026) y por el nombre del estado.
    cerca: (o) => [o.id_excedente, o.producto, o.variedad, nomOfertant(o.productores), t(etiquetaEstatOferta(o.estado).key)],
  }), [territori, t])

  // Las columnas con su forma de leer y ordenar: dependen de los kilos (vencidas y progreso).
  const colsViu = useMemo(() => {
    const ara = new Date()
    return colsOfertes({
      kgDe: kgViu,
      // Las vencidas sin resolver, solo entre las activas (una esborrany no vence).
      vencuda: (o) => (ESTATS_ACTIUS as readonly string[]).includes(o.estado) && vencudaSenseResoldre(o, kgViu(o), ara),
    })
  }, [kgViu])
  const ordreViu = useOrdreTaula({ cols: colsViu, perDefecte: ORDRE_PER_DEFECTE, url: 'ordre' })

  const base = useMemo(() => ({
    // Las que esperan a que el equipo las valide (05-10-2026): son también activas, y esta
    // pestaña es a donde manda el badge del menú y la cola del tablero.
    validar: actives.filter((o) => o.estado === 'pendent_validacio'),
    actives,
    esborranys,
  }), [actives, esborranys])

  const grups = useMemo(() => {
    const una = (files: FilaOfertaLlistat[]) => {
      const r = calculaFacetes(files, defClient, DEF_OFERTES, fm.filtres)
      return { files: ordenaFiles(r.files, colsViu, ordreViu.ordre), facetes: senseNulsTancats(DEF_OFERTES, r.facetes) }
    }
    return { validar: una(base.validar), actives: una(base.actives), esborranys: una(base.esborranys) }
  }, [base, defClient, fm.filtres, colsViu, ordreViu.ordre])
  const grupActiu = pestanya === 'validar' ? grups.validar : pestanya === 'esborranys' ? grups.esborranys : grups.actives
  const baseActiva = pestanya === 'validar' ? base.validar : pestanya === 'esborranys' ? base.esborranys : base.actives

  // Los nombres de los ofertantes que hay en las filas (para la faceta y el chip).
  const nomsProductors = useMemo(() => {
    const m: Record<string, string> = {}
    for (const o of [...actives, ...esborranys]) {
      if (o.productor_id && !m[o.productor_id]) m[o.productor_id] = nomOfertant(o.productores)
    }
    return m
  }, [actives, esborranys])

  // --- El Històric, paginado y filtrado en el servidor ----------------------------------------
  const fh = useFiltresMultiples(CLAU_FILTRES_HISTORIC, DEF_HISTORIC)
  const ordreHist = useOrdreTaula({
    cols: COLS_HISTORIC, perDefecte: ORDRE_HISTORIC_PER_DEFECTE, url: 'ordre_h', equivalencies: EQUIVALENCIES_ORDRE_HISTORIC,
  })
  const invertitHist = rangsInvertits(DEF_HISTORIC, fh.filtres).length > 0
  const hist = useLlistatServidor<HistoricLlistat, Record<string, OpcioFacetaHistoric[]>>({
    clau: `${fh.clau}|${ordreHist.ordre.col}_${ordreHist.ordre.dir}`,
    clauFacetes: fh.clau,
    mida: MIDA_PAGINA_HISTORIC,
    // La página se lee siempre (el número de la pestaña); las facetas, solo en el Històric.
    facetesActives: enHistoric,
    errorPrevi: invertitHist ? 'sort.err_periode' : null,
    pagina: (offset, limit) => carregaHistoricOfertes(fh.filtres, ordreHist.ordre, limit, offset),
    facetes: () => carregaFacetesHistoric(fh.filtres),
    etiquetesDe: (f) => Object.entries(f).flatMap(([d, ops]) => ops.map((o) => [`${d}:${o.valor ?? ''}`, o.etiqueta ?? ''] as const)),
  })
  const recarregaHist = hist.recarrega
  useEffect(() => { if (versio > 0) recarregaHist() }, [versio, recarregaHist])
  const filesHist = hist.dades?.files
  const historic = useMemo(() => filesHist ?? [], [filesHist])
  const totalHist = hist.dades?.total ?? 0

  // La miniatura, con la misma regla que el resto de listas (fotoOferta.ts), firmada en lote para
  // todas las pestañas; y cuántas ofertas tiene el grupo multiproducto de cada fila.
  const ambHistoric = useMemo(() => [...actives, ...esborranys, ...historic], [actives, esborranys, historic])
  const foto = useFotosOfertes(ambHistoric)
  const mides = useMidesGrups(ambHistoric)

  // --- Textos del panel y de los chips (de la pestaña que se ve) ------------------------------
  const def = enHistoric ? DEF_HISTORIC : DEF_OFERTES
  const fmActiu = enHistoric ? fh : fm
  const etiquetaDim = useCallback((dim: string) => t(ETIQUETA_DIM_OFERTES[dim] ?? dim), [t])
  const etiquetesHist = hist.etiquetes
  const textValor = useCallback((dim: string, v: string | null, etiqueta?: string | null) => {
    if (dim === 'productor' && v) {
      const nom = etiqueta || (enHistoric ? etiquetesHist[`productor:${v}`] : nomsProductors[v])
      return textValorOferta(dim, v, t, nom)
    }
    return textValorOferta(dim, v, t, etiqueta)
  }, [t, enHistoric, etiquetesHist, nomsProductors])
  const facetesHist = useMemo(() => (hist.facetes ? senseNulsTancats(DEF_HISTORIC, hist.facetes) : null), [hist.facetes])
  const seccions = useMemo(
    () => seccionsDe(def, enHistoric ? facetesHist : grupActiu.facetes, fmActiu.filtres,
      { etiqueta: etiquetaDim, text: textValor, obertes: OBERTES_OFERTES }),
    [def, enHistoric, facetesHist, grupActiu.facetes, fmActiu.filtres, etiquetaDim, textValor],
  )
  const etiquetaRang = enHistoric ? t('off.r_tancament') : t('fl.r_disponibilitat')
  const parts = (x: XipDef): [string, string] =>
    partsXip(x, { etiqueta: etiquetaDim, text: (d, v) => textValor(d, v), etiquetaRang: () => etiquetaRang, t })
  const periode = periodeDe(def, fmActiu, enHistoric ? 'periode' : 'disponibilitat',
    { t, etiqueta: etiquetaRang, rapids: enHistoric, avui: avuiLocal() })

  // --- El orden de lo que se ve ----------------------------------------------------------------
  const ordre: Ordre = enHistoric ? ordreHist.ordre : ordreViu.ordre
  const textOrdre = (o: Ordre) =>
    t('ord.opcio', { col: t(ETIQUETA_COL_OFERTES[o.col] ?? o.col), dir: t(o.dir === 'asc' ? 'ord.asc' : 'ord.desc') })

  // --- Exportar: exactamente lo que se ve --------------------------------------------------------
  const kgHist = (o: FilaOfertaLlistat) => Number(o.kg_canalitzats ?? 0)
  const kgDe = enHistoric ? kgHist : kgViu
  async function filesExport(): Promise<FilaOfertaLlistat[]> {
    if (!enHistoric) return grupActiu.files
    const tot = await carregaTotHistoric(fh.filtres, ordreHist.ordre)
    if (!tot) throw new Error('historic')
    return tot
  }
  function contextExport(): ContextExport {
    return {
      filtres: fmActiu.xips.map(parts).map(([filtre, valor]) => ({ filtre, valor })),
      ordre: textOrdre(ordre),
      generat: new Date(),
      textos: textosExport(t),
    }
  }
  async function exporta(format: 'xlsx' | 'pdf'): Promise<number> {
    const files = await filesExport()
    if (files.length === 0) return 0
    const defExp = defExportOfertes(t, { pestanya, kgDe })
    const ctx = contextExport()
    const blob = format === 'xlsx' ? await blobExcelLlistat(defExp, files, ctx) : await blobPdfLlistat(defExp, files, ctx)
    descarregarBlob(nomFitxer(defExp, format, ctx.generat), blob)
    return files.length
  }

  // --- Lo que se pinta -------------------------------------------------------------------------
  const nVisibles = enHistoric
    ? (hist.dades && !hist.error ? totalHist : null)
    : (loading || error ? null : grupActiu.files.length)
  const nTotal = enHistoric ? (hist.dades?.total_sense_filtres ?? null) : (loading ? null : baseActiva.length)
  const filtrat = fmActiu.actius > 0
  const pag = textPagina(hist.pagina, historic.length, totalHist)
  const nPagines = nombrePagines(totalHist)
  const colsSelector = (enHistoric ? COLS_SELECTOR_HISTORIC : COLS_SELECTOR_VIVES)
    .map((col) => ({ col, etiqueta: t(ETIQUETA_COL_OFERTES[col]) }))
  const buitViu = (k: string) => (filtrat ? 'off.no_match' : k)

  const taula = (files: readonly FilaOfertaLlistat[], buitKey: string, ambPas: boolean) => (
    <TaulaOfertes files={files} buitKey={buitKey} kgDe={kgViu} ambPas={ambPas} historic={false} resum={resum}
      ordre={ordreViu.ordre} onAlterna={ordreViu.alterna} onOpen={onOpen} foto={foto} mides={mides} />
  )
  const carregantViu = loading && actives.length === 0 && esborranys.length === 0
  // El ancho real de la tabla (el panel de filtros abierto se come 256 px que la ventana no ve).
  const [refTaula, ampleTaula] = useAmpleElement()
  const ambAmagades = ampleTaula > 0 && ampleTaula < (enHistoric ? AMPLE_TOTES_HISTORIC : AMPLE_TOTES_VIVES)

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <CardTitle>{t('off.title_all')}</CardTitle>
          {accio}
        </div>
        <p className="mt-1 text-sm text-muted-foreground">{t('off.subtitle_all')}</p>
        <LlegendaEstats items={llegendaOferta()} />
      </CardHeader>
      <CardContent className="space-y-4">
        <Tabs value={pestanya} onValueChange={canviaPestanya}>
          {/* A 360 px cuatro etiquetas con su cifra no caben: la lista scrollea sola en vez de
              empujar la página entera hacia la derecha. */}
          <div className="min-w-0 overflow-x-auto">
            <TabsList>
              <TabsTrigger value="validar">{t('off.tab_validar', { n: grups.validar.files.length })}</TabsTrigger>
              <TabsTrigger value="actives">{t('off.tab_active', { n: grups.actives.files.length })}</TabsTrigger>
              <TabsTrigger value="esborranys">{t('off.tab_esborranys', { n: grups.esborranys.files.length })}</TabsTrigger>
              <TabsTrigger value="historic">{t('off.tab_historic', { n: totalHist })}</TabsTrigger>
            </TabsList>
          </div>

          <div className="mt-2">
            <LlistatAmbFiltres
              id={enHistoric ? 'off-hist' : 'off'}
              clauPanell="equip-ofertes"
              fm={fmActiu}
              seccions={seccions}
              carregantFacetes={enHistoric ? hist.carregantFacetes : false}
              textXip={(x) => textXipDe(x, parts(x))}
              periodes={[periode]}
              cerca={{ placeholder: t(enHistoric ? 'off.search_historic' : 'off.search') }}
              n={nVisibles}
              total={nTotal}
              eines={(
                <>
                  {/* Con columnas escondidas (por el ancho de la tabla), el orden también como desplegable. */}
                  {ambAmagades && (
                    <SelectorOrdre id={enHistoric ? 'off-hist-ordena' : 'off-ordena'} className="w-full min-w-0 sm:w-auto"
                      cols={colsSelector} ordre={ordre}
                      onCanvi={enHistoric ? ordreHist.posa : ordreViu.posa}
                      perDefecte={enHistoric ? ORDRE_HISTORIC_PER_DEFECTE : ORDRE_PER_DEFECTE} />
                  )}
                  <BotonsExporta n={nVisibles} ambFiltres={filtrat}
                    onExcel={() => exporta('xlsx')} onPdf={() => exporta('pdf')} />
                </>
              )}
            >
              {/* `@container`: las columnas de `TaulaOfertes` se esconden por el ancho de aquí. */}
              <div ref={refTaula} className="@container min-w-0">
                <TabsContent value="validar" className="space-y-2">
                  <p className="text-sm text-muted-foreground">{t('off.validar_hint')}</p>
                  {carregantViu ? <CarregantSeccio files={5} ambCapcalera={false} />
                    : error ? <p className="text-sm text-error">{t('c.load_error')}</p>
                      : taula(grups.validar.files, buitViu('off.empty_validar'), true)}
                </TabsContent>
                <TabsContent value="actives" className="space-y-2">
                  {carregantViu ? <CarregantSeccio files={5} ambCapcalera={false} />
                    : error ? <p className="text-sm text-error">{t('c.load_error')}</p>
                      : taula(grups.actives.files, buitViu('off.empty_active'), true)}
                </TabsContent>
                <TabsContent value="esborranys" className="space-y-2">
                  <p className="text-sm text-muted-foreground">{t('off.esborranys_hint')}</p>
                  {carregantViu ? <CarregantSeccio files={5} ambCapcalera={false} />
                    : error ? <p className="text-sm text-error">{t('c.load_error')}</p>
                      : taula(grups.esborranys.files, buitViu('off.empty_esborranys'), false)}
                </TabsContent>
                <TabsContent value="historic" className="space-y-2">
                  <p className="text-sm text-muted-foreground">{t('off.historic_hint')}</p>
                  {hist.error
                    ? <p className="text-sm text-error" role="alert">{t(hist.error)}</p>
                    : !hist.dades
                      ? <CarregantSeccio files={5} ambCapcalera={false} />
                      : (
                        <TaulaOfertes files={historic} buitKey={filtrat ? 'off.no_match' : 'off.empty_historic'} kgDe={kgHist}
                          ambPas={false} historic resum={resum} ordre={ordreHist.ordre} onAlterna={ordreHist.alterna}
                          onOpen={onOpen} foto={foto} mides={mides} carregant={hist.carregant} />
                      )}
                  {!hist.error && totalHist > MIDA_PAGINA_HISTORIC && (
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2" data-testid="paginacio-historic">
                      <span className="text-sm text-muted-foreground tabular-nums" aria-live="polite">
                        {t('off.pag_rang', { a: pag.a, b: pag.b, total: pag.total })}
                      </span>
                      <div className="flex gap-2">
                        <Button variant="outline" className="h-11 shrink-0 whitespace-nowrap md:h-8" disabled={hist.pagina === 0 || hist.carregant}
                          onClick={() => hist.anaAPagina(hist.pagina - 1)}>
                          <ChevronLeft className="size-4" aria-hidden /> {t('off.pag_anterior')}
                        </Button>
                        <Button variant="outline" className="h-11 shrink-0 whitespace-nowrap md:h-8" disabled={hist.pagina >= nPagines - 1 || hist.carregant}
                          onClick={() => hist.anaAPagina(hist.pagina + 1)}>
                          {t('off.pag_seguent')} <ChevronRight className="size-4" aria-hidden />
                        </Button>
                      </div>
                    </div>
                  )}
                </TabsContent>
              </div>
            </LlistatAmbFiltres>
          </div>
        </Tabs>
      </CardContent>
    </Card>
  )
}

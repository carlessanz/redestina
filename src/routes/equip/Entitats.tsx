// El listado «Entitats» del equipo (plan 1, rebanada 1C, D1): una fila por ORGANIZACIÓN, con
// su papel o doble papel, sobre `v_entitats_llistat`. Sustituye a los dos listados de antes
// («Entitats productores» / «Entitats receptores», uno por tabla).
//
// FILTROS UNIFICADOS (01-12-2026): el panel lateral de filtros (`LlistatAmbFiltres`, nace
// plegado) con multiselección y contadores calculados en el navegador (`calculaFacetes`: son
// cientos de filas y ya están todas cargadas, deuda §12.5). Dimensiones: papel, estado, provincia,
// zona, municipio, tipo de entidad, cuenta y seguimiento; el buscador, siempre a la vista.
//   · «Estat» es el ESTADO CRM (Plan 2, B1, 10-11-2026): Potencial · En desenvolupament · Actiu ·
//     Inactiu. Con UN solo papel marcado manda el estado de ese papel; sin papel o con los dos, el
//     de la organización (`v_entitats_llistat.estat_crm`). **Por defecto solo `actiu`** (P10 del
//     plan 1): sale como chip y el recuento «Mostrant N de M» lo dice.
//   · El papel es una dimensión de verdad: una organización con doble rol cuenta en los dos.
//   · `?rol=ofertant|receptor` en la URL fija el papel al llegar (es a donde redirigen
//     `/equip/productors` y las tarjetas del tablero): alias que FUSIONA, pisa solo el papel de
//     lo recordado. Los filtros no se escriben en la URL (como antes): se recuerdan en este
//     navegador con la misma clave de siempre (`equip-entitats-crm`; lo guardado por la barra
//     vieja se lee y se traduce a listas).
//
// ORDEN: flechas en todas las cabeceras (`CapOrdenable`); las dos tablas (prueba y resto)
// comparten un solo orden, que vive en la URL (`?ordre=col.dir`). Por defecto, por nombre (como
// antes). Si el contenedor no da para todas las columnas, el desplegable «Ordena» las ofrece.
//
// EXPORTAR (`BotonsExporta`, con el aviso «S'exportaran N files…»): exactamente lo que se ve
// (filtros y buscador), en el orden de la pantalla (prueba primero, como las tablas).
//   · Excel (Plan 2 B3, 10-11-2026; D10, todo el equipo): el formato de la PLANTILLA del
//     importador (`lib/exportEntitats.ts`), para completarlo fuera y volver a subirlo
//     (exportar → reimportar = `sense_canvis`).
//   · PDF: las columnas de la tabla (`blobPdfLlistat`).
//
// Como los listados de siempre: arriba las de prueba, «Missatge» y «Correu» por fila (iconos).
// «Darrer contacte» es la nota interna más reciente (1F, `notes_internes`). «Importa des
// d'Excel» (06-11-2026, solo super_admin) lleva al importador, `/equip/entitats/importa`.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'
import { Download, Eye, FileSpreadsheet, Mail, MessageCircle, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { useT } from '../../lib/i18n'
import { useAppContext, useCanals, useWhatsappActiu } from '../../hooks/useAppContext'
import { motiuCanal } from '../../lib/canals'
import { assegurarContacte, pendentsPerTelefon } from '../../lib/contactes'
import { avuiLocal, dataCurta } from '../../lib/format'
import { estatSeguiment, faTemps } from '../../lib/notesInternes'
import { ESTATS_CRM, classeEstatCrm, estatPerFiltre } from '../../lib/estatCrm'
import { ambComunicacions, csvConsentiments, filesExport, llistaConsentiments } from '../../lib/consentiments'
import { descarregarBlob, descarregarText } from '../../lib/tancament'
import { carregaExportacio } from '../../lib/importacions'
import { MAX_FILES } from '../../lib/importEntitats'
import { blobExportacio, enOrdre, nomFitxerExportacio } from '../../lib/exportEntitats'
import { carregaMunicipis, llistesTerritori } from '../../lib/municipis'
import { provinciesDe } from '../../lib/territori'
import { useTerritori } from '../../hooks/useTerritori'
import { carregaTipusActivitat } from '../../lib/organitzacio'
import { dimDe, type DefinicioFiltres, type FiltresGen, type XipDef } from '../../lib/filtresDef'
import { calculaFacetes, type DefClient, type FacetaClient } from '../../lib/facetesClient'
import { partsXip, seccionsDe, textXipDe } from '../../lib/seccionsFiltres'
import { ordenaFiles, type ColOrdre, type Ordre } from '../../lib/ordreTaula'
import { nomFitxer, textosExport, type ContextExport, type DefExport } from '../../lib/exportLlistat'
import { blobPdfLlistat } from '../../lib/pdfLlistat'
import { useFiltresMultiples } from '../../hooks/useFiltresMultiples'
import { useOrdreTaula, type OrdreTaula } from '../../hooks/useOrdreTaula'
import { useAmpleElement } from '../../hooks/useAmpleElement'
import LlistatAmbFiltres from '../../components/filtres/LlistatAmbFiltres'
import CapOrdenable from '../../components/taula/CapOrdenable'
import SelectorOrdre from '../../components/taula/SelectorOrdre'
import BotonsExporta from '../../components/exporta/BotonsExporta'
import BotoIcona from '../../components/BotoIcona'
import { FilaClicable, TitolFila } from '../../components/FilaClicable'
import DialegCorreu, { type DestinatariCorreu } from '../../components/DialegCorreu'
import type { EntitatLlistat } from '../../types'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'

const COLS = 'id, nom_comercial, razon_social, nif, persona_contacte, email, telefono, poblacion, comarca, municipio_ine, productor_id, entidad_id, es_generadora, es_receptora, productor_activo, entidad_activo, activa, tipo_receptor, tipus_activitat, te_compte, compte_estat, canal_preferido, created_at, es_test, rebutjada, modalitats_interes, prioritat, conveni_productor, conveni_entitat, darrera_activitat, darrer_contacte_at, darrer_contacte_canal, seguiments_pendents, propera_seguiment, productor_estat_crm, entidad_estat_crm, estat_crm'

const soloDigitos = (s: string | null) => (s ?? '').replace(/\D/g, '')

/** La clave de lo recordado: la misma de la barra de antes (`useFiltresMultiples` lee su versión 1). */
const CLAU_FILTRES = 'equip-entitats-crm'
const ROLS = ['ofertant', 'receptor'] as const
const SEGUIMENTS = ['vencut', 'avui', 'pendent', 'cap'] as const

/** Los filtros del listado (constante de módulo: `useFiltresMultiples` la compara por identidad). */
const DEF_ENTITATS: DefinicioFiltres = {
  dimensions: [
    // `?rol=` (tablero, `/equip/productors`) pisa solo el papel de lo recordado.
    { clau: 'rol', tipus: 'tancada', valors: ROLS, urlAlias: { param: 'rol', fusiona: true } },
    { clau: 'estat', tipus: 'tancada', valors: ESTATS_CRM },
    { clau: 'provincia', tipus: 'oberta' },
    { clau: 'comarca', tipus: 'oberta' },
    { clau: 'municipi', tipus: 'oberta' },
    { clau: 'tipus', tipus: 'oberta' },
    { clau: 'compte', tipus: 'oberta' },
    // Los seguimientos del CRM (1.5): con alguno vencido, para hoy, pendiente o sin ninguno.
    { clau: 'seguiment', tipus: 'tancada', valors: SEGUIMENTS },
  ],
  // Sin rango de fechas: el listado no tiene ninguna que filtrar.
  rangs: [],
  perDefecte: { estat: ['actiu'] },
}

/** Las secciones que se abren desplegadas. */
const OBERTES = ['rol', 'estat'] as const

/** El nombre de cada dimensión (literales: los ve `tests/cobertura.test.ts`). */
const ETIQUETA_DIM: Record<string, string> = {
  rol: 'fl.d_rol', estat: 'fl.d_estat', provincia: 'fl.d_provincia', comarca: 'fl.d_comarca',
  municipi: 'fl.d_municipi', tipus: 'fl.d_tipus', compte: 'fl.d_compte', seguiment: 'fl.d_seguiment',
}

/** El papel marcado si es UNO solo (entonces manda su estado CRM); si no, ninguno. */
function rolUnic(f: FiltresGen): string | undefined {
  const r = f.rol
  return Array.isArray(r) && r.length === 1 && r[0] ? r[0] : undefined
}

/** Cómo van los seguimientos de una entidad: el más próximo decide si hay alguno vencido. */
function seguimentDe(e: EntitatLlistat): 'vencut' | 'avui' | 'pendent' | 'cap' {
  if (!e.propera_seguiment || e.seguiments_pendents === 0) return 'cap'
  const estat = estatSeguiment(e.propera_seguiment, avuiLocal(), false)
  return estat === 'previst' || estat === 'fet' ? 'pendent' : estat
}

/** El nombre que se ve (y por el que se ordena). */
function nomDe(e: EntitatLlistat): string {
  return e.nom_comercial || e.razon_social || e.persona_contacte || '—'
}

/** Cuántos convenios le faltan (0 = los tiene todos). */
function convenisQueFalten(e: EntitatLlistat): number {
  return Number(e.es_generadora && !e.conveni_productor) + Number(e.es_receptora && !e.conveni_entitat)
}

/** Las columnas que ordenan (todas menos «Accions»). */
const COLS_ORDRE: readonly ColOrdre<EntitatLlistat>[] = [
  { col: 'nom', tipus: 'text', valor: nomDe },
  // Ofertant, después las de doble papel y al final Receptor.
  { col: 'rols', tipus: 'nombre', primer: 'asc', valor: (e) => (e.es_generadora && e.es_receptora ? 1 : e.es_generadora ? 0 : e.es_receptora ? 2 : null) },
  { col: 'nif', tipus: 'text', valor: (e) => e.nif },
  { col: 'poblacio', tipus: 'text', valor: (e) => e.poblacion },
  { col: 'compte', tipus: 'text', valor: (e) => e.compte_estat },
  // Primero las que tienen todos los convenios.
  { col: 'conveni', tipus: 'nombre', primer: 'asc', valor: convenisQueFalten },
  { col: 'activitat', tipus: 'data', valor: (e) => e.darrera_activitat },
  { col: 'contacte', tipus: 'data', valor: (e) => e.darrer_contacte_at },
]
/** El orden de siempre: por nombre. */
const ORDRE_PER_DEFECTE: Ordre = { col: 'nom', dir: 'asc' }
/** Desde este ancho del contenedor (`@4xl` = 56rem) se ven todas las columnas; por debajo, «Ordena» como desplegable. */
const AMPLE_TOTES = 896
/** Las etiquetas de las columnas (literales). */
const ETIQUETA_COL: Record<string, string> = {
  nom: 'el.c_name', rols: 'el.c_rols', nif: 'el.c_nif', poblacio: 'el.c_town', compte: 'el.c_compte',
  conveni: 'el.c_conveni', activitat: 'el.c_activitat', contacte: 'el.c_contacte',
}

export default function Entitats() {
  const { t, lang } = useT()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const waActiu = useWhatsappActiu()
  // «Importa des d'Excel» (06-11-2026): solo el super_admin (la RPC también lo exige).
  const esSuperAdmin = useAppContext().ctx?.esSuperAdmin ?? false
  // Con el correo apagado (§8) «Correu» desaparece, como «Missatge» con WhatsApp apagado.
  const motiuEmail = motiuCanal(useCanals(), 'email')
  const [correuA, setCorreuA] = useState<DestinatariCorreu | null>(null)
  const [files, setFiles] = useState<EntitatLlistat[]>([])
  const [loading, setLoading] = useState(true)
  const [exportant, setExportant] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // El ancho del contenedor de las tablas: decide si hace falta el desplegable «Ordena».
  const [refTaules, ampleTaules] = useAmpleElement()
  const [unanswered, setUnanswered] = useState<Record<string, number>>({})

  useEffect(() => {
    let cancelled = false
    supabase.from('v_entitats_llistat').select(COLS).order('nom_comercial', { ascending: true })
      .then(({ data, error: loadError }) => {
        if (cancelled) return
        if (loadError) setError(loadError.message)
        else setFiles((data ?? []) as EntitatLlistat[])
        setLoading(false)
      })
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    let cancelled = false
    // Los pendientes los cuenta la BASE (§12.5); un mensaje nuevo invalida la cuenta.
    const recompta = () => { void pendentsPerTelefon().then((c) => { if (!cancelled) setUnanswered(c) }) }
    recompta()
    const channel = supabase
      .channel('wa-messages-entitats')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'wa_messages' }, () => recompta())
      .subscribe()
    return () => { cancelled = true; void supabase.removeChannel(channel) }
  }, [])

  // --- Filtros ---------------------------------------------------------------------------------
  const fm = useFiltresMultiples(CLAU_FILTRES, DEF_ENTITATS)
  // `?rol=` fija el papel al llegar (el alias ya lo aplica al montar); si cambia con la pantalla
  // abierta (un enlace a la misma ruta), se vuelve a aplicar, como hacía la barra de antes.
  const rolUrl = params.get('rol')
  const { posaValors } = fm
  useEffect(() => {
    if (rolUrl === 'ofertant' || rolUrl === 'receptor') posaValors('rol', [rolUrl])
  }, [rolUrl, posaValors])

  // Provincia y municipio (16-11-2026), del `municipio_ine` de la ficha y del catálogo; sin él,
  // la provincia sale de la comarca y el municipio no se sabe.
  const territori = useTerritori()
  const defClient = useMemo<DefClient<EntitatLlistat>>(() => ({
    dims: [
      // Una organización con doble rol cuenta en los dos.
      { clau: 'rol', valor: (e) => [e.es_generadora ? 'ofertant' : null, e.es_receptora ? 'receptor' : null].filter((x): x is string => x !== null) },
      { clau: 'estat', valor: (e, f) => estatPerFiltre(e, rolUnic(f)) },
      { clau: 'provincia', valor: (e) => provinciesDe(e.municipio_ine, e.comarca, territori.perComarca) },
      { clau: 'comarca', valor: (e) => e.comarca },
      { clau: 'municipi', valor: (e) => territori.nomMunicipi(e.municipio_ine) },
      { clau: 'tipus', valor: (e) => e.tipo_receptor },
      { clau: 'compte', valor: (e) => e.compte_estat },
      { clau: 'seguiment', valor: (e) => seguimentDe(e) },
    ],
    cerca: (e) => [e.nom_comercial, e.razon_social, e.nif, e.persona_contacte, e.poblacion, e.comarca, e.telefono, e.email],
  }), [territori])

  const { files: filtrades, facetes } = useMemo(() => {
    const r = calculaFacetes(files, defClient, DEF_ENTITATS, fm.filtres)
    // En las listas cerradas «sense valor» no se puede marcar: no se ofrece.
    const netes: Record<string, FacetaClient[]> = {}
    for (const [dim, opcions] of Object.entries(r.facetes)) {
      const d = dimDe(DEF_ENTITATS, dim)
      netes[dim] = d?.tipus === 'tancada' ? opcions.filter((o) => o.valor !== null) : opcions
    }
    return { files: r.files, facetes: netes }
  }, [files, defClient, fm.filtres])

  // --- Orden (compartido por las dos tablas) ------------------------------------------------
  const ordre = useOrdreTaula({ cols: COLS_ORDRE, perDefecte: ORDRE_PER_DEFECTE, url: 'ordre' })
  const { test, resto } = useMemo(() => {
    const test: EntitatLlistat[] = []
    const resto: EntitatLlistat[] = []
    for (const e of ordenaFiles(filtrades, COLS_ORDRE, ordre.ordre)) (e.es_test ? test : resto).push(e)
    return { test, resto }
  }, [filtrades, ordre.ordre])
  // Lo que se ve, en el orden en que se ve (lo que se exporta).
  const visibles = useMemo(() => [...test, ...resto], [test, resto])

  // --- Textos de los filtros (secciones, chips, cabecera del PDF) ------------------------------
  const etiquetaDim = useCallback((dim: string) => t(ETIQUETA_DIM[dim] ?? dim), [t])
  const textValor = useCallback((dim: string, v: string | null) => {
    if (v === null) return t('pf.sense_valor')
    if (dim === 'rol' || dim === 'estat') return t(`fl.v_${v}`)
    if (dim === 'tipus') return t(`org.tr_${v}`)
    if (dim === 'compte') return t(`ef.compte_${v}`)
    if (dim === 'seguiment') return t(`el.seg_${v}`)
    return v
  }, [t])
  const seccions = useMemo(
    () => seccionsDe(DEF_ENTITATS, facetes, fm.filtres, { etiqueta: etiquetaDim, text: textValor, obertes: OBERTES }),
    [facetes, fm.filtres, etiquetaDim, textValor],
  )
  const parts = (x: XipDef): [string, string] =>
    partsXip(x, { etiqueta: etiquetaDim, text: textValor, etiquetaRang: () => '', t })

  function conveni(e: EntitatLlistat): { text: string; ok: boolean } {
    const papers = Number(e.es_generadora) + Number(e.es_receptora)
    const falten = convenisQueFalten(e)
    if (falten === 0) return { text: t('c.yes'), ok: true }
    if (falten === papers) return { text: t('el.conveni_cap'), ok: false }
    const te = e.conveni_productor ? t('ef.paper_ofertant') : t('ef.paper_receptor')
    return { text: t('el.conveni_part', { rol: te.toLowerCase() }), ok: false }
  }
  const rolsDe = (e: EntitatLlistat) => [e.es_generadora && t('ef.paper_ofertant'), e.es_receptora && t('ef.paper_receptor')]
    .filter(Boolean).join(' · ')
  const contacteDe = (e: EntitatLlistat) => {
    const c = e.darrer_contacte_at ? faTemps(e.darrer_contacte_at) : null
    return c
      ? [t(c.clau, { n: c.n }), e.darrer_contacte_canal && t(`ni.canal_${e.darrer_contacte_canal}`)].filter(Boolean).join(' · ')
      : t('el.contacte_mai')
  }

  // El criterio de las tablas (03-11-2026, AGENTS.md §2): cabe sin scroll horizontal a 360 px.
  // Quedan siempre el nombre —con sus marcas y, debajo, la persona de contacto, la población y el
  // papel— y las acciones. Las demás columnas salen según el ancho del CONTENEDOR de la tabla
  // (`@container`), no de la ventana: el panel de filtros abierto se come ~270 px que la ventana
  // no ve. «Rol» desde `@sm` (384 px; con el menú lateral, la ventana `md`), «Conveni» y
  // «Població» desde `@xl` (576 px; la ventana `lg`) y NIF, cuenta y las dos fechas desde `@4xl`
  // (`AMPLE_TOTES`; la ventana `xl`). Lo escondido sigue en la ficha. Las acciones van en iconos
  // con tooltip y se apilan cuando no hay sitio.
  function tabla(lista: EntitatLlistat[], marcarTest: boolean, o: OrdreTaula) {
    const cap = (col: string, className?: string) => (
      <CapOrdenable col={col} ordre={o.ordre} onAlterna={o.alterna} className={className}>{t(ETIQUETA_COL[col])}</CapOrdenable>
    )
    return (
      <Table>
        <TableHeader>
          <TableRow>
            {cap('nom')}
            {cap('rols', 'hidden @sm:table-cell')}
            {cap('nif', 'hidden @4xl:table-cell')}
            {cap('poblacio', 'hidden @xl:table-cell')}
            {cap('compte', 'hidden @4xl:table-cell')}
            {cap('conveni', 'hidden @xl:table-cell')}
            {cap('activitat', 'hidden @4xl:table-cell')}
            {cap('contacte', 'hidden @4xl:table-cell')}
            <TableHead className="w-15 @sm:w-32">
              <span className="sr-only @sm:not-sr-only">{t('el.c_actions')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {lista.map((e) => {
            const tel = soloDigitos(e.telefono)
            const sense = tel ? (unanswered[tel] ?? 0) : 0
            const conv = conveni(e)
            const nom = nomDe(e)
            const seg = seguimentDe(e)
            // El papel en texto, para debajo del nombre cuando la columna «Rol» no cabe.
            const rols = rolsDe(e)
            return (
              <FilaClicable key={e.id} data-testid="entitat-fila" to={`/equip/entitats/${e.id}`}>
                <TableCell className="font-medium">
                  <span className="flex flex-wrap items-center gap-2">
                    <TitolFila to={`/equip/entitats/${e.id}`}>{nom}</TitolFila>
                    {marcarTest && <Badge variant="secondary">{t('badge.test')}</Badge>}
                    {/* El estado CRM de la organización (B1): solo se marca lo que no es Actiu. */}
                    {e.estat_crm !== 'actiu' && (
                      <Badge className={classeEstatCrm(e.estat_crm)} data-testid="entitat-estat">{t(`ef.estat_${e.estat_crm}`)}</Badge>
                    )}
                    {/* Un alta rechazada se MARCA, no se esconde (§12.29). */}
                    {e.rebutjada && <Badge className="bg-error-fondo text-error">{t('badge.rejected')}</Badge>}
                    {sense > 0 && <Badge variant="destructive">{t('el.unanswered', { n: sense })}</Badge>}
                    {seg === 'vencut' && <Badge className="bg-error-fondo text-error" data-testid="seguiment-vencut">{t('el.seg_vencut')}</Badge>}
                  </span>
                  {e.persona_contacte && e.persona_contacte !== nom && (
                    <span className="block text-xs font-normal text-muted-foreground">{e.persona_contacte}</span>
                  )}
                  {/* Lo que en pantallas estrechas no tiene columna: población (hasta `lg`) y papel (hasta `md`). */}
                  {e.poblacion && (
                    <span className="block text-xs font-normal text-muted-foreground @xl:hidden">{e.poblacion}</span>
                  )}
                  {rols && <span className="block text-xs font-normal text-muted-foreground @sm:hidden">{rols}</span>}
                </TableCell>
                <TableCell className="hidden text-center @sm:table-cell">
                  <span className="flex flex-wrap justify-center gap-1">
                    {/* Un papel inactivo, en gris: la organización puede seguir activa por el otro. */}
                    {e.es_generadora && (
                      <Badge variant="outline" className={e.productor_activo ? undefined : 'text-muted-foreground line-through'}>
                        {t('ef.paper_ofertant')}
                      </Badge>
                    )}
                    {e.es_receptora && (
                      <Badge variant="outline" className={e.entidad_activo ? undefined : 'text-muted-foreground line-through'}>
                        {t('ef.paper_receptor')}
                      </Badge>
                    )}
                  </span>
                </TableCell>
                <TableCell className="hidden text-center whitespace-nowrap tabular-nums text-muted-foreground @4xl:table-cell">{e.nif ?? '—'}</TableCell>
                <TableCell className="hidden text-muted-foreground @xl:table-cell">
                  {e.poblacion ?? '—'}
                  {e.comarca && <span className="block text-xs">{e.comarca}</span>}
                </TableCell>
                <TableCell className="hidden text-center text-muted-foreground @4xl:table-cell">{t(`ef.compte_${e.compte_estat}`)}</TableCell>
                <TableCell className={`hidden text-center @xl:table-cell ${conv.ok ? 'text-exito' : 'text-aviso'}`}>{conv.text}</TableCell>
                <TableCell className="hidden text-center whitespace-nowrap text-muted-foreground @4xl:table-cell">
                  {e.darrera_activitat ? dataCurta(e.darrera_activitat) : t('el.activitat_mai')}
                </TableCell>
                {/* La nota interna más reciente (1F): «fa 3 dies · WhatsApp». */}
                <TableCell className="hidden text-center text-muted-foreground @4xl:table-cell" data-testid="darrer-contacte"
                  title={e.darrer_contacte_at ? dataCurta(e.darrer_contacte_at) : undefined}>
                  {contacteDe(e)}
                  {/* Y la próxima acción pendiente más cercana (1.5), en el color de cómo va. */}
                  {e.propera_seguiment && (
                    <span className={`block text-xs ${seg === 'vencut' ? 'text-error' : seg === 'avui' ? 'text-aviso' : ''}`}
                      data-testid="propera-seguiment">
                      {t('el.propera', { data: dataCurta(`${e.propera_seguiment}T12:00:00`) })}
                      {e.seguiments_pendents > 1 ? ` (+${e.seguiments_pendents - 1})` : ''}
                    </span>
                  )}
                </TableCell>
                <TableCell>
                  <div className="flex flex-col items-center justify-center gap-1 @sm:flex-row">
                    <BotoIcona icona={Eye} etiqueta={t('ne.obre_fitxa')} onClick={() => navigate(`/equip/entitats/${e.id}`)} />
                    {/* Con WhatsApp apagado (§8) se quita, no se deshabilita; gris si no hay teléfono. */}
                    {waActiu && (
                      <BotoIcona icona={MessageCircle} etiqueta={t('el.a_whatsapp')}
                        disabled={!tel} motiu={t('el.no_phone')}
                        onClick={() => tel && void assegurarContacte(tel, nom).then(() => navigate(`/equip/missatgeria/${tel}`))} />
                    )}
                    {/* Y «Correu», igual: con el correo apagado —o todas las notificaciones— se
                        quita (decisión de Carles, 03-11-2026); gris solo si falta el correo. */}
                    {!motiuEmail && (
                      <BotoIcona icona={Mail} etiqueta={t('el.a_correu')}
                        disabled={!e.email} motiu={t('correu.no_email')}
                        onClick={() => setCorreuA({
                          email: e.email, nom,
                          tipus: e.productor_id ? 'productor' : 'entidad',
                          id: (e.productor_id ?? e.entidad_id) as string,
                        })} />
                    )}
                  </div>
                </TableCell>
              </FilaClicable>
            )
          })}
        </TableBody>
      </Table>
    )
  }

  const vacio = !loading && !error && visibles.length === 0

  async function exportaCorreus() {
    setExportant(true)
    const r = await llistaConsentiments()
    setExportant(false)
    if (!r.ok) { toast.error(t('el.export_err')); return }
    const base = ambComunicacions(filesExport(r.files))
    if (base.length === 0) { toast.info(t('el.export_buit')); return }
    const capcalera = ['entitat', 'papers', 'correu', 'privacitat', 'com_redestina', 'com_espigoladors', 'origen', 'data']
      .map((c) => t(`el.exp_${c}`))
    descarregarText(`correus-consentiment-${avuiLocal()}.csv`,
      csvConsentiments(base, capcalera, (v) => (v === null ? '' : t(v ? 'c.yes' : 'c.no'))),
      'text/csv;charset=utf-8')
    toast.success(t('el.export_ok', { n: base.length }))
  }

  // «Excel» (B3): las filas que se ven (con los filtros y la búsqueda), en su orden, con el
  // formato de la plantilla del importador. Sin nada filtrado se piden todas (`null`). Los
  // catálogos dan las palabras de las listas, como en la plantilla. Los toasts de éxito y de
  // error los pone `BotonsExporta`; si lanza, es un error.
  async function exportaExcel(): Promise<number> {
    const ids = visibles.map((e) => e.id)
    if (ids.length === 0) return 0
    const [r, activitats, munis] = await Promise.all([
      carregaExportacio(ids.length === files.length ? null : ids),
      carregaTipusActivitat(),
      carregaMunicipis(),
    ])
    if (!r.ok) throw new Error(r.missatge)
    const filesExcel = enOrdre(r.dades, ids)
    const blob = await blobExportacio(filesExcel, { t, lang, activitats, ...llistesTerritori(munis) })
    if (!blob) throw new Error('excel')
    descarregarBlob(nomFitxerExportacio(avuiLocal()), blob)
    // El importador acepta 1.000 filas por fichero: más, y habrá que partirlo para reimportarlo.
    if (filesExcel.length > MAX_FILES) toast.warning(t('el.export_excel_massa', { n: MAX_FILES }))
    return filesExcel.length
  }

  // «PDF»: las columnas de la tabla, con los filtros y el orden en la cabecera.
  const defPdf: DefExport<EntitatLlistat> = {
    nom: 'entitats',
    titol: t('el.title'),
    columnes: [
      { clau: 'nom', capcalera: t('el.c_name'), valor: nomDe, pdf: { pes: 3 } },
      { clau: 'estat', capcalera: t('fl.d_estat'), valor: (e) => t(`ef.estat_${e.estat_crm}`), pdf: { pes: 1.4 } },
      { clau: 'rols', capcalera: t('el.c_rols'), valor: rolsDe, pdf: { pes: 1.6 } },
      { clau: 'nif', capcalera: t('el.c_nif'), valor: (e) => e.nif, pdf: { pes: 1.2 } },
      { clau: 'poblacio', capcalera: t('el.c_town'), valor: (e) => [e.poblacion, e.comarca].filter(Boolean).join(' · '), pdf: { pes: 2 } },
      { clau: 'compte', capcalera: t('el.c_compte'), valor: (e) => t(`ef.compte_${e.compte_estat}`), pdf: { pes: 1.2 } },
      { clau: 'conveni', capcalera: t('el.c_conveni'), valor: (e) => conveni(e).text, pdf: { pes: 1.6 } },
      { clau: 'activitat', capcalera: t('el.c_activitat'), valor: (e) => e.darrera_activitat, tipus: 'data', pdf: { pes: 1.2 } },
      { clau: 'contacte', capcalera: t('el.c_contacte'), valor: contacteDe, pdf: { pes: 1.6 } },
    ],
  }
  async function exportaPdf(): Promise<number> {
    if (visibles.length === 0) return 0
    const ctx: ContextExport = {
      filtres: fm.xips.map(parts).map(([filtre, valor]) => ({ filtre, valor })),
      ordre: t('ord.opcio', { col: t(ETIQUETA_COL[ordre.ordre.col]), dir: t(ordre.ordre.dir === 'asc' ? 'ord.asc' : 'ord.desc') }),
      generat: new Date(),
      textos: textosExport(t),
    }
    const blob = await blobPdfLlistat(defPdf, visibles, ctx)
    descarregarBlob(nomFitxer(defPdf, 'pdf', ctx.generat), blob)
    return visibles.length
  }

  // «Nova entitat» hereda el papel si hay uno solo marcado.
  const rolNova = rolUnic(fm.filtres)

  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4">
        <div>
          <CardTitle>{t('el.title')}</CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">{t('el.subtitle')}</p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          {/* La base de correos con consentimiento (RGPD, 04-11-2026): solo quien ha dicho que sí
              a alguna comunicación, con lo que dijo a cada una. */}
          <Button variant="outline" onClick={() => void exportaCorreus()} disabled={exportant}>
            <Download className="size-4" /> {t('el.export_correus')}
          </Button>
          {esSuperAdmin && (
            <Button variant="outline" onClick={() => navigate('/equip/entitats/importa')} data-testid="el-importa">
              <FileSpreadsheet className="size-4" /> {t('ie.boto_importa')}
            </Button>
          )}
          {/* Sin cuenta (D5): el acceso se da después desde la ficha, «Dona-li accés» (1D). */}
          <Button onClick={() => navigate(`/equip/entitats/nova${rolNova ? `?rol=${rolNova}` : ''}`)}>
            <Plus className="size-4" /> {t('el.nova')}
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <LlistatAmbFiltres
          id="ent"
          clauPanell="equip-entitats"
          fm={fm}
          seccions={seccions}
          textXip={(x) => textXipDe(x, parts(x))}
          cerca={{ placeholder: t('el.search') }}
          n={loading ? null : visibles.length}
          total={loading ? null : files.length}
          eines={(
            <>
              {/* Con columnas escondidas (y sus flechas), el orden también como desplegable. */}
              {ampleTaules > 0 && ampleTaules < AMPLE_TOTES && (
                <SelectorOrdre id="ent-ordre" className="w-full min-w-0 sm:w-auto"
                  cols={COLS_ORDRE.map((c) => ({ col: c.col, etiqueta: t(ETIQUETA_COL[c.col]) }))}
                  ordre={ordre.ordre} onCanvi={ordre.posa} perDefecte={ORDRE_PER_DEFECTE} />
              )}
              {/* B3 (D10): todo el equipo exporta; importar sigue siendo del super_admin. */}
              <BotonsExporta n={loading || error ? null : visibles.length} ambFiltres={fm.actius > 0}
                onExcel={exportaExcel} onPdf={exportaPdf} testidExcel="el-exporta" />
            </>
          )}
        >
          <div ref={refTaules} className="@container space-y-6">
            {loading && <p className="text-sm text-muted-foreground">{t('c.loading')}</p>}
            {error && <p className="text-sm text-destructive">{t('c.load_error')}</p>}
            {vacio && <p className="text-sm text-muted-foreground">{files.length === 0 ? t('el.empty') : t('el.no_match')}</p>}
            {test.length > 0 && (
              <section className="space-y-2">
                <h3 className="text-sm font-semibold">{t('grp.test', { n: test.length })}</h3>
                {tabla(test, true, ordre)}
              </section>
            )}
            {resto.length > 0 && (
              <section className="space-y-2">
                <h3 className="text-sm font-semibold text-muted-foreground">{t('grp.rest', { n: resto.length })}</h3>
                {tabla(resto, false, ordre)}
              </section>
            )}
          </div>
        </LlistatAmbFiltres>
      </CardContent>
      <DialegCorreu obert={correuA !== null} onObert={(v) => { if (!v) setCorreuA(null) }} destinatari={correuA} />
    </Card>
  )
}

// Bandeja de documentos del equipo.
//
// Es la única ventana a `documentos` que tiene una persona: la tabla no se escribe desde
// aquí (nadie tiene INSERT ni UPDATE sobre ella; los documentos los emiten las RPC y los
// genera la Edge Function) y el PDF solo se baja por `descargar-documento`. O sea que
// esta pantalla lista y descarga, y no hace nada más a propósito.
//
// Las PESTAÑAS crecen con cada fase. La fase 3 llena dos de las que estaban reservadas,
// leyendo `v_albaranes_bandeja` —una vista con `security_invoker`, así que no es un agujero
// en la RLS: evalúa las políticas de quien consulta—:
//
//   · «Per conciliar»: los albaranes entregados o confirmados, ordenados por días de espera.
//   · «Amb discrepància»: los que no cuadran. Y aquí hay una decisión que conviene leer: la
//     discrepancia REAL de un registro la calcula `propuesta_conciliacion()` cruzando el REC
//     con todos sus ENT, y eso es una llamada por fila —inviable en un listado—. Lo que se
//     usa aquí es lo que la vista sí sabe por sí sola: que hubo un rechazo, o que los kilos
//     confirmados no coinciden con los entregados. Es un filtro de «mira esto», no un
//     veredicto; el veredicto lo da la ficha del albarán al abrir la conciliación.
//
// «Signatures» (05-11-2026) sustituye a la vacía «Enllaços caducats»: la firma de la
// contraparte de cada documento firmable (`v_signatures_bandeja`). Fail-soft: si la vista no
// responde, la pestaña sale vacía y el resto de la bandeja sigue. Desde los filtros unificados
// (01-12-2026) su filtro va en el panel lateral (`LlistatAmbFiltres`): estado de la firma
// —multiselección y YA NO OBLIGATORIO; nace en «rebudes, per tancar», lo que espera al
// super_admin, como chip que «Neteja-ho tot» quita—, tipo de documento, vía y periodo. Se
// recuerda en este navegador (`equip-documents-signatures`). El buscador de la bandeja (arriba)
// vale también para esta pestaña, así que el panel no lleva otro.
//
// Todas las tablas ordenan por columna (`CapOrdenable`, y «Ordena» en móvil); el orden de
// entrada es el de siempre en cada una.
//
// «Enviaments» (deuda §12.25) lee `documento_envios`, que `sendEmail()` escribe con
// `service_role` desde julio y que **no leía ninguna pantalla**: un correo rechazado por
// Resend era, desde aquí, indistinguible de uno que llegó. Dos avisos que conviene tener
// delante antes de tocarla:
//
//   · **No es la pestaña «Amb error».** Aquella son los PDF que no se han podido GENERAR
//     (`documentos.estado`); esta son los correos que no han podido SALIR
//     (`documento_envios.estado`). Un documento puede estar perfectamente emitido y su
//     correo haber fallado, y al revés. Los textos de las dos lo dicen.
//   · **`documento_envios` NO guarda el asunto, y es deliberado** (§12.25): el correo del
//     código de firma asistida lleva las seis cifras dentro del `subject`, y esta tabla la
//     lee todo el equipo. Con destinatario, propósito, estado y error se contesta la única
//     pregunta que hay que contestar —«¿este correo salió?»— sin publicar una credencial.

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Download, Eye, FileText, Loader2, Mail } from 'lucide-react'
import { toast } from 'sonner'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { supabase } from '../../lib/supabase'
import { useT } from '../../lib/i18n'
import { cn } from '../../lib/utils'
import { useCanals } from '../../hooks/useAppContext'
import { motiuCanal } from '../../lib/canals'
import BotoIcona from '../../components/BotoIcona'
import { FilaClicable, TitolFila } from '../../components/FilaClicable'
import { filtraCerca } from '../../lib/cerca'
import { useCerca } from '../../hooks/useCerca'
import { useFiltresMultiples } from '../../hooks/useFiltresMultiples'
import { useOrdreTaula, type OrdreTaula } from '../../hooks/useOrdreTaula'
import { useAmpleElement } from '../../hooks/useAmpleElement'
import type { DefinicioFiltres, XipDef } from '../../lib/filtresDef'
import { calculaFacetes, type DefClient } from '../../lib/facetesClient'
import { partsXip, periodeDe, seccionsDe, textXipDe } from '../../lib/seccionsFiltres'
import { ordenaFiles, type ColOrdre, type Ordre } from '../../lib/ordreTaula'
import { etiquetaTipusDocument } from '../../lib/documentsPanell'
import LlistatAmbFiltres from '../../components/filtres/LlistatAmbFiltres'
import CapOrdenable from '../../components/taula/CapOrdenable'
import SelectorOrdre, { type ColSelectorOrdre } from '../../components/taula/SelectorOrdre'
import { useDescarregaDocument } from '../../hooks/useDescarregaDocument'
import { carregaBandejaSignatures, reenviarDocument } from '../../lib/documents'
import { useConfirmaEnviament } from '../../components/DialegEnviament'
import AccionsSignatura from '../../components/AccionsSignatura'
import BadgeSignatura from '../../components/BadgeSignatura'
import { rutaSignatura } from '../../components/equip/CuaSignatures'
import { clauVia } from '../../lib/signatures'
import { estilEstatAlbara } from '../../lib/albarans'
import { avuiLocal, dataCurta, dataHora, kg } from '../../lib/format'
import type { AlbaranBandeja } from '../../lib/albarans'
import type { Documento, DocumentoEstado, DocumentoTipo, SignaturaBandeja } from '../../types'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'

/** Lo que se pinta. `Pick` sobre `Documento` para que el tipo lo siga mandando types.ts. */
type Fila = Pick<
  Documento,
  | 'id' | 'tipo' | 'subtipo' | 'numero_completo' | 'version' | 'serie' | 'ejercicio'
  | 'modo' | 'idioma' | 'estado' | 'intentos' | 'ultimo_error' | 'paginas' | 'emitido_at' | 'vigente'
>

/** Cada estado con su color de token. El error es rojo; el coral no significa fallo. */
const ESTIL_ESTAT: Record<DocumentoEstado, string> = {
  emitido: 'bg-exito-fondo text-exito',
  pendiente_fichero: 'bg-aviso-fondo text-aviso',
  error: 'bg-error-fondo text-error',
}

const CLAU_ESTAT: Record<DocumentoEstado, string> = {
  emitido: 'doc.st_emitido',
  pendiente_fichero: 'doc.st_pendent',
  error: 'doc.st_error',
}

/**
 * Un correo registrado en `documento_envios`.
 *
 * No sale de `types.ts` porque el tipo `DocumentoEnvio` que hay allí es anterior a la
 * migración `20270307100000`, que generalizó la tabla: le faltan `objeto_tipo`,
 * `objeto_id`, `proposito` y `funcion`, `documento_id` ya no es obligatorio y `estado`
 * admite `simulat`. Se declara aquí lo que esta pantalla necesita, y el bloque para
 * `types.ts` va en el informe — ese fichero lo toca la sesión que orquesta.
 */
interface Enviament {
  id: string
  documento_id: string | null
  destinatario: string
  estado: 'pendent' | 'enviat' | 'simulat' | 'error' | 'desactivat'
  proposito: string
  funcion: string | null
  error: string | null
  enviado_at: string | null
  created_at: string
}

/**
 * Los tipos que salen por correo con el PDF adjunto (`_shared/correu-document.ts`). Es una
 * pista para no enseñar un botón que no hace nada; la autoridad es el servidor, que
 * contesta `no_s_envia` si ese documento no lleva destinatario.
 */
const TIPUS_ENVIABLES = new Set(['CONV', 'RES', 'CD', 'CT', 'CR'])
/** Los firmables que salen por `reenviar-documento` (los albaranes, por su ficha: `enviar-albara`). */
const TIPUS_ENVIABLES_SIG = new Set(['CD', 'CR'])

/** Solo se traen los últimos: la tabla crece con cada correo y no se pagina (§12.5). */
const MAX_ENVIAMENTS = 200

/**
 * Estado del ENVÍO, que no es el del documento.
 *
 * `simulat` va en neutro y no en rojo a propósito: con `RESEND_ENVIO_REAL` apagado el
 * correo no sale, pero eso no es un fallo — es el interruptor haciendo su trabajo (§10).
 */
const ESTIL_ENVIAMENT: Record<Enviament['estado'], string> = {
  enviat: 'bg-exito-fondo text-exito',
  pendent: 'bg-aviso-fondo text-aviso',
  simulat: 'bg-secondary text-secondary-foreground',
  error: 'bg-error-fondo text-error',
  desactivat: 'bg-aviso-fondo text-aviso',
}

const CLAU_ENVIAMENT: Record<Enviament['estado'], string> = {
  enviat: 'doc.se_enviat',
  pendent: 'doc.se_pendent',
  simulat: 'doc.se_simulat',
  error: 'doc.se_error',
  // Cortado por un interruptor de Configuració (§8): no ha fallado, se puede reenviar.
  desactivat: 'doc.se_desactivat',
}

/**
 * Para qué se escribió cada correo. Es un `text` libre en la base —cada Edge Function pone
 * el suyo—, así que lo que no esté aquí se enseña **en crudo** en vez de traducirse a una
 * clave inventada: un propósito nuevo aparecerá tal cual y se añade cuando se vea.
 */
const CLAU_PROPOSIT: Record<string, string> = {
  oferta: 'doc.pr_oferta',
  oferta_confirmacio: 'doc.pr_oferta_confirmacio',
  missatge: 'doc.pr_missatge',
  acces: 'doc.pr_acces',
  recuperacio: 'doc.pr_recuperacio',
  document: 'doc.pr_document',
  avis_rebuig: 'doc.pr_avis_rebuig',
  avis_firma: 'doc.pr_avis_firma',
  codi_firma: 'doc.pr_codi_firma',
  recordatori_equip: 'doc.pr_recordatori_equip',
  recordatori_factura: 'doc.pr_recordatori_factura',
  // Los dos que manda el propio panel (`albarans.ts`, `convenis.ts`): antes salían en crudo.
  confirmacio_albara: 'doc.pr_confirmacio_albara',
  firma_conveni: 'doc.pr_firma_conveni',
}

/**
 * ¿Este error lo reportó la función, o murió sin decir nada?
 *
 * `marcar_documento_error()` SIEMPRE sube `intentos`, así que un error con `intentos = 0`
 * solo puede venir del job dándolo por perdido tras cinco silencios — y el silencio
 * típico es que el runtime cortara la generación por pasarse de CPU. No hace falta
 * ningún marcador en la fila: la firma se deduce (§12.89).
 *
 * Importa distinguirlos porque la acción es distinta: un error reportado se lee en
 * `ultimo_error` y suele ser un dato que falta; un silencio hay que ir a buscarlo a los
 * logs de la función.
 */
function senseResposta(d: Fila): boolean {
  return d.estado === 'error' && d.intentos === 0
}

// ---------------------------------------------------------------------------
// Orden de las tablas (01-12-2026). El de entrada, el de siempre en cada una: cuando ninguna
// columna lo enseña, una columna que no existe (`DEFECTE`: `ordenaFiles` deja el orden original).
// ---------------------------------------------------------------------------

const DEFECTE: Ordre = { col: 'defecte', dir: 'asc' }

/** Los documentos: como llegan (emisión más reciente primero), que es la columna «Data». */
const ORDRE_DOCS: Ordre = { col: 'data', dir: 'desc' }
const COLS_DOCS: ColOrdre<Fila>[] = [
  { col: 'numero', tipus: 'text', valor: (d) => d.numero_completo },
  { col: 'tipus', tipus: 'text', valor: (d) => d.tipo },
  { col: 'subtipus', tipus: 'text', valor: (d) => d.subtipo },
  { col: 'versio', tipus: 'nombre', valor: (d) => d.version },
  { col: 'mode', tipus: 'text', valor: (d) => d.modo },
  { col: 'estat', tipus: 'text', valor: (d) => d.estado },
  { col: 'data', tipus: 'data', valor: (d) => d.emitido_at },
]

/** «Per conciliar»: quien más lleva esperando, primero (es quien bloquea el cierre anual). */
const ORDRE_CONCILIAR: Ordre = { col: 'espera', dir: 'desc' }
const COLS_ALBARANS: ColOrdre<AlbaranBandeja>[] = [
  { col: 'numero', tipus: 'text', valor: (a) => a.numero_completo },
  { col: 'tipus', tipus: 'text', valor: (a) => a.tipo },
  { col: 'producte', tipus: 'text', valor: (a) => a.producto },
  { col: 'kg', tipus: 'nombre', valor: (a) => a.kg_confirmados ?? a.kg_neto ?? a.kg_previstos },
  { col: 'estat', tipus: 'text', valor: (a) => a.estado },
  { col: 'espera', tipus: 'nombre', valor: (a) => a.dias_esperando },
]

const COLS_ENVIAMENTS: ColOrdre<Enviament>[] = [
  { col: 'data', tipus: 'data', valor: (e) => e.enviado_at ?? e.created_at },
  { col: 'desti', tipus: 'text', valor: (e) => e.destinatario },
  { col: 'proposit', tipus: 'text', valor: (e) => e.proposito },
  { col: 'funcio', tipus: 'text', valor: (e) => e.funcion },
  { col: 'estat', tipus: 'text', valor: (e) => e.estado },
]

/** La fecha que enseña una firma: cierre › firma › emisión. */
function dataSignatura(x: SignaturaBandeja): string {
  return x.tancat_at ?? x.signat_at ?? x.emitido_at
}

const ESTATS_SIG = ['signat', 'pendent', 'tancat'] as const
const COLS_SIGNATURES: ColOrdre<SignaturaBandeja>[] = [
  { col: 'numero', tipus: 'text', valor: (x) => x.numero_completo },
  { col: 'org', tipus: 'text', valor: (x) => x.org_nom },
  { col: 'via', tipus: 'text', valor: (x) => x.via },
  { col: 'estat', tipus: 'nombre', primer: 'asc', valor: (x) => ESTATS_SIG.indexOf(x.estat) },
  { col: 'data', tipus: 'data', valor: dataSignatura },
]

// ---------------------------------------------------------------------------
// Filtros de «Signatures» (panel lateral)
// ---------------------------------------------------------------------------

/** Lo recordado en este navegador (`redestina-filtres:equip-documents-signatures:v2`). */
const CLAU_FILTRES_SIG = 'equip-documents-signatures'
/** Desde este ancho del contenedor (`@xl` = 36rem) la tabla de firmas enseña todas sus columnas. */
const AMPLE_TOTES_SIG = 576

/**
 * Sin buscador propio (vale el de la bandeja). El estado nace en «rebudes, per tancar», lo que
 * enseñaba la pestaña antes de los filtros unificados y lo que cuenta su pestaña.
 */
const DEF_SIGNATURES: DefinicioFiltres = {
  dimensions: [
    { clau: 'estat', tipus: 'tancada', valors: ESTATS_SIG },
    { clau: 'tipus', tipus: 'tancada', valors: ['CD', 'CR', 'REC', 'ENT', 'CONV'] },
    { clau: 'via', tipus: 'tancada', valors: ['canvas', 'pujat', 'correu'], ambNull: true },
  ],
  cerca: false,
  perDefecte: { estat: ['signat'] },
}

const DEF_CLIENT_SIG: DefClient<SignaturaBandeja> = {
  dims: [
    { clau: 'estat', valor: (x) => x.estat },
    { clau: 'tipus', valor: (x) => x.tipo },
    { clau: 'via', valor: (x) => x.via },
  ],
  rangs: [{ clau: 'periode', data: dataSignatura }],
}

const ETIQUETA_DIM_SIG: Record<string, string> = {
  estat: 'doc.f_sig_estat', tipus: 'doc.c_type', via: 'doc.c_via',
}

/**
 * Lo que una columna escondida por ancho deja de enseñar, en una línea bajo el dato
 * principal de la fila (criterio de las tablas, 03-11-2026, AGENTS.md §2). Cada pieza dice
 * desde qué punto de corte tiene ya su columna y deja de salir aquí.
 *
 * Las piezas se ordenan de la que se esconde MÁS TARDE a la que antes: así cada una lleva su
 * «·» delante y, al esconderse las últimas, nunca queda un separador colgando. La línea
 * entera desaparece con la primera, que es la última en tener columna.
 */
type Peca = { text: ReactNode; fins: 'md' | 'lg' | 'xl' }
const AMAGA: Record<Peca['fins'], string> = { md: 'md:hidden', lg: 'lg:hidden', xl: 'xl:hidden' }
/**
 * Lo mismo por ancho del CONTENEDOR (`@container`), para la tabla que comparte fila con el panel
 * de filtros («Signatures»): abierto, se come 256 px que la ventana no ve. Lo de `md` va desde
 * `@lg` (32rem: la vía, la fecha y las cuatro acciones en fila no caben en menos), `lg` desde `@xl`.
 */
const AMAGA_CONTENIDOR: Record<Peca['fins'], string> = { md: '@lg:hidden', lg: '@xl:hidden', xl: '@4xl:hidden' }
const RANG: Record<Peca['fins'], number> = { xl: 0, lg: 1, md: 2 }

function Secundari({ peces, contenidor = false }: { peces: Peca[]; contenidor?: boolean }) {
  const visibles = peces
    .filter((p) => p.text !== null && p.text !== undefined && p.text !== '')
    .sort((a, b) => RANG[a.fins] - RANG[b.fins])
  if (visibles.length === 0) return null
  const AMAGA_ = contenidor ? AMAGA_CONTENIDOR : AMAGA
  return (
    <span className={cn('block text-xs text-muted-foreground', AMAGA_[visibles[0].fins])}>
      {visibles.map((p, i) => (
        <span key={i} className={AMAGA_[p.fins]}>{i > 0 && ' · '}{p.text}</span>
      ))}
    </span>
  )
}

export default function Documents() {
  const { t } = useT()
  const navigate = useNavigate()
  // «Reenvia» manda un correo. Con las notificaciones apagadas (§8) es un envío manual: el
  // botón sigue y la confirmación lo dice (`acceptaEnviament`).
  const motiuEmail = motiuCanal(useCanals(), 'email')
  // `?tab=` como en Albarans: el tablero manda aquí la cola «PDF amb error», y aterrizar en
  // «Tots» dejaba los fallidos mezclados con el resto.
  const [params] = useSearchParams()
  const PESTANYES = ['tots', 'error', 'conciliar', 'discrepancia', 'enviaments', 'signatures']
  const pestanyaInicial = PESTANYES.includes(params.get('tab') ?? '') ? (params.get('tab') as string) : 'tots'
  const [documents, setDocuments] = useState<Fila[]>([])
  const [albarans, setAlbarans] = useState<AlbaranBandeja[]>([])
  const [enviaments, setEnviaments] = useState<Enviament[]>([])
  const [carregant, setCarregant] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const { cerca, setCerca, q } = useCerca()
  const [reenviant, setReenviant] = useState<string | null>(null)
  const { pregunta, dialeg } = useConfirmaEnviament()
  // La firma de la contraparte de cada documento firmable (circuito de firma, 05-11-2026).
  const [signatures, setSignatures] = useState<SignaturaBandeja[]>([])
  const fmSig = useFiltresMultiples(CLAU_FILTRES_SIG, DEF_SIGNATURES)
  const [refSig, ampleSig] = useAmpleElement()
  // El orden de cada tabla (las dos de documentos comparten el suyo).
  const ordDocs = useOrdreTaula({ cols: COLS_DOCS, perDefecte: ORDRE_DOCS })
  const ordConciliar = useOrdreTaula({ cols: COLS_ALBARANS, perDefecte: ORDRE_CONCILIAR })
  const ordDiscrepancia = useOrdreTaula({ cols: COLS_ALBARANS, perDefecte: DEFECTE })
  const ordEnviaments = useOrdreTaula({ cols: COLS_ENVIAMENTS, perDefecte: DEFECTE })
  const ordSignatures = useOrdreTaula({ cols: COLS_SIGNATURES, perDefecte: DEFECTE })

  const carrega = useCallback(async () => {
    // ⚠️ La lista de columnas va en UN literal: partida, supabase-js pierde el tipo de
    // la fila y deja de compilar (§7, deuda 46).
    const { data: files, error: errCarrega } = await supabase
      .from('documentos')
      .select('id, tipo, subtipo, numero_completo, version, serie, ejercicio, modo, idioma, estado, intentos, ultimo_error, paginas, emitido_at, vigente')
      .order('emitido_at', { ascending: false })
    return { files: (files as Fila[] | null) ?? [], errCarrega }
  }, [])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const { files, errCarrega } = await carrega()
      if (cancelled) return
      if (errCarrega) setError(errCarrega.message)
      else setDocuments(files)
      setCarregant(false)
    })()
    return () => { cancelled = true }
  }, [carrega])

  // La bandeja de albaranes va aparte y su fallo no tumba la pantalla: si la migración de
  // la fase 3 todavía no está aplicada, esas dos pestañas salen vacías y la lista de
  // documentos —que es lo que esta pantalla es— sigue funcionando igual.
  useEffect(() => {
    let cancelled = false
    void (async () => {
      const { data } = await supabase
        .from('v_albaranes_bandeja')
        .select('id, tipo, numero_completo, estado, ejercicio, excedente_id, espigolada_id, canalizacion_id, id_excedente, producto, productor_id, entidad_id, codigo_lote, emitido_at, entregado_at, confirmado_at, conciliado_at, rechazo, kg_previstos, kg_neto, kg_confirmados, kg_validados, dias_esperando')
        .in('estado', ['emitido', 'entregado', 'confirmado'])
      if (!cancelled) setAlbarans((data as AlbaranBandeja[] | null) ?? [])
    })()
    return () => { cancelled = true }
  }, [])

  // Los correos, también aparte y también fail-soft: si la migración que generalizó
  // `documento_envios` no está aplicada, PostgREST responde `42703` por las columnas
  // nuevas y lo único que pasa es que esta pestaña sale vacía.
  const carregaEnviaments = useCallback(async () => {
    // ⚠️ Lista de columnas en UN literal (§7). No se pide el asunto porque la tabla
    // NO lo guarda, y es deliberado (§12.25).
    const { data: files } = await supabase
      .from('documento_envios')
      .select('id, documento_id, destinatario, estado, proposito, funcion, error, enviado_at, created_at')
      .order('created_at', { ascending: false })
      .limit(MAX_ENVIAMENTS)
    return (files as Enviament[] | null) ?? []
  }, [])

  useEffect(() => {
    let cancelled = false
    void (async () => {
      const files = await carregaEnviaments()
      if (!cancelled) setEnviaments(files)
    })()
    return () => { cancelled = true }
  }, [carregaEnviaments])

  const carregaSignatures = useCallback(async () => {
    const r = await carregaBandejaSignatures()
    if (r.ok) setSignatures(r.data)
    else console.warn('v_signatures_bandeja:', r.missatge)
  }, [])

  useEffect(() => { void carregaSignatures() }, [carregaSignatures])

  const sigPerDoc = useMemo(() => new Map(signatures.map((x) => [x.documento_id, x])), [signatures])

  /**
   * Vuelve a mandar el documento por correo, al destinatario que ya tenía. Pregunta antes:
   * es un correo que sale a una organización. El destinatario solo se conoce cuando se
   * reenvía desde la pestaña de envíos (`documentos.envio` no lo lee el panel).
   */
  async function reenvia(documentoId: string, numero: string | null, destinatari: string | null) {
    // Pendiente de firma con trazo: el correo puede llevar el enlace para firmar en línea.
    const sig = sigPerDoc.get(documentoId)
    const acceptat = await pregunta(motiuEmail, {
      titol: t('doc.resend_title', { num: numero ?? '—' }),
      descripcio: destinatari
        ? t('doc.resend_desc_to', { email: destinatari })
        : t('doc.resend_desc'),
      confirmar: t('doc.resend'),
      ambCasellaSignatura: sig?.estat === 'pendent' && sig.admet_canvas,
    })
    if (!acceptat) return
    setReenviant(documentoId)
    const r = await reenviarDocument(documentoId, acceptat)
    setReenviant(null)
    if (!r.ok) {
      toast.error(t(r.motiuKey))
    } else if (r.simulat) {
      toast.info(t('doc.resend_simulat'))
    } else {
      toast.success(r.destinatari
        ? t('doc.resend_ok_to', { email: r.destinatari })
        : t('doc.resend_ok'))
    }
    setEnviaments(await carregaEnviaments())
  }

  /** Recarga silenciosa: tras generarse un PDF, la fila ya no dice «Generant…». */
  const refresca = useCallback(async () => {
    const { files, errCarrega } = await carrega()
    if (!errCarrega) setDocuments(files)
  }, [carrega])

  // La espera de «Generant…» y la descarga las lleva el hook: eran las mismas veinte
  // líneas que `AlbaraDetall` y los paneles externos, y `ocupat`/`generant` significan aquí
  // exactamente lo mismo que significaban en el estado local.
  const descarregador = useDescarregaDocument(refresca)

  const { tots, ambError } = useMemo(() => {
    const tots = filtraCerca(documents, q, (d) => [d.numero_completo, d.tipo, d.subtipo, d.serie, String(d.ejercicio)])
    return { tots, ambError: tots.filter((d) => d.estado === 'error') }
  }, [documents, q])

  const { perConciliar, ambDiscrepancia } = useMemo(() => {
    const filtrats = filtraCerca(albarans, q, (a) => [a.numero_completo, a.tipo, a.id_excedente, a.producto])
    return {
      // El orden (quien más lleva esperando, primero) lo pone la tabla: `ORDRE_CONCILIAR`.
      perConciliar: filtrats
        .filter((a) => a.estado === 'entregado' || a.estado === 'confirmado'),
      ambDiscrepancia: filtrats.filter((a) =>
        a.rechazo !== 'cap'
        || (a.kg_confirmados != null && a.kg_neto != null
            && Number(a.kg_confirmados) !== Number(a.kg_neto))),
    }
  }, [albarans, q])

  /** El número del documento asociado, si lo hay: ya está cargado, no hace falta un join. */
  const numeroPerDocument = useMemo(() => {
    const m = new Map<string, string>()
    for (const d of documents) if (d.numero_completo) m.set(d.id, d.numero_completo)
    return m
  }, [documents])

  const enviamentsFiltrats = useMemo(() => {
    return filtraCerca(enviaments, q, (e) => [
      e.destinatario, e.proposito, e.funcion,
      e.documento_id ? numeroPerDocument.get(e.documento_id) : null,
    ])
  }, [enviaments, q, numeroPerDocument])

  const enviamentsAmbError = useMemo(
    () => enviamentsFiltrats.filter((e) => e.estado === 'error').length,
    [enviamentsFiltrats],
  )

  // Las tres tablas siguen el criterio de las tablas (03-11-2026, AGENTS.md §2): caben a
  // 360 px sin scroll horizontal —en móvil quedan lo que identifica la fila, su estado y las
  // acciones; lo demás va bajo el dato principal (`Secundari`) hasta que su columna cabe—,
  // títulos centrados y acciones en iconos con tooltip, apiladas en móvil.

  /** Una cabecera que ordena con el orden `o`. */
  function cap(o: OrdreTaula, col: string, text: string, className?: string) {
    return <CapOrdenable col={col} ordre={o.ordre} onAlterna={o.alterna} className={className}>{text}</CapOrdenable>
  }

  /** «Ordena» del móvil (las columnas escondidas no tienen flecha). */
  function selector(id: string, o: OrdreTaula, perDefecte: Ordre, cols: ColSelectorOrdre[], className = 'w-full md:hidden') {
    return <SelectorOrdre id={id} className={className} ordre={o.ordre} onCanvi={o.posa} perDefecte={perDefecte} cols={cols} />
  }

  function taula(llistaSenseOrdre: Fila[], buitKey: string, idSelector: string) {
    if (llistaSenseOrdre.length === 0) {
      return <p className="text-sm text-muted-foreground">{t(buitKey)}</p>
    }
    const llista = ordenaFiles(llistaSenseOrdre, COLS_DOCS, ordDocs.ordre)
    // Móvil: número, estado y acciones. `md`: + tipo y fecha. `lg`: + modo. `xl`: todo.
    return (
      <>
      {selector(idSelector, ordDocs, ORDRE_DOCS, [
        { col: 'numero', etiqueta: t('doc.c_number') },
        { col: 'estat', etiqueta: t('doc.c_status') },
        { col: 'data', etiqueta: t('doc.c_date') },
        { col: 'tipus', etiqueta: t('doc.c_type') },
      ])}
      <Table>
        <TableHeader>
          <TableRow>
            {cap(ordDocs, 'numero', t('doc.c_number'))}
            {cap(ordDocs, 'tipus', t('doc.c_type'), 'hidden md:table-cell')}
            {cap(ordDocs, 'subtipus', t('doc.c_subtype'), 'hidden xl:table-cell')}
            {cap(ordDocs, 'versio', t('doc.c_version'), 'hidden xl:table-cell')}
            {cap(ordDocs, 'mode', t('doc.c_mode'), 'hidden lg:table-cell')}
            {cap(ordDocs, 'estat', t('doc.c_status'))}
            {cap(ordDocs, 'data', t('doc.c_date'), 'hidden md:table-cell')}
            <TableHead className="w-15 md:w-30">
              <span className="sr-only md:not-sr-only">{t('doc.c_actions')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {llista.map((d) => {
            const esperant = descarregador.generant === d.id
            const ocupat = descarregador.ocupat === d.id
            const fase = d.subtipo ? t(`doc.sub_${d.subtipo}`) : null
            // Clicar la fila es «Veure el PDF» (§2, «Tablas»).
            const obre = () => void descarregador.mostra(d.id)
            return (
              <FilaClicable key={d.id} onObre={obre}>
                <TableCell>
                  {/* Sin `whitespace-nowrap`: un número de convenio («P-CONV-COL-PROD-…») no
                      cabe entero a 360 px y parte por los guiones. */}
                  <TitolFila onObre={obre} className="tabular-nums">{d.numero_completo ?? '—'}</TitolFila>
                  <Secundari peces={[
                    { text: fase, fins: 'xl' },
                    { text: `v${d.version}`, fins: 'xl' },
                    { text: d.tipo, fins: 'md' },
                    { text: dataCurta(d.emitido_at), fins: 'md' },
                  ]} />
                  {d.modo === 'prueba' && (
                    <Badge className="mt-1 bg-coral-suave text-coral-texto lg:hidden">{t('doc.mode_test')}</Badge>
                  )}
                </TableCell>
                <TableCell className="hidden text-center md:table-cell">
                  <Badge variant="outline" className="tabular-nums">{d.tipo}</Badge>
                </TableCell>
                <TableCell className="hidden text-center text-muted-foreground xl:table-cell">
                  {fase ?? '—'}
                </TableCell>
                <TableCell className="hidden text-center tabular-nums xl:table-cell">v{d.version}</TableCell>
                <TableCell className="hidden text-center lg:table-cell">
                  {d.modo === 'prueba'
                    ? <Badge className="bg-coral-suave text-coral-texto">{t('doc.mode_test')}</Badge>
                    : <span className="text-muted-foreground">{t('doc.mode_real')}</span>}
                </TableCell>
                <TableCell className="text-center">
                  <Badge
                    className={cn('whitespace-normal', ESTIL_ESTAT[d.estado])}
                    title={d.estado === 'error' ? (d.ultimo_error ?? undefined) : undefined}
                  >
                    {t(esperant
                      ? 'doc.st_generating'
                      : senseResposta(d) ? 'doc.st_encallat' : CLAU_ESTAT[d.estado])}
                  </Badge>
                </TableCell>
                <TableCell className="hidden text-center whitespace-nowrap text-muted-foreground tabular-nums md:table-cell">
                  {dataCurta(d.emitido_at)}
                </TableCell>
                <TableCell>
                  {/* «Veure el PDF» va delante: en esta bandeja se abre un PDF para
                      comprobarlo, y la descarga es lo excepcional. */}
                  <div className="flex flex-col items-center justify-center gap-1 md:flex-row">
                    <BotoIcona
                      icona={esperant ? Loader2 : FileText}
                      etiqueta={t(esperant ? 'doc.generating' : 'doc.a_view_pdf')}
                      className={esperant ? '[&_svg]:animate-spin' : undefined}
                      disabled={ocupat}
                      onClick={() => void descarregador.mostra(d.id)}
                    />
                    <BotoIcona
                      icona={ocupat ? Loader2 : Download}
                      etiqueta={t(esperant ? 'doc.generating' : 'doc.download')}
                      className={ocupat ? '[&_svg]:animate-spin' : undefined}
                      disabled={ocupat}
                      onClick={() => void descarregador.descarrega(d.id)}
                    />
                    {TIPUS_ENVIABLES.has(d.tipo) && d.estado === 'emitido' && (
                      <BotoIcona
                        icona={reenviant === d.id ? Loader2 : Mail}
                        etiqueta={t('doc.a_resend_mail')}
                        className={reenviant === d.id ? '[&_svg]:animate-spin' : undefined}
                        disabled={reenviant === d.id}
                        onClick={() => void reenvia(d.id, d.numero_completo, null)}
                      />
                    )}
                  </div>
                </TableCell>
              </FilaClicable>
            )
          })}
        </TableBody>
      </Table>
      </>
    )
  }

  /** Tabla mínima de albaranes: número, tipo, kilos, estado y el enlace a su ficha. */
  function taulaAlbarans(llistaSenseOrdre: AlbaranBandeja[], buitKey: string, o: OrdreTaula, perDefecte: Ordre, idSelector: string) {
    if (llistaSenseOrdre.length === 0) return <p className="text-sm text-muted-foreground">{t(buitKey)}</p>
    const llista = ordenaFiles(llistaSenseOrdre, COLS_ALBARANS, o.ordre)
    // Móvil: número, estado y acción. `md`: + tipo y kilos. `lg`: + espera. `xl`: + producto.
    return (
      <>
      {selector(idSelector, o, perDefecte, [
        { col: 'numero', etiqueta: t('alb.c_number') },
        { col: 'estat', etiqueta: t('alb.c_status') },
        { col: 'espera', etiqueta: t('alb.c_waiting') },
        { col: 'kg', etiqueta: t('alb.c_kg') },
        { col: 'tipus', etiqueta: t('alb.c_type') },
      ])}
      <Table>
        <TableHeader>
          <TableRow>
            {cap(o, 'numero', t('alb.c_number'))}
            {cap(o, 'tipus', t('alb.c_type'), 'hidden md:table-cell')}
            {cap(o, 'producte', t('alb.c_product'), 'hidden xl:table-cell')}
            {cap(o, 'kg', t('alb.c_kg'), 'hidden md:table-cell')}
            {cap(o, 'estat', t('alb.c_status'))}
            {cap(o, 'espera', t('alb.c_waiting'), 'hidden lg:table-cell')}
            <TableHead className="w-15 md:w-22">
              <span className="sr-only md:not-sr-only">{t('doc.c_actions')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {llista.map((a) => {
            const ruta = `/equip/albarans/${a.id}`
            const kilos = kg(a.kg_confirmados ?? a.kg_neto ?? a.kg_previstos)
            const espera = a.dias_esperando != null ? t('alb.days', { n: a.dias_esperando }) : dataCurta(a.emitido_at)
            return (
              <FilaClicable key={a.id} to={ruta}>
                <TableCell>
                  <Link to={ruta} className="font-medium whitespace-nowrap text-primary tabular-nums hover:underline">
                    {a.numero_completo ?? t('alb.no_number')}
                  </Link>
                  <Secundari peces={[
                    { text: a.producto, fins: 'xl' },
                    { text: espera, fins: 'lg' },
                    { text: a.tipo, fins: 'md' },
                    { text: kilos, fins: 'md' },
                  ]} />
                </TableCell>
                <TableCell className="hidden text-center md:table-cell"><Badge variant="outline">{a.tipo}</Badge></TableCell>
                <TableCell className="hidden text-muted-foreground xl:table-cell">{a.producto ?? '—'}</TableCell>
                <TableCell className="hidden text-center tabular-nums whitespace-nowrap md:table-cell">{kilos}</TableCell>
                <TableCell className="text-center">
                  <div className="flex flex-col items-center gap-1">
                    <Badge className={cn('whitespace-normal', estilEstatAlbara(a.estado))}>{t(`alb.st_${a.estado}`)}</Badge>
                    {a.rechazo !== 'cap' && (
                      <Badge className="whitespace-normal bg-error-fondo text-error">{t(`alb.rj_${a.rechazo}`)}</Badge>
                    )}
                  </div>
                </TableCell>
                <TableCell className="hidden text-center whitespace-nowrap tabular-nums text-muted-foreground lg:table-cell">
                  {espera}
                </TableCell>
                <TableCell>
                  <div className="flex flex-col items-center justify-center gap-1 md:flex-row">
                    <BotoIcona icona={Eye} etiqueta={t('alb.a_open')} onClick={() => navigate(ruta)} />
                  </div>
                </TableCell>
              </FilaClicable>
            )
          })}
        </TableBody>
      </Table>
      </>
    )
  }

  /** Los correos: quién, para qué, por dónde salió y si salió. */
  function taulaEnviaments() {
    if (enviamentsFiltrats.length === 0) {
      return (
        <p className="text-sm text-muted-foreground">
          {t(enviaments.length === 0 ? 'doc.empty_sends' : 'doc.no_match_sends')}
        </p>
      )
    }
    const llista = ordenaFiles(enviamentsFiltrats, COLS_ENVIAMENTS, ordEnviaments.ordre)
    // Móvil: destinatario, estado y acción. `md`: + fecha. `lg`: + propósito y documento.
    // `xl`: + función.
    return (
      <>
      {selector('doc-ordre-enviaments', ordEnviaments, DEFECTE, [
        { col: 'desti', etiqueta: t('doc.c_to') },
        { col: 'estat', etiqueta: t('doc.c_status') },
        { col: 'data', etiqueta: t('doc.c_date') },
        { col: 'proposit', etiqueta: t('doc.c_purpose') },
      ])}
      <Table>
        <TableHeader>
          <TableRow>
            {cap(ordEnviaments, 'data', t('doc.c_date'), 'hidden md:table-cell')}
            {cap(ordEnviaments, 'desti', t('doc.c_to'))}
            {cap(ordEnviaments, 'proposit', t('doc.c_purpose'), 'hidden lg:table-cell')}
            {cap(ordEnviaments, 'funcio', t('doc.c_function'), 'hidden xl:table-cell')}
            <TableHead className="hidden lg:table-cell">{t('doc.c_document')}</TableHead>
            {cap(ordEnviaments, 'estat', t('doc.c_status'))}
            <TableHead className="w-15 md:w-22">
              <span className="sr-only md:not-sr-only">{t('doc.c_actions')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {llista.map((e) => {
            const numero = e.documento_id ? numeroPerDocument.get(e.documento_id) : null
            const proposit = CLAU_PROPOSIT[e.proposito] ? t(CLAU_PROPOSIT[e.proposito]) : e.proposito
            const quan = dataHora(e.enviado_at ?? e.created_at)
            return (
              <TableRow key={e.id}>
                <TableCell className="hidden text-center text-muted-foreground tabular-nums md:table-cell">
                  {quan}
                </TableCell>
                {/* `wrap-anywhere`: un correo es una sola palabra larga, y en una tabla de
                    ancho automático solo así deja de imponer su ancho a la columna. */}
                <TableCell>
                  <span className="block font-medium wrap-anywhere">{e.destinatario}</span>
                  <Secundari peces={[
                    { text: e.funcion, fins: 'xl' },
                    { text: proposit, fins: 'lg' },
                    { text: numero, fins: 'lg' },
                    { text: quan, fins: 'md' },
                  ]} />
                </TableCell>
                <TableCell className="hidden text-center lg:table-cell">
                  <Badge variant="outline" className="whitespace-normal">{proposit}</Badge>
                </TableCell>
                <TableCell className="hidden text-muted-foreground xl:table-cell">{e.funcion ?? '—'}</TableCell>
                <TableCell className="hidden text-center whitespace-nowrap tabular-nums text-muted-foreground lg:table-cell">
                  {/* Sin número no se inventa nada: la mayoría de los correos no llevan
                      documento, y el `documento_id` de los que lo llevan puede apuntar a
                      uno que ya no está (la FK es `on delete cascade`, pero la fila del
                      envío se va con él). */}
                  {numero ?? '—'}
                </TableCell>
                <TableCell className="text-center">
                  <Badge className={cn('whitespace-normal', ESTIL_ENVIAMENT[e.estado])}>{t(CLAU_ENVIAMENT[e.estado])}</Badge>
                  {e.estado === 'error' && e.error && (
                    <p className="mt-1 text-left text-xs wrap-anywhere text-error">{e.error}</p>
                  )}
                </TableCell>
                <TableCell>
                  {/* Solo los correos de un documento: el resto (accesos, avisos) no se
                      reenvían desde aquí, cada uno tiene su propia pantalla. */}
                  {e.proposito === 'document' && e.documento_id && (
                    <div className="flex flex-col items-center justify-center gap-1 md:flex-row">
                      <BotoIcona
                        icona={reenviant === e.documento_id ? Loader2 : Mail}
                        etiqueta={t('doc.a_resend_mail')}
                        className={reenviant === e.documento_id ? '[&_svg]:animate-spin' : undefined}
                        disabled={reenviant === e.documento_id}
                        onClick={() => void reenvia(e.documento_id!, numero ?? null, e.destinatario)}
                      />
                    </div>
                  )}
                </TableCell>
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
      </>
    )
  }

  // Un CONV «pendent» no espera nada de nadie (se firma por su circuito): no es un pendiente.
  // Primero el buscador de la bandeja; después, los filtros del panel con sus contadores.
  const signaturesBase = useMemo(() => filtraCerca(
    signatures.filter((x) => x.estat !== 'pendent' || x.admet_canvas),
    q, (x) => [x.numero_completo, x.tipo, x.org_nom, x.signant_nom],
  ), [signatures, q])
  const { files: signaturesFiltrades, facetes: facetesSig } = useMemo(
    () => calculaFacetes(signaturesBase, DEF_CLIENT_SIG, DEF_SIGNATURES, fmSig.filtres),
    [signaturesBase, fmSig.filtres],
  )

  // Los textos del panel y de los chips de «Signatures».
  const etiquetaSig = useCallback((dim: string) => t(ETIQUETA_DIM_SIG[dim] ?? dim), [t])
  const textValorSig = useCallback((dim: string, valor: string | null): string => {
    if (dim === 'via') return valor === null ? t('doc.f_sig_sense_via') : t(clauVia(valor as NonNullable<SignaturaBandeja['via']>))
    if (valor === null) return t('pf.sense_valor')
    if (dim === 'estat') return t(`doc.f_sig_${valor}`)
    if (dim === 'tipus') return t(etiquetaTipusDocument(valor as DocumentoTipo))
    return valor
  }, [t])
  const seccionsSig = useMemo(
    () => seccionsDe(DEF_SIGNATURES, facetesSig, fmSig.filtres, { etiqueta: etiquetaSig, text: textValorSig, obertes: ['estat'] }),
    [facetesSig, fmSig.filtres, etiquetaSig, textValorSig],
  )
  const textXipSig = (x: XipDef) =>
    textXipDe(x, partsXip(x, { etiqueta: etiquetaSig, text: textValorSig, etiquetaRang: () => t('doc.c_date'), t }))
  const periodeSig = periodeDe(DEF_SIGNATURES, fmSig, 'periode', { t, etiqueta: t('doc.c_date'), rapids: true, avui: avuiLocal() })

  /** Sin filas: con un solo estado marcado (y nada más), su frase de siempre; si no, la genérica. */
  function buitSignatures(): string {
    const estats = Array.isArray(fmSig.filtres.estat) ? fmSig.filtres.estat : []
    if (fmSig.actius === 1 && estats.length === 1 && estats[0]) return t(`doc.empty_sig_${estats[0]}`)
    return t(signaturesBase.length === 0 ? 'doc.empty_sig' : 'doc.no_match_sig')
  }

  /** La firma de cada documento: quién, por dónde, cuándo y qué se puede hacer. */
  function taulaSignatures() {
    if (signaturesFiltrades.length === 0) {
      return <p className="text-sm text-muted-foreground" data-testid="doc-sig-buit">{buitSignatures()}</p>
    }
    const llista = ordenaFiles(signaturesFiltrades, COLS_SIGNATURES, ordSignatures.ordre)
    // Móvil: número (con la organización debajo), estado y acciones. `md`: + vía y fecha.
    return (
      <Table data-testid="doc-taula-signatures">
        <TableHeader>
          <TableRow>
            {cap(ordSignatures, 'numero', t('doc.c_number'))}
            {cap(ordSignatures, 'org', t('doc.c_org'), 'hidden @xl:table-cell')}
            {cap(ordSignatures, 'via', t('doc.c_via'), 'hidden @lg:table-cell')}
            {cap(ordSignatures, 'estat', t('doc.c_status'))}
            {cap(ordSignatures, 'data', t('doc.c_date'), 'hidden @lg:table-cell')}
            <TableHead className="w-15 @lg:w-36">
              <span className="sr-only @lg:not-sr-only">{t('doc.c_actions')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {llista.map((x) => {
            const ruta = rutaSignatura(x)
            const quan = dataCurta(dataSignatura(x))
            const via = x.via ? t(clauVia(x.via)) : null
            return (
              <FilaClicable key={x.documento_id} data-testid="fila-signatura"
                to={ruta ?? undefined} onObre={() => void descarregador.mostra(x.documento_id)}>
                <TableCell>
                  {ruta
                    ? <Link to={ruta} className="font-medium text-primary tabular-nums hover:underline">{x.numero_completo}</Link>
                    : <TitolFila onObre={() => void descarregador.mostra(x.documento_id)} className="tabular-nums">{x.numero_completo}</TitolFila>}
                  <Secundari contenidor peces={[
                    { text: x.org_nom, fins: 'lg' },
                    { text: via, fins: 'md' },
                    { text: quan, fins: 'md' },
                  ]} />
                  {x.modo === 'prueba' && (
                    <Badge className="mt-1 bg-coral-suave text-coral-texto">{t('doc.mode_test')}</Badge>
                  )}
                </TableCell>
                <TableCell className="hidden text-muted-foreground @xl:table-cell">{x.org_nom ?? '—'}</TableCell>
                <TableCell className="hidden text-center text-muted-foreground @lg:table-cell">{via ?? '—'}</TableCell>
                <TableCell className="text-center">
                  <BadgeSignatura estat={x.estat} perspectiva="equip" />
                </TableCell>
                <TableCell className="hidden text-center whitespace-nowrap tabular-nums text-muted-foreground @lg:table-cell">
                  {quan}
                </TableCell>
                <TableCell>
                  <div className="flex flex-col items-center justify-center gap-1 @lg:flex-row">
                    <BotoIcona
                      icona={FileText}
                      etiqueta={t('doc.a_view_pdf')}
                      disabled={descarregador.ocupat === x.documento_id}
                      onClick={() => void descarregador.mostra(x.documento_id)}
                    />
                    {TIPUS_ENVIABLES_SIG.has(x.tipo) && x.estat === 'pendent' && (
                      <BotoIcona
                        icona={reenviant === x.documento_id ? Loader2 : Mail}
                        etiqueta={t('doc.a_resend_mail')}
                        className={reenviant === x.documento_id ? '[&_svg]:animate-spin' : undefined}
                        disabled={reenviant === x.documento_id}
                        onClick={() => void reenvia(x.documento_id, x.numero_completo, null)}
                      />
                    )}
                    <AccionsSignatura sig={x} variant="icones" ambBadge={false}
                      onCanvi={() => { void carregaSignatures(); void refresca() }} />
                  </div>
                </TableCell>
              </FilaClicable>
            )
          })}
        </TableBody>
      </Table>
    )
  }

  const buitKey = documents.length === 0 ? 'doc.empty' : 'doc.no_match'

  return (
    <Card>
      {dialeg}
      <CardHeader>
        <CardTitle>{t('doc.title')}</CardTitle>
        <p className="mt-1 text-sm text-muted-foreground">{t('doc.subtitle')}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <Input
          type="search"
          placeholder={t('doc.search')}
          value={cerca}
          onChange={(e) => setCerca(e.target.value)}
        />
        {carregant && <p className="text-sm text-muted-foreground">{t('c.loading')}</p>}
        {error && <p className="text-sm text-destructive">{t('c.load_error')}</p>}

        {!carregant && !error && (
          <Tabs defaultValue={pestanyaInicial}>
            {/* Las tres etiquetas no caben a 360 px: la lista scrollea ella sola en vez
                de empujar la página entera hacia la derecha. */}
            <div className="min-w-0 overflow-x-auto">
              <TabsList>
                <TabsTrigger value="tots">{t('doc.tab_all', { n: tots.length })}</TabsTrigger>
                <TabsTrigger value="error">{t('doc.tab_error', { n: ambError.length })}</TabsTrigger>
                <TabsTrigger value="conciliar">{t('doc.tab_toreconcile', { n: perConciliar.length })}</TabsTrigger>
                <TabsTrigger value="discrepancia">{t('doc.tab_mismatch', { n: ambDiscrepancia.length })}</TabsTrigger>
                <TabsTrigger value="enviaments">{t('doc.tab_sends', { n: enviamentsFiltrats.length })}</TabsTrigger>
                <TabsTrigger value="signatures">{t('doc.tab_signatures', { n: signatures.filter((x) => x.estat === 'signat').length })}</TabsTrigger>
              </TabsList>
            </div>

            <TabsContent value="tots" className="space-y-2">
              {taula(tots, buitKey, 'doc-ordre-tots')}
            </TabsContent>

            <TabsContent value="error" className="space-y-2">
              <p className="text-sm text-muted-foreground">{t('doc.error_hint')}</p>
              {taula(ambError, 'doc.empty_error', 'doc-ordre-error')}
            </TabsContent>

            <TabsContent value="conciliar" className="space-y-2">
              <p className="text-sm text-muted-foreground">{t('doc.hint_toreconcile')}</p>
              {taulaAlbarans(perConciliar, 'doc.empty_toreconcile', ordConciliar, ORDRE_CONCILIAR, 'doc-ordre-conciliar')}
            </TabsContent>

            <TabsContent value="discrepancia" className="space-y-2">
              <p className="text-sm text-muted-foreground">{t('doc.hint_mismatch')}</p>
              {taulaAlbarans(ambDiscrepancia, 'doc.empty_mismatch', ordDiscrepancia, DEFECTE, 'doc-ordre-discrepancia')}
            </TabsContent>

            <TabsContent value="enviaments" className="space-y-2">
              <p className="text-sm text-muted-foreground">{t('doc.hint_sends')}</p>
              {enviamentsAmbError > 0 && (
                <p className="text-sm text-error">{t('doc.sends_failed', { n: enviamentsAmbError })}</p>
              )}
              {enviaments.length >= MAX_ENVIAMENTS && (
                <p className="text-xs text-muted-foreground">
                  {t('doc.limit_sends', { n: MAX_ENVIAMENTS })}
                </p>
              )}
              {taulaEnviaments()}
            </TabsContent>

            <TabsContent value="signatures" className="space-y-3">
              <p className="text-sm text-muted-foreground">{t('doc.hint_signatures')}</p>
              <LlistatAmbFiltres
                id="doc-sig-pf"
                clauPanell={CLAU_FILTRES_SIG}
                fm={fmSig}
                seccions={seccionsSig}
                textXip={textXipSig}
                periodes={[periodeSig]}
                n={signaturesFiltrades.length}
                total={signaturesBase.length}
                eines={ampleSig > 0 && ampleSig < AMPLE_TOTES_SIG && selector('doc-ordre-signatures', ordSignatures, DEFECTE, [
                  { col: 'numero', etiqueta: t('doc.c_number') },
                  { col: 'estat', etiqueta: t('doc.c_status') },
                  { col: 'data', etiqueta: t('doc.c_date') },
                  { col: 'via', etiqueta: t('doc.c_via') },
                  { col: 'org', etiqueta: t('doc.c_org') },
                ], 'w-full min-w-0 sm:w-72')}
              >
                <div ref={refSig} className="@container">{taulaSignatures()}</div>
              </LlistatAmbFiltres>
            </TabsContent>
          </Tabs>
        )}

        {/* El visor de PDF. Una sola vez por pantalla: el modal se pinta en un portal,
            así que da igual dentro de qué pestaña esté la fila que lo abrió. */}
        {descarregador.visor}
      </CardContent>
    </Card>
  )
}

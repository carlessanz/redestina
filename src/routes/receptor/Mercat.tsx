// Mercat del receptor: las ofertas vivas que le encajan.
//
// No hace falta filtrar por tipo de receptor en el cliente: la política de `excedentes`
// ya solo deja ver las compatibles con la matriz `modalitat_receptor_compat` (§4bis).
// Mostrar interés es la RPC `manifestar_interes`, que deja la fila exactamente igual
// que el diálogo de WhatsApp y cae en la misma cola de aprobación del equipo.
//
// ⚠️ LA OFERTA YA SOLICITADA NO DICE «Sol·licitats 300 kg», DICE EN QUÉ PUNTO ESTÁ. Esa
// píldora no distinguía «l'equip encara ho ha de decidir» de «ja és teva», que para quien
// tiene que reservar furgoneta y cámara es toda la diferencia. La etapa la calcula
// `puntInteres()`, el mismo módulo que narra la pantalla de Interessos.
//
// ⚠️ `estado === 'pendent'` SÍ enseña el botón: significa que el equipo le mandó la oferta
// y todavía no ha contestado. Es la fila que existe justamente para que la conteste.
//
// 🔗 LA OFERTA ABIERTA VIVE EN LA URL (fase 4 de los puntos 4-6, Excel 4.2): `?oferta=<id>`
// abre su detalle y `&accio=interes`, el formulario de interés. Es el enlace que llevan los
// mensajes («obre l’enllaç i indica els kg…»), y sobrevive al login (`lib/destiLogin.ts`). Si
// la oferta ya no está en el Mercat de esta entidad —asignada, cerrada, la RLS no la deja ver—
// se dice arriba, en vez de abrir un diálogo vacío.
//
// 🧺 OFERTAS MULTIPRODUCTO (fase 6b, 25-11-2026): `?disponibilitat=<id>` —el enlace del mensaje
// único de una disponibilidad— abre `DialegSollicitudMultiproducte`: varios productos del grupo
// con UNA fecha y un solo envío (`manifestar_interes_multiple`). Las tarjetas de un mismo grupo
// llevan un distintivo y el botón «Demana diversos productes».

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { useT } from '../../lib/i18n'
import { useOrganitzacio } from '../../hooks/useAppContext'
import { useConveni } from '../../hooks/useConveni'
import { clauErrorInteres, manifestaInteres } from '../../lib/ofertes'
import { ESTATS_SIMPLES_INTERES, estatSimpleInteres, puntInteres } from '../../lib/procesOferta'
import { avuiMadrid, dataCurta, kg as fmtKg, preu as fmtPreu } from '../../lib/format'
import { CATEGORIES_PRODUCTE, categoriaDeFamilia } from '../../lib/filtresMercat'
import { provinciesDe } from '../../lib/territori'
import type { DefinicioFiltres, XipDef } from '../../lib/filtresDef'
import { calculaFacetes, type DefClient } from '../../lib/facetesClient'
import { partsXip, periodeDe, seccionsDe, textXipDe } from '../../lib/seccionsFiltres'
import { useFiltresMultiples } from '../../hooks/useFiltresMultiples'
import { useTerritori } from '../../hooks/useTerritori'
import LlistatAmbFiltres from '../../components/filtres/LlistatAmbFiltres'
import BadgeEstat from '../../components/proces/BadgeEstat'
import { FotoOfertaResolta, useFotosOfertes } from '../../components/FotosOferta'
import type { ConvenioTipo, Excedente, Modalitat, OfertaRespuesta } from '../../types'
import DialegFirmaConveni from '../../components/DialegFirmaConveni'
import { convenisQueFalten, type Equivalencia } from '../../lib/convenisEquivalents'
import { MODALITATS_IDS, ambPreu, modalitatsDe, modalitatsPossibles, textModalitats } from '../../lib/modalitats'
import SelectorModalitat from '../../components/SelectorModalitat'
import { isoRecollida } from '../../lib/franja'
import CampsRecollida from '../../components/CampsRecollida'
import { llegeixMercatVist, marcaMercatVist } from '../../lib/avisos'
import { useAppContext } from '../../hooks/useAppContext'
import { useDialegPerUrl } from '../../hooks/useDialegPerUrl'
import { rutaPropostaCanvis } from '../../lib/enllacosDirectes'
import { Link } from 'react-router'
import CarregantSeccio from '../../components/CarregantSeccio'
import DialegSollicitudMultiproducte from '../../components/DialegSollicitudMultiproducte'
import DetallOfertaReceptor, { preuDe } from '../../components/DetallOfertaReceptor'
import type { OfertaReceptor } from '../../components/DetallOfertaReceptor'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'

/** Lo único que hace falta de la respuesta propia para contar su etapa. */
type RespostaMeva = Pick<OfertaRespuesta, 'id' | 'excedente_id' | 'estado' | 'aprovacio' | 'kg_solicitados'>

/** `disponible_hasta` ya pasada: la oferta sigue publicada, pero no se puede pedir. */
/**
 * La oferta del Mercat: las columnas de `OfertaReceptor` y, para el diálogo de interés, los días
 * de recogida (fase 4: `CampsRecollida` deshabilita los que no son; la base los rechaza con
 * `dia_fora_dies`).
 */
type OfertaMercat = OfertaReceptor & Pick<Excedente, 'dies_recollida'> & {
  /** Multiproducto (fase 6): el grupo de la oferta, o null si va sola. */
  disponibilitat_id: string | null
}

// ---------------------------------------------------------------------------
// Los filtros (filtros unificados, 01-12-2026): el panel lateral común, plegado de entrada, con
// selección múltiple y contadores por opción (`facetesClient`, sobre las ofertas ya cargadas). Las
// mismas dimensiones que tenía la barra de antes y el rango «Disponible fins». Se recuerdan por
// entidad con la clave de siempre (`mercat:<entidad>`; lo guardado por la barra vieja se lee y se
// traduce a listas) y viajan en la URL (`?f_comarca=…`) junto a `?oferta=` y `?disponibilitat=`,
// que no se tocan.
// ---------------------------------------------------------------------------

/** El estado del interés propio: «Per demanar» si todavía no lo ha pedido, si no su estado simple. */
const ESTATS_MERCAT: readonly string[] = ['per_demanar', ...ESTATS_SIMPLES_INTERES]

const DEF_MERCAT: DefinicioFiltres = {
  dimensions: [
    { clau: 'provincia', tipus: 'oberta' },
    { clau: 'comarca', tipus: 'oberta' },
    { clau: 'categoria', tipus: 'tancada', valors: CATEGORIES_PRODUCTE },
    { clau: 'producte', tipus: 'oberta' },
    { clau: 'modalitat', tipus: 'tancada', valors: MODALITATS_IDS, ambNull: true },
    { clau: 'estat', tipus: 'tancada', valors: ESTATS_MERCAT },
  ],
}

/** La etiqueta de cada dimensión (literales: los ve `tests/cobertura.test.ts`). */
const ETIQUETA_MERCAT: Record<string, string> = {
  provincia: 'fl.d_provincia',
  comarca: 'fl.d_comarca',
  categoria: 'fl.d_categoria',
  producte: 'fl.d_producte',
  modalitat: 'fl.d_modalitat',
  estat: 'fl.d_estat',
}

/** Las secciones que se abren desplegadas. */
const OBERTES_MERCAT = ['categoria', 'modalitat'] as const

function vencuda(o: Pick<OfertaReceptor, 'disponible_hasta'>, avui: string): boolean {
  return o.disponible_hasta != null && o.disponible_hasta.slice(0, 10) < avui
}

export default function Mercat() {
  const { t } = useT()
  const { bloqueja, tipusVigents, tallPassat, recarrega: recarregaConveni } = useConveni()
  const [dlgConveni, setDlgConveni] = useState(false)
  const organitzacio = useOrganitzacio('entidad')
  const ctxSessio = useAppContext().ctx
  const ctxUserId = ctxSessio?.userId ?? null
  // Las fichas de entidad de la cuenta: con varias, la solicitud multiproducto pregunta con cuál.
  const entitatsMeves = (ctxSessio?.organitzacions ?? [])
    .filter((o) => o.tipo === 'entidad').map((o) => ({ id: o.id, nombre: o.nombre }))
  // `dies_recollida` (fase 4) solo lo usa el diálogo de interés: no es columna de `OfertaReceptor`.
  const [ofertes, setOfertes] = useState<OfertaMercat[]>([])
  const [meves, setMeves] = useState<Record<string, RespostaMeva>>({})
  // La matriz `convenios_exigidos`, fila `parte = 'recibe'`: qué convenio exige cada
  // modalidad a quien recibe (hoy donació → don_rec; venda y maquila → com). Se lee de la
  // tabla, que es catálogo legible, para que cambiar la regla no obligue a tocar esto.
  const [exigits, setExigits] = useState<Record<string, ConvenioTipo[]>>({})
  const [equivalents, setEquivalents] = useState<Equivalencia[]>([])
  const [carregant, setCarregant] = useState(true)
  const [errorCarrega, setErrorCarrega] = useState(false)
  const [obert, setObert] = useState<OfertaMercat | null>(null)
  /** El diálogo abre en detalle (tocar la tarjeta) o directamente en el interés (el botón). */
  const [mode, setMode] = useState<'detall' | 'interes'>('detall')
  const [kg, setKg] = useState('')
  const [preu, setPreu] = useState('')
  // Cuándo la quiere recoger (rebanada 3): día dentro de la disponibilidad y hora dentro de
  // la franja. Opcional: si no lo dice, la fija el equipo al aprobar.
  const [diaRec, setDiaRec] = useState('')
  const [horaRec, setHoraRec] = useState('')
  /** La modalidad con la que pide la entrega, si la oferta se ofrece de varias (D2). */
  const [modalitat, setModalitat] = useState<Modalitat | ''>('')
  /** Las que puede recibir alguna de mis entidades; null = no se pudo leer (no se filtra). */
  const [compat, setCompat] = useState<Modalitat[] | null>(null)
  const [enviant, setEnviant] = useState(false)
  // La oferta abierta y el modo, en la URL (`?oferta=…&accio=interes`).
  const dialeg = useDialegPerUrl(['oferta', 'accio'] as const)
  const ofertaUrl = dialeg.valors.oferta
  const accioUrl = dialeg.valors.accio
  /** La oferta de la URL que ya se ha abierto: los refrescos de la lista no la reabren. */
  const aplicada = useRef<string | null>(null)
  // La disponibilidad (multiproducto) en la URL, con su propio parámetro: no toca `oferta`/`accio`.
  const dialegGrup = useDialegPerUrl(['disponibilitat'] as const)
  const disponibilitatUrl = dialegGrup.valors.disponibilitat

  const entidadId = organitzacio?.id ?? null

  // 1A (20270501100000): una entidad INACTIVA no ve ofertas nuevas —la RLS del mercado la deja
  // fuera—, así que el Mercat vacío necesita decir por qué. Su propia ficha la puede leer.
  // `null` = no se sabe (no se avisa: decide la base).
  const [inactiva, setInactiva] = useState<boolean | null>(null)
  useEffect(() => {
    if (!entidadId) { setInactiva(null); return }
    let viu = true
    void supabase.from('entidades').select('activo').eq('id', entidadId).maybeSingle()
      .then(({ data }) => { if (viu) setInactiva(data ? data.activo === false : null) })
    return () => { viu = false }
  }, [entidadId])

  // Los filtros (provincia, zona, tipo de producto, producto, modalidad, estado y «disponible
  // fins»; `DEF_MERCAT`). Por defecto, sin filtro: se ve todo lo que la RLS deja ver. Recordados
  // por entidad en este navegador y reflejados en la URL.
  // ⚠️ D3: ni el municipio ni su código llegan aquí; la provincia sale de la COMARCA (las de una
  //    comarca repartida, todas: `territori.ts`). Los extractores se montan más abajo, después de
  //    `puntDe` y `compatibles`, sin hooks: van detrás del `return` temprano.
  const territori = useTerritori()
  const fm = useFiltresMultiples(entidadId ? `mercat:${entidadId}` : null, DEF_MERCAT, { url: true })

  const carrega = useCallback(async () => {
    // ⚠️ Columnas explícitas y en UN literal (§7): sin `texto_oferta`, `id_excedente`,
    // `productor_id` ni `ubicacion_id`, que identifican a la productora (D3). La lista y su
    // porqué, en `OfertaReceptor`.
    const [exc, resp, exi] = await Promise.all([
      supabase.from('excedentes')
        .select('id, estado, familia, producto, variedad, kg_total, num_caixes, tipo_caixa, retorn_envasos, modalitat, modalitats, causa, disponible_hasta, horari_recollida, hora_recollida_inici, hora_recollida_fi, observacions, preu_minim, producte_al_camp, comarca, format_entrega, transport_propi, fotos, foto_producte, created_at, validada_at, dies_recollida, disponibilitat_id')
        .in('estado', ['publicada', 'parcial'])
        .order('created_at', { ascending: false }),
      entidadId
        ? supabase.from('oferta_respuestas').select('id, excedente_id, estado, aprovacio, kg_solicitados').eq('entidad_id', entidadId)
        : Promise.resolve({ data: [], error: null }),
      supabase.from('convenios_exigidos').select('valorizacion, tipo_convenio').eq('parte', 'recibe'),
    ])
    // Los convenios anteriores siguen valiendo para lo que valían (fase 5 del 08-10-2026).
    const eqs = await supabase.from('convenis_equivalents').select('tipo_nou, tipo_antic, valorizacion')
    setEquivalents((eqs.data ?? []) as Equivalencia[])
    // Qué modalidades puede recibir (05-10-2026): una oferta «donació o venda» la ve una
    // empresa, pero solo puede pedir la venta. Si falla, no se filtra: la base decide igual.
    const cm = await supabase.rpc('modalitats_compatibles_meves')
    setCompat(cm.error ? null : modalitatsDe(cm.data))
    if (exc.error) { setErrorCarrega(true); setCarregant(false); return }
    setErrorCarrega(false)
    setOfertes((exc.data ?? []) as OfertaMercat[])
    const per: Record<string, RespostaMeva> = {}
    for (const r of (resp.data ?? []) as RespostaMeva[]) per[r.excedente_id] = r
    setMeves(per)
    const mapa: Record<string, ConvenioTipo[]> = {}
    for (const f of (exi.data ?? []) as { valorizacion: string; tipo_convenio: ConvenioTipo }[]) {
      (mapa[f.valorizacion] ??= []).push(f.tipo_convenio)
    }
    setExigits(mapa)
    setCarregant(false)
  }, [entidadId])

  useEffect(() => {
    void carrega()
    const canal = supabase
      .channel('mercat-receptor')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'excedentes' }, () => void carrega())
      .subscribe()
    return () => { void supabase.removeChannel(canal) }
  }, [carrega])

  // «Noves» (05-10-2026, rebanada 2): lo publicado desde la última vez que se salió del
  // Mercat. Se lee al entrar y se marca al SALIR, así que las tarjetas dicen «Nova» durante
  // toda la visita y el badge del menú no vuelve hasta que haya algo más nuevo.
  const [vistAt, setVistAt] = useState<string | null | undefined>(undefined)
  const userId = ctxUserId
  useEffect(() => {
    if (!userId) return
    void llegeixMercatVist(userId).then(setVistAt)
    return () => { void marcaMercatVist() }
  }, [userId])
  const esNova = (o: OfertaReceptor & { created_at?: string; validada_at?: string | null }) => {
    if (vistAt === undefined) return false
    if (vistAt === null) return false
    const quan = o.validada_at ?? o.created_at
    return quan != null && quan > vistAt
  }

  /** Las modalidades de la oferta que esta entidad puede recibir (05-10-2026). */
  function compatibles(o: OfertaReceptor): Modalitat[] {
    return modalitatsPossibles(o, compat)
  }
  /** Y de esas, las que puede pedir hoy: desde el corte, solo las que tienen su convenio. */
  function possibles(o: OfertaReceptor): Modalitat[] {
    return modalitatsPossibles(o, compat, tallPassat
      ? (m) => convenisQueFalten(m, exigits[m] ?? [], tipusVigents, equivalents).length === 0
      : undefined)
  }

  /** Prepara el diálogo para una oferta (lo llama el efecto que lee la URL). */
  function prepara(o: OfertaMercat, m: 'detall' | 'interes') {
    setObert(o)
    setMode(m)
    setKg(String(o.kg_total ?? ''))
    setPreu(o.preu_minim != null ? String(o.preu_minim) : '')
    const ms = possibles(o)
    setModalitat(ms.length === 1 ? ms[0] : '')
    setDiaRec('')
    setHoraRec('')
  }

  /** Abrir desde la pantalla es escribir la URL: el efecto de abajo hace el resto. */
  function obre(o: OfertaMercat, m: 'detall' | 'interes') {
    dialeg.obre({ oferta: o.id, accio: m === 'interes' ? 'interes' : null })
  }

  // La URL manda: con `?oferta=` y la lista ya cargada, se abre esa oferta una vez. Si ya la ha
  // pedido, en detalle (con su estado), no en el formulario: no se pide dos veces. Sin
  // `?oferta=`, cerrado.
  useEffect(() => {
    if (!ofertaUrl) { aplicada.current = null; setObert(null); return }
    if (carregant || aplicada.current === ofertaUrl) return
    const o = ofertes.find((x) => x.id === ofertaUrl)
    if (!o) return
    aplicada.current = ofertaUrl
    const meva = meves[o.id]
    const jaDemanada = meva != null && meva.estado !== 'pendent'
    prepara(o, accioUrl === 'interes' && !jaDemanada ? 'interes' : 'detall')
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al cambiar la oferta de la URL o al llegar la lista; `prepara` y `accioUrl` se leen en ese momento
  }, [ofertaUrl, carregant, ofertes])

  async function envia() {
    if (!obert || !entidadId) return
    const nKg = Number(kg.replace(',', '.'))
    if (!nKg || nKg <= 0) { toast.error(t('mk.need_kg')); return }
    // Más de lo que hay no: la base también lo rechaza (`kg_maxim`), pero decirlo aquí
    // ahorra el viaje y el mensaje llega antes.
    if (obert.kg_total != null && nKg > Number(obert.kg_total)) {
      toast.error(t('mk.max_kg', { n: fmtKg(obert.kg_total) }))
      return
    }
    const ms = possibles(obert)
    const triada = modalitat || (ms.length === 1 ? ms[0] : '')
    if (ms.length > 1 && !triada) { toast.error(t('mk.need_mode')); return }
    if ((diaRec && !horaRec) || (!diaRec && horaRec)) { toast.error(t('mk.need_dia_hora')); return }
    const recollida = isoRecollida(diaRec, horaRec)
    setEnviant(true)
    const r = await manifestaInteres({
      excedenteId: obert.id,
      entidadId,
      kg: nKg,
      // Solo la venta lleva precio: ni la donación ni la maquila (deuda 180, 20270607100000).
      preu: preu === '' || triada !== 'venda' ? null : Number(preu.replace(',', '.')),
      modalitat: triada || null,
      recollida,
    })
    setEnviant(false)
    if (!r.ok) {
      const e = clauErrorInteres(r.error)
      toast.error(t(e.clau, e.vars))
      return
    }
    toast.success(t('mk.sent'))
    dialeg.tanca()
    await carrega()
  }

  // Las URLs firmadas de todas las fotos de la pantalla, en lote (antes de cualquier
  // `return`: son hooks). `foto()` resuelve la principal de cada oferta —la suya, la del
  // producto o el icono—; las demás de la oferta abierta las firma `DetallOfertaReceptor`.
  const foto = useFotosOfertes(obert ? [...ofertes, obert] : ofertes)

  if (!entidadId) return <p className="text-sm text-muted-foreground">{t('po.no_org')}</p>

  const avui = avuiMadrid()

  /**
   * Por qué no se puede pedir esta oferta, o null si se puede. Una clave i18n, que es lo que
   * se enseña debajo del botón: en táctil no hay tooltip (§6ter).
   *
   * El convenio se mira POR MODALIDAD, no en bloque: `estat` de `useConveni` dice el más
   * avanzado de todos, y una entidad con `don_rec` vigente sale «vigent» aunque le falte el
   * `com` que exige una venta o una maquila. Antes del corte solo se avisa (como
   * `exigir_convenio()`); desde el corte, se bloquea.
   */
  const motiuNoPot = (o: OfertaReceptor): string | null => {
    if (vencuda(o, avui)) return 'mk.expired'
    if (!tallPassat) return null
    // Con varias modalidades basta con que UNA se pueda pedir (05-10-2026).
    const ms = compatibles(o)
    const faltes = ms.map((m) => convenisQueFalten(m, exigits[m] ?? [], tipusVigents, equivalents))
    if (ms.length > 0 && faltes.some((f) => f.length === 0) && !bloqueja) return null
    // Le falta para vender o maquilar pero no para recibir donaciones: el mensaje del `com`.
    if (faltes.length > 0 && ms.every((m) => m !== 'donacio')) return 'mk.cal_conveni_com'
    return 'avis_conv.bloquejat_rec'
  }

  /** El interés de esta entidad sobre una oferta, contado en una etapa (o null si se puede pedir). */
  const puntDe = (o: OfertaReceptor) => {
    const meva = meves[o.id]
    // Sin `meva`, o con la fila todavía `pendent`, esta oferta se puede pedir.
    return meva && meva.estado !== 'pendent'
      ? puntInteres({
        estado: meva.estado,
        aprovacio: meva.aprovacio,
        kg: meva.kg_solicitados,
        ofertaEstado: o.estado,
      })
      : null
  }

  const obertPunt = obert ? puntDe(obert) : null
  const obertMods = obert ? possibles(obert) : []
  // El precio se pide si la entrega elegida es una VENTA (la maquila no lleva precio desde
  // 20270607100000); sin elegir todavía, si la venta es una de las posibles.
  const obertVenda = modalitat ? modalitat === 'venda' : ambPreu(obertMods)
  const obertMotiu = obert ? motiuNoPot(obert) : null
  // El precio mínimo con coma y dos decimales, como lo escribe la gente; sin mínimo, sin cifra.
  // El enlace pedía una oferta que esta entidad ya no ve en el Mercat (asignada, cerrada, fuera
  // de su perfil): se dice, no se abre nada.
  const ofertaNoDisponible = ofertaUrl != null && !carregant && !errorCarrega
    && !ofertes.some((o) => o.id === ofertaUrl)
  const preuMinim = obert?.preu_minim != null
    ? fmtPreu(obert.preu_minim)
    : null

  // Los filtros. La modalidad mira las que ESTA entidad puede recibir de la oferta, no todas
  // las de la oferta; el estado, el de su interés («Per demanar» si todavía no lo ha pedido).
  const dc: DefClient<OfertaMercat> = {
    dims: [
      { clau: 'provincia', valor: (o) => provinciesDe(null, o.comarca, territori.perComarca) },
      { clau: 'comarca', valor: (o) => o.comarca },
      { clau: 'categoria', valor: (o) => categoriaDeFamilia(o.familia) },
      { clau: 'producte', valor: (o) => o.producto },
      { clau: 'modalitat', valor: (o) => compatibles(o) },
      { clau: 'estat', valor: (o) => { const p = puntDe(o); return p ? estatSimpleInteres(p).estat : 'per_demanar' } },
    ],
    rangs: [{ clau: 'periode', data: (o) => o.disponible_hasta }],
    cerca: (o) => [o.producto, o.variedad, o.comarca],
  }
  const { files: visibles, facetes } = calculaFacetes(ofertes, dc, DEF_MERCAT, fm.filtres)
  // Cuántas ofertas de cada disponibilidad ve esta entidad (el distintivo, solo si hay más de una).
  const germanes: Record<string, number> = {}
  for (const o of ofertes) if (o.disponibilitat_id) germanes[o.disponibilitat_id] = (germanes[o.disponibilitat_id] ?? 0) + 1
  // Las que ya ha pedido (con interés propio que no es una oferta por contestar): no se repiten.
  const jaDemanades = new Set(Object.values(meves).filter((r) => r.estado !== 'pendent').map((r) => r.excedente_id))
  const textValor = (dim: string, v: string | null): string => {
    if (v === null) return t('pf.sense_valor')
    if (dim === 'categoria') return t(v === 'altres' ? 'mk.f_other' : `pr.o_${v}`)
    if (dim === 'modalitat') return t(`od.mod_${v}`)
    if (dim === 'estat') return v === 'per_demanar' ? t('fl.v_per_demanar') : t(`est.i_${v}`)
    return v
  }
  const etiquetaDim = (dim: string) => t(ETIQUETA_MERCAT[dim] ?? dim)
  const seccions = seccionsDe(DEF_MERCAT, facetes, fm.filtres,
    { etiqueta: etiquetaDim, text: textValor, obertes: OBERTES_MERCAT })
  const textXip = (x: XipDef) =>
    textXipDe(x, partsXip(x, { etiqueta: etiquetaDim, text: textValor, etiquetaRang: () => t('fl.r_disponibilitat'), t }))
  const periode = periodeDe(DEF_MERCAT, fm, 'periode', { t, etiqueta: t('fl.r_disponibilitat') })

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('mk.titol_ofertes')}</CardTitle>
        <p className="mt-1 text-sm text-muted-foreground">{t('mk.subtitle')}</p>
      </CardHeader>
      <CardContent className="space-y-2">
        {/* Fase 5: tiene el convenio anterior de donación pero puede comprar o maquilar, y
            para eso le falta el Conveni de col·laboració. El aviso general no sale (para él ya
            está «vigent»): el botón para firmarlo va aquí. */}
        {tallPassat && !bloqueja && entidadId && (compat ?? []).some((m) =>
          convenisQueFalten(m, exigits[m] ?? [], tipusVigents, equivalents).length > 0) && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md bg-aviso-fondo p-3 text-sm text-aviso">
            <p className="min-w-0 flex-1">{t('mk.col_falta')}</p>
            <Button className="order-1 w-full sm:order-none sm:w-auto" onClick={() => setDlgConveni(true)}>
              {t('pend.sign')}
            </Button>
          </div>
        )}
        {entidadId && (
          <DialegFirmaConveni
            obert={dlgConveni}
            tipusOrg="entidad"
            orgId={entidadId}
            onTancar={() => setDlgConveni(false)}
            onFirmat={() => { setDlgConveni(false); recarregaConveni() }}
          />
        )}
        {carregant && <CarregantSeccio files={3} ambCapcalera={false} />}
        {!carregant && errorCarrega && (
          <p className="text-sm text-destructive">{t('c.error')}</p>
        )}
        {ofertaNoDisponible && (
          <div role="status" data-testid="enllac-no-disponible"
            className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md bg-aviso-fondo p-3 text-sm text-aviso">
            <p className="min-w-0 flex-1">{t('mk.enllac_no_disponible')}</p>
            <Button variant="outline" className="h-11 whitespace-normal md:h-8" onClick={dialeg.tanca}>
              {t('c.ok')}
            </Button>
          </div>
        )}
        {!carregant && inactiva === true && (
          <p className="rounded-md bg-aviso-fondo p-3 text-sm text-aviso" data-testid="mercat-inactiva">{t('mk.entitat_inactiva')}</p>
        )}
        {!carregant && !errorCarrega && ofertes.length === 0 && inactiva !== true && (
          <p className="text-sm text-muted-foreground">{t('mk.empty')}</p>
        )}
        {!carregant && !errorCarrega && ofertes.length > 0 && (
          <LlistatAmbFiltres
            id="mk-pf"
            clauPanell="receptor-mercat"
            fm={fm}
            seccions={seccions}
            textXip={textXip}
            periodes={[periode]}
            cerca={{ placeholder: t('mk.cerca') }}
            n={visibles.length}
            total={ofertes.length}
          >
            {visibles.length === 0 && (
              <p className="text-sm text-muted-foreground">{t('mk.f_empty', { n: ofertes.length })}</p>
            )}
            <div className="space-y-2">
              {visibles.map((o) => {
                const punt = puntDe(o)
                const motiu = motiuNoPot(o)
                // La tarjeta dice lo que un receptor mira primero (revisión del 23-09-2026):
                // producto, kg, modalidad, DÓNDE —la comarca, no el municipio (D3)— y precio si
                // hay. «Donació» va sin precio, a propósito.
                const detall = [
                  `${fmtKg(o.kg_total)} kg`,
                  textModalitats(compatibles(o), t) || null,
                  o.comarca,
                  preuDe(o),
                  o.disponible_hasta && !vencuda(o, avui) ? t('mk.until', { date: dataCurta(o.disponible_hasta) }) : null,
                ].filter(Boolean).join(' · ')
                return (
                  <div key={o.id} data-testid="mk-oferta" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
                    {/* Toda la parte izquierda abre el detalle: es lo que se toca para «ver más». */}
                    <button
                      type="button"
                      className="flex min-w-0 flex-1 items-center gap-3 text-left"
                      onClick={() => obre(o, 'detall')}
                    >
                      {/* La foto primero: es lo primero que mira un receptor (revisión del 23-09). */}
                      <FotoOfertaResolta foto={foto(o)} alt={o.producto ?? ''} className="size-16" />
                      <div className="min-w-0">
                      <div className="font-medium">
                        {o.producto ?? '—'}{o.variedad ? ` · ${o.variedad}` : ''}
                        {esNova(o) && (
                          <span className="ml-2 rounded-full bg-coral-suave px-2 py-0.5 text-xs font-semibold text-coral-texto">{t('mk.nova')}</span>
                        )}
                      </div>
                      <div className="text-xs text-muted-foreground">{detall}</div>
                      {/* Multiproducto: forma parte de una disponibilidad con otras ofertas que ve. */}
                      {o.disponibilitat_id && (germanes[o.disponibilitat_id] ?? 0) > 1 && (
                        <span className="mt-1 inline-block rounded-full bg-secondary px-2 py-0.5 text-xs font-medium text-secondary-foreground"
                          data-testid="mk-badge-grup">
                          {t('smp.badge', { n: germanes[o.disponibilitat_id] })}
                        </span>
                      )}
                      {vencuda(o, avui) && (
                        <div className="text-xs font-medium text-error">{t('mk.expired')}</div>
                      )}
                      <div className="mt-0.5 text-xs font-medium text-primary">{t('mk.see_detail')}</div>
                      </div>
                    </button>
                    {punt ? (
                      // En móvil, a su propia fila (como el botón «M'interessa»): al lado de la foto
                      // dejaba ~70 px al nombre y «Carbassa · Nova» se salía de su caja (auditoría
                      // de desbordes del 01-12-2026).
                      <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
                        <BadgeEstat clase={estatSimpleInteres(punt).clase}>
                          {t(estatSimpleInteres(punt).key)}
                        </BadgeEstat>
                        {/* El equipo ha propuesto cambios: el interés sigue en curso y la respuesta
                            se da en «Els meus interessos» (fase 5 de los puntos 4-6). */}
                        {meves[o.id]?.aprovacio === 'proposada' && (
                          <Button asChild size="sm" className="h-11 whitespace-normal md:h-8">
                            <Link to={rutaPropostaCanvis(meves[o.id].id)}>{t('prop.respon')}</Link>
                          </Button>
                        )}
                      </div>
                    ) : (
                      // Sin `size="sm"` y a 44px en móvil: es la única acción del panel del
                      // receptor y se repite en cada fila. En escritorio vuelve a la altura
                      // normal, donde se pulsa con ratón y 36px sobran.
                      // ⚠️ `w-full` en móvil: con la foto de 64 px, el botón en la misma fila dejaba
                      // ~69 px al texto a 375 px y el nombre se salía (§2, regla 4).
                      <Button
                        className="h-11 w-full sm:w-auto md:h-8"
                        disabled={motiu !== null}
                        title={motiu ? t(motiu) : undefined}
                        onClick={() => obre(o, 'interes')}
                      >{t('mk.interested')}</Button>
                    )}
                    {/* Multiproducto: pedir varios productos del grupo con una sola fecha. */}
                    {o.disponibilitat_id && (germanes[o.disponibilitat_id] ?? 0) > 1 && !vencuda(o, avui) && (
                      <Button variant="outline" className="h-11 w-full whitespace-normal sm:w-auto md:h-8"
                        data-testid="mk-demana-grup"
                        onClick={() => dialegGrup.obre({ disponibilitat: o.disponibilitat_id })}>
                        {t('smp.demana')}
                      </Button>
                    )}
                    {/* El motivo, visible y no solo en el tooltip: en un móvil no hay hover. La
                        caducidad ya sale en la propia tarjeta. */}
                    {!punt && motiu && motiu !== 'mk.expired' && (
                      <p className="w-full text-xs text-error">{t(motiu)}</p>
                    )}
                  </div>
                )
              })}
            </div>
          </LlistatAmbFiltres>
        )}
      </CardContent>

      {/* UN solo diálogo, con dos modos: el detalle de la oferta y, desde él, el interés.
          ⚠️ `max-h` + scroll: al enfocar «quants kg» en un móvil el área visible baja a
          ~350px, y sin tope de altura el botón de enviar quedaba fuera de alcance. */}
      <Dialog open={obert != null} onOpenChange={(v) => { if (!v) dialeg.tanca() }}>
        {obert && (
          <DialogContent className="max-h-[85dvh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle>
                {mode === 'detall' ? t('mk.detail_title') : t('mk.dialog_title')}
              </DialogTitle>
            </DialogHeader>
            <DetallOfertaReceptor oferta={obert} foto={foto(obert, true)} />

            {mode === 'interes' && (
              <>
                <p className="text-sm text-muted-foreground">{t('mk.dialog_desc')}</p>
                {/* Parte ya asignada: los kilos que pida pueden no caber enteros, y decirlo
                    ahora evita que lo descubra cuando el equipo le asigne menos. */}
                {obert.estado === 'parcial' && (
                  <p className="rounded-md bg-aviso-fondo p-2 text-sm text-aviso">{t('mk.parcial')}</p>
                )}
                {/* Cuándo la recoge: el día hasta la disponibilidad, la hora dentro de la
                    franja que dio la productora (por cuartos). */}
                <CampsRecollida idPrefix="mk" dia={diaRec} hora={horaRec} onDia={setDiaRec} onHora={setHoraRec}
                  disponibleFins={obert.disponible_hasta} inici={obert.hora_recollida_inici} fi={obert.hora_recollida_fi}
                  diesRecollida={obert.dies_recollida} ajuda={t('mk.rec_help')} />
                {obertMods.length > 1 && (
                  <div>
                    <Label htmlFor="mk-mode" className="mb-1.5 block text-xs text-muted-foreground">{t('mk.mode_q')}</Label>
                    <SelectorModalitat id="mk-mode" modalitats={obertMods} valor={modalitat} ambBuit
                      className="h-11 w-full md:h-8" onCanvi={setModalitat} />
                    <p className="mt-1 text-xs text-muted-foreground">{t('mk.mode_help')}</p>
                  </div>
                )}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <Label htmlFor="mk-kg" className="mb-1.5 block text-xs text-muted-foreground">{t('mk.kg')}</Label>
                    <Input id="mk-kg" name="kg" type="number" min="1"
                      max={obert.kg_total != null ? String(obert.kg_total) : undefined}
                      value={kg} onChange={(e) => setKg(e.target.value)} />
                    {obert.kg_total != null && (
                      <p className="mt-1 text-xs text-muted-foreground">{t('mk.max_kg', { n: fmtKg(obert.kg_total) })}</p>
                    )}
                  </div>
                  {obertVenda && (
                    <div>
                      <Label htmlFor="mk-preu" className="mb-1.5 block text-xs text-muted-foreground">
                        {preuMinim ? t('mk.price', { min: preuMinim }) : t('mk.price_free')}
                      </Label>
                      <Input id="mk-preu" name="preu" type="number" step="0.01" value={preu}
                        onChange={(e) => setPreu(e.target.value)} />
                    </div>
                  )}
                </div>
              </>
            )}

            {!obertPunt && obertMotiu && (
              <p className="text-sm text-error">{t(obertMotiu)}</p>
            )}
            <DialogFooter>
              {mode === 'interes' ? (
                <Button className="h-11 md:h-8" onClick={() => void envia()}
                  disabled={enviant || obertMotiu !== null}>
                  {enviant ? t('c.sending') : t('mk.send')}
                </Button>
              ) : obertPunt ? (
                <div className="flex flex-wrap items-center gap-2">
                  <BadgeEstat clase={estatSimpleInteres(obertPunt).clase}>
                    {t(estatSimpleInteres(obertPunt).key)}
                  </BadgeEstat>
                  {meves[obert.id]?.aprovacio === 'proposada' && (
                    <Button asChild className="h-11 whitespace-normal md:h-8">
                      <Link to={rutaPropostaCanvis(meves[obert.id].id)}>{t('prop.respon')}</Link>
                    </Button>
                  )}
                </div>
              ) : (
                <Button
                  className="h-11 md:h-8"
                  disabled={obertMotiu !== null}
                  title={obertMotiu ? t(obertMotiu) : undefined}
                  onClick={() => { setMode('interes'); dialeg.obre({ oferta: obert.id, accio: 'interes' }) }}
                >{t('mk.interested')}</Button>
              )}
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>

      <DialegSollicitudMultiproducte
        disponibilitatId={disponibilitatUrl}
        entitats={entitatsMeves}
        entitatInicial={entidadId}
        potDemanar={tallPassat
          ? (m) => convenisQueFalten(m, exigits[m] ?? [], tipusVigents, equivalents).length === 0
          : undefined}
        jaDemanades={jaDemanades}
        onTanca={dialegGrup.tanca}
        onFet={() => { dialegGrup.tanca(); void carrega() }}
      />
    </Card>
  )
}

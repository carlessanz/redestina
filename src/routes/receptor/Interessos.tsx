// Los intereses de la entidad receptora y su histórico.
//
// Son las mismas filas de `oferta_respuestas` y `canalizaciones` que gestiona el
// equipo, filtradas por RLS a las de su organización: el receptor ve el estado real de
// su solicitud, incluida la decisión del equipo, sin que haya que replicar nada.
//
// ⚠️ UN SOLO BADGE, Y NO DOS. Hasta hoy cada fila pintaba a la vez lo que dijo la entidad
// (`od.rs_*`) y lo que decidió el equipo (`od.ap_*`): dos ejes que solo se entienden si ya
// te sabes el modelo de datos, y «Acceptada + Per aprovar» a la vez se lee como una
// contradicción. Ahora los dos ejes —más el albarán de entrega, que es quien cuenta el
// final— los resuelve `puntInteres()` en UNA etapa, y debajo va qué toca hacer. La
// traducción de estados a frases vive en `procesOferta.ts` y la comparten los tres paneles.
//
// 🔗 ENLACE DIRECTO A UNA OPERACIÓN (fase 4 de los puntos 4-6, Excel 5.4):
// `?operacio=<canalizacion_id>&accio=recollida` abre su ficha con «Registra la recollida»
// desplegado. Es el enlace del mensaje RECOLLIDA CONFIRMADA (`lib/enllacosDirectes.ts`). Si la
// operación no es de esta entidad (o ya no la ve), se dice arriba.
//
// 🔗 PROPUESTA DE CAMBIOS (fase 5 de los puntos 4-6, Excel 5.2 nivel 2): `?resposta=<id>` abre
// el interés con la propuesta del equipo (otros kilos, modalidad u hora, con motivo) para
// aceptarla o rechazarla (`PropostaEntitat`). Es el enlace del aviso `canvis_proposats` y de
// «Pendent de tu». Si no es de esta entidad o ya no está `proposada`, se dice arriba.
//
// 🧺 RECOGIDA CONJUNTA (multiproducto, fase 6c, 25-11-2026): `?recollida=<sollicitud>` —el enlace de
// RECOLLIDA CONFIRMADA de una solicitud— abre `DialegRecollidaMultiproducte` para declarar lo
// recogido de todos sus productos a la vez. Arriba de la lista, un bloque con las solicitudes que
// tienen alguna recogida por registrar.

import LlistatAmbFiltres from '../../components/filtres/LlistatAmbFiltres'
import { useTerritori } from '../../hooks/useTerritori'
import { provinciesDe } from '../../lib/territori'
import { useFiltresMultiples } from '../../hooks/useFiltresMultiples'
import type { DefinicioFiltres, XipDef } from '../../lib/filtresDef'
import { calculaFacetes, type DefClient } from '../../lib/facetesClient'
import { partsXip, periodeDe, seccionsDe, textXipDe } from '../../lib/seccionsFiltres'
import { carregaContraparts, marcaLlegits } from '../../lib/avisos'
import type { Contrapart } from '../../lib/avisos'
import { MODALITATS_IDS, modalitatsOferta, textModalitats } from '../../lib/modalitats'
import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { cn } from '../../lib/utils'
import { useT } from '../../lib/i18n'
import { useOrganitzacio } from '../../hooks/useAppContext'
import { useDialegPerUrl } from '../../hooks/useDialegPerUrl'
import { estatSimpleInteres, llegendaSimpleInteres, puntInteres } from '../../lib/procesOferta'
import type { FetsInteres, PuntProces } from '../../lib/procesOferta'
import { avuiMadrid, dataCurta, diaMes, kg, preu } from '../../lib/format'
import type { AlbaranBandeja } from '../../lib/albarans'
import type { EstadoAlbaran, OfertaRespuesta } from '../../types'
import LlegendaEstats from '../../components/proces/LlegendaEstats'
import BadgeEstat from '../../components/proces/BadgeEstat'
import { FotoOfertaResolta, useFotosOfertes } from '../../components/FotosOferta'
import CarregantSeccio from '../../components/CarregantSeccio'
import DetallOfertaReceptor from '../../components/DetallOfertaReceptor'
import FitxaOperacio from '../../components/FitxaOperacio'
import MissatgesDelPunt from '../../components/MissatgesDelPunt'
import PropostaEntitat from '../../components/PropostaEntitat'
import DialegRecollidaMultiproducte from '../../components/DialegRecollidaMultiproducte'
import { refrescaAvisos } from '../../lib/refrescAvisos'
import { useMissatgesOferta } from '../../hooks/useMissatgesOferta'
import { declinaOferta } from '../../lib/operacio'
import { estatValidacio } from '../../lib/registreRecollida'
import type { DatesValidacio } from '../../lib/registreRecollida'
import { toast } from 'sonner'
import type { OfertaReceptor } from '../../components/DetallOfertaReceptor'
import { Link } from 'react-router'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'

// La oferta con las columnas de `OfertaReceptor` y ninguna más (D3 también en la API: ni
// `texto_oferta` ni `id_excedente` ni `productor_id`). La tarjeta abre su detalle, que es el
// mismo del Mercat.
type AmbOferta = Pick<
  OfertaRespuesta,
  | 'id' | 'estado' | 'aprovacio' | 'kg_solicitados' | 'preu_ofert' | 'motiu_aprovacio'
  | 'canalizacion_id' | 'enviado_at' | 'respondido_at' | 'kg_aprovats' | 'modalitat' | 'recollida_at'
  // La propuesta de cambios del equipo (20270610100000).
  | 'proposta_kg' | 'proposta_modalitat' | 'proposta_recollida_at' | 'proposta_motiu' | 'proposta_original'
> & { excedentes: OfertaReceptor | null }

/**
 * Lo único que hace falta del albarán de entrega para contar la etapa. `ENT` en donación y
 * `OPE` en venta o maquila: los dos cuelgan 1:1 de la canalización.
 */
type AlbaraEnt = Pick<
  AlbaranBandeja,
  'id' | 'numero_completo' | 'estado' | 'canalizacion_id' | 'confirmado_at' | 'kg_confirmados'
>

interface CanalAmbOferta {
  id: string
  kg_confirmados: number | null
  kg_reales: number | null
  /** La diferencia que declaró la entidad al registrar la recogida (17-10-2026). */
  incidencia_recollida: Record<string, unknown> | null
  data_hora_recollida: string | null
  created_at: string
  /** `conciliada` sin albarán = venta o maquila validada (fase 3 de los puntos 4-6). */
  estado: string | null
  recollida_validada_at: string | null
  // La oferta, con las columnas de `OfertaReceptor`: la fila abre su detalle (28-09-2026).
  excedentes: OfertaReceptor | null
}

// ---------------------------------------------------------------------------
// Los filtros del Històric (filtros unificados, 01-12-2026): el panel lateral común, plegado de
// entrada, con selección múltiple y contadores (`facetesClient`, sobre las entregas ya cargadas).
// Las mismas dimensiones que la barra de antes y el rango «Data de recepció», con periodos
// rápidos. Se recuerdan por entidad con la clave de siempre (`receptor-historic:<entidad>`; lo
// guardado por la barra vieja se lee y se traduce). Sin URL: la pantalla no tiene enlaces propios.
// ---------------------------------------------------------------------------

const DEF_HISTORIC: DefinicioFiltres = {
  dimensions: [
    { clau: 'provincia', tipus: 'oberta' },
    { clau: 'producte', tipus: 'oberta' },
    { clau: 'modalitat', tipus: 'tancada', valors: MODALITATS_IDS, ambNull: true },
    { clau: 'ofertant', tipus: 'oberta' },
    { clau: 'comarca', tipus: 'oberta' },
  ],
}

/** La etiqueta de cada dimensión (literales: los ve `tests/cobertura.test.ts`). */
const ETIQUETA_HISTORIC: Record<string, string> = {
  provincia: 'fl.d_provincia',
  producte: 'fl.d_producte',
  modalitat: 'fl.d_modalitat',
  ofertant: 'fl.d_ofertant',
  comarca: 'fl.d_comarca',
}

/** Las secciones que se abren desplegadas. */
const OBERTES_HISTORIC = ['modalitat'] as const

/** Un albarán anulado o rectificado no cuenta: la entrega vuelve a estar donde estaba. */
const ALBARA_VIU: EstadoAlbaran[] = ['emitido', 'entregado', 'confirmado', 'conciliado']

/** De cada canalización, su albarán de entrega, prefiriendo el vivo al anulado. */
function albaraPerCanalitzacio(files: AlbaraEnt[]): Record<string, AlbaraEnt> {
  const per: Record<string, AlbaraEnt> = {}
  for (const a of files) {
    if (!a.canalizacion_id) continue
    const actual = per[a.canalizacion_id]
    const viu = ALBARA_VIU.includes(a.estado as EstadoAlbaran)
    if (!actual || (viu && !ALBARA_VIU.includes(actual.estado as EstadoAlbaran))) {
      per[a.canalizacion_id] = a
    }
  }
  return per
}

/**
 * Lo que la plataforma le dijo a la receptora sobre una oferta que todavía no tiene asignada
 * (gestión autónoma, fase 4): el texto íntegro de los avisos, hayan salido o no. Componente
 * aparte porque el hook no puede vivir dentro del diálogo, que se monta y desmonta.
 */
function MissatgesInteres({ excedenteId, versio }: { excedenteId: string; versio: string }) {
  const { missatges } = useMissatgesOferta(excedenteId, versio, 'entidad')
  return <MissatgesDelPunt missatges={missatges} destinatari="entidad" nomesLectura nomesAvisos />
}

export function Interessos() {
  const { t } = useT()
  const organitzacio = useOrganitzacio('entidad')
  const [files, setFiles] = useState<AmbOferta[]>([])
  const [albarans, setAlbarans] = useState<Record<string, AlbaraEnt>>({})
  // Las canalizaciones con una diferencia de kilos en revisión del equipo (17-10-2026).
  const [ambIncidencia, setAmbIncidencia] = useState<Set<string>>(new Set())
  /** Recogidas ya conciliadas. Una venta o maquila no tiene albarán desde la fase 3 de los
   *  puntos 4-6: sin esto se quedaba en «Assignada» para siempre. */
  const [conciliades, setConciliades] = useState<Set<string>>(new Set())
  // El registro de cada recogida frente a la validación del equipo (17-10-2026): por
  // canalización, si espera al equipo o si el equipo lo ha devuelto (y por qué).
  const [validacions, setValidacions] = useState<Record<string, {
    estat: 'registrada' | 'retornada'; kgDeclarats: number | null; motiu: string | null
  }>>({})
  const [carregant, setCarregant] = useState(true)
  const [errorCarrega, setErrorCarrega] = useState(false)
  const [obert, setObert] = useState<AmbOferta | null>(null)
  /** La ficha se abre con «Registra la recollida» ya desplegado (enlace `accio=recollida`). */
  const [registraObert, setRegistraObert] = useState(false)
  const [pestanya, setPestanya] = useState<'interessos' | 'per_a_tu'>('interessos')
  /** Multiproducto: de cada solicitud con recogidas por registrar, esas canalizaciones. */
  const [perRegistrar, setPerRegistrar] = useState<{ sollicitudId: string; canals: string[] }[]>([])
  const dialegRecollida = useDialegPerUrl(['recollida'] as const)
  const [declinant, setDeclinant] = useState(false)
  const entidadId = organitzacio?.id ?? null
  const dialeg = useDialegPerUrl(['operacio', 'accio', 'resposta'] as const)
  const operacioUrl = dialeg.valors.operacio
  const accioUrl = dialeg.valors.accio
  /** La propuesta de cambios de la URL (`?resposta=<id>`). */
  const respostaUrl = dialeg.valors.resposta
  /** La operación de la URL que ya se ha abierto: los refrescos de la lista no la reabren. */
  const aplicada = useRef<string | null>(null)

  const carrega = useCallback(async () => {
    if (!entidadId) { setCarregant(false); return }
    // ⚠️ Cada lista de columnas, en UN literal (§7, deuda 46), y la de la oferta sin nada
    // que nombre a la productora (`OfertaReceptor`).
    // `ENT`/`R-ENT` en donación y `OPE`/`R-OPE` en venta o maquila: una entrega rectificada
    // sigue siendo la entrega de ese interés, y mirar solo el original dejaría la etapa
    // colgada en «Assignada» para siempre.
    const [resp, alb, inc] = await Promise.all([
      supabase
        .from('oferta_respuestas')
        .select('id, estado, aprovacio, kg_solicitados, kg_aprovats, modalitat, recollida_at, preu_ofert, motiu_aprovacio, canalizacion_id, enviado_at, respondido_at, proposta_kg, proposta_modalitat, proposta_recollida_at, proposta_motiu, proposta_original, excedentes(id, estado, familia, producto, variedad, kg_total, num_caixes, tipo_caixa, retorn_envasos, modalitat, modalitats, causa, disponible_hasta, horari_recollida, hora_recollida_inici, hora_recollida_fi, observacions, preu_minim, producte_al_camp, comarca, format_entrega, transport_propi, fotos, foto_producte)')
        .eq('entidad_id', entidadId)
        .order('enviado_at', { ascending: false })
        .overrideTypes<AmbOferta[], { merge: false }>(),
      supabase
        .from('v_albaranes_bandeja')
        .select('id, numero_completo, estado, canalizacion_id, confirmado_at, kg_confirmados')
        .in('tipo', ['ENT', 'R-ENT', 'OPE', 'R-OPE']),
      // ⚠️ Las columnas de la validación (17-10-2026) en el mismo literal: si la migración no
      // está aplicada, esta lectura falla sola y la pantalla sigue como antes.
      supabase
        .from('canalizaciones')
        .select('id, estado, incidencia_recollida, kg_declarats, recollida_registrada_at, recollida_validada_at, recollida_retornada_at, motiu_retorn, sollicitud_id')
        .eq('entidad_id', entidadId),
    ])
    // Un fallo de carga no es «todavía no has pedido nada»: se dice.
    if (resp.error || alb.error) { setErrorCarrega(true); setCarregant(false); return }
    setErrorCarrega(false)

    // El interés aprobado y su albarán de entrega comparten `canalizacion_id`: es lo único
    // que los une, porque el albarán cuelga de la canalización y no de la respuesta.
    setAlbarans(albaraPerCanalitzacio((alb.data as AlbaraEnt[] | null) ?? []))
    // Si esta lectura falla, sin marca: la frase vuelve a la de siempre, que no miente.
    type CanalVal = DatesValidacio & {
      id: string; estado: string | null; incidencia_recollida: unknown; kg_declarats: number | null; motiu_retorn: string | null
      sollicitud_id: string | null
    }
    const canals = inc.error ? [] : ((inc.data as unknown as CanalVal[] | null) ?? [])
    setAmbIncidencia(new Set(canals.filter((c) => c.incidencia_recollida != null).map((c) => c.id)))
    setConciliades(new Set(canals.filter((c) => c.estado === 'conciliada').map((c) => c.id)))
    const vals: typeof validacions = {}
    for (const c of canals) {
      const e = estatValidacio(c)
      if (e === 'pendent_validacio') vals[c.id] = { estat: 'registrada', kgDeclarats: c.kg_declarats, motiu: null }
      else if (e === 'retornada') vals[c.id] = { estat: 'retornada', kgDeclarats: c.kg_declarats, motiu: c.motiu_retorn }
    }
    setValidacions(vals)
    // Las solicitudes multiproducto con alguna recogida por registrar (sin registro o devuelta).
    const grups = new Map<string, string[]>()
    for (const c of canals) {
      if (!c.sollicitud_id || c.estado === 'anulada') continue
      const e = estatValidacio(c)
      if (e !== 'sense_registre' && e !== 'retornada') continue
      grups.set(c.sollicitud_id, [...(grups.get(c.sollicitud_id) ?? []), c.id])
    }
    setPerRegistrar([...grups].map(([sollicitudId, ids]) => ({ sollicitudId, canals: ids })))
    setFiles(resp.data ?? [])
    setCarregant(false)
  }, [entidadId])

  // La URL abre la operación una vez, cuando la lista ya ha llegado. Solo las asignadas tienen
  // operación (`canalizacion_id`); lo demás cae en el aviso de «no disponible».
  useEffect(() => {
    if (!operacioUrl) { aplicada.current = null; return }
    if (carregant || aplicada.current === operacioUrl) return
    const f = files.find((x) => x.canalizacion_id === operacioUrl && x.aprovacio === 'aprovada' && x.excedentes)
    if (!f) return
    aplicada.current = operacioUrl
    setObert(f)
    setRegistraObert(accioUrl === 'recollida')
    // eslint-disable-next-line react-hooks/exhaustive-deps -- solo al cambiar la operación de la URL o al llegar la lista
  }, [operacioUrl, carregant, files])
  const operacioNoDisponible = operacioUrl != null && !carregant && !errorCarrega
    && !files.some((x) => x.canalizacion_id === operacioUrl && x.aprovacio === 'aprovada' && x.excedentes)

  // Lo mismo con la propuesta: se abre una vez, solo si sigue `proposada` y es de esta entidad
  // (la RLS ya no devuelve las de otras). Ya respondida o ajena, el aviso de arriba.
  const respostaAplicada = useRef<string | null>(null)
  useEffect(() => {
    if (!respostaUrl) { respostaAplicada.current = null; return }
    if (carregant || respostaAplicada.current === respostaUrl) return
    const f = files.find((x) => x.id === respostaUrl && x.aprovacio === 'proposada' && x.excedentes)
    if (!f) return
    respostaAplicada.current = respostaUrl
    setObert(f)
    setRegistraObert(false)
  }, [respostaUrl, carregant, files])
  const propostaNoDisponible = respostaUrl != null && !carregant && !errorCarrega
    && !files.some((x) => x.id === respostaUrl && x.aprovacio === 'proposada' && x.excedentes)

  /** Tras responder a una propuesta: se cierra, se relee y bajan los contadores del menú. */
  const trasResposta = () => {
    tancaFitxa()
    void carrega()
    refrescaAvisos()
  }

  /** Cierra la ficha y, si la abrió un enlace, lo quita de la URL. */
  const tancaFitxa = () => {
    setObert(null)
    setRegistraObert(false)
    if (operacioUrl || respostaUrl) dialeg.tanca()
  }

  // Abrir la pantalla da por leídos los avisos de intereses (05-10-2026): el badge del
  // menú baja al entrar, que es donde se mira lo que dicen.
  useEffect(() => { void marcaLlegits({ objecteTipo: 'oferta_resposta' }) }, [])
  // D1: con quién has quedado, una vez aprobado.
  const [contraparts, setContraparts] = useState<Record<string, Contrapart>>({})
  useEffect(() => {
    void carregaContraparts().then((cs) => {
      const m: Record<string, Contrapart> = {}
      for (const c of cs) if (c.rol === 'entidad' && c.resposta_id) m[c.resposta_id] = c
      setContraparts(m)
    })
  }, [files])

  useEffect(() => {
    void carrega()
    if (!entidadId) return
    const canal = supabase
      .channel(`meus-interessos-${entidadId}`)
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'oferta_respuestas', filter: `entidad_id=eq.${entidadId}` },
        () => void carrega())
      .subscribe()
    return () => { void supabase.removeChannel(canal) }
  }, [carrega, entidadId])

  // Los estados simples con su frase (revisión del 23-09-2026): cuatro que se distinguen de
  // un vistazo —asignada, interés enviado, cerrada, no disponible— más los dos que solo
  // salen a veces. La etapa fina sigue viva en la frase de «qué toca» de cada fila.
  const llegenda = llegendaSimpleInteres()
  const foto = useFotosOfertes(files.map((f) => f.excedentes ?? { producto: null }))

  // «Ofertes per a tu» (fase 2 de la revisión del 08-10-2026): las que el equipo le ha
  // enviado —por WhatsApp, correo o el panel— y que todavía no ha contestado, mientras la
  // oferta siga viva. Cuando tiene otro destino, deja de estar aquí y en la lista sale «No
  // disponible». Las demás son SUS intereses.
  const esPerATu = (f: AmbOferta) =>
    f.estado === 'pendent' && ['publicada', 'parcial'].includes(f.excedentes?.estado ?? '')
  const perATu = files.filter(esPerATu)
  const visibles = pestanya === 'per_a_tu' ? perATu : files.filter((f) => !esPerATu(f))
  /**
   * Lo ASIGNADO, que es lo que la entidad va a recibir: el de la canalización (si el equipo
   * lo cambió después de aprobar, manda ese), si no el aprobado. Antes `puntInteres` recibía
   * lo pedido y «Aquests {kg} kg són per a tu» decía lo que no era.
   */
  const kgAssignat = (f: AmbOferta): number | null =>
    f.aprovacio === 'aprovada' ? (contraparts[f.id]?.kg ?? f.kg_aprovats ?? f.kg_solicitados) : null

  async function declina(f: AmbOferta) {
    setDeclinant(true)
    const r = await declinaOferta(f.id)
    setDeclinant(false)
    if (!r.ok) { toast.error(t('int.err_declina')); return }
    toast.success(t('int.declinada'))
    tancaFitxa()
    await carrega()
  }

  /**
   * Cuando el equipo no se la asignó, el porqué: sin él la entidad solo veía «No
   * disponible» y la leyenda la mandaba a abrirla para ver un motivo que no se pintaba.
   * Con `{motiu}` vacío el texto acaba en espacio; se recorta.
   */
  const passaAmbMotiu = (punt: PuntProces): string | null => (
    punt.etapa === 'no_assignada' || punt.variant === 'retornada'
      ? t(punt.claus.passa, punt.vars).replace(/\s+/g, ' ').trim()
      : null)

  /**
   * El albarán de entrega que cuenta para la etapa. Una venta o maquila conciliada no tiene
   * albarán desde la fase 3 de los puntos 4-6: cuenta como una entrega cerrada.
   */
  const entregaDe = (canalizacionId: string | null): FetsInteres['albaraEnt'] => {
    if (!canalizacionId) return null
    const alb = albarans[canalizacionId]
    if (alb) return { estado: alb.estado as EstadoAlbaran, numero: alb.numero_completo }
    return conciliades.has(canalizacionId) ? { estado: 'conciliado', numero: null } : null
  }

  /** Lo que `puntInteres()` necesita saber de la validación de la recogida de esta fila. */
  const fetsValidacio = (canalizacionId: string | null) => {
    const v = canalizacionId ? validacions[canalizacionId] : undefined
    return v ? { recollida: v.estat, kgDeclarats: v.kgDeclarats, motiuRetorn: v.motiu } : {}
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('int.title')}</CardTitle>
        <p className="mt-1 text-sm text-muted-foreground">{t('int.subtitle')}</p>
        <LlegendaEstats items={llegenda} ambPunt />
      </CardHeader>
      <CardContent className="space-y-2">
        <div role="tablist" className="mb-2 flex flex-wrap gap-2">
          {(['interessos', 'per_a_tu'] as const).map((p) => (
            <Button key={p} role="tab" aria-selected={pestanya === p} type="button" size="sm"
              variant={pestanya === p ? 'default' : 'outline'} className="h-11 md:h-8"
              onClick={() => setPestanya(p)}>
              {t(p === 'interessos' ? 'int.tab_meus' : 'int.tab_per_a_tu')}
              {p === 'per_a_tu' && perATu.length > 0 && (
                <span className="ml-1 rounded-full bg-coral px-1.5 text-xs text-coral-foreground">{perATu.length}</span>
              )}
            </Button>
          ))}
        </div>
        {pestanya === 'per_a_tu' && (
          <p className="text-sm text-muted-foreground">{t('int.per_a_tu_hint')}</p>
        )}
        {carregant && <CarregantSeccio files={3} ambCapcalera={false} />}
        {!carregant && errorCarrega && <p className="text-sm text-destructive">{t('c.error')}</p>}
        {operacioNoDisponible && (
          <div role="status" data-testid="enllac-no-disponible"
            className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md bg-aviso-fondo p-3 text-sm text-aviso">
            <p className="min-w-0 flex-1">{t('int.enllac_no_disponible')}</p>
            <Button variant="outline" className="h-11 whitespace-normal md:h-8" onClick={dialeg.tanca}>
              {t('c.ok')}
            </Button>
          </div>
        )}
        {propostaNoDisponible && (
          <div role="status" data-testid="proposta-no-disponible"
            className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md bg-aviso-fondo p-3 text-sm text-aviso">
            <p className="min-w-0 flex-1">{t('int.proposta_no_disponible')}</p>
            <Button variant="outline" className="h-11 whitespace-normal md:h-8" onClick={dialeg.tanca}>
              {t('c.ok')}
            </Button>
          </div>
        )}
        {/* Multiproducto (fase 6c): registrar de una vez la recogida de todos los productos. */}
        {pestanya === 'interessos' && perRegistrar.map((g) => {
          const productes = g.canals
            .map((c) => files.find((f) => f.canalizacion_id === c)?.excedentes?.producto)
            .filter(Boolean).join(', ')
          return (
            <div key={g.sollicitudId} data-testid="int-recollida-conjunta" data-sollicitud={g.sollicitudId}
              className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md bg-aviso-fondo p-3 text-sm text-aviso">
              <p className="min-w-0 flex-1 basis-60">{t('smp.int_per_registrar', { productes: productes || '—' })}</p>
              <Button className="h-11 w-full whitespace-normal sm:w-auto md:h-8"
                onClick={() => dialegRecollida.obre({ recollida: g.sollicitudId })}>
                {t('smp.int_registra')}
              </Button>
            </div>
          )
        })}
        {!carregant && !errorCarrega && visibles.length === 0 && (
          <p className="text-sm text-muted-foreground">{t(pestanya === 'per_a_tu' ? 'int.per_a_tu_empty' : 'int.empty')}</p>
        )}
        {!errorCarrega && visibles.map((f) => {
          const assignat = kgAssignat(f)
          const punt = puntInteres({
            estado: f.estado,
            aprovacio: f.aprovacio,
            kg: assignat ?? f.kg_solicitados,
            ofertaEstado: f.excedentes?.estado ?? 'publicada',
            albaraEnt: entregaDe(f.canalizacion_id),
            motiu: f.motiu_aprovacio,
            incidencia: f.canalizacion_id ? ambIncidencia.has(f.canalizacion_id) : false,
            ...fetsValidacio(f.canalizacion_id),
          })
          // Una línea que resuelve a «—» no se pinta: un hueco con su margen se lee como un
          // fallo de carga. Mismo criterio que `QueTocaAra`.
          const toca = t(punt.claus.toca, punt.vars).trim()
          const passa = passaAmbMotiu(punt)
          const est = estatSimpleInteres(punt)
          // La fecha de lo último que ha hecho la entidad: cuándo contestó o, si todavía
          // no lo ha hecho, cuándo le llegó la oferta.
          const data = diaMes(f.respondido_at ?? f.enviado_at)
          // Lo asignado va aparte y destacado (revisión del 08-10-2026, §1.3): «Sol·licitats
          // 150 · Aprovats 100» con la misma jerarquía no dejaba ver qué iba a recibir.
          const kgs = assignat == null && f.kg_solicitados != null
            ? `${kg(f.kg_solicitados)} ${t('od.rs_kg')}`
            : assignat != null && f.kg_solicitados != null && f.kg_solicitados !== assignat
              ? t('int.sollicitats', { n: kg(f.kg_solicitados) })
              : null
          const qui = contraparts[f.id]
          const detall = [
            kgs,
            f.modalitat ? t(`od.mod_${f.modalitat}`) : null,
            f.recollida_at ? t('int.recollida', { quan: new Date(f.recollida_at).toLocaleString('ca-ES', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) }) : null,
            f.preu_ofert != null
              ? `${preu(f.preu_ofert)} ${t('od.rs_preu')}`
              : null,
          ].filter(Boolean).join(' · ')
          // Toda la tarjeta abre el detalle de la oferta: antes no se podía abrir y el
          // interés no decía ni dónde estaba ni en qué formato venía.
          return (
            <div key={f.id} className="space-y-2">
            <button type="button" onClick={() => f.excedentes && setObert(f)}
              className="block w-full rounded-lg border p-3 text-left hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <FotoOfertaResolta foto={foto(f.excedentes ?? { producto: null })}
                    alt={f.excedentes?.producto ?? ''} className="size-12" />
                  <div className="min-w-0">
                    {/* Sin el código interno (E-AAMMDD-…): es del ERP y a la entidad no le dice
                        nada (revisión del 23-09-2026). */}
                    <div className="font-medium">{f.excedentes?.producto ?? '—'}</div>
                    {assignat != null && (
                      <div className="text-sm font-semibold">{t('int.assignada', { n: kg(assignat) })}</div>
                    )}
                    {detall && <div className="text-xs text-muted-foreground">{detall}</div>}
                    {qui?.contrapart && (
                      <div className="text-xs text-muted-foreground">
                        {t('int.ofereix', { nom: qui.contrapart })}{qui.municipi ? ` · ${qui.municipi}` : ''}
                      </div>
                    )}
                  </div>
                </div>
                <BadgeEstat clase={est.clase}>
                  {t(est.key)}{data ? ` · ${data}` : ''}
                </BadgeEstat>
              </div>
              {passa && <p className="mt-2 text-sm text-muted-foreground">{passa}</p>}
              {toca && toca !== '—' && toca !== punt.claus.toca && (
                <p className={cn(
                  'mt-2 text-sm',
                  punt.emToca ? 'font-medium text-foreground' : 'text-muted-foreground',
                )}>
                  {toca}
                </p>
              )}
            </button>
            {/* La propuesta del equipo, a la vista y con sus dos botones: es lo que le toca. */}
            {f.aprovacio === 'proposada' && (
              <PropostaEntitat resposta={f} onFet={trasResposta} />
            )}
            </div>
          )
        })}
      </CardContent>

      <Dialog open={obert != null} onOpenChange={(v) => { if (!v) tancaFitxa() }}>
        {obert?.excedentes && (() => {
          const punt = puntInteres({
            estado: obert.estado,
            aprovacio: obert.aprovacio,
            kg: kgAssignat(obert) ?? obert.kg_solicitados,
            ofertaEstado: obert.excedentes.estado ?? 'publicada',
            albaraEnt: entregaDe(obert.canalizacion_id),
            motiu: obert.motiu_aprovacio,
            incidencia: obert.canalizacion_id ? ambIncidencia.has(obert.canalizacion_id) : false,
            ...fetsValidacio(obert.canalizacion_id),
          })
          const est = estatSimpleInteres(punt)
          const toca = t(punt.claus.toca, punt.vars).trim()
          const passa = passaAmbMotiu(punt)
          // La oferta todavía se puede pedir: se manda al Mercat, que es donde vive el botón.
          const perDemanar = est.estat === 'per_respondre'
            && ['publicada', 'parcial'].includes(obert.excedentes.estado)
          return (
            <DialogContent className="max-h-[85dvh] overflow-y-auto">
              {/* Asignada: manda la FICHA DE LA OPERACIÓN (revisión del 08-10-2026, §1.3) —qué,
                  cuánto, de quién, dónde y cuándo—, y la oferta original queda debajo como
                  referencia. Antes se seguía enseñando la ficha original de la oferta. */}
              <DialogHeader>
                <DialogTitle>{t(obert.aprovacio === 'aprovada' && obert.canalizacion_id ? 'op.title' : 'mk.detail_title')}</DialogTitle>
              </DialogHeader>
              {obert.aprovacio === 'proposada' && (
                <PropostaEntitat resposta={obert} onFet={trasResposta} />
              )}
              {obert.aprovacio === 'aprovada' && obert.canalizacion_id ? (
                <>
                  <FitxaOperacio canalizacionId={obert.canalizacion_id} onCanvi={() => void carrega()}
                    registraObert={registraObert} />
                  <details className="rounded-md border p-3">
                    <summary className="cursor-pointer text-sm text-muted-foreground">{t('op.oferta_original')}</summary>
                    <div className="mt-3"><DetallOfertaReceptor oferta={obert.excedentes} foto={foto(obert.excedentes, true)} /></div>
                  </details>
                </>
              ) : (
                <>
                  <DetallOfertaReceptor oferta={obert.excedentes} foto={foto(obert.excedentes, true)} />
                  <MissatgesInteres excedenteId={obert.excedentes.id} versio={`${obert.estado}|${obert.aprovacio}`} />
                </>
              )}
              {/* D1: una vez aprobada, quién la ofrece y dónde se recoge. */}
              {!(obert.aprovacio === 'aprovada' && obert.canalizacion_id) && contraparts[obert.id]?.contrapart && (
                <div className="space-y-1 rounded-md border p-3 text-sm">
                  <p className="text-xs text-muted-foreground">{t('int.d_contrapart')}</p>
                  <p className="font-medium">{contraparts[obert.id].contrapart}{contraparts[obert.id].municipi ? ` · ${contraparts[obert.id].municipi}` : ''}</p>
                  {contraparts[obert.id].gmaps_url && (
                    <a href={contraparts[obert.id].gmaps_url!} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                      {t('int.d_maps')}
                    </a>
                  )}
                </div>
              )}
              {passa && <p className="text-sm">{passa}</p>}
              {toca && toca !== '—' && toca !== punt.claus.toca && (
                <p className="text-sm text-muted-foreground">{toca}</p>
              )}
              <DialogFooter className="items-center gap-2 sm:justify-between">
                <BadgeEstat clase={est.clase}>{t(est.key)}</BadgeEstat>
                {perDemanar && (
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Button variant="outline" className="h-11 md:h-8" disabled={declinant}
                      onClick={() => void declina(obert)}>
                      {t('int.no_minteressa')}
                    </Button>
                    <Button asChild className="h-11 md:h-8">
                      <Link to="/receptor/mercat">{t('int.a_mercat')}</Link>
                    </Button>
                  </div>
                )}
              </DialogFooter>
            </DialogContent>
          )
        })()}
      </Dialog>

      <DialegRecollidaMultiproducte
        sollicitudId={dialegRecollida.valors.recollida}
        equip={false}
        onTanca={dialegRecollida.tanca}
        onFet={() => { dialegRecollida.tanca(); void carrega(); refrescaAvisos() }}
      />
    </Card>
  )
}

export function Historic() {
  const { t } = useT()
  const organitzacio = useOrganitzacio('entidad')
  const [files, setFiles] = useState<CanalAmbOferta[]>([])
  const [albarans, setAlbarans] = useState<Record<string, AlbaraEnt>>({})
  const [carregant, setCarregant] = useState(true)
  const [errorCarrega, setErrorCarrega] = useState(false)
  const [obert, setObert] = useState<CanalAmbOferta | null>(null)
  const entidadId = organitzacio?.id ?? null
  // De quién vino cada entrega (D1): la contraparte de la canalización.
  const [ofertants, setOfertants] = useState<Record<string, Contrapart>>({})
  useEffect(() => {
    void carregaContraparts().then((cs) => {
      const m: Record<string, Contrapart> = {}
      for (const c of cs) if (c.rol === 'entidad') m[c.canalizacion_id] = c
      setOfertants(m)
    })
  }, [files])

  useEffect(() => {
    if (!entidadId) { setCarregant(false); return }
    let viu = true
    // ⚠️ Cada lista de columnas, en UN literal (§7, deuda 46), y la oferta con las columnas
    // de `OfertaReceptor` (D3). El albarán de entrega de cada canalización, igual que en
    // Interessos: `ENT`/`R-ENT` y `OPE`/`R-OPE`, prefiriendo el vivo.
    void Promise.all([
      supabase
        .from('canalizaciones')
        .select('id, estado, kg_confirmados, kg_reales, incidencia_recollida, data_hora_recollida, recollida_validada_at, created_at, excedentes(id, estado, familia, producto, variedad, kg_total, num_caixes, tipo_caixa, retorn_envasos, modalitat, modalitats, causa, disponible_hasta, horari_recollida, hora_recollida_inici, hora_recollida_fi, observacions, preu_minim, producte_al_camp, comarca, format_entrega, transport_propi, fotos, foto_producte)')
        .eq('entidad_id', entidadId)
        // Una asignación anulada no es una recepción: fuera del histórico (puntos 4-6, fase 2).
        .neq('estado', 'anulada')
        .order('created_at', { ascending: false })
        .overrideTypes<CanalAmbOferta[], { merge: false }>(),
      supabase
        .from('v_albaranes_bandeja')
        .select('id, numero_completo, estado, canalizacion_id, confirmado_at, kg_confirmados')
        .in('tipo', ['ENT', 'R-ENT', 'OPE', 'R-OPE']),
    ]).then(([can, alb]) => {
      if (!viu) return
      if (can.error || alb.error) { setErrorCarrega(true); setCarregant(false); return }
      setAlbarans(albaraPerCanalitzacio((alb.data as AlbaraEnt[] | null) ?? []))
      setFiles(can.data ?? [])
      setCarregant(false)
    })
    return () => { viu = false }
  }, [entidadId])

  /**
   * ¿Ha llegado ya, y está cerrada? Lo decide SOLO el albarán de entrega: conciliado =
   * cerrada, confirmado = recibida (pendiente de que el equipo concilie). `kg_reales` no
   * sirve para esto: desde el 17-10-2026 lo escribe el REGISTRO de la recogida, no la
   * conciliación, así que una entrega con una diferencia en revisión salía como cerrada.
   */
  const estatEntrega = (f: CanalAmbOferta): 'conciliada' | 'confirmada' | 'pendent' => {
    const alb = albarans[f.id]
    if (alb?.estado === 'conciliado') return 'conciliada'
    // Venta o maquila: desde la fase 3 no hay albarán y la recogida validada queda conciliada.
    if (!alb && f.estado === 'conciliada') return 'conciliada'
    if (alb?.estado === 'confirmado') return 'confirmada'
    return 'pendent'
  }
  /** Diferencia de kilos declarada y todavía sin conciliar: el equipo la está revisando. */
  const enRevisio = (f: CanalAmbOferta): boolean =>
    f.incidencia_recollida != null && estatEntrega(f) !== 'conciliada'
  /** Los kilos recibidos: los reales cuando constan (registro o conciliación); si no, los
   *  que confirmó la entidad en el albarán. */
  const kgRebuts = (f: CanalAmbOferta): number | null => {
    if (estatEntrega(f) === 'pendent') return null
    return Number(f.kg_reales ?? albarans[f.id]?.kg_confirmados ?? f.kg_confirmados ?? 0)
  }

  // El Històric es SOLO lo que ya ha llegado (revisión del 08-10-2026, §2.1): lo asignado y
  // pendiente de recibir vive en «Els meus interessos», con su ficha. Ordenado por la fecha
  // de recepción, la más reciente primero (§2.5).
  const quanRebut = (f: CanalAmbOferta) =>
    albarans[f.id]?.confirmado_at ?? f.recollida_validada_at ?? f.data_hora_recollida ?? f.created_at
  const totes = files
    .filter((f) => estatEntrega(f) !== 'pendent')
    .sort((a, b) => quanRebut(b).localeCompare(quanRebut(a)))
  // Filtros (fase 6 de la revisión del 08-10-2026): periodo, producto, modalidad, ofertante y
  // zona. El total de arriba es el de lo filtrado: es lo que se está mirando.
  // La provincia (16-11-2026) sale de la comarca de la oferta, como en el Mercat (`territori.ts`).
  const fm = useFiltresMultiples(entidadId ? `receptor-historic:${entidadId}` : null, DEF_HISTORIC)
  const territori = useTerritori()
  const dc: DefClient<CanalAmbOferta> = {
    dims: [
      { clau: 'provincia', valor: (f) => provinciesDe(null, f.excedentes?.comarca, territori.perComarca) },
      { clau: 'producte', valor: (f) => f.excedentes?.producto },
      { clau: 'modalitat', valor: (f) => f.excedentes?.modalitat },
      { clau: 'ofertant', valor: (f) => ofertants[f.id]?.contrapart },
      { clau: 'comarca', valor: (f) => f.excedentes?.comarca },
    ],
    rangs: [{ clau: 'periode', data: (f) => quanRebut(f) }],
    cerca: (f) => [f.excedentes?.producto, f.excedentes?.variedad, ofertants[f.id]?.contrapart, f.excedentes?.comarca],
  }
  const { files: rebudes, facetes } = calculaFacetes(totes, dc, DEF_HISTORIC, fm.filtres)
  const textValor = (dim: string, v: string | null): string => {
    if (v === null) return t('pf.sense_valor')
    return dim === 'modalitat' ? t(`od.mod_${v}`) : v
  }
  const etiquetaDim = (dim: string) => t(ETIQUETA_HISTORIC[dim] ?? dim)
  const seccions = seccionsDe(DEF_HISTORIC, facetes, fm.filtres,
    { etiqueta: etiquetaDim, text: textValor, obertes: OBERTES_HISTORIC })
  const textXip = (x: XipDef) =>
    textXipDe(x, partsXip(x, { etiqueta: etiquetaDim, text: textValor, etiquetaRang: () => t('fl.r_recepcio'), t }))
  const periode = periodeDe(DEF_HISTORIC, fm, 'periode', { t, etiqueta: t('fl.r_recepcio'), rapids: true, avui: avuiMadrid() })
  const totalKg = rebudes.reduce((s, f) => s + (kgRebuts(f) ?? 0), 0)
  const foto = useFotosOfertes(rebudes.map((f) => f.excedentes ?? { producto: null }))

  /** Siempre una fecha, y nunca el código interno. ⚠️ La fecha sola no dice que haya
   *  llegado nada: `emitir_albaran()` escribe `data_hora_recollida` al EMITIR el albarán
   *  (la fecha prevista). Lo que dice si llegó es `estatEntrega()`. */
  const quan = (f: CanalAmbOferta) => {
    const e = estatEntrega(f)
    const data = f.data_hora_recollida ?? albarans[f.id]?.confirmado_at ?? null
    if (e === 'conciliada' && data) return t('hist.collected_on', { date: dataCurta(data) })
    if (e === 'confirmada' && data) return t('hist.confirmed_on', { date: dataCurta(data) })
    if (f.data_hora_recollida) return t('hist.planned_on', { date: dataCurta(f.data_hora_recollida) })
    return t('hist.assigned_on', { date: dataCurta(f.created_at) })
  }
  /** Asignados y recibidos, los dos (§2.3): la diferencia es justo lo que interesa ver. */
  const quants = (f: CanalAmbOferta) => {
    const rebuts = kgRebuts(f)
    return rebuts != null
      ? t('hist.kg_assig_rebuts', { a: kg(f.kg_confirmados ?? 0), r: kg(rebuts) })
      : t('hist.kg_assignats', { n: kg(f.kg_confirmados ?? 0) })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('hist.title')}</CardTitle>
        {!errorCarrega && (
          <p className="mt-1 text-sm text-muted-foreground">{t('hist.subtitle', { n: kg(totalKg) })}</p>
        )}
      </CardHeader>
      <CardContent className="space-y-2">
        {carregant && <CarregantSeccio files={3} ambCapcalera={false} />}
        {!carregant && errorCarrega && <p className="text-sm text-destructive">{t('c.error')}</p>}
        {!carregant && !errorCarrega && totes.length === 0 && (
          <p className="text-sm text-muted-foreground">{t('hist.empty')}</p>
        )}
        {!carregant && !errorCarrega && totes.length > 0 && (
          <LlistatAmbFiltres
            id="hist-pf"
            clauPanell="receptor-historic"
            fm={fm}
            seccions={seccions}
            textXip={textXip}
            periodes={[periode]}
            cerca={{ placeholder: t('hist.cerca') }}
            n={rebudes.length}
            total={totes.length}
          >
            {rebudes.length === 0 && (
              <p className="text-sm text-muted-foreground">{t('hist.f_empty', { n: totes.length })}</p>
            )}
            <div className="space-y-2">
              {rebudes.map((f) => (
                // Toda la fila abre el detalle, como en Interessos (28-09-2026).
                <button type="button" key={f.id} data-testid="hist-entrega" onClick={() => f.excedentes && setObert(f)}
                  className="flex w-full flex-wrap items-center justify-between gap-3 rounded-lg border p-3 text-left text-sm hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <div className="flex min-w-0 items-center gap-3">
                    <FotoOfertaResolta foto={foto(f.excedentes ?? { producto: null })}
                      alt={f.excedentes?.producto ?? ''} className="size-12" />
                    <div className="min-w-0">
                      <div className="font-medium">{f.excedentes?.producto ?? '—'}</div>
                      <div className="text-xs text-muted-foreground">
                        {quan(f)}
                        {f.excedentes ? ` · ${textModalitats(modalitatsOferta(f.excedentes), t)}` : ''}
                      </div>
                      {ofertants[f.id]?.contrapart && (
                        <div className="text-xs text-muted-foreground">
                          {t('int.ofereix', { nom: ofertants[f.id].contrapart! })}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {enRevisio(f) && (
                      <BadgeEstat clase="bg-aviso-fondo text-aviso">{t('op.incidencia_t')}</BadgeEstat>
                    )}
                    <span className="tabular-nums">{quants(f)}</span>
                  </div>
                </button>
              ))}
            </div>
          </LlistatAmbFiltres>
        )}
      </CardContent>

      <Dialog open={obert != null} onOpenChange={(v) => !v && setObert(null)}>
        {obert?.excedentes && (() => {
          const alb = albarans[obert.id]
          return (
            <DialogContent className="max-h-[85dvh] overflow-y-auto">
              <DialogHeader><DialogTitle>{t('op.title')}</DialogTitle></DialogHeader>
              {/* La ficha de la operación —ofertante, punto concreto de recogida, kg asignados
                  y recibidos, fecha y hora— y la oferta original como referencia (§2.2). */}
              <FitxaOperacio canalizacionId={obert.id} />
              <details className="rounded-md border p-3">
                <summary className="cursor-pointer text-sm text-muted-foreground">{t('op.oferta_original')}</summary>
                <div className="mt-3"><DetallOfertaReceptor oferta={obert.excedentes} foto={foto(obert.excedentes, true)} /></div>
              </details>
              {/* La entrega: lo que llegó, cuándo y con qué albarán. El PDF vive en
                  Documents, que es donde ya se descarga. */}
              <div className="space-y-1 rounded-md border p-3 text-sm">
                <p className="text-xs text-muted-foreground">{t('hist.d_entrega')}</p>
                <p className="font-medium tabular-nums">{quants(obert)}</p>
                <p className="text-muted-foreground">{quan(obert)}</p>
                {alb && (
                  <p>
                    {t('hist.d_albara', { num: alb.numero_completo ?? t('alb.no_number') })}
                    {' · '}{t(`alb.st_${alb.estado}`)}
                  </p>
                )}
              </div>
              {alb?.numero_completo && (
                <DialogFooter>
                  <Button asChild variant="outline" className="h-11 md:h-8">
                    <Link to="/receptor/documents">{t('hist.a_documents')}</Link>
                  </Button>
                </DialogFooter>
              )}
            </DialogContent>
          )
        })()}
      </Dialog>
    </Card>
  )
}

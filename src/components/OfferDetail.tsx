import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { ArrowLeft, Leaf } from 'lucide-react'
import { toast } from 'sonner'
import { supabase } from '../lib/supabase'
import { sendWhatsApp } from '../lib/whatsapp'
import { enviarEmail } from '../lib/email'
import { priorizarEntidades } from '../lib/redestina'
import type { EntidadPuntuada } from '../lib/redestina'
import { activitatsPresents, comarquesPresents, filtraRanking, FRANGES_KG, FRANGES_RECEPCIO, hiHaCapacitat, hiHaInteresProducte, hiHaQuantitatHabitual, modalitatsPresents, PAS_RANKING, tipusPresents } from '../lib/rankingEntitats'
import { carregaTipusActivitat } from '../lib/organitzacio'
import type { FranjaKg, FranjaRecepcio } from '../lib/rankingEntitats'
import { dataCurta, kg as fmtKg, preu as fmtPreu } from '../lib/format'
import BotoCopiar from './BotoCopiar'
import Desplegable from './Desplegable'
import { useT } from '../lib/i18n'
import { textError } from '../lib/textError'
import { useConfirma } from './DialegConfirma'
import { missatgesFitxaOferta, textRecollidaGrup } from '../lib/missatgesOferta'
import { useMissatgesOferta } from '../hooks/useMissatgesOferta'
import { useDialegPerUrl } from '../hooks/useDialegPerUrl'
import { enllacInteresOferta, textOfertaPerCopiar } from '../lib/enllacosDirectes'
import MissatgesDelPunt from './MissatgesDelPunt'
import { PLANTILLA_OFERTA, PLANTILLA_OFERTA_APROVADA } from '../lib/plantillas'
import { construirComponentsOferta } from '../lib/ofertaTemplate'
import { etiquetaEstatOferta, PASSOS_OFERTA_CLAUS, puntOferta } from '../lib/procesOferta'
import { estatValidacio } from '../lib/registreRecollida'
import type { DatesValidacio } from '../lib/registreRecollida'
import { refrescaComptadors } from '../lib/pendentsEquip'
import { useAppContext, useCanals } from '../hooks/useAppContext'
import { algunCanal, motiuCanal, motiuTallServidor } from '../lib/canals'
import PasosProces from './proces/PasosProces'
import QueTocaAra from './proces/QueTocaAra'
import DialegMotiu from './DialegMotiu'
import BadgeEspigolada from './BadgeEspigolada'
import CanviResponsable from './espigolades/CanviResponsable'
import DialegEspigolada from './espigolades/DialegEspigolada'
import BadgeRegistrePosteriori from './BadgeRegistrePosteriori'
import BotoAmbMotiu from './proces/BotoAmbMotiu'
import ValidacioOferta from './equip/ValidacioOferta'
import DestiFinal from './DestiFinal'
import CanvisOferta from './equip/CanvisOferta'
import { carregaDestins } from '../lib/ofertes'
import DialegEdicioOferta from './DialegEdicioOferta'
import FitxaOferta from './FitxaOferta'
import DisponibilitatMultiproducte from './oferta/DisponibilitatMultiproducte'
import EnviamentDisponibilitat from './equip/EnviamentDisponibilitat'
import DialegAssignacioMultiproducte from './equip/DialegAssignacioMultiproducte'
import { useDisponibilitat } from '../hooks/useDisponibilitat'
import FormulariInteresAssistit from './equip/FormulariInteresAssistit'
import FormulariAprovacio from './equip/FormulariAprovacio'
import { PropostaEsperant } from './equip/PropostaCanvis'
import AccionsAssignacio, { PreuAcordat } from './equip/AccionsAssignacio'
import CertificatOferta from './equip/CertificatOferta'
import { registrarEnviamentManual } from '../lib/canalitzacio'
import { ambPreu, modalitatsOferta, textModalitats } from '../lib/modalitats'
import { esOfertaEspigolada } from '../lib/modalitatsOferta'
import type { Canalizacion, EstadoAlbaran, Excedente, OfertaRespuesta } from '../types'
import { Casella, FilaCasella } from './Casella'
import { SelectorFotos } from './FotosOferta'
import { fixaFotos } from '../lib/fotos'
import ValorCanalitzacio from './ValorCanalitzacio'
import DialegRegistraRecollida from './equip/DialegRegistraRecollida'
import AlbaransRecollida from './equip/AlbaransRecollida'
import DocumentsCanalitzacio from './DocumentsCanalitzacio'
import { esVendaOMaquila, recDe, recDeLOferta, recHeretat, sortidaDe } from '../lib/albaransRecollida'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'

interface Props {
  excedente: Excedente
  onBack: () => void
}

/** Lo justo para enlazar: número para enseñar, canalización para casar la fila. */
interface AlbaraDelRegistre {
  id: string
  tipo: 'REC' | 'ENT' | 'OPE'
  numero_completo: string | null
  estado: string
  canalizacion_id: string | null
  /** Para contar los días que lleva esperando la confirmación del productor. */
  entregado_at: string | null
}

// Fila de oferta_respuestas con el nombre de la entidad (embed de PostgREST).
type RespuestaConEntidad = OfertaRespuesta & {
  entidades: { nombre: string; poblacion: string | null } | null
}

function fechaCorta(iso: string): string {
  const d = new Date(iso)
  const dia = d.toLocaleDateString('es-ES', { day: '2-digit', month: '2-digit' })
  const hora = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
  return `${dia} ${hora}`
}

// Color del canal recomendado: verde WhatsApp, navy correo, gris si no hay ninguno.
function canalClases(canal: string): string {
  switch (canal) {
    case 'whatsapp': return 'text-exito'
    case 'email': return 'text-primary'
    default: return 'text-muted-foreground'
  }
}

function estadoRespuestaClases(estado: string): string {
  switch (estado) {
    case 'acceptada': return 'bg-exito-fondo text-exito'
    case 'rebutjada': return 'bg-error-fondo text-error'
    default: return 'bg-muted text-muted-foreground'
  }
}

function aprovacioClases(a: string): string {
  switch (a) {
    case 'aprovada': return 'bg-primary/15 text-primary'
    case 'rebutjada': return 'bg-error-fondo text-error'
    default: return 'bg-aviso-fondo text-aviso'
  }
}

/** Kilos con separador de miles: `ca-ES` agrupa también los de cuatro cifras. */
function kgCa(n: number): string {
  return n.toLocaleString('ca-ES', { maximumFractionDigits: 2 })
}

/**
 * Una respuesta de entidad en «Seguiment de canalitzacions» (reunión del 30-11-2026): qué dijo,
 * cuántos kilos y cuándo, y lo que se puede hacer con ella. Va fuera de `OfferDetail` (§7: ningún
 * componente dentro de otro) y la pintan las tres listas: pendientes, sin respuesta y resueltas.
 */
function FilaResposta({
  r, oferta, mods, faltan, potAprovar, ofertaOberta, onAssigna, onFet,
}: {
  r: RespuestaConEntidad
  oferta: Excedente
  mods: readonly string[]
  faltan: number
  potAprovar: boolean
  ofertaOberta: boolean
  /** Sin respuesta todavía: lleva a «Assigna l'oferta» con la entidad elegida. */
  onAssigna: (entitatId: string) => void
  onFet: () => void
}) {
  const { t } = useT()
  const nombre = r.entidades?.nombre ?? r.telefono ?? '—'
  const cuando = r.respondido_at ?? r.enviado_at
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-2.5 text-sm"
      data-testid="od-resposta" data-estat={r.estado} data-aprovacio={r.aprovacio}>
      <div className="flex min-w-0 flex-1 basis-64 items-center gap-2.5">
        <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${estadoRespuestaClases(r.estado)}`}>
          {t(`od.rs_${r.estado}`)}
        </span>
        {r.estado === 'acceptada' && (
          <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${aprovacioClases(r.aprovacio)}`}>
            {t(`od.ap_${r.aprovacio}`)}
          </span>
        )}
        <div className="min-w-0">
          <div className="font-medium">{nombre}</div>
          <div className="text-xs text-muted-foreground">
            {t(`od.ch_${r.canal}`)} · {fechaCorta(cuando)}
            {r.modalitat && mods.length > 1 ? ` · ${t(`od.mod_${r.modalitat}`)}` : ''}
            {r.kg_solicitados != null ? ` · ${kgCa(Number(r.kg_solicitados))} ${t('od.rs_kg')}` : ''}
            {r.preu_ofert != null ? ` · ${Number(r.preu_ofert).toLocaleString('ca-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${t('od.rs_preu')}` : ''}
            {/* La fecha y la hora de recogida que propone la entidad. */}
            {r.recollida_at ? ` · ${t('appr.recollida')}: ${fechaCorta(r.recollida_at)}` : ''}
            {r.mensaje_respuesta ? ` · «${r.mensaje_respuesta}»` : ''}
          </div>
        </div>
      </div>
      {/* Sin respuesta todavía: la entidad lo dice por teléfono o por correo y el equipo lo
          registra con el mismo formulario que el Mercat («Assigna l'oferta», arriba). */}
      {r.estado === 'pendent' && r.entidad_id && ofertaOberta && (
        <Button size="sm" variant="outline" className="h-11 whitespace-normal md:h-8"
          onClick={() => onAssigna(r.entidad_id!)}>
          {t(potAprovar ? 'asg.b_assignar' : 'canalz.b_interes_assistit')}
        </Button>
      )}
      {r.estado === 'acceptada' && r.aprovacio === 'pendent' && (
        <FormulariAprovacio
          resposta={r}
          oferta={oferta}
          faltan={faltan}
          potAprovar={potAprovar}
          idPrefix={`od-apr-${r.id}`}
          entitat={nombre}
          onFet={onFet}
        />
      )}
      {/* Fase 5 de los puntos 4-6: el equipo propuso cambios y espera a la entidad. Se puede
          aceptar en su nombre o retirar (rechazarla por ella, con motivo). */}
      {r.estado === 'acceptada' && r.aprovacio === 'proposada' && (
        <PropostaEsperant resposta={r} potAprovar={potAprovar} onFet={onFet} />
      )}
      {r.estado === 'acceptada' && r.aprovacio === 'rebutjada' && (
        <span className="text-xs text-error">
          {t('od.rejected_appr')}{r.motiu_aprovacio ? `: ${r.motiu_aprovacio}` : ''}
        </span>
      )}
    </div>
  )
}

export default function OfferDetail({ excedente, onBack }: Props) {
  const { t, lang } = useT()
  const { confirma, dialeg } = useConfirma()
  const { ctx } = useAppContext()
  // Los interruptores de notificaciones (§8): un canal apagado deja su botón gris con el motivo.
  const canals = useCanals()
  const motiuEmail = motiuCanal(canals, 'email')
  // Aprobar y rechazar un interés exigen `pot_aprovar()` (§4bis): a quien no puede aprobar
  // (el `tecnic`, retirado el 25-11-2026) se le dejarían grises con el motivo, como en Aprovacions, en vez de dejarle chocar contra un 42501.
  const potAprovar = ctx?.potAprovar ?? false
  const [exc, setExc] = useState<Excedente>(excedente)
  const [canalizaciones, setCanalizaciones] = useState<Canalizacion[]>([])
  const [kgExterns, setKgExterns] = useState(0)
  // Los albaranes de este registro: el REC de la entrada y un ENT/OPE por canalización.
  // Los crea el TRIGGER `canalizaciones_crea_albaranes` al insertar la canalización, así
  // que aquí nunca se insertan: solo se enlazan. Si una canalización no tiene el suyo, el
  // botón lo dice en vez de fingir que existe.
  const [albarans, setAlbarans] = useState<AlbaraDelRegistre[]>([])
  const [respuestas, setRespuestas] = useState<RespuestaConEntidad[]>([])
  const [ranking, setRanking] = useState<EntidadPuntuada[]>([])
  const [rankingError, setRankingError] = useState<string | null>(null)
  const [cargandoRanking, setCargandoRanking] = useState(true)
  /** Filtro por `tipo_receptor` y cuántas filas del ranking se enseñan (`rankingEntitats.ts`). */
  const [filtreTipus, setFiltreTipus] = useState('')
  // C3 v1: solo las que dicen en su perfil que les interesa esta categoría de producto.
  const [nomesProducte, setNomesProducte] = useState(false)
  // Zona y última recepción (fase 6 de la revisión del 08-10-2026).
  const [filtreComarca, setFiltreComarca] = useState('')
  const [filtreRecepcio, setFiltreRecepcio] = useState<FranjaRecepcio>('')
  // Tipo de actividad y capacidad (fase 7).
  const [filtreActivitat, setFiltreActivitat] = useState('')
  const [nomesCapacitat, setNomesCapacitat] = useState(false)
  // Modalidad y kilos habituales (fase 1 de filtros, 16-11-2026).
  const [filtreModalitat, setFiltreModalitat] = useState('')
  const [filtreKg, setFiltreKg] = useState<FranjaKg>('')
  const [nomsActivitat, setNomsActivitat] = useState<Record<string, string>>({})
  useEffect(() => {
    void carregaTipusActivitat().then((c) => setNomsActivitat(Object.fromEntries(c.map((a) => [a.codi, lang === 'es' ? a.nom_es : a.nom_ca]))))
  }, [lang])
  const [mostrats, setMostrats] = useState(PAS_RANKING)
  const [testMode, setTestMode] = useState(true)
  // Interruptor global de WhatsApp (§8). Sale del sobre de `priorizar-entidades`, igual
  // que `modoTest`: lo decide el servidor y el panel solo obedece.
  const [whatsappActiu, setWhatsappActiu] = useState(true)
  // Qué entidad tiene un envío EN CURSO. Sin esto, los tres botones de una fila se podían
  // pulsar otra vez mientras la petición viajaba —y el envío tarda lo bastante como para que
  // pase—: el 16-09-2026 una oferta salió DOS VECES al mismo número por un doble clic. La
  // fila de `oferta_respuestas` no se duplica (la protege su índice único), pero el WhatsApp
  // sí, y eso lo ve la persona. El bloqueo es por fila, no global: mandar la misma oferta a
  // dos entidades a la vez es legítimo.
  const [enviant, setEnviant] = useState<string | null>(null)
  // El motivo de «no col·locada» se pide con diálogo propio, no con `window.prompt` (§12.35).
  const [noColocada, setNoColocada] = useState(false)
  // La entidad que se preselecciona en «Registra l'interès» (desde una fila «pendent»).
  const [entitatInteres, setEntitatInteres] = useState('')
  // Multiproducto (fase 6a): las hermanas de esta oferta y el mensaje único del grupo.
  // Se relee al cambiar el estado o el texto de esta oferta (editarla cambia el mensaje del grupo).
  const { grup } = useDisponibilitat(exc.disponibilitat_id, `${exc.estado}|${exc.texto_oferta ?? ''}`)
  // Fase 6b: el diálogo de asignación conjunta del grupo (nivel 1).
  const [assignaGrup, setAssignaGrup] = useState(false)
  // Productor (para la cabecera de la ficha) y municipi (variable de la plantilla oferta_excedent).
  const [datosOferta, setDatosOferta] = useState<{ productor: string | null; municipi: string | null }>(
    { productor: null, municipi: null },
  )

  const [editant, setEditant] = useState(false)
  // Alguna de las lecturas de la ficha falló. Se conserva lo último que se leyó (no se pinta
  // «sin canalizaciones» por un error de red) y se avisa encima.
  const [errorCarrega, setErrorCarrega] = useState(false)
  // La primera lectura de la ficha ha llegado: el enlace `?accio=recollida` espera a tenerla.
  const [carregat, setCarregat] = useState(false)
  // Las anuladas no cuentan en ningún sitio: ni en lo canalizado, ni en lo que falta, ni en el
  // destino final (igual que `desti_excedent()` y `recalcula_estat_excedent()` en la base).
  const vives = canalizaciones.filter((c) => c.estado !== 'anulada')
  const kgVives = vives.reduce((s, c) => s + Number(c.kg_confirmados ?? 0), 0)
  const canalizados = kgVives
  const total = Number(exc.kg_total ?? 0)
  const faltan = Math.max(0, total - canalizados)

  // Devuelve el excedente recargado: quien acaba de aprobar necesita saber si con eso el
  // estado ha pasado a `bloqueada`, y leer `exc` justo después daría el valor anterior.
  const recargar = useCallback(async (): Promise<Excedente | null> => {
    const [e, c, a, dx] = await Promise.all([
      supabase.from('excedentes').select('*').eq('id', excedente.id).maybeSingle(),
      supabase.from('canalizaciones').select('*').eq('excedente_id', excedente.id).order('created_at', { ascending: true }),
      // ⚠️ La lista de columnas en UN literal (§7, deuda 46).
      supabase.from('albaranes')
        .select('id, tipo, numero_completo, estado, canalizacion_id, entregado_at')
        .eq('excedente_id', excedente.id),
      carregaDestins([excedente.id]),
    ])
    setKgExterns((dx.data ?? []).reduce((s, d) => s + Number(d.kg), 0))
    const fallada = e.error ?? c.error ?? a.error
    if (fallada) console.warn('OfferDetail.recargar:', fallada.message)
    setErrorCarrega(fallada !== null)
    if (e.data) setExc(e.data)
    if (!c.error) setCanalizaciones(c.data ?? [])
    if (!a.error) setAlbarans((a.data as AlbaraDelRegistre[] | null) ?? [])
    setCarregat(true)
    return e.data ?? null
  }, [excedente.id])

  useEffect(() => { void recargar() }, [recargar])

  /**
   * El albarán de salida (ENT u OPE) de una canalización concreta. ⚠️ Con el tipo: desde la
   * fase 3 de los puntos 4-6 el REC propio de la recogida comparte `canalizacion_id`, y un
   * `find` a secas podía devolverlo a él.
   */
  const albaraDe = useCallback((canalitzacioId: string) => sortidaDe(albarans, canalitzacioId), [albarans])
  /** El REC de una recogida: el suyo o, en una oferta del modelo viejo, el heredado. */
  const recDeCanal = useCallback((canalitzacioId: string) => recDe(albarans, canalitzacioId), [albarans])
  /** El REC que cuenta la etapa de la oferta: el menos avanzado (va al ritmo de la más atrasada). */
  const albaraRec = useMemo(() => recDeLOferta(albarans, canalizaciones), [albarans, canalizaciones])
  /** El REC heredado (uno por oferta), si lo hay: es el único que tiene sentido en la cabecera. */
  const albaraRecHeretat = useMemo(() => recHeretat(albarans), [albarans])
  // «Registrar la recollida» (fase 3 de los puntos 4-6): el diálogo, por canalización.
  const [registrant, setRegistrant] = useState<{ id: string; entitat: string } | null>(null)
  // Los documentos propios de una venta o maquila (sin albarán), en su diálogo.
  const [docsDe, setDocsDe] = useState<{ id: string; entitat: string } | null>(null)
  // Los albaranes ya numerados de una recogida SIN validar (modelo heredado, lote de una jornada).
  const [albaransDe, setAlbaransDe] = useState<{ id: string; entitat: string } | null>(null)

  const recargarRespuestas = useCallback(async () => {
    const { data, error } = await supabase
      .from('oferta_respuestas')
      .select('*, entidades(nombre, poblacion)')
      .eq('excedente_id', excedente.id)
      .order('enviado_at', { ascending: false })
    // Un error no vacía la lista: «ninguna respuesta» sería mentira.
    if (error) { console.warn('OfferDetail.respostes:', error.message); setErrorCarrega(true); return }
    setRespuestas((data as RespuestaConEntidad[]) ?? [])
  }, [excedente.id])

  useEffect(() => {
    void recargarRespuestas()
    // La entidad responde por WhatsApp → el webhook actualiza la fila → aquí se
    // refleja en vivo, sin recargar la página.
    const channel = supabase
      .channel(`oferta-respuestas-${excedente.id}`)
      .on('postgres_changes',
        { event: '*', schema: 'public', table: 'oferta_respuestas', filter: `excedente_id=eq.${excedente.id}` },
        () => { void recargarRespuestas() })
      .subscribe()
    return () => { void supabase.removeChannel(channel) }
  }, [excedente.id, recargarRespuestas])

  // El ranking trae ya el correo, el `es_test`, el canal recomendado y el modo test:
  // lo decide todo `priorizar-entidades` con la misma política que aplicará al
  // enviar (§8bis). El panel no lo recalcula, para que no puedan discrepar.
  useEffect(() => {
    setCargandoRanking(true)
    void priorizarEntidades(excedente.id).then((r) => {
      setRanking(r.ranking)
      setTestMode(r.modoTest)
      setWhatsappActiu(r.whatsappActiu)
      setRankingError(r.error)
      setCargandoRanking(false)
    })
  }, [excedente.id])


  useEffect(() => {
    // Productor + municipi para rellenar la plantilla oferta_excedent (fuera de ventana).
    void (async () => {
      const [prod, ubi] = await Promise.all([
        excedente.productor_id
          ? supabase.from('productores').select('name, empresa, poblacion').eq('id', excedente.productor_id).maybeSingle()
          : Promise.resolve({ data: null }),
        excedente.ubicacion_id
          ? supabase.from('productor_ubicaciones').select('municipio').eq('id', excedente.ubicacion_id).maybeSingle()
          : Promise.resolve({ data: null }),
      ])
      const p = prod.data as { name?: string; empresa?: string; poblacion?: string } | null
      const u = ubi.data as { municipio?: string } | null
      setDatosOferta({ productor: p?.empresa || p?.name || null, municipi: u?.municipio || p?.poblacion || null })
    })()
  }, [excedente.productor_id, excedente.ubicacion_id])

  // Matching ordenado para mostrar primero a quién SÍ se puede contactar: tiene
  // permiso (es_test con el modo test activo) y tiene algún canal. El sort es
  // estable: dentro de cada grupo se conserva la puntuación del servidor.
  const rankingOrdenado = useMemo(() => {
    const contactable = (e: EntidadPuntuada) => (!testMode || e.es_test) && e.canal !== 'cap'
    return [...ranking].sort((a, b) => Number(contactable(b)) - Number(contactable(a)))
  }, [ranking, testMode])
  const kgOferta = Number(exc.kg_total ?? 0)
  const rankingFiltrat = useMemo(() => filtraRanking(rankingOrdenado, {
    tipus: filtreTipus, nomesProducte, comarca: filtreComarca, recepcio: filtreRecepcio,
    activitat: filtreActivitat, capacitatMinima: nomesCapacitat ? kgOferta : undefined,
    modalitat: filtreModalitat, kgHabituals: filtreKg,
  }),
  [rankingOrdenado, filtreTipus, nomesProducte, filtreComarca, filtreRecepcio, filtreActivitat, nomesCapacitat, kgOferta,
    filtreModalitat, filtreKg])
  // ¿Tiene cuenta cada entidad del ranking que se ve? (fase 4 de los puntos 4-6, Excel 4.2). El
  // mensaje individual solo lleva el enlace al Mercat si puede entrar; si no, se dice y se ofrece
  // «Dona-li accés» en su ficha. `te_compte` sale de `v_entitats_llistat` (no del ranking), y se
  // pide solo para las filas a la vista que aún no se saben. `null` = la vista no la devolvió.
  const [comptes, setComptes] = useState<Record<string, { org: string | null; teCompte: boolean | null }>>({})
  const idsSenseCompte = rankingFiltrat.slice(0, mostrats).map((e) => e.id).filter((id) => !(id in comptes))
  const clauComptes = [...idsSenseCompte].sort().join(',')
  useEffect(() => {
    if (!clauComptes) return
    let viu = true
    const ids = clauComptes.split(',')
    void supabase.from('v_entitats_llistat').select('id, entidad_id, te_compte').in('entidad_id', ids)
      .then(({ data, error }) => {
        if (!viu || error) return
        const nou: Record<string, { org: string | null; teCompte: boolean | null }> = {}
        for (const id of ids) nou[id] = { org: null, teCompte: null }
        for (const f of (data ?? []) as { id: string; entidad_id: string; te_compte: boolean | null }[]) {
          nou[f.entidad_id] = { org: f.id, teCompte: f.te_compte }
        }
        setComptes((prev) => ({ ...prev, ...nou }))
      })
    return () => { viu = false }
  }, [clauComptes])

  const modalitatsDelRanking = useMemo(() => modalitatsPresents(ranking), [ranking])
  const ambKgHabituals = useMemo(() => hiHaQuantitatHabitual(ranking), [ranking])
  const activitatsDelRanking = useMemo(() => activitatsPresents(ranking), [ranking])
  const ambCapacitat = useMemo(() => hiHaCapacitat(ranking), [ranking])
  const comarquesDelRanking = useMemo(() => comarquesPresents(ranking), [ranking])
  const ambInteresProducte = useMemo(() => hiHaInteresProducte(ranking), [ranking])
  const tipusDelRanking = useMemo(() => tipusPresents(ranking), [ranking])

  // «Disponible fins» ya no se escribe aquí con un `update` directo (fase C del punto 3): se
  // edita con el resto de la oferta, por `editar_oferta()`, que recompone el texto y deja rastro
  // en `excedentes_canvis`. Un `update` suelto dejaba el texto compartido diciendo otra fecha.
  // La escritura de abajo pide las filas afectadas: un UPDATE que la RLS no deja pasar no da
  // error, devuelve cero filas (§12.48), y la pantalla daba el cambio por hecho.
  async function toggleOptIn(entidadId: string, actual: boolean) {
    const { data, error } = await supabase.from('entidades')
      .update({ opt_in: !actual }).eq('id', entidadId).select('id')
    if (error || !data || data.length === 0) toast.error(t('c.error'))
    const r = await priorizarEntidades(excedente.id)
    setRanking(r.ranking)
  }

  // Deja constancia de que la oferta se envió a la entidad, en estado 'pendent'.
  // La respuesta por WhatsApp la actualizará el webhook; onConflict hace que
  // reenviar a la misma entidad reinicie la fila en vez de duplicarla.
  //
  // ⚠️ REINICIAR ES TAMBIÉN BORRAR EL DIÁLOGO A MEDIAS, y eso faltaba (16-09-2026).
  // El upsert devolvía `estado` a 'pendent' pero dejaba `dialeg_pas` donde estuviera, así
  // que una entidad que hubiera contestado «sí» a un envío anterior se quedaba en el paso
  // `kg`: al reenviarle la oferta y pulsar «M'interessa», el botón llegaba al paso de los
  // kilos, no se parseaba como número y el bot le contestaba «escriu només el número» sin
  // que nada explicara de dónde salía esa pregunta. Visto en producción, con la oferta de
  // prueba de venda. Reenviar es volver a preguntar desde el principio.
  //
  // Devuelve si quedó registrado. Si no, el envío YA ha salido, así que no se anuncia como
  // fallo: se avisa de que la respuesta habrá que marcarla a mano (sin fila, el webhook no
  // tiene dónde apuntarla).
  async function registrarEnvio(ent: EntidadPuntuada, canal: 'whatsapp' | 'email' | 'panel'): Promise<boolean> {
    const { data, error } = await supabase.from('oferta_respuestas').upsert({
      excedente_id: excedente.id,
      entidad_id: ent.id,
      telefono: ent.telefono,
      canal,
      estado: 'pendent',
      enviado_at: new Date().toISOString(),
      respondido_at: null,
      mensaje_respuesta: null,
      dialeg_pas: null,
      dialeg_dades: {},
      kg_solicitados: null,
      caixes_solicitades: null,
      preu_ofert: null,
    }, { onConflict: 'excedente_id,entidad_id' }).select('id')
    await recargarRespuestas()
    if (error || !data || data.length === 0) {
      toast.warning(t('od.sent_not_logged', { name: ent.nombre }))
      return false
    }
    return true
  }

  /**
   * Tras un envío que el servidor da por bueno: si fue SIMULADO (el interruptor de envío
   * real apagado) no se anuncia como enviado, porque no ha salido nada.
   */
  async function trasEnviar(
    ent: EntidadPuntuada, canal: 'whatsapp' | 'email', simulat: boolean | undefined, clauExit: string,
  ) {
    // Si no quedó registrado, el aviso ámbar ya dice que salió: no se apila un verde encima.
    if (!(await registrarEnvio(ent, canal))) return
    if (simulat) toast.info(t(canal === 'email' ? 'doc.resend_simulat' : 'od.wa_simulat'))
    else toast.success(t(clauExit, { name: ent.nombre }))
  }

  /**
   * Envía la oferta por WhatsApp. Devuelve si salió, para que el envío automático
   * (`enviarOferta`) pueda caer al correo cuando no.
   *
   * `silencioso` calla los avisos de fallo: los da el llamante, que sabe si aún
   * queda un canal por intentar. Un toast rojo seguido de uno verde confunde.
   */
  async function enviarOfertaWhatsApp(ent: EntidadPuntuada, silencioso = false): Promise<boolean> {
    const avisar = (fn: typeof toast.error, msg: string) => { if (!silencioso) fn(msg) }
    // Interruptor global (§8). Se comprueba aquí además de esconder el botón porque el
    // estado puede haber cambiado desde que se cargó la pantalla, y el servidor
    // respondería un 503 que no dice nada útil al equipo.
    if (!whatsappActiu) { avisar(toast.error, t('od.wa_off')); return false }
    // Botón siempre clicable: cada motivo se avisa con un toast, no con un return mudo.
    if (!ent.telefono) { avisar(toast.error, t('od.need_phone', { name: ent.nombre })); return false }
    if (testMode && !ent.es_test) { avisar(toast.error, t('od.not_test_toast', { name: ent.nombre })); return false }
    if (!exc.texto_oferta) { toast.error(t('od.no_text')); return false }
    // Con botones, no en texto plano: la entidad tiene que poder DECIDIR sin adivinar la
    // palabra exacta. Los ids son los que consume `_shared/respuestas.ts` (§5). El texto va
    // entero —el más largo en producción mide 429 caracteres y el tope de un interactivo es
    // 1024—, así que no se recorta nada de la oferta.
    const r = await sendWhatsApp({
      to: ent.telefono,
      type: 'botones',
      body: exc.texto_oferta,
      // La foto del producto encima del texto, si la oferta tiene (fase 8).
      foto_excedente: (exc.fotos?.length ?? 0) > 0 ? exc.id : undefined,
      botones: [
        { id: 'accept:si', titulo: "M'interessa" },
        { id: 'accept:no', titulo: 'Ara no' },
      ],
    })
    if (r.ok) { await trasEnviar(ent, 'whatsapp', r.simulat, 'od.sent_wa'); return true }
    const data = r.data as { code?: string } | null
    if (data?.code === 'window_closed') {
      // Fuera de la ventana de 24 h solo cabe una plantilla aprobada por Meta.
      if (!PLANTILLA_OFERTA_APROVADA) { avisar(toast.warning, t('od.tpl_not_approved', { name: ent.nombre })); return false }
      if (!ent.opt_in) { avisar(toast.error, t('od.no_optin_toast', { name: ent.nombre })); return false }
      if (!silencioso) {
        toast.warning(t('od.closed_offer_tpl', { name: ent.nombre }), {
          action: { label: t('od.send_as_tpl'), onClick: () => void enviarOfertaPlantilla(ent) },
        })
      }
      return false
    }
    if (data?.code === 'whatsapp_desactivat') avisar(toast.error, t('od.wa_off'))
    else if (data?.code === 'opt_out') avisar(toast.error, t('od.optout_toast', { name: ent.nombre }))
    else if (data?.code === 'no_test_user') avisar(toast.error, t('od.not_test_toast', { name: ent.nombre }))
    else if (data?.code === 'no_test_recipient') avisar(toast.error, t('od.no_test_meta', { name: ent.nombre }))
    else if (data?.code === 'unknown_contact') avisar(toast.error, t('od.must_write', { name: ent.nombre }))
    else {
      // Sin código propio = no es una regla nuestra, es Meta rechazando. Se avisa
      // AUNQUE haya fallback: el 31-07-2026 el token caducó y todos los envíos
      // fallaban, y callarlo porque «ya se manda por correo» dejaría el canal
      // caído sin que nadie se entere. Los motivos esperables (ventana, opt-in)
      // sí se callan; una avería de plataforma, no.
      const meta = (r.data as { error?: { code?: number; message?: string } } | null)?.error
      toast.error(t('od.wa_broken', { detail: meta?.message?.slice(0, 90) ?? `HTTP ${r.status}` }),
        { duration: 10000 })
    }
    return false
  }

  /**
   * Envío por el canal recomendado (§8bis): WhatsApp solo si de verdad se puede
   * —móvil con opt-in o ventana abierta—, y si no, correo. Lo decide el servidor en
   * `priorizar-entidades`; aquí solo se obedece. Si WhatsApp falla y hay correo, se
   * cae al correo: quedarse sin avisar a nadie es peor que cambiar de canal.
   */
  /**
   * Marca la fila como «enviando» mientras dura la petición. El `finally` es lo que importa:
   * si el envío falla, la fila tiene que volver a poder pulsarse — un botón que se queda
   * bloqueado tras un error es peor que uno que se puede pulsar dos veces.
   */
  async function ambBloqueig(id: string, fn: () => Promise<unknown>) {
    if (enviant === id) return
    setEnviant(id)
    try { await fn() } finally { setEnviant(null) }
  }

  /**
   * Proponer la oferta desde la PLATAFORMA (fase 2 de la revisión del 08-10-2026): queda en
   * «Ofertes per a tu» del receptor, con «M'interessa» y «No m'interessa», y el trigger
   * `oferta_respuestas_avis_enviada` le avisa por su canal (`enviar-avis`, con los gates del
   * modo test). No depende de que tenga WhatsApp o correo para quedar registrada.
   */
  async function enviarOfertaPanell(ent: EntidadPuntuada) {
    if (!(await registrarEnvio(ent, 'panel'))) return
    toast.success(t('od.sent_panel', { name: ent.nombre }))
  }

  /**
   * «Copia i marca com a enviada» (gestión autónoma, fase 2): el equipo le pasa el texto de la
   * oferta a la entidad por su cuenta y aquí queda la fila `pendent` con `canal = 'manual'`.
   * No sale nada: con las notificaciones apagadas, es como consta a quién se le ofreció.
   */
  async function marcaEnviadaAMa(ent: EntidadPuntuada) {
    const r = await registrarEnviamentManual(excedente.id, ent.id)
    await recargarRespuestas()
    if (!r.ok) { toast.error(textError(t, r)); return }
    toast.success(t('manual.ok_nom', { name: ent.nombre }))
  }

  /** Tras aprobar o rechazar un interés: recargar y decir si la oferta ha quedado cubierta. */
  async function trasAprovacio() {
    const nou = await recargar()
    await recargarRespuestas()
    avisaSiCoberta(nou)
    // Aprobar vacía una fila de la cola de Aprovacions: el badge del menú tiene que bajar
    // sin esperar a la próxima navegación.
    void refrescaComptadors()
  }

  async function enviarOferta(ent: EntidadPuntuada) {
    if (testMode && !ent.es_test) { toast.error(t('od.not_test_toast', { name: ent.nombre })); return }
    if (ent.canal === 'cap') { toast.error(t('od.no_channel', { name: ent.nombre })); return }
    if (ent.canal === 'whatsapp') {
      if (await enviarOfertaWhatsApp(ent, ent.email_possible)) return
      if (!ent.email_possible) return // el motivo ya se avisó
      toast.info(t('od.fallback_email', { name: ent.nombre }))
    }
    await enviarOfertaEmail(ent)
  }

  // Envía la oferta como plantilla `oferta_excedent` (fuera de ventana). Asegura el
  // wa_contact antes, para pasar los gates unknown_contact/opt_in del servidor.
  async function enviarOfertaPlantilla(ent: EntidadPuntuada) {
    if (!ent.telefono) { toast.error(t('od.need_phone', { name: ent.nombre })); return }
    // SIN opt_in: crear el contacto no es su consentimiento. Antes se creaba con
    // `opt_in: true`, que es justo lo que la plantilla exige que la persona haya dado.
    await supabase.from('wa_contacts').upsert(
      { phone: ent.telefono, name: ent.nombre },
      { onConflict: 'phone', ignoreDuplicates: true },
    )
    // La plantilla revisada (plantillas-meta.md §1): sin el nombre del productor (D3), con la
    // modalidad, el precio y los botones «M'interessa» / «Ara no» (`accept:si|no`).
    const components = construirComponentsOferta({
      producto: exc.producto, variedad: exc.variedad,
      municipi: datosOferta.municipi, comarca: exc.comarca,
      kg: exc.kg_total, caixes: exc.num_caixes, format: exc.format_entrega,
      disponible: exc.disponible_hasta, dies: exc.dies_recollida, horari: exc.horari_recollida,
      modalitats: exc.modalitats && exc.modalitats.length > 0 ? exc.modalitats : exc.modalitat,
      preuMinim: exc.preu_minim,
    })
    const r = await sendWhatsApp({
      to: ent.telefono, type: 'template',
      template: PLANTILLA_OFERTA.name, language: PLANTILLA_OFERTA.language, components,
    })
    if (r.ok) { await trasEnviar(ent, 'whatsapp', r.simulat, 'od.sent_tpl'); return }
    const data = r.data as { code?: string } | null
    if (data?.code === 'no_opt_in') toast.error(t('od.no_optin_toast', { name: ent.nombre }))
    else if (data?.code === 'unknown_contact') toast.error(t('od.must_write', { name: ent.nombre }))
    else if (data?.code === 'no_test_user') toast.error(t('od.not_test_toast', { name: ent.nombre }))
    else toast.error(t('od.no_send_wa'))
  }

  async function enviarOfertaEmail(ent: EntidadPuntuada) {
    const email = ent.email
    if (!email) { toast.error(t('od.no_email_toast', { name: ent.nombre })); return }
    if (testMode && !ent.es_test) { toast.error(t('od.not_test_toast', { name: ent.nombre })); return }
    if (!exc.texto_oferta) { toast.error(t('od.no_text')); return }
    // El HTML lo maqueta el servidor (cabecera, logo, pie): aquí solo va el
    // contenido. Ver `plantilla` en supabase/functions/enviar-email.
    const r = await enviarEmail({
      to: email, subject: t('od.email_subject', { producto: exc.producto ?? '' }),
      text: exc.texto_oferta,
      foto_excedente: (exc.fotos?.length ?? 0) > 0 ? exc.id : undefined,
      plantilla: {
        // El pie y el `lang` del correo, en el mismo idioma que el resto del texto.
        idioma: lang,
        titulo: t('od.email_title'),
        preheader: t('od.email_preheader', { producto: exc.producto ?? '' }),
        nota: t('od.email_note'),
        // El equivalente del diálogo sí/no de WhatsApp (§5): quien recibe la oferta por
        // correo tiene un sitio donde decir que la quiere, en vez de tener que contestar
        // un correo que nadie captura de forma estructurada.
        // Directo a ESTA oferta con el formulario de interés abierto (fase 4 de los puntos 4-6).
        boton: { texto: t('od.email_button'), url: enllacInteresOferta(window.location.origin, exc.id) },
      },
    })
    if (r.ok) { await trasEnviar(ent, 'email', r.simulat, 'od.sent_email'); return }
    const data = r.data as { code?: string } | null
    const tall = motiuTallServidor(data?.code)
    if (tall) toast.error(t(tall))
    else if (data?.code === 'no_test_user') toast.error(t('od.not_test_toast', { name: ent.nombre }))
    else if (data?.code === 'no_test_recipient') toast.error(t('od.email_no_test', { email }))
    else toast.error(t('od.no_send_email'))
  }

  async function marcarNoColocada(motivo: string) {
    const { data, error } = await supabase.from('excedentes')
      .update({ estado: 'no_colocada', motivo_no_colocada: motivo }).eq('id', excedente.id).select('id')
    if (error || !data || data.length === 0) { toast.error(t('c.error')); return }
    setNoColocada(false)
    await recargar()
    // La oferta desaparece del listado de actives: sin este aviso, el único indicio de que
    // ha pasado algo era que la pantalla cambiaba de estado.
    toast.success(t('od.uncoll_ok'))
    void refrescaComptadors()
  }

  async function cancelarOferta() {
    // ⚠️ El botón de confirmar NO repite «Cancel·lar oferta»: el que descarta el diálogo ya
    // dice «Cancel·lar» (`c.cancel`, compartido por todos los diálogos de `useConfirma`), y
    // los dos se leían casi igual (deuda §12.124). `od.cancel_offer_confirm` es una clave
    // aparte solo para este botón; el que ABRE el diálogo sigue diciendo «Cancel·lar oferta».
    if (!(await confirma({
      titol: t('od.confirm_cancel_t'),
      descripcio: t('od.confirm_cancel'),
      confirmar: t('od.cancel_offer_confirm'),
      destructiu: true,
    }))) return
    const { data, error } = await supabase.from('excedentes')
      .update({ estado: 'cancelada' }).eq('id', excedente.id).select('id')
    if (error || !data || data.length === 0) { toast.error(t('c.error')); return }
    await recargar()
    toast.success(t('od.cancel_ok'))
    void refrescaComptadors()
  }

  // El nombre: del ranking o, si no está (una asignación directa a otra entidad), de su respuesta.
  const nombrePorId = (id: string | null) => ranking.find((e) => e.id === id)?.nombre
    ?? respuestas.find((r) => r.entidad_id === id)?.entidades?.nombre ?? id ?? '—'
  // Solo una oferta publicada (o a medias) admite todavía interés: es lo que comprueba
  // `manifestar_interes()`. Fuera de esos dos estados, enviarla no tiene sentido.
  const ofertaOberta = exc.estado === 'publicada' || exc.estado === 'parcial'
  const editable = ['pendent_validacio', 'publicada', 'parcial', 'bloqueada'].includes(exc.estado)
  const vencida = exc.disponible_hasta != null && new Date(exc.disponible_hasta) < new Date() && faltan > 0

  // 🔗 Enlaces directos del equipo (fase 4 de los puntos 4-6, `lib/enllacosDirectes.ts`):
  //   `?accio=assigna` lleva al formulario «Assigna l’oferta»;
  //   `?accio=recollida&canalitzacio=<id>` abre «Registrar la recollida» de esa canalización.
  // Cada enlace se aplica una vez; si ya no se puede (oferta cerrada, canalización anulada o de
  // otra oferta, sin permiso), se dice arriba en vez de abrir un diálogo vacío.
  const enllac = useDialegPerUrl(['accio', 'canalitzacio'] as const)
  const accioUrl = enllac.valors.accio
  const canalUrl = enllac.valors.canalitzacio
  const tancaEnllac = enllac.tanca
  const accioAplicada = useRef<string | null>(null)
  const [avisEnllac, setAvisEnllac] = useState<string | null>(null)
  useEffect(() => {
    if (!accioUrl) { accioAplicada.current = null; return }
    const clau = `${accioUrl}|${canalUrl ?? ''}`
    if (accioAplicada.current === clau) return
    if (accioUrl === 'assigna') {
      accioAplicada.current = clau
      if (!ofertaOberta) { setAvisEnllac('od.enllac_assigna_no'); return }
      requestAnimationFrame(() => {
        document.getElementById('od-interes')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      })
      tancaEnllac()
      return
    }
    if (accioUrl === 'recollida') {
      if (!carregat) return
      accioAplicada.current = clau
      const c = canalizaciones.find((x) => x.id === canalUrl)
      if (!c || c.estado === 'anulada') { setAvisEnllac('od.enllac_recollida_no'); return }
      if (!potAprovar) { setAvisEnllac('recol.need_admin'); return }
      setRegistrant({ id: c.id, entitat: '' })
      return
    }
    // Una acción que no se conoce: se ignora.
    accioAplicada.current = clau
  }, [accioUrl, canalUrl, carregat, canalizaciones, ofertaOberta, potAprovar, tancaEnllac])
  const tancaAvisEnllac = () => { setAvisEnllac(null); tancaEnllac() }
  /** El nombre de la entidad de una canalización (el diálogo de la recogida lo enseña). */
  const nomDeCanal = (id: string) => nombrePorId(canalizaciones.find((c) => c.id === id)?.entidad_id ?? null)

  /**
   * Cubrir los kg hace aparecer de golpe el bloque «Recollida confirmada», que hasta ese
   * momento no estaba en la pantalla. Sin decirlo, parece que la interfaz se ha movido sola.
   */
  function avisaSiCoberta(nou: Excedente | null) {
    if (exc.estado !== 'bloqueada' && nou?.estado === 'bloqueada') toast.success(t('od.now_blocked'))
  }

  // «Seguiment de canalitzacions» (30-11-2026): cada respuesta en UNA lista. Las aprobadas no
  // salen en ninguna: su canalización ya está debajo.
  const pendents = respuestas.filter((r) =>
    r.estado === 'acceptada' && (r.aprovacio === 'pendent' || r.aprovacio === 'proposada'))
  const senseResposta = respuestas.filter((r) => r.estado === 'pendent')
  const resoltes = respuestas.filter((r) =>
    r.estado === 'rebutjada' || (r.estado === 'acceptada' && r.aprovacio === 'rebutjada'))
  /** Lleva la vista, con suavidad, a una parte de la ficha (tras pintarse lo nuevo). */
  const vesA = (id: string) => requestAnimationFrame(() => {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
  /** «Assigna» desde una fila sin respuesta: el formulario de arriba, con la entidad elegida. */
  const preparaAssignacio = (entitatId: string) => { setEntitatInteres(entitatId); vesA('od-interes') }

  const interessades = respuestas.filter((r) => r.estado === 'acceptada').length
  const perAprovar = respuestas.filter(
    (r) => r.estado === 'acceptada' && r.aprovacio === 'pendent',
  ).length
  const diesEsperant = albaraRec?.entregado_at
    ? Math.floor((Date.now() - new Date(albaraRec.entregado_at).getTime()) / 86_400_000)
    : null

  // Los mensajes del ciclo (gestión autónoma, fase 4): lo que la plataforma mandó o habría
  // mandado, para copiarlo cuando las notificaciones están apagadas. Se vuelven a leer cuando
  // cambia algo que puede crear un aviso: el estado, las respuestas o las entregas.
  const firmaMissatges = [
    exc.estado,
    ...respuestas.map((r) => `${r.id}:${r.estado}:${r.aprovacio}`),
    ...canalizaciones.map((c) => `${c.id}:${c.estado}:${c.data_hora_recollida ?? ''}:${c.kg_confirmados ?? ''}`),
  ].join('|')
  // Solo la oferta y RECOLLIDA CONFIRMADA (23-11-2026): los demás pasos, en el ciclo guiado.
  const { missatges: totsMissatges } = useMissatgesOferta(exc.id, firmaMissatges)
  const missatges = useMemo(() => missatgesFitxaOferta(totsMissatges), [totsMissatges])

  // Dónde está la oferta y qué toca. Lo decide `procesOferta.ts`, el mismo módulo que lo
  // cuenta en el panel del productor: las dos pantallas no pueden discrepar sobre el punto
  // en que está el mismo lote.
  const punt = puntOferta({
    estado: exc.estado,
    kgTotal: total,
    kgCanalitzats: canalizados,
    nEnviades: respuestas.length,
    nInteressades: interessades,
    nPerAprovar: perAprovar,
    albaraRec: albaraRec
      ? {
        estado: albaraRec.estado as EstadoAlbaran,
        numero: albaraRec.numero_completo,
        diesEsperant,
      }
      : null,
    motiu: exc.motivo_no_colocada,
    vencuda: vencida,
    producteAlCamp: exc.producte_al_camp,
    espigoladaId: exc.espigolada_id,
    id: exc.id,
    kgSenseDesti: Math.max(0, total - kgVives - kgExterns),
    destiReclamat: Boolean(exc.desti_reclamat_at),
    // Recogidas registradas por la entidad que esperan la validación de un admin (17-10-2026).
    // `canalizaciones` se lee con `*`, así que las fechas nuevas ya llegan en la fila.
    nRecollidesPerValidar: vives.filter((c) =>
      estatValidacio(c as unknown as DatesValidacio) === 'pendent_validacio').length,
    // Fase 3 de los puntos 4-6: una venta o maquila se concilia sin albarán y cierra la oferta.
    recollidesConciliades: vives.length > 0
      && vives.every((c) => c.kg_conciliados != null || c.estado === 'conciliada'),
  }, 'equip')
  const foraDelCami = punt.index < 0
  const estat = etiquetaEstatOferta(exc.estado)
  const mods = modalitatsOferta(exc)
  // «Espigolada» (fase 3, 25-11-2026): una oferta de donación con el producto en el campo. No
  // es una excepción del circuito —se asigna, se comparte y se registra la recogida igual—;
  // solo se marca con su badge.
  const espigolada = esOfertaEspigolada(exc)
  // La ficha de la espigolada (fase 4 de diciembre, 30-11-2026), en la URL (`?espigolada=<id>`).
  const dialegEsp = useDialegPerUrl(['espigolada'] as const)

  return (
    <div className="space-y-4">
      <Button variant="ghost" size="sm" onClick={onBack} className="text-muted-foreground">
        <ArrowLeft className="size-4" /> {t('od.back')}
      </Button>
      {errorCarrega && <p className="text-sm text-destructive">{t('c.load_error')}</p>}
      {avisEnllac && (
        <div role="status" data-testid="enllac-no-disponible"
          className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-md bg-aviso-fondo p-3 text-sm text-aviso">
          <p className="min-w-0 flex-1">{t(avisEnllac)}</p>
          <Button variant="outline" className="h-11 whitespace-normal md:h-8" onClick={tancaAvisEnllac}>
            {t('c.ok')}
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold"><code>{exc.id_excedente}</code></h1>
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-sm text-muted-foreground">
              {exc.producto}{exc.variedad ? ` · ${exc.variedad}` : ''}
            </p>
            {/* Antes aquí salía `exc.estado` en crudo: el listado decía «No col·locada» y
                la ficha de la misma oferta, «no_colocada». */}
            <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${estat.clase}`}>
              {t(estat.key)}
            </span>
            {espigolada && <BadgeEspigolada />}
            {/* Proceso 3.7: una operación registrada por el equipo después de hacerse. */}
            {exc.origen === 'registre' && <BadgeRegistrePosteriori />}
          </div>
          {/* De quién es y de dónde: la ficha del equipo no lo decía en ningún sitio más que
              dentro del texto de la oferta. Enlaza a la ficha de la productora. */}
          {(datosOferta.productor || exc.comarca) && (
            <p className="mt-1 text-sm text-muted-foreground">
              {datosOferta.productor && exc.productor_id
                ? <Link to={`/equip/entitats/${exc.productor_id}`} className="font-medium text-primary hover:underline">{datosOferta.productor}</Link>
                : datosOferta.productor}
              {datosOferta.productor && exc.comarca ? ' · ' : ''}
              {exc.comarca}
            </p>
          )}
          {mods.length > 0 && (
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-secondary/60 px-2 py-0.5 text-xs font-semibold text-primary">
                {textModalitats(mods, t)}
              </span>
              {ambPreu(mods) && exc.preu_minim != null && (
                <span className="text-sm font-medium text-primary">{Number(exc.preu_minim).toLocaleString('ca-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €/kg</span>
              )}
            </div>
          )}
        </div>
        <div className="text-right">
          <div className="text-lg font-bold">{kgCa(canalizados)}/{kgCa(total)} kg</div>
          <span className="text-sm text-muted-foreground">{faltan > 0 ? t('off.falten', { n: kgCa(faltan) }) : t('off.complet')}</span>
        </div>
      </div>

      {/* Quién del equipo la lleva (fase 4 de diciembre, 30-11-2026: lo rellena un trigger y se
          cambia aquí) y, si es una espigolada, sus datos: proyecto, entidad que acompaña y
          participantes (`DialegEspigolada`, la misma ficha que en «Entrades i sortides»). */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <CanviResponsable id="od" excedenteId={exc.id} responsableId={exc.responsable_id}
          onCanviat={() => { void recargar() }} />
        {espigolada && (
          <Button variant="outline" size="sm" className="h-11 whitespace-normal md:h-8" data-testid="od-dades-espigolada"
            onClick={() => dialegEsp.obre({ espigolada: exc.id })}>
            <Leaf className="size-4" aria-hidden /> {t('esp.dades_titol')}
          </Button>
        )}
      </div>

      {/* Dónde está y qué toca. Va aquí arriba a propósito: es la pregunta con la que se
          abre esta pantalla, y hasta hoy había que deducirla del estado y de los kg. */}
      <Card>
        <CardContent className="space-y-3 pt-6">
          <PasosProces
            etapes={PASSOS_OFERTA_CLAUS}
            actual={punt.index}
            sortida={foraDelCami ? punt.claus.titol : undefined}
            destructiva={punt.etapa === 'cancellada'}
          />
          <QueTocaAra punt={punt} />

          {exc.estado === 'pendent_validacio' && (
            <ValidacioOferta excedenteId={exc.id} potAprovar={potAprovar} onFet={recargar} />
          )}

          {/* Asignar es «lo que toca ahora» mientras la oferta está abierta: va aquí arriba, no al
              final de la ficha (puntos 4-6, fase 2). Quien puede aprobar asigna en un acto
              (`assignar_directe`; desde el 25-11-2026 es todo el equipo). Sin `pot_aprovar()` se registraría
              el interés y lo aprobaría otro (nivel 2). Mismas
              guardas que el Mercat (§12.109). */}
          {ofertaOberta && (
            <div id="od-interes" className="scroll-mt-20">
              <FormulariInteresAssistit
                key={entitatInteres}
                oferta={exc}
                idPrefix="od-interes"
                entitatInicial={entitatInteres}
                potAprovar={potAprovar}
                faltan={faltan}
                onFet={() => { setEntitatInteres(''); void trasAprovacio().then(() => vesA(potAprovar ? 'od-canalitzacions' : 'od-pendents')) }}
              />
            </div>
          )}

          {/* Lo que el productor ha cambiado de la oferta y nadie del equipo ha revisado
              (fase 2 de la revisión del 08-10-2026; cola `ofertes_modificades`). */}
          <CanvisOferta excedenteId={exc.id} />

          {/* Qué ha pasado con el producto: el equipo lo registra en nombre del productor
              cuando se lo cuenta por teléfono (modelo asistido). Mismo componente y misma
              RPC que en el panel del productor. */}
          <DestiFinal
            excedenteId={exc.id}
            estado={exc.estado}
            kgTotal={total}
            destiReclamat={Boolean(exc.desti_reclamat_at)}
            sortides={vives.map((c) => ({ entitat: nombrePorId(c.entidad_id), kg: Number(c.kg_confirmados ?? 0) }))}
            onDesat={() => void recargar()}
          />
          {editable && (
            <DialegEdicioOferta obert={editant} onObert={setEditant} oferta={exc}
              kgCanalitzats={canalizados} esEquip onFet={recargar} />
          )}
        </CardContent>
      </Card>

      {/* «Seguiment de canalitzacions» (reunión del 30-11-2026): justo debajo de «Assigna
          l'oferta», que es donde se asigna, para que el resultado se vea sin bajar. Dos listas y
          cada registro en UNA: los intereses que esperan confirmación y las canalizaciones ya
          asignadas (un interés aprobado ES su canalización y ya no sale arriba). Lo enviado sin
          respuesta y lo rechazado, plegado. */}
      <Card data-testid="od-seguiment">
        <CardHeader>
          <CardTitle className="text-base">{t('od.seguiment')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <section id="od-pendents" className="scroll-mt-20 space-y-2" data-testid="od-interessos-pendents">
            <h3 className="flex flex-wrap items-center gap-2 text-sm font-semibold">
              {t('od.pendents_title')}
              {pendents.length > 0 && (
                <span className="rounded-full bg-aviso-fondo px-2 py-0.5 text-xs font-medium text-aviso">{pendents.length}</span>
              )}
            </h3>
            {/* Dos badges en la misma fila, uno de la entidad y otro del equipo: sin esta frase,
                «acceptada» se lee como «ya está hecho» y no cuenta ningún kilo. */}
            {pendents.length > 0 && <p className="text-xs text-muted-foreground">{t('od.acc_vs_apr')}</p>}
            {respuestas.length === 0
              ? <p className="text-sm text-muted-foreground">{t('od.resp_none')}</p>
              : pendents.length === 0 && <p className="text-sm text-muted-foreground">{t('od.pendents_none')}</p>}
            {pendents.map((r) => (
              <FilaResposta key={r.id} r={r} oferta={exc} mods={mods} faltan={faltan} potAprovar={potAprovar}
                ofertaOberta={ofertaOberta} onAssigna={preparaAssignacio} onFet={() => void trasAprovacio()} />
            ))}
            {senseResposta.length > 0 && (
              <details data-testid="od-sense-resposta" className="rounded-lg border px-3 py-2">
                <summary className="cursor-pointer text-sm text-muted-foreground">
                  {t('od.sense_resposta', { n: senseResposta.length })}
                </summary>
                <div className="mt-2 space-y-2">
                  {senseResposta.map((r) => (
                    <FilaResposta key={r.id} r={r} oferta={exc} mods={mods} faltan={faltan} potAprovar={potAprovar}
                      ofertaOberta={ofertaOberta} onAssigna={preparaAssignacio} onFet={() => void trasAprovacio()} />
                  ))}
                </div>
              </details>
            )}
            {resoltes.length > 0 && (
              <details data-testid="od-respostes-resoltes" className="rounded-lg border px-3 py-2">
                <summary className="cursor-pointer text-sm text-muted-foreground">
                  {t('od.resoltes', { n: resoltes.length })}
                </summary>
                <div className="mt-2 space-y-2">
                  {resoltes.map((r) => (
                    <FilaResposta key={r.id} r={r} oferta={exc} mods={mods} faltan={faltan} potAprovar={potAprovar}
                      ofertaOberta={ofertaOberta} onAssigna={preparaAssignacio} onFet={() => void trasAprovacio()} />
                  ))}
                </div>
              </details>
            )}
          </section>

          <section id="od-canalitzacions" className="scroll-mt-20 space-y-3" data-testid="od-canalitzacions">
            <h3 className="text-sm font-semibold">{t('od.channelings')}</h3>
            {canalizaciones.length === 0 && <p className="text-sm text-muted-foreground">{t('od.none_yet')}</p>}
            {canalizaciones.map((c) => {
              const difiere = c.kg_reales != null && Number(c.kg_reales) !== Number(c.kg_confirmados)
              // Una anulada se queda a la vista, tachada y con su motivo, pero no suma (arriba).
              const anulada = c.estado === 'anulada'
              // `canalizaciones` se lee con `*`: las fechas de la recogida ya vienen en la fila.
              const fila = c as Canalizacion & DatesValidacio
              // Los albaranes de cada recogida (su salida y su REC, o el REC heredado de la oferta
              // si es del modelo viejo) viven DENTRO del botón «Albarans» (30-11-2026): ya no hay
              // un enlace suelto por documento en la fila.
              const sortida = albaraDe(c.id)
              const rec = esVendaOMaquila(c.valorizacion) ? null : recDeCanal(c.id)
              // Venta o maquila sin albarán: la recogida validada es el cierre, sin documento.
              const senseAlbara = esVendaOMaquila(c.valorizacion) && !sortida
              const validada = Boolean(fila.recollida_validada_at) || c.estado === 'conciliada'
              const perValidar = !validada && estatValidacio(fila) === 'pendent_validacio'
              // «Registrar la recollida»: viva y sin validar. Una espigolada de hoy se registra como
              // cualquier donación (fase 3); solo un lote HEREDADO de una jornada (`espigolada_id`)
              // no, porque sus salidas se emitieron desde la ficha del albarán (deuda 192).
              const potRegistrar = !anulada && !validada && !exc.espigolada_id
              // Sin validar pero con algún albarán ya numerado (modelo heredado o lote de una
              // jornada): también se llega a él por «Albarans», en un diálogo solo con la lista.
              const ambNumero = [sortida, rec].some((a) => a?.numero_completo)
              return (
                <div key={c.id} data-testid="od-canalitzacio"
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b pb-2 text-sm">
                  <span className={`font-medium ${anulada ? 'text-muted-foreground' : ''}`}>{nombrePorId(c.entidad_id)}</span>
                  <span className={anulada ? 'text-muted-foreground line-through' : ''}>{kgCa(Number(c.kg_confirmados ?? 0))} kg</span>
                  {anulada && (
                    <span className="rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">{t('asg.anulada')}</span>
                  )}
                  {anulada && c.motiu_anulacio && (
                    <span className="min-w-0 break-words text-xs text-muted-foreground">{c.motiu_anulacio}</span>
                  )}
                  {!anulada && c.data_hora_recollida && (
                    <span className="text-xs text-muted-foreground">{t('appr.recollida')}: {fechaCorta(c.data_hora_recollida)}</span>
                  )}
                  {/* El estado de la recogida, en palabras: lo que antes contaban los dos albaranes. */}
                  {!anulada && (
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${validada ? 'bg-exito-fondo text-exito' : perValidar ? 'bg-aviso-fondo text-aviso' : 'bg-muted text-muted-foreground'}`}
                      data-testid="od-estat-recollida">
                      {t(validada ? 'od.rc_validada' : perValidar ? 'od.rc_per_validar' : 'od.rc_pendent')}
                    </span>
                  )}
                  {!anulada && <PreuAcordat c={fila} />}
                  {/* Quién registró la recogida: la entidad desde su panel (nivel 2) o el equipo
                      en su nombre (nivel 1). 20270610100100. */}
                  {!anulada && fila.recollida_registrada_at && c.recollida_origen && (
                    <span className="text-xs text-muted-foreground" data-testid="od-origen-recollida">
                      {t(`rrec.origen_${c.recollida_origen}`)}
                    </span>
                  )}
                  {/* Los kilos reales ya no se teclean aquí: los fija la recogida (registrada y
                      validada) y la base protege la columna. Se enseñan, nada más. */}
                  {c.kg_reales != null && (
                    <span className={difiere ? 'text-aviso' : 'text-muted-foreground'}>
                      {t('od.reals')} {kgCa(Number(c.kg_reales))} kg
                    </span>
                  )}
                  {difiere && <span className="text-xs text-aviso">{t('od.differs')}</span>}
                  {/* D2: el valor por kilo con su fuente, su mes y si es provisional. Solo las
                      donaciones (las ventas y maquilas no van al certificado). */}
                  {c.valorizacion === 'donacio' && <ValorCanalitzacio c={c} />}
                  {!sortida && !anulada && !senseAlbara && (
                    <span className="text-xs text-muted-foreground">{t('od.albara_pending')}</span>
                  )}
                  {/* Venta o maquila (fase 3): no hay albarán de Redestina. Lo que se enseña es el
                      registro —kilos, cajas y precio— y los documentos propios que se adjunten. */}
                  {senseAlbara && !anulada && (
                    <span className="text-xs text-muted-foreground" data-testid="od-registre-venda">
                      {validada
                        ? t('od.venda_tancada', {
                          kg: fmtKg(c.kg_conciliados ?? c.kg_reales ?? c.kg_confirmados),
                          caixes: c.caixes_entregades != null ? String(c.caixes_entregades) : '—',
                          preu: c.preu_acordat_kg != null ? fmtPreu(c.preu_acordat_kg) : '—',
                        })
                        : t('od.venda_sense_albara')}
                    </span>
                  )}
                  {!anulada && (
                    <div className="ml-auto flex flex-wrap items-center gap-1">
                      {potRegistrar && (
                        <BotoAmbMotiu size="sm" className="h-11 whitespace-normal md:h-8"
                          variant={perValidar ? 'default' : 'outline'}
                          disabled={!potAprovar}
                          motiu={potAprovar ? undefined : t('recol.need_admin')}
                          onClick={() => setRegistrant({ id: c.id, entitat: nombrePorId(c.entidad_id) })}>
                          {t(perValidar ? 'rrec.as_btn_validar' : 'od.b_registrar_recollida')}
                        </BotoAmbMotiu>
                      )}
                      {/* «Albarans»: validada, el diálogo de la recogida (ficha + ENT y REC con
                          Veure, Descarrega, Comparteix y Edita); sin validar pero con número,
                          solo la lista. */}
                      {!senseAlbara && (validada || ambNumero) && (
                        <Button size="sm" variant="outline" className="h-11 whitespace-normal md:h-8"
                          data-testid="od-albarans"
                          onClick={() => (validada
                            ? setRegistrant({ id: c.id, entitat: nombrePorId(c.entidad_id) })
                            : setAlbaransDe({ id: c.id, entitat: nombrePorId(c.entidad_id) }))}>
                          {t('od.b_albarans_recollida')}
                        </Button>
                      )}
                      {senseAlbara && (
                        <Button size="sm" variant="outline" className="h-11 whitespace-normal md:h-8"
                          onClick={() => setDocsDe({ id: c.id, entitat: nombrePorId(c.entidad_id) })}>
                          {t('dcan.b_obre')}
                        </Button>
                      )}
                      <AccionsAssignacio
                        c={fila}
                        estatsAlbarans={albarans
                          .filter((a) => a.canalizacion_id === c.id && (a.tipo === 'ENT' || a.tipo === 'OPE'))
                          .map((a) => a.estado)}
                        kgMaxim={exc.kg_total}
                        potAprovar={potAprovar}
                        idPrefix={`od-asg-${c.id}`}
                        onFet={() => void trasAprovacio()}
                      />
                    </div>
                  )}
                </div>
              )
            })}
          </section>
        </CardContent>
      </Card>

      {/* Los dos mensajes que se copian (23-11-2026): la oferta para compartir y RECOLLIDA
          CONFIRMADA con el enlace para registrar los kg. Plegados: son de consulta. */}
      {missatges.length > 0 && (
        <Card>
          <CardContent className="pt-6">
            <details data-testid="od-missatges">
              <summary className="cursor-pointer font-titulos text-base font-semibold">
                {t('msg.titol_oferta', { n: missatges.length })}
              </summary>
              <p className="mt-1 text-xs text-muted-foreground">{t('msg.ajuda')}</p>
              <div className="mt-3">
                <MissatgesDelPunt missatges={missatges} senseTitol />
              </div>
            </details>
          </CardContent>
        </Card>
      )}

      {/* Las fotos del producto (20270404100000). El equipo las puede cambiar: en el modelo
          asistido es a menudo quien las recibe por WhatsApp y las sube. */}
      {exc.productor_id && (
        <Card>
          <CardHeader><CardTitle className="text-base">{t('foto.title')}</CardTitle></CardHeader>
          <CardContent>
            <SelectorFotos
              productorId={exc.productor_id}
              rutes={exc.fotos ?? []}
              onChange={async (rutes) => {
                const r = await fixaFotos(exc.id, rutes)
                if (!r.ok) { toast.error(textError(t, r.error)); return false }
                setExc((e) => (e ? { ...e, fotos: rutes } : e))
                return true
              }}
            />
          </CardContent>
        </Card>
      )}

      {/* Todo lo de la oferta en lectura, su texto, «Copia» y «Comparteix» (fase C del punto
          3, fila 3.7.2). «Edita l'oferta» abre el mismo formulario del alta en modo editar. */}
      <FitxaOferta oferta={exc} ambCost vencida={vencida}
        onEdita={editable ? () => setEditant(true) : undefined}
        grup={grup ? { n: grup.ofertes.length, text: grup.text } : null} />

      {/* Multiproducto (fase 6a): las hermanas, el mensaje único y su envío a entidades (un
          mensaje por entidad). Cada oferta sigue teniendo su propio ranking aquí debajo. */}
      {grup && (
        <DisponibilitatMultiproducte grup={grup} actual={exc.id} panell="equip"
          accions={
            // Asignación conjunta del grupo (nivel 1, `assignar_directe_multiple`): exige `pot_aprovar()`.
            potAprovar && exc.disponibilitat_id ? (
              <>
                <Button size="sm" variant="outline" data-testid="od-assigna-grup" onClick={() => setAssignaGrup(true)}>
                  {t('smp.asg_titol')}
                </Button>
                <DialegAssignacioMultiproducte disponibilitatId={exc.disponibilitat_id} abert={assignaGrup}
                  onTanca={() => setAssignaGrup(false)}
                  onFet={() => { setAssignaGrup(false); void trasAprovacio() }} />
              </>
            ) : null
          }>
          <EnviamentDisponibilitat grup={grup} onEnviat={() => void recargarRespuestas()} />
        </DisponibilitatMultiproducte>
      )}

      {/* Las entidades priorizadas, plegadas por defecto (mismo patrón que los mensajes): con la
          asignación arriba, el ranking es una consulta, no el primer paso. */}
      <Card>
        <CardContent className="pt-6">
          <details data-testid="od-ranking">
            <summary className="cursor-pointer font-titulos text-base font-semibold">{t('od.prioritized')}</summary>
            <div className="mt-3 space-y-2">
          {cargandoRanking && <p className="text-sm text-muted-foreground">{t('od.calculating')}</p>}
          {/* El texto de `priorizarEntidades` va en castellano escrito a mano o crudo del
              servidor: la pantalla dice lo suyo, traducido. */}
          {rankingError && <p className="text-sm text-destructive">{t('od.rank_error')}</p>}
          {/* Coberta, cancel·lada, no col·locada o sense publicar: la base ya no acepta interés
              (`manifestar_interes` solo admite `publicada`/`parcial`), así que enviarla
              pedía a una entidad algo que después no podría hacer. */}
          {!cargandoRanking && !rankingError && !ofertaOberta && (
            <p className="text-sm text-muted-foreground">{t('od.send_closed')}</p>
          )}
          {!cargandoRanking && !rankingError && tipusDelRanking.length > 1 && (
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="od-filtre-tipus" className="text-sm text-muted-foreground">{t('od.f_type')}</label>
              <Desplegable id="od-filtre-tipus" mida="sm" className="w-auto"
                value={filtreTipus}
                onChange={(v) => { setFiltreTipus(v); setMostrats(PAS_RANKING) }}
                buit={t('od.f_type_all', { n: ranking.length })}
                opcions={tipusDelRanking.map((tp) => ({ valor: tp, text: t(`org.tr_${tp}`) }))} />
            </div>
          )}
          {!cargandoRanking && !rankingError && ranking.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              {comarquesDelRanking.length > 1 && (
                <>
                  <label htmlFor="od-filtre-zona" className="text-sm text-muted-foreground">{t('fl.d_comarca')}</label>
                  <Desplegable id="od-filtre-zona" mida="sm" className="w-auto"
                    value={filtreComarca}
                    onChange={(v) => { setFiltreComarca(v); setMostrats(PAS_RANKING) }}
                    buit={t('fl.tots')}
                    opcions={comarquesDelRanking.map((c) => ({ valor: c, text: c }))} />
                </>
              )}
              <label htmlFor="od-filtre-recepcio" className="text-sm text-muted-foreground">{t('od.f_recepcio')}</label>
              <Desplegable id="od-filtre-recepcio" mida="sm" className="w-auto"
                value={filtreRecepcio}
                onChange={(v) => { setFiltreRecepcio(v as FranjaRecepcio); setMostrats(PAS_RANKING) }}
                buit={t('fl.tots')}
                opcions={FRANGES_RECEPCIO.map((f) => ({ valor: f, text: t(`od.fr_${f}`) }))} />
              {activitatsDelRanking.length > 0 && (
                <>
                  <label htmlFor="od-filtre-activitat" className="text-sm text-muted-foreground">{t('org.f_activitat_curt')}</label>
                  <Desplegable id="od-filtre-activitat" mida="sm" className="w-auto"
                    value={filtreActivitat}
                    onChange={(v) => { setFiltreActivitat(v); setMostrats(PAS_RANKING) }}
                    buit={t('fl.tots')}
                    opcions={activitatsDelRanking.map((a) => ({ valor: a, text: nomsActivitat[a] ?? a }))} />
                </>
              )}
              {modalitatsDelRanking.length > 1 && (
                <>
                  <label htmlFor="od-filtre-modalitat" className="text-sm text-muted-foreground">{t('fl.d_modalitat')}</label>
                  <Desplegable id="od-filtre-modalitat" mida="sm" className="w-auto"
                    value={filtreModalitat}
                    onChange={(v) => { setFiltreModalitat(v); setMostrats(PAS_RANKING) }}
                    buit={t('fl.tots')}
                    opcions={modalitatsDelRanking.map((m) => ({ valor: m, text: t(`od.mod_${m}`) }))} />
                </>
              )}
              {ambKgHabituals && (
                <>
                  <label htmlFor="od-filtre-kg" className="text-sm text-muted-foreground">{t('od.f_kg_habituals')}</label>
                  <Desplegable id="od-filtre-kg" mida="sm" className="w-auto"
                    value={filtreKg}
                    onChange={(v) => { setFiltreKg(v as FranjaKg); setMostrats(PAS_RANKING) }}
                    buit={t('fl.tots')}
                    opcions={FRANGES_KG.map((f) => ({ valor: f, text: t(`od.kh_${f}`) }))} />
                </>
              )}
            </div>
          )}
          {!cargandoRanking && !rankingError && ambCapacitat && kgOferta > 0 && (
            <FilaCasella checked={nomesCapacitat} onChange={(v) => { setNomesCapacitat(v); setMostrats(PAS_RANKING) }}>
              {t('od.f_capacitat', { kg: kgOferta })}
            </FilaCasella>
          )}
          {!cargandoRanking && !rankingError && ambInteresProducte && (
            <FilaCasella checked={nomesProducte} onChange={(v) => { setNomesProducte(v); setMostrats(PAS_RANKING) }}>
              {t('od.f_producte')}
            </FilaCasella>
          )}
          {!cargandoRanking && !rankingError && rankingFiltrat.slice(0, mostrats).map((ent) => {
            const puedeTest = !testMode || ent.es_test
            // Si no es usuari de prova, se muestra el motivo visible (antes solo en el title).
            const motivos = puedeTest ? ent.motivos : [...ent.motivos, t('od.not_test')]
            // El enlace al Mercat, solo a quien puede entrar; sin cuenta, el texto pide que
            // responda al mensaje. Sin saberlo todavía (cargando), sin enlace.
            const compte = comptes[ent.id]
            const senseCompte = compte?.teCompte === false
            const textIndividual = exc.texto_oferta
              ? textOfertaPerCopiar(exc.texto_oferta,
                compte?.teCompte === true ? enllacInteresOferta(window.location.origin, exc.id) : null)
              : ''
            return (
              <div key={ent.id} data-testid="od-ranking-fila"
                data-compte={compte === undefined ? 'pendent' : String(compte.teCompte)}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-lg border p-2.5 ${ent.pendiente ? 'bg-aviso-fondo opacity-80' : ''}`}>
                <div className="flex items-center gap-3">
                  <span className="w-6 text-center text-lg font-bold text-primary">{ent.puntuacion}</span>
                  <div>
                    <div className="font-medium">{ent.nombre}{ent.poblacion ? ` · ${ent.poblacion}` : ''}</div>
                    <div className="text-xs text-muted-foreground">{motivos.join(' · ') || t('od.no_match_ent')}</div>
                    <div className="text-xs text-muted-foreground">
                      {ent.ultima_recepcio ? t('od.ultima_recepcio', { data: dataCurta(ent.ultima_recepcio) }) : t('od.mai_rebut')}
                    </div>
                    {/* Canal recomendado y por qué: que se vea antes de pulsar, no después. */}
                    <div className="text-xs">
                      <span className={`font-medium ${canalClases(ent.canal)}`}>{t(`od.canal_${ent.canal}`)}</span>
                      <span className="text-muted-foreground"> · {t(`od.canal_why_${ent.motiu_canal}`)}</span>
                      {/* Una preferencia que se ignora en silencio es peor que no tenerla. */}
                      {ent.preferencia_respectada === false && (
                        <span className="text-aviso"> · {t('od.canal_pref_no', { canal: t(`od.canal_${ent.canal_preferit}`) })}</span>
                      )}
                    </div>
                    {/* El servidor ya dice a quién le falta el papel para poder recibir
                        ESTA oferta, y hasta hoy la pantalla lo tiraba: se enviaba igual y
                        el rechazo (`42501 sense_conveni`) aparecía al aprobar, cuando ya
                        se había gastado el envío y la respuesta de la entidad.
                        Va en `aviso` y no en rojo: enviar no está prohibido —el convenio
                        puede firmarse entremedias— lo que falla es aprobar. */}
                    {ent.sense_conveni && (
                      <div className="mt-1 text-xs text-aviso">{t('od.sense_conveni')}</div>
                    )}
                    {senseCompte && (
                      <div className="mt-1 text-xs text-aviso" data-testid="od-sense-acces">{t('od.sense_acces')}</div>
                    )}
                  </div>
                </div>
                {/* `flex-wrap`: opt-in + tres botones piden ~309 px y a 375 px de pantalla la
                    fila solo tiene 291; sin partir, las acciones se salían de la tarjeta. */}
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Casella checked={ent.opt_in} onChange={() => void toggleOptIn(ent.id, ent.opt_in)} />
                    {t('od.optin')}
                  </label>
                  {/* Envío por el canal recomendado. Los otros dos fuerzan uno concreto.
                      Los tres se bloquean mientras esa fila tiene un envío en curso, y el
                      pulsado lo dice: el toast llega cuando contesta el servidor, y hasta
                      entonces la única señal de que se ha pulsado es esta. */}
                  <BotoAmbMotiu size="sm" disabled={enviant === ent.id || !ofertaOberta || !algunCanal(canals)}
                    motiu={!ofertaOberta ? t('od.send_closed') : !algunCanal(canals) ? t('canal.motiu_notificacions') : undefined}
                    onClick={() => void ambBloqueig(ent.id, () => enviarOferta(ent))}>
                    {enviant === ent.id ? t('od.sending') : t('od.send')}
                  </BotoAmbMotiu>
                  {whatsappActiu && canals.whatsapp && (
                    <Button size="sm" variant="outline" title={t('od.force_wa')} disabled={enviant === ent.id || !ofertaOberta}
                      onClick={() => void ambBloqueig(ent.id, () => enviarOfertaWhatsApp(ent))}>{t('od.whatsapp')}</Button>
                  )}
                  <BotoAmbMotiu size="sm" variant="outline" disabled={enviant === ent.id || !ofertaOberta || !!motiuEmail}
                    title={t('od.force_email')} motiu={motiuEmail ? t(motiuEmail) : undefined}
                    onClick={() => void ambBloqueig(ent.id, () => enviarOfertaEmail(ent))}>{t('od.email')}</BotoAmbMotiu>
                  <Button size="sm" variant="outline" title={t('od.force_panel')} disabled={enviant === ent.id || !ofertaOberta}
                    onClick={() => void ambBloqueig(ent.id, () => enviarOfertaPanell(ent))}>{t('od.panel')}</Button>
                  {/* Sin pasar por ningún canal: el texto se copia y se pega a mano, y la
                      entidad consta como destinataria (`canal = 'manual'`). */}
                  <BotoCopiar text={textIndividual} etiqueta={t('manual.copy_mark')}
                    className="whitespace-normal"
                    disabled={enviant === ent.id || !ofertaOberta}
                    onCopiat={() => void ambBloqueig(ent.id, () => marcaEnviadaAMa(ent))} />
                  {/* Sin cuenta: el flujo de «Dona-li accés» vive en su ficha (pestaña Contacte). */}
                  {senseCompte && compte?.org && (
                    <Button asChild size="sm" variant="outline" className="whitespace-normal">
                      <Link to={`/equip/entitats/${compte.org}?pestanya=contacte`} data-testid="od-dona-acces">
                        {t('acc.donar')}
                      </Link>
                    </Button>
                  )}
                </div>
              </div>
            )
          })}
          {!cargandoRanking && !rankingError && rankingFiltrat.length > mostrats && (
            <Button variant="ghost" size="sm" className="w-full"
              onClick={() => setMostrats((n) => n + PAS_RANKING)}>
              {t('od.more', { n: Math.min(PAS_RANKING, rankingFiltrat.length - mostrats), total: rankingFiltrat.length })}
            </Button>
          )}
            </div>
          </details>
        </CardContent>
      </Card>

      {/* El certificado de donación de ESTA oferta (05-11-2026): solo el super_admin, y solo
          si la oferta es de donación. La guarda de verdad está en las RPC. */}
      {ctx?.esSuperAdmin && exc.productor_id && mods.includes('donacio') && (
        <CertificatOferta excedenteId={exc.id} productorId={exc.productor_id} />
      )}

      {exc.estado === 'bloqueada' && (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-base">{t('od.recollida')}</CardTitle>
            {/* El albarán de recepción HEREDADO (uno por oferta, modelo anterior a la fase 3 de
                los puntos 4-6). Con un REC por recogida, cada uno va en su fila de arriba. */}
            {albaraRecHeretat && (
              <Button asChild variant="outline" size="sm">
                <Link to={`/equip/albarans/${albaraRecHeretat.id}`}>
                  {albaraRecHeretat.numero_completo ?? t('od.albara_rec')}
                </Link>
              </Button>
            )}
            {/* La fecha y los comentarios salían en blanco: ahora se toman de las entregas. */}
            <BotoCopiar etiqueta={t('od.copy_recollida')}
              text={textRecollidaGrup(canalizaciones, total, nombrePorId, lang, window.location.origin)} />
          </CardHeader>
        </Card>
      )}

      {/* Las dos salidas del camino. Eran dos botones rojos sueltos al final de la página,
          sin nada que dijera en qué se diferencian: las dos sacan la oferta del listado,
          pero una cuenta en las estadísticas como intento fallido y la otra no. */}
      {exc.estado !== 'no_colocada' && exc.estado !== 'cerrada' && exc.estado !== 'cancelada' && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('od.close_title')}</CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">{t('od.close_help')}</p>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Button variant="destructive" className="h-11 whitespace-normal md:h-8"
              onClick={() => setNoColocada(true)}>{t('od.mark_uncoll')}</Button>
            <Button variant="destructive" className="h-11 whitespace-normal md:h-8"
              onClick={() => void cancelarOferta()}>{t('od.cancel_offer')}</Button>
          </CardContent>
        </Card>
      )}

      {/* «Registrar la recollida» desde la fila (fase 3 de los puntos 4-6): el mismo diálogo que
          el ciclo guiado y la ficha del albarán. Al validar salen el ENT y su REC conciliados
          (o, en venta y maquila, la recogida conciliada sin albarán), y el diálogo los enseña. */}
      <DialegRegistraRecollida
        canalitzacio={registrant?.id ?? null}
        entitat={registrant ? (registrant.entitat || nomDeCanal(registrant.id)) : null}
        onTancar={() => { setRegistrant(null); if (accioUrl) tancaEnllac() }}
        onFet={() => { void recargar(); void refrescaComptadors() }}
      />

      <Dialog open={albaransDe !== null} onOpenChange={(o) => { if (!o) setAlbaransDe(null) }}>
        <DialogContent className="max-h-[88dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t('arec.title')}</DialogTitle>
            <DialogDescription>{albaransDe?.entitat ?? ''}</DialogDescription>
          </DialogHeader>
          {albaransDe && <AlbaransRecollida canalitzacio={albaransDe.id} excedentId={exc.id} />}
        </DialogContent>
      </Dialog>

      <Dialog open={docsDe !== null} onOpenChange={(o) => { if (!o) setDocsDe(null) }}>
        <DialogContent className="max-h-[88dvh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{t('dcan.title')}</DialogTitle>
            <DialogDescription>{t('dcan.desc', { entitat: docsDe?.entitat ?? '' })}</DialogDescription>
          </DialogHeader>
          {docsDe && <DocumentsCanalitzacio canalitzacio={docsDe.id} idPrefix={`od-doc-${docsDe.id}`} />}
        </DialogContent>
      </Dialog>

      <DialegMotiu
        obert={noColocada}
        onObert={setNoColocada}
        titol={t('od.mark_uncoll')}
        descripcio={t('od.uncoll_desc')}
        etiqueta={t('od.prompt_uncoll')}
        confirmar={t('od.mark_uncoll')}
        destructiu
        onConfirma={(m) => void marcarNoColocada(m)}
      />

      {espigolada && (
        <DialegEspigolada excedenteId={dialegEsp.valors.espigolada} onTanca={dialegEsp.tanca}
          onCanvi={() => { void recargar() }} ambObreOferta={false} />
      )}

      {dialeg}
    </div>
  )
}

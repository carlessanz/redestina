// El proceso de una oferta, contado desde donde está cada quien.
//
// POR QUÉ EXISTE. La aplicación ejecuta el ciclo completo de un lote —se publica, el equipo
// la reparte, se recoge, se confirma y se concilia— pero hasta ahora no lo NARRABA en
// ninguna pantalla: cada panel enseñaba un badge con el estado crudo (`bloqueada`,
// `acceptada`) y quien mira tenía que saberse el circuito de memoria para deducir si le
// tocaba hacer algo. Este módulo traduce los estados reales a cuatro frases —en qué etapa
// está, qué está pasando, qué toca ahora y quién lo hace— y a un índice para pintar los
// pasos.
//
// ES PURO Y DEVUELVE CLAVES i18n, NO TEXTOS. Mismo criterio que `documentsPanell.ts`: lo
// que se puede probar sin montar React vive fuera de los componentes, y la aplicación es
// bilingüe, así que un texto escrito aquí sería un texto que solo existe en un idioma.
//
// ⚠️ LAS CLAVES SE COMPONEN (`proc.${rol}_${etapa}_${parte}`), así que `cobertura.test.ts`
//    —que busca literales `t('...')`— NO las ve. La red es `tests/procesOferta.test.ts`,
//    que recorre todas las combinaciones y exige que existan en `ca` y en `es`. Sin esa
//    prueba, una etapa nueva sin traducir saldría en pantalla como `proc.p_loquesea_t`.

import type { EstadoAlbaran, EstadoExcedente, ConvenioEstado, EstatCierreDonante } from '../types'

// --- Vocabulario -----------------------------------------------------------------------

/** Las cinco etapas por las que pasa una oferta, en orden. */
export type EtapaOferta = 'publicada' | 'assignada' | 'recollida' | 'confirmada' | 'tancada'
/** Los dos finales que no son el final bueno. Ganan a cualquier etapa. */
export type SortidaOferta = 'sense_desti' | 'cancellada'
/**
 * El aviso que no es ni etapa ni salida: la oferta sigue viva pero se le ha pasado la
 * fecha. Solo lo ve el equipo, que es quien puede ampliarla o darla por no colocada.
 */
export type AvisOferta = 'vencuda'

/** Las seis etapas de un interés, desde que la entidad recibe la oferta. */
export type EtapaInteres =
  'oferta_rebuda' | 'interes_enviat' | 'assignada' | 'entrega' | 'confirmada' | 'tancada'
/** Los tres finales de un interés que no acaba en entrega. */
export type SortidaInteres = 'no_assignada' | 'retirada' | 'declinada'

/**
 * Los casos del cierre de un ejercicio: el estado solo no basta.
 *
 * `obert` son TRES —sin calcular, con bloqueos, limpio— y desde 2027-04 `tancat` son DOS:
 * con certificados pendientes de emitir y sin ellos. Lo segundo apareció al retirar la
 * factura como condición del certificado (decisión del cliente, 21-09-2026): antes,
 * cerrar el ejercicio era casi el final; ahora quedan N certificados por emitir y son dos
 * botones distintos.
 */
export type CasExercici =
  'obert_sense_calcul' | 'obert_bloquejats' | 'obert_net' | 'provisional'
  | 'tancat' | 'tancat_certs' | 'declarat'

/**
 * Cualquier punto de cualquiera de las máquinas de estados que este módulo y `seguentPas.ts`
 * saben contar. Es una unión cerrada a propósito: si mañana se añade un estado a una tabla,
 * el compilador obliga a decidir qué se cuenta de él en vez de dejar pasar una cadena.
 */
export type EtapaProces =
  | EtapaOferta | SortidaOferta | AvisOferta
  | EtapaInteres | SortidaInteres
  | EstadoAlbaran | ConvenioEstado | EstatCierreDonante | CasExercici

/** Quién mira. El receptor no elige: su lectura es siempre la del interés. */
export type RolMira = 'productor' | 'equip'

// --- La pieza que consumen las pantallas -----------------------------------------------

export interface PuntProces {
  etapa: EtapaProces
  /**
   * Posición dentro de su lista de etapas (0 = la primera). **-1 en las salidas**, que no
   * son un paso del camino sino una bifurcación fuera de él. `vencuda` SÍ conserva el
   * índice de la etapa que sustituye: la oferta sigue donde estaba, solo que tarde.
   */
  index: number
  variant: string | null
  /** Claves i18n, nunca textos: `titol` · `passa` (qué pasa) · `toca` · `qui`. */
  claus: { titol: string; passa: string; toca: string; qui: string }
  /** Lo que hay que interpolar. Sus nombres son exactamente los `{x}` de esos textos. */
  vars: Record<string, string | number>
  /** `true` = la acción es de quien mira. Es lo que decide el color del bloque. */
  emToca: boolean
  /** Ruta interna de la acción, si la hay. */
  enllac?: string
  /**
   * Una nota al margen del camino: no cambia la etapa ni lo que toca, solo dice algo que
   * hace falta saber de ESTE lote. Hoy la usa una sola cosa, el «producte al camp» (F3):
   * un lote sin cosechar recorre exactamente las mismas cinco etapas, así que inventarle
   * una etapa propia falsearía el indicador de progreso —y, en el panel del generador,
   * insinuaría que decide él si se organiza una jornada, que no la decide (§6ter)—.
   *
   * ⚠️ Va FUERA de `claus`: aquella es la cuarteta que `QueTocaAra` pinta siempre y cuyos
   *    marcadores `tests/procesOferta.test.ts` casa con `vars`. La nota no lleva ninguno.
   */
  notaClau?: string
  /** A dónde lleva la nota, si a algún sitio. Solo quien pueda abrirlo lo recibe. */
  notaEnllac?: string
}

export interface FetsOferta {
  estado: EstadoExcedente
  kgTotal: number
  kgCanalitzats: number
  /** Solo si quien mira puede saberlo (el equipo siempre; el productor por RPC). */
  nEnviades?: number
  nInteressades?: number
  nPerAprovar?: number
  albaraRec?: { estado: EstadoAlbaran; numero: string | null; diesEsperant: number | null } | null
  motiu?: string | null
  /** `disponible_hasta` pasada con kilos sin cubrir. */
  vencuda?: boolean
  /** Solo productor: hay un pendiente de confirmación suyo para el REC (de `pendents_meus`). */
  pendentDeMi?: boolean
  /** `excedentes.producte_al_camp` (F3): lo ofrecido todavía está sin cosechar. */
  producteAlCamp?: boolean
  /** `excedentes.espigolada_id`: la jornada HEREDADA de la que este lote forma parte, si forma. */
  espigoladaId?: string | null
  /** `excedentes.id`: hace falta para enlazar al formulario de destino de ESTA oferta. */
  id?: string
  /**
   * Kilos a los que falta decir qué pasó (`desti_excedent()`: total − asignado por Redestina
   * − destinos externos). Ausente = no se sabe, y se trata como «falta» (fase 1 de la
   * revisión del 08-10-2026): ante la duda, pedir el destino es más barato que darlo por hecho.
   */
  kgSenseDesti?: number
  /** `excedentes.desti_reclamat_at`: el job de vencidas ya le pidió el destino al productor. */
  destiReclamat?: boolean
  /**
   * Canalizaciones de esta oferta cuya recogida ha registrado el receptor y espera a que un
   * admin la valide (17-10-2026): todavía sin albaranes. Ausente = 0.
   */
  nRecollidesPerValidar?: number
  /**
   * Hay recogidas de Redestina y TODAS están conciliadas (fase 3 de los puntos 4-6). Hace falta
   * porque una venta o maquila ya no tiene albarán: cerrada sin REC no quiere decir «tancada amb
   * destí registrat a mà». Ausente = como antes.
   */
  recollidesConciliades?: boolean
}

export interface FetsInteres {
  estado: 'pendent' | 'acceptada' | 'rebutjada'
  /** `proposada` (20270610100000): el equipo propuso cambios y espera a la entidad. */
  aprovacio: 'pendent' | 'aprovada' | 'rebutjada' | 'proposada'
  kg?: number | null
  ofertaEstado: EstadoExcedente
  albaraEnt?: { estado: EstadoAlbaran; numero: string | null } | null
  motiu?: string | null
  /**
   * La entidad declaró una diferencia de kilos al registrar la recogida
   * (`canalizaciones.incidencia_recollida`, 17-10-2026). Con el albarán confirmado y sin
   * conciliar, la entrega no está «confirmada» a secas: está en revisión del equipo.
   */
  incidencia?: boolean
  /**
   * El registro de la recogida frente a la validación del equipo (17-10-2026):
   * `registrada` = la entidad ya ha declarado los kilos y espera a un admin (sin albaranes
   * todavía); `retornada` = un admin se lo ha devuelto y le toca volver a registrarlo.
   */
  recollida?: 'registrada' | 'retornada' | null
  /** Lo que declaró la entidad al registrar. */
  kgDeclarats?: number | null
  /** Por qué se lo devolvió el equipo. */
  motiuRetorn?: string | null
}

export const ETAPES_OFERTA: readonly EtapaOferta[] = [
  'publicada', 'assignada', 'recollida', 'confirmada', 'tancada',
] as const

export const ETAPES_INTERES: readonly EtapaInteres[] = [
  'oferta_rebuda', 'interes_enviat', 'assignada', 'entrega', 'confirmada', 'tancada',
] as const

/**
 * Las etiquetas cortas de cada paso, para el indicador de progreso.
 *
 * Son claves propias y no los títulos de `claus.titol` porque el título cambia con la
 * variante («Amb destí parcial», «Destí complet») y un indicador cuyas etiquetas se mueven
 * bajo los pies no se puede leer de un vistazo.
 */
export const PASSOS_OFERTA_CLAUS: readonly string[] =
  ETAPES_OFERTA.map((e) => `proc.pas_${e}`)
export const PASSOS_INTERES_CLAUS: readonly string[] =
  ETAPES_INTERES.map((e) => `proc.pasi_${e}`)

// --- La oferta -------------------------------------------------------------------------

/** Un REC anulado o rectificado no cuenta: la oferta vuelve a estar donde estaba. */
const REC_VIU: EstadoAlbaran[] = ['emitido', 'entregado', 'confirmado', 'conciliado']

function claus(prefix: string): PuntProces['claus'] {
  return { titol: `${prefix}_t`, passa: `${prefix}_passa`, toca: `${prefix}_toca`, qui: `${prefix}_qui` }
}

/**
 * Los motivos que escribe el JOB de vencidas no se enseñan: lo que dicen ya lo dice la frase
 * de la etapa («Ha passat la data límit…»), y el de antes del 11-10-2026 estaba en castellano
 * dentro de una pantalla en catalán («vencida sin cubrir»). Un motivo escrito por una persona
 * (cancelar, marcar como no colocada) sí se enseña.
 */
const MOTIUS_DEL_JOB = ['vencida sin cubrir', 'vencida sense destí registrat']
export function motiuVisible(motiu: string | null | undefined): string {
  const m = (motiu ?? '').trim()
  return MOTIUS_DEL_JOB.includes(m.toLowerCase()) ? '' : m
}

/**
 * En qué punto está una oferta y qué toca hacer con ella.
 *
 * El orden de las comprobaciones ES la regla de negocio: las salidas ganan a todo (una
 * oferta cancelada no está «en gestión» aunque tenga interesados), el albarán manda sobre
 * el estado del excedente (el papel es el que dice si ya se ha recogido) y el aviso de
 * vencida solo desplaza a las dos primeras etapas, porque a partir de la recogida la fecha
 * de disponibilidad ya no significa nada.
 */
export function puntOferta(fets: FetsOferta, rol: RolMira): PuntProces {
  const p = rol === 'productor' ? 'p' : 'e'
  const rec = fets.albaraRec && REC_VIU.includes(fets.albaraRec.estado) ? fets.albaraRec : null
  const num = rec?.numero ?? '—'
  const motiu = motiuVisible(fets.motiu)
  const falten = Math.max(0, fets.kgTotal - fets.kgCanalitzats)

  const fes = (
    etapa: EtapaProces,
    variant: string | null,
    index: number,
    vars: Record<string, string | number>,
    emToca: boolean,
    enllac?: string,
  ): PuntProces => ({
    etapa,
    index,
    variant,
    claus: claus(`proc.${p}_${variant ? `${etapa}_${variant}` : etapa}`),
    vars,
    emToca,
    enllac,
    ...nota(index),
  })

  /**
   * La nota del «producte al camp» (F3). NO es una etapa: un lote sin cosechar recorre las
   * cinco de siempre, y darle una propia movería el indicador de progreso de todas las
   * demás ofertas para contar algo que solo le pasa a esta.
   *
   * Dos casos y en este orden: un lote HEREDADO de una jornada (`espigolada_id`, ya no nace
   * ninguno desde la fase 3 del 25-11-2026) dice que su entrada es la de la jornada; si no,
   * que el producto está en el campo y quien lo recoja tendrá que ir a cosecharlo.
   *
   * Sin enlace: la pantalla de jornadas se retiró (fase 3) y `/equip/espigolades` redirige a
   * Ofertes. El generador nunca lo tuvo (no hay nada que él pueda decidir aquí).
   */
  function nota(index: number): { notaClau?: string; notaEnllac?: string } {
    // Cancelada o sin destino: la jornada ya no es la historia de este lote.
    if (index < 0) return {}
    // Vencida con kilos sin destino pero con canalizaciones en marcha (fase 1 de la revisión
    // del 08-10-2026): la etapa no cambia —la recogida sigue su curso—, pero hay que pedir qué
    // pasó con lo que sobra. Va primero porque es lo único que pide una acción.
    if (fets.destiReclamat && (fets.kgSenseDesti ?? 0) > 0 && fets.estado !== 'cerrada') {
      return {
        notaClau: `proc.${p}_nota_desti`,
        notaEnllac: rol === 'productor' && fets.id ? `/productor/ofertes/${fets.id}#desti` : undefined,
      }
    }
    if (fets.espigoladaId) {
      return {
        // Cerrada, la jornada ya pasó: la nota del generador va en pasado (28-09-2026).
        notaClau: p === 'p' && index >= 4 ? 'proc.p_nota_espigolada_fet' : `proc.${p}_nota_espigolada`,
      }
    }
    // Una vez recogido (index ≥ 2) la pregunta ya está contestada de hecho, así que
    // seguir diciendo «falta decidir si se organiza» sería falso.
    if (fets.producteAlCamp && index <= 1) return { notaClau: `proc.${p}_nota_camp` }
    return {}
  }

  // 1. Las salidas ganan a todo.
  if (fets.estado === 'cancelada') return fes('cancellada', null, -1, { motiu }, false)
  if (fets.estado === 'no_colocada') {
    // «Sense sortida» ya no es un final: falta decir qué pasó con el producto (revisión del
    // 08-10-2026, §2 y §3.4). Le toca al productor —el formulario está en el detalle de la
    // oferta— y al equipo, que lo ve en la cola «ofertes sense destí registrat». Con todo
    // registrado la oferta pasa a `cerrada`, así que aquí casi siempre falta algo.
    const falta = (fets.kgSenseDesti ?? 1) > 0
    return fes('sense_desti', null, -1, { motiu }, falta,
      rol === 'productor' && falta && fets.id ? `/productor/ofertes/${fets.id}#desti` : undefined)
  }

  // 1bis. Esperando a que el equipo la valide (05-10-2026). No es una etapa nueva: sigue
  // siendo el primer paso del camino —la oferta existe y nadie la ha pedido—, solo que
  // todavía no ha salido al Mercat. Una variante de `publicada`, como `gestio`, para no mover
  // el indicador de progreso de todas las demás ofertas.
  if (fets.estado === 'pendent_validacio') {
    return fes('publicada', 'validacio', 0, {}, rol === 'equip')
  }

  // 2. El papel manda sobre el estado del excedente… pero «Tancada» solo la dice una oferta
  //    `cerrada` (reunión del 30-11-2026). Con el REC conciliado y la oferta todavía abierta
  //    (kilos sin asignar o sin destino, o una recogida por validar), lo hecho está hecho y el
  //    camino sigue: la etapa es la del reparto, con una variante `_rec` que dice qué falta.
  const recConciliat = rec?.estado === 'conciliado'
  if (recConciliat && fets.estado === 'cerrada') {
    return fes('tancada', null, 4, { kg: fets.kgCanalitzats }, false,
      rol === 'productor' ? '/productor/documents' : undefined)
  }
  // Cerrada SIN recogida de Redestina: todos los kilos tienen un destino que se registró a
  // mano (venta externa, compostaje…). Variante propia porque decir «recollida» o enviar a
  // los albaranes sería falso.
  if (fets.estado === 'cerrada') {
    // Fase 3 de los puntos 4-6: una venta o maquila validada se concilia sin albarán y cierra
    // la oferta. Es una recogida de Redestina, no un destino registrado a mano.
    if (fets.recollidesConciliades) return fes('tancada', null, 4, { kg: fets.kgCanalitzats }, false)
    return fes('tancada', 'desti', 4, {}, false)
  }
  if (rec?.estado === 'confirmado') {
    return rol === 'productor'
      ? fes('confirmada', null, 3, {}, false)
      : fes('confirmada', null, 3, { num }, true, '/equip/albarans')
  }
  if (rec?.estado === 'entregado') {
    return rol === 'productor'
      ? fes('recollida', 'entregat', 2, { num }, fets.pendentDeMi === true, '/productor/documents')
      : fes('recollida', 'entregat', 2, { dies: rec.diesEsperant ?? 0 }, false)
  }
  if (rec?.estado === 'emitido') {
    return rol === 'productor'
      ? fes('recollida', 'emes', 2, { num }, false)
      : fes('recollida', 'emes', 2, { num }, true, '/equip/albarans')
  }

  // 2bis. Sin REC todavía, pero alguna entidad ya ha registrado la recogida (17-10-2026): los
  // albaranes salen cuando un admin lo valida. Es la etapa «recollida» —el producto ya ha
  // salido— con su variante, y al equipo le toca validarla.
  // Con el REC conciliado y la oferta abierta (un REC heredado que ya cerró la primera tanda)
  // una recogida nueva por validar también es lo que toca.
  const perValidar = fets.nRecollidesPerValidar ?? 0
  if ((!rec || recConciliat) && perValidar > 0) {
    return rol === 'productor'
      ? fes('recollida', 'validacio', 2, { n: perValidar }, false)
      : fes('recollida', 'validacio', 2, { n: perValidar }, true, '/equip/aprovacions#recollides')
  }

  // 3. Todavía en reparto: aquí sí importa que se haya pasado la fecha.
  if (rol === 'equip' && fets.vencuda === true) {
    const index = fets.estado === 'parcial' || fets.estado === 'bloqueada' ? 1 : 0
    return fes('vencuda', null, index, { n: falten }, true)
  }

  if (fets.estado === 'parcial' || fets.estado === 'bloqueada') {
    const variant = fets.estado === 'bloqueada' ? 'coberta' : 'parcial'
    // Las recogidas hechas ya están conciliadas, pero la oferta no se ha cerrado: se dice qué
    // falta (kilos sin asignar, o recogidas y destinos por registrar) en vez de «Tancada».
    if (recConciliat) {
      const senseDesti = Math.max(0, fets.kgSenseDesti ?? falten)
      if (variant === 'coberta') return fes('assignada', 'coberta_rec', 1, {}, rol === 'equip')
      return rol === 'productor'
        ? fes('assignada', 'parcial_rec', 1, { n: fets.kgCanalitzats, m: senseDesti }, false)
        : fes('assignada', 'parcial_rec', 1, { kg: fets.kgCanalitzats, total: fets.kgTotal, m: senseDesti }, true)
    }
    if (variant === 'coberta') {
      return rol === 'productor'
        ? fes('assignada', 'coberta', 1, {}, false)
        // Fase 3 de los puntos 4-6: los albaranes ya no se emiten a mano; lo que toca es
        // registrar la recogida desde la propia oferta (y validarla emite y concilia).
        : fes('assignada', 'coberta', 1, {}, true, fets.id ? `/equip/ofertes/${fets.id}` : '/equip/albarans')
    }
    return rol === 'productor'
      ? fes('assignada', 'parcial', 1, { n: fets.kgCanalitzats, m: falten }, false)
      : fes('assignada', 'parcial', 1, { kg: fets.kgCanalitzats, total: fets.kgTotal }, true)
  }

  // 4. Recién publicada, con o sin movimiento. Para el equipo «en gestión» empieza al
  // ENVIARLA, aunque todavía no haya contestado nadie; para el productor, solo cuando hay
  // alguien interesado (saber a cuántas entidades se ha escrito no le dice nada).
  const enGestio = rol === 'equip'
    ? (fets.nEnviades ?? 0) > 0 || (fets.nInteressades ?? 0) > 0
    : (fets.nInteressades ?? 0) > 0
  if (enGestio) {
    return rol === 'productor'
      ? fes('publicada', 'gestio', 0, { n: fets.nInteressades ?? 0 }, false)
      : fes('publicada', 'gestio', 0, {
        n: fets.nEnviades ?? 0, m: fets.nInteressades ?? 0, k: fets.nPerAprovar ?? 0,
      }, true, '/equip/aprovacions')
  }
  return fes('publicada', null, 0, {}, rol === 'equip')
}

// --- El interés de una entidad ---------------------------------------------------------

/**
 * En qué punto está el interés de una entidad. No recibe rol: esta lectura es la del
 * receptor, y el equipo ve la oferta entera con `puntOferta`.
 */
export function puntInteres(fets: FetsInteres): PuntProces {
  const ent = fets.albaraEnt ?? null
  const num = ent?.numero ?? '—'
  const motiu = fets.motiu ?? ''

  const fes = (
    etapa: EtapaProces,
    variant: string | null,
    index: number,
    vars: Record<string, string | number>,
    emToca: boolean,
    enllac?: string,
  ): PuntProces => ({
    etapa,
    index,
    variant,
    claus: claus(`proc.r_${variant ? `${etapa}_${variant}` : etapa}`),
    vars,
    emToca,
    enllac,
  })

  // Lo que dijo la entidad manda sobre lo demás: si dijo que no, esa es la historia.
  if (fets.estado === 'rebutjada') return fes('declinada', null, -1, {}, false)
  if (fets.aprovacio === 'rebutjada') return fes('no_assignada', null, -1, { motiu }, false)
  if (
    (fets.ofertaEstado === 'cancelada' || fets.ofertaEstado === 'no_colocada') &&
    fets.aprovacio !== 'aprovada'
  ) {
    return fes('retirada', null, -1, {}, false)
  }
  // La oferta ya no se reparte (cubierta, cerrada o convertida) y este interés nunca se
  // aprobó: sin esto salía «Per respondre» o «Interès enviat» PARA SIEMPRE, esperando una
  // decisión que ya nadie va a tomar. Es una salida, con su variante: se repartió sin ella.
  if (
    fets.ofertaEstado !== 'publicada' && fets.ofertaEstado !== 'parcial' &&
    fets.aprovacio !== 'aprovada'
  ) {
    return fes('retirada', 'coberta', -1, {}, false)
  }

  if (fets.estado === 'pendent') {
    return fes('oferta_rebuda', null, 0, {}, true, '/receptor/mercat')
  }
  if (fets.aprovacio === 'pendent') return fes('interes_enviat', null, 1, {}, false)
  // El equipo ha propuesto otros kilos, otra modalidad u otra hora (fase 5 de los puntos 4-6,
  // nivel 2): el interés sigue «en curso» —misma etapa, el indicador no se mueve—, pero ahora
  // le toca a la entidad aceptarlo o rechazarlo.
  if (fets.aprovacio === 'proposada') return fes('interes_enviat', 'proposta', 1, {}, true)

  // Aprobada: a partir de aquí lo cuenta el albarán de entrega.
  if (ent?.estado === 'conciliado') {
    return fes('tancada', null, 5, { kg: fets.kg ?? 0 }, false, '/receptor/historic')
  }
  // Con una diferencia declarada, el equipo la revisa antes de conciliar: no es lo mismo que
  // «confirmada, el equipo tancarà l'operació», y la entidad tiene que saber que la miran.
  if (ent?.estado === 'confirmado') {
    return fes('confirmada', fets.incidencia ? 'incidencia' : null, 4, {}, false)
  }
  // Registrada por la entidad y esperando a que un admin la valide (17-10-2026): los
  // albaranes todavía no existen. Gana al albarán entregado del circuito anterior, que ya no
  // le pide nada a la entidad.
  if (fets.recollida === 'registrada') {
    return fes('entrega', 'validacio', 3, { kg: fets.kgDeclarats ?? fets.kg ?? 0 }, false)
  }
  if (ent?.estado === 'entregado') {
    return fes('entrega', 'entregat', 3, { num }, true, '/receptor/documents')
  }
  if (ent?.estado === 'emitido') return fes('entrega', 'emes', 3, { num }, false)
  // El equipo le ha devuelto el registro: vuelve a «Assignada», le toca otra vez, y se dice por qué.
  if (fets.recollida === 'retornada') {
    return fes('assignada', 'retornada', 2, { kg: fets.kg ?? 0, motiu: fets.motiuRetorn ?? '' }, true)
  }
  // Desde el 17-10-2026 el receptor cierra la recogida: después de recoger registra los
  // kilos reales y el equipo los valida antes de generar los albaranes. Le toca a él.
  return fes('assignada', null, 2, { kg: fets.kg ?? 0 }, true)
}

// --- Etiqueta de estado y leyenda ------------------------------------------------------

/**
 * El badge de estado de una oferta.
 *
 * Sustituye a las dos copias idénticas que había: `estatEtiqueta` (panel del productor) y
 * `estadoLabel` (listado del equipo). Dos copias de un mapa de estados son dos sitios donde
 * un estado nuevo puede caer en el color equivocado.
 */
export function etiquetaEstatOferta(estado: EstadoExcedente): { key: string; clase: string } {
  switch (estado) {
    case 'pendent_validacio': return { key: 'off.st_validation', clase: 'bg-aviso-fondo text-aviso' }
    case 'publicada': return { key: 'off.st_published', clase: 'bg-secondary text-secondary-foreground' }
    case 'parcial': return { key: 'off.st_partial', clase: 'bg-aviso-fondo text-aviso' }
    case 'bloqueada': return { key: 'off.st_blocked', clase: 'bg-exito-fondo text-exito' }
    // Fase C del punto 3: el ESBORRANY de verdad. `borrador` es otra cosa (la oferta convertida
    // en espigolada mientras se cosecha) y desde entonces se dice así.
    case 'esborrany': return { key: 'off.st_esborrany', clase: 'bg-muted text-muted-foreground' }
    case 'borrador': return { key: 'off.st_draft', clase: 'bg-muted text-muted-foreground' }
    case 'cancelada': return { key: 'off.st_cancelled', clase: 'bg-error-fondo text-error' }
    case 'no_colocada': return { key: 'off.st_uncoll', clase: 'bg-muted text-muted-foreground' }
    case 'cerrada': return { key: 'off.st_closed', clase: 'bg-muted text-muted-foreground' }
    default: return { key: estado, clase: 'bg-muted text-muted-foreground' }
  }
}

export const ESTATS_OFERTA: readonly EstadoExcedente[] = [
  'esborrany', 'borrador', 'pendent_validacio', 'publicada', 'parcial', 'bloqueada', 'cerrada', 'no_colocada', 'cancelada',
] as const

/** Los siete estados con su badge y su explicación, para `LlegendaEstats`. */
export function llegendaOferta(): { key: string; clase: string; descKey: string }[] {
  return ESTATS_OFERTA.map((estado) => ({
    ...etiquetaEstatOferta(estado),
    descKey: `proc.llegenda_oferta_${estado}`,
  }))
}

// --- El «Com funciona» del tablero del equipo ------------------------------------------

export interface FaseEquip {
  /** Sufijo de las claves `fase.<clau>_t` y `fase.<clau>_d`. */
  clau: string
  /** A dónde se trabaja esa fase. Todas tienen que existir en `nav.ts`. */
  rutes: string[]
}

/**
 * Las seis fases del servicio, en el mismo orden en que el menú del equipo las lista.
 *
 * Están aquí y no en el componente del tablero porque la prueba comprueba que cada ruta
 * exista de verdad en `nav.ts`: un «Com funciona» que enlaza a una sección retirada es
 * peor que no tener enlace.
 */
export const FASES_EQUIP: readonly FaseEquip[] = [
  { clau: 'conveni', rutes: ['/equip/convenis'] },
  { clau: 'entrada', rutes: ['/equip/ofertes'] },
  { clau: 'distribucio', rutes: ['/equip/ofertes'] },
  { clau: 'aprovacio', rutes: ['/equip/aprovacions'] },
  { clau: 'lliurament', rutes: ['/equip/albarans'] },
  { clau: 'tancament', rutes: ['/equip/productes', '/equip/tancament'] },
] as const

// --- El estado SIMPLE, para los paneles externos ---------------------------------------

/**
 * Los cuatro estados que ve el productor en sus listas, más las dos salidas.
 *
 * POR QUÉ EXISTE (revisión del 23-09-2026). El badge de las listas del productor pintaba el
 * estado crudo del excedente —«Publicada», «Parcial», «Coberta»—, que es vocabulario del
 * equipo, y además no sabía nada del albarán: una oferta ya recogida y conciliada seguía
 * diciendo «Coberta». Lo que el productor quiere saber es otra cosa y en otro orden:
 *
 *   buscant  → nadie la ha pedido todavía; el equipo le busca salida.
 *   gestio   → alguna entidad ha mostrado interés y el equipo lo está validando.
 *   sortida  → tiene destino (total o parcial): se coordina la recogida y sus papeles.
 *   finalitzada → recogida y conciliada.
 *
 * ⚠️ SE DERIVA DE `puntOferta()`, no del estado crudo: así la etapa del detalle, la frase
 *    de «què toca» y el badge de la lista no pueden contar dos historias distintas.
 * ⚠️ El equipo NO lo usa: su listado necesita el estado exacto para operar.
 */
export type EstatSimpleOferta =
  'validacio' | 'buscant' | 'gestio' | 'sortida' | 'finalitzada' | 'tancada_desti' | 'cancellada' | 'sense_sortida'

/** Los estados simples de un interés, tal como los ve la entidad receptora. */
export type EstatSimpleInteres =
  'per_respondre' | 'interes_enviat' | 'proposta' | 'assignada' | 'tancada' | 'no_disponible' | 'declinada'

/**
 * Los colores de los estados simples. Cuatro estados que se tienen que distinguir de un
 * vistazo, sin ningún color fuera de los tokens (§2bis), y con el código que pidió la
 * revisión del 23-09-2026 (🟡 esperando · 🟢 con destino · ⚪ cerrada · 🔴 no salió):
 *
 *   ámbar        → esperando destino (buscant / interès enviat)
 *   crema        → en gestión del equipo
 *   verde        → tiene destino / asignada
 *   contorno     → cerrada (el ⚪: sin relleno)
 *   rojo         → no salió (cancelada, sin destino, no disponible)
 *   coral        → te toca a ti (solo `per_respondre`)
 *
 * ⚠️ Aquí el ámbar NO significa «et toca a tu», al revés que en `QueTocaAra`: en un badge
 *    de estado lo pidió la Fundación para «esperando», y probado en pantalla el coral
 *    suave se confundía con el rojo de «Cancel·lada». Lo que es acción de quien mira va en
 *    coral, el acento de marca, y el bloque de «què toca» sigue siendo ámbar.
 */
const CLASSE_SIMPLE = {
  espera: 'bg-aviso-fondo text-aviso',
  gestio: 'bg-muted text-foreground',
  fet: 'bg-exito-fondo text-exito',
  tancat: 'border border-input bg-background text-muted-foreground',
  ko: 'bg-error-fondo text-error',
  toca: 'bg-coral-suave text-coral-texto',
} as const

export function estatSimpleOferta(punt: PuntProces): { estat: EstatSimpleOferta; key: string; clase: string } {
  const fes = (estat: EstatSimpleOferta, clase: string) => ({ estat, key: `est.o_${estat}`, clase })
  switch (punt.etapa) {
    case 'cancellada': return fes('cancellada', CLASSE_SIMPLE.ko)
    case 'sense_desti': return fes('sense_sortida', CLASSE_SIMPLE.ko)
    // «Producte recollit» si hubo recogida de Redestina; «Tancada amb destí» si todo se
    // registró a mano (fase 1 de la revisión del 08-10-2026).
    case 'tancada': return punt.variant === 'desti'
      ? fes('tancada_desti', CLASSE_SIMPLE.tancat)
      : fes('finalitzada', CLASSE_SIMPLE.tancat)
    case 'assignada':
    case 'recollida':
    case 'confirmada':
      return fes('sortida', CLASSE_SIMPLE.fet)
    case 'publicada':
      if (punt.variant === 'validacio') return fes('validacio', CLASSE_SIMPLE.espera)
      return punt.variant === 'gestio' ? fes('gestio', CLASSE_SIMPLE.gestio) : fes('buscant', CLASSE_SIMPLE.espera)
    // `vencuda` solo lo ve el equipo, pero si llegara aquí la oferta sigue sin destino.
    default: return fes('buscant', CLASSE_SIMPLE.espera)
  }
}

export function estatSimpleInteres(punt: PuntProces): { estat: EstatSimpleInteres; key: string; clase: string } {
  const fes = (estat: EstatSimpleInteres, clase: string) => ({ estat, key: `est.i_${estat}`, clase })
  switch (punt.etapa) {
    case 'oferta_rebuda': return fes('per_respondre', CLASSE_SIMPLE.toca)
    // Con una propuesta del equipo por responder, le toca a la entidad: en coral, como «Per respondre».
    case 'interes_enviat': return punt.variant === 'proposta'
      ? fes('proposta', CLASSE_SIMPLE.toca)
      : fes('interes_enviat', CLASSE_SIMPLE.espera)
    case 'assignada':
    case 'entrega':
    case 'confirmada':
      return fes('assignada', CLASSE_SIMPLE.fet)
    case 'tancada': return fes('tancada', CLASSE_SIMPLE.tancat)
    case 'declinada': return fes('declinada', CLASSE_SIMPLE.tancat)
    // `no_assignada` (el equipo no la aprobó) y `retirada` (la oferta dejó de existir, o se
    // repartió sin ella: variante `coberta`): para la entidad significan lo mismo — esta
    // oferta ya no la tendrá.
    default: return fes('no_disponible', CLASSE_SIMPLE.ko)
  }
}

export const ESTATS_SIMPLES_OFERTA: readonly EstatSimpleOferta[] =
  ['validacio', 'buscant', 'gestio', 'sortida', 'finalitzada', 'tancada_desti', 'cancellada', 'sense_sortida'] as const
export const ESTATS_SIMPLES_INTERES: readonly EstatSimpleInteres[] =
  ['per_respondre', 'interes_enviat', 'proposta', 'assignada', 'tancada', 'no_disponible', 'declinada'] as const

const CLASSE_PER_ESTAT_OFERTA: Record<EstatSimpleOferta, string> = {
  validacio: CLASSE_SIMPLE.espera, buscant: CLASSE_SIMPLE.espera, gestio: CLASSE_SIMPLE.gestio, sortida: CLASSE_SIMPLE.fet,
  finalitzada: CLASSE_SIMPLE.tancat, tancada_desti: CLASSE_SIMPLE.tancat, cancellada: CLASSE_SIMPLE.ko, sense_sortida: CLASSE_SIMPLE.ko,
}
const CLASSE_PER_ESTAT_INTERES: Record<EstatSimpleInteres, string> = {
  per_respondre: CLASSE_SIMPLE.toca, interes_enviat: CLASSE_SIMPLE.espera, proposta: CLASSE_SIMPLE.toca, assignada: CLASSE_SIMPLE.fet,
  tancada: CLASSE_SIMPLE.tancat, no_disponible: CLASSE_SIMPLE.ko, declinada: CLASSE_SIMPLE.tancat,
}

/** La leyenda de los estados simples del productor, para `LlegendaEstats`. */
export function llegendaSimpleOferta(): { key: string; clase: string; descKey: string }[] {
  return ESTATS_SIMPLES_OFERTA.map((e) => ({
    key: `est.o_${e}`, clase: CLASSE_PER_ESTAT_OFERTA[e], descKey: `est.o_${e}_d`,
  }))
}

/** La leyenda de los estados simples del receptor. */
export function llegendaSimpleInteres(): { key: string; clase: string; descKey: string }[] {
  return ESTATS_SIMPLES_INTERES.map((e) => ({
    key: `est.i_${e}`, clase: CLASSE_PER_ESTAT_INTERES[e], descKey: `est.i_${e}_d`,
  }))
}

/** ¿Esta oferta sigue pidiendo atención, o ya es historia? Decide en qué sección de Inici va. */
export function ofertaEnCurs(estat: EstatSimpleOferta): boolean {
  // «Sense sortida» sigue pidiendo atención desde la fase 1 de la revisión del 08-10-2026:
  // falta decir qué pasó con el producto, y cuando se dice la oferta pasa a «Tancada amb destí».
  return estat === 'buscant' || estat === 'gestio' || estat === 'sortida' || estat === 'sense_sortida'
}

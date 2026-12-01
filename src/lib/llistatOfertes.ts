// El listado de ofertas del equipo (`OffersList`): lo que se puede decidir sin red.
//
// POR QUÉ UN MÓDULO (19-11-2026, puntos 4-6, fase 1). El listado dejó de enseñar solo el
// estado crudo del excedente («Coberta», «Parcial») y cuenta en qué punto del PROCESO está
// cada oferta («Recollida per validar», «Esperant recollida»…). Ese cálculo cruza tres
// tablas por fila —canalizaciones, respuestas y el REC— y vive aquí, con prueba, en vez de
// dentro del componente. Lo mismo las pestañas (con su alias antiguo), la paginación del
// Històric y el texto del buscador que va al servidor.
//
// ⚠️ EL PUNTO LO DECIDE `puntOferta()` (`procesOferta.ts`), el mismo que la ficha de la
//    oferta: el listado y el detalle no pueden contar dos historias del mismo lote. Aquí
//    solo se reúnen los hechos y se elige una frase CORTA para la fila; la única etapa que
//    se precisa es «assignada», que el modelo no distingue por canalización (esperando la
//    recogida o devuelta al receptor).
//
// ⚠️ LAS CANALIZACIONES ANULADAS NO CUENTAN para nada: ni kilos ni recogidas. Hasta hoy el
//    listado las sumaba, y una oferta con una entrega anulada salía más canalizada de lo que
//    estaba.
//
// FILTROS UNIFICADOS (01-12-2026): aquí viven también las DEFINICIONES de los dos juegos de
// filtros (`DEF_OFERTES` para las pestañas vivas, en el navegador; `DEF_HISTORIC`, que va tal
// cual como `p_filtres` a `ofertes_historic_llistat`/`_facetes`), las columnas que ordenan y las
// de la exportación (`defExportOfertes`). La consulta PostgREST del Històric (con su buscador
// `.or()`, los límites de días y las opciones con tope de 1.000 filas) se retiró: ahora es la RPC
// (`lib/ofertesHistoricApi.ts`, migración 20270627100400).
//
// Puro y sin red: se prueba desde Vitest (`tests/llistatOfertes.test.ts`).

import type { EstadoAlbaran, EstadoExcedente, Excedente, TipusOperacio } from '../types'
import { MODALITATS_IDS, modalitatsOferta } from './modalitats'
import { etiquetaEstatOferta, puntOferta, type FetsOferta, type PuntProces } from './procesOferta'
import { estatValidacio } from './registreRecollida'
import { CATEGORIES_PRODUCTE } from './filtresMercat'
import { ordenaPerDisponibilitat } from './filtres'
import { clauTipusOperacio } from './sortides'
import type { DefinicioFiltres } from './filtresDef'
import type { ColOrdre, DirOrdre, Ordre } from './ordreTaula'
import type { DefExport } from './exportLlistat'

// --- Pestañas ----------------------------------------------------------------------------

export type PestanyaOfertes = 'validar' | 'actives' | 'esborranys' | 'historic'

/**
 * Las que siguen pidiendo algo. `no_colocada` está aquí y no en el Històric: todavía falta
 * decir qué pasó con el producto (revisión del 08-10-2026), y cuando se dice pasa a `cerrada`.
 * `borrador` es la oferta convertida en espigolada mientras se cosecha.
 */
export const ESTATS_ACTIUS: readonly EstadoExcedente[] = [
  'borrador', 'pendent_validacio', 'publicada', 'parcial', 'bloqueada', 'no_colocada',
] as const

/** Las terminadas: el archivo, que se pagina en el servidor. */
export const ESTATS_HISTORIC: readonly EstadoExcedente[] = ['cerrada', 'cancelada'] as const

/**
 * La pestaña de `?tab=`. `tancades` es el nombre de antes del 19-11-2026 (puede seguir en un
 * enlace guardado) y lleva al Històric. Lo desconocido o ausente, a Actives.
 */
export function llegeixPestanya(valor: string | null | undefined): PestanyaOfertes {
  switch (valor) {
    case 'validar':
    case 'esborranys':
    case 'historic':
      return valor
    case 'tancades':
      return 'historic'
    default:
      return 'actives'
  }
}

// --- Los hechos de cada oferta ----------------------------------------------------------

/** Las columnas de `canalizaciones` que hacen falta (el `select` vive en el componente). */
export interface CanalLlistat {
  excedente_id: string | null
  estado: string | null
  kg_confirmados: number | string | null
  recollida_registrada_at?: string | null
  recollida_validada_at?: string | null
  recollida_retornada_at?: string | null
}

export interface RespostaLlistat {
  excedente_id: string | null
  estado: string | null
  aprovacio: string | null
}

export interface RecLlistat {
  excedente_id: string | null
  estado: string
  numero_completo: string | null
  entregado_at: string | null
}

/** Lo que se sabe de una oferta para pintar su fila. */
export interface ResumOferta {
  kgCanalitzats: number
  /** Registradas por el receptor y esperando a un admin. */
  nPerValidar: number
  /** Con kilos asignados y sin registro de recogida todavía. */
  nEsperantRecollida: number
  /** Devueltas por el equipo al receptor para que las vuelva a registrar. */
  nRetornades: number
  nEnviades: number
  nInteressades: number
  nPerAprovar: number
  rec: RecLlistat | null
}

const RESUM_BUIT: ResumOferta = {
  kgCanalitzats: 0, nPerValidar: 0, nEsperantRecollida: 0, nRetornades: 0,
  nEnviades: 0, nInteressades: 0, nPerAprovar: 0, rec: null,
}

/** Una canalización anulada no existe a efectos del listado. */
export function canalViva(c: Pick<CanalLlistat, 'estado'>): boolean {
  return c.estado !== 'anulada'
}

/** Kilos canalizados por oferta, sin las anuladas. */
export function kgPerOferta(canals: readonly CanalLlistat[]): Record<string, number> {
  const acc: Record<string, number> = {}
  for (const c of canals) {
    if (!c.excedente_id || !canalViva(c)) continue
    acc[c.excedente_id] = (acc[c.excedente_id] ?? 0) + Number(c.kg_confirmados ?? 0)
  }
  return acc
}

/**
 * Los estados de un REC que cuentan: la misma regla que `puntOferta` (`REC_VIU`). Un
 * borrador todavía no dice nada —nace con la canalización— y uno anulado o rectificado ya no.
 */
export const ESTATS_REC_VIU: readonly EstadoAlbaran[] = ['emitido', 'entregado', 'confirmado', 'conciliado'] as const

/**
 * Reúne, por oferta, lo que hace falta para decir en qué punto está. Las tres listas pueden
 * traer filas de ofertas que no se van a pintar: no molestan.
 */
export function resumPerOferta(
  canals: readonly CanalLlistat[],
  respostes: readonly RespostaLlistat[],
  recs: readonly RecLlistat[],
): Record<string, ResumOferta> {
  const out: Record<string, ResumOferta> = {}
  const de = (id: string) => (out[id] ??= { ...RESUM_BUIT })

  for (const c of canals) {
    if (!c.excedente_id || !canalViva(c)) continue
    const r = de(c.excedente_id)
    r.kgCanalitzats += Number(c.kg_confirmados ?? 0)
    // Conciliada = la recogida ya se cerró por el circuito de albaranes, aunque no tenga
    // las fechas del registro (las de antes del 17-10-2026 no las tienen).
    if (c.estado === 'conciliada') continue
    const v = estatValidacio(c)
    if (v === 'pendent_validacio') r.nPerValidar++
    else if (v === 'retornada') r.nRetornades++
    else if (v === 'sense_registre') r.nEsperantRecollida++
  }
  for (const p of respostes) {
    if (!p.excedente_id) continue
    const r = de(p.excedente_id)
    r.nEnviades++
    if (p.estado === 'acceptada') {
      r.nInteressades++
      if (p.aprovacio === 'pendent') r.nPerAprovar++
    }
  }
  for (const a of recs) {
    if (!a.excedente_id || !(ESTATS_REC_VIU as readonly string[]).includes(a.estado)) continue
    // Con más de uno vivo (no debería), el más reciente en la lista: se queda el primero.
    const r = de(a.excedente_id)
    if (!r.rec) r.rec = a
  }
  return out
}

/** Las columnas de la oferta que mira el punto del proceso. */
export interface OfertaLlistat {
  id: string
  estado: EstadoExcedente
  kg_total: number | string | null
  disponible_hasta: string | null
  motivo_no_colocada: string | null
  producte_al_camp: boolean
  espigolada_id: string | null
  desti_reclamat_at?: string | null
}

/**
 * ¿Vencida sin resolver? Pasada la fecha de disponibilidad con kilos sin salida: la misma regla
 * que la ficha (`OfferDetail`). La usan el paso del proceso y el ORDEN del listado (fase 4:
 * las vencidas sin resolver, arriba de todo).
 */
export function vencudaSenseResoldre(
  o: Pick<OfertaLlistat, 'disponible_hasta' | 'kg_total'>, kgCanalitzats: number, ara: Date = new Date(),
): boolean {
  const falten = Math.max(0, Number(o.kg_total ?? 0) - kgCanalitzats)
  return o.disponible_hasta != null && new Date(o.disponible_hasta) < ara && falten > 0
}

/** Los hechos que `puntOferta` sabe leer, a partir de la fila y su resumen. */
export function fetsDeLlistat(o: OfertaLlistat, r: ResumOferta | undefined, ara: Date = new Date()): FetsOferta {
  const res = r ?? RESUM_BUIT
  const total = Number(o.kg_total ?? 0)
  const diesEsperant = res.rec?.entregado_at
    ? Math.floor((ara.getTime() - new Date(res.rec.entregado_at).getTime()) / 86_400_000)
    : null
  return {
    estado: o.estado,
    kgTotal: total,
    kgCanalitzats: res.kgCanalitzats,
    nEnviades: res.nEnviades,
    nInteressades: res.nInteressades,
    nPerAprovar: res.nPerAprovar,
    albaraRec: res.rec
      ? { estado: res.rec.estado as EstadoAlbaran, numero: res.rec.numero_completo, diesEsperant }
      : null,
    motiu: o.motivo_no_colocada,
    // La misma regla que la ficha (`OfferDetail`): pasada la fecha con kilos sin cubrir.
    vencuda: vencudaSenseResoldre(o, res.kgCanalitzats, ara),
    producteAlCamp: o.producte_al_camp,
    espigoladaId: o.espigolada_id,
    id: o.id,
    destiReclamat: Boolean(o.desti_reclamat_at),
    nRecollidesPerValidar: res.nPerValidar,
  }
}

// --- Qué enseña cada columna (20-11-2026; fase 4, 25-11-2026) -----------------------------
//
// El listado se lee de izquierda a derecha como una pregunta: ¿hasta cuándo está disponible
// (disponibilidad), quién la hizo (ofertante), qué es y cuánto había (producto y kilos
// ofrecidos), cuánto se ha colocado (barra), en qué estado está. La REFERENCIA (`E-…`) ya no
// se enseña (fase 4): vive en el detalle, y el buscador la sigue encontrando. Los receptores NO
// van en el listado: una oferta se reparte entre varios y eso se ve en su detalle, no aquí.

/** La productora tal y como la devuelve el embebido `productores(name, empresa)`. */
export interface OfertantLlistat {
  name: string | null
  empresa: string | null
}

/** El nombre que se ve: la empresa y, si no hay, la persona; «—» sin ninguna. */
export function nomOfertant(p: OfertantLlistat | null | undefined): string {
  return p?.empresa?.trim() || p?.name?.trim() || '—'
}

/** Los kilos de la barra: ofrecidos, con salida, pendientes y el porcentaje (0–100, entero). */
export interface KgOferta {
  total: number
  canalitzats: number
  falten: number
  pct: number
}

/**
 * Kilos ofrecidos frente a los que ya tienen salida (canalizaciones vivas: `kgPerOferta`).
 * Lo pendiente nunca es negativo y el porcentaje no pasa del 100 aunque se asigne de más.
 */
export function kgDeLaFila(total: number | string | null | undefined, canalitzats: number): KgOferta {
  const t = Number(total ?? 0)
  const c = Math.max(0, canalitzats)
  return {
    total: t,
    canalitzats: c,
    falten: Math.max(0, t - c),
    pct: t > 0 ? Math.min(100, Math.round((c / t) * 100)) : 0,
  }
}

// --- Tipus d'operació y modalidad prevista (fase 4, 25-11-2026) --------------------------

/**
 * El tipus d'operació de una fila. La columna generada `excedentes.tipus_operacio` lo da
 * (20270617100000); si falta (una lectura sin ella), se deduce igual que la base: espigolada si
 * se pidió o viene de una jornada heredada.
 */
export function tipusOperacioDe(o: {
  tipus_operacio?: string | null
  espigolada_demanada?: boolean | null
  espigolada_id?: string | null
}): TipusOperacio {
  if (o.tipus_operacio === 'espigolada' || o.tipus_operacio === 'excedent') return o.tipus_operacio
  return o.espigolada_demanada || o.espigolada_id ? 'espigolada' : 'excedent'
}

// --- La frase de la fila ----------------------------------------------------------------

/** La línea corta bajo el badge: una clave, lo que interpola y si le toca al equipo. */
export interface PasLlistat {
  clau: string
  vars: Record<string, string | number>
  /** `true` = la acción es del equipo: se pinta en `aviso` (§6ter, «lo que te toca»). */
  emToca: boolean
}

/**
 * Todas las claves que puede devolver `pasLlistat`. La prueba exige que existan en `ca` y en
 * `es`: el componente las pinta con `t(clau)` y `cobertura.test.ts` no las ve. Las que
 * cuentan llevan `n` y su singular `<clau>_1`, que `t()` elige sola cuando n = 1 (§7).
 */
export const CLAUS_PAS_LLISTAT: readonly string[] = [
  'off.pas_sense_enviar',
  'off.pas_esperant_interes',
  'off.pas_per_aprovar',
  'off.pas_busca_resta',
  'off.pas_esperant_recollida',
  'off.pas_recollida_retornada',
  'off.pas_per_conciliar',
  'proc.e_recollida_validacio_t',
  'proc.e_recollida_emes_t',
  'proc.e_recollida_entregat_t',
  'off.pas_falta_desti',
  'proc.e_vencuda_t',
  'proc.e_sense_desti_t',
] as const

/**
 * En qué punto del proceso está la oferta, en una frase corta para la fila.
 *
 * `null` cuando no hay nada que añadir al badge: la oferta en espigolada (lo cuenta su
 * propia etiqueta), la que espera validación (el badge ya dice «Per validar»), la coberta
 * sin nada pendiente que se sepa y las del Històric (el badge es el final).
 */
export function pasLlistat(punt: PuntProces, fets: FetsOferta, r: ResumOferta | undefined): PasLlistat | null {
  const res = r ?? RESUM_BUIT
  const fes = (clau: string, emToca: boolean, vars: Record<string, string | number> = {}): PasLlistat =>
    ({ clau, vars, emToca })

  if (fets.estado === 'borrador') return null

  // Entre el reparto y la recogida, el modelo solo sabe «assignada»: aquí se precisa con lo
  // que dice cada canalización. Primero lo que espera al receptor; si no, lo que queda.
  const enReparto = punt.etapa === 'assignada' || punt.etapa === 'publicada'
  if (enReparto && punt.variant !== 'validacio') {
    if (res.nRetornades > 0) return fes('off.pas_recollida_retornada', false)
    if (res.nEsperantRecollida > 0) {
      return fes('off.pas_esperant_recollida', false, { n: res.nEsperantRecollida })
    }
  }

  switch (punt.etapa) {
    case 'publicada':
      if (punt.variant === 'validacio') return null
      if (res.nPerAprovar > 0) return fes('off.pas_per_aprovar', true, { n: res.nPerAprovar })
      if (punt.variant === 'gestio') return fes('off.pas_esperant_interes', false)
      return fes('off.pas_sense_enviar', true)
    case 'assignada':
      if (res.nPerAprovar > 0) return fes('off.pas_per_aprovar', true, { n: res.nPerAprovar })
      if (punt.variant === 'parcial') return fes('off.pas_busca_resta', true)
      // Con las recogidas hechas ya conciliadas pero la oferta abierta (30-11-2026): falta
      // cerrarla —kilos sin destino o una recogida por registrar—, no «Tancada».
      if (punt.variant === 'parcial_rec' || punt.variant === 'coberta_rec') return fes('off.pas_falta_desti', true)
      return null
    case 'vencuda':
      return fes('proc.e_vencuda_t', true)
    case 'recollida':
      if (punt.variant === 'validacio') return fes('proc.e_recollida_validacio_t', true)
      if (punt.variant === 'emes') return fes('proc.e_recollida_emes_t', punt.emToca)
      return fes('proc.e_recollida_entregat_t', punt.emToca)
    case 'confirmada':
      return fes('off.pas_per_conciliar', punt.emToca)
    // «Tancada» solo sale de una oferta `cerrada` (`puntOferta`, 30-11-2026), y las del
    // Històric no llevan línea: el badge ya es el final.
    case 'tancada':
      return null
    case 'sense_desti':
      return fes('proc.e_sense_desti_t', punt.emToca)
    default:
      return null
  }
}

/** Atajo para la fila: los hechos, el punto y la frase en una llamada. */
export function pasDeLaFila(o: OfertaLlistat, r: ResumOferta | undefined, ara: Date = new Date()): PasLlistat | null {
  const fets = fetsDeLlistat(o, r, ara)
  return pasLlistat(puntOferta(fets, 'equip'), fets, r)
}

// --- El Històric: paginación y filtros en el servidor -----------------------------------

export const MIDA_PAGINA_HISTORIC = 25

/** El `range()` de PostgREST (inclusivo) de una página que empieza en 0. */
export function rangPagina(pagina: number, mida = MIDA_PAGINA_HISTORIC): { des: number; fins: number } {
  const p = Math.max(0, Math.floor(pagina))
  return { des: p * mida, fins: p * mida + mida - 1 }
}

/** Cuántas páginas hay (como mínimo una, aunque esté vacía). */
export function nombrePagines(total: number, mida = MIDA_PAGINA_HISTORIC): number {
  return Math.max(1, Math.ceil(Math.max(0, total) / mida))
}

/** «n–m de total»: lo que se ve en la página. Con 0 filas, `a = b = 0`. */
export function textPagina(pagina: number, nFiles: number, total: number, mida = MIDA_PAGINA_HISTORIC): { a: number; b: number; total: number } {
  if (nFiles <= 0) return { a: 0, b: 0, total }
  const a = rangPagina(pagina, mida).des + 1
  return { a, b: a + nFiles - 1, total }
}

// --- Filtros (filtros unificados, 01-12-2026) ---------------------------------------------
//
// Dos juegos: el de las pestañas vivas (Per validar · Actives · Esborranys), que se calcula en el
// navegador con `calculaFacetes` sobre las filas ya cargadas, y el del Històric, que va TAL CUAL a
// la base como `p_filtres` (las claves son las de `ofertes_historic_llistat`). Los dos se recuerdan
// con la clave de la barra de antes, así que lo guardado en la versión 1 (un valor por dimensión)
// se migra solo. La URL no los lleva (como antes): la pestaña y el orden sí.

type T = (clau: string, params?: Record<string, string | number>) => string

export const CLAU_FILTRES_OFERTES = 'equip-ofertes'
export const CLAU_FILTRES_HISTORIC = 'equip-ofertes-historic'

export const TIPUS_OPERACIO: readonly TipusOperacio[] = ['excedent', 'espigolada']

/** Los estados que salen en las pestañas vivas, en el orden del proceso. */
export const ESTATS_VIUS: readonly EstadoExcedente[] = ['esborrany', ...ESTATS_ACTIUS]

/** Las pestañas vivas (constante de módulo: `useFiltresMultiples` la compara por identidad). */
export const DEF_OFERTES: DefinicioFiltres = {
  dimensions: [
    // Multivalor: una oferta con dos modalidades cuenta en las dos.
    { clau: 'modalitat', tipus: 'tancada', valors: MODALITATS_IDS, ambNull: true },
    { clau: 'tipus_operacio', tipus: 'tancada', valors: TIPUS_OPERACIO },
    { clau: 'estat', tipus: 'tancada', valors: ESTATS_VIUS },
    { clau: 'provincia', tipus: 'oberta' },
    { clau: 'comarca', tipus: 'oberta' },
    { clau: 'municipi', tipus: 'oberta' },
    { clau: 'categoria', tipus: 'tancada', valors: CATEGORIES_PRODUCTE },
    { clau: 'producte', tipus: 'oberta' },
    { clau: 'productor', tipus: 'uuid' },
  ],
  // La fecha de DISPONIBILIDAD (fase 4); en la versión 1, `desDe`/`finsA` en la raíz.
  rangs: [{ clau: 'disponibilitat', desde: 'desde', hasta: 'hasta', v1: { desde: 'desDe', hasta: 'finsA', dins: 'arrel' } }],
}

/** El Històric: las claves de `ofertes_historic_llistat` (el rango por defecto = día de cierre). */
export const DEF_HISTORIC: DefinicioFiltres = {
  dimensions: [
    { clau: 'estat', tipus: 'tancada', valors: ESTATS_HISTORIC },
    { clau: 'modalitat', tipus: 'tancada', valors: MODALITATS_IDS, ambNull: true },
    { clau: 'tipus_operacio', tipus: 'tancada', valors: TIPUS_OPERACIO },
    { clau: 'comarca', tipus: 'oberta' },
    { clau: 'producte', tipus: 'oberta' },
    { clau: 'productor', tipus: 'uuid' },
  ],
}

/** Las secciones que se abren desplegadas. */
export const OBERTES_OFERTES: readonly string[] = ['modalitat', 'tipus_operacio', 'estat', 'comarca']

/** El nombre de cada dimensión (literales: los ve `tests/cobertura.test.ts`). */
export const ETIQUETA_DIM_OFERTES: Readonly<Record<string, string>> = {
  modalitat: 'fl.d_modalitat_prevista',
  tipus_operacio: 'fl.d_tipus_operacio',
  estat: 'fl.d_estat',
  provincia: 'fl.d_provincia',
  comarca: 'fl.d_comarca',
  municipi: 'fl.d_municipi',
  categoria: 'fl.d_categoria',
  producte: 'fl.d_producte',
  productor: 'fl.d_ofertant',
}

/**
 * El texto de una opción. `etiqueta` es el nombre que da la faceta (el ofertante, en el Històric)
 * o el que la pantalla sabe por las filas (en las pestañas vivas); sin él, el valor.
 */
export function textValorOferta(dim: string, v: string | null, t: T, etiqueta?: string | null): string {
  if (v === null) return t('pf.sense_valor')
  switch (dim) {
    case 'modalitat': return t(`od.mod_${v}`)
    case 'tipus_operacio': return t(clauTipusOperacio(v))
    case 'estat': return t(etiquetaEstatOferta(v as EstadoExcedente).key)
    case 'categoria': return t(v === 'altres' ? 'mk.f_other' : `pr.o_${v}`)
    default: return etiqueta || v
  }
}

/** En las listas cerradas sin «sense valor», la opción `null` no se puede marcar: no se ofrece. */
export function senseNulsTancats<O extends { valor: string | null }>(
  def: DefinicioFiltres, facetes: Partial<Record<string, readonly O[]>>,
): Record<string, O[]> {
  const out: Record<string, O[]> = {}
  for (const [dim, opcions] of Object.entries(facetes)) {
    const d = def.dimensions.find((x) => x.clau === dim)
    const ambNull = d ? (d.ambNull ?? d.tipus !== 'tancada') : true
    out[dim] = (opcions ?? []).filter((o) => ambNull || o.valor !== null)
  }
  return out
}

// --- La fila y el orden por columnas ------------------------------------------------------

/**
 * Una oferta del listado: la fila de `excedentes` con su ofertante (el embebido
 * `productores(name, empresa)`). Las del Històric traen además los kilos canalizados (sin las
 * anuladas) y la comarca efectiva (`zona`: la de la oferta o, si no, la del ofertante).
 */
export type FilaOfertaLlistat = Excedente & {
  productores?: OfertantLlistat | null
  kg_canalitzats?: number | string | null
  zona?: string | null
}

/** El estado en el orden del proceso (el mismo que la RPC del Històric para `estat_*`). */
export const ORDRE_ESTATS_OFERTA: readonly EstadoExcedente[] = [
  'esborrany', 'borrador', 'pendent_validacio', 'publicada', 'parcial', 'bloqueada', 'no_colocada', 'cerrada', 'cancelada',
]

/** El de siempre en las pestañas vivas: por disponibilidad, con las vencidas sin resolver arriba. */
export const ORDRE_PER_DEFECTE: Ordre = { col: 'disponibilitat', dir: 'asc' }
/** El del Històric: lo último que se cerró, arriba. */
export const ORDRE_HISTORIC_PER_DEFECTE: Ordre = { col: 'tancada', dir: 'desc' }
/** Los dos sentidos del desplegable viejo del Històric, por si llegan en un enlace (`?ordre_h=recent`). */
export const EQUIVALENCIES_ORDRE_HISTORIC: Readonly<Record<string, Ordre>> = {
  recent: { col: 'tancada', dir: 'desc' },
  antiga: { col: 'tancada', dir: 'asc' },
}

/** El ofertante para ordenar y exportar (null sin ninguno: va al final, no como «—»). */
export function ofertantDe(f: { productores?: OfertantLlistat | null }): string | null {
  const n = nomOfertant(f.productores)
  return n === '—' ? null : n
}

/** «Pera · Conference», o null. */
export function producteDe(f: { producto?: string | null; variedad?: string | null }): string | null {
  return [f.producto, f.variedad].map((x) => x?.trim()).filter(Boolean).join(' · ') || null
}

/** La fracción colocada (0-1, sin tope), o null sin kilos ofrecidos: lo mismo que ordena la RPC. */
export function progresDe(kgTotal: number | string | null | undefined, kgCanalitzats: number): number | null {
  const t = Number(kgTotal ?? 0)
  return t > 0 ? Math.max(0, kgCanalitzats) / t : null
}

/**
 * Las columnas que ordenan en las pestañas vivas (en el navegador). «Disponibilitat» conserva su
 * orden propio (`ordenaPerDisponibilitat`): en ascendente, las vencidas sin resolver encabezan la
 * lista; sin fecha, siempre al final.
 */
export function colsOfertes(o: {
  kgDe: (f: FilaOfertaLlistat) => number
  vencuda: (f: FilaOfertaLlistat) => boolean
}): ColOrdre<FilaOfertaLlistat>[] {
  return [
    {
      col: 'disponibilitat', tipus: 'data', primer: 'asc',
      ordena: (files, dir: DirOrdre) => ordenaPerDisponibilitat(files, () => true, { sentit: dir, vencuda: o.vencuda }),
    },
    { col: 'ofertant', tipus: 'text', valor: ofertantDe },
    { col: 'producte', tipus: 'text', valor: producteDe },
    { col: 'progres', tipus: 'nombre', valor: (f) => progresDe(f.kg_total, o.kgDe(f)) },
    { col: 'estat', tipus: 'nombre', primer: 'asc', valor: (f) => ORDRE_ESTATS_OFERTA.indexOf(f.estado) },
  ]
}

/** Las columnas del Històric: las ordena la base (`p_ordre = <col>_<dir>`). */
export const COLS_HISTORIC: readonly ColOrdre<FilaOfertaLlistat>[] = [
  { col: 'tancada', tipus: 'data' },
  { col: 'disponibilitat', tipus: 'data', primer: 'asc' },
  { col: 'ofertant', tipus: 'text' },
  { col: 'producte', tipus: 'text' },
  { col: 'progres', tipus: 'nombre' },
  { col: 'estat', tipus: 'nombre', primer: 'asc' },
]

/** El nombre de cada columna (literales). */
export const ETIQUETA_COL_OFERTES: Readonly<Record<string, string>> = {
  disponibilitat: 'off.c_disponibilitat',
  tancada: 'off.r_tancament',
  ofertant: 'off.c_ofertant',
  producte: 'off.c_product',
  progres: 'off.c_progress',
  estat: 'off.c_state',
}

// --- El Històric: la respuesta de la RPC ----------------------------------------------------

export interface HistoricLlistat {
  total: number
  /** Las cerradas y canceladas sin ningún filtro («Mostrant n de m»). */
  total_sense_filtres: number
  totals: { ofertes: number; kg_total: number; kg_canalitzats: number }
  files: FilaOfertaLlistat[]
}

const num = (v: unknown): number => {
  const n = Number(v)
  return Number.isFinite(n) ? n : 0
}

/** La respuesta de `ofertes_historic_llistat`, con valores por defecto si falta algo. */
export function llegeixHistoric(d: unknown): HistoricLlistat {
  const o = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>
  const tt = (o.totals && typeof o.totals === 'object' ? o.totals : {}) as Record<string, unknown>
  return {
    total: num(o.total),
    total_sense_filtres: num(o.total_sense_filtres),
    totals: { ofertes: num(tt.ofertes), kg_total: num(tt.kg_total), kg_canalitzats: num(tt.kg_canalitzats) },
    files: Array.isArray(o.files) ? (o.files as FilaOfertaLlistat[]) : [],
  }
}

/** Una opción de faceta de la RPC del Històric. */
export interface OpcioFacetaHistoric {
  valor: string | null
  etiqueta: string | null
  n: number
  kg?: number
}

/** La respuesta de `ofertes_historic_facetes`: por dimensión, sus opciones (lo demás se descarta). */
export function llegeixFacetesHistoric(d: unknown): Record<string, OpcioFacetaHistoric[]> {
  const o = (d && typeof d === 'object' ? d : {}) as Record<string, unknown>
  const out: Record<string, OpcioFacetaHistoric[]> = {}
  for (const dim of DEF_HISTORIC.dimensions.map((x) => x.clau)) {
    const llista = Array.isArray(o[dim]) ? (o[dim] as Record<string, unknown>[]) : []
    out[dim] = llista.map((x) => ({
      valor: typeof x.valor === 'string' ? x.valor : null,
      etiqueta: typeof x.etiqueta === 'string' ? x.etiqueta : null,
      n: num(x.n),
      ...(x.kg !== undefined ? { kg: num(x.kg) } : {}),
    }))
  }
  return out
}

// --- Exportar (Excel y PDF) -----------------------------------------------------------------

/** El título del fichero por pestaña (literales). */
const TITOL_EXPORT: Record<PestanyaOfertes, string> = {
  validar: 'off.exp_validar',
  actives: 'off.exp_actives',
  esborranys: 'off.exp_esborranys',
  historic: 'off.exp_historic',
}

/**
 * Las columnas del fichero: referencia (el listado es del equipo), producto, variedad, ofertante,
 * comarca, kilos ofrecidos y con salida, progreso, modalidades, tipus d'operació, disponibilidad,
 * en el Històric la fecha de cierre, y el estado. El PDF (A4 apaisado) se queda con las que caben.
 */
export function defExportOfertes(
  t: T, o: { pestanya: PestanyaOfertes; kgDe: (f: FilaOfertaLlistat) => number },
): DefExport<FilaOfertaLlistat> {
  const historic = o.pestanya === 'historic'
  const pct = (f: FilaOfertaLlistat) => {
    const p = progresDe(f.kg_total, o.kgDe(f))
    return p === null ? null : Math.round(p * 100)
  }
  return {
    nom: `ofertes-${o.pestanya}`,
    titol: t(TITOL_EXPORT[o.pestanya]),
    columnes: [
      { clau: 'referencia', capcalera: t('off.x_referencia'), valor: (f) => f.id_excedente, ampleExcel: 22, pdf: { pes: 1.7 } },
      { clau: 'producte', capcalera: t('off.c_product'), valor: (f) => f.producto, pdf: { pes: 1.4 } },
      { clau: 'varietat', capcalera: t('off.x_varietat'), valor: (f) => f.variedad, pdf: { pes: 1.1 } },
      { clau: 'ofertant', capcalera: t('off.c_ofertant'), valor: ofertantDe, ampleExcel: 30, pdf: { pes: 1.9 } },
      { clau: 'comarca', capcalera: t('fl.d_comarca'), valor: (f) => (historic ? (f.zona ?? f.comarca) : f.comarca), pdf: { pes: 1.2 } },
      { clau: 'kg', capcalera: t('off.x_kg'), valor: (f) => f.kg_total, tipus: 'kg', pdf: { pes: 0.9, alinea: 'dreta' } },
      { clau: 'kg_canalitzats', capcalera: t('off.x_kg_canalitzats'), valor: o.kgDe, tipus: 'kg', pdf: { pes: 0.9, alinea: 'dreta' } },
      { clau: 'progres', capcalera: t('off.x_progres'), valor: pct, tipus: 'nombre', formatExcel: '0', pdf: { pes: 0.7, alinea: 'dreta' } },
      {
        clau: 'modalitats', capcalera: t('fl.d_modalitat_prevista'), ampleExcel: 26, pdf: { pes: 1.3 },
        valor: (f) => modalitatsOferta(f).map((m) => t(`od.mod_${m}`)).join(', '),
      },
      { clau: 'tipus_operacio', capcalera: t('fl.d_tipus_operacio'), valor: (f) => t(clauTipusOperacio(tipusOperacioDe(f))), ampleExcel: 20 },
      { clau: 'disponibilitat', capcalera: t('off.c_disponibilitat'), valor: (f) => f.disponible_hasta, tipus: 'data', pdf: { pes: 1 } },
      ...(historic
        ? [{ clau: 'tancament', capcalera: t('off.r_tancament'), valor: (f: FilaOfertaLlistat) => f.tancada_at, tipus: 'data' as const, pdf: { pes: 1 } }]
        : []),
      { clau: 'estat', capcalera: t('off.c_state'), valor: (f) => t(etiquetaEstatOferta(f.estado).key), pdf: { pes: 1.1 } },
    ],
  }
}

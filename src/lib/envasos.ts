// Envases con retorno (fase 3 del feedback Dani & Sebas, 30-11-2026; `20270623100000`): la lógica
// de las pantallas, sin React ni red.
//
// Solo aplica a una oferta con retorno de envases (`excedentes.retorn_envasos = 'Sí'`), en la
// práctica una donación o una espigolada. Tres sitios la usan:
//   · el registro de la recogida (`RegistraRecollida`, la entidad y el modo asistido, y por línea
//     `DialegRecollidaMultiproducte`): cuántos envases se lleva, cuándo los devolverá y una nota;
//   · la pestaña «Envasos pendents de retorn» de «Entrades i sortides» (`envasos_seguiment()`):
//     filtros → argumentos, lectura defensiva de la página, y los formularios de registrar un
//     retorno, anularlo y corregir los envases de una entrega;
//   · el alta y la edición de la oferta y «Registrar operació realitzada»: de quién son
//     (`envasos_propietari`, ofertant · fundacio), con la sugerencia del trigger.
//
// 🔴 La autoridad es la base (`desar_envasos_recollida`, `registrar_retorn_envasos`…): esto solo
//    avisa antes de pulsar de lo evidente. Si algo diverge, el botón deja pasar algo que la base
//    rechaza con su código, y `clauErrorEnvasos` lo traduce.
//
// Puro: se prueba desde Vitest (`tests/envasos.test.ts`).

import type { EnvasosPropietari, EnvasosRetorn, EnvasosSeguimentFila, EstatEnvasos } from '../types'
import { diaValid } from './sortides'

// ---------------------------------------------------------------------------
// Vocabulario
// ---------------------------------------------------------------------------

export const PROPIETARIS_ENVASOS: readonly EnvasosPropietari[] = ['ofertant', 'fundacio']
export const ESTATS_ENVASOS: readonly EstatEnvasos[] = ['pendent', 'parcial', 'retornat', 'sense_recompte']

/** El filtro de estado de la pestaña: `per_retornar` = pendent + parcial (el de por defecto). */
export type FiltreEstatEnvasos = 'per_retornar' | EstatEnvasos
export const ESTATS_FILTRE_ENVASOS: readonly FiltreEstatEnvasos[] = ['per_retornar', ...ESTATS_ENVASOS]
/** Con lo que abre la pestaña cuando no hay nada recordado: lo que falta por volver. */
export const FILTRES_ENVASOS_PER_DEFECTE: Record<string, string> = { estat: 'per_retornar' }

/** Las filas de una página (las de «Entrades i sortides»). */
export const MIDA_PAGINA_ENVASOS = 25
/** Lo que se pide para sacar las opciones de los filtros (el máximo de la RPC). */
export const LIMIT_OPCIONS_ENVASOS = 500

/** Los topes de la base (`envasos_invalids`, `observacions_envasos_llargues`, `nota_llarga`, `motiu_llarg`). */
export const MAX_ENVASOS = 100_000
export const MAX_TEXT_ENVASOS = 400

const CLAU_PROPIETARI: Record<EnvasosPropietari, string> = {
  ofertant: 'env.prop_ofertant',
  fundacio: 'env.prop_fundacio',
}

const CLAU_ESTAT: Record<EstatEnvasos, string> = {
  pendent: 'env.estat_pendent',
  parcial: 'env.estat_parcial',
  retornat: 'env.estat_retornat',
  sense_recompte: 'env.estat_sense_recompte',
}

const CLAU_FILTRE_ESTAT: Record<FiltreEstatEnvasos, string> = {
  per_retornar: 'env.f_per_retornar',
  ...CLAU_ESTAT,
}

/**
 * El color del estado (§2bis, solo tokens). Lo que se ha pasado de la fecha prevista es «lo que
 * te toca»: `aviso`, no rojo. Lo devuelto, en `exito`; sin recuento, neutro con borde.
 */
const CLASSE_ESTAT: Record<EstatEnvasos, string> = {
  pendent: 'bg-muted text-foreground',
  parcial: 'bg-secondary text-secondary-foreground',
  retornat: 'bg-exito-fondo text-exito',
  sense_recompte: 'border border-input bg-background text-muted-foreground',
}

export function esPropietari(v: unknown): v is EnvasosPropietari {
  return typeof v === 'string' && (PROPIETARIS_ENVASOS as readonly string[]).includes(v)
}
export function esEstatEnvasos(v: unknown): v is EstatEnvasos {
  return typeof v === 'string' && (ESTATS_ENVASOS as readonly string[]).includes(v)
}
export function esFiltreEstat(v: unknown): v is FiltreEstatEnvasos {
  return typeof v === 'string' && (ESTATS_FILTRE_ENVASOS as readonly string[]).includes(v)
}

export function clauPropietari(p: string | null | undefined): string {
  return esPropietari(p) ? CLAU_PROPIETARI[p] : 'env.prop_cap'
}
export function clauEstatEnvasos(e: string | null | undefined): string {
  return esEstatEnvasos(e) ? CLAU_ESTAT[e] : 'env.estat_sense_recompte'
}
export function clauFiltreEstat(e: string): string {
  return esFiltreEstat(e) ? CLAU_FILTRE_ESTAT[e] : e
}
/** El badge del estado; con la fecha prevista pasada (`endarrerit`), en `aviso`. */
export function classeEstatEnvasos(e: string | null | undefined, endarrerit = false): string {
  if (endarrerit) return 'bg-aviso-fondo text-aviso'
  return esEstatEnvasos(e) ? CLASSE_ESTAT[e] : CLASSE_ESTAT.sense_recompte
}

/** ¿La oferta tiene retorno de envases? La columna guarda la respuesta del alta («Sí»/«No»). */
export function teRetorn(retorn: unknown): boolean {
  return typeof retorn === 'string' && retorn.trim() === 'Sí'
}

/**
 * Lo que sugiere el trigger `excedentes_envasos_propietari`: en una espigolada las cajas son de
 * la Fundació; si no, del ofertante.
 */
export function propietariSuggerit(espigolada: boolean): EnvasosPropietari {
  return espigolada ? 'fundacio' : 'ofertant'
}

// ---------------------------------------------------------------------------
// Los envases de una entrega (registro de la recogida y «Corregir envasos»)
// ---------------------------------------------------------------------------

/** Un entero de 0 a `MAX_ENVASOS` escrito por la persona, o null si no lo es. */
export function llegeixEnvasos(escrit: string): number | null {
  const net = escrit.trim().replace(/\s/g, '')
  if (!/^\d+$/.test(net)) return null
  const n = Number(net)
  return Number.isSafeInteger(n) && n <= MAX_ENVASOS ? n : null
}

/** El día (`AAAA-MM-DD`) de una fecha local del formulario (`AAAA-MM-DDTHH:mm`) o ISO; null si no hay. */
export function diaDe(data: string | null | undefined): string | null {
  return diaValid((data ?? '').slice(0, 10))
}

export interface EntradaEnvasos {
  /** Envases que se lleva la entidad, tal como se teclean. */
  envasos: string
  /** Fecha prevista de devolución, `AAAA-MM-DD` o vacío. */
  previst: string
  observacions: string
}

/** El formulario, con los envases de la asignación (o los ya registrados) puestos. */
export function entradaEnvasos(e: {
  lliurats?: number | null
  previst?: string | null
  observacions?: string | null
} = {}): EntradaEnvasos {
  return {
    envasos: e.lliurats != null ? String(e.lliurats) : '',
    previst: diaValid(e.previst ?? '') ?? '',
    observacions: e.observacions ?? '',
  }
}

export type ErrorEnvasos =
  | 'env.err_cal_envasos'
  | 'env.err_envasos'
  | 'env.err_previst'
  | 'env.err_previst_anterior'
  | 'env.err_obs_llargues'
  | 'env.err_menys_que_retornats'

/**
 * El primer problema de los envases, o null. `diaRecollida` = el día de la recogida (la fecha
 * prevista no puede ser anterior); `retornats` = lo ya devuelto (corregir no puede bajar de ahí).
 */
export function validaEnvasos(
  e: EntradaEnvasos,
  opts: { diaRecollida?: string | null; retornats?: number | null } = {},
): ErrorEnvasos | null {
  if (e.envasos.trim() === '') return 'env.err_cal_envasos'
  const n = llegeixEnvasos(e.envasos)
  if (n == null) return 'env.err_envasos'
  if (opts.retornats != null && n < opts.retornats) return 'env.err_menys_que_retornats'
  if (e.previst.trim() !== '') {
    const p = diaValid(e.previst)
    if (!p) return 'env.err_previst'
    const dia = diaValid(opts.diaRecollida ?? '')
    if (dia && p < dia) return 'env.err_previst_anterior'
  }
  if (e.observacions.trim().length > MAX_TEXT_ENVASOS) return 'env.err_obs_llargues'
  return null
}

/**
 * Lo que va a la base a partir de un formulario VÁLIDO. `buidar`: unas observaciones en blanco
 * se mandan como `''` para vaciar las que había («Corregir envasos»); si no, null = no tocar.
 */
export function argsEnvasos(e: EntradaEnvasos, buidar = false): {
  envasos: number | null
  previst: string | null
  observacions: string | null
} {
  const obs = e.observacions.trim()
  return {
    envasos: llegeixEnvasos(e.envasos),
    previst: diaValid(e.previst),
    observacions: obs || (buidar ? '' : null),
  }
}

// ---------------------------------------------------------------------------
// Un retorno y su anulación
// ---------------------------------------------------------------------------

export interface EntradaRetorn {
  quantitat: string
  /** `AAAA-MM-DD`. */
  data: string
  nota: string
}

export type ErrorRetorn =
  | 'env.err_quantitat'
  | 'env.err_excedeix'
  | 'env.err_cal_data'
  | 'env.err_data_futura'
  | 'env.err_data_anterior'
  | 'env.err_nota_llarga'

/** El primer problema de un retorno (las reglas de `registrar_retorn_envasos`), o null. */
export function validaRetorn(
  e: EntradaRetorn,
  ctx: { pendents: number | null; avui: string; diaRecollida?: string | null },
): ErrorRetorn | null {
  const q = llegeixEnvasos(e.quantitat)
  if (q == null || q <= 0) return 'env.err_quantitat'
  if (ctx.pendents != null && q > ctx.pendents) return 'env.err_excedeix'
  const d = diaValid(e.data)
  if (!d) return 'env.err_cal_data'
  if (d > ctx.avui) return 'env.err_data_futura'
  const dia = diaValid(ctx.diaRecollida ?? '')
  if (dia && d < dia) return 'env.err_data_anterior'
  if (e.nota.trim().length > MAX_TEXT_ENVASOS) return 'env.err_nota_llarga'
  return null
}

/** El motivo de anular un retorno: obligatorio y ≤400. */
export function validaMotiuAnulacio(motiu: string): 'env.err_cal_motiu' | 'env.err_motiu_llarg' | null {
  const m = motiu.trim()
  if (!m) return 'env.err_cal_motiu'
  if (m.length > MAX_TEXT_ENVASOS) return 'env.err_motiu_llarg'
  return null
}

/** ¿El movimiento cuenta? Los anulados se ven tachados, pero no suman. */
export function retornVigent(r: Pick<EnvasosRetorn, 'anulat_at'>): boolean {
  return !r.anulat_at
}

// ---------------------------------------------------------------------------
// Los rechazos de la base
// ---------------------------------------------------------------------------

/**
 * Los códigos de las RPC de envases (22023), con su texto.
 *
 * ⚠️ El ORDEN importa (se busca por `includes()`): `data_anterior_recollida` y
 *    `retorn_previst_anterior` antes que nada que acabe igual; `envasos_menys_que_retornats`
 *    antes que `envasos_invalids` por si acaso.
 */
export const ERRORS_ENVASOS: [string, string][] = [
  ['envasos_menys_que_retornats', 'env.err_menys_que_retornats'],
  ['envasos_invalids', 'env.err_envasos'],
  ['observacions_envasos_llargues', 'env.err_obs_llargues'],
  ['retorn_previst_anterior', 'env.err_previst_anterior'],
  ['data_anterior_recollida', 'env.err_data_anterior'],
  ['excedeix_pendents', 'env.err_excedeix'],
  ['quantitat_invalida', 'env.err_quantitat'],
  ['data_futura', 'env.err_data_futura'],
  ['nota_llarga', 'env.err_nota_llarga'],
  ['sense_envasos', 'env.err_sense_envasos'],
  ['sense_retorn', 'env.err_sense_retorn'],
  ['retorn_inexistent', 'env.err_retorn_inexistent'],
  ['ja_anulat', 'env.err_ja_anulat'],
  ['cal_motiu', 'env.err_cal_motiu'],
  ['motiu_llarg', 'env.err_motiu_llarg'],
  ['propietari_invalid', 'env.err_propietari'],
  ['oferta_inexistent', 'env.err_oferta_inexistent'],
  ['canalitzacio_anulada', 'env.err_anulada'],
  ['canalitzacio_inexistent', 'env.err_inexistent'],
]

/** La clave de un rechazo de las RPC de envases, o null si no es suyo. */
export function clauErrorEnvasos(missatge: string | null | undefined, codi: string | null | undefined): string | null {
  if (codi === '42501') return 'env.err_permis'
  const m = missatge ?? ''
  for (const [c, clau] of ERRORS_ENVASOS) if (m === c || m.includes(c)) return clau
  return null
}

// ---------------------------------------------------------------------------
// La pestaña «Envasos pendents de retorn» (`envasos_seguiment`)
// ---------------------------------------------------------------------------

/** Los filtros, tal como los pide la RPC (`p_filtres`): solo las claves puestas. */
export interface FiltresEnvasos {
  estat?: EstatEnvasos[]
  propietari?: EnvasosPropietari[]
  entitat?: string[]
  ofertant?: string[]
  desde?: string
  hasta?: string
  cerca?: string
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * La barra de filtros → `p_filtres`. Lo que no vale (un valor viejo del `localStorage`) no llega
 * a la base, que daría `22023`. `per_retornar` = pendent + parcial.
 */
export function argsFiltresEnvasos(f: {
  valors: Record<string, string>
  desDe: string
  finsA: string
  cerca: string
}): FiltresEnvasos {
  const out: FiltresEnvasos = {}
  const e = f.valors.estat
  if (e === 'per_retornar') out.estat = ['pendent', 'parcial']
  else if (esEstatEnvasos(e)) out.estat = [e]
  if (esPropietari(f.valors.propietari)) out.propietari = [f.valors.propietari]
  if (f.valors.entitat && UUID.test(f.valors.entitat)) out.entitat = [f.valors.entitat]
  if (f.valors.ofertant && UUID.test(f.valors.ofertant)) out.ofertant = [f.valors.ofertant]
  const desde = diaValid(f.desDe)
  const hasta = diaValid(f.finsA)
  if (desde) out.desde = desde
  if (hasta) out.hasta = hasta
  const cerca = f.cerca.trim()
  if (cerca) out.cerca = cerca
  return out
}

/** ¿El rango está al revés? La RPC lo rechaza (`rang_invertit`); la pantalla lo dice antes. */
export function rangInvertitEnvasos(f: FiltresEnvasos): boolean {
  return !!f.desde && !!f.hasta && f.desde > f.hasta
}

/** ¿Hay algún filtro puesto (contando el buscador)? Decide el texto de la tabla vacía. */
export function ambFiltresEnvasos(f: FiltresEnvasos): boolean {
  return Object.keys(f).length > 0
}

export interface TotalsEnvasos {
  lliurats: number
  retornats: number
  pendents: number
}

export interface PaginaEnvasos {
  total: number
  totals: TotalsEnvasos
  files: EnvasosSeguimentFila[]
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
const text = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)

function llegeixRetorn(v: unknown): EnvasosRetorn | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const id = text(o.id)
  if (!id) return null
  return {
    id,
    quantitat: num(o.quantitat) ?? 0,
    data: text(o.data) ?? '',
    nota: text(o.nota),
    registrat_per: text(o.registrat_per),
    created_at: text(o.created_at) ?? '',
    anulat_at: text(o.anulat_at),
    motiu_anulacio: text(o.motiu_anulacio),
  }
}

/** Una fila de la RPC, leída con tolerancia (los `numeric` pueden llegar como texto). */
export function llegeixFilaEnvasos(v: unknown): EnvasosSeguimentFila | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const id = text(o.canalizacion_id)
  if (!id) return null
  return {
    canalizacion_id: id,
    excedente_id: text(o.excedente_id) ?? '',
    id_excedente: text(o.id_excedente),
    producto: text(o.producto),
    data_recollida: text(o.data_recollida),
    propietari: esPropietari(o.propietari) ? o.propietari : null,
    ofertant_id: text(o.ofertant_id),
    ofertant_nom: text(o.ofertant_nom),
    entitat_id: text(o.entitat_id),
    entitat_nom: text(o.entitat_nom),
    lliurats: num(o.lliurats),
    retornats: num(o.retornats) ?? 0,
    pendents: num(o.pendents),
    envasos_retorn_previst: text(o.envasos_retorn_previst),
    envasos_observacions: text(o.envasos_observacions),
    estat: esEstatEnvasos(o.estat) ? o.estat : 'sense_recompte',
    endarrerit: o.endarrerit === true,
    retorns: Array.isArray(o.retorns)
      ? o.retorns.map(llegeixRetorn).filter((r): r is EnvasosRetorn => r !== null)
      : [],
  }
}

/** Lo que devuelve `envasos_seguiment()`, leído con tolerancia. */
export function llegeixSeguimentEnvasos(v: unknown): PaginaEnvasos {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const t = (o.totals && typeof o.totals === 'object' ? o.totals : {}) as Record<string, unknown>
  return {
    total: num(o.total) ?? 0,
    totals: { lliurats: num(t.lliurats) ?? 0, retornats: num(t.retornats) ?? 0, pendents: num(t.pendents) ?? 0 },
    files: Array.isArray(o.files)
      ? o.files.map(llegeixFilaEnvasos).filter((f): f is EnvasosSeguimentFila => f !== null)
      : [],
  }
}

export interface OpcionsEnvasos {
  ids: string[]
  noms: Record<string, string>
}

/**
 * Las entidades y los ofertantes que aparecen en el seguimiento (sin filtros), para los filtros:
 * solo lo que da resultado, por orden alfabético.
 */
export function opcionsEnvasos(files: readonly EnvasosSeguimentFila[]): { entitats: OpcionsEnvasos; ofertants: OpcionsEnvasos } {
  const recull = (parells: [string | null, string | null][]): OpcionsEnvasos => {
    const noms: Record<string, string> = {}
    for (const [id, nom] of parells) if (id && !(id in noms)) noms[id] = nom ?? '—'
    const ids = Object.keys(noms).sort((a, b) => noms[a].localeCompare(noms[b], 'ca'))
    return { ids, noms }
  }
  return {
    entitats: recull(files.map((f) => [f.entitat_id, f.entitat_nom])),
    ofertants: recull(files.map((f) => [f.ofertant_id, f.ofertant_nom])),
  }
}

/** Los filtros que encuentran UNA entrega concreta (para releerla tras una acción). */
export function filtresDeLaFila(f: { entitat_id: string | null; ofertant_id: string | null; id_excedente: string | null }): FiltresEnvasos {
  const out: FiltresEnvasos = {}
  if (f.entitat_id) out.entitat = [f.entitat_id]
  if (f.ofertant_id) out.ofertant = [f.ofertant_id]
  if (f.id_excedente) out.cerca = f.id_excedente
  return out
}

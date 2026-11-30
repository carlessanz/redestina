// Espigolades (fase 4 del feedback Dani & Sebas 4.1-4.2, reunión del 30-11-2026; `20270624100000`):
// la lógica de las pantallas, sin React ni red.
//
// Una espigolada es una oferta de donación con el producto en el campo (`tipus_operacio =
// 'espigolada'`). La Fundació deja el ARA para ellas: las agrupa, las imputa a un proyecto o
// subvención, dice qué entidad social acompaña la jornada, cuántos participantes hubo (DESPUÉS de
// la actividad, desde su ficha) y quién del equipo es el responsable. Cuatro sitios lo usan:
//   · el catálogo «Projectes i subvencions» (`/equip/projectes`): validar un proyecto;
//   · el alta y la edición de la oferta (solo el equipo, oferta espigolada): el bloque plegable
//     «Dades de l'espigolada»;
//   · la pestaña «Espigolades» de «Entrades i sortides» (`espigolades_llistat()`): filtros →
//     argumentos y lectura defensiva de la página;
//   · la ficha de la espigolada (`?espigolada=<id>`): el formulario completo.
//
// 🔴 La autoridad es la base (`desar_dades_espigolada`, `desar_projecte_subvencio`…): esto solo
//    avisa antes de pulsar de lo evidente. `desar_dades_espigolada` guarda el ESTADO COMPLETO
//    (un null vacía su campo): `argsDadesEspigolada` manda siempre todo.
//
// Puro: se prueba desde Vitest (`tests/espigolades.test.ts`).

import type {
  AlbaraRef, EspigoladaDades, EspigoladaFila, EspigoladaSortida, EspigoladesFiltres, EspigoladesTotals,
  EstadoExcedente, EstatSortidaEspigolada, Modalitat, ProjecteSubvencio,
} from '../types'
import { diaValid } from './sortides'

// ---------------------------------------------------------------------------
// Vocabulario y topes (los de la base)
// ---------------------------------------------------------------------------

/** Las filas de una página (las de «Entrades i sortides»). */
export const MIDA_PAGINA_ESPIGOLADES = 25
/** Lo que se pide para sacar las opciones de los filtros (el máximo de la RPC). */
export const LIMIT_OPCIONS_ESPIGOLADES = 500

export const MAX_CODI_PROJECTE = 40
export const MAX_NOM_PROJECTE = 200
export const MAX_OBSERVACIONS_ESPIGOLADA = 400
export const MAX_PARTICIPANTS = 100_000

/**
 * Los estados de la oferta que ofrece el filtro. Sin filtro la RPC deja fuera `esborrany` y
 * `cancelada`; la cancelada se puede pedir. `esborrany` no (no tiene identificador ni salidas).
 */
export const ESTATS_FILTRE_ESPIGOLADES: readonly EstadoExcedente[] = [
  'publicada', 'pendent_validacio', 'parcial', 'bloqueada', 'cerrada', 'no_colocada', 'borrador', 'cancelada',
]

/** Todos los estados que acepta `espigolades_llistat` (para encontrar una espigolada concreta). */
export const TOTS_ESTATS_ESPIGOLADA: readonly EstadoExcedente[] = [
  'esborrany', 'borrador', 'publicada', 'pendent_validacio', 'parcial', 'bloqueada', 'cerrada', 'no_colocada', 'cancelada',
]

/** El filtro «Participants»: sin el total (lo que falta completar) o con él. */
export const FILTRE_PARTICIPANTS = ['sense', 'amb'] as const
export type FiltreParticipants = typeof FILTRE_PARTICIPANTS[number]

const CLAU_FILTRE_PARTICIPANTS: Record<FiltreParticipants, string> = {
  sense: 'esp.f_sense_participants',
  amb: 'esp.f_amb_participants',
}

export function clauFiltreParticipants(v: string): string {
  return (FILTRE_PARTICIPANTS as readonly string[]).includes(v) ? CLAU_FILTRE_PARTICIPANTS[v as FiltreParticipants] : v
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function esUuid(v: unknown): v is string {
  return typeof v === 'string' && UUID.test(v)
}

// ---------------------------------------------------------------------------
// El catálogo de proyectos y subvenciones
// ---------------------------------------------------------------------------

export interface EntradaProjecte {
  codi: string
  nom: string
}

export type ErrorProjecte = 'esp.err_cal_codi' | 'esp.err_cal_nom' | 'esp.err_codi_llarg' | 'esp.err_nom_llarg'

/** El primer problema de un proyecto (las reglas de `desar_projecte_subvencio`), o null. */
export function validaProjecte(e: EntradaProjecte): ErrorProjecte | null {
  const codi = e.codi.trim()
  const nom = e.nom.trim()
  if (!codi) return 'esp.err_cal_codi'
  if (!nom) return 'esp.err_cal_nom'
  if (codi.length > MAX_CODI_PROJECTE) return 'esp.err_codi_llarg'
  if (nom.length > MAX_NOM_PROJECTE) return 'esp.err_nom_llarg'
  return null
}

/** ¿Ya hay otro proyecto con ese código? (Sin distinguir mayúsculas, como el índice único.) */
export function codiRepetit(codi: string, projectes: readonly Pick<ProjecteSubvencio, 'id' | 'codi'>[], propi?: string | null): boolean {
  const c = codi.trim().toLowerCase()
  return c !== '' && projectes.some((p) => p.id !== propi && p.codi.trim().toLowerCase() === c)
}

/** «CODI · Nom», o lo que haya. */
export function textProjecte(p: { codi?: string | null; nom?: string | null } | null | undefined): string {
  const codi = (p?.codi ?? '').trim()
  const nom = (p?.nom ?? '').trim()
  if (codi && nom) return `${codi} · ${nom}`
  return codi || nom || '—'
}

/**
 * Las opciones del desplegable de proyecto: los ACTIVOS por código y, si la espigolada ya lleva
 * uno desactivado, ese también (la base lo deja conservar; solo rechaza cambiar A uno inactivo).
 */
export function opcionsProjecte(
  projectes: readonly ProjecteSubvencio[],
  actual: string | null | undefined,
  textInactiu: (text: string) => string,
): { valor: string; text: string }[] {
  return [...projectes]
    .filter((p) => p.actiu || p.id === actual)
    .sort((a, b) => a.codi.localeCompare(b.codi, 'ca'))
    .map((p) => ({ valor: p.id, text: p.actiu ? textProjecte(p) : textInactiu(textProjecte(p)) }))
}

/** Cuántas espigolades lleva cada proyecto (de las filas de `espigolada_dades`). */
export function usosPerProjecte(files: readonly { projecte_id: string | null }[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const f of files) if (f.projecte_id) m.set(f.projecte_id, (m.get(f.projecte_id) ?? 0) + 1)
  return m
}

// ---------------------------------------------------------------------------
// Los datos de una espigolada (el formulario)
// ---------------------------------------------------------------------------

/** El formulario tal como se teclea: '' = vacío (null en la base). */
export interface EntradaEspigolada {
  projecte: string
  entitat: string
  totals: string
  nous: string
  homes: string
  dones: string
  observacions: string
}

export const ENTRADA_ESPIGOLADA_BUIDA: EntradaEspigolada = {
  projecte: '', entitat: '', totals: '', nous: '', homes: '', dones: '', observacions: '',
}

type DadesOrigen = Partial<Pick<EspigoladaDades,
  'projecte_id' | 'entitat_social_id' | 'participants_totals' | 'participants_nous' | 'participants_homes'
  | 'participants_dones' | 'observacions'>>

const numText = (v: number | null | undefined): string => (v == null ? '' : String(v))

/** El formulario con lo que ya hay (una fila de `espigolada_dades` o de `espigolades_llistat`). */
export function entradaEspigolada(d?: DadesOrigen | null): EntradaEspigolada {
  if (!d) return { ...ENTRADA_ESPIGOLADA_BUIDA }
  return {
    projecte: d.projecte_id ?? '',
    entitat: d.entitat_social_id ?? '',
    totals: numText(d.participants_totals),
    nous: numText(d.participants_nous),
    homes: numText(d.participants_homes),
    dones: numText(d.participants_dones),
    observacions: d.observacions ?? '',
  }
}

/** ¿No hay nada escrito? (Un alta sin nada en el bloque no llama a la base.) */
export function entradaBuida(e: EntradaEspigolada): boolean {
  return Object.values(e).every((v) => v.trim() === '')
}

/** ¿Dos formularios dicen lo mismo? (Para saber si se ha tocado algo.) */
export function entradesIguals(a: EntradaEspigolada, b: EntradaEspigolada): boolean {
  return (Object.keys(a) as (keyof EntradaEspigolada)[]).every((k) => a[k].trim() === b[k].trim())
}

/** Un entero de 0 a `MAX_PARTICIPANTS` escrito por la persona; null si está vacío; NaN si no vale. */
export function llegeixParticipants(escrit: string): number | null {
  const net = escrit.trim().replace(/\s/g, '')
  if (net === '') return null
  if (!/^\d+$/.test(net)) return Number.NaN
  const n = Number(net)
  return Number.isSafeInteger(n) && n <= MAX_PARTICIPANTS ? n : Number.NaN
}

export type ErrorEspigolada =
  | 'esp.err_participants'
  | 'esp.err_sense_total'
  | 'esp.err_nous'
  | 'esp.err_homes_dones'
  | 'esp.err_obs_llargues'

/**
 * El primer problema del formulario (las reglas de `desar_dades_espigolada`), o null:
 * los números, enteros ≥0; con desglose hace falta el total; los nuevos y la suma de hombres y
 * mujeres, como mucho el total (puede haber quien no se declare); observaciones ≤400.
 */
export function validaEspigolada(e: EntradaEspigolada): ErrorEspigolada | null {
  const [totals, nous, homes, dones] = [e.totals, e.nous, e.homes, e.dones].map(llegeixParticipants)
  if ([totals, nous, homes, dones].some((n) => n !== null && Number.isNaN(n))) return 'esp.err_participants'
  if (totals === null && (nous !== null || homes !== null || dones !== null)) return 'esp.err_sense_total'
  if (totals !== null && nous !== null && nous > totals) return 'esp.err_nous'
  if (totals !== null && (homes ?? 0) + (dones ?? 0) > totals) return 'esp.err_homes_dones'
  if (e.observacions.trim().length > MAX_OBSERVACIONS_ESPIGOLADA) return 'esp.err_obs_llargues'
  return null
}

/** Los argumentos de `desar_dades_espigolada` (ESTADO COMPLETO) a partir de un formulario VÁLIDO. */
export function argsDadesEspigolada(excedente: string, e: EntradaEspigolada): {
  p_excedente: string
  p_projecte: string | null
  p_entitat_social: string | null
  p_totals: number | null
  p_nous: number | null
  p_homes: number | null
  p_dones: number | null
  p_observacions: string | null
} {
  const n = (s: string) => {
    const v = llegeixParticipants(s)
    return v === null || Number.isNaN(v) ? null : v
  }
  return {
    p_excedente: excedente,
    p_projecte: esUuid(e.projecte) ? e.projecte : null,
    p_entitat_social: esUuid(e.entitat) ? e.entitat : null,
    p_totals: n(e.totals),
    p_nous: n(e.nous),
    p_homes: n(e.homes),
    p_dones: n(e.dones),
    p_observacions: e.observacions.trim() || null,
  }
}

/**
 * Los participantes en una línea: «12 (3 nous · 5 H · 6 D)», o null sin total. `t` da las
 * palabras (`esp.part_nous`, `esp.part_homes`, `esp.part_dones`).
 */
export function textParticipants(
  f: Pick<EspigoladaFila, 'participants_totals' | 'participants_nous' | 'participants_homes' | 'participants_dones'>,
  t: (clau: string, p?: Record<string, string | number>) => string,
): string | null {
  if (f.participants_totals == null) return null
  const detall = [
    f.participants_nous != null ? t('esp.part_nous', { n: f.participants_nous }) : null,
    f.participants_homes != null ? t('esp.part_homes', { n: f.participants_homes }) : null,
    f.participants_dones != null ? t('esp.part_dones', { n: f.participants_dones }) : null,
  ].filter(Boolean)
  return detall.length ? `${f.participants_totals} (${detall.join(' · ')})` : String(f.participants_totals)
}

// ---------------------------------------------------------------------------
// Los rechazos de la base
// ---------------------------------------------------------------------------

/**
 * Los códigos de las RPC de espigolades (22023) con el texto de ESTA pantalla. Van antes que
 * `textError()` porque dos de ellos (`cal_nom`, `observacions_llargues`) tienen allí el texto de
 * otra pantalla (el nombre de una persona; las observaciones de 1.000 caracteres).
 *
 * ⚠️ El ORDEN importa (se busca por `includes()`): ningún código de la lista contiene a otro.
 */
export const ERRORS_ESPIGOLADES: [string, string][] = [
  ['participants_incoherents', 'esp.err_incoherents'],
  ['observacions_llargues', 'esp.err_obs_llargues'],
  ['projecte_inexistent', 'esp.err_projecte_inexistent'],
  ['projecte_inactiu', 'esp.err_projecte_inactiu'],
  ['entitat_no_social', 'esp.err_entitat_no_social'],
  ['entitat_inexistent', 'esp.err_entitat_inexistent'],
  ['no_es_espigolada', 'esp.err_no_es_espigolada'],
  ['oferta_inexistent', 'esp.err_oferta_inexistent'],
  ['codi_duplicat', 'esp.err_codi_duplicat'],
  ['codi_llarg', 'esp.err_codi_llarg'],
  ['nom_llarg', 'esp.err_nom_llarg'],
  ['cal_codi', 'esp.err_cal_codi'],
  ['cal_nom', 'esp.err_cal_nom'],
  ['cal_responsable', 'esp.err_cal_responsable'],
  ['responsable_no_equip', 'esp.err_responsable_no_equip'],
  ['rang_invertit', 'esp.err_rang'],
  ['filtre_invalid', 'esp.err_filtre'],
  ['filtre_desconegut', 'esp.err_filtre'],
  ['estat_invalid', 'esp.err_filtre'],
]

/** La clave de un rechazo de las RPC de espigolades, o null si no es suyo. */
export function clauErrorEspigolades(missatge: string | null | undefined, codi?: string | null): string | null {
  if (codi === '42501') return 'esp.err_permis'
  const m = missatge ?? ''
  for (const [c, clau] of ERRORS_ESPIGOLADES) if (m === c || m.includes(c)) return clau
  return null
}

// ---------------------------------------------------------------------------
// La pestaña «Espigolades» (`espigolades_llistat`)
// ---------------------------------------------------------------------------

/**
 * La barra de filtros → `p_filtres`: solo las claves puestas. Lo que no vale (un valor viejo del
 * `localStorage`) no llega a la base, que daría `22023`.
 */
export function argsFiltresEspigolades(f: {
  valors: Record<string, string>
  desDe: string
  finsA: string
  cerca: string
}): EspigoladesFiltres {
  const out: EspigoladesFiltres = {}
  const v = f.valors
  if (esUuid(v.projecte)) out.projecte = [v.projecte]
  if (esUuid(v.responsable)) out.responsable = [v.responsable]
  if (esUuid(v.productor)) out.productor = [v.productor]
  const comarca = (v.comarca ?? '').trim()
  if (comarca) out.comarca = [comarca]
  if (v.estat && (ESTATS_FILTRE_ESPIGOLADES as readonly string[]).includes(v.estat)) out.estat = [v.estat as EstadoExcedente]
  if (v.participants === 'sense') out.sense_participants = true
  else if (v.participants === 'amb') out.sense_participants = false
  const desde = diaValid(f.desDe)
  const hasta = diaValid(f.finsA)
  if (desde) out.desde = desde
  if (hasta) out.hasta = hasta
  const cerca = f.cerca.trim()
  if (cerca) out.cerca = cerca
  return out
}

/** ¿El rango está al revés? La RPC lo rechaza (`rang_invertit`); la pantalla lo dice antes. */
export function rangInvertitEspigolades(f: EspigoladesFiltres): boolean {
  return !!f.desde && !!f.hasta && f.desde > f.hasta
}

/** ¿Hay algún filtro puesto (contando el buscador)? Decide el texto de la tabla vacía. */
export function ambFiltresEspigolades(f: EspigoladesFiltres): boolean {
  return Object.keys(f).length > 0
}

/** Los filtros que encuentran UNA espigolada concreta (en cualquier estado). */
export function filtresDeLEspigolada(o: { productor_id: string | null; id_excedente: string | null }): EspigoladesFiltres {
  const out: EspigoladesFiltres = { estat: [...TOTS_ESTATS_ESPIGOLADA] }
  if (esUuid(o.productor_id)) out.productor = [o.productor_id]
  if (o.id_excedente) out.cerca = o.id_excedente
  return out
}

export interface PaginaEspigolades {
  total: number
  totals: EspigoladesTotals
  files: EspigoladaFila[]
}

const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
const text = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)

const ESTATS_SORTIDA: readonly EstatSortidaEspigolada[] = [
  'pendent', 'programada', 'registrada', 'entregada', 'confirmada', 'conciliada', 'anulada',
]

function llegeixAlbara(v: unknown): AlbaraRef | null {
  if (!v || typeof v !== 'object') return null
  const a = v as Record<string, unknown>
  const id = text(a.id)
  if (!id) return null
  return { id, tipo: text(a.tipo) ?? '', numero: text(a.numero), estado: text(a.estado) ?? '' }
}

/** Una salida de la espigolada, leída con tolerancia. */
export function llegeixSortidaEspigolada(v: unknown): EspigoladaSortida | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const id = text(o.canalizacion_id)
  if (!id) return null
  const estat = (ESTATS_SORTIDA as readonly string[]).includes(String(o.estat)) ? o.estat as EstatSortidaEspigolada : 'pendent'
  return {
    canalizacion_id: id,
    entitat_id: text(o.entitat_id),
    entitat_nom: text(o.entitat_nom),
    data: text(o.data) ?? '',
    kg: num(o.kg),
    kg_recollits: num(o.kg_recollits),
    modalitat: (text(o.modalitat) ?? 'donacio') as Modalitat,
    estat,
    albara_ent: llegeixAlbara(o.albara_ent),
    albara_rec: llegeixAlbara(o.albara_rec),
  }
}

function llegeixJornada(v: unknown): EspigoladaFila['jornada_heretada'] {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const id = text(o.id)
  if (!id) return null
  return {
    id,
    fecha: text(o.fecha) ?? '',
    estado: o.estado === 'tancada' ? 'tancada' : 'oberta',
    num_voluntarios: num(o.num_voluntarios),
  }
}

/** Una fila de `espigolades_llistat`, leída con tolerancia (los `numeric` pueden llegar como texto). */
export function llegeixFilaEspigolada(v: unknown): EspigoladaFila | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const id = text(o.excedente_id)
  if (!id) return null
  return {
    excedente_id: id,
    id_excedente: text(o.id_excedente),
    estado: (text(o.estado) ?? 'publicada') as EstadoExcedente,
    origen: text(o.origen) ?? '',
    data: text(o.data) ?? '',
    productor_id: text(o.productor_id) ?? '',
    productor_nom: text(o.productor_nom),
    producto: text(o.producto) ?? '',
    variedad: text(o.variedad),
    municipi_ine: text(o.municipi_ine),
    municipi: text(o.municipi),
    comarca: text(o.comarca),
    kg_total: num(o.kg_total),
    kg_canalitzats: num(o.kg_canalitzats) ?? 0,
    kg_conciliats: num(o.kg_conciliats) ?? 0,
    projecte_id: text(o.projecte_id),
    projecte_codi: text(o.projecte_codi),
    projecte_nom: text(o.projecte_nom),
    projecte_actiu: typeof o.projecte_actiu === 'boolean' ? o.projecte_actiu : null,
    entitat_social_id: text(o.entitat_social_id),
    entitat_social_nom: text(o.entitat_social_nom),
    participants_totals: num(o.participants_totals),
    participants_nous: num(o.participants_nous),
    participants_homes: num(o.participants_homes),
    participants_dones: num(o.participants_dones),
    observacions: text(o.observacions),
    dades_actualitzades_at: text(o.dades_actualitzades_at),
    responsable_id: text(o.responsable_id),
    responsable_nom: text(o.responsable_nom),
    jornada_heretada: llegeixJornada(o.jornada_heretada),
    sortides: Array.isArray(o.sortides)
      ? o.sortides.map(llegeixSortidaEspigolada).filter((s): s is EspigoladaSortida => s !== null)
      : [],
  }
}

const TOTALS_BUITS: EspigoladesTotals = {
  espigolades: 0, kg_total: 0, kg_canalitzats: 0, kg_conciliats: 0, participants_totals: 0,
  participants_nous: 0, participants_homes: 0, participants_dones: 0, sense_participants: 0,
}

/** Lo que devuelve `espigolades_llistat()`, leído con tolerancia. */
export function llegeixLlistatEspigolades(v: unknown): PaginaEspigolades {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const t = (o.totals && typeof o.totals === 'object' ? o.totals : {}) as Record<string, unknown>
  const totals = { ...TOTALS_BUITS }
  for (const k of Object.keys(TOTALS_BUITS) as (keyof EspigoladesTotals)[]) totals[k] = num(t[k]) ?? 0
  return {
    total: num(o.total) ?? 0,
    totals,
    files: Array.isArray(o.files)
      ? o.files.map(llegeixFilaEspigolada).filter((f): f is EspigoladaFila => f !== null)
      : [],
  }
}

export interface OpcionsLlista {
  ids: string[]
  noms: Record<string, string>
}

/**
 * Los productores y las comarcas que aparecen en el listado sin filtros, para los filtros: solo lo
 * que da resultado, por orden alfabético.
 */
export function opcionsEspigolades(files: readonly EspigoladaFila[]): { productors: OpcionsLlista; comarques: string[] } {
  const noms: Record<string, string> = {}
  for (const f of files) if (f.productor_id && !(f.productor_id in noms)) noms[f.productor_id] = f.productor_nom ?? '—'
  const ids = Object.keys(noms).sort((a, b) => noms[a].localeCompare(noms[b], 'ca'))
  const comarques = [...new Set(files.map((f) => f.comarca).filter((c): c is string => !!c))]
    .sort((a, b) => a.localeCompare(b, 'ca'))
  return { productors: { ids, noms }, comarques }
}

/** El número del albarán (ya lleva la serie: «ENT-…»), o el texto del borrador si aún no tiene. */
export function textAlbara(a: AlbaraRef, esborrany: (tipus: string) => string): string {
  return a.numero ?? esborrany(a.tipo)
}

/** Las salidas que cuentan (las anuladas se ven, pero no suman). */
export function sortidesVives(s: readonly EspigoladaSortida[]): EspigoladaSortida[] {
  return s.filter((x) => x.estat !== 'anulada')
}

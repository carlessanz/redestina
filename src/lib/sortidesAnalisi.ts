// «Entrades i sortides» analizable (fase 5 del feedback Dani & Sebas, 4.3-4.4, 30-11-2026): la
// lógica pura de la pestaña de salidas sobre las RPC `sortides_llistat`, `sortides_resum` y
// `sortides_facetes` (migración 20270625100000), sin React ni red.
//
// Lo que la Fundació pidió: usar la pestaña como sustituto de las tablas dinámicas del ARA. Aquí:
//   · la lectura defensiva de lo que devuelven las tres RPC (los `numeric` pueden llegar como texto);
//   · las agrupaciones del Resum (`?per=`) con sus etiquetas, y el texto de cada grupo;
//   · las facetas del panel: nombre de cada dimensión, texto de cada opción (las listas cerradas
//     llegan sin traducir), orden y «Mostra'n més»;
//   · el REGISTRO DE COLUMNAS de la tabla (clave, etiqueta, ancho mínimo, punto de corte, si es
//     obligatoria) y qué columnas caben: 🔴 sin scroll horizontal (AGENTS.md §2), así que hay un
//     tope por punto de corte y, además, la suma de anchos mínimos no puede pasar del ancho real;
//   · el Excel: solo lo filtrado, TODAS las columnas, y las hojas Sortides, Resum, Espigolades,
//     Envasos y Filtres. Solo `blobAnalisi()` carga `write-excel-file`, con `import()`;
//   · (01-12-2026) el orden por columna (`COLS_ORDRE_SORTIDES`, servidor) y el PDF del listado con
//     las columnas elegidas (`defPdfSortides`, que dibuja `lib/pdfLlistat.ts`).
//
// Se prueba en `tests/sortidesAnalisi.test.ts`.

import type { SheetData } from 'write-excel-file/browser'
import type {
  AlbaraSortida, EnvasosSeguimentFila, EspigoladaFila, SortidaFila, SortidesDimensio, SortidesFacetaOpcio,
  SortidesFacetes, SortidesLlistat, SortidesPer, SortidesResum, SortidesTotals, SortidesXifres,
  SortidesXifresBase,
} from '../types'
import {
  MODALITATS_SORTIDA, TIPUS_OPERACIO, cellaDia, clauEstat, clauModalitat, clauModalitatCurta, clauTipusOperacio,
  esEstatSortida, esModalitatSortida, esTipusOperacio, textMes, type CellaSortides,
} from './sortides'
import { DIMENSIONS_SORTIDES, VALORS_TANCATS, esDimTancada } from './filtresMultiples'
import { clauPropietari, clauEstatEnvasos } from './envasos'
import { etiquetaEstatOferta } from './procesOferta'
import { LIMIT_OPCIONS_FACETA, opcionsVisibles, ordenaOpcionsFaceta } from './facetes'
import type { ColOrdre, Ordre } from './ordreTaula'
import type { ColExport, DefExport } from './exportLlistat'
import { preu } from './format'

type T = (clau: string, params?: Record<string, string | number>) => string

/** Las filas de una página de la tabla (como antes). */
export const MIDA_PAGINA = 25
/** Las filas por petición al exportar: el tope de `sortides_llistat`. */
export const PAGINA_EXPORTACIO = 5000
/** El tope de `espigolades_llistat` y `envasos_seguiment`. */
export const PAGINA_EXPORTACIO_ALTRES = 500

// ---------------------------------------------------------------------------
// Las agrupaciones del Resum (`?per=`)
// ---------------------------------------------------------------------------

export const AGRUPACIONS: readonly SortidesPer[] = [
  'ofertant', 'entitat', 'producte', 'familia', 'modalitat', 'tipus_operacio', 'causa', 'comarca',
  'responsable', 'projecte', 'estat', 'mes', 'trimestre', 'any',
]
export const AGRUPACIO_PER_DEFECTE: SortidesPer = 'modalitat'

const CLAU_PER: Record<SortidesPer, string> = {
  ofertant: 'sort.per_ofertant',
  entitat: 'sort.per_receptor',
  producte: 'sort.per_producte',
  familia: 'es2.per_familia',
  modalitat: 'sort.per_modalitat',
  tipus_operacio: 'sort.per_tipus_operacio',
  causa: 'es2.per_causa',
  comarca: 'es2.per_comarca',
  responsable: 'es2.per_responsable',
  projecte: 'es2.per_projecte',
  estat: 'sort.per_estat',
  mes: 'sort.per_mes',
  trimestre: 'es2.per_trimestre',
  any: 'es2.per_any',
}
export function clauPer(p: SortidesPer): string {
  return CLAU_PER[p]
}

/**
 * La agrupación de la URL. `receptor` y `zona` (los nombres de antes de la fase 5, que pueden venir
 * en un enlace guardado) son sinónimos de `entitat` y `comarca`, como en la base.
 */
export function llegeixPer(v: string | null | undefined): SortidesPer {
  if (v === 'receptor') return 'entitat'
  if (v === 'zona') return 'comarca'
  return (AGRUPACIONS as readonly string[]).includes(v ?? '') ? (v as SortidesPer) : AGRUPACIO_PER_DEFECTE
}

/** Un grupo sin valor. */
const CLAU_SENSE_PER: Partial<Record<SortidesPer, string>> = {
  ofertant: 'sort.sense_ofertant',
  entitat: 'sort.sense_receptor',
  producte: 'sort.sense_producte',
  familia: 'es2.sense_familia',
  causa: 'es2.sense_causa',
  comarca: 'sort.sense_zona',
  responsable: 'es2.sense_responsable',
  projecte: 'es2.sense_projecte',
  mes: 'sort.sense_data',
  trimestre: 'sort.sense_data',
  any: 'sort.sense_data',
}

/** «T4 2026» de `2026-T4`; null si no es un trimestre. */
export function textTrimestre(clau: string | null | undefined): string | null {
  const m = /^(\d{4})-T([1-4])$/.exec(clau ?? '')
  return m ? `T${m[2]} ${m[1]}` : null
}

/** Cómo se lee un grupo del Resum. */
export function textGrupPer(per: SortidesPer, g: { clau: string | null; etiqueta: string | null }, t: T): string {
  if (per === 'modalitat') return g.clau ? t(clauModalitat(g.clau)) : t('sort.desconegut')
  if (per === 'tipus_operacio') return g.clau ? t(clauTipusOperacio(g.clau)) : t('sort.desconegut')
  if (per === 'estat') return g.clau ? t(clauEstat(g.clau)) : t('sort.desconegut')
  if (per === 'mes') return textMes(g.clau, t) ?? t('sort.sense_data')
  if (per === 'trimestre') return textTrimestre(g.clau) ?? t('sort.sense_data')
  const nom = (g.etiqueta ?? '').trim() || (g.clau ?? '').trim()
  return nom || t(CLAU_SENSE_PER[per] ?? 'sort.desconegut')
}

// ---------------------------------------------------------------------------
// Las facetas del panel
// ---------------------------------------------------------------------------

const CLAU_DIMENSIO: Record<SortidesDimensio, string> = {
  ofertant: 'fl.d_ofertant',
  receptor: 'sort.f_receptor',
  producte: 'fl.d_producte',
  familia: 'es2.d_familia',
  zona: 'es2.d_zona',
  modalitat: 'fl.d_modalitat',
  tipus_operacio: 'fl.d_tipus_operacio',
  estat: 'fl.d_estat',
  causa: 'es2.d_causa',
  responsable: 'es2.d_responsable',
  projecte: 'es2.d_projecte',
}
export function clauDimensio(d: SortidesDimensio): string {
  return CLAU_DIMENSIO[d]
}

/** La opción «sense valor» (`valor: null`) de cada dimensión abierta. */
const CLAU_SENSE_DIM: Partial<Record<SortidesDimensio, string>> = {
  ofertant: 'sort.sense_ofertant',
  receptor: 'sort.sense_receptor',
  producte: 'sort.sense_producte',
  familia: 'es2.sense_familia',
  zona: 'sort.sense_zona',
  causa: 'es2.sense_causa',
  responsable: 'es2.sense_responsable',
  projecte: 'es2.sense_projecte',
}

/** El texto de una opción: las listas cerradas, traducidas; «sense valor»; o la etiqueta. */
export function textOpcio(dim: SortidesDimensio, o: { valor: string | null; etiqueta?: string | null }, t: T): string {
  if (dim === 'modalitat') return t(clauModalitat(o.valor ?? ''))
  if (dim === 'tipus_operacio') return t(clauTipusOperacio(o.valor ?? ''))
  if (dim === 'estat') return t(clauEstat(o.valor ?? ''))
  if (o.valor === null) return t(CLAU_SENSE_DIM[dim] ?? 'sort.desconegut')
  return (o.etiqueta ?? '').trim() || o.valor
}

/**
 * El orden de las opciones: las listas cerradas, el suyo (el de la base es alfabético por valor);
 * las demás, las que más salidas tienen primero (como una tienda), luego por nombre; «sense valor»,
 * la última. (El genérico vive en `lib/facetes.ts`.)
 */
export function ordenaOpcions<O extends { valor: string | null; n: number; text: string }>(dim: SortidesDimensio, opcions: readonly O[]): O[] {
  return ordenaOpcionsFaceta(opcions, esDimTancada(dim) ? VALORS_TANCATS[dim] : undefined)
}

/** «Mostra'n més» y el buscador de la faceta: ahora en `lib/facetes.ts` (se reexportan por su test). */
export { LIMIT_OPCIONS_FACETA, opcionsVisibles }

// ---------------------------------------------------------------------------
// Lectura defensiva de las RPC
// ---------------------------------------------------------------------------

const num = (v: unknown): number => {
  const n = Number(v)
  return v === null || v === undefined || v === '' || !Number.isFinite(n) ? 0 : n
}
const numONull = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}
const textONull = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)

function albara(v: unknown): AlbaraSortida | null {
  if (!v || typeof v !== 'object') return null
  const a = v as Record<string, unknown>
  if (typeof a.id !== 'string') return null
  const tipo = a.tipo === 'REC' || a.tipo === 'OPE' ? a.tipo : 'ENT'
  return { id: a.id, tipo, numero: textONull(a.numero), estado: typeof a.estado === 'string' ? a.estado : '' }
}

export function llegeixFilaSortida(v: unknown): SortidaFila {
  const f = (v ?? {}) as Record<string, unknown>
  const prop = f.envasos_propietari
  return {
    canalizacion_id: String(f.canalizacion_id ?? ''),
    excedente_id: textONull(f.excedente_id),
    id_excedente: textONull(f.id_excedente),
    espigolada_id: textONull(f.espigolada_id),
    created_at: String(f.created_at ?? ''),
    data_sortida: String(f.data_sortida ?? ''),
    productor_id: textONull(f.productor_id),
    productor_nom: textONull(f.productor_nom),
    productor_org: textONull(f.productor_org),
    entidad_id: textONull(f.entidad_id),
    entidad_nom: textONull(f.entidad_nom),
    entidad_org: textONull(f.entidad_org),
    producto: textONull(f.producto),
    variedad: textONull(f.variedad),
    kg_sortida: numONull(f.kg_sortida),
    kg_recollits: numONull(f.kg_recollits),
    modalitat: esModalitatSortida(f.modalitat) ? f.modalitat : 'donacio',
    estat: esEstatSortida(f.estat) ? f.estat : 'pendent',
    causa_codigo: textONull(f.causa_codigo),
    causa_nom: textONull(f.causa_nom),
    subcausa_codigo: textONull(f.subcausa_codigo),
    subcausa_nom: textONull(f.subcausa_nom),
    municipi: textONull(f.municipi),
    municipi_ine: textONull(f.municipi_ine),
    zona: textONull(f.zona),
    familia: textONull(f.familia),
    caixes_entregades: numONull(f.caixes_entregades),
    caixes_retornades: numONull(f.caixes_retornades),
    envasos_propietari: prop === 'ofertant' || prop === 'fundacio' ? prop : null,
    retorn_envasos: textONull(f.retorn_envasos),
    preu_kg: numONull(f.preu_kg),
    valor: numONull(f.valor),
    coste_kg: numONull(f.coste_kg),
    valor_cost: numONull(f.valor_cost),
    albara_ent: albara(f.albara_ent),
    albara_rec: albara(f.albara_rec),
    tipus_operacio: esTipusOperacio(f.tipus_operacio) ? f.tipus_operacio : 'excedent',
    registre_posteriori: f.registre_posteriori === true,
    responsable_id: textONull(f.responsable_id),
    responsable_nom: textONull(f.responsable_nom),
    projecte_id: textONull(f.projecte_id),
    projecte_codi: textONull(f.projecte_codi),
    projecte_nom: textONull(f.projecte_nom),
  }
}

function xifresBase(v: unknown): SortidesXifresBase {
  const x = (v ?? {}) as Record<string, unknown>
  return { sortides: num(x.sortides), kg_sortida: num(x.kg_sortida), kg_recollits: num(x.kg_recollits) }
}

export function llegeixTotals(v: unknown): SortidesTotals {
  const x = (v ?? {}) as Record<string, unknown>
  return {
    ...xifresBase(x),
    kg: num(x.kg ?? x.kg_sortida),
    valor: num(x.valor),
    valor_cost: num(x.valor_cost),
    ofertants: num(x.ofertants),
    receptors: num(x.receptors),
    ofertes: num(x.ofertes),
    espigolades: num(x.espigolades),
    caixes_entregades: num(x.caixes_entregades),
    caixes_retornades: num(x.caixes_retornades),
  }
}

export function llegeixLlistat(v: unknown): SortidesLlistat {
  const r = (v ?? {}) as Record<string, unknown>
  return {
    total: num(r.total),
    totals: llegeixTotals(r.totals),
    files: Array.isArray(r.files) ? r.files.map(llegeixFilaSortida) : [],
  }
}

function xifres(v: unknown): SortidesXifres {
  const x = (v ?? {}) as Record<string, unknown>
  const pm = (x.per_modalitat ?? {}) as Record<string, unknown>
  const pt = (x.per_tipus_operacio ?? {}) as Record<string, unknown>
  return {
    ...llegeixTotals(x),
    per_modalitat: { donacio: xifresBase(pm.donacio), venda: xifresBase(pm.venda), maquila: xifresBase(pm.maquila) },
    per_tipus_operacio: { excedent: xifresBase(pt.excedent), espigolada: xifresBase(pt.espigolada) },
  }
}

export function llegeixResumSortides(v: unknown, per: SortidesPer): SortidesResum {
  const r = (v ?? {}) as Record<string, unknown>
  return {
    per: typeof r.per === 'string' ? llegeixPer(r.per) : per,
    total: xifres(r.total),
    grups: Array.isArray(r.grups)
      ? r.grups.map((g) => {
        const o = (g ?? {}) as Record<string, unknown>
        return { ...xifres(o), clau: textONull(o.clau), etiqueta: textONull(o.etiqueta) }
      })
      : [],
  }
}

export function resumBuitSortides(per: SortidesPer): SortidesResum {
  return llegeixResumSortides({}, per)
}

/** Las facetas: las once dimensiones siempre, aunque la base no mande alguna. */
export function llegeixFacetes(v: unknown): SortidesFacetes {
  const r = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const out = {} as SortidesFacetes
  for (const d of DIMENSIONS_SORTIDES) {
    const llista = Array.isArray(r[d]) ? (r[d] as unknown[]) : []
    out[d] = llista.map((x): SortidesFacetaOpcio => {
      const o = (x ?? {}) as Record<string, unknown>
      return {
        valor: typeof o.valor === 'string' ? o.valor : null,
        etiqueta: textONull(o.etiqueta),
        n: num(o.n),
        kg: num(o.kg),
        seleccionat: o.seleccionat === true,
      }
    })
  }
  return out
}

/** La clave del mensaje de un rechazo de las RPC (`22023 <codi>: …`). */
export function clauErrorSortides(missatge: string | null | undefined): string {
  const m = missatge ?? ''
  if (m.includes('rang_invertit') || m.includes('periode_invalid')) return 'sort.err_periode'
  if (m.includes('tipus_operacio_invalid')) return 'sort.err_tipus_operacio'
  if (/filtre_desconegut|filtre_invalid|modalitat_invalida|estat_invalid|ordre_invalid|per_invalid/.test(m)) return 'es2.err_filtre'
  return 'c.load_error'
}

// ---------------------------------------------------------------------------
// Las columnas de la tabla
// ---------------------------------------------------------------------------

export type ClauColumna =
  | 'data' | 'ofertant' | 'producte' | 'varietat' | 'familia' | 'receptor' | 'kg_sortida' | 'kg_recollits'
  | 'modalitat' | 'tipus_operacio' | 'estat' | 'causa' | 'subcausa' | 'zona' | 'responsable' | 'projecte'
  | 'coste_kg' | 'valor_cost'

/** Los puntos de corte de Tailwind (los de `usePuntTall`), más la base (móvil). */
export type PuntTaula = 'base' | 'md' | 'lg' | 'xl'
const ORDRE_PUNT: Record<PuntTaula, number> = { base: 0, md: 1, lg: 2, xl: 3 }

export interface ColumnaSortides {
  clau: ClauColumna
  /** Clave i18n de la cabecera (y del menú «Columnes»). */
  etiqueta: string
  /** Ancho mínimo en px, con el relleno de la celda: la suma de las visibles no pasa del ancho. */
  minAmple: number
  /** Desde qué ancho tiene prioridad: si no caben todas, se esconden antes las de punto más alto. */
  punt: PuntTaula
  /** Marcada de entrada. */
  perDefecte: boolean
  /** No se puede quitar (el producto lleva el título que abre la ficha con el teclado). */
  obligatoria?: boolean
  /** Cifra: alineada a la derecha. */
  numerica?: boolean
}

/** El registro, en el orden en que se pintan. */
export const COLUMNES_TAULA: readonly ColumnaSortides[] = [
  { clau: 'data', etiqueta: 'sort.x_data', minAmple: 92, punt: 'md', perDefecte: true },
  { clau: 'ofertant', etiqueta: 'sort.x_ofertant', minAmple: 110, punt: 'base', perDefecte: true },
  { clau: 'producte', etiqueta: 'sort.x_producte', minAmple: 100, punt: 'base', perDefecte: true, obligatoria: true },
  { clau: 'varietat', etiqueta: 'sort.x_varietat', minAmple: 96, punt: 'xl', perDefecte: false },
  { clau: 'familia', etiqueta: 'es2.c_familia', minAmple: 96, punt: 'xl', perDefecte: false },
  { clau: 'receptor', etiqueta: 'sort.x_receptor', minAmple: 110, punt: 'lg', perDefecte: true },
  { clau: 'kg_sortida', etiqueta: 'sort.x_kg_sortida', minAmple: 64, punt: 'base', perDefecte: true, numerica: true },
  { clau: 'kg_recollits', etiqueta: 'sort.x_kg_recollits', minAmple: 80, punt: 'lg', perDefecte: true, numerica: true },
  { clau: 'modalitat', etiqueta: 'sort.x_modalitat', minAmple: 104, punt: 'xl', perDefecte: true },
  { clau: 'tipus_operacio', etiqueta: 'sort.x_tipus_operacio', minAmple: 104, punt: 'xl', perDefecte: false },
  { clau: 'estat', etiqueta: 'sort.x_estat', minAmple: 108, punt: 'lg', perDefecte: true },
  { clau: 'causa', etiqueta: 'sort.x_causa', minAmple: 112, punt: 'xl', perDefecte: false },
  { clau: 'subcausa', etiqueta: 'es2.c_subcausa', minAmple: 112, punt: 'xl', perDefecte: false },
  { clau: 'zona', etiqueta: 'es2.c_area', minAmple: 104, punt: 'xl', perDefecte: false },
  { clau: 'responsable', etiqueta: 'es2.c_responsable', minAmple: 104, punt: 'xl', perDefecte: false },
  { clau: 'projecte', etiqueta: 'es2.c_projecte', minAmple: 112, punt: 'xl', perDefecte: false },
  { clau: 'coste_kg', etiqueta: 'es2.c_coste_kg', minAmple: 64, punt: 'xl', perDefecte: false, numerica: true },
  { clau: 'valor_cost', etiqueta: 'es2.c_valor_cost', minAmple: 80, punt: 'xl', perDefecte: false, numerica: true },
]

const PER_CLAU = new Map(COLUMNES_TAULA.map((c) => [c.clau, c]))
export function columna(c: ClauColumna): ColumnaSortides {
  return PER_CLAU.get(c)!
}

/** El ancho medio de un carácter de cabecera (`text-sm`, `font-medium`), con margen: mejor esconder una columna que desbordar. */
export const AMPLE_CARACTER_CAPCALERA = 8.5
/** El relleno horizontal de una cabecera (`px-2` de `ui/table`). */
export const PADDING_CAPCALERA = 16

/** El mínimo de una cabecera que parte por palabras: la palabra más larga, la flecha y el relleno. */
export function ampleMinCapcalera(text: string, ampleFletxa: number): number {
  const paraula = Math.max(0, ...text.split(/\s+/).map((p) => [...p].length))
  return Math.ceil(paraula * AMPLE_CARACTER_CAPCALERA) + Math.max(0, ampleFletxa) + PADDING_CAPCALERA
}

/** El tope de columnas visibles por punto de corte (además del ancho real). */
export const MAX_COLUMNES: Record<PuntTaula, number> = { base: 4, md: 7, lg: 10, xl: 13 }

export const SELECCIO_PER_DEFECTE: readonly ClauColumna[] = COLUMNES_TAULA.filter((c) => c.perDefecte).map((c) => c.clau)

/** Lo guardado → una selección válida: claves conocidas, sin repetidas, con las obligatorias, en orden. */
export function normalitzaSeleccio(v: unknown): ClauColumna[] {
  if (!Array.isArray(v)) return [...SELECCIO_PER_DEFECTE]
  const triades = new Set(v.filter((x): x is ClauColumna => typeof x === 'string' && PER_CLAU.has(x as ClauColumna)))
  return COLUMNES_TAULA.filter((c) => c.obligatoria || triades.has(c.clau)).map((c) => c.clau)
}

/** Marca o desmarca una columna (las obligatorias no se quitan). */
export function commutaColumna(seleccio: readonly ClauColumna[], c: ClauColumna): ClauColumna[] {
  if (columna(c).obligatoria) return normalitzaSeleccio(seleccio)
  return normalitzaSeleccio(seleccio.includes(c) ? seleccio.filter((x) => x !== c) : [...seleccio, c])
}

/**
 * Qué columnas de la selección se pintan. Por prioridad —las obligatorias, después por punto de
 * corte (las de móvil antes) y por orden del registro— se van sumando mientras quepan: como mucho
 * `MAX_COLUMNES[punt]`, y la suma de anchos mínimos no puede pasar de `ample` (el ancho medido del
 * contenedor; 0 = aún sin medir: solo el tope). Las visibles, en el orden del registro.
 *
 * `capcalera` (01-12-2026, flechas de ordenar en todas las cabeceras): el texto de cada cabecera
 * y lo que añade la flecha (`AMPLE_FLETXA_PX` de `components/taula/CapOrdenable`, que este módulo
 * puro no importa). La cabecera parte por palabras, así que su mínimo es la palabra más larga +
 * la flecha + el relleno (`ampleMinCapcalera`); la columna necesita lo mayor entre eso y su
 * `minAmple` (el de las celdas). Sumar la flecha a ciegas a todas escondía los kilos en un móvil
 * de 390 px y la modalidad a 1280, sin que ninguna cabecera lo necesitara.
 */
export function columnesVisibles(
  seleccio: readonly ClauColumna[], ample: number, punt: PuntTaula,
  capcalera?: { text: (c: ClauColumna) => string; ampleFletxa: number },
): { visibles: ClauColumna[]; amagades: ClauColumna[] } {
  const sel = normalitzaSeleccio(seleccio)
  const prioritat = [...sel].sort((a, b) => {
    const ca = columna(a)
    const cb = columna(b)
    if (!!ca.obligatoria !== !!cb.obligatoria) return ca.obligatoria ? -1 : 1
    if (ORDRE_PUNT[ca.punt] !== ORDRE_PUNT[cb.punt]) return ORDRE_PUNT[ca.punt] - ORDRE_PUNT[cb.punt]
    return sel.indexOf(a) - sel.indexOf(b)
  })
  const cap = MAX_COLUMNES[punt]
  const dins = new Set<ClauColumna>()
  let suma = 0
  for (const c of prioritat) {
    const col = columna(c)
    const minim = capcalera
      ? Math.max(col.minAmple, ampleMinCapcalera(capcalera.text(c), capcalera.ampleFletxa))
      : col.minAmple
    const cabPerAmple = ample <= 0 || suma + minim <= ample
    // La obligatoria entra siempre (si no, no habría tabla).
    if (col.obligatoria || (dins.size < cap && cabPerAmple)) {
      dins.add(c)
      suma += minim
    }
  }
  return { visibles: sel.filter((c) => dins.has(c)), amagades: sel.filter((c) => !dins.has(c)) }
}

/** El punto de corte de la ventana a partir de los de `usePuntTall`. */
export function puntDe(md: boolean, lg: boolean, xl: boolean): PuntTaula {
  return xl ? 'xl' : lg ? 'lg' : md ? 'md' : 'base'
}

// ---------------------------------------------------------------------------
// El orden de la tabla (flechas en la cabecera, 01-12-2026)
// ---------------------------------------------------------------------------
//
// Toda columna ordena, y el orden lo hace el SERVIDOR (`sortides_llistat`, `p_ordre =
// <col>_<dir>`, migración 20270627100000): la tabla va paginada, así que ordenar en el navegador
// solo ordenaría la página. Las columnas son las del registro, con el mismo identificador que la
// lista blanca de la RPC. La URL lleva `?ordre=col.dir` (`useOrdreTaula`); los seis valores de
// antes del desplegable siguen valiendo por `EQUIVALENCIES_ORDRE_SORTIDES`.

/** Las columnas que ordenan (solo `col`, `tipus` y `primer`: no se ordena en el navegador). */
export const COLS_ORDRE_SORTIDES: readonly ColOrdre<SortidaFila>[] = COLUMNES_TAULA.map((c) => ({
  col: c.clau,
  tipus: c.clau === 'data' ? 'data' : c.numerica ? 'nombre' : 'text',
}))

/** El orden de siempre: las salidas más recientes primero. */
export const ORDRE_SORTIDES_PER_DEFECTE: Ordre = { col: 'data', dir: 'desc' }

/** Los valores de `?ordre=` del desplegable de antes (un enlace guardado sigue ordenando igual). */
export const EQUIVALENCIES_ORDRE_SORTIDES: Readonly<Record<string, Ordre>> = {
  data_desc: { col: 'data', dir: 'desc' },
  data_asc: { col: 'data', dir: 'asc' },
  kg_desc: { col: 'kg_sortida', dir: 'desc' },
  ofertant: { col: 'ofertant', dir: 'asc' },
  receptor: { col: 'receptor', dir: 'asc' },
  producte: { col: 'producte', dir: 'asc' },
}

/** «Data (descendent)»: el orden en texto, para la cabecera del PDF y la hoja de filtros. */
export function textOrdreSortides(o: Ordre, t: T): string {
  const col = PER_CLAU.get(o.col as ClauColumna)
  return t('ord.opcio', { col: col ? t(col.etiqueta) : o.col, dir: t(o.dir === 'asc' ? 'ord.asc' : 'ord.desc') })
}

// ---------------------------------------------------------------------------
// El PDF del listado (01-12-2026): las columnas que el usuario tiene elegidas en «Columnes»
// ---------------------------------------------------------------------------
//
// El Excel lleva TODAS las columnas (`COLUMNES_EXCEL`, más abajo); el PDF, A4 apaisado, solo las
// elegidas en el menú «Columnes» (aunque en la pantalla de ahora alguna no quepa), en el orden
// del registro y con el mismo texto que la celda de la tabla.

const PES_PDF: Record<ClauColumna, number> = {
  data: 7, ofertant: 15, producte: 12, varietat: 10, familia: 10, receptor: 15, kg_sortida: 7, kg_recollits: 7,
  modalitat: 9, tipus_operacio: 10, estat: 9, causa: 13, subcausa: 13, zona: 10, responsable: 11, projecte: 13,
  coste_kg: 6, valor_cost: 8,
}

/** El valor de una columna para el PDF (el mismo que pinta la celda, sin las líneas de apoyo). */
function valorPdf(c: ClauColumna, f: SortidaFila, t: T): string | number | null {
  switch (c) {
    case 'data': return f.data_sortida || null
    case 'ofertant': return f.productor_nom
    case 'producte': return f.producto
    case 'varietat': return f.variedad
    case 'familia': return f.familia
    case 'receptor': return f.entidad_nom
    case 'kg_sortida': return f.kg_sortida
    case 'kg_recollits': return f.kg_recollits
    case 'modalitat': return t(clauModalitat(f.modalitat))
    case 'tipus_operacio': return t(clauTipusOperacio(f.tipus_operacio))
    case 'estat': return t(clauEstat(f.estat))
    case 'causa': return f.causa_nom ?? f.causa_codigo
    case 'subcausa': return f.subcausa_nom ?? f.subcausa_codigo
    case 'zona': return f.zona
    case 'responsable': return f.responsable_nom
    case 'projecte': return textProjecteONull(f.projecte_codi, f.projecte_nom)
    case 'coste_kg': return f.coste_kg === null ? null : preu(f.coste_kg)
    case 'valor_cost': return f.valor_cost
  }
}

const TIPUS_PDF: Partial<Record<ClauColumna, ColExport<SortidaFila>['tipus']>> = {
  data: 'data', kg_sortida: 'kg', kg_recollits: 'kg', valor_cost: 'euro',
}

/** Las columnas del PDF: las de la selección (normalizada), en el orden del registro. */
export function colsPdfSortides(seleccio: readonly ClauColumna[], t: T): ColExport<SortidaFila>[] {
  return normalitzaSeleccio(seleccio).map((c) => {
    const col = columna(c)
    return {
      clau: c,
      capcalera: t(col.etiqueta),
      valor: (f: SortidaFila) => valorPdf(c, f, t),
      tipus: TIPUS_PDF[c] ?? 'text',
      pdf: { pes: PES_PDF[c], ...(col.numerica ? { alinea: 'dreta' as const } : {}) },
    }
  })
}

/** La definición del PDF de la pestaña «Sortides». */
export function defPdfSortides(seleccio: readonly ClauColumna[], t: T): DefExport<SortidaFila> {
  return { nom: 'entrades-sortides', titol: `${t('sort.title')} · ${t('sort.full_sortides')}`, columnes: colsPdfSortides(seleccio, t) }
}

// ---------------------------------------------------------------------------
// El Excel
// ---------------------------------------------------------------------------

/**
 * El nombre del fichero, con el periodo: `entrades-sortides-2026-01-01_2026-06-30.xlsx`; sin
 * fecha final, hasta hoy; sin inicial, `inici`; sin periodo, la fecha de hoy (como antes).
 */
export function nomFitxerAnalisi(f: { desde?: string | null; hasta?: string | null }, avui: string): string {
  if (!f.desde && !f.hasta) return `entrades-sortides-${avui}.xlsx`
  return `entrades-sortides-${f.desde ?? 'inici'}_${f.hasta ?? avui}.xlsx`
}

/** «CODI · Nom», o null si no hay ninguno de los dos (una celda vacía, no «—»). */
export function textProjecteONull(codi: string | null | undefined, nom: string | null | undefined): string | null {
  return [codi, nom].map((x) => (x ?? '').trim()).filter(Boolean).join(' · ') || null
}

const negreta = (value: string): CellaSortides => ({ value, fontWeight: 'bold' })
const cText = (v: string | null | undefined): CellaSortides => (v ? { value: v } : null)
const cNum = (v: number | null | undefined, format?: string): CellaSortides =>
  (v === null || v === undefined || !Number.isFinite(v) ? null : { value: v, type: Number, ...(format ? { format } : {}) })

/** Las columnas de la hoja «Sortides»: TODAS, no solo las visibles. */
export const COLUMNES_EXCEL: readonly { capcalera: string; ample: number; cella: (f: SortidaFila, t: T) => CellaSortides }[] = [
  { capcalera: 'sort.x_data', ample: 12, cella: (f) => cellaDia(f.data_sortida) },
  { capcalera: 'sort.x_oferta', ample: 22, cella: (f) => cText(f.id_excedente) },
  { capcalera: 'sort.x_ofertant', ample: 28, cella: (f) => cText(f.productor_nom) },
  { capcalera: 'sort.x_producte', ample: 18, cella: (f) => cText(f.producto) },
  { capcalera: 'sort.x_varietat', ample: 16, cella: (f) => cText(f.variedad) },
  { capcalera: 'es2.c_familia', ample: 16, cella: (f) => cText(f.familia) },
  { capcalera: 'sort.x_receptor', ample: 28, cella: (f) => cText(f.entidad_nom) },
  { capcalera: 'sort.x_kg_sortida', ample: 12, cella: (f) => cNum(f.kg_sortida) },
  { capcalera: 'sort.x_kg_recollits', ample: 12, cella: (f) => cNum(f.kg_recollits) },
  { capcalera: 'sort.x_modalitat', ample: 22, cella: (f, t) => cText(t(clauModalitat(f.modalitat))) },
  { capcalera: 'sort.x_tipus_operacio', ample: 20, cella: (f, t) => cText(t(clauTipusOperacio(f.tipus_operacio))) },
  { capcalera: 'sort.x_estat', ample: 20, cella: (f, t) => cText(t(clauEstat(f.estat))) },
  { capcalera: 'es2.x_causa_codi', ample: 10, cella: (f) => cText(f.causa_codigo) },
  { capcalera: 'sort.x_causa', ample: 24, cella: (f) => cText(f.causa_nom) },
  { capcalera: 'es2.x_subcausa_codi', ample: 12, cella: (f) => cText(f.subcausa_codigo) },
  { capcalera: 'es2.c_subcausa', ample: 28, cella: (f) => cText(f.subcausa_nom) },
  { capcalera: 'sort.x_municipi', ample: 18, cella: (f) => cText(f.municipi) },
  { capcalera: 'es2.c_area', ample: 18, cella: (f) => cText(f.zona) },
  { capcalera: 'es2.c_responsable', ample: 22, cella: (f) => cText(f.responsable_nom) },
  { capcalera: 'es2.c_projecte', ample: 26, cella: (f) => cText(textProjecteONull(f.projecte_codi, f.projecte_nom)) },
  { capcalera: 'sort.x_caixes_ent', ample: 12, cella: (f) => cNum(f.caixes_entregades) },
  { capcalera: 'sort.x_caixes_ret', ample: 12, cella: (f) => cNum(f.caixes_retornades) },
  { capcalera: 'env.f_propietari', ample: 20, cella: (f, t) => (f.envasos_propietari ? cText(t(clauPropietari(f.envasos_propietari))) : null) },
  { capcalera: 'es2.c_coste_kg', ample: 10, cella: (f) => cNum(f.coste_kg, '0.0000') },
  { capcalera: 'es2.c_valor_cost', ample: 12, cella: (f) => cNum(f.valor_cost, '#,##0.00') },
  { capcalera: 'es2.x_preu_acordat', ample: 12, cella: (f) => cNum(f.preu_kg, '0.0000') },
  { capcalera: 'es2.x_import_acordat', ample: 14, cella: (f) => cNum(f.valor, '#,##0.00') },
  { capcalera: 'sort.x_albara_ent', ample: 18, cella: (f) => cText(f.albara_ent?.numero ?? null) },
  { capcalera: 'sort.x_albara_rec', ample: 18, cella: (f) => cText(f.albara_rec?.numero ?? null) },
  { capcalera: 'sort.x_registre_posteriori', ample: 14, cella: (f, t) => cText(f.registre_posteriori ? t('c.yes') : null) },
]

export function fullaSortidesAnalisi(files: readonly SortidaFila[], t: T): CellaSortides[][] {
  return [COLUMNES_EXCEL.map((c) => negreta(t(c.capcalera))), ...files.map((f) => COLUMNES_EXCEL.map((c) => c.cella(f, t)))]
}

/** La hoja «Resum»: el grupo, las cifras, el valor y los kilos recogidos por modalidad y tipo; y el total. */
export function fullaResumAnalisi(resum: SortidesResum, t: T): CellaSortides[][] {
  const capcalera = [
    t(clauPer(resum.per)), t('sort.x_sortides'), t('sort.x_kg_sortida'), t('sort.x_kg_recollits'),
    t('sort.x_ofertants'), t('sort.x_receptors'), t('sort.x_espigolades'), t('es2.c_valor_cost'),
    ...MODALITATS_SORTIDA.map((m) => t('sort.x_kg_recollits_mod', { modalitat: t(clauModalitatCurta(m)) })),
    ...TIPUS_OPERACIO.map((x) => t('sort.x_kg_recollits_mod', { modalitat: t(clauTipusOperacio(x)) })),
  ].map(negreta)
  const fila = (nom: string, x: SortidesXifres, bold = false): CellaSortides[] => {
    const n = (v: number, format?: string): CellaSortides => (bold
      ? { value: v, type: Number, fontWeight: 'bold' as const, ...(format ? { format } : {}) }
      : cNum(v, format))
    return [
      bold ? negreta(nom) : cText(nom),
      n(x.sortides), n(x.kg_sortida), n(x.kg_recollits), n(x.ofertants), n(x.receptors), n(x.espigolades),
      n(x.valor_cost, '#,##0.00'),
      ...MODALITATS_SORTIDA.map((m) => n(x.per_modalitat[m].kg_recollits)),
      ...TIPUS_OPERACIO.map((o) => n(x.per_tipus_operacio[o].kg_recollits)),
    ]
  }
  return [
    capcalera,
    ...resum.grups.map((g) => fila(textGrupPer(resum.per, g, t), g)),
    fila(t('sort.total'), resum.total, true),
  ]
}
const AMPLES_RESUM = [30, 10, 14, 14, 10, 10, 12, 14, 16, 16, 16, 22, 16]

/** La hoja «Espigolades»: una fila por espigolada del periodo. */
export function fullaEspigolades(files: readonly EspigoladaFila[], t: T): CellaSortides[][] {
  const cap = [
    'esp.c_data', 'esp.c_oferta', 'esp.c_producte', 'sort.x_varietat', 'esp.c_productor', 'sort.x_municipi',
    'es2.c_area', 'esp.x_kg', 'esp.x_kg_canalitzats', 'esp.x_kg_conciliats', 'esp.c_projecte', 'esp.f_entitat_social',
    'esp.c_participants', 'esp.f_nous', 'esp.f_homes', 'esp.f_dones', 'esp.c_responsable', 'esp.c_estat', 'esp.c_sortides',
  ].map((c) => negreta(t(c)))
  return [cap, ...files.map((f) => [
    cellaDia(f.data), cText(f.id_excedente), cText(f.producto), cText(f.variedad), cText(f.productor_nom),
    cText(f.municipi), cText(f.comarca), cNum(f.kg_total), cNum(f.kg_canalitzats), cNum(f.kg_conciliats),
    cText(textProjecteONull(f.projecte_codi, f.projecte_nom)), cText(f.entitat_social_nom),
    cNum(f.participants_totals), cNum(f.participants_nous), cNum(f.participants_homes), cNum(f.participants_dones),
    cText(f.responsable_nom), cText(t(etiquetaEstatOferta(f.estado).key)),
    cNum(f.sortides.filter((s) => s.estat !== 'anulada').length),
  ])]
}
const AMPLES_ESPIGOLADES = [12, 22, 18, 16, 28, 18, 18, 10, 12, 12, 26, 28, 12, 8, 8, 8, 22, 16, 10]

/** La hoja «Envasos»: una fila por entrega con retorno de envases del periodo. */
export function fullaEnvasos(files: readonly EnvasosSeguimentFila[], t: T): CellaSortides[][] {
  const cap = [
    'env.c_data', 'env.c_oferta', 'env.c_producte', 'env.c_ofertant', 'env.c_entitat', 'env.c_propietari',
    'env.c_lliurats', 'env.c_retornats', 'env.c_pendents', 'env.c_previst', 'env.c_estat', 'env.f_observacions',
  ].map((c) => negreta(t(c)))
  return [cap, ...files.map((f) => [
    cellaDia(f.data_recollida), cText(f.id_excedente), cText(f.producto), cText(f.ofertant_nom), cText(f.entitat_nom),
    cText(t(clauPropietari(f.propietari))), cNum(f.lliurats), cNum(f.retornats), cNum(f.pendents),
    cellaDia(f.envasos_retorn_previst), cText(t(clauEstatEnvasos(f.estat))), cText(f.envasos_observacions),
  ])]
}
const AMPLES_ENVASOS = [12, 22, 18, 28, 28, 20, 10, 10, 10, 14, 18, 40]

/** La hoja «Filtres»: qué se ha filtrado, para que el fichero se explique solo. */
export function fullaFiltres(filtres: readonly [string, string][], t: T): CellaSortides[][] {
  const cap = [negreta(t('es2.x_filtre')), negreta(t('es2.x_valor_filtre'))]
  if (filtres.length === 0) return [cap, [cText(t('es2.sense_filtres')), null]]
  return [cap, ...filtres.map(([a, b]) => [cText(a), cText(b)])]
}

export interface DadesExcelAnalisi {
  files: readonly SortidaFila[]
  resum: SortidesResum
  espigolades: readonly EspigoladaFila[]
  envasos: readonly EnvasosSeguimentFila[]
  /** Los filtros activos, ya en texto: `[dimensión, valor]`. */
  filtres: readonly [string, string][]
}

/** Las cinco hojas, con el formato de `writeXlsxFile` (nombres traducidos). */
export function llibreAnalisi(d: DadesExcelAnalisi, t: T) {
  return [
    { sheet: t('sort.full_sortides'), data: fullaSortidesAnalisi(d.files, t), columns: COLUMNES_EXCEL.map((c) => ({ width: c.ample })), stickyRowsCount: 1 },
    { sheet: t('sort.full_resum'), data: fullaResumAnalisi(d.resum, t), columns: AMPLES_RESUM.map((width) => ({ width })), stickyRowsCount: 1 },
    { sheet: t('es2.full_espigolades'), data: fullaEspigolades(d.espigolades, t), columns: AMPLES_ESPIGOLADES.map((width) => ({ width })), stickyRowsCount: 1 },
    { sheet: t('es2.full_envasos'), data: fullaEnvasos(d.envasos, t), columns: AMPLES_ENVASOS.map((width) => ({ width })), stickyRowsCount: 1 },
    { sheet: t('es2.full_filtres'), data: fullaFiltres(d.filtres, t), columns: [{ width: 28 }, { width: 50 }], stickyRowsCount: 1 },
  ]
}

/** El fichero, listo para descargar. `null` si la librería no carga o falla. */
export async function blobAnalisi(d: DadesExcelAnalisi, t: T): Promise<Blob | null> {
  try {
    const { default: writeXlsxFile } = await import('write-excel-file/browser')
    const fulles = llibreAnalisi(d, t).map((f) => ({ ...f, data: f.data as SheetData }))
    return await writeXlsxFile(fulles).toBlob()
  } catch {
    return null
  }
}


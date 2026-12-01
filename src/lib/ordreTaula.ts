// Ordenar una tabla por columna (01-12-2026): las flechas de la cabecera de TODOS los listados.
//
// Módulo PURO (sin React): lo usan `hooks/useOrdreTaula.ts`, `components/taula/CapOrdenable.tsx`
// y `components/taula/SelectorOrdre.tsx`, y lo prueba `tests/ordreTaula.test.ts`.
//
// El modelo es deliberadamente pequeño:
//   · un `Ordre` es una columna y un sentido; el «orden por defecto» de cada pantalla es un
//     `Ordre` más (no hay un tercer estado «sin ordenar»: dos estados por columna);
//   · cada columna declara su tipo, cómo se lee su valor y, si hace falta, un orden PROPIO
//     (`ordena`), p. ej. `ordenaPerDisponibilitat`, que pone las vencidas arriba;
//   · los vacíos van SIEMPRE al final, en los dos sentidos: invertir el orden no debe subir
//     las filas sin fecha o sin kilos a la cabecera de la tabla;
//   · el orden es ESTABLE: dos filas iguales conservan el orden en que llegaron (el del
//     servidor), así que ordenar dos veces por lo mismo no baila la tabla.
//
// Las tablas paginadas en el servidor no ordenan aquí: pasan `aParamServidor(ordre)` a la RPC
// (`p_ordre`, formato `<col>_<dir>`).

export type DirOrdre = 'asc' | 'desc'

export interface Ordre {
  col: string
  dir: DirOrdre
}

export type TipusCol = 'text' | 'nombre' | 'data'

export interface ColOrdre<T> {
  /** Identificador estable de la columna: va a la URL (`col.dir`) y al `p_ordre` del servidor. */
  col: string
  tipus: TipusCol
  /** El valor por el que se ordena. Sin él, la propiedad `col` de la fila. */
  valor?: (f: T) => string | number | null | undefined
  /** Sentido del primer clic. Por defecto, `asc` en texto y `desc` en número y fecha. */
  primer?: DirOrdre
  /** Orden propio de la columna (sustituye al genérico); p. ej. `ordenaPerDisponibilitat`. */
  ordena?: (files: readonly T[], dir: DirOrdre) => T[]
}

/** Las columnas, en la forma mínima que necesitan `alterna` y `llegeixOrdreUrl`. */
export type ColsMinimes = readonly Pick<ColOrdre<never>, 'col' | 'tipus' | 'primer'>[]

const COLLATOR = new Intl.Collator('ca', { sensitivity: 'base', numeric: true })

/** El sentido del primer clic en una columna (`asc` si no se conoce la columna). */
export function primerDe(col: string, cols: ColsMinimes): DirOrdre {
  const def = cols.find((c) => c.col === col)
  if (!def) return 'asc'
  return def.primer ?? (def.tipus === 'text' ? 'asc' : 'desc')
}

export function mateixOrdre(a: Ordre, b: Ordre): boolean {
  return a.col === b.col && a.dir === b.dir
}

export function inverteix(dir: DirOrdre): DirOrdre {
  return dir === 'asc' ? 'desc' : 'asc'
}

/**
 * El clic en una cabecera: en la columna activa invierte el sentido; en otra, la activa con
 * su sentido del primer clic.
 */
export function alterna(actual: Ordre, col: string, cols: ColsMinimes): Ordre {
  if (actual.col === col) return { col, dir: inverteix(actual.dir) }
  return { col, dir: primerDe(col, cols) }
}

type Clau = string | number | null

function clauDe<T>(f: T, def: ColOrdre<T>): Clau {
  const v = def.valor ? def.valor(f) : (f as Record<string, unknown> | null)?.[def.col]
  if (v === null || v === undefined) return null
  if (def.tipus === 'nombre') {
    if (typeof v === 'string' && v.trim() === '') return null
    const n = typeof v === 'number' ? v : Number(v)
    return Number.isFinite(n) ? n : null
  }
  const s = String(v).trim()
  if (s === '') return null
  if (def.tipus === 'data') {
    // ISO (`2026-12-01` o con hora): por instante si se entiende; si no, como texto.
    const ms = Date.parse(s)
    return Number.isNaN(ms) ? s : ms
  }
  return s
}

function compara(a: Exclude<Clau, null>, b: Exclude<Clau, null>): number {
  if (typeof a === 'number' && typeof b === 'number') return a - b
  if (typeof a === 'number') return -1
  if (typeof b === 'number') return 1
  return COLLATOR.compare(a, b)
}

/**
 * Las filas ordenadas por `ordre` (una copia; `files` no se toca). Columna desconocida → el
 * orden original. Vacíos al final en los dos sentidos; desempate por el orden original.
 */
export function ordenaFiles<T>(files: readonly T[], cols: readonly ColOrdre<T>[], ordre: Ordre): T[] {
  const def = cols.find((c) => c.col === ordre.col)
  if (!def) return [...files]
  if (def.ordena) return [...def.ordena(files, ordre.dir)]
  const signe = ordre.dir === 'desc' ? -1 : 1
  const decorades = files.map((f, i) => ({ f, i, k: clauDe(f, def) }))
  decorades.sort((a, b) => {
    if (a.k === null && b.k === null) return a.i - b.i
    if (a.k === null) return 1
    if (b.k === null) return -1
    return signe * compara(a.k, b.k) || a.i - b.i
  })
  return decorades.map((d) => d.f)
}

// ---------------------------------------------------------------------------
// La URL (`?ordre=col.dir`) y el servidor (`p_ordre = col_dir`)
// ---------------------------------------------------------------------------

/** El valor del parámetro de la URL: `col.dir`. */
export function aParamOrdre(o: Ordre): string {
  return `${o.col}.${o.dir}`
}

/** El formato de `p_ordre` de las RPC: `<col>_<dir>`. */
export function aParamServidor(o: Ordre): string {
  return `${o.col}_${o.dir}`
}

export interface OpcionsLecturaOrdre {
  perDefecte: Ordre
  /** Valores viejos de la URL que siguen valiendo: `{ kg_desc: { col: 'kg_sortida', dir: 'desc' } }`. */
  equivalencies?: Readonly<Record<string, Ordre>>
}

/**
 * Lee el parámetro de la URL: `col.dir` con una columna conocida, o un valor viejo de
 * `equivalencies`. Cualquier otra cosa (vacío, columna desconocida, sentido inválido) →
 * `perDefecte`.
 */
export function llegeixOrdreUrl(
  valor: string | null | undefined, cols: ColsMinimes, opcions: OpcionsLecturaOrdre,
): Ordre {
  const { perDefecte, equivalencies } = opcions
  if (!valor) return perDefecte
  const conegut = (col: string) => cols.some((c) => c.col === col)
  if (equivalencies && Object.prototype.hasOwnProperty.call(equivalencies, valor)) {
    const eq = equivalencies[valor]
    return conegut(eq.col) ? { col: eq.col, dir: eq.dir } : perDefecte
  }
  const punt = valor.lastIndexOf('.')
  if (punt <= 0) return perDefecte
  const col = valor.slice(0, punt)
  const dir = valor.slice(punt + 1)
  if ((dir !== 'asc' && dir !== 'desc') || !conegut(col)) return perDefecte
  return { col, dir }
}

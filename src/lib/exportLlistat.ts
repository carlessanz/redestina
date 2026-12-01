// Exportación GENÉRICA de un listado a Excel (y la base común del PDF de `pdfLlistat.ts`).
//
// Lo que pidió la Fundació (01-12-2026): desde Ofertes, Entrades i sortides, Interaccions y
// Entitats, sacar a Excel o PDF **exactamente lo que se ve**: todas las páginas del resultado
// FILTRADO, en el orden de la tabla, y que el botón lo diga antes de pulsar
// (`components/exporta/BotonsExporta.tsx`). Cada pantalla describe sus columnas una vez
// (`DefExport`) y de ahí salen las dos salidas, con las mismas cabeceras y los mismos valores.
//
// Puro salvo `blobExcelLlistat()`, que carga `write-excel-file` con `import()` (chunk aparte,
// como `blobAnalisi()` de `sortidesAnalisi.ts`). Se prueba en `tests/exportLlistat.test.ts`.
//
// 🔴 `usIntern` (Interaccions): las notas internas no salen por ningún canal (AGENTS.md §8). La
// única excepción, decidida por Carles el 01-12-2026, es esta descarga manual del equipo,
// generada en el navegador, con confirmación previa y la marca `expl.us_intern` en el fichero:
// primera fila de la hoja de datos, primera de «Filtres», pie de cada página del PDF y prefijo
// `US-INTERN-` en el nombre.

import { dataHora, nombre, preu } from './format'

type T = (clau: string, params?: Record<string, string | number>) => string

const MADRID = 'Europe/Madrid'

// ---------------------------------------------------------------------------
// La definición del listado
// ---------------------------------------------------------------------------

export type TipusColExport = 'text' | 'nombre' | 'kg' | 'euro' | 'data'

export type ValorExport = string | number | Date | null | undefined

export interface ColExport<F> {
  /** Identificador estable (no se pinta). */
  clau: string
  /** La cabecera, ya traducida. */
  capcalera: string
  valor: (f: F) => ValorExport
  /** Cómo se escribe el valor. Por defecto, `text`. */
  tipus?: TipusColExport
  /** Ancho de la columna en el Excel, en caracteres. Por defecto, según el tipo. */
  ampleExcel?: number
  /** Formato numérico del Excel si el del tipo no sirve (p. ej. `'0.0000'` para un €/kg). */
  formatExcel?: string
  /** Sin `pdf`, la columna no sale en el PDF (A4 apaisado: caben unas 8-12). */
  pdf?: { pes: number; alinea?: 'esquerra' | 'dreta' }
}

export interface DefExport<F> {
  /** Base del nombre del fichero: `'ofertes'` → `ofertes-2026-12-01.xlsx`. */
  nom: string
  /** El título del documento y el nombre de la hoja de datos, ya traducido. */
  titol: string
  columnes: readonly ColExport<F>[]
  /** Lleva notas internas: confirmación previa y marca de uso interno en el fichero. */
  usIntern?: boolean
}

/** Los textos fijos del fichero, ya traducidos (`textosExport(t)`). */
export interface TextosExport {
  fullFiltres: string
  filtre: string
  valor: string
  ordre: string
  senseFiltres: string
  usIntern: string
  generat: (data: string) => string
  nFiles: (n: number) => string
  pagina: (p: number, total: number) => string
}

export interface ContextExport {
  /** Los filtros activos, ya en texto, en el orden en que se ven. */
  filtres: { filtre: string; valor: string }[]
  /** El orden de la tabla, ya en texto («Data (més recent primer)»). */
  ordre?: string
  generat: Date
  textos: TextosExport
}

/** Los textos `expl.*` del fichero con la `t()` del idioma activo. */
export function textosExport(t: T): TextosExport {
  return {
    fullFiltres: t('expl.full_filtres'),
    filtre: t('expl.filtre'),
    valor: t('expl.valor'),
    ordre: t('expl.ordre'),
    senseFiltres: t('expl.sense_filtres'),
    usIntern: t('expl.us_intern'),
    generat: (data) => t('expl.generat', { data }),
    nFiles: (n) => t('expl.n_files', { n }),
    pagina: (p, total) => t('expl.pagina', { p, total }),
  }
}

// ---------------------------------------------------------------------------
// Los valores
// ---------------------------------------------------------------------------

const DIA = /^(\d{4})-(\d{2})-(\d{2})$/

/** El día (`AAAA-MM-DD`, hora de Madrid) de una fecha, un día o un instante ISO; null si no lo es. */
export function diaExport(v: ValorExport): string | null {
  if (v === null || v === undefined || v === '') return null
  if (typeof v === 'string' && DIA.test(v)) return v
  const d = v instanceof Date ? v : typeof v === 'string' ? new Date(v) : null
  if (!d || Number.isNaN(d.getTime())) return null
  return new Intl.DateTimeFormat('en-CA', { timeZone: MADRID }).format(d)
}

/** `AAAA-MM-DD` → `dd/mm/aaaa`. */
function diaText(dia: string): string {
  const [a, m, d] = dia.split('-')
  return `${d}/${m}/${a}`
}

/** Un número de lo que llegue (los `numeric` de Postgres llegan como texto); null si no lo es. */
function comoNumero(v: ValorExport): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v)
    return Number.isFinite(n) ? n : null
  }
  return null
}

const esNumeric = (t: TipusColExport | undefined) => t === 'nombre' || t === 'kg' || t === 'euro'

/** El valor como se lee en el PDF (y en cualquier sitio en texto). Vacío → `''`. */
export function textValor<F>(col: ColExport<F>, f: F): string {
  const v = col.valor(f)
  if (v === null || v === undefined) return ''
  const tipus = col.tipus ?? 'text'
  if (tipus === 'data' || v instanceof Date) {
    const dia = diaExport(v)
    return dia ? diaText(dia) : String(v)
  }
  if (esNumeric(tipus)) {
    const n = comoNumero(v)
    if (n === null) return String(v)
    if (tipus === 'euro') return `${preu(n)} €`
    return nombre(n, 2)
  }
  return String(v)
}

// ---------------------------------------------------------------------------
// El Excel
// ---------------------------------------------------------------------------

/** Una celda con el formato de `write-excel-file`. */
export type CellaExport =
  | { value: string; fontWeight?: 'bold' }
  | { value: number; type: NumberConstructor; format?: string }
  | { value: Date; type: DateConstructor; format: string }
  | null

const FORMAT_TIPUS: Partial<Record<TipusColExport, string>> = {
  kg: '#,##0.00',
  euro: '#,##0.00 "€"',
}
const AMPLE_TIPUS: Record<TipusColExport, number> = { text: 24, nombre: 12, kg: 12, euro: 12, data: 12 }

const negreta = (value: string): CellaExport => ({ value, fontWeight: 'bold' })

/** Una celda del Excel con su tipo: números como número, fechas como fecha `dd/mm/yyyy`. */
export function cellaExcel<F>(col: ColExport<F>, f: F): CellaExport {
  const v = col.valor(f)
  if (v === null || v === undefined || v === '') return null
  const tipus = col.tipus ?? 'text'
  if (tipus === 'data' || v instanceof Date) {
    const dia = diaExport(v)
    if (!dia) return { value: String(v) }
    const [a, m, d] = dia.split('-').map(Number)
    return { value: new Date(Date.UTC(a, m - 1, d)), type: Date, format: 'dd/mm/yyyy' }
  }
  if (esNumeric(tipus)) {
    const n = comoNumero(v)
    if (n === null) return { value: String(v) }
    const format = col.formatExcel ?? FORMAT_TIPUS[tipus]
    return { value: n, type: Number, ...(format ? { format } : {}) }
  }
  return { value: String(v) }
}

/** La hoja de datos: [marca de uso interno], cabecera en negrita y una fila por fila. */
export function filesExcel<F>(def: DefExport<F>, files: readonly F[], ctx: ContextExport): CellaExport[][] {
  const cap = def.columnes.map((c) => negreta(c.capcalera))
  const cos = files.map((f) => def.columnes.map((c) => cellaExcel(c, f)))
  return def.usIntern ? [[negreta(ctx.textos.usIntern)], cap, ...cos] : [cap, ...cos]
}

/** La hoja «Filtres»: filtro y valor (o «sin filtros»), orden, fecha de generación y filas. */
export function fullaFiltresExport(def: Pick<DefExport<unknown>, 'titol' | 'usIntern'>, n: number, ctx: ContextExport): CellaExport[][] {
  const tx = ctx.textos
  const out: CellaExport[][] = []
  if (def.usIntern) out.push([negreta(tx.usIntern), null])
  out.push([negreta(def.titol), null])
  out.push([negreta(tx.filtre), negreta(tx.valor)])
  if (ctx.filtres.length === 0) out.push([{ value: tx.senseFiltres }, null])
  else for (const f of ctx.filtres) out.push([{ value: f.filtre }, { value: f.valor }])
  out.push([null, null])
  if (ctx.ordre) out.push([negreta(tx.ordre), { value: ctx.ordre }])
  out.push([{ value: tx.generat(textGenerat(ctx.generat)) }, null])
  out.push([{ value: tx.nFiles(n) }, null])
  return out
}

/** «01/12/2026, 10:05», la hora del navegador. */
export function textGenerat(d: Date): string {
  return dataHora(d.toISOString())
}

/** Un nombre de hoja válido para Excel: sin `[]:*?/\` y de 31 caracteres como mucho. */
export function nomFulla(s: string, alternatiu = 'Dades'): string {
  const net = s.replace(/[[\]:*?/\\]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^'+|'+$/g, '')
  return (net || alternatiu).slice(0, 31).trim()
}

/** Las dos hojas, con el formato de `writeXlsxFile` (sirve igual con el de Node y el del navegador). */
export function llibreExcel<F>(def: DefExport<F>, files: readonly F[], ctx: ContextExport) {
  const fullaDades = nomFulla(def.titol)
  let fullaFiltres = nomFulla(ctx.textos.fullFiltres, 'Filtres')
  if (fullaFiltres.toLowerCase() === fullaDades.toLowerCase()) fullaFiltres = nomFulla(`${fullaFiltres} (2)`)
  return [
    {
      sheet: fullaDades,
      data: filesExcel(def, files, ctx),
      columns: def.columnes.map((c) => ({ width: c.ampleExcel ?? AMPLE_TIPUS[c.tipus ?? 'text'] })),
      stickyRowsCount: def.usIntern ? 2 : 1,
    },
    {
      sheet: fullaFiltres,
      data: fullaFiltresExport(def, files.length, ctx),
      columns: [{ width: 32 }, { width: 60 }],
    },
  ]
}

/** El Excel, listo para descargar. Lanza si la librería no carga (el botón lo traduce). */
export async function blobExcelLlistat<F>(def: DefExport<F>, files: readonly F[], ctx: ContextExport): Promise<Blob> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  type Fulles = Parameters<typeof writeXlsxFile>[0]
  return await writeXlsxFile(llibreExcel(def, files, ctx) as unknown as Fulles).toBlob()
}

// ---------------------------------------------------------------------------
// El nombre del fichero y la carga de todas las páginas
// ---------------------------------------------------------------------------

/** `<nom>-AAAA-MM-DD.<ext>` (día local); con `usIntern`, `US-INTERN-<nom>-…`. */
export function nomFitxer(def: Pick<DefExport<unknown>, 'nom' | 'usIntern'>, ext: 'xlsx' | 'pdf', data: Date): string {
  const mes = String(data.getMonth() + 1).padStart(2, '0')
  const dia = String(data.getDate()).padStart(2, '0')
  const base = def.nom.replace(/[\\/:*?"<>|\s]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '') || 'llistat'
  return `${def.usIntern ? 'US-INTERN-' : ''}${base}-${data.getFullYear()}-${mes}-${dia}.${ext}`
}

export interface OpcionsCarrega {
  /** Filas por petición (el tope de la RPC: 5.000 en `sortides_llistat`, 500 en otras). */
  mida: number
  /** Tope de seguridad de filas. Si el resultado lo pasa, `null`: nunca un fichero a medias. */
  tope: number
}

/**
 * Todas las páginas de un listado de servidor, en su orden (el patrón de `carregaTotesSortides`).
 * `null` si falla alguna página o si hay más filas que `tope`: un fichero que dice «S'exportaran
 * N files» no puede salir con menos sin avisar.
 */
export async function carregaTot<F>(
  pagina: (limit: number, offset: number) => Promise<{ total: number; files: F[] } | null>,
  opts: OpcionsCarrega,
): Promise<F[] | null> {
  const mida = Math.max(1, Math.floor(opts.mida))
  const maxPagines = Math.ceil(opts.tope / mida) + 1
  const out: F[] = []
  for (let p = 0; p < maxPagines; p++) {
    let r: { total: number; files: F[] } | null
    try {
      r = await pagina(mida, p * mida)
    } catch {
      return null
    }
    if (!r) return null
    if (r.total > opts.tope) return null
    out.push(...r.files)
    if (out.length > opts.tope) return null
    if (r.files.length < mida || out.length >= r.total) return out
  }
  return null
}

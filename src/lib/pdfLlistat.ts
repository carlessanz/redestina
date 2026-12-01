// El PDF de un listado (Ofertes, Entrades i sortides, Interaccions, Entitats): A4 apaisado, la
// cabecera del documento en la primera página (título, «Generat el …», filas, filtros y orden),
// la tabla con su cabecera repetida en cada página, cebra suave y «Pàgina X de Y» al pie.
//
// DOS MITADES, A PROPÓSITO:
//   · `maquetaPdf()` es PURA: decide qué va en cada página y dónde, con una función de medida
//     inyectada. Se prueba en Vitest sin `pdf-lib` (`tests/pdfLlistat.test.ts`): ninguna fila
//     partida, cabecera en todas las páginas, filtros en la primera.
//   · `blobPdfLlistat()` dibuja esa maqueta con `pdf-lib`, que se carga con `import()` para que
//     vaya en un chunk aparte y solo lo descargue quien exporta.
//
// Inspirado en `supabase/functions/_shared/pdf/maquetador.ts` (corte por palabras, cabecera
// repetida, fila indivisible), pero NO lo importa: ese módulo es Deno (`npm:pdf-lib`) y
// `tests/puresa.test.ts` prohíbe importarlo desde `src/`. Aquí, Helvetica estándar (WinAnsi):
// todo texto pasa por `sanejaWinAnsi()` antes de medirse o dibujarse.
//
// Una fila NUNCA se parte entre páginas. Para que siempre quepa, una celda con más líneas de
// las que caben en una página se corta con «…» (no pasa con datos reales: haría falta una
// nota de miles de caracteres en una columna estrecha).

import type { ContextExport, DefExport } from './exportLlistat'
import { textGenerat, textValor } from './exportLlistat'
import { sanejaWinAnsi } from './winAnsi'

/** Más filas que esto no caben en un PDF razonable (unas 250 páginas): mejor el Excel. */
export const MAX_FILES_PDF = 5000

/** El listado pasa de `MAX_FILES_PDF`: el botón lo traduce con `expl.massa_pdf`. */
export class ErrorMassaFilesPdf extends Error {
  readonly n: number
  readonly max: number
  constructor(n: number, max = MAX_FILES_PDF) {
    super(`massa_files_pdf:${n}>${max}`)
    this.name = 'ErrorMassaFilesPdf'
    this.n = n
    this.max = max
  }
}

/** A4 apaisado, en puntos. */
export const PAGINA_PDF = { ample: 841.89, alt: 595.28 } as const

/** Las medidas de la maqueta, en puntos. */
export const MESURES_PDF = {
  marge: 32,
  /** Espacio reservado al pie (por debajo del cuerpo). */
  peu: 22,
  cos: 7.5,
  interlineat: 1.3,
  padding: 3.5,
  titol: 14,
  meta: 8.5,
  /** Líneas de filtros como máximo en la cabecera del documento. */
  maxLiniesFiltres: 14,
} as const

/** El ancho de un texto ya saneado, en la fuente normal o la negrita, a un tamaño. */
export type MesuraText = (text: string, negreta: boolean, mida: number) => number

export type EstilLinia = 'titol' | 'meta' | 'intern' | 'etiqueta' | 'filtre'

export interface LiniaDocument {
  text: string
  estil: EstilLinia
  negreta: boolean
  mida: number
  /** Distancia desde el borde superior de la página hasta la línea base. */
  y: number
}

export interface ColMaquetada {
  clau: string
  x: number
  ample: number
  alinea: 'esquerra' | 'dreta'
  /** La cabecera, ya partida en líneas. */
  capcalera: string[]
}

export interface FilaMaquetada {
  /** Posición en el listado (0 = la primera): la cebra va por ella, no por la página. */
  index: number
  /** Distancia desde el borde superior hasta el borde superior de la fila. */
  y: number
  alt: number
  celles: string[][]
}

export interface PaginaMaquetada {
  numero: number
  /** Solo en la primera: título, generación, filas, filtros y orden. */
  document: LiniaDocument[]
  /** Dónde empieza la cabecera de la tabla; null si en esta página no hay tabla. */
  yTaula: number | null
  files: FilaMaquetada[]
}

export interface MaquetaPdf {
  pagines: PaginaMaquetada[]
  columnes: ColMaquetada[]
  altCapcaleraTaula: number
  altLinia: number
  /** Los textos del pie, ya saneados. */
  peu: { esquerra: string; intern: boolean; pagina: (p: number) => string }
}

const ELLIPSIS = '…'

/** Mide palabra a palabra con caché (las mismas palabras se repiten mucho en una tabla). */
function creaMesura(mesura: MesuraText) {
  const cache = new Map<string, number>()
  const atom = (s: string, negreta: boolean, mida: number) => {
    const k = `${negreta ? 1 : 0}|${mida}|${s}`
    let w = cache.get(k)
    if (w === undefined) { w = mesura(s, negreta, mida); cache.set(k, w) }
    return w
  }
  return (text: string, negreta: boolean, mida: number): number => {
    if (!text) return 0
    if (!text.includes(' ')) return atom(text, negreta, mida)
    const trossos = text.split(' ')
    let total = atom(' ', negreta, mida) * (trossos.length - 1)
    for (const t of trossos) if (t) total += atom(t, negreta, mida)
    return total
  }
}

type Mesura = ReturnType<typeof creaMesura>

/**
 * Parte un texto (ya saneado, con `\n` posibles) en líneas que caben en `ample`. Una palabra
 * más ancha que la caja se parte por caracteres: mejor un corte feo que salirse del margen.
 */
export function parteixText(text: string, ample: number, negreta: boolean, mida: number, mesura: MesuraText): string[] {
  return parteix(text, ample, negreta, mida, creaMesura(mesura))
}

function parteix(text: string, ample: number, negreta: boolean, mida: number, m: Mesura): string[] {
  if (!text) return ['']
  const out: string[] = []
  for (const paragraf of text.split('\n')) {
    let linia = ''
    for (const paraula of paragraf.split(/\s+/).filter((p) => p !== '')) {
      const prova = linia ? `${linia} ${paraula}` : paraula
      if (m(prova, negreta, mida) <= ample) { linia = prova; continue }
      if (linia) out.push(linia)
      if (m(paraula, negreta, mida) <= ample) { linia = paraula; continue }
      let tros = ''
      for (const car of paraula) {
        if (tros && m(tros + car, negreta, mida) > ample) { out.push(tros); tros = car } else tros += car
      }
      linia = tros
    }
    out.push(linia)
  }
  return out
}

/** Deja `linies` en `max` como mucho; la última acaba en «…» y cabe en `ample`. */
function retalla(linies: string[], max: number, ample: number, negreta: boolean, mida: number, m: Mesura): string[] {
  if (linies.length <= max) return linies
  const out = linies.slice(0, Math.max(1, max))
  let darrera = out[out.length - 1]
  while (darrera && m(darrera + ELLIPSIS, negreta, mida) > ample) darrera = darrera.slice(0, -1)
  out[out.length - 1] = darrera + ELLIPSIS
  return out
}

/**
 * La maqueta del PDF: qué va en cada página y dónde. Pura: solo necesita saber medir.
 * Todas las coordenadas `y` cuentan desde el borde SUPERIOR de la página.
 */
export function maquetaPdf<F>(
  def: DefExport<F>, files: readonly F[], ctx: ContextExport, mesura: MesuraText,
): MaquetaPdf {
  const M = MESURES_PDF
  const m = creaMesura(mesura)
  const tx = ctx.textos
  const ampleUtil = PAGINA_PDF.ample - M.marge * 2
  const limit = PAGINA_PDF.alt - M.marge - M.peu
  const altLinia = M.cos * M.interlineat

  // --- Las columnas: anchos por `pdf.pes` sobre el ancho útil ---
  const cols = def.columnes.filter((c) => c.pdf && c.pdf.pes > 0)
  const pesTotal = cols.reduce((s, c) => s + (c.pdf?.pes ?? 0), 0) || 1
  let x = M.marge
  const columnes: ColMaquetada[] = cols.map((c) => {
    const ample = ((c.pdf?.pes ?? 0) / pesTotal) * ampleUtil
    const col: ColMaquetada = {
      clau: c.clau,
      x,
      ample,
      alinea: c.pdf?.alinea ?? 'esquerra',
      capcalera: parteix(sanejaWinAnsi(c.capcalera, { salts: true }), ample - M.padding * 2, true, M.cos, m),
    }
    x += ample
    return col
  })
  const liniesCap = Math.max(1, ...columnes.map((c) => c.capcalera.length))
  const altCapcaleraTaula = liniesCap * altLinia + M.padding * 2
  // Lo que cabe como mucho en una celda para que la fila quepa en una página con su cabecera.
  const maxLiniesCella = Math.max(1, Math.floor((limit - M.marge - altCapcaleraTaula - M.padding * 2) / altLinia))

  // --- La cabecera del documento (primera página) ---
  const document: LiniaDocument[] = []
  let y: number = M.marge
  const afegeix = (text: string, estil: EstilLinia, negreta: boolean, mida: number, interlinia = 1.35) => {
    y += mida
    document.push({ text, estil, negreta, mida, y })
    y += mida * (interlinia - 1)
  }
  for (const l of parteix(sanejaWinAnsi(def.titol), ampleUtil, true, M.titol, m)) afegeix(l, 'titol', true, M.titol, 1.25)
  y += 2
  const meta = `${tx.generat(textGenerat(ctx.generat))} · ${tx.nFiles(files.length)}`
  afegeix(sanejaWinAnsi(meta), 'meta', false, M.meta)
  if (def.usIntern) {
    for (const l of parteix(sanejaWinAnsi(tx.usIntern), ampleUtil, true, M.meta, m)) afegeix(l, 'intern', true, M.meta)
  }
  y += 4
  afegeix(sanejaWinAnsi(tx.fullFiltres), 'etiqueta', true, M.meta)
  const textFiltres = ctx.filtres.length === 0
    ? [sanejaWinAnsi(tx.senseFiltres)]
    : ctx.filtres.map((f) => sanejaWinAnsi(`${f.filtre}: ${f.valor}`))
  const liniesFiltres = textFiltres.flatMap((t) => parteix(t, ampleUtil, false, M.meta, m))
  for (const l of retalla(liniesFiltres, M.maxLiniesFiltres, ampleUtil, false, M.meta, m)) afegeix(l, 'filtre', false, M.meta)
  if (ctx.ordre) {
    y += 2
    const ordre = sanejaWinAnsi(`${tx.ordre}: ${ctx.ordre}`)
    for (const l of parteix(ordre, ampleUtil, false, M.meta, m)) afegeix(l, 'filtre', false, M.meta)
  }
  y += 8

  // --- La tabla ---
  const pagines: PaginaMaquetada[] = [{ numero: 1, document, yTaula: null, files: [] }]
  let actual = pagines[0]
  const obreTaula = (pag: PaginaMaquetada, yInici: number) => {
    pag.yTaula = yInici
    return yInici + altCapcaleraTaula
  }
  const novaPagina = () => {
    actual = { numero: pagines.length + 1, document: [], yTaula: null, files: [] }
    pagines.push(actual)
    y = obreTaula(actual, M.marge)
  }

  const filesMaq = files.map((f, index) => {
    const celles = cols.map((c, i) => {
      const ample = columnes[i].ample - M.padding * 2
      const linies = parteix(sanejaWinAnsi(textValor(c, f), { salts: true }), ample, false, M.cos, m)
      return retalla(linies, maxLiniesCella, ample, false, M.cos, m)
    })
    const linies = Math.max(1, ...celles.map((c) => c.length))
    return { index, celles, alt: linies * altLinia + M.padding * 2 }
  })

  // En la primera página, la tabla empieza tras la cabecera solo si cabe con su primera fila
  // (una cabecera de tabla sola al pie obliga a pasar página para saber qué es cada columna).
  const primera = filesMaq[0]?.alt ?? 0
  if (y + altCapcaleraTaula + primera <= limit) y = obreTaula(actual, y)
  else novaPagina()

  for (const fila of filesMaq) {
    if (y + fila.alt > limit && actual.files.length > 0) novaPagina()
    actual.files.push({ index: fila.index, y, alt: fila.alt, celles: fila.celles })
    y += fila.alt
  }

  const total = pagines.length
  return {
    pagines,
    columnes,
    altCapcaleraTaula,
    altLinia,
    peu: {
      esquerra: sanejaWinAnsi(def.usIntern ? tx.usIntern : def.titol),
      intern: !!def.usIntern,
      pagina: (p) => sanejaWinAnsi(tx.pagina(p, total)),
    },
  }
}

// ---------------------------------------------------------------------------
// El dibujo (pdf-lib, carga diferida)
// ---------------------------------------------------------------------------

/** Colores de `design/tokens.json` (en 0-255), los mismos que `COLORES` del maquetador del servidor. */
const TOKENS = {
  verde: [78, 107, 69], // color.marca.verde
  verdeOscuro: [62, 81, 57], // color.marca.verde-oscuro
  verdeSuave: [228, 234, 223], // color.neutro.verde-suave
  crema: [245, 241, 234], // color.marca.crema (cebra)
  crema100: [235, 230, 218], // color.neutro.crema-100 (separadores)
  negro: [29, 29, 27], // color.marca.negro
  verdeGris: [95, 107, 90], // color.neutro.verde-gris (texto secundario)
  errorTexto: [179, 38, 30], // color.semantico.error.texto (la marca de uso interno: rojo, no coral)
  errorFondo: [251, 228, 224], // color.semantico.error.fondo
} as const satisfies Record<string, readonly [number, number, number]>

/** El PDF del listado. Lanza `ErrorMassaFilesPdf` por encima de `MAX_FILES_PDF`. */
export async function blobPdfLlistat<F>(def: DefExport<F>, files: readonly F[], ctx: ContextExport): Promise<Blob> {
  if (files.length > MAX_FILES_PDF) throw new ErrorMassaFilesPdf(files.length)
  const bytes = await bytesPdfLlistat(def, files, ctx)
  return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' })
}

/** Los bytes del PDF (lo que envuelve `blobPdfLlistat`; las pruebas lo leen con `PDFDocument.load`). */
export async function bytesPdfLlistat<F>(def: DefExport<F>, files: readonly F[], ctx: ContextExport): Promise<Uint8Array> {
  if (files.length > MAX_FILES_PDF) throw new ErrorMassaFilesPdf(files.length)
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib')
  const doc = await PDFDocument.create()
  const normal = await doc.embedFont(StandardFonts.Helvetica)
  const negreta = await doc.embedFont(StandardFonts.HelveticaBold)
  const font = (b: boolean) => (b ? negreta : normal)
  const color = (k: keyof typeof TOKENS) => rgb(TOKENS[k][0] / 255, TOKENS[k][1] / 255, TOKENS[k][2] / 255)

  const maq = maquetaPdf(def, files, ctx, (t, b, mida) => font(b).widthOfTextAtSize(t, mida))
  const M = MESURES_PDF
  const { ample: W, alt: H } = PAGINA_PDF
  const ampleUtil = W - M.marge * 2
  const xText = (col: { x: number; ample: number; alinea: 'esquerra' | 'dreta' }, text: string, b: boolean, mida: number) =>
    col.alinea === 'dreta'
      ? col.x + col.ample - M.padding - font(b).widthOfTextAtSize(text, mida)
      : col.x + M.padding

  doc.setTitle(sanejaWinAnsi(def.titol))
  doc.setCreator('Redestina')
  doc.setProducer('Redestina')
  doc.setCreationDate(ctx.generat)

  const COLOR_LINIA: Record<string, keyof typeof TOKENS> = {
    titol: 'verde', meta: 'verdeGris', intern: 'errorTexto', etiqueta: 'verdeOscuro', filtre: 'negro',
  }

  for (const pag of maq.pagines) {
    const p = doc.addPage([W, H])

    for (const l of pag.document) {
      p.drawText(l.text, { x: M.marge, y: H - l.y, size: l.mida, font: font(l.negreta), color: color(COLOR_LINIA[l.estil]) })
    }

    if (pag.yTaula !== null) {
      // Cabecera de la tabla, repetida en cada página.
      p.drawRectangle({ x: M.marge, y: H - pag.yTaula - maq.altCapcaleraTaula, width: ampleUtil, height: maq.altCapcaleraTaula, color: color('verdeSuave') })
      for (const c of maq.columnes) {
        c.capcalera.forEach((linia, i) => {
          if (!linia) return
          p.drawText(linia, {
            x: xText(c, linia, true, M.cos),
            y: H - pag.yTaula! - M.padding - M.cos - i * maq.altLinia,
            size: M.cos, font: negreta, color: color('verdeOscuro'),
          })
        })
      }
    }

    for (const f of pag.files) {
      if (f.index % 2 === 1) {
        p.drawRectangle({ x: M.marge, y: H - f.y - f.alt, width: ampleUtil, height: f.alt, color: color('crema') })
      }
      f.celles.forEach((linies, i) => {
        const c = maq.columnes[i]
        linies.forEach((linia, j) => {
          if (!linia) return
          p.drawText(linia, {
            x: xText(c, linia, false, M.cos),
            y: H - f.y - M.padding - M.cos - j * maq.altLinia,
            size: M.cos, font: normal, color: color('negro'),
          })
        })
      })
      p.drawLine({
        start: { x: M.marge, y: H - f.y - f.alt }, end: { x: M.marge + ampleUtil, y: H - f.y - f.alt },
        thickness: 0.5, color: color('crema100'),
      })
    }

    // El pie: a la izquierda el título (o la marca de uso interno, bien visible); a la derecha, la página.
    const yPeu = M.marge - 6
    const textPagina = maq.peu.pagina(pag.numero)
    const ampleNum = normal.widthOfTextAtSize(textPagina, 7.5)
    p.drawText(textPagina, { x: W - M.marge - ampleNum, y: yPeu, size: 7.5, font: normal, color: color('verdeGris') })
    if (maq.peu.intern) {
      const mida = 8
      const ampleMax = ampleUtil - ampleNum - 16
      let marca = maq.peu.esquerra
      while (marca && negreta.widthOfTextAtSize(marca, mida) > ampleMax - 8) marca = marca.slice(0, -1)
      const ampleMarca = negreta.widthOfTextAtSize(marca, mida)
      p.drawRectangle({ x: M.marge - 4, y: yPeu - 4, width: ampleMarca + 8, height: mida + 7, color: color('errorFondo'), borderColor: color('errorTexto'), borderWidth: 0.75 })
      p.drawText(marca, { x: M.marge, y: yPeu, size: mida, font: negreta, color: color('errorTexto') })
    } else {
      let titol = maq.peu.esquerra
      const ampleMax = ampleUtil - ampleNum - 16
      while (titol && normal.widthOfTextAtSize(titol, 7.5) > ampleMax) titol = titol.slice(0, -1)
      p.drawText(titol, { x: M.marge, y: yPeu, size: 7.5, font: normal, color: color('verdeGris') })
    }
  }

  return await doc.save()
}

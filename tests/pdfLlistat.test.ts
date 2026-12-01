// El PDF de un listado (01-12-2026): la maqueta pura (ninguna fila partida, cabecera de tabla en
// todas las páginas, filtros en la primera) y el fichero de verdad con pdf-lib.

import { describe, expect, it } from 'vitest'
import { PDFDocument } from 'pdf-lib'
import type { ColExport, ContextExport, DefExport } from '../src/lib/exportLlistat'
import {
  ErrorMassaFilesPdf, MAX_FILES_PDF, MESURES_PDF, PAGINA_PDF, blobPdfLlistat, bytesPdfLlistat, maquetaPdf, parteixText,
} from '../src/lib/pdfLlistat'

interface Fila { n: number; nom: string; kg: number; data: string; nota: string }

const COLS: ColExport<Fila>[] = [
  { clau: 'n', capcalera: 'Núm.', valor: (f) => f.n, tipus: 'nombre', pdf: { pes: 0.6, alinea: 'dreta' } },
  { clau: 'nom', capcalera: 'Organització receptora o ofertant', valor: (f) => f.nom, pdf: { pes: 3 } },
  { clau: 'kg', capcalera: 'Kg', valor: (f) => f.kg, tipus: 'kg', pdf: { pes: 1, alinea: 'dreta' } },
  { clau: 'data', capcalera: 'Data', valor: (f) => f.data, tipus: 'data', pdf: { pes: 1.2 } },
  { clau: 'nota', capcalera: 'Observacions', valor: (f) => f.nota, pdf: { pes: 5 } },
  { clau: 'nomes_excel', capcalera: 'Només Excel', valor: () => 'x' },
]
const DEF: DefExport<Fila> = { nom: 'interaccions', titol: 'Interaccions de l’equip · Història', columnes: COLS }

const CTX: ContextExport = {
  filtres: [
    { filtre: 'Estat', valor: 'Publicada, Parcial, Pendent de validació' },
    { filtre: 'Comarca', valor: 'Baix Llobregat, Vallès Occidental, Maresme' },
  ],
  ordre: 'Data (més recent primer)',
  generat: new Date(2026, 11, 1, 10, 5),
  textos: {
    fullFiltres: 'Filtres', filtre: 'Filtre', valor: 'Valor', ordre: 'Ordre', senseFiltres: 'Sense filtres: totes les files',
    usIntern: 'ÚS INTERN · conté notes internes · no compartir amb entitats', generat: (d) => `Generat el ${d}`,
    nFiles: (n) => `${n} files`, pagina: (p, t) => `Pàgina ${p} de ${t}`,
  },
}

const LLARG = 'Recollida a l’hort de can Puig: tomàquet de penjar, carbassó i albergínia. ' +
  'L’entitat demana caixes retornables \u{1f345}; s’acorda passar dijous a les 9.30 h — «sense falta». '

function files(n: number): Fila[] {
  return Array.from({ length: n }, (_, i) => ({
    n: i + 1,
    nom: i % 7 === 0 ? 'Associació de Veïns i Veïnes del Barri de Sant Pere, Santa Caterina i la Ribera' : `Entitat ${i + 1} — Çà i là`,
    kg: 1000 + i * 12.5,
    data: '2026-11-30',
    nota: i % 5 === 0 ? LLARG.repeat(1 + (i % 3)) : 'D’acord.',
  }))
}

// Medida aproximada (Helvetica ≈ 0,5 em de media): la maqueta no necesita pdf-lib para probarse.
const mesura = (t: string, negreta: boolean, mida: number) => t.length * mida * (negreta ? 0.56 : 0.5)

describe('maquetaPdf (pura)', () => {
  const FILES = files(120)
  const maq = maquetaPdf(DEF, FILES, CTX, mesura)
  const limit = PAGINA_PDF.alt - MESURES_PDF.marge - MESURES_PDF.peu

  it('varias páginas y todas las filas, en orden, una sola vez', () => {
    expect(maq.pagines.length).toBeGreaterThan(1)
    const index = maq.pagines.flatMap((p) => p.files.map((f) => f.index))
    expect(index).toEqual(FILES.map((_, i) => i))
  })

  it('ninguna fila partida: cada una cabe entera en su página, sin solaparse', () => {
    for (const p of maq.pagines) {
      let fons = (p.yTaula ?? 0) + maq.altCapcaleraTaula
      for (const f of p.files) {
        expect(f.y).toBeGreaterThanOrEqual(fons - 0.001)
        expect(f.y + f.alt).toBeLessThanOrEqual(limit + 0.001)
        fons = f.y + f.alt
      }
    }
  })

  it('la cabecera de la tabla en TODAS las páginas con filas', () => {
    for (const p of maq.pagines) if (p.files.length > 0) expect(p.yTaula).not.toBeNull()
  })

  it('solo las columnas con `pdf`, con anchos por peso sobre el ancho útil', () => {
    expect(maq.columnes.map((c) => c.clau)).toEqual(['n', 'nom', 'kg', 'data', 'nota'])
    const total = maq.columnes.reduce((s, c) => s + c.ample, 0)
    expect(total).toBeCloseTo(PAGINA_PDF.ample - MESURES_PDF.marge * 2, 3)
    expect(maq.columnes[4].ample / maq.columnes[1].ample).toBeCloseTo(5 / 3, 5)
  })

  it('la cabecera del documento, solo en la primera: título, generación, filas, filtros y orden', () => {
    const textos = maq.pagines[0].document.map((l) => l.text)
    expect(textos[0]).toContain('Interaccions')
    expect(textos.some((t) => t.includes('Generat el 01/12/2026') && t.includes('120 files'))).toBe(true)
    expect(textos).toContain('Filtres')
    expect(textos.some((t) => t.startsWith('Estat: Publicada'))).toBe(true)
    expect(textos.some((t) => t.startsWith('Comarca: Baix Llobregat'))).toBe(true)
    expect(textos).toContain('Ordre: Data (més recent primer)')
    for (const p of maq.pagines.slice(1)) expect(p.document).toEqual([])
    // La tabla empieza por debajo de la cabecera del documento.
    const ultima = maq.pagines[0].document.at(-1)!
    expect(maq.pagines[0].yTaula!).toBeGreaterThan(ultima.y)
  })

  it('sin filtros lo dice; el emoji no llega al PDF', () => {
    const m = maquetaPdf(DEF, files(6), { ...CTX, filtres: [], ordre: undefined }, mesura)
    expect(m.pagines[0].document.map((l) => l.text)).toContain('Sense filtres: totes les files')
    const tot = m.pagines.flatMap((p) => p.files.flatMap((f) => f.celles.flat())).join(' ')
    expect(tot).not.toMatch(/\p{Extended_Pictographic}/u)
    expect(tot).toContain('tomàquet')
  })

  it('una celda enorme se corta con «…» para que la fila quepa en una página', () => {
    const enorme: Fila = { n: 1, nom: 'X', kg: 1, data: '2026-11-30', nota: LLARG.repeat(80) }
    const m = maquetaPdf(DEF, [enorme], CTX, mesura)
    const f = m.pagines.flatMap((p) => p.files)[0]
    expect(f.y + f.alt).toBeLessThanOrEqual(limit + 0.001)
    expect(f.celles[4].at(-1)!.endsWith('…')).toBe(true)
  })

  it('usIntern: la marca en la cabecera y en el pie de cada página', () => {
    const m = maquetaPdf({ ...DEF, usIntern: true }, files(120), CTX, mesura)
    expect(m.peu.intern).toBe(true)
    expect(m.peu.esquerra).toBe(CTX.textos.usIntern)
    expect(m.pagines[0].document.some((l) => l.estil === 'intern')).toBe(true)
    expect(m.peu.pagina(2)).toBe(`Pàgina 2 de ${m.pagines.length}`)
  })

  it('cero filas: una página con la cabecera de la tabla', () => {
    const m = maquetaPdf(DEF, [], CTX, mesura)
    expect(m.pagines).toHaveLength(1)
    expect(m.pagines[0].yTaula).not.toBeNull()
  })

  it('parteixText: por palabras y, si una no cabe, por caracteres', () => {
    expect(parteixText('aa bb cc', 20, false, 10, mesura)).toEqual(['aa', 'bb', 'cc'])
    expect(parteixText('aaaaaaaaaa', 20, false, 10, mesura)).toEqual(['aaaa', 'aaaa', 'aa'])
    expect(parteixText('a\nb', 100, false, 10, mesura)).toEqual(['a', 'b'])
  })
})

describe('el PDF de verdad (pdf-lib)', () => {
  it('120 filas con textos largos, acentos y emojis: varias páginas y se vuelve a abrir', async () => {
    const bytes = await bytesPdfLlistat({ ...DEF, usIntern: true }, files(120), CTX)
    const doc = await PDFDocument.load(bytes)
    expect(doc.getPageCount()).toBeGreaterThan(1)
    const [w, h] = [doc.getPage(0).getWidth(), doc.getPage(0).getHeight()]
    expect(w).toBeGreaterThan(h) // apaisado
    expect(doc.getTitle()).toContain('Interaccions')
  })

  it('blob con tipo PDF', async () => {
    const blob = await blobPdfLlistat(DEF, files(3), CTX)
    expect(blob.type).toBe('application/pdf')
    expect(blob.size).toBeGreaterThan(1000)
  })

  it('por encima del tope lanza ErrorMassaFilesPdf (sin generar nada)', async () => {
    const massa = new Array(MAX_FILES_PDF + 1) as Fila[]
    await expect(blobPdfLlistat(DEF, massa, CTX)).rejects.toBeInstanceOf(ErrorMassaFilesPdf)
    try { await blobPdfLlistat(DEF, massa, CTX) } catch (e) {
      expect((e as ErrorMassaFilesPdf).n).toBe(MAX_FILES_PDF + 1)
      expect((e as ErrorMassaFilesPdf).max).toBe(MAX_FILES_PDF)
    }
  })
})

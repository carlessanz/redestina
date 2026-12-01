// Exportación genérica de listados (01-12-2026): el Excel (celdas con su tipo, hoja «Filtres»,
// marca de uso interno), el nombre del fichero y la carga de todas las páginas.

import { describe, expect, it } from 'vitest'
import readXlsxFile from 'read-excel-file/node'
import writeXlsxFile from 'write-excel-file/node'
import {
  carregaTot, cellaExcel, diaExport, filesExcel, fullaFiltresExport, llibreExcel, nomFitxer, nomFulla, textValor,
  type ColExport, type ContextExport, type DefExport,
} from '../src/lib/exportLlistat'

interface Fila { id: string; nom: string; kg: number | string | null; preu: number | null; data: string | null; nota: string }

const COLS: ColExport<Fila>[] = [
  { clau: 'id', capcalera: 'Oferta', valor: (f) => f.id, pdf: { pes: 2 } },
  { clau: 'nom', capcalera: 'Ofertant', valor: (f) => f.nom, pdf: { pes: 3 } },
  { clau: 'kg', capcalera: 'Kg', valor: (f) => f.kg, tipus: 'kg', pdf: { pes: 1, alinea: 'dreta' } },
  { clau: 'preu', capcalera: 'Preu', valor: (f) => f.preu, tipus: 'euro', pdf: { pes: 1, alinea: 'dreta' } },
  { clau: 'data', capcalera: 'Data', valor: (f) => f.data, tipus: 'data', pdf: { pes: 1.2 } },
  { clau: 'nota', capcalera: 'Nota', valor: (f) => f.nota },
]
const DEF: DefExport<Fila> = { nom: 'ofertes', titol: 'Ofertes', columnes: COLS }
const DEF_INTERN: DefExport<Fila> = { ...DEF, nom: 'interaccions', titol: 'Interaccions', usIntern: true }

const CTX: ContextExport = {
  filtres: [{ filtre: 'Estat', valor: 'Publicada, Parcial' }, { filtre: 'Producte', valor: 'Tomàquet' }],
  ordre: 'Data (més recent primer)',
  generat: new Date(2026, 11, 1, 10, 5),
  textos: {
    fullFiltres: 'Filtres', filtre: 'Filtre', valor: 'Valor', ordre: 'Ordre', senseFiltres: 'Sense filtres: totes les files',
    usIntern: 'ÚS INTERN · conté notes internes', generat: (d) => `Generat el ${d}`,
    nFiles: (n) => (n === 1 ? '1 fila' : `${n} files`), pagina: (p, t) => `Pàgina ${p} de ${t}`,
  },
}

const FILES: Fila[] = [
  { id: 'E-261201-AAA-BBB-1', nom: 'Cal Pagès', kg: 1320.5, preu: 0.45, data: '2026-11-30', nota: 'Tot bé' },
  { id: 'E-261201-AAA-BBB-2', nom: 'Hort de l’Àvia', kg: '12.75', preu: null, data: '2026-11-30T23:30:00Z', nota: '' },
  { id: 'E-261201-AAA-BBB-3', nom: 'Sense dades', kg: null, preu: null, data: null, nota: 'x' },
]

describe('valores', () => {
  it('diaExport: día, instante (hora de Madrid) y fecha', () => {
    expect(diaExport('2026-11-30')).toBe('2026-11-30')
    // 23:30 UTC del 30-11 es ya el 1-12 en Madrid.
    expect(diaExport('2026-11-30T23:30:00Z')).toBe('2026-12-01')
    expect(diaExport(new Date(Date.UTC(2026, 0, 5, 12)))).toBe('2026-01-05')
    expect(diaExport('no és data')).toBeNull()
    expect(diaExport(null)).toBeNull()
  })

  it('cellaExcel: número como número, fecha como fecha, vacío como null', () => {
    expect(cellaExcel(COLS[2], FILES[0])).toEqual({ value: 1320.5, type: Number, format: '#,##0.00' })
    // Un `numeric` que llega como texto se convierte.
    expect(cellaExcel(COLS[2], FILES[1])).toEqual({ value: 12.75, type: Number, format: '#,##0.00' })
    expect(cellaExcel(COLS[3], FILES[0])).toEqual({ value: 0.45, type: Number, format: '#,##0.00 "€"' })
    expect(cellaExcel(COLS[4], FILES[0])).toEqual({ value: new Date(Date.UTC(2026, 10, 30)), type: Date, format: 'dd/mm/yyyy' })
    expect(cellaExcel(COLS[2], FILES[2])).toBeNull()
    expect(cellaExcel(COLS[5], FILES[1])).toBeNull()
    expect(cellaExcel({ ...COLS[2], formatExcel: '0.0000' }, FILES[0])).toEqual({ value: 1320.5, type: Number, format: '0.0000' })
  })

  it('textValor: como se lee en el PDF', () => {
    expect(textValor(COLS[2], FILES[0])).toBe('1.320,5')
    expect(textValor(COLS[3], FILES[0])).toBe('0,45 €')
    expect(textValor(COLS[4], FILES[0])).toBe('30/11/2026')
    expect(textValor(COLS[4], FILES[1])).toBe('01/12/2026')
    expect(textValor(COLS[2], FILES[2])).toBe('')
  })
})

describe('el Excel', () => {
  it('hoja de datos: cabecera en negrita y una fila por fila', () => {
    const d = filesExcel(DEF, FILES, CTX)
    expect(d).toHaveLength(1 + FILES.length)
    expect(d[0][0]).toEqual({ value: 'Oferta', fontWeight: 'bold' })
    expect(d[1][1]).toEqual({ value: 'Cal Pagès' })
  })

  it('con usIntern, la PRIMERA fila es la marca', () => {
    const d = filesExcel(DEF_INTERN, FILES, CTX)
    expect(d[0]).toEqual([{ value: CTX.textos.usIntern, fontWeight: 'bold' }])
    expect(d[1][0]).toEqual({ value: 'Oferta', fontWeight: 'bold' })
    expect(d).toHaveLength(2 + FILES.length)
  })

  it('hoja «Filtres»: filtros, orden, generación y filas; sin filtros, el texto que lo dice', () => {
    const f = fullaFiltresExport(DEF, 3, CTX)
    const textos = f.flat().filter((c) => c !== null).map((c) => String(c!.value))
    expect(textos).toEqual(expect.arrayContaining(['Estat', 'Publicada, Parcial', 'Producte', 'Tomàquet', 'Ordre',
      'Data (més recent primer)', '3 files']))
    expect(textos.some((t) => t.startsWith('Generat el 01/12/2026'))).toBe(true)
    const buit = fullaFiltresExport(DEF, 0, { ...CTX, filtres: [], ordre: undefined })
    expect(buit.flat().some((c) => c?.value === CTX.textos.senseFiltres)).toBe(true)
    expect(buit.flat().some((c) => c?.value === 'Ordre')).toBe(false)
  })

  it('nombre de hoja válido para Excel', () => {
    expect(nomFulla('Entrades i sortides: envasos pendents de retorn [2026]')).toBe('Entrades i sortides envasos pen')
    expect(nomFulla('  ')).toBe('Dades')
  })

  it('un .xlsx de verdad: dos hojas, tipos y marca de uso interno', async () => {
    const buffer = await writeXlsxFile(llibreExcel(DEF_INTERN, FILES, CTX) as never).toBuffer()
    const fulles = await readXlsxFile(buffer)
    expect(fulles.map((f) => f.sheet)).toEqual(['Interaccions', 'Filtres'])
    const [dades, filtres] = fulles
    expect(dades.data[0][0]).toBe(CTX.textos.usIntern)
    expect(dades.data[1].slice(0, 5)).toEqual(['Oferta', 'Ofertant', 'Kg', 'Preu', 'Data'])
    expect(dades.data[2][2]).toBe(1320.5)
    expect(dades.data[2][4]).toEqual(new Date(Date.UTC(2026, 10, 30)))
    expect(dades.data[3][2]).toBe(12.75)
    expect(dades.data).toHaveLength(2 + FILES.length)
    expect(filtres.data[0][0]).toBe(CTX.textos.usIntern)
  })
})

describe('nomFitxer', () => {
  it('<nom>-AAAA-MM-DD.<ext>; con usIntern, prefijo US-INTERN-', () => {
    const d = new Date(2026, 11, 1, 23, 50)
    expect(nomFitxer(DEF, 'xlsx', d)).toBe('ofertes-2026-12-01.xlsx')
    expect(nomFitxer(DEF_INTERN, 'pdf', d)).toBe('US-INTERN-interaccions-2026-12-01.pdf')
    expect(nomFitxer({ nom: 'entrades i/sortides' }, 'pdf', d)).toBe('entrades-i-sortides-2026-12-01.pdf')
  })
})

describe('carregaTot', () => {
  const DADES = Array.from({ length: 23 }, (_, i) => i)
  const servidor = (crides: number[][]) => async (limit: number, offset: number) => {
    crides.push([limit, offset])
    return { total: DADES.length, files: DADES.slice(offset, offset + limit) }
  }

  it('lee todas las páginas en orden', async () => {
    const crides: number[][] = []
    expect(await carregaTot(servidor(crides), { mida: 10, tope: 1000 })).toEqual(DADES)
    expect(crides).toEqual([[10, 0], [10, 10], [10, 20]])
  })

  it('para justo cuando llega al total (página exacta)', async () => {
    const crides: number[][] = []
    const r = await carregaTot(async (l, o) => { crides.push([l, o]); return { total: 20, files: DADES.slice(o, Math.min(o + l, 20)) } }, { mida: 10, tope: 100 })
    expect(r).toHaveLength(20)
    expect(crides).toHaveLength(2)
  })

  it('null si falla una página (null o excepción)', async () => {
    expect(await carregaTot(async (l, o) => (o === 10 ? null : { total: 23, files: DADES.slice(o, o + l) }), { mida: 10, tope: 100 })).toBeNull()
    expect(await carregaTot(async () => { throw new Error('xarxa') }, { mida: 10, tope: 100 })).toBeNull()
  })

  it('null si pasa del tope: nunca un fichero a medias', async () => {
    expect(await carregaTot(servidor([]), { mida: 10, tope: 15 })).toBeNull()
    // Un servidor que miente con el total tampoco hace un bucle infinito.
    const r = await carregaTot(async (l) => ({ total: 5, files: Array.from({ length: l }, () => 0) }), { mida: 10, tope: 30 })
    expect(r).toHaveLength(10)
  })

  it('vacío', async () => {
    expect(await carregaTot(async () => ({ total: 0, files: [] }), { mida: 10, tope: 10 })).toEqual([])
  })
})

// El orden por columna de las tablas (`src/lib/ordreTaula.ts`, 01-12-2026). Lo que se fija:
// el primer clic según el tipo, que el segundo invierte, que los vacíos van al final en los dos
// sentidos, que el orden es estable, que una columna con orden propio lo usa, y cómo se lee y
// se escribe el orden en la URL (`col.dir`, con valores viejos) y para el servidor (`col_dir`).

import { describe, expect, it } from 'vitest'
import {
  aParamOrdre, aParamServidor, alterna, llegeixOrdreUrl, mateixOrdre, ordenaFiles, primerDe,
  type ColOrdre, type Ordre,
} from '../src/lib/ordreTaula'
import { ordenaPerDisponibilitat } from '../src/lib/filtres'

interface Fila {
  id: string
  nom: string | null
  kg: number | null
  data: string | null
}

const COLS: ColOrdre<Fila>[] = [
  { col: 'nom', tipus: 'text' },
  { col: 'kg', tipus: 'nombre' },
  { col: 'data', tipus: 'data' },
  { col: 'kg_asc', tipus: 'nombre', valor: (f) => f.kg, primer: 'asc' },
]

const FILES: Fila[] = [
  { id: 'a', nom: 'Pere', kg: 10, data: '2026-03-01' },
  { id: 'b', nom: null, kg: null, data: null },
  { id: 'c', nom: 'Àngel', kg: 200, data: '2026-01-15' },
  { id: 'd', nom: '', kg: 10, data: '' },
  { id: 'e', nom: 'pere', kg: 3, data: '2026-12-31T10:00:00+00:00' },
  { id: 'f', nom: 'Lot 10', kg: 50, data: '2026-03-01' },
  { id: 'g', nom: 'Lot 9', kg: 50, data: '2026-02-01' },
]

const ids = (fs: Fila[]) => fs.map((f) => f.id).join('')

describe('alterna', () => {
  const perData: Ordre = { col: 'data', dir: 'desc' }
  it('el primer clic en texto es ascendente; en número y fecha, descendente', () => {
    expect(alterna(perData, 'nom', COLS)).toEqual({ col: 'nom', dir: 'asc' })
    expect(alterna({ col: 'nom', dir: 'asc' }, 'kg', COLS)).toEqual({ col: 'kg', dir: 'desc' })
    expect(alterna({ col: 'nom', dir: 'asc' }, 'data', COLS)).toEqual({ col: 'data', dir: 'desc' })
  })
  it('respeta el `primer` declarado', () => {
    expect(alterna(perData, 'kg_asc', COLS)).toEqual({ col: 'kg_asc', dir: 'asc' })
    expect(primerDe('kg_asc', COLS)).toBe('asc')
  })
  it('en la columna activa invierte el sentido (dos estados)', () => {
    expect(alterna(perData, 'data', COLS)).toEqual({ col: 'data', dir: 'asc' })
    expect(alterna({ col: 'data', dir: 'asc' }, 'data', COLS)).toEqual({ col: 'data', dir: 'desc' })
  })
  it('una columna desconocida empieza ascendente', () => {
    expect(alterna(perData, 'xx', COLS)).toEqual({ col: 'xx', dir: 'asc' })
  })
})

describe('ordenaFiles', () => {
  it('texto: sin distinguir mayúsculas ni acentos, números naturales, vacíos al final', () => {
    // «Pere» y «pere» empatan: conservan el orden de llegada (a antes que e).
    expect(ids(ordenaFiles(FILES, COLS, { col: 'nom', dir: 'asc' }))).toBe('cgfaebd')
    expect(ids(ordenaFiles(FILES, COLS, { col: 'nom', dir: 'desc' }))).toBe('aefgcbd')
  })
  it('número: vacíos al final en los dos sentidos y empates estables', () => {
    expect(ids(ordenaFiles(FILES, COLS, { col: 'kg', dir: 'desc' }))).toBe('cfgadeb')
    expect(ids(ordenaFiles(FILES, COLS, { col: 'kg', dir: 'asc' }))).toBe('eadfgcb')
  })
  it('fecha ISO (con y sin hora): vacíos al final en los dos sentidos', () => {
    expect(ids(ordenaFiles(FILES, COLS, { col: 'data', dir: 'desc' }))).toBe('eafgcbd')
    expect(ids(ordenaFiles(FILES, COLS, { col: 'data', dir: 'asc' }))).toBe('cgafebd')
  })
  it('usa `valor` cuando se da', () => {
    expect(ids(ordenaFiles(FILES, COLS, { col: 'kg_asc', dir: 'asc' }))).toBe('eadfgcb')
  })
  it('un número como texto cuenta como número; texto vacío, como vacío', () => {
    const cols: ColOrdre<{ v: string }>[] = [{ col: 'v', tipus: 'nombre' }]
    const fs = [{ v: '10' }, { v: '' }, { v: '9' }, { v: 'x' }]
    expect(ordenaFiles(fs, cols, { col: 'v', dir: 'asc' }).map((f) => f.v)).toEqual(['9', '10', '', 'x'])
  })
  it('no toca el array original y con una columna desconocida lo devuelve igual', () => {
    const copia = [...FILES]
    const r = ordenaFiles(FILES, COLS, { col: 'xx', dir: 'asc' })
    expect(r).not.toBe(FILES)
    expect(ids(r)).toBe(ids(copia))
    ordenaFiles(FILES, COLS, { col: 'kg', dir: 'asc' })
    expect(FILES).toEqual(copia)
  })
  it('una columna con orden propio (ordenaPerDisponibilitat) lo usa en los dos sentidos', () => {
    interface Of { id: string; disponible_hasta: string | null; created_at: string; tancada_at: string | null; obert: boolean; vencuda: boolean }
    const of = (id: string, disp: string | null, obert = true, vencuda = false): Of =>
      ({ id, disponible_hasta: disp, created_at: '2026-01-01', tancada_at: null, obert, vencuda })
    const ofertes = [of('x', '2026-05-01'), of('y', null), of('z', '2026-04-01'), of('v', '2026-06-01', true, true), of('t', '2026-01-01', false)]
    const cols: ColOrdre<Of>[] = [{
      col: 'disponibilitat', tipus: 'data', primer: 'asc',
      ordena: (fs, dir) => ordenaPerDisponibilitat(fs, (f) => f.obert, { vencuda: (f) => f.vencuda, sentit: dir }),
    }]
    const r = (dir: 'asc' | 'desc') => ordenaFiles(ofertes, cols, { col: 'disponibilitat', dir }).map((f) => f.id).join('')
    expect(r('asc')).toBe('vzxyt')
    expect(r('desc')).toBe('vxzyt')
  })
})

describe('URL y servidor', () => {
  const perDefecte: Ordre = { col: 'data', dir: 'desc' }
  const equivalencies = { kg_desc: { col: 'kg', dir: 'desc' as const }, data_asc: { col: 'data', dir: 'asc' as const }, vell: { col: 'xx', dir: 'asc' as const } }

  it('escribe `col.dir` para la URL y `col_dir` para el servidor', () => {
    expect(aParamOrdre({ col: 'kg_sortida', dir: 'desc' })).toBe('kg_sortida.desc')
    expect(aParamServidor({ col: 'kg_sortida', dir: 'desc' })).toBe('kg_sortida_desc')
    expect(aParamServidor({ col: 'ofertant', dir: 'asc' })).toBe('ofertant_asc')
  })
  it('lee `col.dir` de una columna conocida (ida y vuelta)', () => {
    expect(llegeixOrdreUrl('nom.asc', COLS, { perDefecte })).toEqual({ col: 'nom', dir: 'asc' })
    expect(llegeixOrdreUrl(aParamOrdre({ col: 'kg_asc', dir: 'desc' }), COLS, { perDefecte })).toEqual({ col: 'kg_asc', dir: 'desc' })
  })
  it('acepta los valores viejos por `equivalencies`', () => {
    expect(llegeixOrdreUrl('kg_desc', COLS, { perDefecte, equivalencies })).toEqual({ col: 'kg', dir: 'desc' })
    expect(llegeixOrdreUrl('data_asc', COLS, { perDefecte, equivalencies })).toEqual({ col: 'data', dir: 'asc' })
  })
  it('un valor inválido da el orden por defecto', () => {
    for (const v of [null, undefined, '', 'nom', 'nom.', '.asc', 'nom.amunt', 'xx.asc', 'kg_desc', 'vell']) {
      expect(llegeixOrdreUrl(v, COLS, { perDefecte, equivalencies: v === 'kg_desc' ? undefined : equivalencies })).toEqual(perDefecte)
    }
  })
  it('mateixOrdre compara por valor', () => {
    expect(mateixOrdre({ col: 'a', dir: 'asc' }, { col: 'a', dir: 'asc' })).toBe(true)
    expect(mateixOrdre({ col: 'a', dir: 'asc' }, { col: 'a', dir: 'desc' })).toBe(false)
  })
})

// Consultas por lotes (`src/lib/lots.ts`, 30-11-2026): una lista larga de ids no cabe en una URL.

import { describe, expect, it } from 'vitest'
import { enLots, MIDA_LOT, perLots } from '../src/lib/lots'

const ids = (n: number) => Array.from({ length: n }, (_, i) => `id-${i}`)

describe('enLots', () => {
  it('parte en trozos del tamaño pedido, el último con lo que sobra', () => {
    expect(enLots(ids(5), 2)).toEqual([['id-0', 'id-1'], ['id-2', 'id-3'], ['id-4']])
    expect(enLots([], 2)).toEqual([])
    expect(enLots(ids(3), 0)).toHaveLength(3)
  })
  it('un lote de uuids cabe con holgura en una URL (< 4,5 KB con comas codificadas)', () => {
    expect(MIDA_LOT * (36 + 3)).toBeLessThan(4_500)
  })
})

describe('perLots', () => {
  it('sin ids no consulta nada', async () => {
    let n = 0
    const r = await perLots([], async () => { n += 1; return { data: [], error: null } })
    expect(r).toEqual({ data: [], error: null })
    expect(n).toBe(0)
  })
  it('una consulta por lote y las filas juntas, en orden', async () => {
    const lots: string[][] = []
    const r = await perLots(ids(250), async (lot) => { lots.push(lot); return { data: lot.map((id) => ({ id })), error: null } })
    expect(lots.map((l) => l.length)).toEqual([100, 100, 50])
    expect(r.error).toBeNull()
    expect(r.data.map((f) => f.id)).toEqual(ids(250))
  })
  it('con un error, devuelve el primero y lo que haya llegado', async () => {
    const r = await perLots(ids(3), async (lot) => (lot[0] === 'id-1'
      ? { data: null, error: { message: 'tallada' } }
      : { data: lot.map((id) => ({ id })), error: null }), 1)
    expect(r.error).toEqual({ message: 'tallada' })
    expect(r.data.map((f) => f.id)).toEqual(['id-0', 'id-2'])
  })
})

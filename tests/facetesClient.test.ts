// Facetas calculadas en el navegador (filtros unificados, 01-12-2026): `src/lib/facetesClient.ts`
// debe contar igual que la base (`sortides_facetes`): cada dimensión con todos los demás filtros
// menos el suyo; dentro de una dimensión, o; entre dimensiones, y.

import { describe, expect, it } from 'vitest'
import { calculaFacetes, type DefClient } from '../src/lib/facetesClient'
import { seccionsDe } from '../src/lib/seccionsFiltres'
import type { DefinicioFiltres, FiltresGen } from '../src/lib/filtresDef'

interface Fila { id: number; zona: string | null; mod: string; etiquetes: string[]; data: string | null; nom: string; rol: string }

const FILES: Fila[] = [
  { id: 1, zona: 'Garraf', mod: 'donacio', etiquetes: ['a', 'b'], data: '2026-01-10', nom: 'Carbassó', rol: 'p' },
  { id: 2, zona: 'Garraf', mod: 'venda', etiquetes: ['a'], data: '2026-02-10', nom: 'Pera', rol: 'p' },
  { id: 3, zona: 'Maresme', mod: 'donacio', etiquetes: [], data: '2026-03-10T10:00:00Z', nom: 'Poma', rol: 'r' },
  { id: 4, zona: null, mod: 'donacio', etiquetes: ['b'], data: null, nom: 'Préssec', rol: 'r' },
  { id: 5, zona: '', mod: 'maquila', etiquetes: ['b', 'b'], data: '2026-12-31', nom: 'Tomàquet', rol: 'p' },
]

const DEF: DefinicioFiltres = {
  dimensions: [
    { clau: 'zona', tipus: 'oberta' },
    { clau: 'mod', tipus: 'tancada', valors: ['donacio', 'venda', 'maquila'] },
    { clau: 'etiq', tipus: 'oberta' },
    { clau: 'estat', tipus: 'oberta' },
  ],
}

const DC: DefClient<Fila> = {
  dims: [
    { clau: 'zona', valor: (f) => f.zona },
    { clau: 'mod', valor: (f) => f.mod },
    { clau: 'etiq', valor: (f) => f.etiquetes },
    // El valor depende de los filtros (como el estado de Entitats, que depende del rol elegido).
    { clau: 'estat', valor: (f, filtres) => (Array.isArray(filtres.zona) && filtres.zona.includes('Garraf') ? `g-${f.rol}` : f.rol) },
  ],
  rangs: [{ clau: 'periode', data: (f) => f.data }],
  cerca: (f) => [f.nom],
}

const comptes = (f: FiltresGen, dim: string) =>
  Object.fromEntries(calculaFacetes(FILES, DC, DEF, f).facetes[dim].map((o) => [o.valor ?? '∅', o.n]))
const ids = (f: FiltresGen) => calculaFacetes(FILES, DC, DEF, f).files.map((x) => x.id)

describe('facetas en el navegador', () => {
  it('sin filtros: todas las filas y todos los contadores; vacío = «sense valor»', () => {
    expect(ids({})).toEqual([1, 2, 3, 4, 5])
    expect(comptes({}, 'zona')).toEqual({ Garraf: 2, Maresme: 1, '∅': 2 })
  })

  it('marcar una opción no pone a cero las demás de la misma dimensión', () => {
    const f = { zona: ['Garraf'] }
    expect(ids(f)).toEqual([1, 2])
    expect(comptes(f, 'zona')).toEqual({ Garraf: 2, Maresme: 1, '∅': 2 })
    // Las otras dimensiones sí se cuentan con el filtro de zona.
    expect(comptes(f, 'mod')).toEqual({ donacio: 1, venda: 1 })
  })

  it('dentro de una dimensión, o; entre dimensiones, y', () => {
    const f = { zona: ['Garraf', null], mod: ['donacio'] }
    expect(ids(f)).toEqual([1, 4])
    // La zona se cuenta con la modalidad (y sin su propio filtro).
    expect(comptes(f, 'zona')).toEqual({ Garraf: 1, Maresme: 1, '∅': 1 })
    expect(comptes(f, 'mod')).toEqual({ donacio: 2, venda: 1, maquila: 1 })
  })

  it('multivalor: una fila cuenta en cada valor (una vez); sin valores = «sense valor»', () => {
    expect(comptes({}, 'etiq')).toEqual({ a: 2, b: 3, '∅': 1 })
    expect(ids({ etiq: ['b'] })).toEqual([1, 4, 5])
    expect(ids({ etiq: [null] })).toEqual([3])
  })

  it('lo marcado sale siempre en su faceta, aunque se quede sin filas', () => {
    expect(comptes({ zona: ['Osona'] }, 'zona')).toEqual({ Garraf: 2, Maresme: 1, Osona: 0, '∅': 2 })
  })

  it('rango por día, inclusivo; sin fecha no cumple; no cuenta en ninguna faceta', () => {
    const f = { desde: '2026-02-10', hasta: '2026-12-31' }
    expect(ids(f)).toEqual([2, 3, 5])
    expect(comptes(f, 'zona')).toEqual({ Garraf: 1, Maresme: 1, '∅': 1 })
  })

  it('el buscador ignora acentos y mayúsculas', () => {
    expect(ids({ cerca: 'carbasso' })).toEqual([1])
    expect(ids({ cerca: 'PRESSEC' })).toEqual([4])
    expect(comptes({ cerca: 'tomaquet' }, 'mod')).toEqual({ maquila: 1 })
  })

  it('el valor de una dimensión puede depender de los filtros', () => {
    expect(comptes({}, 'estat')).toEqual({ p: 3, r: 2 })
    expect(comptes({ zona: ['Garraf'] }, 'estat')).toEqual({ 'g-p': 2 })
  })

  it('las secciones del panel salen de las facetas (cerradas en su orden, abiertas por número)', () => {
    const f = { mod: ['venda'] }
    const { facetes } = calculaFacetes(FILES, DC, DEF, f)
    const s = seccionsDe(DEF, facetes, f, { etiqueta: (d) => d.toUpperCase(), text: (_d, v) => v ?? '—', obertes: ['mod'] })
    const mod = s.find((x) => x.clau === 'mod')!
    expect(mod.oberta).toBe(true)
    expect(mod.opcions.map((o) => [o.valor, o.n, o.seleccionat])).toEqual([['donacio', 3, false], ['venda', 1, true], ['maquila', 1, false]])
    const zona = s.find((x) => x.clau === 'zona')!
    expect(zona.opcions.map((o) => o.valor)).toEqual(['Garraf'])
    // Sin facetas (cargando), ninguna sección; lo marcado que no trae la faceta se añade con 0.
    expect(seccionsDe(DEF, null, f, { etiqueta: String, text: String })).toEqual([])
    const s2 = seccionsDe(DEF, { zona: [{ valor: 'A', n: 3 }] }, { zona: ['B', null] }, { etiqueta: String, text: (_d, v) => v ?? '' })
    expect(s2[0].opcions.map((o) => [o.valor, o.n])).toEqual([['A', 3], ['B', 0], [null, 0]])
  })
})

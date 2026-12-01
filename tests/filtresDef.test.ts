// Filtros unificados (01-12-2026): la lógica pura y genérica de `src/lib/filtresDef.ts`, con una
// definición de prueba que tiene de todo (abierta, cerrada, uuid, alias que fusiona y que no, un
// segundo rango dentro de `valors` en la v1 y valores por defecto).

import { describe, expect, it } from 'vitest'
import { DICTS } from '../src/lib/i18n'
import {
  PRESETS_PERIODE, actius, aUrl, clauDe, clauErrorFiltres, clauPreset, commuta, deUrl, inicial, llegeixV2, migraV1,
  normalitza, posaCerca, posaRang, rangsInvertits, serialitza, treuXip, xipsDe, type DefinicioFiltres,
} from '../src/lib/filtresDef'

const U1 = '75EB2254-32C9-472A-91F5-22E0E6A758CD'
const U1l = U1.toLowerCase()

const DEF: DefinicioFiltres = {
  dimensions: [
    { clau: 'rol', tipus: 'tancada', valors: ['productor', 'receptor'], urlAlias: { param: 'rol', fusiona: true } },
    { clau: 'estat', tipus: 'tancada', valors: ['actiu', 'inactiu', 'potencial'], ambNull: true,
      v1: { clau: 'estat_crm', valors: (v) => (v === 'tots' ? [] : [v]) } },
    { clau: 'zona', tipus: 'oberta' },
    { clau: 'tipus', tipus: 'tancada', valors: ['a', 'b'], urlAlias: { param: 't', fusiona: false } },
    { clau: 'ofertant', tipus: 'uuid' },
  ],
  rangs: [
    { clau: 'periode', desde: 'desde', hasta: 'hasta', v1: { desde: 'desDe', hasta: 'finsA', dins: 'arrel' } },
    { clau: 'previsio', desde: 'prev_desde', hasta: 'prev_hasta', v1: { desde: 'prevDes', hasta: 'prevFins', dins: 'valors' } },
  ],
  perDefecte: { estat: ['actiu'] },
}

describe('normalizar', () => {
  it('cerradas, uuid, «sense valor» y claves desconocidas', () => {
    const f = normalitza(DEF, {
      rol: ['productor', 'regal', null],
      estat: ['actiu', null, 'actiu'],
      zona: [' Garraf ', '', null],
      ofertant: [U1, 'no-uuid'],
      prev_desde: '2026-02-30', prev_hasta: '2026-03-01',
      cerca: '  x  ',
      inventada: ['1'],
    })
    expect(f).toEqual({ prev_hasta: '2026-03-01', cerca: 'x', rol: ['productor'], estat: ['actiu', null], zona: ['Garraf', null], ofertant: [U1l] })
    // Orden de claves estable: rangos, buscador, dimensiones.
    expect(Object.keys(f)).toEqual(['prev_hasta', 'cerca', 'rol', 'estat', 'zona', 'ofertant'])
    expect(clauDe(DEF, { zona: ['A'], desde: '2026-01-01' })).toBe(clauDe(DEF, { desde: '2026-01-01', zona: ['A'] }))
  })

  it('sin buscador en la definición, la cerca no pasa', () => {
    expect(normalitza({ ...DEF, cerca: false }, { cerca: 'x' })).toEqual({})
  })

  it('contar: cada opción, cada rango y el buscador', () => {
    const f = normalitza(DEF, { desde: '2026-01-01', prev_hasta: '2026-02-01', cerca: 'x', zona: ['A', null] })
    expect(actius(DEF, f)).toBe(5)
    expect(actius(DEF, {})).toBe(0)
  })

  it('rangos al revés', () => {
    expect(rangsInvertits(DEF, { desde: '2026-02-01', hasta: '2026-01-01', prev_desde: '2026-01-01' })).toEqual(['periode'])
    expect(posaRang(DEF, {}, 'previsio', '2026-01-01', '')).toEqual({ prev_desde: '2026-01-01' })
    expect(posaRang(DEF, { zona: ['A'] }, 'inventat', '2026-01-01', '')).toEqual({ zona: ['A'] })
  })
})

describe('chips', () => {
  it('rangos, buscador y opciones, en ese orden; quitar uno deja el resto', () => {
    let f = normalitza(DEF, { desde: '2026-01-01', prev_desde: '2026-05-01', cerca: 'pera' })
    f = commuta(DEF, f, 'zona', 'A')
    f = commuta(DEF, f, 'zona', null)
    const xips = xipsDe(DEF, f)
    expect(xips.map((x) => x.id)).toEqual(['periode', 'previsio', 'cerca', 'zona:A', 'zona:∅'])
    expect(xips[1]).toEqual({ id: 'previsio', tipus: 'rang', rang: 'previsio', desde: '2026-05-01', hasta: null })
    expect(treuXip(DEF, f, xips[1])).toEqual(normalitza(DEF, { desde: '2026-01-01', cerca: 'pera', zona: ['A', null] }))
    expect(treuXip(DEF, f, xips[2]).cerca).toBeUndefined()
    expect(treuXip(DEF, f, xips[4]).zona).toEqual(['A'])
    expect(posaCerca(DEF, f, '').cerca).toBeUndefined()
  })
})

describe('la URL', () => {
  it('ida y vuelta con prefijo, sin tocar los demás parámetros', () => {
    const f = normalitza(DEF, { zona: ['Baix', null], ofertant: [U1], prev_desde: '2026-01-01', cerca: 'a b' })
    const p = aUrl(DEF, new URLSearchParams('pestanya=x&f_zona=Vella&altre=1'), f)
    expect(p.get('pestanya')).toBe('x')
    expect(p.get('altre')).toBe('1')
    expect(p.getAll('f_zona')).toEqual(['Baix', ''])
    expect(p.get('f_prev_desde')).toBe('2026-01-01')
    expect(deUrl(DEF, new URLSearchParams(p.toString()))).toEqual(f)
    // Otro prefijo.
    const def2 = { ...DEF, prefixUrl: 'e_' }
    expect(aUrl(def2, new URLSearchParams(), f).get('e_cerca')).toBe('a b')
    expect(deUrl(def2, new URLSearchParams('f_zona=A'))).toBeNull()
  })

  it('el alias que no fusiona cuenta como filtro de URL y desaparece al reescribir', () => {
    const f = deUrl(DEF, new URLSearchParams('t=a'))
    expect(f).toEqual({ tipus: ['a'] })
    expect(aUrl(DEF, new URLSearchParams('t=a&pestanya=1'), f!).toString()).toBe('pestanya=1&f_tipus=a')
  })

  it('el alias que fusiona no cuenta como URL (mandan los guardados) y pisa solo su dimensión', () => {
    expect(deUrl(DEF, new URLSearchParams('rol=receptor'))).toBeNull()
    const v2 = serialitza(DEF, { zona: ['A'], rol: ['productor'] })
    expect(inicial(DEF, { url: new URLSearchParams('rol=receptor'), v2 })).toEqual({ rol: ['receptor'], zona: ['A'] })
    // Con valores por defecto, igual.
    expect(inicial(DEF, { url: new URLSearchParams('rol=receptor') })).toEqual({ rol: ['receptor'], estat: ['actiu'] })
  })
})

describe('precedencia al entrar', () => {
  const v2 = serialitza(DEF, { zona: ['V2'] })
  const v1 = JSON.stringify({ valors: { zona: 'V1' }, desDe: '', finsA: '' })
  const url = new URLSearchParams('f_zona=URL')

  it('URL > v2 > v1 > perDefecte', () => {
    expect(inicial(DEF, { url, v2, v1 })).toEqual({ zona: ['URL'] })
    expect(inicial(DEF, { url: new URLSearchParams('pestanya=x'), v2, v1 })).toEqual({ zona: ['V2'] })
    expect(inicial(DEF, { v2: null, v1 })).toEqual({ zona: ['V1'] })
    expect(inicial(DEF, {})).toEqual({ estat: ['actiu'] })
    // Sin `url` no se mira la URL.
    expect(inicial(DEF, { url: null, v2 })).toEqual({ zona: ['V2'] })
  })

  it('«Neteja-ho tot» borra lo guardado: al volver, los valores por defecto (que cuentan y salen de chip)', () => {
    expect(serialitza(DEF, {})).toBeNull()
    const f = inicial(DEF, { v2: serialitza(DEF, {}) })
    expect(f).toEqual({ estat: ['actiu'] })
    expect(actius(DEF, f)).toBe(1)
    expect(xipsDe(DEF, f).map((x) => x.id)).toEqual(['estat:actiu'])
  })
})

describe('el localStorage', () => {
  it('v2: ida y vuelta; otra versión o basura = nada', () => {
    const f = normalitza(DEF, { zona: ['A'], estat: [null] })
    expect(llegeixV2(DEF, serialitza(DEF, f))).toEqual(f)
    expect(llegeixV2(DEF, '{"v":1,"filtres":{"zona":["A"]}}')).toBeNull()
    expect(llegeixV2(DEF, 'no és json')).toBeNull()
  })

  it('v1: clave y valores traducidos, rangos en la raíz y dentro de `valors`', () => {
    const raw = JSON.stringify({
      valors: { estat_crm: 'inactiu', zona: 'Garraf', ofertant: U1, tipus: 'z', prevDes: '2026-03-01', prevFins: '' },
      desDe: '2026-01-01', finsA: '2026-12-31',
    })
    expect(migraV1(DEF, raw)).toEqual({
      desde: '2026-01-01', hasta: '2026-12-31', prev_desde: '2026-03-01', estat: ['inactiu'], zona: ['Garraf'], ofertant: [U1l],
    })
    // La traducción puede dejar la dimensión vacía.
    expect(migraV1(DEF, JSON.stringify({ valors: { estat_crm: 'tots' } }))).toBeNull()
    expect(migraV1(DEF, null)).toBeNull()
    expect(migraV1(DEF, '{')).toBeNull()
  })
})

describe('periodos rápidos y errores', () => {
  it.each(['ca', 'es'] as const)('las etiquetas de los rápidos existen en %s', (lang) => {
    expect(PRESETS_PERIODE.map(clauPreset).filter((c) => DICTS[lang][c] === undefined)).toEqual([])
  })
  it('un filtro rechazado por la base', () => {
    expect(clauErrorFiltres('22023 filtre_desconegut: x')).toBe('pf.err_filtre')
    expect(clauErrorFiltres('altra cosa')).toBeNull()
  })
})

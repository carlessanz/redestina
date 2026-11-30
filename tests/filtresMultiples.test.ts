// Filtros de selección múltiple de «Entrades i sortides» (fase 5 del feedback, 30-11-2026): la
// lógica pura de `src/lib/filtresMultiples.ts`.
//
// Lo que se vigila: que nada inválido llegue a la base (daría `22023`), que «sense valor» (`null`)
// sobreviva en las listas abiertas y no en las cerradas, el contador de «Filtres (n)», los chips,
// la URL de ida y vuelta, el `localStorage` versionado (leyendo la versión 1 sin romperla) y los
// periodos rápidos.

import { describe, expect, it } from 'vitest'
import { DICTS } from '../src/lib/i18n'
import {
  DIMENSIONS_SORTIDES, PRESETS_PERIODE, VALORS_TANCATS, clauDesatV1, clauDesatV2, clauFiltres, clauPreset,
  commutaValor, escriuFiltresUrl, estaSeleccionat, filtresDeUrl, llegeixDesatV2, migraDesatV1, nombreFiltresActius,
  normalitzaFiltres, posaCerca, posaRang, presetActiu, rangInvertitFiltres, rangPreset, serialitzaDesat, treuXip,
  xipsDeFiltres,
} from '../src/lib/filtresMultiples'

const U1 = '75EB2254-32C9-472A-91F5-22E0E6A758CD'
const U1l = U1.toLowerCase()
const U2 = 'd87f0de1-e6b1-4d91-9a4a-c7cd4cf0409c'

describe('normalizar', () => {
  it('quita lo que la base rechazaría y deja las claves en orden estable', () => {
    const f = normalitzaFiltres({
      ofertant: [U1, 'no-uuid', U1l, null],
      modalitat: ['venda', 'regal', null, 'venda'],
      zona: ['  Garraf ', '', null, null],
      estat: ['anulada'],
      tipus_operacio: [],
      desde: '2026-02-31', hasta: '2026-12-31',
      cerca: '   ',
      desconeguda: ['x'],
    })
    expect(f).toEqual({
      hasta: '2026-12-31',
      modalitat: ['venda'],
      zona: ['Garraf', null],
      ofertant: [U1l, null],
      estat: ['anulada'],
    })
    expect(normalitzaFiltres(null)).toEqual({})
    expect(normalitzaFiltres('x')).toEqual({})
    // Dos objetos iguales con las claves en otro orden dan la misma clave.
    expect(clauFiltres({ zona: ['A'], desde: '2026-01-01' })).toBe(clauFiltres({ desde: '2026-01-01', zona: ['A'] }))
  })

  it('el buscador se recorta y tiene tope', () => {
    expect(posaCerca({}, '  pera  ').cerca).toBe('pera')
    expect(posaCerca({}, 'x'.repeat(500)).cerca).toHaveLength(200)
  })

  it('las once dimensiones, y las cerradas con sus valores', () => {
    expect(DIMENSIONS_SORTIDES).toHaveLength(11)
    expect(VALORS_TANCATS.modalitat).toEqual(['donacio', 'venda', 'maquila'])
  })
})

describe('marcar y contar', () => {
  it('marcar y desmarcar; «sense valor» es una opción más', () => {
    let f = commutaValor({}, 'zona', 'Garraf')
    f = commutaValor(f, 'zona', null)
    f = commutaValor(f, 'modalitat', 'donacio')
    expect(f.zona).toEqual(['Garraf', null])
    expect(estaSeleccionat(f, 'zona', null)).toBe(true)
    expect(nombreFiltresActius(f)).toBe(3)
    f = commutaValor(f, 'zona', 'Garraf')
    expect(f.zona).toEqual([null])
    f = commutaValor(f, 'zona', null)
    expect('zona' in f).toBe(false)
  })

  it('el periodo cuenta uno; el buscador, otro', () => {
    expect(nombreFiltresActius({ desde: '2026-01-01', hasta: '2026-12-31', cerca: 'pera' })).toBe(2)
    expect(nombreFiltresActius(posaRang({}, '2026-01-01', ''))).toBe(1)
    expect(nombreFiltresActius({})).toBe(0)
  })

  it('el rango al revés se detecta antes de preguntar', () => {
    expect(rangInvertitFiltres({ desde: '2026-12-01', hasta: '2026-01-01' })).toBe(true)
    expect(rangInvertitFiltres({ desde: '2026-01-01', hasta: '2026-01-01' })).toBe(false)
    expect(rangInvertitFiltres({ hasta: '2026-01-01' })).toBe(false)
  })
})

describe('chips', () => {
  it('uno por opción, uno por el periodo y otro por el buscador; quitar uno deja el resto', () => {
    const f = normalitzaFiltres({ desde: '2026-01-01', cerca: 'pera', zona: ['A', null], modalitat: ['venda'] })
    const xips = xipsDeFiltres(f)
    expect(xips.map((x) => x.id)).toEqual(['periode', 'cerca', 'modalitat:venda', 'zona:A', 'zona:∅'])
    expect(treuXip(f, xips[3])).toEqual(normalitzaFiltres({ desde: '2026-01-01', cerca: 'pera', zona: [null], modalitat: ['venda'] }))
    expect(treuXip(f, xips[0]).desde).toBeUndefined()
    expect(treuXip(f, xips[1]).cerca).toBeUndefined()
  })
})

describe('la URL', () => {
  it('ida y vuelta, sin tocar los demás parámetros', () => {
    const f = normalitzaFiltres({ zona: ['Baix Llobregat', null], ofertant: [U2], desde: '2026-01-01', cerca: 'pera i poma' })
    const p = escriuFiltresUrl(new URLSearchParams('pestanya=resum&per=mes&f_zona=Vella'), f)
    expect(p.get('pestanya')).toBe('resum')
    expect(p.get('per')).toBe('mes')
    expect(p.getAll('f_zona')).toEqual(['Baix Llobregat', ''])
    expect(filtresDeUrl(new URLSearchParams(p.toString()))).toEqual(f)
  })

  it('sin parámetros de filtro, null (mandan los guardados)', () => {
    expect(filtresDeUrl(new URLSearchParams('pestanya=resum'))).toBeNull()
  })

  it('`?tipus=espigolada` (el enlace de la fase 4) es el filtro de tipus d\'operació y desaparece al reescribir', () => {
    const f = filtresDeUrl(new URLSearchParams('tipus=espigolada'))
    expect(f).toEqual({ tipus_operacio: ['espigolada'] })
    const p = escriuFiltresUrl(new URLSearchParams('tipus=espigolada&pestanya=resum'), f!)
    expect(p.get('tipus')).toBeNull()
    expect(p.getAll('f_tipus_operacio')).toEqual(['espigolada'])
  })

  it('lo que no vale en la URL no pasa', () => {
    expect(filtresDeUrl(new URLSearchParams('f_modalitat=regal&f_ofertant=x&f_inventat=1'))).toEqual({})
  })
})

describe('el localStorage', () => {
  it('versión 2: ida y vuelta; vacío = borrar', () => {
    const f = normalitzaFiltres({ zona: ['A'], estat: ['anulada'] })
    expect(llegeixDesatV2(serialitzaDesat(f))).toEqual(f)
    expect(serialitzaDesat({})).toBeNull()
    expect(llegeixDesatV2('{"v":1,"filtres":{"zona":["A"]}}')).toBeNull()
    expect(llegeixDesatV2('no és json')).toBeNull()
    expect(clauDesatV2('x')).toBe('redestina-filtres:x:v2')
    expect(clauDesatV1('x')).toBe('redestina-filtres:x')
  })

  it('versión 1 (un valor por dimensión) → listas', () => {
    const v1 = JSON.stringify({
      valors: { ofertant: U1, zona: 'Garraf', modalitat: 'espigolada', tipus_operacio: 'espigolada', estat: '' },
      desDe: '2026-01-01', finsA: '',
    })
    expect(migraDesatV1(v1)).toEqual({ desde: '2026-01-01', tipus_operacio: ['espigolada'], zona: ['Garraf'], ofertant: [U1l] })
    expect(migraDesatV1(JSON.stringify({ valors: {}, desDe: '', finsA: '' }))).toBeNull()
    expect(migraDesatV1(null)).toBeNull()
  })
})

describe('periodos rápidos', () => {
  it('rangos a partir de hoy', () => {
    expect(rangPreset('aquest_mes', '2026-02-10')).toEqual({ desde: '2026-02-01', hasta: '2026-02-28' })
    expect(rangPreset('aquest_trimestre', '2026-11-30')).toEqual({ desde: '2026-10-01', hasta: '2026-12-31' })
    expect(rangPreset('aquest_any', '2026-11-30')).toEqual({ desde: '2026-01-01', hasta: '2026-12-31' })
    expect(rangPreset('any_passat', '2026-11-30')).toEqual({ desde: '2025-01-01', hasta: '2025-12-31' })
    expect(rangPreset('darrers_12_mesos', '2026-11-30')).toEqual({ desde: '2025-12-01', hasta: '2026-11-30' })
    expect(rangPreset('darrers_12_mesos', '2024-02-29')).toEqual({ desde: '2023-03-02', hasta: '2024-02-29' })
  })

  it('el que coincide se marca', () => {
    expect(presetActiu({ desde: '2026-01-01', hasta: '2026-12-31' }, '2026-11-30')).toBe('aquest_any')
    expect(presetActiu({ desde: '2026-01-02', hasta: '2026-12-31' }, '2026-11-30')).toBeNull()
  })

  it.each(['ca', 'es'] as const)('sus etiquetas existen en %s', (lang) => {
    expect(PRESETS_PERIODE.map(clauPreset).filter((c) => DICTS[lang][c] === undefined)).toEqual([])
  })
})

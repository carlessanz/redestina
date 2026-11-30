// «Entrades i sortides» (punto 6.7): el vocabulario común de `src/lib/sortides.ts`.
//
// Fase 5 del feedback (30-11-2026): la lectura de las RPC, las agrupaciones, las columnas y el Excel
// de la pestaña de salidas pasaron a `lib/sortidesAnalisi.ts` (`tests/sortidesAnalisi.test.ts`) y
// los filtros a `lib/filtresMultiples.ts` (`tests/filtresMultiples.test.ts`). Aquí queda que todas
// las etiquetas existan en los dos idiomas, los días, los meses y las celdas de fecha del Excel.

import { describe, expect, it } from 'vitest'
import { DICTS } from '../src/lib/i18n'
import {
  ESTATS_SORTIDA, MODALITATS_SORTIDA, TIPUS_OPERACIO, cellaDia, classeEstat, clauEstat, clauModalitat,
  clauModalitatCurta, clauTipusOperacio, diaValid, llegeixPestanyaSortides, textDia, textMes,
} from '../src/lib/sortides'

/** Un `t()` como el de la interfaz, sobre los diccionarios reales. */
function tDe(lang: 'ca' | 'es') {
  return (clau: string, params?: Record<string, string | number>) => {
    let s = DICTS[lang][clau] ?? DICTS.ca[clau] ?? clau
    if (params) for (const [k, v] of Object.entries(params)) s = s.replaceAll(`{${k}}`, String(v))
    return s
  }
}
const t = tDe('ca')

describe('días', () => {
  it('los que existen, y en pantalla sin pasar por Date', () => {
    expect(diaValid('2024-02-29')).toBe('2024-02-29')
    expect(diaValid('2026-02-29')).toBeNull()
    expect(diaValid('')).toBeNull()
    expect(textDia('2026-11-22')).toBe('22/11/2026')
    expect(textDia(null)).toBe('—')
  })
})

describe('la URL', () => {
  it('pestaña: sortides por defecto', () => {
    expect(llegeixPestanyaSortides(null)).toBe('sortides')
    expect(llegeixPestanyaSortides('resum')).toBe('resum')
    expect(llegeixPestanyaSortides('envasos')).toBe('envasos')
    expect(llegeixPestanyaSortides('espigolades')).toBe('espigolades')
    expect(llegeixPestanyaSortides('altra')).toBe('sortides')
  })
})

describe('etiquetas', () => {
  it.each(['ca', 'es'] as const)('todas las claves existen en %s', (lang) => {
    const claus = [
      ...MODALITATS_SORTIDA.map(clauModalitat),
      ...MODALITATS_SORTIDA.map(clauModalitatCurta),
      ...TIPUS_OPERACIO.map(clauTipusOperacio),
      ...ESTATS_SORTIDA.map(clauEstat),
      'sort.desconegut',
    ]
    const falten = claus.filter((c) => DICTS[lang][c] === undefined)
    expect(falten).toEqual([])
  })

  it('las modalidades se leen como en la interfaz', () => {
    expect(t(clauModalitat('maquila'))).toBe('Transformació en obrador (maquila)')
    // La espigolada ya no es modalidad (fase 4): es un tipus d'operació.
    expect(clauModalitat('espigolada')).toBe('sort.desconegut')
    expect(clauModalitat('x')).toBe('sort.desconegut')
    expect(t(clauTipusOperacio('excedent'))).toBe('Excedent ja collit')
    expect(tDe('es')(clauTipusOperacio('excedent'))).toBe('Excedente ya cosechado')
    expect(t(clauTipusOperacio('espigolada'))).toBe('Espigolada')
    expect(clauTipusOperacio('x')).toBe('sort.desconegut')
  })

  it('pendent y programada se distinguen (son dos opciones del filtro)', () => {
    const textos = ESTATS_SORTIDA.map((e) => t(clauEstat(e)))
    expect(new Set(textos).size).toBe(ESTATS_SORTIDA.length)
  })

  it('el badge del estado solo usa tokens del proyecto', () => {
    for (const e of ESTATS_SORTIDA) expect(classeEstat(e)).not.toMatch(/#|\[|-(red|green|amber|yellow|gray|slate)-/)
  })

  it('mes: nombre y año según el idioma', () => {
    expect(textMes('2026-11', t)).toBe('novembre 2026')
    expect(textMes('2026-11', tDe('es'))).toBe('noviembre 2026')
    expect(textMes('2026-13', t)).toBeNull()
    expect(textMes(null, t)).toBeNull()
  })

})

describe('Excel', () => {
  it('días como fecha de Excel; lo demás, como texto o vacío', () => {
    const d = cellaDia('2026-11-19') as { value: Date; type: unknown; format: string }
    expect(d.type).toBe(Date)
    expect(d.value.toISOString().slice(0, 10)).toBe('2026-11-19')
    expect(d.format).toBe('dd/mm/yyyy')
    expect(cellaDia('no')).toEqual({ value: 'no' })
    expect(cellaDia(null)).toBeNull()
  })
})

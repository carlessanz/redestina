// Fechas pasadas del equipo (fase 2 del plan de diciembre, 30-11-2026): desde qué día se elige y
// cuándo sale la nota «Registre a posteriori». La regla que manda es la de la base
// (`20270622200000_dates_passades_equip.sql`); esto es lo que la pantalla dice antes de llamar.

import { describe, expect, it } from 'vitest'
import {
  esPassat, foraDisponibilitat, foraExercici, inicExercici, MARGE_PASSAT_MS, minDataHora, minDia,
  recollidaPassada,
} from '../src/lib/datesPassades'

// «Ahora», en hora local (los `datetime-local` también lo son): 30-11-2026 a las 12:00.
const ara = new Date(2026, 10, 30, 12, 0, 0)

describe('mínimos por rol', () => {
  it('el equipo, desde el 1 de enero del ejercicio; los demás, desde hoy', () => {
    expect(inicExercici('2026-11-30')).toBe('2026-01-01')
    expect(minDia('2026-11-30', true)).toBe('2026-01-01')
    expect(minDia('2026-11-30', false)).toBe('2026-11-30')
  })
  it('el `datetime-local`: el 1 de enero a las 00:00 para el equipo, sin mínimo para los demás', () => {
    expect(minDataHora('2026-11-30', true)).toBe('2026-01-01T00:00')
    expect(minDataHora('2026-11-30', false)).toBeUndefined()
  })
})

describe('esPassat', () => {
  it('un día suelto es pasado si es anterior a hoy', () => {
    expect(esPassat('2026-11-29', ara)).toBe(true)
    expect(esPassat('2026-11-30', ara)).toBe(false)
    expect(esPassat('2026-12-01', ara)).toBe(false)
  })
  it('un instante, con el mismo margen de una hora que la base', () => {
    expect(MARGE_PASSAT_MS).toBe(3_600_000)
    expect(esPassat('2026-11-30T11:30', ara)).toBe(false)
    expect(esPassat('2026-11-30T10:59', ara)).toBe(true)
    expect(esPassat('2026-11-28T09:00', ara)).toBe(true)
    expect(esPassat(new Date(ara.getTime() - 2 * MARGE_PASSAT_MS).toISOString(), ara)).toBe(true)
    expect(esPassat(new Date(ara.getTime() + MARGE_PASSAT_MS).toISOString(), ara)).toBe(false)
  })
  it('vacío o ilegible, no', () => {
    expect(esPassat('', ara)).toBe(false)
    expect(esPassat(null, ara)).toBe(false)
    expect(esPassat(undefined, ara)).toBe(false)
    expect(esPassat('ahir', ara)).toBe(false)
  })
})

describe('recollidaPassada', () => {
  it('con hora, el instante; sin hora, el día', () => {
    expect(recollidaPassada('2026-11-28', '09:00', ara)).toBe(true)
    expect(recollidaPassada('2026-11-30', '11:45', ara)).toBe(false)
    expect(recollidaPassada('2026-11-29', '', ara)).toBe(true)
    expect(recollidaPassada('2026-11-30', '', ara)).toBe(false)
    expect(recollidaPassada('', '09:00', ara)).toBe(false)
  })
})

describe('foraExercici', () => {
  it('otro año que el de hoy', () => {
    expect(foraExercici('2025-12-31', '2026-11-30')).toBe(true)
    expect(foraExercici('2025-12-31T10:00', '2026-11-30')).toBe(true)
    expect(foraExercici('2026-01-01', '2026-11-30')).toBe(false)
    expect(foraExercici('2026-06-15T10:00', '2026-11-30')).toBe(false)
    expect(foraExercici(new Date(2025, 5, 1).toISOString(), '2026-11-30')).toBe(true)
  })
  it('vacío o ilegible: lo dice la base', () => {
    expect(foraExercici('', '2026-11-30')).toBe(false)
    expect(foraExercici(null, '2026-11-30')).toBe(false)
    expect(foraExercici('ahir', '2026-11-30')).toBe(false)
  })
})

describe('foraDisponibilitat', () => {
  it('el día cae después de la disponibilidad de la oferta', () => {
    expect(foraDisponibilitat('2026-12-05', '2026-12-04')).toBe(true)
    expect(foraDisponibilitat('2026-12-04', '2026-12-04T00:00:00+00:00')).toBe(false)
    expect(foraDisponibilitat('2026-11-20', '2026-12-04')).toBe(false)
  })
  it('sin día o sin disponibilidad, no avisa', () => {
    expect(foraDisponibilitat('', '2026-12-04')).toBe(false)
    expect(foraDisponibilitat('2026-12-05', null)).toBe(false)
    expect(foraDisponibilitat('2026-12-05', undefined)).toBe(false)
  })
})

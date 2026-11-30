// Envases con retorno (fase 3 de diciembre, 30-11-2026; `20270623100000`): la lógica pura de las
// pantallas. La autoridad es la base (`desar_envasos_recollida`, `registrar_retorn_envasos`…); esto
// comprueba que la pantalla anticipa sus reglas, lee bien lo que devuelve `envasos_seguiment()` y
// traduce sus códigos.

import { describe, expect, it } from 'vitest'
import {
  ERRORS_ENVASOS, ESTATS_ENVASOS, ESTATS_FILTRE_ENVASOS, ambFiltresEnvasos, argsEnvasos, argsFiltresEnvasos,
  classeEstatEnvasos, clauErrorEnvasos, clauEstatEnvasos, clauFiltreEstat, clauPropietari, diaDe, entradaEnvasos,
  filtresDeLaFila, llegeixEnvasos, llegeixSeguimentEnvasos, opcionsEnvasos, propietariSuggerit, rangInvertitEnvasos,
  retornVigent, teRetorn, validaEnvasos, validaMotiuAnulacio, validaRetorn,
} from '../src/lib/envasos'
import { clauErrorBase } from '../src/lib/registreRecollida'
import { liniesRecollida, validaRecollidaMultiple } from '../src/lib/sollicitudMultiproducte'
import { argumentsOperacio, formInicial, propietariOperacio } from '../src/lib/operacioRealitzada'
import { textError } from '../src/lib/textError'
import { DICTS } from '../src/lib/i18n'

const E1 = '11111111-1111-1111-1111-111111111111'
const P1 = '22222222-2222-2222-2222-222222222222'
const tCa = (k: string, p?: Record<string, string | number>) => {
  let s = DICTS.ca[k] ?? k
  for (const [a, v] of Object.entries(p ?? {})) s = s.replaceAll(`{${a}}`, String(v))
  return s
}

describe('vocabulario', () => {
  it('cada estado, filtro y propietario tiene su texto en los dos idiomas', () => {
    for (const e of ESTATS_ENVASOS) {
      expect(DICTS.ca[clauEstatEnvasos(e)]).toBeDefined()
      expect(DICTS.es[clauEstatEnvasos(e)]).toBeDefined()
    }
    for (const f of ESTATS_FILTRE_ENVASOS) expect(DICTS.ca[clauFiltreEstat(f)]).toBeDefined()
    expect(clauPropietari('ofertant')).toBe('env.prop_ofertant')
    expect(clauPropietari('fundacio')).toBe('env.prop_fundacio')
    expect(clauPropietari(null)).toBe('env.prop_cap')
  })
  it('el retraso va en aviso; lo devuelto en éxito; nada de colores fuera de los tokens', () => {
    expect(classeEstatEnvasos('pendent', true)).toBe('bg-aviso-fondo text-aviso')
    expect(classeEstatEnvasos('retornat')).toContain('exito')
    for (const e of [...ESTATS_ENVASOS, 'x']) expect(classeEstatEnvasos(e)).not.toMatch(/(red|green|blue|amber|gray)-\d/)
  })
  it('retorno «Sí» y la sugerencia del propietario (espigolada → Fundació)', () => {
    expect(teRetorn('Sí')).toBe(true)
    expect(teRetorn('No')).toBe(false)
    expect(teRetorn(null)).toBe(false)
    expect(propietariSuggerit(true)).toBe('fundacio')
    expect(propietariSuggerit(false)).toBe('ofertant')
  })
})

describe('los envases de una recogida', () => {
  it('lee enteros de 0 a 100.000', () => {
    expect(llegeixEnvasos(' 12 ')).toBe(12)
    expect(llegeixEnvasos('0')).toBe(0)
    expect(llegeixEnvasos('100000')).toBe(100000)
    expect(llegeixEnvasos('100001')).toBeNull()
    expect(llegeixEnvasos('1,5')).toBeNull()
    expect(llegeixEnvasos('-3')).toBeNull()
    expect(llegeixEnvasos('')).toBeNull()
  })
  it('el día de una fecha local o ISO', () => {
    expect(diaDe('2026-11-28T10:00')).toBe('2026-11-28')
    expect(diaDe('2026-11-28T10:00:00.000Z')).toBe('2026-11-28')
    expect(diaDe('')).toBeNull()
    expect(diaDe(null)).toBeNull()
  })
  it('precarga las cajas de la asignación', () => {
    expect(entradaEnvasos({ lliurats: 8 })).toEqual({ envasos: '8', previst: '', observacions: '' })
    expect(entradaEnvasos({ lliurats: null, previst: '2026-12-05', observacions: 'x' }))
      .toEqual({ envasos: '', previst: '2026-12-05', observacions: 'x' })
  })
  it('valida en el orden del formulario', () => {
    const ok = { envasos: '8', previst: '2026-12-05', observacions: '' }
    expect(validaEnvasos(ok, { diaRecollida: '2026-11-28' })).toBeNull()
    expect(validaEnvasos({ ...ok, envasos: ' ' })).toBe('env.err_cal_envasos')
    expect(validaEnvasos({ ...ok, envasos: 'dos' })).toBe('env.err_envasos')
    expect(validaEnvasos({ ...ok, envasos: '2' }, { retornats: 3 })).toBe('env.err_menys_que_retornats')
    expect(validaEnvasos({ ...ok, previst: '2026-02-30' })).toBe('env.err_previst')
    expect(validaEnvasos(ok, { diaRecollida: '2026-12-06' })).toBe('env.err_previst_anterior')
    expect(validaEnvasos({ ...ok, previst: '2026-11-28' }, { diaRecollida: '2026-11-28' })).toBeNull()
    expect(validaEnvasos({ ...ok, observacions: 'x'.repeat(401) })).toBe('env.err_obs_llargues')
    // La fecha prevista es opcional.
    expect(validaEnvasos({ ...ok, previst: '' }, { diaRecollida: '2026-12-06' })).toBeNull()
  })
  it('los argumentos: null = no tocar; al corregir, unas observaciones borradas se vacían', () => {
    expect(argsEnvasos({ envasos: '8', previst: '', observacions: '  ' })).toEqual({ envasos: 8, previst: null, observacions: null })
    expect(argsEnvasos({ envasos: '8', previst: '', observacions: '  ' }, true).observacions).toBe('')
    expect(argsEnvasos({ envasos: '8', previst: '2026-12-05', observacions: ' caixes verdes ' }))
      .toEqual({ envasos: 8, previst: '2026-12-05', observacions: 'caixes verdes' })
  })
})

describe('un retorno y su anulación', () => {
  const ctx = { pendents: 5, avui: '2026-11-30', diaRecollida: '2026-11-28' }
  it('la cantidad, ≤ pendientes; la fecha, entre la recogida y hoy; la nota, ≤400', () => {
    const ok = { quantitat: '3', data: '2026-11-29', nota: '' }
    expect(validaRetorn(ok, ctx)).toBeNull()
    expect(validaRetorn({ ...ok, quantitat: '0' }, ctx)).toBe('env.err_quantitat')
    expect(validaRetorn({ ...ok, quantitat: '6' }, ctx)).toBe('env.err_excedeix')
    expect(validaRetorn({ ...ok, quantitat: '5' }, ctx)).toBeNull()
    expect(validaRetorn({ ...ok, data: '' }, ctx)).toBe('env.err_cal_data')
    expect(validaRetorn({ ...ok, data: '2026-12-01' }, ctx)).toBe('env.err_data_futura')
    expect(validaRetorn({ ...ok, data: '2026-11-27' }, ctx)).toBe('env.err_data_anterior')
    expect(validaRetorn({ ...ok, nota: 'x'.repeat(401) }, ctx)).toBe('env.err_nota_llarga')
  })
  it('el motivo de anular, obligatorio', () => {
    expect(validaMotiuAnulacio('  ')).toBe('env.err_cal_motiu')
    expect(validaMotiuAnulacio('x'.repeat(401))).toBe('env.err_motiu_llarg')
    expect(validaMotiuAnulacio('Error de recompte')).toBeNull()
    expect(retornVigent({ anulat_at: null })).toBe(true)
    expect(retornVigent({ anulat_at: '2026-11-30T10:00:00Z' })).toBe(false)
  })
})

describe('los rechazos de la base', () => {
  it('cada código tiene texto en los dos idiomas', () => {
    for (const [, clau] of ERRORS_ENVASOS) {
      expect(DICTS.ca[clau], clau).toBeDefined()
      expect(DICTS.es[clau], clau).toBeDefined()
    }
  })
  it('por el mensaje que levanta la RPC, y el 42501', () => {
    expect(clauErrorEnvasos('excedeix_pendents: en queden 2 per retornar', '22023')).toBe('env.err_excedeix')
    expect(clauErrorEnvasos('data_anterior_recollida: el retorn no pot ser anterior a la recollida (2026-11-28)', null)).toBe('env.err_data_anterior')
    expect(clauErrorEnvasos('retorn_previst_anterior: …', null)).toBe('env.err_previst_anterior')
    expect(clauErrorEnvasos('ja_anulat', null)).toBe('env.err_ja_anulat')
    expect(clauErrorEnvasos('sense_envasos: …', null)).toBe('env.err_sense_envasos')
    expect(clauErrorEnvasos('sense_retorn: …', null)).toBe('env.err_sense_retorn')
    expect(clauErrorEnvasos('qualsevol cosa', '42501')).toBe('env.err_permis')
    expect(clauErrorEnvasos('una altra', null)).toBeNull()
  })
  it('los de la recogida los traduce también el formulario de siempre', () => {
    expect(clauErrorBase('envasos_invalids: el nombre…', null)).toBe('env.err_envasos')
    expect(clauErrorBase('envasos_menys_que_retornats: ja se n’han retornat 3', null)).toBe('env.err_menys_que_retornats')
    expect(clauErrorBase('observacions_envasos_llargues: …', null)).toBe('env.err_obs_llargues')
    expect(clauErrorBase('retorn_previst_anterior: …', null)).toBe('env.err_previst_anterior')
  })
  it('y los de la operación realizada y el propietario, `textError`', () => {
    expect(textError(tCa, { missatge: 'propietari_invalid: ha de ser ofertant o fundacio', codi: '22023' }))
      .toBe(DICTS.ca['env.err_propietari'])
    expect(textError(tCa, { missatge: 'sense_retorn: sense retorn d\'envasos no hi ha propietari', codi: '22023' }))
      .toBe(DICTS.ca['env.err_sense_retorn'])
    expect(textError(tCa, { missatge: 'observacions_envasos_llargues: com a maxim 400 caracters', codi: '22023' }))
      .toBe(DICTS.ca['env.err_obs_llargues'])
  })
})

describe('la pestaña: filtros y lectura', () => {
  it('per_retornar = pendent + parcial; lo que no vale no llega a la base', () => {
    expect(argsFiltresEnvasos({ valors: { estat: 'per_retornar' }, desDe: '', finsA: '', cerca: '' }))
      .toEqual({ estat: ['pendent', 'parcial'] })
    expect(argsFiltresEnvasos({
      valors: { estat: 'retornat', propietari: 'fundacio', entitat: E1, ofertant: 'no-uuid' },
      desDe: '2026-11-01', finsA: '2026-11-30', cerca: '  E-26 ',
    })).toEqual({ estat: ['retornat'], propietari: ['fundacio'], entitat: [E1], desde: '2026-11-01', hasta: '2026-11-30', cerca: 'E-26' })
    expect(argsFiltresEnvasos({ valors: { estat: 'vell', propietari: 'x' }, desDe: 'x', finsA: '', cerca: '' })).toEqual({})
    expect(ambFiltresEnvasos({})).toBe(false)
    expect(ambFiltresEnvasos({ cerca: 'x' })).toBe(true)
    expect(rangInvertitEnvasos({ desde: '2026-12-01', hasta: '2026-11-01' })).toBe(true)
    expect(rangInvertitEnvasos({ desde: '2026-11-01' })).toBe(false)
  })
  it('lee la página con tolerancia (numeric como texto, claves que faltan)', () => {
    const p = llegeixSeguimentEnvasos({
      total: '2',
      totals: { lliurats: '18', retornats: 3, pendents: '15' },
      files: [
        {
          canalizacion_id: 'c1', excedente_id: 'x1', id_excedente: 'E-1', producto: 'Carbassa', data_recollida: '2026-11-28',
          propietari: 'ofertant', ofertant_id: P1, ofertant_nom: 'Finca', entitat_id: E1, entitat_nom: 'Banc',
          lliurats: '10', retornats: '3', pendents: '7', envasos_retorn_previst: '2026-11-29', envasos_observacions: null,
          estat: 'parcial', endarrerit: true,
          retorns: [
            { id: 'r1', quantitat: '3', data: '2026-11-29', nota: null, registrat_per: 'Anna', created_at: 'x', anulat_at: null, motiu_anulacio: null },
            { id: null },
          ],
        },
        { canalizacion_id: 'c2', estat: 'raro', lliurats: null, propietari: 'altre' },
        'brossa',
      ],
    })
    expect(p.total).toBe(2)
    expect(p.totals).toEqual({ lliurats: 18, retornats: 3, pendents: 15 })
    expect(p.files).toHaveLength(2)
    expect(p.files[0]).toMatchObject({ lliurats: 10, retornats: 3, pendents: 7, estat: 'parcial', endarrerit: true })
    expect(p.files[0].retorns).toEqual([
      { id: 'r1', quantitat: 3, data: '2026-11-29', nota: null, registrat_per: 'Anna', created_at: 'x', anulat_at: null, motiu_anulacio: null },
    ])
    expect(p.files[1]).toMatchObject({ estat: 'sense_recompte', lliurats: null, propietari: null, retorns: [] })
    expect(llegeixSeguimentEnvasos(null)).toEqual({ total: 0, totals: { lliurats: 0, retornats: 0, pendents: 0 }, files: [] })
  })
  it('las opciones de entidad y ofertante, sin repetir y por nombre', () => {
    const base = llegeixSeguimentEnvasos({ files: [
      { canalizacion_id: 'a', entitat_id: E1, entitat_nom: 'Zeta', ofertant_id: P1, ofertant_nom: 'Finca' },
      { canalizacion_id: 'b', entitat_id: E1, entitat_nom: 'Zeta', ofertant_id: null },
      { canalizacion_id: 'c', entitat_id: P1, entitat_nom: 'Àlfa' },
    ] }).files
    const o = opcionsEnvasos(base)
    expect(o.entitats.ids).toEqual([P1, E1])
    expect(o.ofertants).toEqual({ ids: [P1], noms: { [P1]: 'Finca' } })
  })
  it('los filtros que encuentran una entrega concreta', () => {
    expect(filtresDeLaFila({ entitat_id: E1, ofertant_id: P1, id_excedente: 'E-1' }))
      .toEqual({ entitat: [E1], ofertant: [P1], cerca: 'E-1' })
    expect(filtresDeLaFila({ entitat_id: null, ofertant_id: null, id_excedente: null })).toEqual({})
  })
})

describe('la recogida multiproducto, por línea', () => {
  const linia = {
    canalizacion_id: 'c1', resultat: 'coincideix' as const, kg: '10', kgAssignats: 10, motiu: '',
    envasos: { envasos: '4', previst: '2026-12-05', observacions: ' verdes ' },
  }
  it('manda los envases de la línea con retorno; sin retorno, la línea de siempre', () => {
    expect(liniesRecollida([linia])).toEqual([{
      canalizacion_id: 'c1', resultat: 'coincideix', envasos: 4, envasos_retorn_previst: '2026-12-05', envasos_observacions: 'verdes',
    }])
    expect(liniesRecollida([{ ...linia, envasos: null }])).toEqual([{ canalizacion_id: 'c1', resultat: 'coincideix' }])
    // «No recollit» anula: sin envases.
    expect(liniesRecollida([{ ...linia, resultat: 'no_recollit' }])).toEqual([{ canalizacion_id: 'c1', resultat: 'no_recollit' }])
  })
  it('exige los envases de una línea con retorno', () => {
    const ara = new Date('2026-11-30T12:00:00Z')
    expect(validaRecollidaMultiple([linia], null, ara).perLinia).toEqual({})
    expect(validaRecollidaMultiple([{ ...linia, envasos: { ...linia.envasos, envasos: '' } }], null, ara).perLinia)
      .toEqual({ c1: 'env.err_cal_envasos' })
    expect(validaRecollidaMultiple([{ ...linia, envasos: { ...linia.envasos, previst: '2026-11-01' } }], null, ara).perLinia)
      .toEqual({ c1: 'env.err_previst_anterior' })
  })
})

describe('la operación realizada', () => {
  const AVUI = '2026-11-25'
  it('sin respuesta, la llamada es la de antes; con «Sí», el propietario (el elegido o la sugerencia)', () => {
    const f = formInicial(AVUI)
    expect('p_retorn_envasos' in argumentsOperacio(f)).toBe(false)
    expect(argumentsOperacio({ ...f, retornEnvasos: 'no' })).toMatchObject({ p_retorn_envasos: false })
    expect('p_envasos_propietari' in argumentsOperacio({ ...f, retornEnvasos: 'no' })).toBe(false)
    expect(argumentsOperacio({ ...f, retornEnvasos: 'si' }))
      .toMatchObject({ p_retorn_envasos: true, p_envasos_propietari: 'ofertant' })
    expect(argumentsOperacio({ ...f, retornEnvasos: 'si', tipus: 'espigolada' }).p_envasos_propietari).toBe('fundacio')
    expect(argumentsOperacio({ ...f, retornEnvasos: 'si', tipus: 'espigolada', propietariEnvasos: 'ofertant' }).p_envasos_propietari)
      .toBe('ofertant')
    expect(propietariOperacio({ tipus: 'excedent', propietariEnvasos: '' })).toBe('ofertant')
  })
})

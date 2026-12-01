// «Envasos pendents de retorn» con los filtros unificados (01-12-2026): la definición de los
// filtros (con la migración de lo guardado por la barra vieja), las facetas, el orden en el
// servidor y las columnas del Excel/PDF (`src/lib/envasosLlistat.ts`).

import { describe, expect, it } from 'vitest'
import {
  COLS_ORDRE_ENVASOS, DEF_FILTRES_ENVASOS, DIMENSIONS_ENVASOS, ORDRE_ENVASOS_PER_DEFECTE, clauColEnvasos, clauDimEnvasos,
  clauErrorLlistatEnvasos, defExportEnvasos, etiquetesFacetesEnvasos, llegeixFacetesEnvasos, nivellColumnesEnvasos,
  nombreColumnesEnvasos, ordreServidorEnvasos, textEstatEnvasos, textOpcioEnvasos, textOrdreEnvasos,
} from '../src/lib/envasosLlistat'
import { aUrl, actius, deUrl, inicial, normalitza, xipsDe } from '../src/lib/filtresDef'
import { alterna, llegeixOrdreUrl } from '../src/lib/ordreTaula'
import { filesExcel, textValor, textosExport } from '../src/lib/exportLlistat'
import type { EnvasosSeguimentFila } from '../src/types'
import { DICTS } from '../src/lib/i18n'

const E1 = '11111111-1111-1111-1111-111111111111'
const P1 = '22222222-2222-2222-2222-222222222222'
const tCa = (k: string, p?: Record<string, string | number>) => {
  let s = DICTS.ca[k] ?? k
  for (const [a, v] of Object.entries(p ?? {})) s = s.replaceAll(`{${a}}`, String(v))
  return s
}

const FILA: EnvasosSeguimentFila = {
  canalizacion_id: 'c1', excedente_id: 'x1', id_excedente: 'E-261201-ABC-001-1', producto: 'Carbassa',
  data_recollida: '2026-11-28', propietari: 'ofertant', ofertant_id: P1, ofertant_nom: 'Finca',
  entitat_id: E1, entitat_nom: 'Banc', lliurats: 10, retornats: 3, pendents: 7,
  envasos_retorn_previst: '2026-11-30', envasos_observacions: 'Caixes verdes', estat: 'parcial', endarrerit: true, retorns: [],
}

describe('los filtros', () => {
  it('por defecto, «per retornar» (pendent + parcial), que cuenta y sale como dos chips', () => {
    const f = inicial(DEF_FILTRES_ENVASOS)
    expect(f).toEqual({ estat: ['pendent', 'parcial'] })
    expect(actius(DEF_FILTRES_ENVASOS, f)).toBe(2)
    expect(xipsDe(DEF_FILTRES_ENVASOS, f).map((x) => x.id)).toEqual(['estat:pendent', 'estat:parcial'])
  })
  it('migra lo que guardaba la barra vieja (un valor por dimensión, `per_retornar`, fechas en la raíz)', () => {
    const v1 = JSON.stringify({ valors: { estat: 'per_retornar', propietari: 'fundacio', entitat: E1 }, desDe: '2026-11-01', finsA: '' })
    expect(inicial(DEF_FILTRES_ENVASOS, { v1 })).toEqual({
      desde: '2026-11-01', estat: ['pendent', 'parcial'], propietari: ['fundacio'], entitat: [E1],
    })
    expect(inicial(DEF_FILTRES_ENVASOS, { v1: JSON.stringify({ valors: { estat: 'retornat' } }) })).toEqual({ estat: ['retornat'] })
    // Un valor que ya no existe no llega a la base; sin nada que valga, el de por defecto.
    expect(inicial(DEF_FILTRES_ENVASOS, { v1: JSON.stringify({ valors: { estat: 'vell', propietari: 'x' } }) }))
      .toEqual({ estat: ['pendent', 'parcial'] })
  })
  it('normaliza: listas cerradas sin valores raros, uuid en minúscula, «sense valor» en las abiertas', () => {
    expect(normalitza(DEF_FILTRES_ENVASOS, {
      estat: ['pendent', 'per_retornar', null], propietari: ['fundacio', null], entitat: [E1.toUpperCase(), 'no-uuid', null],
      producte: ['Carbassa', null], altra: ['x'],
    })).toEqual({ estat: ['pendent'], propietari: ['fundacio'], entitat: [E1, null], producte: ['Carbassa', null] })
  })
  it('la URL lleva su propio prefijo (`fe_`) y no lee los `f_` de Sortides', () => {
    const p = new URLSearchParams('pestanya=envasos&f_zona=Garraf&fe_estat=retornat&fe_producte=Carbassa&envasos=c1')
    expect(deUrl(DEF_FILTRES_ENVASOS, p)).toEqual({ estat: ['retornat'], producte: ['Carbassa'] })
    expect(deUrl(DEF_FILTRES_ENVASOS, new URLSearchParams('f_zona=Garraf'))).toBeNull()
    const out = aUrl(DEF_FILTRES_ENVASOS, p, { estat: ['pendent'] })
    expect(out.getAll('fe_estat')).toEqual(['pendent'])
    expect(out.get('fe_producte')).toBeNull()
    expect(out.get('f_zona')).toBe('Garraf')
    expect(out.get('envasos')).toBe('c1')
  })
  it('cada dimensión tiene su nombre y sus opciones su texto, en los dos idiomas', () => {
    for (const d of DIMENSIONS_ENVASOS) {
      expect(DICTS.ca[clauDimEnvasos(d)]).toBeDefined()
      expect(DICTS.es[clauDimEnvasos(d)]).toBeDefined()
    }
    expect(textOpcioEnvasos('estat', 'parcial', null, tCa)).toBe('Parcial')
    expect(textOpcioEnvasos('propietari', 'fundacio', null, tCa)).toBe('Fundació')
    expect(textOpcioEnvasos('entitat', E1, 'Banc', tCa)).toBe('Banc')
    expect(textOpcioEnvasos('entitat', E1, null, tCa)).toBe(E1)
    expect(textOpcioEnvasos('producte', null, null, tCa)).toBe(DICTS.ca['pf.sense_valor'])
  })
})

describe('las facetas', () => {
  it('lee con tolerancia y recoge las etiquetas para los chips', () => {
    const f = llegeixFacetesEnvasos({
      estat: [{ valor: 'pendent', etiqueta: 'pendent', n: '3', seleccionat: true }, 'brossa', { valor: '' }],
      entitat: [{ valor: E1, etiqueta: 'Banc', n: 2 }, { valor: null, etiqueta: null, n: 1 }],
    })
    expect(f.estat).toEqual([{ valor: 'pendent', etiqueta: 'pendent', n: 3 }])
    expect(f.entitat).toEqual([{ valor: E1, etiqueta: 'Banc', n: 2 }, { valor: null, etiqueta: null, n: 1 }])
    expect(f.producte).toEqual([])
    expect(etiquetesFacetesEnvasos(f)).toEqual([['estat:pendent', 'pendent'], [`entitat:${E1}`, 'Banc']])
    expect(llegeixFacetesEnvasos(null).ofertant).toEqual([])
  })
  it('traduce los rechazos de la base', () => {
    expect(clauErrorLlistatEnvasos('rang_invertit: la data inicial…')).toBe('env.err_rang')
    expect(clauErrorLlistatEnvasos('filtre_desconegut: altra')).toBe('pf.err_filtre')
    expect(clauErrorLlistatEnvasos('propietari_invalid')).toBe('env.err_propietari')
    expect(clauErrorLlistatEnvasos('qualsevol cosa')).toBe('env.err_carrega')
  })
})

describe('el orden', () => {
  it('el de hoy no es ninguna columna: `p_ordre = null`', () => {
    expect(ordreServidorEnvasos(ORDRE_ENVASOS_PER_DEFECTE)).toBeNull()
    expect(ordreServidorEnvasos({ col: 'pendents', dir: 'desc' })).toBe('pendents_desc')
    expect(ordreServidorEnvasos({ col: 'inventada', dir: 'asc' })).toBeNull()
  })
  it('las columnas son las que acepta la RPC, con su cabecera', () => {
    expect(COLS_ORDRE_ENVASOS.map((c) => c.col)).toEqual(
      ['producte', 'ofertant', 'entitat', 'data', 'lliurats', 'retornats', 'pendents', 'previst', 'propietari', 'estat'])
    for (const c of COLS_ORDRE_ENVASOS) expect(DICTS.ca[clauColEnvasos(c.col)]).toBeDefined()
  })
  it('primer clic: texto A-Z, cifras de más a menos, el retorno previsto lo más próximo primero', () => {
    expect(alterna(ORDRE_ENVASOS_PER_DEFECTE, 'producte', COLS_ORDRE_ENVASOS)).toEqual({ col: 'producte', dir: 'asc' })
    expect(alterna(ORDRE_ENVASOS_PER_DEFECTE, 'pendents', COLS_ORDRE_ENVASOS)).toEqual({ col: 'pendents', dir: 'desc' })
    expect(alterna(ORDRE_ENVASOS_PER_DEFECTE, 'previst', COLS_ORDRE_ENVASOS)).toEqual({ col: 'previst', dir: 'asc' })
    expect(alterna({ col: 'previst', dir: 'asc' }, 'previst', COLS_ORDRE_ENVASOS)).toEqual({ col: 'previst', dir: 'desc' })
  })
  it('la URL: `col.dir`; lo demás, el de hoy', () => {
    const o = { perDefecte: ORDRE_ENVASOS_PER_DEFECTE }
    expect(llegeixOrdreUrl('data.asc', COLS_ORDRE_ENVASOS, o)).toEqual({ col: 'data', dir: 'asc' })
    expect(llegeixOrdreUrl('defecte.asc', COLS_ORDRE_ENVASOS, o)).toEqual(ORDRE_ENVASOS_PER_DEFECTE)
    expect(llegeixOrdreUrl('x', COLS_ORDRE_ENVASOS, o)).toEqual(ORDRE_ENVASOS_PER_DEFECTE)
  })
  it('en texto, para el fichero', () => {
    expect(textOrdreEnvasos(ORDRE_ENVASOS_PER_DEFECTE, tCa)).toBe(DICTS.ca['ord.per_defecte'])
    expect(textOrdreEnvasos({ col: 'pendents', dir: 'desc' }, tCa)).toBe('Pendents (descendent)')
  })
})

describe('las columnas que caben', () => {
  it('por el ancho medido del contenedor, no por la ventana', () => {
    expect(nivellColumnesEnvasos(0)).toBe(0)
    expect(nivellColumnesEnvasos(407)).toBe(0)
    expect(nivellColumnesEnvasos(560)).toBe(1)
    expect(nivellColumnesEnvasos(807)).toBe(2)
    expect(nivellColumnesEnvasos(1079)).toBe(2)
    expect(nivellColumnesEnvasos(1232)).toBe(3)
    expect([0, 1, 2, 3].map((n) => nombreColumnesEnvasos(n as 0 | 1 | 2 | 3))).toEqual([3, 5, 8, 11])
  })
})

describe('la exportación', () => {
  const def = defExportEnvasos(tCa)
  const ctx = { filtres: [], generat: new Date('2026-12-01T10:00:00Z'), textos: textosExport(tCa) }
  it('las columnas de la tabla en el PDF; la oferta y las observaciones, además, en el Excel', () => {
    const pdf = def.columnes.filter((c) => c.pdf).map((c) => c.clau)
    expect(pdf).toEqual(['producte', 'ofertant', 'entitat', 'data', 'lliurats', 'retornats', 'pendents', 'previst', 'propietari', 'estat'])
    expect(def.columnes.map((c) => c.clau)).toEqual(expect.arrayContaining(['oferta', 'observacions']))
    expect(def.usIntern).toBeFalsy()
  })
  it('los valores, traducidos y con su tipo', () => {
    const col = (k: string) => def.columnes.find((c) => c.clau === k)!
    expect(textValor(col('data'), FILA)).toBe('28/11/2026')
    expect(textValor(col('pendents'), FILA)).toBe('7')
    expect(textValor(col('propietari'), FILA)).toBe('Ofertant')
    expect(textValor(col('estat'), FILA)).toBe(textEstatEnvasos(FILA, tCa))
    expect(textEstatEnvasos(FILA, tCa)).toContain(DICTS.ca['env.endarrerit'])
    expect(textEstatEnvasos({ estat: 'retornat', endarrerit: false }, tCa)).toBe('Retornat')
    const [cap, fila] = filesExcel(def, [FILA], ctx)
    expect(cap).toHaveLength(def.columnes.length)
    expect(fila[def.columnes.findIndex((c) => c.clau === 'lliurats')]).toMatchObject({ value: 10, type: Number })
    expect(fila[def.columnes.findIndex((c) => c.clau === 'observacions')]).toEqual({ value: 'Caixes verdes' })
  })
})

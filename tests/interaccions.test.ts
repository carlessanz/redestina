// «Interaccions i seguiment» (proceso 1.2): la lógica pura de `/equip/interaccions`
// (`src/lib/interaccions.ts`) y su paridad con las RPC de filtros unificados (20270627100300).

import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  COLS_ORDRE_INTERACCIONS, DEF_INTERACCIONS, DIMENSIONS_INTERACCIONS, ESTATS_SEGUIMENT_FILTRE, ORDRE_PER_DEFECTE_INTERACCIONS,
  VISTES_INTERACCIONS, classeEstatSeguiment, clauBuit, clauCanal, clauColOrdreInteraccions, clauDimInteraccions,
  clauErrorInteraccions, clauEstatSeguiment, clauRangInteraccions, clauTipus, clauVista, defExportInteraccions, esCodiIne,
  llegeixFacetesInteraccions, llegeixFilaInteraccio, llegeixPaginaInteraccions, llegeixVista, rutaFitxaInteraccions,
  textOpcioInteraccions,
} from '../src/lib/interaccions'
import { clauDesatV1, inicial, migraV1, normalitza } from '../src/lib/filtresDef'
import { filesExcel, nomFitxer, textosExport } from '../src/lib/exportLlistat'
import { CANALS_NOTA, TIPUS_NOTA_LLEGITS } from '../src/lib/notesInternes'
import { DICTS } from '../src/lib/i18n'

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..')
const UUID = '0b0b0b0b-1111-4222-8333-444455556666'
const t = (k: string, p?: Record<string, string | number>) => {
  let s = DICTS.ca[k] ?? k
  for (const [a, b] of Object.entries(p ?? {})) s = s.replace(`{${a}}`, String(b))
  return s
}

describe('la vista de la URL', () => {
  it('por defecto, pendents; lo que no existe, también', () => {
    expect(llegeixVista(null)).toBe('pendents')
    expect(llegeixVista('xyz')).toBe('pendents')
    expect(llegeixVista('historial')).toBe('historial')
    expect(llegeixVista('previsions')).toBe('previsions')
  })

  it('la ficha se abre en «Gestió interna»', () => {
    expect(rutaFitxaInteraccions(UUID)).toBe(`/equip/entitats/${UUID}?pestanya=intern`)
  })
})

describe('DEF_INTERACCIONS', () => {
  it('normaliza: uuid en minúscula, cerradas solo con sus valores, null donde vale', () => {
    const f = normalitza(DEF_INTERACCIONS, {
      entitat: [UUID.toUpperCase(), 'no-uuid', null], tipus: ['prospeccio', 'visita', null], estat: ['pendent', 'obert'],
      comarca: ['Maresme', null], responsable: [null], producte: ['Tomàquet'], desde: '2026-11-01', hasta: '31/12/2026',
      prev_desde: '2026-12-01', zona: ['Maresme'],
    })
    expect(f).toEqual({
      desde: '2026-11-01', prev_desde: '2026-12-01', entitat: [UUID], comarca: ['Maresme', null],
      tipus: ['prospeccio'], responsable: [null], producte: ['Tomàquet'], estat: ['pendent'],
    })
  })

  it('migra lo guardado por la barra de antes (misma clave)', () => {
    const v1 = JSON.stringify({
      valors: { entitat: UUID, zona: 'Baix Llobregat', tipus: 'prospeccio', estat: 'pendent', prev_desde: '2026-12-01', prev_hasta: '2026-12-31' },
      desDe: '2026-11-01', finsA: '2026-11-30',
    })
    expect(migraV1(DEF_INTERACCIONS, v1)).toEqual({
      desde: '2026-11-01', hasta: '2026-11-30', prev_desde: '2026-12-01', prev_hasta: '2026-12-31',
      entitat: [UUID], comarca: ['Baix Llobregat'], tipus: ['prospeccio'], estat: ['pendent', 'vencut'],
    })
    // Un municipio (código INE) va a `municipi`; «Vençut» se queda solo.
    expect(migraV1(DEF_INTERACCIONS, JSON.stringify({ valors: { zona: '08101', estat: 'vencut' } })))
      .toEqual({ municipi: ['08101'], estat: ['vencut'] })
    expect(inicial(DEF_INTERACCIONS, { v1: JSON.stringify({ valors: { zona: '08101' } }) })).toEqual({ municipi: ['08101'] })
    expect(clauDesatV1('equip-interaccions')).toBe('redestina-filtres:equip-interaccions')
  })

  it('el código INE', () => {
    expect(esCodiIne('08101')).toBe(true)
    expect(esCodiIne('Maresme')).toBe(false)
  })

  it('el texto de una opción', () => {
    expect(textOpcioInteraccions('tipus', 'prospeccio', null, t)).toBe('Prospecció')
    expect(textOpcioInteraccions('estat', 'vencut', null, t)).toBe('Vençut')
    expect(textOpcioInteraccions('municipi', '08101', 'l’Hospitalet de Llobregat', t)).toBe('l’Hospitalet de Llobregat')
    expect(textOpcioInteraccions('responsable', null, null, t)).toBe(DICTS.ca['pf.sense_valor'])
    expect(textOpcioInteraccions('producte', 'Poma', '', t)).toBe('Poma')
  })

  it('los errores de la RPC', () => {
    expect(clauErrorInteraccions('rang_invertit: la data inicial…')).toBe('ixs.err_rang')
    expect(clauErrorInteraccions('filtre_desconegut: zona')).toBe('pf.err_filtre')
    expect(clauErrorInteraccions('lo que sea')).toBe('c.load_error')
  })
})

describe('el orden por vista', () => {
  it('el de siempre es una columna de la vista', () => {
    for (const v of VISTES_INTERACCIONS) {
      expect(COLS_ORDRE_INTERACCIONS[v].map((c) => c.col)).toContain(ORDRE_PER_DEFECTE_INTERACCIONS[v].col)
    }
    expect(ORDRE_PER_DEFECTE_INTERACCIONS).toEqual({
      pendents: { col: 'propera_data', dir: 'asc' }, historial: { col: 'data', dir: 'desc' }, previsions: { col: 'previsio_data', dir: 'asc' },
    })
  })
})

describe('la exportación', () => {
  it('lleva la marca de uso interno y las columnas de la nota', () => {
    for (const v of VISTES_INTERACCIONS) {
      const def = defExportInteraccions(v, t)
      expect(def.usIntern).toBe(true)
      const claus = def.columnes.map((c) => c.clau)
      for (const k of ['text', 'canal', 'autor', 'propera_accio', 'resultat', 'previsio_producte', 'previsio_kg', 'previsio_data']) {
        expect(claus).toContain(k)
      }
      expect(new Set(claus).size).toBe(claus.length)
      expect(def.columnes.filter((c) => c.pdf).length).toBeGreaterThanOrEqual(6)
      expect(nomFitxer(def, 'xlsx', new Date(2026, 11, 1))).toBe(`US-INTERN-interaccions-${v}-2026-12-01.xlsx`)
    }
  })

  it('primera fila del Excel: la marca; y los valores traducidos', () => {
    const def = defExportInteraccions('historial', t)
    const fila = llegeixFilaInteraccio({
      id: 'a', organizacion_id: 'o', organitzacio: 'Ent', tipus: 'prospeccio', canal: 'whatsapp', text: 'Nota completa',
      estat_seguiment: 'vencut', previsio_kg: '12.5', data: '2026-11-30T10:00:00Z',
    })
    const ctx = { filtres: [], generat: new Date(), textos: textosExport(t) }
    const rows = filesExcel(def, [fila], ctx)
    expect(rows[0]).toEqual([{ value: DICTS.ca['expl.us_intern'], fontWeight: 'bold' }])
    const cap = rows[1].map((c) => (c && 'value' in c ? c.value : null))
    const dades = rows[2]
    const val = (k: string) => { const c = dades[cap.indexOf(def.columnes.find((x) => x.clau === k)!.capcalera)]; return c && 'value' in c ? c.value : null }
    expect(val('tipus')).toBe('Prospecció')
    expect(val('canal')).toBe('WhatsApp')
    expect(val('estat')).toBe('Vençut')
    expect(val('text')).toBe('Nota completa')
    expect(val('previsio_kg')).toBe(12.5)
  })
})

describe('lectura defensiva', () => {
  it('una fila con numéricos en texto y estado raro', () => {
    const f = llegeixFilaInteraccio({ id: 'a', organizacion_id: 'o', tipus: 'operativa', estat_seguiment: 'xyz', previsio_kg: '12.5', text: 'hola' })
    expect(f.previsio_kg).toBe(12.5)
    expect(f.estat_seguiment).toBe('sense')
    expect(f.organitzacio).toBeNull()
  })

  it('la página', () => {
    const p = llegeixPaginaInteraccions({ total: '3', files: [{ id: 'a' }] })
    expect(p.total).toBe(3)
    expect(p.files).toHaveLength(1)
    expect(llegeixPaginaInteraccions(null)).toEqual({ total: 0, files: [] })
  })

  it('las facetas y los totales de las tres vistas', () => {
    const r = llegeixFacetesInteraccions({
      tipus: [{ valor: 'prospeccio', etiqueta: 'prospeccio', n: '2', seleccionat: false }, { valor: 3 }, null],
      comarca: [{ valor: null, etiqueta: null, n: 1 }],
      comptes: { pendents: 1, historial: '5', previsions: 'x' },
    })
    expect(r.facetes.tipus).toEqual([{ valor: 'prospeccio', etiqueta: 'prospeccio', n: 2 }])
    expect(r.facetes.comarca).toEqual([{ valor: null, etiqueta: null, n: 1 }])
    expect(r.facetes.entitat).toEqual([])
    expect(r.comptes).toEqual({ pendents: 1, historial: 5, previsions: 0 })
    expect(llegeixFacetesInteraccions(null).comptes).toEqual({ pendents: 0, historial: 0, previsions: 0 })
  })
})

describe('las etiquetas existen en los dos idiomas', () => {
  const claus = [
    ...VISTES_INTERACCIONS.map(clauVista), ...VISTES_INTERACCIONS.map(clauBuit),
    ...TIPUS_NOTA_LLEGITS.map(clauTipus), ...ESTATS_SEGUIMENT_FILTRE.map(clauEstatSeguiment),
    ...CANALS_NOTA.map(clauCanal), ...DIMENSIONS_INTERACCIONS.map(clauDimInteraccions),
    ...VISTES_INTERACCIONS.flatMap((v) => COLS_ORDRE_INTERACCIONS[v].map((c) => clauColOrdreInteraccions(c.col))),
    clauRangInteraccions('periode'), clauRangInteraccions('previsio'),
    clauTipus('visita'),
  ]
  it.each(claus)('%s', (k) => {
    expect(DICTS.ca[k]).toBeTruthy()
    expect(DICTS.es[k]).toBeTruthy()
  })

  it('vencido en `aviso`, hecho en `exito` (solo tokens)', () => {
    expect(classeEstatSeguiment('vencut')).toContain('aviso')
    expect(classeEstatSeguiment('fet')).toContain('exito')
  })
})

describe('paridad con las RPC de filtros (20270627100300)', () => {
  const sql = readFileSync(join(RAIZ, 'supabase/migrations/20270627100300_interaccions_filtres.sql'), 'utf-8')
  it('las vistas, los estados, los tipos y las dimensiones', () => {
    expect(sql).toContain(`p_vista not in (${VISTES_INTERACCIONS.map((v) => `'${v}'`).join(', ')})`)
    expect(sql).toContain(`array['sense', 'pendent', 'vencut', 'fet']`)
    expect([...ESTATS_SEGUIMENT_FILTRE].sort()).toEqual(['fet', 'pendent', 'sense', 'vencut'])
    for (const tipus of TIPUS_NOTA_LLEGITS) expect(sql).toContain(`'${tipus}'`)
    expect(sql).toContain(`values ${DIMENSIONS_INTERACCIONS.map((d) => `('${d}')`).join(', ')}`)
  })

  it('las columnas ordenables de cada vista', () => {
    for (const v of VISTES_INTERACCIONS) {
      const cols = COLS_ORDRE_INTERACCIONS[v].map((c) => `'${c.col}'`).join(', ')
      expect(sql).toContain(`array[${cols}]`)
    }
  })
})

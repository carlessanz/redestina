// Espigolades (fase 4 de diciembre, 30-11-2026; `20270624100000`): la lógica pura de las pantallas.
// La autoridad es la base (`desar_dades_espigolada`, `desar_projecte_subvencio`,
// `espigolades_llistat`…): esto comprueba que la pantalla anticipa sus reglas, manda el estado
// COMPLETO, lee con tolerancia lo que devuelve el listado y traduce sus códigos.

import { describe, expect, it } from 'vitest'
import {
  CLAU_COL_ESPIGOLADES, CLAU_DIM_ESPIGOLADES, COLS_ORDRE_ESPIGOLADES, DEF_ESPIGOLADES, DIMENSIONS_ESPIGOLADES,
  ENTRADA_ESPIGOLADA_BUIDA, ERRORS_ESPIGOLADES, ESTATS_ESPIGOLADA_PROCES, FILTRE_PARTICIPANTS,
  LLINDARS_COLUMNES_ESPIGOLADES, ORDRE_PER_DEFECTE_ESPIGOLADES, TOTS_ESTATS_ESPIGOLADA, nivellColumnesEspigolades, argsDadesEspigolada, clauErrorEspigolades, clauFiltreParticipants,
  codiRepetit, entradaBuida, entradaEspigolada, entradesIguals, filtresDeLEspigolada, llegeixFacetesEspigolades,
  llegeixFilaEspigolada, llegeixLlistatEspigolades, llegeixParticipants, opcionsProjecte, ordreServidorEspigolades,
  sortidesVives, textAlbara, textParticipants, textProjecte, usosPerProjecte, validaEspigolada, validaProjecte,
} from '../src/lib/espigolades'
import { actius, clauDesatV1, inicial, migraV1, normalitza, aUrl } from '../src/lib/filtresDef'
import { textError } from '../src/lib/textError'
import { DICTS } from '../src/lib/i18n'
import type { ProjecteSubvencio } from '../src/types'

const U1 = '11111111-1111-1111-1111-111111111111'
const U2 = '22222222-2222-2222-2222-222222222222'
const t = (k: string, p?: Record<string, string | number>) => {
  let s = DICTS.ca[k] ?? k
  for (const [a, v] of Object.entries(p ?? {})) s = s.replaceAll(`{${a}}`, String(v))
  return s
}

const projecte = (id: string, codi: string, actiu = true): ProjecteSubvencio => ({
  id, codi, nom: `Nom ${codi}`, actiu, created_at: '', creat_per: null, actualitzat_at: null, actualitzat_per: null,
})

describe('el catálogo de proyectos', () => {
  it('valida código y nombre con los topes de la base', () => {
    expect(validaProjecte({ codi: 'FSE-26', nom: 'Fons social' })).toBeNull()
    expect(validaProjecte({ codi: '  ', nom: 'x' })).toBe('esp.err_cal_codi')
    expect(validaProjecte({ codi: 'A', nom: ' ' })).toBe('esp.err_cal_nom')
    expect(validaProjecte({ codi: 'x'.repeat(41), nom: 'x' })).toBe('esp.err_codi_llarg')
    expect(validaProjecte({ codi: 'x'.repeat(40), nom: 'y'.repeat(201) })).toBe('esp.err_nom_llarg')
  })
  it('el código repetido, sin distinguir mayúsculas y sin contarse a sí mismo', () => {
    const ps = [projecte(U1, 'FSE-26')]
    expect(codiRepetit('fse-26 ', ps)).toBe(true)
    expect(codiRepetit('fse-26', ps, U1)).toBe(false)
    expect(codiRepetit('', ps)).toBe(false)
  })
  it('opciones: los activos por código, y el desactivado que ya lleva la espigolada', () => {
    const ps = [projecte(U2, 'ZZ'), projecte(U1, 'AA', false), projecte('33333333-3333-3333-3333-333333333333', 'MM')]
    expect(opcionsProjecte(ps, null, (x) => `${x}!`).map((o) => o.text)).toEqual(['MM · Nom MM', 'ZZ · Nom ZZ'])
    expect(opcionsProjecte(ps, U1, (x) => `${x}!`).map((o) => o.text)).toEqual(['AA · Nom AA!', 'MM · Nom MM', 'ZZ · Nom ZZ'])
  })
  it('cuenta los usos y compone el texto', () => {
    expect(usosPerProjecte([{ projecte_id: U1 }, { projecte_id: U1 }, { projecte_id: null }]).get(U1)).toBe(2)
    expect(textProjecte({ codi: 'A', nom: 'B' })).toBe('A · B')
    expect(textProjecte({ codi: 'A', nom: null })).toBe('A')
    expect(textProjecte(null)).toBe('—')
  })
})

describe('los datos de una espigolada', () => {
  it('lee los participantes: vacío = null, lo que no es un entero = NaN', () => {
    expect(llegeixParticipants('')).toBeNull()
    expect(llegeixParticipants(' 12 ')).toBe(12)
    expect(llegeixParticipants('0')).toBe(0)
    expect(llegeixParticipants('1,5')).toBeNaN()
    expect(llegeixParticipants('-1')).toBeNaN()
    expect(llegeixParticipants('100001')).toBeNaN()
  })
  it('valida la coherencia como la base (nous ≤ total, homes + dones ≤ total, desglose con total)', () => {
    const ok = { ...ENTRADA_ESPIGOLADA_BUIDA, totals: '10', nous: '4', homes: '5', dones: '5' }
    expect(validaEspigolada(ENTRADA_ESPIGOLADA_BUIDA)).toBeNull()
    expect(validaEspigolada(ok)).toBeNull()
    expect(validaEspigolada({ ...ok, homes: '3', dones: '2' })).toBeNull()
    expect(validaEspigolada({ ...ok, nous: 'x' })).toBe('esp.err_participants')
    expect(validaEspigolada({ ...ok, totals: '' })).toBe('esp.err_sense_total')
    expect(validaEspigolada({ ...ok, nous: '11' })).toBe('esp.err_nous')
    expect(validaEspigolada({ ...ok, homes: '6' })).toBe('esp.err_homes_dones')
    expect(validaEspigolada({ ...ok, observacions: 'x'.repeat(401) })).toBe('esp.err_obs_llargues')
  })
  it('manda el ESTADO COMPLETO: lo vacío va como null', () => {
    expect(argsDadesEspigolada(U1, { ...ENTRADA_ESPIGOLADA_BUIDA, projecte: U2, totals: '8', observacions: '  ' })).toEqual({
      p_excedente: U1, p_projecte: U2, p_entitat_social: null, p_totals: 8, p_nous: null, p_homes: null,
      p_dones: null, p_observacions: null,
    })
  })
  it('parte de lo guardado y sabe si se ha tocado', () => {
    const e = entradaEspigolada({ projecte_id: U1, entitat_social_id: null, participants_totals: 0, observacions: 'hola' })
    expect(e).toEqual({ ...ENTRADA_ESPIGOLADA_BUIDA, projecte: U1, totals: '0', observacions: 'hola' })
    expect(entradaBuida(ENTRADA_ESPIGOLADA_BUIDA)).toBe(true)
    expect(entradaBuida(e)).toBe(false)
    expect(entradesIguals(e, { ...e, observacions: 'hola ' })).toBe(true)
    expect(entradesIguals(e, { ...e, totals: '1' })).toBe(false)
  })
  it('los participantes en una línea', () => {
    expect(textParticipants({ participants_totals: null, participants_nous: 2, participants_homes: null, participants_dones: null }, t)).toBeNull()
    expect(textParticipants({ participants_totals: 12, participants_nous: null, participants_homes: null, participants_dones: null }, t)).toBe('12')
    expect(textParticipants({ participants_totals: 12, participants_nous: 3, participants_homes: 5, participants_dones: 6 }, t))
      .toBe('12 (3 nous · 5 H · 6 D)')
  })
})

describe('los rechazos de la base', () => {
  it('cada código tiene su texto en los dos idiomas, y ninguno contiene a otro', () => {
    for (const [, clau] of ERRORS_ESPIGOLADES) {
      expect(DICTS.ca[clau], clau).toBeDefined()
      expect(DICTS.es[clau], clau).toBeDefined()
    }
    const codis = ERRORS_ESPIGOLADES.map(([c]) => c)
    for (const a of codis) for (const b of codis) if (a !== b) expect(a.includes(b), `${a} ⊃ ${b}`).toBe(false)
  })
  it('traduce el mensaje de la RPC (y el 42501)', () => {
    expect(clauErrorEspigolades('participants_incoherents: els nous i la suma…', '22023')).toBe('esp.err_incoherents')
    expect(clauErrorEspigolades('codi_duplicat: ja hi ha un projecte amb el codi X', '22023')).toBe('esp.err_codi_duplicat')
    // `cal_nom` y `observacions_llargues`: el texto de ESTA pantalla, no el común.
    expect(clauErrorEspigolades('cal_nom', '22023')).toBe('esp.err_cal_nom')
    expect(clauErrorEspigolades('observacions_llargues: com a maxim 400 caracters', '22023')).toBe('esp.err_obs_llargues')
    expect(clauErrorEspigolades('responsable_no_equip: el responsable…', '22023')).toBe('esp.err_responsable_no_equip')
    expect(clauErrorEspigolades('qualsevol cosa', '42501')).toBe('esp.err_permis')
    expect(clauErrorEspigolades('una altra cosa', '22023')).toBeNull()
  })
  it('`textError` también conoce los códigos nuevos', () => {
    const tt = (k: string) => `T(${k})`
    expect(textError(tt, { missatge: 'projecte_inactiu: aquest projecte…', codi: '22023' })).toBe('T(esp.err_projecte_inactiu)')
    expect(textError(tt, { missatge: 'entitat_no_social: …', codi: '22023' })).toBe('T(esp.err_entitat_no_social)')
    expect(textError(tt, { missatge: 'no_es_espigolada: …', codi: '22023' })).toBe('T(esp.err_no_es_espigolada)')
    expect(textError(tt, { missatge: 'cal_responsable', codi: '22023' })).toBe('T(esp.err_cal_responsable)')
    expect(textError(tt, { missatge: 'oferta_inexistent', codi: '22023' })).toBe('T(esp.err_oferta_inexistent)')
  })
})

describe('la pestaña «Espigolades»', () => {
  it('el panel: la definición normaliza a lo que acepta `espigolades_llistat`', () => {
    expect(normalitza(DEF_ESPIGOLADES, {
      projecte: [U1.toUpperCase(), 'no-uuid', null], responsable: [U2], productor: ['x'], comarca: [' Segarra ', null],
      estat: ['cerrada', 'raro'], participants: ['sense', 'amb', 'altre'], desde: '2026-01-01', hasta: '2026-02-30',
      cerca: ' Carbassa ', sense_participants: true,
    })).toEqual({
      desde: '2026-01-01', cerca: 'Carbassa', projecte: [U1, null], responsable: [U2], comarca: ['Segarra', null],
      estat: ['cerrada'], participants: ['sense', 'amb'],
    })
    // Las cerradas no admiten «sense valor».
    expect(normalitza(DEF_ESPIGOLADES, { estat: [null], participants: [null] })).toEqual({})
    expect(DEF_ESPIGOLADES.dimensions.map((d) => d.clau)).toEqual([...DIMENSIONS_ESPIGOLADES])
    expect(DEF_ESPIGOLADES.prefixUrl).toBe('fg_')
  })
  it('lo guardado por la barra de antes (v1, misma clave) se migra sin traducir', () => {
    expect(clauDesatV1('equip-espigolades')).toBe('redestina-filtres:equip-espigolades')
    const v1 = JSON.stringify({
      valors: { projecte: U1, participants: 'sense', estat: 'cerrada', comarca: 'Urgell', raro: 'x' },
      desDe: '2026-01-01', finsA: '2026-06-30',
    })
    expect(migraV1(DEF_ESPIGOLADES, v1)).toEqual({
      desde: '2026-01-01', hasta: '2026-06-30', projecte: [U1], comarca: ['Urgell'], estat: ['cerrada'], participants: ['sense'],
    })
    // La URL (`fg_`) manda sobre lo guardado; los de «Sortides» (`f_`) no le tocan.
    const url = new URLSearchParams('f_zona=Garraf&fg_participants=amb&fg_comarca=')
    expect(inicial(DEF_ESPIGOLADES, { url, v1 })).toEqual({ comarca: [null], participants: ['amb'] })
    expect(aUrl(DEF_ESPIGOLADES, url, { estat: ['publicada'] }).toString()).toBe('f_zona=Garraf&fg_estat=publicada')
    expect(actius(DEF_ESPIGOLADES, { desde: '2026-01-01', hasta: '2026-02-01', projecte: [U1, U2] })).toBe(3)
  })
  it('las facetas, leídas con tolerancia', () => {
    const f = llegeixFacetesEspigolades({
      projecte: [{ valor: U1, etiqueta: 'P1 · Nom', n: '3', kg: '120.5', seleccionat: true }, { valor: null, etiqueta: null, n: 2, kg: 0 }, 'raro'],
      participants: [{ valor: 'sense', etiqueta: 'sense', n: 4 }],
      desconeguda: [{ valor: 'x', n: 1 }],
    })
    expect(f.projecte).toEqual([
      { valor: U1, etiqueta: 'P1 · Nom', n: 3, kg: 120.5 },
      { valor: null, etiqueta: null, n: 2, kg: 0 },
    ])
    expect(f.participants).toEqual([{ valor: 'sense', etiqueta: 'sense', n: 4, kg: 0 }])
    expect(f.estat).toEqual([])
    expect(Object.keys(f)).toEqual([...DIMENSIONS_ESPIGOLADES])
    expect(llegeixFacetesEspigolades(null).comarca).toEqual([])
  })
  it('las columnas que caben: por el ancho del contenedor; sin medir, por la ventana', () => {
    expect(nivellColumnesEspigolades(0, 2)).toBe(2)
    expect(nivellColumnesEspigolades(300, 3)).toBe(0)
    const [a, b, c] = LLINDARS_COLUMNES_ESPIGOLADES
    expect(nivellColumnesEspigolades(a - 1, 0)).toBe(0)
    expect(nivellColumnesEspigolades(a, 0)).toBe(1)
    expect(nivellColumnesEspigolades(b, 0)).toBe(2)
    expect(nivellColumnesEspigolades(c, 0)).toBe(3)
    expect(nivellColumnesEspigolades(5000, 0)).toBe(3)
  })
  it('el orden: las columnas de la RPC, y el de siempre va como null', () => {
    expect(COLS_ORDRE_ESPIGOLADES.map((c) => c.col))
      .toEqual(['data', 'producte', 'productor', 'lloc', 'kg', 'projecte', 'participants', 'responsable', 'estat'])
    expect(ordreServidorEspigolades(ORDRE_PER_DEFECTE_ESPIGOLADES)).toBeNull()
    expect(ordreServidorEspigolades({ col: 'data', dir: 'asc' })).toBe('data_asc')
    expect(ordreServidorEspigolades({ col: 'kg', dir: 'desc' })).toBe('kg_desc')
    for (const c of COLS_ORDRE_ESPIGOLADES) expect(DICTS.es[CLAU_COL_ESPIGOLADES[c.col]]).toBeDefined()
    for (const d of DIMENSIONS_ESPIGOLADES) expect(DICTS.es[CLAU_DIM_ESPIGOLADES[d]]).toBeDefined()
    expect(ESTATS_ESPIGOLADA_PROCES).toHaveLength(TOTS_ESTATS_ESPIGOLADA.length)
    expect([...ESTATS_ESPIGOLADA_PROCES].sort()).toEqual([...TOTS_ESTATS_ESPIGOLADA].sort())
  })
  it('una espigolada concreta: en cualquier estado, por productor e identificador', () => {
    expect(filtresDeLEspigolada({ productor_id: U1, id_excedente: 'E-1' }))
      .toEqual({ estat: [...TOTS_ESTATS_ESPIGOLADA], productor: [U1], cerca: 'E-1' })
  })
  it('cada estado del filtro y de «participants» tiene su texto', () => {
    for (const v of FILTRE_PARTICIPANTS) expect(DICTS.es[clauFiltreParticipants(v)]).toBeDefined()
  })
  it('lee el listado con tolerancia (numeric como texto, salidas y jornada heredada)', () => {
    const p = llegeixLlistatEspigolades({
      total: '2',
      totals: { espigolades: 2, kg_total: '150.5', participants_totals: 12, sense_participants: 1 },
      files: [
        {
          excedente_id: U1, id_excedente: 'E-1', estado: 'publicada', data: '2026-11-20', productor_id: U2,
          productor_nom: 'Can Pere', producto: 'Carbassa', comarca: 'Segarra', kg_total: '100', kg_canalitzats: '50',
          kg_conciliats: 0, participants_totals: 12, participants_nous: 3, responsable_nom: 'Anna',
          jornada_heretada: { id: 'j1', fecha: '2026-01-01', estado: 'tancada', num_voluntarios: 8 },
          sortides: [
            { canalizacion_id: 'c1', entitat_nom: 'Banc', data: '2026-11-20', kg: '30', estat: 'conciliada',
              albara_ent: { id: 'a1', tipo: 'ENT', numero: 'ENT-1', estado: 'conciliado' }, albara_rec: null },
            { canalizacion_id: 'c2', entitat_nom: 'Casal', data: '2026-11-21', kg: 20, estat: 'raro' },
            { canalizacion_id: 'c3', estat: 'anulada' },
            { sense: 'id' },
          ],
        },
        { no: 'fila' },
      ],
    })
    expect(p.total).toBe(2)
    expect(p.totals.kg_total).toBe(150.5)
    expect(p.totals.kg_conciliats).toBe(0)
    expect(p.files).toHaveLength(1)
    const f = p.files[0]
    expect(f.kg_total).toBe(100)
    expect(f.kg_canalitzats).toBe(50)
    expect(f.jornada_heretada?.num_voluntarios).toBe(8)
    expect(f.sortides.map((s) => s.canalizacion_id)).toEqual(['c1', 'c2', 'c3'])
    expect(f.sortides[0].albara_ent?.numero).toBe('ENT-1')
    expect(f.sortides[1].estat).toBe('pendent')
    expect(sortidesVives(f.sortides)).toHaveLength(2)
    expect(textAlbara(f.sortides[0].albara_ent!, (x) => `${x} (esborrany)`)).toBe('ENT-1')
    expect(textAlbara({ id: 'x', tipo: 'REC', numero: null, estado: 'borrador' }, (x) => `${x} (esborrany)`)).toBe('REC (esborrany)')
    expect(llegeixFilaEspigolada(null)).toBeNull()
  })
})

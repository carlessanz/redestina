// «Entrades i sortides» analizable (fase 5 del feedback, 30-11-2026): la lógica pura de
// `src/lib/sortidesAnalisi.ts`.
//
// Lo que se vigila: que lo que devuelven `sortides_llistat`, `sortides_resum` y `sortides_facetes`
// se lea aunque los `numeric` lleguen como texto; las agrupaciones (con los sinónimos de antes); el
// texto y el orden de las opciones de las facetas; las COLUMNAS (sin scroll horizontal: tope por
// punto de corte y suma de anchos); y el Excel (todas las columnas, cinco hojas, nombre con el
// periodo). Y que todas las claves existan en los dos idiomas.

import { describe, expect, it } from 'vitest'
import { DICTS } from '../src/lib/i18n'
import {
  AGRUPACIONS, AMPLE_CARACTER_CAPCALERA, COLS_ORDRE_SORTIDES, PADDING_CAPCALERA, ampleMinCapcalera, COLUMNES_EXCEL, COLUMNES_TAULA, EQUIVALENCIES_ORDRE_SORTIDES, MAX_COLUMNES,
  ORDRE_SORTIDES_PER_DEFECTE, SELECCIO_PER_DEFECTE, clauDimensio, clauErrorSortides, clauPer, colsPdfSortides, columna,
  columnesVisibles, commutaColumna, defPdfSortides, fullaEnvasos, fullaEspigolades, fullaFiltres, fullaResumAnalisi,
  fullaSortidesAnalisi, llegeixFacetes, llegeixFilaSortida, llegeixLlistat, llegeixPer, llegeixResumSortides,
  llibreAnalisi, nomFitxerAnalisi, normalitzaSeleccio, opcionsVisibles, ordenaOpcions, puntDe, resumBuitSortides,
  textGrupPer, textOpcio, textOrdreSortides, textProjecteONull, textTrimestre,
} from '../src/lib/sortidesAnalisi'
import { aParamServidor, alterna, llegeixOrdreUrl } from '../src/lib/ordreTaula'
import { textValor } from '../src/lib/exportLlistat'
import { DIMENSIONS_SORTIDES } from '../src/lib/filtresMultiples'
import type { SortidaFila } from '../src/types'

function tDe(lang: 'ca' | 'es') {
  return (clau: string, params?: Record<string, string | number>) => {
    let s = DICTS[lang][clau] ?? DICTS.ca[clau] ?? clau
    if (params) for (const [k, v] of Object.entries(params)) s = s.replaceAll(`{${k}}`, String(v))
    return s
  }
}
const t = tDe('ca')

const FILA_RPC = {
  canalizacion_id: 'c1', excedente_id: 'e1', id_excedente: 'E-261119-ABC-001-1', espigolada_id: null,
  created_at: '2026-11-19T17:45:32+00:00', data_sortida: '2026-11-19',
  productor_id: 'p1', productor_nom: 'Ofertant de prova', productor_org: 'o1',
  entidad_id: 'en1', entidad_nom: 'Banc de prova', entidad_org: 'o2',
  producto: 'Pastanaga', variedad: 'Nantesa', kg_sortida: '40', kg_recollits: 38,
  modalitat: 'donacio', estat: 'conciliada', causa_codigo: 'C1', causa_nom: 'Excés de producció',
  subcausa_codigo: 'C1.2', subcausa_nom: 'Calibre', municipi: 'Gavà', municipi_ine: '08089', zona: 'Baix Llobregat',
  familia: 'Hortalisses', caixes_entregades: 3, caixes_retornades: 2, envasos_propietari: 'fundacio', retorn_envasos: 'Sí',
  preu_kg: null, valor: null, coste_kg: '0.4500', valor_cost: '17.10',
  albara_ent: { id: 'a1', tipo: 'ENT', numero: 'ENT-2026-00014', estado: 'conciliado' },
  albara_rec: { id: 'a2', tipo: 'REC', numero: 'REC-2026-00012', estado: 'conciliado' },
  tipus_operacio: 'espigolada', registre_posteriori: true,
  responsable_id: 'r1', responsable_nom: 'Dinamitzadora', projecte_id: 'pr1', projecte_codi: 'P-01', projecte_nom: 'Projecte',
}

describe('lectura de las RPC', () => {
  it('una fila: los numeric como texto, como número; lo que falta, null', () => {
    const f = llegeixFilaSortida(FILA_RPC)
    expect(f.kg_sortida).toBe(40)
    expect(f.coste_kg).toBe(0.45)
    expect(f.valor_cost).toBe(17.1)
    expect(f.valor).toBeNull()
    expect(f.tipus_operacio).toBe('espigolada')
    expect(f.envasos_propietari).toBe('fundacio')
    expect(llegeixFilaSortida({ ...FILA_RPC, modalitat: 'raro', estat: 'x', tipus_operacio: 'y', envasos_propietari: 'z' }))
      .toMatchObject({ modalitat: 'donacio', estat: 'pendent', tipus_operacio: 'excedent', envasos_propietari: null })
  })

  it('el listado con sus totales', () => {
    const r = llegeixLlistat({ total: '174', totals: { sortides: 174, kg: '17725.00', kg_sortida: '17725.00', valor_cost: '10482.91', ofertants: 3 }, files: [FILA_RPC] })
    expect(r.total).toBe(174)
    expect(r.totals).toMatchObject({ kg: 17725, kg_sortida: 17725, valor_cost: 10482.91, ofertants: 3, receptors: 0 })
    expect(r.files).toHaveLength(1)
    expect(llegeixLlistat(null)).toMatchObject({ total: 0, files: [] })
  })

  it('el resumen: siempre las tres modalidades y los dos tipos', () => {
    const r = llegeixResumSortides({
      per: 'trimestre',
      total: { sortides: 2, kg_sortida: '60', kg_recollits: 50, per_modalitat: { donacio: { sortides: 2, kg_sortida: 60, kg_recollits: '50' } } },
      grups: [{ clau: '2026-T4', etiqueta: '2026-T4', sortides: 2, kg_sortida: 60, kg_recollits: 50 }],
    }, 'mes')
    expect(r.per).toBe('trimestre')
    expect(r.total.per_modalitat.donacio.kg_recollits).toBe(50)
    expect(r.total.per_modalitat.maquila).toEqual({ sortides: 0, kg_sortida: 0, kg_recollits: 0 })
    expect(r.total.per_tipus_operacio.espigolada).toEqual({ sortides: 0, kg_sortida: 0, kg_recollits: 0 })
    expect(r.grups[0].clau).toBe('2026-T4')
    expect(resumBuitSortides('any').grups).toEqual([])
  })

  it('las facetas: las once dimensiones siempre; `valor: null` = «sense valor»', () => {
    const f = llegeixFacetes({ zona: [{ valor: null, etiqueta: null, n: '3', kg: '300', seleccionat: true }] })
    expect(Object.keys(f).sort()).toEqual([...DIMENSIONS_SORTIDES].sort())
    expect(f.zona[0]).toEqual({ valor: null, etiqueta: null, n: 3, kg: 300, seleccionat: true })
    expect(f.modalitat).toEqual([])
  })

  it('los rechazos: periodo, tipo, filtros; el resto, genérico', () => {
    expect(clauErrorSortides('rang_invertit')).toBe('sort.err_periode')
    expect(clauErrorSortides('tipus_operacio_invalid')).toBe('sort.err_tipus_operacio')
    expect(clauErrorSortides('filtre_desconegut: xx')).toBe('es2.err_filtre')
    expect(clauErrorSortides('modalitat_invalida')).toBe('es2.err_filtre')
    expect(clauErrorSortides('Nomes l\'equip')).toBe('c.load_error')
  })
})

describe('agrupaciones y orden', () => {
  it('catorce agrupaciones; `receptor` y `zona` (de antes) son sinónimos', () => {
    expect(AGRUPACIONS).toHaveLength(14)
    for (const a of ['familia', 'causa', 'responsable', 'projecte', 'trimestre', 'any'] as const) expect(AGRUPACIONS).toContain(a)
    expect(llegeixPer('receptor')).toBe('entitat')
    expect(llegeixPer('zona')).toBe('comarca')
    expect(llegeixPer('xx')).toBe('modalitat')
    expect(llegeixPer(null)).toBe('modalitat')
    for (const a of AGRUPACIONS) expect(llegeixPer(a)).toBe(a)
  })

  it('el orden por columna: data desc por defecto; los valores de antes siguen valiendo', () => {
    const opts = { perDefecte: ORDRE_SORTIDES_PER_DEFECTE, equivalencies: EQUIVALENCIES_ORDRE_SORTIDES }
    // Las columnas que ordenan son las del registro (= la lista blanca de `sortides_llistat`).
    expect(COLS_ORDRE_SORTIDES.map((c) => c.col)).toEqual(COLUMNES_TAULA.map((c) => c.clau))
    expect(llegeixOrdreUrl(null, COLS_ORDRE_SORTIDES, opts)).toEqual({ col: 'data', dir: 'desc' })
    expect(llegeixOrdreUrl('xx', COLS_ORDRE_SORTIDES, opts)).toEqual({ col: 'data', dir: 'desc' })
    expect(llegeixOrdreUrl('kg_desc', COLS_ORDRE_SORTIDES, opts)).toEqual({ col: 'kg_sortida', dir: 'desc' })
    expect(llegeixOrdreUrl('receptor', COLS_ORDRE_SORTIDES, opts)).toEqual({ col: 'receptor', dir: 'asc' })
    expect(llegeixOrdreUrl('valor_cost.asc', COLS_ORDRE_SORTIDES, opts)).toEqual({ col: 'valor_cost', dir: 'asc' })
    // Al servidor, `<col>_<dir>`; el primer clic: texto asc, cifras y fecha desc.
    expect(aParamServidor(ORDRE_SORTIDES_PER_DEFECTE)).toBe('data_desc')
    expect(alterna(ORDRE_SORTIDES_PER_DEFECTE, 'producte', COLS_ORDRE_SORTIDES)).toEqual({ col: 'producte', dir: 'asc' })
    expect(alterna(ORDRE_SORTIDES_PER_DEFECTE, 'kg_recollits', COLS_ORDRE_SORTIDES)).toEqual({ col: 'kg_recollits', dir: 'desc' })
    expect(alterna(ORDRE_SORTIDES_PER_DEFECTE, 'data', COLS_ORDRE_SORTIDES)).toEqual({ col: 'data', dir: 'asc' })
    expect(textOrdreSortides({ col: 'kg_sortida', dir: 'desc' }, t)).toBe(`${t('sort.x_kg_sortida')} (descendent)`)
  })

  it('el texto de cada grupo', () => {
    expect(textTrimestre('2026-T4')).toBe('T4 2026')
    expect(textTrimestre('2026-T5')).toBeNull()
    expect(textGrupPer('trimestre', { clau: '2026-T1', etiqueta: null }, t)).toBe('T1 2026')
    expect(textGrupPer('any', { clau: '2026', etiqueta: '2026' }, t)).toBe('2026')
    expect(textGrupPer('mes', { clau: '2026-01', etiqueta: '2026-01' }, t)).toBe('gener 2026')
    expect(textGrupPer('modalitat', { clau: 'venda', etiqueta: 'venda' }, t)).toBe('Venda')
    expect(textGrupPer('causa', { clau: 'C1', etiqueta: 'Excés de producció' }, t)).toBe('Excés de producció')
    expect(textGrupPer('familia', { clau: null, etiqueta: null }, t)).toBe('Sense família')
    expect(textGrupPer('entitat', { clau: null, etiqueta: null }, tDe('es'))).toBe('Sin entidad receptora')
  })
})

describe('facetas', () => {
  it('las listas cerradas, traducidas; «sense valor»; o la etiqueta', () => {
    expect(textOpcio('modalitat', { valor: 'maquila' }, t)).toBe('Transformació en obrador (maquila)')
    expect(textOpcio('tipus_operacio', { valor: 'excedent' }, tDe('es'))).toBe('Excedente ya cosechado')
    expect(textOpcio('zona', { valor: null }, t)).toBe('Sense zona')
    expect(textOpcio('ofertant', { valor: 'uuid', etiqueta: 'Hort' }, t)).toBe('Hort')
    expect(textOpcio('ofertant', { valor: 'uuid', etiqueta: null }, t)).toBe('uuid')
  })

  it('orden: las cerradas, el suyo; las abiertas, por número y «sense valor» al final', () => {
    const o = (valor: string | null, n: number, text = valor ?? '—') => ({ valor, n, text })
    expect(ordenaOpcions('modalitat', [o('venda', 9), o('maquila', 1), o('donacio', 3)]).map((x) => x.valor)).toEqual(['donacio', 'venda', 'maquila'])
    expect(ordenaOpcions('zona', [o(null, 50), o('B', 2), o('A', 2), o('C', 10)]).map((x) => x.valor)).toEqual(['C', 'A', 'B', null])
  })

  it('«Mostra\'n més» y buscador: lo marcado nunca se esconde', () => {
    const ops = Array.from({ length: 12 }, (_, i) => ({ text: `Opció ${i}`, seleccionat: i === 11 }))
    const r = opcionsVisibles(ops)
    expect(r.visibles).toHaveLength(9)
    expect(r.visibles.at(-1)?.text).toBe('Opció 11')
    expect(r.amagades).toBe(3)
    expect(opcionsVisibles(ops, { totes: true }).visibles).toHaveLength(12)
    expect(opcionsVisibles([{ text: 'Àlaba', seleccionat: false }, { text: 'Bera', seleccionat: false }], { cerca: 'ala' }).visibles.map((x) => x.text)).toEqual(['Àlaba'])
  })
})

describe('columnas', () => {
  it('el registro: el producto es obligatorio; los anchos y puntos, coherentes', () => {
    expect(COLUMNES_TAULA.filter((c) => c.obligatoria).map((c) => c.clau)).toEqual(['producte'])
    for (const c of ['responsable', 'tipus_operacio', 'causa', 'subcausa', 'zona', 'familia', 'varietat', 'coste_kg', 'valor_cost'] as const) {
      expect(columna(c)).toBeDefined()
    }
    expect(SELECCIO_PER_DEFECTE).toEqual(['data', 'ofertant', 'producte', 'receptor', 'kg_sortida', 'kg_recollits', 'modalitat', 'estat'])
    expect(MAX_COLUMNES).toEqual({ base: 4, md: 7, lg: 10, xl: 13 })
  })

  it('lo guardado se normaliza: claves conocidas, sin repetidas, con el producto, en orden', () => {
    expect(normalitzaSeleccio(['estat', 'xx', 'data', 'data'])).toEqual(['data', 'producte', 'estat'])
    expect(normalitzaSeleccio('basura')).toEqual([...SELECCIO_PER_DEFECTE])
    expect(commutaColumna(['producte'], 'producte')).toEqual(['producte'])
    expect(commutaColumna(['producte'], 'familia')).toEqual(['producte', 'familia'])
  })

  it('sin scroll horizontal: tope por punto de corte y suma de anchos mínimos', () => {
    const totes = COLUMNES_TAULA.map((c) => c.clau)
    // Sin medir (0): solo el tope.
    expect(columnesVisibles(totes, 0, 'xl').visibles).toHaveLength(13)
    expect(columnesVisibles(totes, 0, 'base').visibles).toHaveLength(4)
    // A 300 px (un móvil): producto + kilos + ofertante.
    const mobil = columnesVisibles(SELECCIO_PER_DEFECTE, 300, 'base')
    expect(mobil.visibles).toEqual(['ofertant', 'producte', 'kg_sortida'])
    const suma = mobil.visibles.reduce((s, c) => s + columna(c).minAmple, 0)
    expect(suma).toBeLessThanOrEqual(300)
    expect(mobil.amagades).toEqual(['data', 'receptor', 'kg_recollits', 'modalitat', 'estat'])
    // Ancho de sobra: las ocho de siempre.
    expect(columnesVisibles(SELECCIO_PER_DEFECTE, 2000, 'xl').amagades).toEqual([])
    // El producto entra siempre, aunque no quepa.
    expect(columnesVisibles(['producte'], 10, 'base').visibles).toEqual(['producte'])
    // Con la flecha de ordenar, la cabecera cuenta: palabra más larga + flecha + relleno.
    expect(ampleMinCapcalera('Entitat productora', 18)).toBe(Math.ceil(10 * AMPLE_CARACTER_CAPCALERA) + 18 + PADDING_CAPCALERA)
    expect(ampleMinCapcalera('kg', 18)).toBeLessThan(columna('kg_sortida').minAmple)
    const capcalera = { text: (c: string) => (c === 'kg_sortida' ? 'kg' : t(columna(c as never).etiqueta)), ampleFletxa: 18 }
    // Un móvil de 390 px (302 de tabla) sigue viendo los kilos; «Entitat productora» pide algo más.
    expect(columnesVisibles(SELECCIO_PER_DEFECTE, 302, 'base', capcalera).visibles).toEqual(['ofertant', 'producte', 'kg_sortida'])
    expect(columnesVisibles(SELECCIO_PER_DEFECTE, 276, 'base').visibles).toEqual(['ofertant', 'producte', 'kg_sortida'])
    expect(columnesVisibles(SELECCIO_PER_DEFECTE, 276, 'base', capcalera).visibles).toEqual(['ofertant', 'producte'])
    // A 1280 px (911 de tabla), las ocho de siempre caben con sus flechas.
    expect(columnesVisibles(SELECCIO_PER_DEFECTE, 911, 'xl', capcalera).amagades).toEqual([])
    expect(puntDe(true, true, false)).toBe('lg')
    expect(puntDe(false, false, false)).toBe('base')
  })
})

describe('PDF', () => {
  const fila: SortidaFila = llegeixFilaSortida(FILA_RPC)

  it('las columnas elegidas, en el orden del registro, con el texto de la celda', () => {
    const cols = colsPdfSortides(['estat', 'data', 'kg_sortida', 'xx' as never], t)
    // La selección normalizada: con el producto (obligatorio) y en el orden del registro.
    expect(cols.map((c) => c.clau)).toEqual(['data', 'producte', 'kg_sortida', 'estat'])
    expect(cols.every((c) => (c.pdf?.pes ?? 0) > 0)).toBe(true)
    expect(cols.find((c) => c.clau === 'kg_sortida')?.pdf?.alinea).toBe('dreta')
    expect(cols.map((c) => c.capcalera)).toEqual([t('sort.x_data'), t('sort.x_producte'), t('sort.x_kg_sortida'), t('sort.x_estat')])
    const data = cols.find((c) => c.clau === 'data')!
    expect(textValor(data, fila)).toMatch(/^\d{2}\/\d{2}\/\d{4}$/)
    const def = defPdfSortides(SELECCIO_PER_DEFECTE, tDe('es'))
    expect(def.nom).toBe('entrades-sortides')
    expect(def.titol).toBe('Entradas y salidas · Salidas')
    expect(def.columnes).toHaveLength(SELECCIO_PER_DEFECTE.length)
  })
})

describe('Excel', () => {
  const fila: SortidaFila = llegeixFilaSortida(FILA_RPC)

  it('nombre del fichero con el periodo', () => {
    expect(nomFitxerAnalisi({}, '2026-11-30')).toBe('entrades-sortides-2026-11-30.xlsx')
    expect(nomFitxerAnalisi({ desde: '2026-01-01', hasta: '2026-06-30' }, '2026-11-30')).toBe('entrades-sortides-2026-01-01_2026-06-30.xlsx')
    expect(nomFitxerAnalisi({ desde: '2026-01-01' }, '2026-11-30')).toBe('entrades-sortides-2026-01-01_2026-11-30.xlsx')
    expect(nomFitxerAnalisi({ hasta: '2026-06-30' }, '2026-11-30')).toBe('entrades-sortides-inici_2026-06-30.xlsx')
  })

  it('la hoja «Sortides»: TODAS las columnas, con las nuevas', () => {
    const fulla = fullaSortidesAnalisi([fila], t)
    const cap = fulla[0].map((c) => (c as { value: string }).value)
    expect(cap).toHaveLength(COLUMNES_EXCEL.length)
    for (const h of ['Família', 'Subcausa', 'Àrea (comarca)', 'Responsable', '€/kg', 'Valor (€)', 'Preu acordat (€/kg)', 'Tipus d’operació']) {
      expect(cap).toContain(h)
    }
    const v = (h: string) => fulla[1][cap.indexOf(h)]
    expect(v('Valor (€)')).toMatchObject({ value: 17.1, type: Number })
    expect(v('Preu acordat (€/kg)')).toBeNull()
    expect(v('Projecte')).toEqual({ value: 'P-01 · Projecte' })
    expect(v('Tipus d’operació')).toEqual({ value: 'Espigolada' })
    expect(v('Registrada a posteriori')).toEqual({ value: 'Sí' })
  })

  it('la hoja «Resum» con el valor y el total', () => {
    const resum = llegeixResumSortides({ per: 'familia', total: { sortides: 1, valor_cost: 17.1 }, grups: [{ clau: null, etiqueta: null, sortides: 1 }] }, 'familia')
    const fulla = fullaResumAnalisi(resum, t)
    expect((fulla[0][0] as { value: string }).value).toBe('Família de producte')
    expect((fulla[1][0] as { value: string }).value).toBe('Sense família')
    expect((fulla[2][0] as { value: string }).value).toBe('Total')
    expect(fulla[0]).toHaveLength(13)
  })

  it('las cinco hojas, con nombre traducido', () => {
    const llibre = llibreAnalisi({ files: [fila], resum: resumBuitSortides('mes'), espigolades: [], envasos: [], filtres: [] }, tDe('es'))
    expect(llibre.map((f) => f.sheet)).toEqual(['Salidas', 'Resumen', 'Espigoladas', 'Envases', 'Filtros'])
    expect(llibre[0].columns).toHaveLength(COLUMNES_EXCEL.length)
    expect(fullaEspigolades([], t)[0]).toHaveLength(19)
    expect(fullaEnvasos([], t)[0]).toHaveLength(12)
    expect(fullaFiltres([], t)[1][0]).toEqual({ value: 'Sense filtres: totes les sortides' })
    expect(fullaFiltres([['Zona', 'Garraf']], t)[1]).toEqual([{ value: 'Zona' }, { value: 'Garraf' }])
    expect(textProjecteONull(null, ' ')).toBeNull()
  })
})

describe('etiquetas', () => {
  it.each(['ca', 'es'] as const)('todas las claves existen en %s', (lang) => {
    const claus = [
      ...AGRUPACIONS.map(clauPer), 'ord.opcio', 'ord.asc', 'ord.desc', ...DIMENSIONS_SORTIDES.map(clauDimensio),
      ...COLUMNES_TAULA.map((c) => c.etiqueta), ...COLUMNES_EXCEL.map((c) => c.capcalera),
      'es2.full_espigolades', 'es2.full_envasos', 'es2.full_filtres', 'es2.x_filtre', 'es2.x_valor_filtre', 'es2.sense_filtres',
      'es2.sense_familia', 'es2.sense_causa', 'es2.sense_responsable', 'es2.sense_projecte', 'es2.err_filtre',
    ]
    expect(claus.filter((c) => DICTS[lang][c] === undefined)).toEqual([])
  })
})

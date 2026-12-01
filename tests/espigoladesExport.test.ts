// La exportación de la pestaña «Espigolades» (filtros unificados, 01-12-2026): una fila por
// espigolada en la hoja principal y en el PDF, y la hoja de las salidas en el Excel, entre la de
// datos y la de «Filtres» (que cuenta las espigolades exportadas).

import { describe, expect, it } from 'vitest'
import {
  defExportEspigolades, defExportSortidesEspigolades, llibreEspigolades, sortidesExport,
} from '../src/lib/espigoladesExport'
import { llegeixFilaEspigolada } from '../src/lib/espigolades'
import { maquetaPdf } from '../src/lib/pdfLlistat'
import { textosExport, type ContextExport } from '../src/lib/exportLlistat'
import { DICTS } from '../src/lib/i18n'

const t = (k: string, p?: Record<string, string | number>) => {
  let s = DICTS.ca[k] ?? `¿${k}?`
  for (const [a, v] of Object.entries(p ?? {})) s = s.replaceAll(`{${a}}`, String(v))
  return s
}

const fila = (id: string, sortides: unknown[]) => llegeixFilaEspigolada({
  excedente_id: id, id_excedente: `E-${id}`, estado: 'cerrada', data: '2026-11-20', productor_id: 'p1',
  productor_nom: 'Can Pere', producto: 'Carbassa', variedad: 'Violí', municipi: 'Tàrrega', comarca: 'Urgell',
  kg_total: '100', kg_canalitzats: 50, kg_conciliats: 40, projecte_id: 'x', projecte_codi: 'P1', projecte_nom: 'Projecte u',
  entitat_social_nom: 'Casal', participants_totals: 12, participants_nous: 3, responsable_nom: 'Anna', sortides,
})!

const ctx: ContextExport = {
  filtres: [{ filtre: 'Comarca', valor: 'Urgell' }], ordre: 'Data (descendent)', generat: new Date('2026-12-01T10:00:00Z'),
  textos: textosExport(t),
}

describe('exportar espigolades', () => {
  const files = [
    fila('a', [
      { canalizacion_id: 'c1', entitat_nom: 'Banc', data: '2026-11-21', kg: 30, modalitat: 'donacio', estat: 'conciliada',
        albara_ent: { id: 'e1', tipo: 'ENT', numero: 'ENT-26-0001', estado: 'conciliado' }, albara_rec: { id: 'r1', tipo: 'REC', numero: null, estado: 'borrador' } },
      { canalizacion_id: 'c2', entitat_nom: 'Casal', data: '2026-11-22', kg: 20, estat: 'anulada' },
    ]),
    fila('b', []),
  ]

  it('todas las cabeceras tienen texto en los dos idiomas', () => {
    for (const def of [defExportEspigolades(t), defExportSortidesEspigolades(t)]) {
      for (const c of def.columnes) expect(c.capcalera).not.toMatch(/^¿/)
      expect(def.titol).not.toMatch(/^¿/)
    }
  })

  it('el libro: espigolades, salidas y filtros; una fila por espigolada y una por salida', () => {
    const def = defExportEspigolades(t)
    const defS = defExportSortidesEspigolades(t)
    const llibre = llibreEspigolades(def, defS, files, ctx)
    expect(llibre.map((f) => f.sheet)).toEqual(['Espigolades', 'Sortides', 'Filtres'])
    // Cabecera + 2 espigolades.
    expect(llibre[0].data).toHaveLength(3)
    const cap = llibre[0].data[0].map((c) => (c && 'value' in c ? c.value : null))
    const fila1 = llibre[0].data[1]
    expect(fila1[cap.indexOf(t('esp.c_producte'))]).toEqual({ value: 'Carbassa · Violí' })
    expect(fila1[cap.indexOf(t('esp.f_projecte'))]).toEqual({ value: 'P1 · Projecte u' })
    expect(fila1[cap.indexOf(t('esp.x_kg'))]).toMatchObject({ value: 100, type: Number })
    // Las salidas que cuentan (la anulada se exporta en su hoja, pero no suma).
    expect(fila1[cap.indexOf(t('esp.c_sortides'))]).toMatchObject({ value: 1 })
    // Hoja de salidas: cabecera + 2 salidas (la anulada también), con el albarán sin número como borrador.
    expect(llibre[1].data).toHaveLength(3)
    const capS = llibre[1].data[0].map((c) => (c && 'value' in c ? c.value : null))
    expect(llibre[1].data[1][capS.indexOf(t('esp.exp_s_albara_ent'))]).toEqual({ value: 'ENT-26-0001' })
    expect(llibre[1].data[1][capS.indexOf(t('esp.exp_s_albara_rec'))]).toEqual({ value: 'REC (esborrany)' })
    expect(llibre[1].data[2][capS.indexOf(t('esp.exp_s_entitat'))]).toEqual({ value: 'Casal' })
    // «Filtres» cuenta las espigolades.
    expect(JSON.stringify(llibre[2].data)).toContain(t('expl.n_files', { n: 2 }))
    expect(sortidesExport(files).map((x) => x.s.canalizacion_id)).toEqual(['c1', 'c2'])
  })

  it('el PDF lleva las columnas principales y una fila por espigolada', () => {
    const def = defExportEspigolades(t)
    const maq = maquetaPdf(def, files, ctx, (text, _b, mida) => text.length * mida * 0.5)
    const nFiles = maq.pagines.reduce((s, p) => s + p.files.length, 0)
    expect(nFiles).toBe(2)
    expect(def.columnes.filter((c) => c.pdf).map((c) => c.clau))
      .toEqual(['data', 'producte', 'productor', 'lloc', 'kg', 'projecte', 'entitat_social', 'participants', 'responsable', 'estat'])
  })
})

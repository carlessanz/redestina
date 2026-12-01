// El listado de ofertas del equipo (puntos 4-6, fase 1, 19-11-2026): pestañas, paso del
// proceso por fila, kilos sin anuladas y lo que va al servidor en el Històric.

import { describe, expect, it } from 'vitest'
import {
  CLAUS_PAS_LLISTAT, CLAU_FILTRES_HISTORIC, CLAU_FILTRES_OFERTES, COLS_HISTORIC, DEF_HISTORIC, DEF_OFERTES,
  EQUIVALENCIES_ORDRE_HISTORIC, ESTATS_ACTIUS, ESTATS_HISTORIC, ETIQUETA_COL_OFERTES, ETIQUETA_DIM_OFERTES,
  ORDRE_HISTORIC_PER_DEFECTE, ORDRE_PER_DEFECTE, colsOfertes, defExportOfertes, kgDeLaFila, kgPerOferta,
  llegeixFacetesHistoric, llegeixHistoric, llegeixPestanya, nombrePagines, nomOfertant, pasDeLaFila, progresDe,
  rangPagina, resumPerOferta, senseNulsTancats, textPagina, textValorOferta, tipusOperacioDe, vencudaSenseResoldre,
  type CanalLlistat, type FilaOfertaLlistat, type OfertaLlistat,
} from '../src/lib/llistatOfertes'
import { clauDesatV1, inicial, normalitza } from '../src/lib/filtresDef'
import { llegeixOrdreUrl, ordenaFiles } from '../src/lib/ordreTaula'
import { calculaFacetes } from '../src/lib/facetesClient'
import { DICTS } from '../src/lib/i18n'

const ara = new Date('2026-11-19T10:00:00Z')

function oferta(p: Partial<OfertaLlistat> = {}): OfertaLlistat {
  return {
    id: 'o1', estado: 'publicada', kg_total: 100, disponible_hasta: '2026-12-31',
    motivo_no_colocada: null, producte_al_camp: false, espigolada_id: null, desti_reclamat_at: null,
    ...p,
  }
}

function canal(p: Partial<CanalLlistat> = {}): CanalLlistat {
  return {
    excedente_id: 'o1', estado: 'confirmada', kg_confirmados: 40,
    recollida_registrada_at: null, recollida_validada_at: null, recollida_retornada_at: null,
    ...p,
  }
}

describe('llegeixPestanya', () => {
  it('lee las cuatro y acepta «tancades» como Històric', () => {
    expect(llegeixPestanya('validar')).toBe('validar')
    expect(llegeixPestanya('actives')).toBe('actives')
    expect(llegeixPestanya('esborranys')).toBe('esborranys')
    expect(llegeixPestanya('historic')).toBe('historic')
    expect(llegeixPestanya('tancades')).toBe('historic')
  })
  it('lo desconocido o ausente, a Actives («totes» ya no existe)', () => {
    expect(llegeixPestanya(null)).toBe('actives')
    expect(llegeixPestanya('totes')).toBe('actives')
    expect(llegeixPestanya('')).toBe('actives')
  })
})

describe('estados de cada pestaña', () => {
  it('no_colocada es activa; el Històric es cerrada y cancelada', () => {
    expect(ESTATS_ACTIUS).toContain('no_colocada')
    expect([...ESTATS_HISTORIC].sort()).toEqual(['cancelada', 'cerrada'])
    expect(ESTATS_ACTIUS.some((e) => ESTATS_HISTORIC.includes(e))).toBe(false)
    expect(ESTATS_ACTIUS).not.toContain('esborrany')
  })
})

describe('kilos canalizados', () => {
  it('no suman las canalizaciones anuladas', () => {
    const canals = [canal({ kg_confirmados: 40 }), canal({ kg_confirmados: '25' }), canal({ estado: 'anulada', kg_confirmados: 100 })]
    expect(kgPerOferta(canals)).toEqual({ o1: 65 })
    expect(resumPerOferta(canals, [], [])['o1'].kgCanalitzats).toBe(65)
  })
  it('ignora filas sin oferta', () => {
    expect(kgPerOferta([canal({ excedente_id: null })])).toEqual({})
  })
})

describe('el paso del proceso de cada fila', () => {
  it('recién publicada y sin enviar: le toca al equipo', () => {
    const p = pasDeLaFila(oferta(), undefined, ara)
    expect(p).toEqual({ clau: 'off.pas_sense_enviar', vars: {}, emToca: true })
  })

  it('enviada sin interés: espera, neutro', () => {
    const r = resumPerOferta([], [{ excedente_id: 'o1', estado: 'pendent', aprovacio: 'pendent' }], [])
    expect(pasDeLaFila(oferta(), r['o1'], ara)?.clau).toBe('off.pas_esperant_interes')
    expect(pasDeLaFila(oferta(), r['o1'], ara)?.emToca).toBe(false)
  })

  it('intereses por aprobar, con singular', () => {
    const una = resumPerOferta([], [{ excedente_id: 'o1', estado: 'acceptada', aprovacio: 'pendent' }], [])
    expect(pasDeLaFila(oferta(), una['o1'], ara)).toEqual({ clau: 'off.pas_per_aprovar', vars: { n: 1 }, emToca: true })
    const dues = resumPerOferta([], [
      { excedente_id: 'o1', estado: 'acceptada', aprovacio: 'pendent' },
      { excedente_id: 'o1', estado: 'acceptada', aprovacio: 'pendent' },
    ], [])
    expect(pasDeLaFila(oferta(), dues['o1'], ara)?.clau).toBe('off.pas_per_aprovar')
  })

  it('coberta con canalizaciones sin registro: «Esperant recollida»', () => {
    const r = resumPerOferta([canal({ kg_confirmados: 100 })], [], [])
    expect(pasDeLaFila(oferta({ estado: 'bloqueada' }), r['o1'], ara))
      .toEqual({ clau: 'off.pas_esperant_recollida', vars: { n: 1 }, emToca: false })
  })

  it('parcial con una esperando: manda la recogida', () => {
    const r = resumPerOferta([canal(), canal()], [], [])
    expect(pasDeLaFila(oferta({ estado: 'parcial' }), r['o1'], ara)?.clau).toBe('off.pas_esperant_recollida')
  })

  it('parcial sin nada pendiente: buscar salida para el resto', () => {
    const r = resumPerOferta([canal({ estado: 'conciliada' })], [], [])
    expect(pasDeLaFila(oferta({ estado: 'parcial' }), r['o1'], ara)?.clau).toBe('off.pas_busca_resta')
  })

  it('registrada por el receptor: «Recollida per validar», le toca al equipo', () => {
    const r = resumPerOferta([canal({ recollida_registrada_at: '2026-11-18T10:00:00Z' })], [], [])
    expect(pasDeLaFila(oferta({ estado: 'bloqueada' }), r['o1'], ara))
      .toEqual({ clau: 'proc.e_recollida_validacio_t', vars: {}, emToca: true })
  })

  it('devuelta al receptor: lo dice, neutro', () => {
    const r = resumPerOferta([canal({
      recollida_registrada_at: '2026-11-17T10:00:00Z', recollida_retornada_at: '2026-11-18T10:00:00Z',
    })], [], [])
    expect(pasDeLaFila(oferta({ estado: 'bloqueada' }), r['o1'], ara)?.clau).toBe('off.pas_recollida_retornada')
  })

  it('una canalización anulada no hace esperar ninguna recogida', () => {
    const r = resumPerOferta([canal({ estado: 'anulada' })], [], [])
    expect(pasDeLaFila(oferta(), r['o1'], ara)?.clau).toBe('off.pas_sense_enviar')
  })

  it('el REC manda: emitido, entregado, confirmado', () => {
    const rec = (estado: string) => resumPerOferta([canal({ kg_confirmados: 100, recollida_validada_at: '2026-11-18T10:00:00Z' })], [],
      [{ excedente_id: 'o1', estado, numero_completo: 'REC-2026-00001', entregado_at: '2026-11-15T10:00:00Z' }])['o1']
    const o = oferta({ estado: 'bloqueada' })
    expect(pasDeLaFila(o, rec('emitido'), ara)?.clau).toBe('proc.e_recollida_emes_t')
    expect(pasDeLaFila(o, rec('entregado'), ara)?.clau).toBe('proc.e_recollida_entregat_t')
    expect(pasDeLaFila(o, rec('confirmado'), ara)).toEqual({ clau: 'off.pas_per_conciliar', vars: {}, emToca: true })
    // Un REC anulado o en borrador no cuenta.
    expect(pasDeLaFila(o, rec('anulado'), ara)).toBeNull()
    expect(pasDeLaFila(o, rec('borrador'), ara)).toBeNull()
  })

  // 30-11-2026: con el REC conciliado y la oferta sin cerrar, la fila no dice «Tancada».
  it('REC conciliado sin cerrar: «falta tancar-la», nunca «Tancada»', () => {
    const r = resumPerOferta([canal({ estado: 'conciliada', kg_confirmados: 40, recollida_validada_at: '2026-11-18T10:00:00Z' })], [],
      [{ excedente_id: 'o1', estado: 'conciliado', numero_completo: 'REC-2026-00001', entregado_at: null }])['o1']
    expect(pasDeLaFila(oferta({ estado: 'parcial' }), r, ara)).toEqual({ clau: 'off.pas_falta_desti', vars: {}, emToca: true })
    expect(pasDeLaFila(oferta({ estado: 'bloqueada' }), r, ara)?.clau).toBe('off.pas_falta_desti')
    expect(pasDeLaFila(oferta({ estado: 'cerrada' }), r, ara)).toBeNull()
  })

  it('vencida con kilos sin cubrir', () => {
    expect(pasDeLaFila(oferta({ disponible_hasta: '2026-11-01' }), undefined, ara)?.clau).toBe('proc.e_vencuda_t')
  })

  it('no colocada: falta el destino', () => {
    expect(pasDeLaFila(oferta({ estado: 'no_colocada' }), undefined, ara)?.clau).toBe('proc.e_sense_desti_t')
  })

  it('sin línea: por validar, en espigolada y las del Històric', () => {
    expect(pasDeLaFila(oferta({ estado: 'pendent_validacio' }), undefined, ara)).toBeNull()
    expect(pasDeLaFila(oferta({ estado: 'borrador' }), undefined, ara)).toBeNull()
    expect(pasDeLaFila(oferta({ estado: 'cerrada' }), undefined, ara)).toBeNull()
    expect(pasDeLaFila(oferta({ estado: 'cancelada' }), undefined, ara)).toBeNull()
  })

  it('toda clave que puede salir existe en ca y en es', () => {
    for (const clau of CLAUS_PAS_LLISTAT) {
      expect(DICTS.ca[clau], `falta ${clau} en ca`).toBeTruthy()
      expect(DICTS.es[clau], `falta ${clau} en es`).toBeTruthy()
    }
  })
})

describe('paginación del Històric', () => {
  it('rango inclusivo de 25', () => {
    expect(rangPagina(0)).toEqual({ des: 0, fins: 24 })
    expect(rangPagina(2)).toEqual({ des: 50, fins: 74 })
    expect(rangPagina(-1)).toEqual({ des: 0, fins: 24 })
  })
  it('páginas y «n–m de total»', () => {
    expect(nombrePagines(0)).toBe(1)
    expect(nombrePagines(25)).toBe(1)
    expect(nombrePagines(26)).toBe(2)
    expect(textPagina(0, 25, 59)).toEqual({ a: 1, b: 25, total: 59 })
    expect(textPagina(2, 9, 59)).toEqual({ a: 51, b: 59, total: 59 })
    expect(textPagina(0, 0, 0)).toEqual({ a: 0, b: 0, total: 0 })
  })
})

describe('columnas del listado (20-11-2026)', () => {
  it('nomOfertant: empresa, si no persona, si no «—»', () => {
    expect(nomOfertant({ name: 'Anna', empresa: 'Hort del Pla' })).toBe('Hort del Pla')
    expect(nomOfertant({ name: 'Anna', empresa: '  ' })).toBe('Anna')
    expect(nomOfertant({ name: null, empresa: null })).toBe('—')
    expect(nomOfertant(null)).toBe('—')
    expect(nomOfertant(undefined)).toBe('—')
  })

  it('kgDeLaFila: ofrecidos, con salida, pendientes y porcentaje acotado', () => {
    expect(kgDeLaFila(100, 40)).toEqual({ total: 100, canalitzats: 40, falten: 60, pct: 40 })
    expect(kgDeLaFila('250', 250)).toEqual({ total: 250, canalitzats: 250, falten: 0, pct: 100 })
    // Asignado de más: lo pendiente no es negativo y la barra no pasa del 100 %.
    expect(kgDeLaFila(100, 130)).toEqual({ total: 100, canalitzats: 130, falten: 0, pct: 100 })
    // Sin kilos ofrecidos (un esborrany vacío): sin porcentaje, sin división por cero.
    expect(kgDeLaFila(null, 0)).toEqual({ total: 0, canalitzats: 0, falten: 0, pct: 0 })
    expect(kgDeLaFila(100, -5).canalitzats).toBe(0)
  })

  it('kgDeLaFila cuadra con kgPerOferta: una canalización anulada no cuenta', () => {
    const k = kgPerOferta([canal({ kg_confirmados: 30 }), canal({ kg_confirmados: 50, estado: 'anulada' })])
    expect(kgDeLaFila(100, k.o1 ?? 0).falten).toBe(70)
  })
})

describe('fase 4: orden por disponibilidad, tipus d\'operació y modalidad prevista', () => {
  it('el orden por defecto es la disponibilidad ascendente (vencidas arriba); el del Històric, el último cierre', () => {
    expect(ORDRE_PER_DEFECTE).toEqual({ col: 'disponibilitat', dir: 'asc' })
    expect(ORDRE_HISTORIC_PER_DEFECTE).toEqual({ col: 'tancada', dir: 'desc' })
  })

  it('vencida sin resolver: pasada la fecha y con kilos sin salida', () => {
    expect(vencudaSenseResoldre({ disponible_hasta: '2026-11-01', kg_total: 100 }, 40, ara)).toBe(true)
    expect(vencudaSenseResoldre({ disponible_hasta: '2026-11-01', kg_total: 100 }, 100, ara)).toBe(false)
    expect(vencudaSenseResoldre({ disponible_hasta: '2026-12-01', kg_total: 100 }, 0, ara)).toBe(false)
    expect(vencudaSenseResoldre({ disponible_hasta: null, kg_total: 100 }, 0, ara)).toBe(false)
  })

  it('tipus d\'operació: la columna manda; sin ella, se deduce como la base', () => {
    expect(tipusOperacioDe({ tipus_operacio: 'espigolada' })).toBe('espigolada')
    expect(tipusOperacioDe({ tipus_operacio: 'excedent', espigolada_demanada: true })).toBe('excedent')
    expect(tipusOperacioDe({ espigolada_demanada: true })).toBe('espigolada')
    expect(tipusOperacioDe({ espigolada_id: 'j1' })).toBe('espigolada')
    expect(tipusOperacioDe({})).toBe('excedent')
  })
})

describe('claves i18n de las columnas nuevas', () => {
  const claus = ['off.c_disponibilitat', 'off.c_ofertant', 'off.kg_oferts', 'off.kg_sortida',
    'off.disponible_fins', 'off.sense_disponibilitat', 'fl.d_tipus_operacio',
    'fl.d_modalitat_prevista', 'fl.r_disponibilitat', 'tipop.excedent', 'tipop.espigolada',
    ...Object.values(ETIQUETA_DIM_OFERTES), ...Object.values(ETIQUETA_COL_OFERTES)]
  it.each(claus)('%s existe en ca y es', (c) => {
    expect(DICTS.ca[c]).toBeTruthy()
    expect(DICTS.es[c]).toBeTruthy()
  })
  it('las que llevan variables las llevan en los dos idiomas', () => {
    expect(DICTS.ca['off.kg_sortida']).toMatch(/\{a\}.*\{b\}/)
    expect(DICTS.es['off.kg_sortida']).toMatch(/\{a\}.*\{b\}/)
    expect(DICTS.ca['off.kg_oferts']).toContain('{n}')
    expect(DICTS.es['off.kg_oferts']).toContain('{n}')
  })
})

// --- Filtros unificados, orden por columnas y exportación (01-12-2026) ----------------------

/** Una fila mínima del listado (solo lo que miran filtros, orden y exportación). */
function fila(p: Partial<FilaOfertaLlistat> = {}): FilaOfertaLlistat {
  return {
    id: 'o1', id_excedente: 'E-261201-ABC-XYZ-1', estado: 'publicada', producto: 'Pera', variedad: null,
    kg_total: 100, disponible_hasta: '2026-12-31', created_at: '2026-11-01T10:00:00Z', tancada_at: null,
    modalitat: 'donacio', modalitats: ['donacio'], comarca: 'Garraf', productor_id: null, productores: null,
    tipus_operacio: 'excedent', origen: null,
    ...p,
  } as unknown as FilaOfertaLlistat
}

const tFals = (k: string, p?: Record<string, string | number>) => (p ? `${k}${JSON.stringify(p)}` : k)

describe('los filtros del listado: definición y migración de lo guardado', () => {
  it('las claves de lo recordado son las de la barra de antes', () => {
    expect(CLAU_FILTRES_OFERTES).toBe('equip-ofertes')
    expect(CLAU_FILTRES_HISTORIC).toBe('equip-ofertes-historic')
    expect(clauDesatV1(CLAU_FILTRES_OFERTES)).toBe('redestina-filtres:equip-ofertes')
  })

  it('la versión 1 (un valor por dimensión y desDe/finsA) se lee como listas', () => {
    const v1 = JSON.stringify({ valors: { comarca: 'Garraf', modalitat: 'venda', tipus_operacio: 'espigolada' }, desDe: '2026-12-01', finsA: '2026-12-31' })
    expect(inicial(DEF_OFERTES, { v1 })).toEqual({
      desde: '2026-12-01', hasta: '2026-12-31', modalitat: ['venda'], tipus_operacio: ['espigolada'], comarca: ['Garraf'],
    })
    const v1h = JSON.stringify({ valors: { estat: 'cerrada', productor: 'AAAAAAAA-0000-0000-0000-000000000001' }, desDe: '', finsA: '2026-11-30' })
    expect(inicial(DEF_HISTORIC, { v1: v1h })).toEqual({
      hasta: '2026-11-30', estat: ['cerrada'], productor: ['aaaaaaaa-0000-0000-0000-000000000001'],
    })
  })

  it('el Històric solo manda lo que la RPC conoce y con sus valores', () => {
    expect(normalitza(DEF_HISTORIC, { estat: ['cerrada', 'publicada'], modalitat: [null, 'maquila', 'x'], xx: ['1'] }))
      .toEqual({ estat: ['cerrada'], modalitat: [null, 'maquila'] })
  })

  it('las facetas del navegador: modalidad multivalor y dos comarcas suman', () => {
    const files = [
      fila({ id: 'a', comarca: 'Garraf', modalitats: ['donacio', 'venda'] }),
      fila({ id: 'b', comarca: 'Maresme', modalitats: ['venda'] }),
      fila({ id: 'c', comarca: 'Osona', modalitats: ['maquila'] }),
      fila({ id: 'd', comarca: 'Osona', modalitats: ['venda'] }),
    ]
    const dc = { dims: [{ clau: 'comarca', valor: (o: FilaOfertaLlistat) => o.comarca }, { clau: 'modalitat', valor: (o: FilaOfertaLlistat) => o.modalitats }] }
    const r = calculaFacetes(files, dc, DEF_OFERTES, { comarca: ['Garraf', 'Maresme'], modalitat: ['venda'] })
    expect(r.files.map((f) => f.id)).toEqual(['a', 'b'])
    expect(r.facetes.modalitat.find((o) => o.valor === 'donacio')?.n).toBe(1)
    // Cada dimensión cuenta con los demás filtros: «d» (Osona, venta) cuenta en Osona; «c» falla
    // en las dos (comarca y modalidad) y no cuenta en ninguna.
    expect(r.facetes.comarca.find((o) => o.valor === 'Osona')?.n).toBe(1)
    expect(r.facetes.modalitat.find((o) => o.valor === 'maquila')).toBeUndefined()
  })

  it('«sense valor» no se ofrece en las listas cerradas que no lo admiten', () => {
    const f = senseNulsTancats(DEF_HISTORIC, {
      estat: [{ valor: 'cerrada' }, { valor: null }], modalitat: [{ valor: null }], comarca: [{ valor: null }],
    })
    expect(f.estat).toEqual([{ valor: 'cerrada' }])
    expect(f.modalitat).toEqual([{ valor: null }])
    expect(f.comarca).toEqual([{ valor: null }])
  })

  it('los textos de las opciones', () => {
    expect(textValorOferta('modalitat', 'venda', tFals)).toBe('od.mod_venda')
    expect(textValorOferta('estat', 'cerrada', tFals)).toBe('off.st_closed')
    expect(textValorOferta('categoria', 'altres', tFals)).toBe('mk.f_other')
    expect(textValorOferta('productor', 'u1', tFals, 'Hort del Pla')).toBe('Hort del Pla')
    expect(textValorOferta('comarca', null, tFals)).toBe('pf.sense_valor')
  })
})

describe('el orden por columnas', () => {
  const ara = new Date('2026-11-19T10:00:00Z')
  const kg: Record<string, number> = { a: 0, b: 100, c: 50 }
  const cols = colsOfertes({
    kgDe: (o) => kg[o.id] ?? 0,
    vencuda: (o) => vencudaSenseResoldre(o, kg[o.id] ?? 0, ara),
  })
  const files = [
    fila({ id: 'a', producto: 'Tomàquet', disponible_hasta: '2026-11-01', estado: 'parcial' }),
    fila({ id: 'b', producto: 'Albercoc', disponible_hasta: '2026-11-25', estado: 'bloqueada' }),
    fila({ id: 'c', producto: 'Enciam', disponible_hasta: null, estado: 'publicada' }),
    fila({ id: 'd', producto: 'Ceba', disponible_hasta: '2026-11-21', estado: 'pendent_validacio', kg_total: 0 }),
  ]
  const ids = (r: FilaOfertaLlistat[]) => r.map((f) => f.id)

  it('disponibilidad: la vencida sin resolver arriba, sin fecha al final; al revés, la más lejana', () => {
    expect(ids(ordenaFiles(files, cols, { col: 'disponibilitat', dir: 'asc' }))).toEqual(['a', 'd', 'b', 'c'])
    expect(ids(ordenaFiles(files, cols, { col: 'disponibilitat', dir: 'desc' }))).toEqual(['b', 'd', 'a', 'c'])
  })
  it('producto en los dos sentidos (sin acentos que molesten)', () => {
    expect(ids(ordenaFiles(files, cols, { col: 'producte', dir: 'asc' }))).toEqual(['b', 'd', 'c', 'a'])
    expect(ids(ordenaFiles(files, cols, { col: 'producte', dir: 'desc' }))).toEqual(['a', 'c', 'd', 'b'])
  })
  it('progreso: sin kilos ofrecidos, al final; estado por la posición en el proceso', () => {
    expect(ids(ordenaFiles(files, cols, { col: 'progres', dir: 'desc' }))).toEqual(['b', 'c', 'a', 'd'])
    expect(ids(ordenaFiles(files, cols, { col: 'estat', dir: 'asc' }))).toEqual(['d', 'c', 'a', 'b'])
    expect(progresDe(0, 10)).toBeNull()
    expect(progresDe('200', 50)).toBe(0.25)
  })
  it('el Històric entiende los dos órdenes del desplegable viejo', () => {
    const o = { perDefecte: ORDRE_HISTORIC_PER_DEFECTE, equivalencies: EQUIVALENCIES_ORDRE_HISTORIC }
    expect(llegeixOrdreUrl('antiga', COLS_HISTORIC, o)).toEqual({ col: 'tancada', dir: 'asc' })
    expect(llegeixOrdreUrl('recent', COLS_HISTORIC, o)).toEqual({ col: 'tancada', dir: 'desc' })
    expect(llegeixOrdreUrl('producte.desc', COLS_HISTORIC, o)).toEqual({ col: 'producte', dir: 'desc' })
    expect(llegeixOrdreUrl('kg_desc', COLS_HISTORIC, o)).toEqual(ORDRE_HISTORIC_PER_DEFECTE)
  })
})

describe('la respuesta de la RPC del Històric', () => {
  it('con valores por defecto si falta algo', () => {
    expect(llegeixHistoric(null)).toEqual({
      total: 0, total_sense_filtres: 0, totals: { ofertes: 0, kg_total: 0, kg_canalitzats: 0 }, files: [],
    })
    const r = llegeixHistoric({ total: '3', total_sense_filtres: 9, totals: { kg_total: '12.5' }, files: [{ id: 'x' }] })
    expect(r.total).toBe(3)
    expect(r.totals.kg_total).toBe(12.5)
    expect(r.files).toHaveLength(1)
  })
  it('las facetas: solo las dimensiones del Històric', () => {
    const f = llegeixFacetesHistoric({ estat: [{ valor: 'cerrada', etiqueta: 'cerrada', n: '2', kg: 10 }], otra: [] })
    expect(Object.keys(f).sort()).toEqual(DEF_HISTORIC.dimensions.map((d) => d.clau).sort())
    expect(f.estat).toEqual([{ valor: 'cerrada', etiqueta: 'cerrada', n: 2, kg: 10 }])
  })
})

describe('la exportación', () => {
  it('las columnas pedidas; la fecha de cierre, solo en el Històric', () => {
    const viu = defExportOfertes(tFals, { pestanya: 'actives', kgDe: () => 25 })
    expect(viu.columnes.map((c) => c.clau)).toEqual([
      'referencia', 'producte', 'varietat', 'ofertant', 'comarca', 'kg', 'kg_canalitzats', 'progres', 'modalitats',
      'tipus_operacio', 'disponibilitat', 'estat',
    ])
    expect(viu.nom).toBe('ofertes-actives')
    const hist = defExportOfertes(tFals, { pestanya: 'historic', kgDe: (o) => Number(o.kg_canalitzats ?? 0) })
    expect(hist.columnes.map((c) => c.clau)).toContain('tancament')
    const f = fila({ kg_total: 200, kg_canalitzats: 50, zona: 'Maresme', comarca: null, modalitats: ['donacio', 'venda'] })
    const valor = (clau: string) => hist.columnes.find((c) => c.clau === clau)!.valor(f)
    expect(valor('progres')).toBe(25)
    expect(valor('comarca')).toBe('Maresme')
    expect(valor('modalitats')).toBe('od.mod_donacio, od.mod_venda')
    expect(valor('ofertant')).toBeNull()
  })
  it('los títulos existen en ca y es', () => {
    for (const p of ['validar', 'actives', 'esborranys', 'historic'] as const) {
      const titol = defExportOfertes((k) => k, { pestanya: p, kgDe: () => 0 }).titol
      expect(DICTS.ca[titol], titol).toBeTruthy()
      expect(DICTS.es[titol], titol).toBeTruthy()
    }
    for (const c of ['off.x_referencia', 'off.x_varietat', 'off.x_kg', 'off.x_kg_canalitzats', 'off.x_progres']) {
      expect(DICTS.ca[c]).toBeTruthy()
      expect(DICTS.es[c]).toBeTruthy()
    }
  })
})

// El proceso de una oferta, comprobado caso por caso.
//
// DOS COSAS SE PRUEBAN AQUÍ, y la segunda es la que de verdad justifica el fichero:
//
//   1. LA DERIVACIÓN. Qué etapa sale de cada combinación de estado, albarán y kilos. Es
//      la regla de negocio escrita en código, y el orden de las comprobaciones es parte de
//      ella: las salidas ganan a todo, el albarán manda sobre el estado del excedente y el
//      aviso de vencida solo desplaza a las dos primeras etapas.
//
//   2. QUE LAS CLAVES EXISTAN EN LOS DOS IDIOMAS. `procesOferta.ts` COMPONE sus claves
//      (`proc.${rol}_${etapa}_${parte}`), así que `cobertura.test.ts` —que busca literales
//      `t('...')`— no las ve ninguna. Sin esta comprobación, una etapa nueva sin traducir
//      saldría en pantalla como `proc.e_loquesea_toca` con el build en verde, que es
//      exactamente el fallo de la deuda §12.82. Mismo motivo que `documentsPanell.test.ts`.
//
// Y una tercera, barata y silenciosa: que los `{marcadores}` de cada texto coincidan con
// las `vars` que se devuelven. Un `{n}` sin su var se pinta crudo en pantalla, y una var
// sin su `{n}` es un dato que desaparece sin dar ningún error (`t()` no avisa).

import { describe, it, expect } from 'vitest'
import {
  ETAPES_INTERES,
  ETAPES_OFERTA,
  ESTATS_OFERTA,
  FASES_EQUIP,
  PASSOS_INTERES_CLAUS,
  PASSOS_OFERTA_CLAUS,
  ESTATS_SIMPLES_INTERES,
  ESTATS_SIMPLES_OFERTA,
  estatSimpleInteres,
  estatSimpleOferta,
  etiquetaEstatOferta,
  llegendaOferta,
  llegendaSimpleInteres,
  llegendaSimpleOferta,
  ofertaEnCurs,
  puntInteres,
  puntOferta, motiuVisible } from '../src/lib/procesOferta'
import type { FetsInteres, FetsOferta, PuntProces, RolMira } from '../src/lib/procesOferta'
import { DICTS } from '../src/lib/i18n'
import { readFileSync } from 'node:fs'
import type { EstadoAlbaran, EstadoExcedente } from '../src/types'

const base: FetsOferta = { estado: 'publicada', kgTotal: 100, kgCanalitzats: 0 }
const rec = (estado: EstadoAlbaran, numero = 'REC-2026-00001', diesEsperant: number | null = 3) =>
  ({ estado, numero, diesEsperant })

/** Marcadores `{x}` de un texto, como en `tests/i18n.test.ts`. */
function marcadores(texto: string): string[] {
  return [...new Set(texto.match(/\{[a-zA-Z_][a-zA-Z0-9_]*\}/g) ?? [])].sort()
}

/** Todos los puntos que las dos funciones saben producir, para recorrerlos en bloque. */
function totsElsPunts(): { nom: string; punt: PuntProces }[] {
  const fora: { nom: string; punt: PuntProces }[] = []
  const rols: RolMira[] = ['productor', 'equip']
  const combinacions: { nom: string; fets: FetsOferta }[] = [
    { nom: 'publicada', fets: { ...base } },
    // 05-10-2026: esperando a que el equipo la valide.
    { nom: 'per validar', fets: { ...base, estado: 'pendent_validacio' } },
    { nom: 'publicada+gestio', fets: { ...base, nEnviades: 4, nInteressades: 2, nPerAprovar: 1 } },
    { nom: 'parcial', fets: { ...base, estado: 'parcial', kgCanalitzats: 40 } },
    { nom: 'bloqueada', fets: { ...base, estado: 'bloqueada', kgCanalitzats: 100 } },
    { nom: 'rec emès', fets: { ...base, estado: 'bloqueada', albaraRec: rec('emitido') } },
    { nom: 'rec entregat', fets: { ...base, estado: 'bloqueada', albaraRec: rec('entregado'), pendentDeMi: true } },
    { nom: 'rec confirmat', fets: { ...base, estado: 'bloqueada', albaraRec: rec('confirmado') } },
    { nom: 'rec conciliat', fets: { ...base, estado: 'bloqueada', albaraRec: rec('conciliado') } },
    // 30-11-2026: REC conciliado con la oferta abierta → la etapa del reparto con variante `_rec`.
    { nom: 'rec conciliat, parcial', fets: { ...base, estado: 'parcial', kgCanalitzats: 40, kgSenseDesti: 60, albaraRec: rec('conciliado') } },
    { nom: 'rec conciliat, tancada', fets: { ...base, estado: 'cerrada', kgCanalitzats: 100, albaraRec: rec('conciliado') } },
    { nom: 'tancada', fets: { ...base, estado: 'cerrada', kgCanalitzats: 100 } },
    { nom: 'vençuda', fets: { ...base, vencuda: true } },
    { nom: 'vençuda parcial', fets: { ...base, estado: 'parcial', vencuda: true, kgCanalitzats: 30 } },
    { nom: 'no col·locada', fets: { ...base, estado: 'no_colocada', motiu: 'Cap entitat' } },
    { nom: 'sense destí, parcial reclamada', fets: { ...base, estado: 'parcial', kgCanalitzats: 30, kgSenseDesti: 70, destiReclamat: true } },
    { nom: 'cancel·lada', fets: { ...base, estado: 'cancelada', motiu: 'Pluja' } },
    // F3: producto todavía al campo, y ya convertido en jornada.
    { nom: 'al camp', fets: { ...base, producteAlCamp: true } },
    { nom: 'al camp + interès', fets: { ...base, producteAlCamp: true, nEnviades: 2, nInteressades: 1 } },
    { nom: 'ja és espigolada', fets: { ...base, estado: 'borrador', producteAlCamp: true, espigoladaId: 'e1' } },
    // 17-10-2026: la entidad registró la recogida y el equipo todavía no la ha validado.
    { nom: 'recollida per validar', fets: { ...base, estado: 'bloqueada', kgCanalitzats: 100, nRecollidesPerValidar: 2 } },
  ]
  for (const rol of rols) {
    for (const c of combinacions) fora.push({ nom: `${rol}/${c.nom}`, punt: puntOferta(c.fets, rol) })
  }

  const interessos: { nom: string; fets: FetsInteres }[] = [
    { nom: 'rebuda', fets: { estado: 'pendent', aprovacio: 'pendent', ofertaEstado: 'publicada' } },
    { nom: 'interès enviat', fets: { estado: 'acceptada', aprovacio: 'pendent', ofertaEstado: 'parcial' } },
    { nom: 'assignada', fets: { estado: 'acceptada', aprovacio: 'aprovada', ofertaEstado: 'parcial', kg: 40 } },
    { nom: 'ent emès', fets: { estado: 'acceptada', aprovacio: 'aprovada', ofertaEstado: 'bloqueada', albaraEnt: { estado: 'emitido', numero: 'ENT-2026-00001' } } },
    { nom: 'ent entregat', fets: { estado: 'acceptada', aprovacio: 'aprovada', ofertaEstado: 'bloqueada', albaraEnt: { estado: 'entregado', numero: 'ENT-2026-00001' } } },
    { nom: 'ent confirmat', fets: { estado: 'acceptada', aprovacio: 'aprovada', ofertaEstado: 'bloqueada', albaraEnt: { estado: 'confirmado', numero: 'ENT-2026-00001' } } },
    // 17-10-2026: la entidad registró la recogida con una diferencia de kilos.
    { nom: 'ent confirmat amb incidència', fets: { estado: 'acceptada', aprovacio: 'aprovada', ofertaEstado: 'bloqueada', incidencia: true, albaraEnt: { estado: 'confirmado', numero: 'ENT-2026-00001' } } },
    { nom: 'ent conciliat', fets: { estado: 'acceptada', aprovacio: 'aprovada', ofertaEstado: 'cerrada', kg: 40, albaraEnt: { estado: 'conciliado', numero: 'ENT-2026-00001' } } },
    { nom: 'no assignada', fets: { estado: 'acceptada', aprovacio: 'rebutjada', ofertaEstado: 'parcial', motiu: 'Massa lluny' } },
    { nom: 'retirada', fets: { estado: 'acceptada', aprovacio: 'pendent', ofertaEstado: 'cancelada' } },
    { nom: 'coberta sense ella', fets: { estado: 'acceptada', aprovacio: 'pendent', ofertaEstado: 'bloqueada' } },
    { nom: 'rebuda i ja coberta', fets: { estado: 'pendent', aprovacio: 'pendent', ofertaEstado: 'cerrada' } },
    { nom: 'declinada', fets: { estado: 'rebutjada', aprovacio: 'pendent', ofertaEstado: 'publicada' } },
    // 17-10-2026: registrada y esperando al equipo, y devuelta por el equipo.
    { nom: 'registrada per validar', fets: { estado: 'acceptada', aprovacio: 'aprovada', ofertaEstado: 'bloqueada', kg: 40, recollida: 'registrada', kgDeclarats: 38 } },
    { nom: 'retornada', fets: { estado: 'acceptada', aprovacio: 'aprovada', ofertaEstado: 'bloqueada', kg: 40, recollida: 'retornada', motiuRetorn: 'Falta el pes' } },
    // Fase 5 de los puntos 4-6: el equipo propone cambios y espera a la entidad.
    { nom: 'proposta de canvis', fets: { estado: 'acceptada', aprovacio: 'proposada', ofertaEstado: 'parcial' } },
  ]
  for (const c of interessos) fora.push({ nom: `receptor/${c.nom}`, punt: puntInteres(c.fets) })
  return fora
}

const PUNTS = totsElsPunts()

describe('puntOferta: de qué estado sale qué etapa', () => {
  it('recién publicada y sin movimiento, la etapa 1 sin variante', () => {
    const p = puntOferta({ ...base }, 'productor')
    expect(p.etapa).toBe('publicada')
    expect(p.index).toBe(0)
    expect(p.variant).toBeNull()
  })

  // El productor no necesita saber a cuántas entidades se ha escrito; lo que le cambia la
  // espera es que alguien haya dicho que sí. El equipo, al revés: para él la gestión
  // empieza al enviar.
  it('«en gestió» se dispara con distinto hecho según quién mire', () => {
    const enviada: FetsOferta = { ...base, nEnviades: 5, nInteressades: 0 }
    expect(puntOferta(enviada, 'productor').variant).toBeNull()
    expect(puntOferta(enviada, 'equip').variant).toBe('gestio')
    expect(puntOferta({ ...base, nInteressades: 2 }, 'productor').variant).toBe('gestio')
  })

  it('parcial y bloqueada son la misma etapa con variante distinta', () => {
    const p = puntOferta({ ...base, estado: 'parcial', kgCanalitzats: 40 }, 'equip')
    expect([p.etapa, p.index, p.variant]).toEqual(['assignada', 1, 'parcial'])
    const b = puntOferta({ ...base, estado: 'bloqueada', kgCanalitzats: 100 }, 'equip')
    expect([b.etapa, b.index, b.variant]).toEqual(['assignada', 1, 'coberta'])
  })

  // El caso que más se confunde al leer la tabla: `bloqueada` no quiere decir «recogida».
  it('bloqueada SIN albarán es assignada·coberta; con REC emitido ya es recollida·emes', () => {
    expect(puntOferta({ ...base, estado: 'bloqueada' }, 'equip').variant).toBe('coberta')
    const amb = puntOferta({ ...base, estado: 'bloqueada', albaraRec: rec('emitido') }, 'equip')
    expect([amb.etapa, amb.index, amb.variant]).toEqual(['recollida', 2, 'emes'])
  })

  it('el albarán manda sobre el estado del excedente', () => {
    const casos: [EstadoAlbaran, string, number, string | null][] = [
      ['emitido', 'recollida', 2, 'emes'],
      ['entregado', 'recollida', 2, 'entregat'],
      ['confirmado', 'confirmada', 3, null],
      // Conciliado pero la oferta sigue `parcial`: no es «Tancada» (30-11-2026).
      ['conciliado', 'assignada', 1, 'parcial_rec'],
    ]
    for (const [estado, etapa, index, variant] of casos) {
      const p = puntOferta({ ...base, estado: 'parcial', albaraRec: rec(estado) }, 'equip')
      expect([p.etapa, p.index, p.variant], estado).toEqual([etapa, index, variant])
    }
  })

  // Un REC anulado o rectificado no cuenta: la oferta vuelve a estar donde estaba.
  it('un REC anulado o rectificado no mueve la etapa', () => {
    for (const estado of ['anulado', 'rectificado'] as EstadoAlbaran[]) {
      const p = puntOferta({ ...base, estado: 'bloqueada', albaraRec: rec(estado) }, 'equip')
      expect(p.etapa, estado).toBe('assignada')
    }
  })

  it('`cerrada` cierra aunque no haya albarán, como «tancada amb destí»', () => {
    // Fase 1 de la revisión del 08-10-2026: sin REC conciliado, una oferta cerrada lo está
    // porque todos sus kilos tienen un destino registrado a mano. Decir «recollida» o
    // enviar a los albaranes sería falso.
    const p = puntOferta({ ...base, estado: 'cerrada', kgCanalitzats: 90 }, 'productor')
    expect([p.etapa, p.index, p.variant]).toEqual(['tancada', 4, 'desti'])
    expect(p.enllac).toBeUndefined()
    expect(estatSimpleOferta(p).estat).toBe('tancada_desti')
    // Con el REC conciliado manda el papel: «Producte recollit».
    const r = puntOferta({ ...base, estado: 'cerrada', kgCanalitzats: 90, albaraRec: rec('conciliado') }, 'productor')
    expect([r.etapa, r.variant]).toEqual(['tancada', null])
    expect(r.vars.kg).toBe(90)
    expect(estatSimpleOferta(r).estat).toBe('finalitzada')
  })

  it('las salidas ganan a todo y valen -1', () => {
    for (const estado of ['no_colocada', 'cancelada'] as EstadoExcedente[]) {
      const p = puntOferta({
        ...base, estado, kgCanalitzats: 100, vencuda: true, nInteressades: 3,
        albaraRec: rec('conciliado'),
      }, 'equip')
      expect(p.index, estado).toBe(-1)
      expect(p.etapa, estado).toBe(estado === 'cancelada' ? 'cancellada' : 'sense_desti')
    }
  })
})

describe('«Tancada» solo con la oferta cerrada (reunión del 30-11-2026)', () => {
  it('REC conciliado y oferta parcial: assignada·parcial_rec, con los kilos sin destino', () => {
    const f: FetsOferta = { ...base, estado: 'parcial', kgCanalitzats: 40, kgSenseDesti: 60, albaraRec: rec('conciliado') }
    const e = puntOferta(f, 'equip')
    expect([e.etapa, e.index, e.variant, e.emToca]).toEqual(['assignada', 1, 'parcial_rec', true])
    expect(e.vars).toEqual({ kg: 40, total: 100, m: 60 })
    const p = puntOferta(f, 'productor')
    expect([p.etapa, p.variant, p.emToca]).toEqual(['assignada', 'parcial_rec', false])
    expect(p.vars).toEqual({ n: 40, m: 60 })
  })
  it('REC conciliado y oferta coberta: pendiente de cerrar, le toca al equipo', () => {
    const e = puntOferta({ ...base, estado: 'bloqueada', kgCanalitzats: 100, albaraRec: rec('conciliado') }, 'equip')
    expect([e.etapa, e.index, e.variant, e.emToca]).toEqual(['assignada', 1, 'coberta_rec', true])
  })
  it('REC conciliado y vencida: manda el aviso de vencida', () => {
    const e = puntOferta({ ...base, estado: 'parcial', kgCanalitzats: 40, vencuda: true, albaraRec: rec('conciliado') }, 'equip')
    expect([e.etapa, e.index]).toEqual(['vencuda', 1])
  })
  it('REC conciliado y oferta cerrada: tancada', () => {
    const e = puntOferta({ ...base, estado: 'cerrada', kgCanalitzats: 100, albaraRec: rec('conciliado') }, 'equip')
    expect([e.etapa, e.index, e.variant]).toEqual(['tancada', 4, null])
  })
})

describe('«vençuda» solo desplaza las dos primeras etapas, y solo para el equipo', () => {
  it('el productor nunca la ve', () => {
    expect(puntOferta({ ...base, vencuda: true }, 'productor').etapa).toBe('publicada')
  })

  it('el equipo la ve sobre publicada y sobre assignada, conservando el paso', () => {
    const p1 = puntOferta({ ...base, vencuda: true }, 'equip')
    expect([p1.etapa, p1.index]).toEqual(['vencuda', 0])
    const p2 = puntOferta({ ...base, estado: 'parcial', vencuda: true, kgCanalitzats: 30 }, 'equip')
    expect([p2.etapa, p2.index]).toEqual(['vencuda', 1])
    expect(p2.vars.n).toBe(70)
  })

  // A partir de la recogida la fecha de disponibilidad ya no significa nada: el producto
  // está fuera de la finca.
  it('no desplaza a partir de la recogida', () => {
    const p = puntOferta({ ...base, vencuda: true, albaraRec: rec('emitido') }, 'equip')
    expect(p.etapa).toBe('recollida')
  })
})

describe('puntOferta: recogidas registradas pendientes de validar (17-10-2026)', () => {
  it('sin REC y con registros por validar: «recollida» por validar, le toca al equipo', () => {
    const f: FetsOferta = { ...base, estado: 'bloqueada', kgCanalitzats: 100, nRecollidesPerValidar: 1 }
    const e = puntOferta(f, 'equip')
    expect([e.etapa, e.index, e.variant, e.emToca, e.enllac]).toEqual(['recollida', 2, 'validacio', true, '/equip/aprovacions#recollides'])
    const p = puntOferta(f, 'productor')
    expect([p.etapa, p.variant, p.emToca]).toEqual(['recollida', 'validacio', false])
    expect(estatSimpleOferta(p).estat).toBe('sortida')
  })
  it('con el REC ya emitido manda el albarán', () => {
    const p = puntOferta({ ...base, estado: 'bloqueada', albaraRec: rec('emitido'), nRecollidesPerValidar: 1 }, 'equip')
    expect([p.etapa, p.variant]).toEqual(['recollida', 'emes'])
  })
  it('con el REC conciliado y la oferta abierta, lo que toca es validar la que falta', () => {
    const p = puntOferta({ ...base, estado: 'bloqueada', albaraRec: rec('conciliado'), nRecollidesPerValidar: 1 }, 'equip')
    expect([p.etapa, p.variant, p.emToca]).toEqual(['recollida', 'validacio', true])
  })
})

describe('puntInteres: la lectura del receptor', () => {
  const b: FetsInteres = { estado: 'pendent', aprovacio: 'pendent', ofertaEstado: 'publicada' }

  it('pendiente de contestar, con enlace al mercado', () => {
    const p = puntInteres(b)
    expect([p.etapa, p.index, p.emToca, p.enllac]).toEqual(['oferta_rebuda', 0, true, '/receptor/mercat'])
  })

  it('aceptada y sin aprobar, esperando al equipo', () => {
    const p = puntInteres({ ...b, estado: 'acceptada' })
    expect([p.etapa, p.index, p.emToca]).toEqual(['interes_enviat', 1, false])
  })

  it('aprobada sin albarán es «assignada» con sus kg', () => {
    const p = puntInteres({ ...b, estado: 'acceptada', aprovacio: 'aprovada', kg: 40 })
    expect([p.etapa, p.index]).toEqual(['assignada', 2])
    expect(p.vars.kg).toBe(40)
    // Le toca al receptor: registrar los kilos cuando haya recogido (17-10-2026).
    expect(p.emToca).toBe(true)
  })

  it('el ENT cuenta el resto del camino', () => {
    const ap: FetsInteres = { ...b, estado: 'acceptada', aprovacio: 'aprovada' }
    const casos: [EstadoAlbaran, string, number, string | null, boolean][] = [
      ['emitido', 'entrega', 3, 'emes', false],
      ['entregado', 'entrega', 3, 'entregat', true],
      ['confirmado', 'confirmada', 4, null, false],
      ['conciliado', 'tancada', 5, null, false],
    ]
    for (const [estado, etapa, index, variant, emToca] of casos) {
      const p = puntInteres({ ...ap, albaraEnt: { estado, numero: 'ENT-1' } })
      expect([p.etapa, p.index, p.variant, p.emToca], estado).toEqual([etapa, index, variant, emToca])
    }
  })

  it('con una diferencia de kilos declarada, la entrega confirmada está en revisión', () => {
    const ap: FetsInteres = { ...b, estado: 'acceptada', aprovacio: 'aprovada', incidencia: true }
    const p = puntInteres({ ...ap, albaraEnt: { estado: 'confirmado', numero: 'ENT-1' } })
    expect([p.etapa, p.index, p.variant, p.emToca]).toEqual(['confirmada', 4, 'incidencia', false])
    expect(p.claus.titol).toBe('proc.r_confirmada_incidencia_t')
    // El estado simple no cambia: sigue siendo una entrega asignada y en marcha.
    expect(estatSimpleInteres(p).estat).toBe('assignada')
    // Conciliada, la incidencia ya está revisada: manda el cierre.
    const tancada = puntInteres({ ...ap, kg: 35, albaraEnt: { estado: 'conciliado', numero: 'ENT-1' } })
    expect([tancada.etapa, tancada.variant]).toEqual(['tancada', null])
  })

  it('registrada y pendiente de validar: espera al equipo, sin albaranes', () => {
    const ap: FetsInteres = { ...b, estado: 'acceptada', aprovacio: 'aprovada', kg: 40 }
    const p = puntInteres({ ...ap, recollida: 'registrada', kgDeclarats: 38 })
    expect([p.etapa, p.index, p.variant, p.emToca]).toEqual(['entrega', 3, 'validacio', false])
    expect(p.vars.kg).toBe(38)
    expect(estatSimpleInteres(p).estat).toBe('assignada')
    // Gana al ENT entregado del circuito anterior: a la entidad ya no le pide nada.
    const ambEnt = puntInteres({ ...ap, recollida: 'registrada', albaraEnt: { estado: 'entregado', numero: 'ENT-1' } })
    expect(ambEnt.variant).toBe('validacio')
    // Validada y conciliada, manda el albarán.
    const tancada = puntInteres({ ...ap, recollida: 'registrada', albaraEnt: { estado: 'conciliado', numero: 'ENT-1' } })
    expect(tancada.etapa).toBe('tancada')
  })

  it('retornada por el equipo: vuelve a «Assignada», le toca y dice el motivo', () => {
    const p = puntInteres({ ...b, estado: 'acceptada', aprovacio: 'aprovada', kg: 40, recollida: 'retornada', motiuRetorn: 'Falta el pes' })
    expect([p.etapa, p.index, p.variant, p.emToca]).toEqual(['assignada', 2, 'retornada', true])
    expect(p.vars.motiu).toBe('Falta el pes')
  })

  it('las tres salidas, y su orden de precedencia', () => {
    // Haber dicho que no es la historia, aunque además la oferta se cancelara.
    expect(puntInteres({ ...b, estado: 'rebutjada', ofertaEstado: 'cancelada' }).etapa).toBe('declinada')
    expect(puntInteres({ ...b, estado: 'acceptada', aprovacio: 'rebutjada' }).etapa).toBe('no_assignada')
    expect(puntInteres({ ...b, estado: 'acceptada', ofertaEstado: 'no_colocada' }).etapa).toBe('retirada')
    for (const e of ['declinada', 'no_assignada', 'retirada']) {
      const p = puntInteres(
        e === 'declinada' ? { ...b, estado: 'rebutjada' }
          : e === 'no_assignada' ? { ...b, estado: 'acceptada', aprovacio: 'rebutjada' }
            : { ...b, estado: 'acceptada', ofertaEstado: 'cancelada' },
      )
      expect(p.index, e).toBe(-1)
    }
  })

  // La oferta se repartió (o se cerró) sin aprobar este interés: antes se quedaba en «Per
  // respondre» o «Interès enviat» para siempre, esperando una decisión que ya no llegará.
  it('oferta ya no publicada y sin aprobar: «oferta coberta», nunca a la espera', () => {
    for (const ofertaEstado of ['bloqueada', 'cerrada', 'borrador'] as EstadoExcedente[]) {
      for (const estado of ['pendent', 'acceptada'] as const) {
        const p = puntInteres({ ...b, estado, ofertaEstado })
        expect([p.etapa, p.variant, p.index, p.emToca], `${estado}/${ofertaEstado}`)
          .toEqual(['retirada', 'coberta', -1, false])
        expect(p.claus.titol).toBe('proc.r_retirada_coberta_t')
        expect(estatSimpleInteres(p).estat).toBe('no_disponible')
      }
    }
    // Parcial sigue abierta: ahí sí se puede seguir esperando.
    expect(puntInteres({ ...b, estado: 'acceptada', ofertaEstado: 'parcial' }).etapa).toBe('interes_enviat')
    // Y la salida por cancelación conserva su propio texto, sin variante.
    expect(puntInteres({ ...b, estado: 'acceptada', ofertaEstado: 'cancelada' }).variant).toBeNull()
  })

  // Fase 5 de los puntos 4-6: una propuesta del equipo es un interés EN CURSO (misma etapa, el
  // indicador no se mueve), pero ahora le toca a la entidad: badge propio, en coral.
  it('una propuesta de cambios: interés en curso, le toca a la entidad', () => {
    const p = puntInteres({ ...b, estado: 'acceptada', aprovacio: 'proposada' })
    expect([p.etapa, p.variant, p.index, p.emToca]).toEqual(['interes_enviat', 'proposta', 1, true])
    expect(p.claus.toca).toBe('proc.r_interes_enviat_proposta_toca')
    const e = estatSimpleInteres(p)
    expect(e.estat).toBe('proposta')
    expect(e.clase).toBe(estatSimpleInteres(puntInteres(b)).clase)
    // Si la oferta se cancela o se cubre entre medias, la propuesta ya no importa.
    expect(puntInteres({ ...b, estado: 'acceptada', aprovacio: 'proposada', ofertaEstado: 'cancelada' }).etapa).toBe('retirada')
    expect(puntInteres({ ...b, estado: 'acceptada', aprovacio: 'proposada', ofertaEstado: 'bloqueada' }).variant).toBe('coberta')
  })

  it('una oferta cubierta NO retira un interés ya aprobado', () => {
    const p = puntInteres({ ...b, estado: 'acceptada', aprovacio: 'aprovada', ofertaEstado: 'bloqueada', kg: 30 })
    expect(p.etapa).toBe('assignada')
  })

  // Un interés ya aprobado no se «retira» porque la oferta se cierre: lo que le pasó a esa
  // entidad es que recibió su parte.
  it('una oferta cancelada NO retira un interés ya aprobado', () => {
    const p = puntInteres({ ...b, estado: 'acceptada', aprovacio: 'aprovada', ofertaEstado: 'cancelada' })
    expect(p.etapa).toBe('assignada')
  })
})

describe('todas las claves compuestas existen en ca y en es', () => {
  // ESTA es la prueba que no se puede sustituir por `cobertura.test.ts`: las claves se
  // componen, así que nadie más las ve.
  it.each(PUNTS)('$nom', ({ punt }) => {
    for (const clau of Object.values(punt.claus)) {
      expect(DICTS.ca[clau], `falta ${clau} en ca`).toBeTruthy()
      expect(DICTS.es[clau], `falta ${clau} en es`).toBeTruthy()
    }
  })

  it('las etiquetas de los pasos también', () => {
    for (const clau of [...PASSOS_OFERTA_CLAUS, ...PASSOS_INTERES_CLAUS]) {
      expect(DICTS.ca[clau], `falta ${clau} en ca`).toBeTruthy()
      expect(DICTS.es[clau], `falta ${clau} en es`).toBeTruthy()
    }
    expect(PASSOS_OFERTA_CLAUS).toHaveLength(ETAPES_OFERTA.length)
    expect(PASSOS_INTERES_CLAUS).toHaveLength(ETAPES_INTERES.length)
  })

  it('la leyenda cubre los siete estados, con badge y explicación', () => {
    const items = llegendaOferta()
    expect(items).toHaveLength(ESTATS_OFERTA.length)
    for (const it of items) {
      expect(DICTS.ca[it.key], `falta ${it.key} en ca`).toBeTruthy()
      expect(DICTS.es[it.key], `falta ${it.key} en es`).toBeTruthy()
      expect(DICTS.ca[it.descKey], `falta ${it.descKey} en ca`).toBeTruthy()
      expect(DICTS.es[it.descKey], `falta ${it.descKey} en es`).toBeTruthy()
      expect(it.clase).toMatch(/^bg-/)
    }
  })
})

describe('la nota del «producte al camp» (F3)', () => {
  // NO es una etapa: un lote sin cosechar recorre las cinco de siempre. Si le diéramos
  // una propia, el indicador de progreso de TODAS las ofertas tendría un paso más para
  // contar algo que solo le pasa a esta.
  it('no cambia la etapa ni el índice', () => {
    const sense = puntOferta({ ...base }, 'equip')
    const amb = puntOferta({ ...base, producteAlCamp: true }, 'equip')
    expect([amb.etapa, amb.index, amb.variant]).toEqual([sense.etapa, sense.index, sense.variant])
  })

  it('los dos roles tienen su texto, y el generador NO recibe enlace', () => {
    const p = puntOferta({ ...base, producteAlCamp: true }, 'productor')
    expect(p.notaClau).toBe('proc.p_nota_camp')
    expect(p.notaEnllac).toBeUndefined()
    expect(puntOferta({ ...base, producteAlCamp: true }, 'equip').notaClau).toBe('proc.e_nota_camp')
  })

  // La pantalla de jornadas se retiró (fase 3, 25-11-2026): el lote heredado conserva su nota,
  // pero ya no hay enlace a ninguna jornada, ni para el equipo.
  it('un lote heredado de una jornada lo dice, sin enlace', () => {
    const fets: FetsOferta = { ...base, producteAlCamp: true, espigoladaId: 'jornada-1' }
    const e = puntOferta(fets, 'equip')
    expect(e.notaClau).toBe('proc.e_nota_espigolada')
    expect(e.notaEnllac).toBeUndefined()
    const pr = puntOferta(fets, 'productor')
    expect(pr.notaClau).toBe('proc.p_nota_espigolada')
    expect(pr.notaEnllac).toBeUndefined()
  })

  // Una vez recogido, la pregunta ya está contestada de hecho: seguir diciendo «falta
  // decidir si se organiza una jornada» sería falso.
  it('deja de avisar a partir de la recogida, pero la jornada se sigue diciendo', () => {
    const recollit: FetsOferta = { ...base, producteAlCamp: true, albaraRec: rec('emitido') }
    expect(puntOferta(recollit, 'equip').notaClau).toBeUndefined()
    expect(puntOferta({ ...recollit, espigoladaId: 'j' }, 'equip').notaClau)
      .toBe('proc.e_nota_espigolada')
  })

  // Con la jornada ya conciliada, la nota del generador va en pasado: «seran els que es
  // pesin aquell dia» sería falso con los kilos ya pesados (28-09-2026).
  it('cerrada, la nota de la espigolada del generador va en pasado', () => {
    const tancat: FetsOferta = { ...base, estado: 'cerrada', espigoladaId: 'j', albaraRec: rec('conciliado') }
    expect(puntOferta(tancat, 'productor').notaClau).toBe('proc.p_nota_espigolada_fet')
    expect(puntOferta(tancat, 'equip').notaClau).toBe('proc.e_nota_espigolada')
  })

  // Cancelada o sin destino, la jornada ya no es la historia de este lote.
  it('las salidas no llevan nota', () => {
    for (const estado of ['cancelada', 'no_colocada'] as EstadoExcedente[]) {
      const p = puntOferta({ ...base, estado, producteAlCamp: true, espigoladaId: 'j' }, 'equip')
      expect(p.notaClau, estado).toBeUndefined()
    }
  })

  // Las cuatro se componen, así que `cobertura.test.ts` no ve ninguna. Y no llevan
  // marcadores a propósito: `QueTocaAra` las pinta SIN pasar `vars`.
  it('las cuatro claves existen en ca y es, y no piden ningún dato', () => {
    for (const clau of [
      'proc.p_nota_camp', 'proc.e_nota_camp',
      'proc.p_nota_espigolada', 'proc.e_nota_espigolada', 'proc.p_nota_espigolada_fet',
      'proc.p_nota_desti', 'proc.e_nota_desti',
    ]) {
      expect(DICTS.ca[clau], `falta ${clau} en ca`).toBeTruthy()
      expect(DICTS.es[clau], `falta ${clau} en es`).toBeTruthy()
      expect(marcadores(DICTS.ca[clau]), clau).toEqual([])
      expect(marcadores(DICTS.es[clau]), clau).toEqual([])
    }
    // El botón de la nota.
    expect(DICTS.ca['proc.a_nota']).toBeTruthy()
    expect(DICTS.es['proc.a_nota']).toBeTruthy()
  })
})

describe('los marcadores {x} y las vars son el mismo juego', () => {
  // `t('x', {n: 3})` sobre un texto sin `{n}` devuelve el texto tal cual: el dato
  // desaparece sin ningún error. Y al revés, un `{n}` sin su var se pinta crudo.
  it.each(PUNTS)('$nom', ({ punt }) => {
    for (const idioma of ['ca', 'es'] as const) {
      const usados = new Set<string>()
      for (const clau of Object.values(punt.claus)) {
        for (const m of marcadores(DICTS[idioma][clau] ?? '')) usados.add(m.slice(1, -1))
      }
      expect([...usados].sort(), `${idioma}: marcadores sin var`)
        .toEqual(Object.keys(punt.vars).sort())
    }
  })
})

describe('emToca dice la verdad sobre quién actúa', () => {
  it('el productor solo actúa cuando le toca confirmar o volver a publicar', () => {
    expect(puntOferta({ ...base, albaraRec: rec('entregado'), pendentDeMi: true }, 'productor').emToca).toBe(true)
    expect(puntOferta({ ...base, albaraRec: rec('entregado'), pendentDeMi: false }, 'productor').emToca).toBe(false)
    expect(puntOferta({ ...base, estado: 'no_colocada' }, 'productor').emToca).toBe(true)
    for (const fets of [
      { ...base },
      { ...base, nInteressades: 2 },
      { ...base, estado: 'parcial' as EstadoExcedente },
      { ...base, estado: 'bloqueada' as EstadoExcedente },
      { ...base, albaraRec: rec('emitido') },
      { ...base, albaraRec: rec('confirmado') },
      { ...base, estado: 'cerrada' as EstadoExcedente, albaraRec: rec('conciliado') },
      { ...base, estado: 'cancelada' as EstadoExcedente },
    ]) {
      expect(puntOferta(fets, 'productor').emToca).toBe(false)
    }
  })

  it('el equipo NO actúa cuando la pelota está en el tejado del productor ni al final', () => {
    expect(puntOferta({ ...base, albaraRec: rec('entregado') }, 'equip').emToca).toBe(false)
    expect(puntOferta({ ...base, estado: 'cerrada', albaraRec: rec('conciliado') }, 'equip').emToca).toBe(false)
    expect(puntOferta({ ...base, estado: 'cancelada' }, 'equip').emToca).toBe(false)
  })

  // «Sense sortida» ya no es un final (fase 1 de la revisión del 08-10-2026): falta el
  // destino y les toca a los dos —al productor en su detalle, al equipo en su cola—.
  // Solo deja de tocar cuando ya no falta ningún kilo.
  it('«sense sortida» pide el destino mientras falte algún kilo', () => {
    const fets: FetsOferta = { ...base, estado: 'no_colocada', id: 'o1', kgSenseDesti: 40 }
    const p = puntOferta(fets, 'productor')
    expect(p.emToca).toBe(true)
    expect(p.enllac).toBe('/productor/ofertes/o1#desti')
    expect(puntOferta(fets, 'equip').emToca).toBe(true)
    expect(puntOferta(fets, 'equip').enllac).toBeUndefined()
    expect(puntOferta({ ...fets, kgSenseDesti: 0 }, 'productor').emToca).toBe(false)
  })

  it('una parcial vencida con kilos sin destino lleva la nota, sin cambiar de etapa', () => {
    const fets: FetsOferta = { ...base, estado: 'parcial', kgCanalitzats: 60, id: 'o1', kgSenseDesti: 40, destiReclamat: true }
    const sense = puntOferta({ ...fets, destiReclamat: false }, 'productor')
    const amb = puntOferta(fets, 'productor')
    expect([amb.etapa, amb.index]).toEqual([sense.etapa, sense.index])
    expect(amb.notaClau).toBe('proc.p_nota_desti')
    expect(amb.notaEnllac).toBe('/productor/ofertes/o1#desti')
    expect(puntOferta(fets, 'equip').notaClau).toBe('proc.e_nota_desti')
    // Con todo registrado, la nota calla.
    expect(puntOferta({ ...fets, kgSenseDesti: 0 }, 'productor').notaClau).toBeUndefined()
  })

  it('el receptor actúa al pedir la oferta, al responder una propuesta, al registrar la recogida y al confirmar la entrega', () => {
    // Desde el 17-10-2026 la recogida la cierra el receptor: con el interés asignado, le toca
    // registrar los kilos reales, y volver a hacerlo si el equipo se lo devuelve. Registrada y
    // pendiente de validar, ya no le toca: es del equipo. Con una propuesta de cambios del
    // equipo (fase 5 de los puntos 4-6), le toca aceptarla o rechazarla.
    const ambToca = PUNTS.filter((p) => p.nom.startsWith('receptor/') && p.punt.emToca)
    expect(ambToca.map((p) => p.nom).sort()).toEqual(['receptor/assignada', 'receptor/ent entregat', 'receptor/proposta de canvis', 'receptor/rebuda', 'receptor/retornada'])
  })

  it('cada punto con enlace apunta a la ruta del panel que lo mira', () => {
    for (const { nom, punt } of PUNTS) {
      if (!punt.enllac) continue
      const panell = nom.startsWith('receptor/') ? '/receptor/'
        : nom.startsWith('productor/') ? '/productor/' : '/equip/'
      expect(punt.enllac.startsWith(panell), `${nom} → ${punt.enllac}`).toBe(true)
    }
  })
})

describe('etiquetaEstatOferta sustituye a las dos copias', () => {
  it('los siete estados tienen clave traducida y clases de tokens', () => {
    for (const estado of ESTATS_OFERTA) {
      const { key, clase } = etiquetaEstatOferta(estado)
      expect(DICTS.ca[key], `falta ${key} en ca`).toBeTruthy()
      expect(DICTS.es[key], `falta ${key} en es`).toBeTruthy()
      // Nada de la paleta genérica de Tailwind (§2bis): solo tokens del sistema.
      expect(clase).not.toMatch(/\b(bg|text)-(red|green|blue|yellow|gray|slate|amber)-\d/)
    }
  })

  // «Bloquejada» chocaba con el bloqueo por falta de convenio, que es otra cosa y además
  // mala; el estado del excedente es bueno (tiene todos los kilos colocados).
  it('`bloqueada` se lee «Coberta», no «Bloquejada»', () => {
    const { key } = etiquetaEstatOferta('bloqueada')
    expect(DICTS.ca[key]).toBe('Coberta')
    expect(DICTS.es[key]).toBe('Cubierta')
  })
})

describe('FASES_EQUIP: el «Com funciona» del tablero', () => {
  const nav = readFileSync(new URL('../src/lib/nav.ts', import.meta.url), 'utf-8')
  const destins = new Set([...nav.matchAll(/\bto:\s*'([^']+)'/g)].map((m) => m[1]))

  it('la extracción de nav.ts encuentra destinos', () => {
    expect(destins.size).toBeGreaterThan(10)
  })

  it('las seis fases tienen título y descripción en los dos idiomas', () => {
    expect(FASES_EQUIP).toHaveLength(6)
    for (const f of FASES_EQUIP) {
      for (const clau of [`fase.${f.clau}_t`, `fase.${f.clau}_d`]) {
        expect(DICTS.ca[clau], `falta ${clau} en ca`).toBeTruthy()
        expect(DICTS.es[clau], `falta ${clau} en es`).toBeTruthy()
      }
    }
  })

  // Un «Com funciona» que enlaza a una sección retirada es peor que no tener enlace.
  it('cada ruta existe de verdad en el menú del equipo', () => {
    const orfes = FASES_EQUIP.flatMap((f) => f.rutes).filter((r) => !destins.has(r))
    expect(orfes, `rutas sin entrada de menú:\n  ${orfes.join('\n  ')}`).toEqual([])
  })
})

describe('el estado SIMPLE de los paneles externos (revisión del 23-09-2026)', () => {
  const o = (f: Partial<FetsOferta>) => estatSimpleOferta(puntOferta({ ...base, ...f }, 'productor')).estat

  it('la oferta: buscant → en gestió → sortida trobada → finalitzada', () => {
    expect(o({})).toBe('buscant')
    expect(o({ nInteressades: 2 })).toBe('gestio')
    expect(o({ estado: 'parcial', kgCanalitzats: 30 })).toBe('sortida')
    expect(o({ estado: 'bloqueada', kgCanalitzats: 100 })).toBe('sortida')
    expect(o({ estado: 'bloqueada', kgCanalitzats: 100, albaraRec: rec('entregado') })).toBe('sortida')
    expect(o({ estado: 'cerrada', kgCanalitzats: 100, albaraRec: rec('conciliado') })).toBe('finalitzada')
    // Con el REC conciliado y la oferta aún abierta no está finalizada (30-11-2026).
    expect(o({ estado: 'bloqueada', kgCanalitzats: 100, albaraRec: rec('conciliado') })).toBe('sortida')
  })

  it('las salidas', () => {
    expect(o({ estado: 'cancelada' })).toBe('cancellada')
    expect(o({ estado: 'no_colocada' })).toBe('sense_sortida')
  })

  it('un REC anulado NO la da por finalizada', () => {
    expect(o({ estado: 'bloqueada', kgCanalitzats: 100, albaraRec: rec('anulado') })).toBe('sortida')
  })

  it('«en curs» separa las dos secciones de Inici sin que ninguna oferta caiga en las dos', () => {
    for (const e of ESTATS_SIMPLES_OFERTA) {
      const enCurs = ofertaEnCurs(e)
      // «Sense sortida» sigue en curso: falta el destino (fase 1, revisión del 08-10-2026).
      expect(enCurs, e).toBe(e === 'buscant' || e === 'gestio' || e === 'sortida' || e === 'sense_sortida')
    }
  })

  it('el interés: per respondre → interès enviat → assignada → tancada', () => {
    const i = (f: Partial<FetsInteres>) => estatSimpleInteres(puntInteres({
      estado: 'acceptada', aprovacio: 'pendent', ofertaEstado: 'publicada', ...f,
    })).estat
    expect(i({ estado: 'pendent' })).toBe('per_respondre')
    expect(i({})).toBe('interes_enviat')
    expect(i({ aprovacio: 'aprovada' })).toBe('assignada')
    expect(i({ aprovacio: 'aprovada', albaraEnt: { estado: 'entregado', numero: 'ENT-1' } })).toBe('assignada')
    expect(i({ aprovacio: 'aprovada', albaraEnt: { estado: 'conciliado', numero: 'ENT-1' } })).toBe('tancada')
    expect(i({ aprovacio: 'rebutjada' })).toBe('no_disponible')
    expect(i({ ofertaEstado: 'cancelada' })).toBe('no_disponible')
    expect(i({ ofertaEstado: 'bloqueada' })).toBe('no_disponible')
    expect(i({ estado: 'pendent', ofertaEstado: 'bloqueada' })).toBe('no_disponible')
    expect(i({ estado: 'rebutjada' })).toBe('declinada')
  })

  it('lo que te toca a ti va en coral, y ningún estado del productor lo lleva', () => {
    const toca = estatSimpleInteres(puntInteres({ estado: 'pendent', aprovacio: 'pendent', ofertaEstado: 'publicada' }))
    expect(toca.clase).toContain('coral')
    for (const e of llegendaSimpleOferta()) expect(e.clase).not.toContain('coral')
  })

  it('los cuatro estados del productor tienen colores distintos entre sí', () => {
    const classes = llegendaSimpleOferta()
      .filter((e) => ['est.o_buscant', 'est.o_gestio', 'est.o_sortida', 'est.o_finalitzada'].includes(e.key))
      .map((e) => e.clase)
    expect(new Set(classes).size).toBe(4)
  })

  it('las dos leyendas cubren todos los estados y sus claves existen en ca y en es', () => {
    expect(llegendaSimpleOferta()).toHaveLength(ESTATS_SIMPLES_OFERTA.length)
    expect(llegendaSimpleInteres()).toHaveLength(ESTATS_SIMPLES_INTERES.length)
    for (const it of [...llegendaSimpleOferta(), ...llegendaSimpleInteres()]) {
      for (const clau of [it.key, it.descKey]) {
        expect(DICTS.ca[clau], `falta ${clau} en ca`).toBeTruthy()
        expect(DICTS.es[clau], `falta ${clau} en es`).toBeTruthy()
      }
    }
  })
})

describe('pendent de validació (05-10-2026)', () => {
  it('es la primera etapa con su variante, y le toca al equipo', () => {
    const e = puntOferta({ ...base, estado: 'pendent_validacio' }, 'equip')
    expect(e.etapa).toBe('publicada')
    expect(e.index).toBe(0)
    expect(e.variant).toBe('validacio')
    expect(e.emToca).toBe(true)
    const p = puntOferta({ ...base, estado: 'pendent_validacio' }, 'productor')
    expect(p.emToca).toBe(false)
    expect(estatSimpleOferta(p).estat).toBe('validacio')
  })
  it('gana a los envíos: sin validar no se ha enviado a nadie', () => {
    const p = puntOferta({ ...base, estado: 'pendent_validacio', nEnviades: 3, nInteressades: 1 }, 'productor')
    expect(p.variant).toBe('validacio')
  })
})

describe('motiuVisible', () => {
  it('no enseña los motivos que escribe el job de vencidas', () => {
    expect(motiuVisible('vencida sin cubrir')).toBe('')
    expect(motiuVisible('Vencida sense destí registrat')).toBe('')
  })
  it('sí enseña el que escribió una persona', () => {
    expect(motiuVisible('  Es va podrir  ')).toBe('Es va podrir')
    expect(motiuVisible(null)).toBe('')
  })
})

// Fase 3 de los puntos 4-6: una venta o maquila se concilia sin albarán y cierra la oferta.
describe('cerrada con todas las recogidas conciliadas (sin REC)', () => {
  it('es «tancada» de Redestina, no un destino registrado a mano', () => {
    const p = puntOferta({ ...base, estado: 'cerrada', kgCanalitzats: 80, recollidesConciliades: true }, 'equip')
    expect([p.etapa, p.variant, p.index]).toEqual(['tancada', null, 4])
    expect(p.vars).toEqual({ kg: 80 })
  })
  it('sin el dato, como antes: «tancada amb destí»', () => {
    const p = puntOferta({ ...base, estado: 'cerrada' }, 'productor')
    expect([p.etapa, p.variant]).toEqual(['tancada', 'desti'])
  })
  it('coberta: al equipo le lleva a la oferta, donde se registra la recogida', () => {
    const p = puntOferta({ ...base, estado: 'bloqueada', id: 'x1' }, 'equip')
    expect(p.variant).toBe('coberta')
    expect(p.enllac).toBe('/equip/ofertes/x1')
  })
})

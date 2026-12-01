// El Històric de ofertas del equipo, por la base (filtros unificados, 01-12-2026; migración
// 20270627100400): `ofertes_historic_llistat` (página filtrada y ordenada, con los kilos
// canalizados y la comarca efectiva en cada fila) y `ofertes_historic_facetes` (contadores por
// opción). Sustituye a las tres consultas PostgREST que hacía `OffersList`.
//
// Nunca lanzan: devuelven `{ ok: false, missatge }` y `useLlistatServidor` lo traduce.

import { supabase } from './supabase'
import { normalitza, type FiltresGen } from './filtresDef'
import { aParamServidor, type Ordre } from './ordreTaula'
import { carregaTot } from './exportLlistat'
import {
  DEF_HISTORIC, llegeixFacetesHistoric, llegeixHistoric,
  type FilaOfertaLlistat, type HistoricLlistat, type OpcioFacetaHistoric,
} from './llistatOfertes'
import type { ResultatCrida } from '../hooks/useLlistatServidor'

/** Filas por petición al exportar (el tope de la RPC es 1.000). */
export const PAGINA_EXPORT_HISTORIC = 1000
/** Más filas que esto y no se exporta (nunca un fichero a medias). */
export const TOPE_EXPORT_HISTORIC = 20000

async function crida(funcio: string, args: Record<string, unknown>): Promise<ResultatCrida<unknown>> {
  try {
    const { data, error } = await supabase.rpc(funcio, args)
    if (error) return { ok: false, missatge: error.message || 'c.error' }
    return { ok: true, data }
  } catch (e) {
    return { ok: false, missatge: e instanceof Error ? e.message : String(e) }
  }
}

/** Una página del Històric con los filtros y el orden de la tabla. */
export async function carregaHistoricOfertes(
  filtres: FiltresGen, ordre: Ordre, limit: number, offset: number,
): Promise<ResultatCrida<HistoricLlistat>> {
  const r = await crida('ofertes_historic_llistat', {
    p_filtres: normalitza(DEF_HISTORIC, filtres), p_ordre: aParamServidor(ordre), p_limit: limit, p_offset: offset,
  })
  return r.ok ? { ok: true, data: llegeixHistoric(r.data) } : r
}

/** Las opciones de cada dimensión con su contador (cada una, sin su propio filtro). */
export async function carregaFacetesHistoric(filtres: FiltresGen): Promise<ResultatCrida<Record<string, OpcioFacetaHistoric[]>>> {
  const r = await crida('ofertes_historic_facetes', { p_filtres: normalitza(DEF_HISTORIC, filtres) })
  return r.ok ? { ok: true, data: llegeixFacetesHistoric(r.data) } : r
}

/** TODO lo filtrado, en el orden de la tabla (para el Excel y el PDF); null si falla o pasa del tope. */
export function carregaTotHistoric(filtres: FiltresGen, ordre: Ordre): Promise<FilaOfertaLlistat[] | null> {
  return carregaTot(async (limit, offset) => {
    const r = await carregaHistoricOfertes(filtres, ordre, limit, offset)
    return r.ok ? { total: r.data.total, files: r.data.files } : null
  }, { mida: PAGINA_EXPORT_HISTORIC, tope: TOPE_EXPORT_HISTORIC })
}

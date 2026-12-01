// «Entrades i sortides» analizable (fase 5, 30-11-2026; `20270625100000`): las llamadas a la base
// de la pestaña de salidas. Nunca lanzan: devuelven `{ ok: false, missatge }` y la pantalla lo
// traduce con `clauErrorSortides` (lógica pura en `lib/sortidesAnalisi.ts`).

import { supabase } from './supabase'
import type {
  EnvasosSeguimentFila, EspigoladaFila, SortidaFila, SortidesFacetes, SortidesFiltres, SortidesLlistat,
  SortidesPer, SortidesResum,
} from '../types'
import {
  PAGINA_EXPORTACIO, PAGINA_EXPORTACIO_ALTRES, llegeixFacetes, llegeixLlistat, llegeixResumSortides,
} from './sortidesAnalisi'
import { normalitzaFiltres } from './filtresMultiples'
import { llegeixLlistatEspigolades } from './espigolades'
import { llegeixSeguimentEnvasos } from './envasos'

export type ResultatSortides<T> = { ok: true; data: T } | { ok: false; missatge: string }

async function crida(funcio: string, args: Record<string, unknown>): Promise<ResultatSortides<unknown>> {
  try {
    const { data, error } = await supabase.rpc(funcio, args)
    if (error) return { ok: false, missatge: error.message || 'c.error' }
    return { ok: true, data }
  } catch (e) {
    return { ok: false, missatge: e instanceof Error ? e.message : String(e) }
  }
}

/**
 * Una página de salidas (y los totales de TODO lo filtrado). `ordre` es el `p_ordre` de la RPC:
 * `<col>_<dir>` (`aParamServidor` de `lib/ordreTaula`) o uno de los seis valores de antes; null =
 * el de siempre (las más recientes primero).
 */
export async function carregaLlistatSortides(
  filtres: SortidesFiltres, ordre: string | null, limit: number, offset: number,
): Promise<ResultatSortides<SortidesLlistat>> {
  const r = await crida('sortides_llistat', { p_filtres: normalitzaFiltres(filtres), p_ordre: ordre, p_limit: limit, p_offset: offset })
  return r.ok ? { ok: true, data: llegeixLlistat(r.data) } : r
}

/** El resumen agrupado. */
export async function carregaResumSortides(filtres: SortidesFiltres, per: SortidesPer): Promise<ResultatSortides<SortidesResum>> {
  const r = await crida('sortides_resum', { p_filtres: normalitzaFiltres(filtres), p_per: per })
  return r.ok ? { ok: true, data: llegeixResumSortides(r.data, per) } : r
}

/** Las opciones de cada dimensión con sus contadores (cada una, sin su propio filtro). */
export async function carregaFacetesSortides(filtres: SortidesFiltres): Promise<ResultatSortides<SortidesFacetes>> {
  const r = await crida('sortides_facetes', { p_filtres: normalitzaFiltres(filtres) })
  return r.ok ? { ok: true, data: llegeixFacetes(r.data) } : r
}

/** Tantas páginas como hagan falta para leer TODO (con un tope de seguridad de 200 páginas). */
async function totes<F>(
  pagina: (offset: number) => Promise<ResultatSortides<{ total: number; files: F[] }>>, mida: number,
): Promise<ResultatSortides<F[]>> {
  const out: F[] = []
  for (let p = 0; p < 200; p++) {
    const r = await pagina(p * mida)
    if (!r.ok) return r
    out.push(...r.data.files)
    if (r.data.files.length < mida || out.length >= r.data.total) break
  }
  return { ok: true, data: out }
}

/** Todas las salidas filtradas, en el orden de la tabla (para el Excel). */
export function carregaTotesSortides(filtres: SortidesFiltres, ordre: string | null): Promise<ResultatSortides<SortidaFila[]>> {
  return totes((offset) => carregaLlistatSortides(filtres, ordre, PAGINA_EXPORTACIO, offset), PAGINA_EXPORTACIO)
}

/** Las espigolades del periodo (`espigolades_llistat`, sin más filtros que las fechas). */
export function carregaEspigoladesPeriode(desde: string | null, hasta: string | null): Promise<ResultatSortides<EspigoladaFila[]>> {
  const f: Record<string, string> = {}
  if (desde) f.desde = desde
  if (hasta) f.hasta = hasta
  return totes(async (offset) => {
    const r = await crida('espigolades_llistat', { p_filtres: f, p_limit: PAGINA_EXPORTACIO_ALTRES, p_offset: offset })
    return r.ok ? { ok: true as const, data: llegeixLlistatEspigolades(r.data) } : r
  }, PAGINA_EXPORTACIO_ALTRES)
}

/** El seguimiento de envases del periodo (`envasos_seguiment`, todos los estados). */
export function carregaEnvasosPeriode(desde: string | null, hasta: string | null): Promise<ResultatSortides<EnvasosSeguimentFila[]>> {
  const f: Record<string, string> = {}
  if (desde) f.desde = desde
  if (hasta) f.hasta = hasta
  return totes(async (offset) => {
    const r = await crida('envasos_seguiment', { p_filtres: f, p_limit: PAGINA_EXPORTACIO_ALTRES, p_offset: offset })
    return r.ok ? { ok: true as const, data: llegeixSeguimentEnvasos(r.data) } : r
  }, PAGINA_EXPORTACIO_ALTRES)
}

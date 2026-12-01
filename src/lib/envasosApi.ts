// Envases con retorno (fase 3 del feedback Dani & Sebas, 30-11-2026; `20270623100000`): las
// llamadas a la base. Nunca lanzan: devuelven `{ ok: false, missatge, codi }` y la pantalla lo
// traduce con `clauErrorEnvasos` (lógica pura en `lib/envasos.ts`).

import { supabase } from './supabase'
import type { EnvasosPropietari, EnvasosSeguimentFila, EstatEnvasos } from '../types'
import {
  filtresDeLaFila, llegeixSeguimentEnvasos, teRetorn,
  type FiltresEnvasos, type PaginaEnvasos,
} from './envasos'
import { llegeixFacetesEnvasos, type FacetesEnvasos } from './envasosLlistat'

export type ResultatEnvasos<T> = { ok: true; data: T } | { ok: false; missatge: string; codi: string | null }

/** Lo que devuelven `registrar_retorn_envasos`, `anular_retorn_envasos` y `fixar_envasos_canalitzacio`. */
export interface ResumEnvasos {
  canalizacion_id: string
  lliurats: number | null
  retornats: number
  pendents: number | null
  estat: EstatEnvasos
  envasos_retorn_previst: string | null
  envasos_observacions: string | null
  retorn_id?: string
}

async function crida<T>(funcio: string, args: Record<string, unknown>): Promise<ResultatEnvasos<T>> {
  try {
    const { data, error } = await supabase.rpc(funcio, args)
    if (error) return { ok: false, missatge: error.message || 'c.error', codi: error.code ?? null }
    return { ok: true, data: data as T }
  } catch {
    return { ok: false, missatge: 'c.error', codi: null }
  }
}

/** Los envases de una entrega, tal como los ve quien la mira (la entidad, el productor o el equipo). */
export interface EnvasosCanalitzacio {
  /** La oferta tiene retorno de envases (`retorn_envasos = 'Sí'`). */
  retorn: boolean
  propietari: EnvasosPropietari | null
  /** `caixes_entregades`: nace con las cajas de la asignación; null = sin recuento. */
  lliurats: number | null
  retornats: number
  pendents: number | null
  previst: string | null
  observacions: string | null
}

interface FilaCanal {
  caixes_entregades: number | null
  caixes_retornades: number | null
  envasos_retorn_previst: string | null
  envasos_observacions: string | null
  excedentes: { retorn_envasos: string | null; envasos_propietari: EnvasosPropietari | null } | null
}

/**
 * Los envases de una canalización (la RLS de `canalizaciones` y `excedentes` deja leerla a las
 * partes y al equipo). Null si no se puede leer. Nunca lanza.
 */
export async function carregaEnvasosCanalitzacio(canalizacionId: string): Promise<EnvasosCanalitzacio | null> {
  try {
    // ⚠️ Lista de columnas en UN literal (§7).
    const { data, error } = await supabase.from('canalizaciones')
      .select('caixes_entregades, caixes_retornades, envasos_retorn_previst, envasos_observacions, excedentes(retorn_envasos, envasos_propietari)')
      .eq('id', canalizacionId).maybeSingle()
    if (error || !data) return null
    const c = data as unknown as FilaCanal
    const lliurats = c.caixes_entregades != null ? Number(c.caixes_entregades) : null
    const retornats = c.caixes_retornades != null ? Number(c.caixes_retornades) : 0
    return {
      retorn: teRetorn(c.excedentes?.retorn_envasos),
      propietari: c.excedentes?.envasos_propietari ?? null,
      lliurats,
      retornats,
      pendents: lliurats != null ? Math.max(lliurats - retornats, 0) : null,
      previst: c.envasos_retorn_previst,
      observacions: c.envasos_observacions,
    }
  } catch {
    return null
  }
}

/**
 * Una página del seguimiento (`envasos_seguiment`), en el orden `ordre` (`<col>_<dir>`; null = el
 * de hoy, lo pendiente primero: entonces ni se manda y vale también la firma anterior).
 */
export function carregaSeguimentEnvasos(
  filtres: FiltresEnvasos, limit: number, offset: number, ordre: string | null = null,
): Promise<ResultatEnvasos<PaginaEnvasos>> {
  const args: Record<string, unknown> = { p_filtres: filtres, p_limit: limit, p_offset: offset }
  if (ordre) args.p_ordre = ordre
  return crida<unknown>('envasos_seguiment', args)
    .then((r) => (r.ok ? { ok: true as const, data: llegeixSeguimentEnvasos(r.data) } : r))
}

/** Los contadores por opción del panel de filtros (`envasos_facetes`, 20270627100100). */
export function carregaFacetesEnvasos(filtres: FiltresEnvasos): Promise<ResultatEnvasos<FacetesEnvasos>> {
  return crida<unknown>('envasos_facetes', { p_filtres: filtres })
    .then((r) => (r.ok ? { ok: true as const, data: llegeixFacetesEnvasos(r.data) } : r))
}

/**
 * UNA entrega del seguimiento, por su canalización, en cualquier estado: la de la URL
 * (`?envasos=<id>`) o la que se acaba de tocar, aunque los filtros de la tabla ya no la enseñen.
 * La RPC no filtra por id: se acota por entidad, ofertante y oferta y se busca en lo que vuelve.
 * Null si no está (sin retorno, anulada o sin envases). Nunca lanza.
 */
export async function carregaFilaEnvasos(canalizacionId: string): Promise<EnvasosSeguimentFila | null> {
  try {
    // ⚠️ Lista de columnas en UN literal (§7).
    const { data } = await supabase.from('canalizaciones')
      .select('entidad_id, excedentes(id_excedente, productor_id)')
      .eq('id', canalizacionId).maybeSingle()
    const c = data as unknown as {
      entidad_id: string | null
      excedentes: { id_excedente: string | null; productor_id: string | null } | null
    } | null
    if (!c) return null
    const filtres = filtresDeLaFila({
      entitat_id: c.entidad_id, ofertant_id: c.excedentes?.productor_id ?? null, id_excedente: c.excedentes?.id_excedente ?? null,
    })
    const r = await carregaSeguimentEnvasos(filtres, 500, 0)
    if (!r.ok) return null
    return r.data.files.find((f) => f.canalizacion_id === canalizacionId) ?? null
  } catch {
    return null
  }
}

/** «Registrar retorn» (equipo): `quantitat` ≤ pendientes, fecha ≤ hoy. */
export function registraRetornEnvasos(a: {
  canalitzacio: string
  quantitat: number
  data: string
  nota: string | null
}): Promise<ResultatEnvasos<ResumEnvasos>> {
  return crida('registrar_retorn_envasos', {
    p_canalizacion: a.canalitzacio, p_quantitat: a.quantitat, p_data: a.data, p_nota: a.nota,
  })
}

/** «Anul·la» un retorno (equipo), con motivo. */
export function anulaRetornEnvasos(retorn: string, motiu: string): Promise<ResultatEnvasos<ResumEnvasos>> {
  return crida('anular_retorn_envasos', { p_retorn: retorn, p_motiu: motiu })
}

/** «Corregir envasos» (equipo): un parámetro null no toca su columna; `''` vacía las observaciones. */
export function fixaEnvasosCanalitzacio(a: {
  canalitzacio: string
  envasos: number | null
  previst: string | null
  observacions: string | null
}): Promise<ResultatEnvasos<ResumEnvasos>> {
  return crida('fixar_envasos_canalitzacio', {
    p_canalizacion: a.canalitzacio, p_envasos: a.envasos,
    p_envasos_retorn_previst: a.previst, p_envasos_observacions: a.observacions,
  })
}

/** De quién son los envases de una oferta con retorno (equipo). */
export function fixaPropietariEnvasos(
  excedente: string, propietari: EnvasosPropietari,
): Promise<ResultatEnvasos<{ excedente_id: string; envasos_propietari: EnvasosPropietari }>> {
  return crida('fixar_propietari_envasos', { p_excedente: excedente, p_propietari: propietari })
}

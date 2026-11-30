// Espigolades (fase 4 del feedback Dani & Sebas, 30-11-2026; `20270624100000`): las llamadas a la
// base. Nunca lanzan: devuelven `{ ok: false, missatge, codi }` y la pantalla lo traduce con
// `textErrorEspigolades` (lógica pura en `lib/espigolades.ts`).

import { supabase } from './supabase'
import { textError } from './textError'
import type { EspigoladaDades, EspigoladaFila, EspigoladesFiltres, ProjecteSubvencio } from '../types'
import {
  argsDadesEspigolada, clauErrorEspigolades, filtresDeLEspigolada, llegeixLlistatEspigolades,
  type EntradaEspigolada, type PaginaEspigolades,
} from './espigolades'
import type { FitxaSelector } from './opcionsSelector'

export type ResultatEspigolades<T> = { ok: true; data: T } | { ok: false; missatge: string; codi: string | null }

type Traductor = (clau: string, params?: Record<string, string | number>) => string

/** El texto de un rechazo: el código propio de espigolades o, si no, el común. */
export function textErrorEspigolades(t: Traductor, r: { missatge: string; codi: string | null }): string {
  const clau = clauErrorEspigolades(r.missatge, r.codi)
  return clau ? t(clau) : textError(t, r)
}

async function crida<T>(funcio: string, args: Record<string, unknown>): Promise<ResultatEspigolades<T>> {
  try {
    const { data, error } = await supabase.rpc(funcio, args)
    if (error) return { ok: false, missatge: error.message || 'c.error', codi: error.code ?? null }
    return { ok: true, data: data as T }
  } catch {
    return { ok: false, missatge: 'c.error', codi: null }
  }
}

// ---------------------------------------------------------------------------
// El catálogo de proyectos y subvenciones
// ---------------------------------------------------------------------------

/** Todo el catálogo (activos e inactivos), por código. Lectura directa del equipo (RLS). */
export async function carregaProjectes(): Promise<ResultatEspigolades<ProjecteSubvencio[]>> {
  try {
    // ⚠️ Lista de columnas en UN literal (§7).
    const { data, error } = await supabase.from('projectes_subvencions')
      .select('id, codi, nom, actiu, created_at, creat_per, actualitzat_at, actualitzat_per')
      .order('codi', { ascending: true })
    if (error) return { ok: false, missatge: error.message, codi: error.code ?? null }
    return { ok: true, data: (data as ProjecteSubvencio[] | null) ?? [] }
  } catch {
    return { ok: false, missatge: 'c.error', codi: null }
  }
}

/** El proyecto de cada espigolada que lleva uno (para contar los usos del catálogo). */
export async function carregaUsosProjectes(): Promise<ResultatEspigolades<{ projecte_id: string | null }[]>> {
  try {
    const { data, error } = await supabase.from('espigolada_dades')
      .select('projecte_id')
      .not('projecte_id', 'is', null)
    if (error) return { ok: false, missatge: error.message, codi: error.code ?? null }
    return { ok: true, data: (data as { projecte_id: string | null }[] | null) ?? [] }
  } catch {
    return { ok: false, missatge: 'c.error', codi: null }
  }
}

export interface ProjecteDesat { id: string; codi: string; nom: string; actiu: boolean; nou: boolean }

/** Alta (sin `id`) o edición de un proyecto. `actiu` null = activo en el alta / no se toca al editar. */
export function desaProjecte(a: { id?: string | null; codi: string; nom: string; actiu?: boolean | null }): Promise<ResultatEspigolades<ProjecteDesat>> {
  return crida('desar_projecte_subvencio', {
    p_id: a.id ?? null, p_codi: a.codi.trim(), p_nom: a.nom.trim(), p_actiu: a.actiu ?? null,
  })
}

/** Borra un proyecto; si alguna espigolada lo lleva, la base lo DESACTIVA (`accio`). */
export function esborraProjecte(id: string): Promise<ResultatEspigolades<{ id: string; accio: 'esborrat' | 'desactivat'; usos: number }>> {
  return crida('esborrar_projecte_subvencio', { p_id: id })
}

// ---------------------------------------------------------------------------
// Los datos de una espigolada
// ---------------------------------------------------------------------------

/** Lo guardado de una espigolada (null = aún no tiene nada). Lectura directa del equipo (RLS). */
export async function carregaDadesEspigolada(excedente: string): Promise<ResultatEspigolades<EspigoladaDades | null>> {
  try {
    // ⚠️ Lista de columnas en UN literal (§7).
    const { data, error } = await supabase.from('espigolada_dades')
      .select('excedente_id, projecte_id, entitat_social_id, participants_totals, participants_nous, participants_homes, participants_dones, observacions, actualitzat_at')
      .eq('excedente_id', excedente).maybeSingle()
    if (error) return { ok: false, missatge: error.message, codi: error.code ?? null }
    return { ok: true, data: (data as EspigoladaDades | null) ?? null }
  } catch {
    return { ok: false, missatge: 'c.error', codi: null }
  }
}

/** Guarda el ESTADO COMPLETO del formulario (`desar_dades_espigolada`: un vacío borra su campo). */
export function desaDadesEspigolada(excedente: string, e: EntradaEspigolada): Promise<ResultatEspigolades<EspigoladaDades>> {
  return crida('desar_dades_espigolada', argsDadesEspigolada(excedente, e))
}

/** Las entidades sociales (`tipo_receptor = 'social'`): las únicas que pueden acompañar. */
export async function carregaEntitatsSocials(): Promise<FitxaSelector[]> {
  try {
    // ⚠️ Lista de columnas en UN literal (§7).
    const { data } = await supabase.from('entidades')
      .select('id, nombre, poblacion, nif, razon_social')
      .eq('tipo_receptor', 'social')
      .order('nombre', { ascending: true })
    return ((data ?? []) as { id: string; nombre: string | null; poblacion: string | null; nif: string | null; razon_social: string | null }[])
      .map((e) => ({ id: e.id, nom: e.nombre, poblacio: e.poblacion, nif: e.nif, rao: e.razon_social }))
  } catch {
    return []
  }
}

// ---------------------------------------------------------------------------
// El responsable de la oferta
// ---------------------------------------------------------------------------

/** Fija (o cambia) el miembro del equipo responsable de una oferta. */
export function fixaResponsable(excedente: string, responsable: string): Promise<ResultatEspigolades<{
  excedente_id: string; responsable_id: string; responsable_nom: string | null
}>> {
  return crida('fixar_responsable_oferta', { p_excedente: excedente, p_responsable: responsable })
}

// ---------------------------------------------------------------------------
// El listado
// ---------------------------------------------------------------------------

/** Una página de `espigolades_llistat`. */
export function carregaEspigolades(
  filtres: EspigoladesFiltres, limit: number, offset: number,
): Promise<ResultatEspigolades<PaginaEspigolades>> {
  return crida<unknown>('espigolades_llistat', { p_filtres: filtres, p_limit: limit, p_offset: offset })
    .then((r) => (r.ok ? { ok: true as const, data: llegeixLlistatEspigolades(r.data) } : r))
}

/**
 * UNA espigolada por su oferta, en cualquier estado: la de la URL (`?espigolada=<id>`) o la que se
 * acaba de tocar, aunque los filtros de la tabla ya no la enseñen. La RPC no filtra por id: se
 * acota por productor e identificador y se busca en lo que vuelve. `null` si no es una espigolada
 * (o no se puede leer); `undefined` no se devuelve nunca. Nunca lanza.
 */
export async function carregaFilaEspigolada(excedente: string): Promise<EspigoladaFila | null> {
  try {
    // ⚠️ Lista de columnas en UN literal (§7).
    const { data } = await supabase.from('excedentes')
      .select('id, id_excedente, productor_id, tipus_operacio')
      .eq('id', excedente).maybeSingle()
    const o = data as { id: string; id_excedente: string | null; productor_id: string | null; tipus_operacio: string | null } | null
    if (!o || o.tipus_operacio !== 'espigolada') return null
    const r = await carregaEspigolades(filtresDeLEspigolada(o), 500, 0)
    if (!r.ok) return null
    return r.data.files.find((f) => f.excedente_id === excedente) ?? null
  } catch {
    return null
  }
}

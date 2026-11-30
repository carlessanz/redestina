// La llamada de «Registrar operació realitzada» (proceso 3.7, `registrar_operacio_realitzada()`,
// 20270619100200; y la de varios productos, `registrar_operacio_realitzada_multiple()`, 20270626100000). La lógica pura (validación y argumentos) vive en `operacioRealitzada.ts`.
//
// 🔴 SIN EDGE FUNCTION: la RPC se llama con la sesión del usuario porque `validar_recollida()`
//    exige saber quién valida (con `service_role` la base devuelve 42501). El `E-…` lo genera la
//    base con la fecha de la operación.
//
// Mismo contrato que el resto de clientes de `src/lib`: **nunca lanza**. Devuelve `ok` y, si no,
// el mensaje de la base y el SQLSTATE en `codi`; la pantalla lo traduce con `textError()`.

import { supabase } from './supabase'
import type { ResultatRpc } from './albarans'
import type { ResultatOperacioRealitzada } from '../types'
import { liniaDelError } from './operacioRealitzada'
import type { ArgsOperacio, ArgsOperacioMultiple, RespostaOperacioMultiple } from './operacioRealitzada'

export async function registraOperacioRealitzada(
  args: ArgsOperacio,
): Promise<ResultatRpc<ResultatOperacioRealitzada>> {
  try {
    const { data, error } = await supabase.rpc('registrar_operacio_realitzada', { ...args })
    if (error) return { ok: false, missatge: error.message || 'c.error', codi: error.code ?? null }
    return { ok: true, data: data as ResultatOperacioRealitzada }
  } catch {
    return { ok: false, missatge: 'c.error', codi: null }
  }
}

/** Como `ResultatRpc`, y en el error, la línea (1-based) que falló o `null` si es de lo común. */
export type ResultatOperacioMultiple =
  | { ok: true; data: RespostaOperacioMultiple }
  | { ok: false; missatge: string; codi: string | null; linia: number | null }

/**
 * Varios productos en un acto (fase 6 de diciembre, `registrar_operacio_realitzada_multiple()`,
 * 20270626100000). Todo o nada: si una línea falla, no queda nada y `linia` dice cuál (de
 * `error.details`, `{"linia": n, "producto": "…"}`). Nunca lanza.
 */
export async function registraOperacioRealitzadaMultiple(
  args: ArgsOperacioMultiple,
): Promise<ResultatOperacioMultiple> {
  try {
    const { data, error } = await supabase.rpc('registrar_operacio_realitzada_multiple', { ...args })
    if (error) {
      return {
        ok: false, missatge: error.message || 'c.error', codi: error.code ?? null,
        linia: liniaDelError(error.details, args.p_linies.length),
      }
    }
    return { ok: true, data: data as RespostaOperacioMultiple }
  } catch {
    return { ok: false, missatge: 'c.error', codi: null, linia: null }
  }
}

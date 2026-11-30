// Consultas con una lista larga de ids, partidas en lotes (30-11-2026).
//
// POR QUÉ EXISTE. Un `.in('excedente_id', ids)` viaja en la URL: cada uuid ocupa 39 caracteres
// con su coma codificada, y con ~210 ofertas la petición de «Les meves ofertes» pasaba de 8 KB
// y la pasarela la cortaba (`net::ERR_FAILED`, sin respuesta de PostgREST): la pantalla decía
// «No s'han pogut carregar les teves ofertes». Se vio en el clon, con la ofertante de prueba
// acumulando ofertas de las E2E, pero en producción pasaría igual con una productora grande.
// Partida en lotes de 100 (~4 KB), cada petición cabe; los resultados se juntan y el primer
// error que haya se devuelve como el de una sola consulta.
//
// Puro salvo la función que se le pasa; probado en `tests/lots.test.ts`.

/** Cuántos ids caben, con holgura, en una URL de PostgREST. */
export const MIDA_LOT = 100

/** Parte una lista en trozos de `mida` (sin trozos vacíos). */
export function enLots<T>(xs: readonly T[], mida: number = MIDA_LOT): T[][] {
  const m = Math.max(1, Math.floor(mida))
  const out: T[][] = []
  for (let i = 0; i < xs.length; i += m) out.push(xs.slice(i, i + m))
  return out
}

/** Lo que devuelve una consulta de supabase-js, reducido a lo que aquí importa. */
export interface RespostaLot<T, E> {
  data: T[] | null
  error: E | null
}

/**
 * Lanza `consulta` por cada lote de `ids` en paralelo y junta las filas. Sin ids, no consulta
 * nada. Con algún error, `error` es el primero (y `data`, lo que haya llegado).
 */
export async function perLots<T, E>(
  ids: readonly string[],
  consulta: (lot: string[]) => PromiseLike<RespostaLot<T, E>>,
  mida: number = MIDA_LOT,
): Promise<{ data: T[]; error: E | null }> {
  if (ids.length === 0) return { data: [], error: null }
  const respostes = await Promise.all(enLots(ids, mida).map((lot) => consulta(lot)))
  const data: T[] = []
  let error: E | null = null
  for (const r of respostes) {
    if (r.error && error === null) error = r.error
    if (r.data) data.push(...r.data)
  }
  return { data, error }
}

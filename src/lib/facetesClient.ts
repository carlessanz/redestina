// Facetas «tipo tienda online» calculadas EN EL NAVEGADOR (filtros unificados, 01-12-2026), para
// los listados que ya tienen todas sus filas cargadas (Entitats, Ofertes, Mercat…). Misma
// semántica que la base (`sortides_facetes`, migración 20270625100000):
//
//   · por cada fila se calcula `falla`, lo que no cumple (cada dimensión, cada rango, el buscador);
//   · la fila sale en el resultado si `falla` está vacío, y cuenta en la faceta de la dimensión d
//     si `falla ⊆ {d}`: cada dimensión se cuenta con TODOS los demás filtros menos el suyo, así que
//     marcar una comarca no pone a cero las demás;
//   · dentro de una dimensión las opciones suman (o); entre dimensiones restringen (y);
//   · una fila con varios valores (array) cuenta en cada uno (una vez); `null`, '' o la lista vacía
//     son «sense valor» (`null`);
//   · un rango compara el día `AAAA-MM-DD` (los 10 primeros caracteres), inclusivo por los dos
//     lados; una fila sin fecha no cumple un rango puesto;
//   · el buscador ignora acentos y mayúsculas (`senseAccents`).
//   · lo marcado sale siempre en su faceta (con n = 0 si no le queda ninguna fila), para poder
//     desmarcarlo.
// Una sola pasada: O(filas × dimensiones). Se prueba en `tests/facetesClient.test.ts`.

import { senseAccents } from './cerca'
import { CLAU_CERCA, dimDe, normalitza, rangsDe, valorsDe, type DefinicioFiltres, type FiltresGen } from './filtresDef'

export interface DimClient<T> {
  clau: string
  /** El valor (o los valores) de la fila en esta dimensión. Recibe los filtros (p. ej. el estado depende del rol elegido). */
  valor: (fila: T, f: FiltresGen) => string | readonly (string | null)[] | null | undefined
}

export interface DefClient<T> {
  dims: readonly DimClient<T>[]
  /** La fecha de la fila para cada rango (por la `clau` del rango). */
  rangs?: readonly { clau: string; data: (fila: T) => string | null | undefined }[]
  /** Los textos donde busca el buscador. */
  cerca?: (fila: T) => readonly (string | null | undefined)[]
}

export interface FacetaClient { valor: string | null; n: number }

/** Los valores de una fila en una dimensión, normalizados como los del filtro y sin repetidos. */
function valorsFila(v: string | readonly (string | null)[] | null | undefined, uuid: boolean): (string | null)[] {
  const llista: readonly (string | null | undefined)[] = Array.isArray(v) ? v : [v as string | null | undefined]
  const out: (string | null)[] = []
  for (const x of llista) {
    let n: string | null = typeof x === 'string' ? x.trim() : null
    if (n === '') n = null
    if (n !== null && uuid) n = n.toLowerCase()
    if (!out.includes(n)) out.push(n)
  }
  return out.length > 0 ? out : [null]
}

const RANG = '\u0000rang'
const CERCA = '\u0000cerca'

export function calculaFacetes<T>(
  files: readonly T[], dc: DefClient<T>, def: DefinicioFiltres, f: FiltresGen,
): { files: T[]; facetes: Record<string, FacetaClient[]> } {
  const n = normalitza(def, f)
  // Solo las dimensiones que están en las dos definiciones.
  const dims = dc.dims
    .map((d) => ({ d, def: dimDe(def, d.clau) }))
    .filter((x): x is { d: DimClient<T>; def: NonNullable<typeof x.def> } => x.def !== undefined)
    .map(({ d, def: dd }) => ({
      clau: d.clau,
      valor: d.valor,
      uuid: dd.tipus === 'uuid',
      sel: new Set(valorsDe(def, n, d.clau)),
    }))
  const rangs = (dc.rangs ?? []).flatMap((r) => {
    const rd = rangsDe(def).find((x) => x.clau === r.clau)
    if (!rd) return []
    const desde = (n[rd.desde] as string | undefined) ?? null
    const hasta = (n[rd.hasta] as string | undefined) ?? null
    return desde || hasta ? [{ data: r.data, desde, hasta }] : []
  })
  const q = typeof n[CLAU_CERCA] === 'string' && dc.cerca ? senseAccents(n[CLAU_CERCA] as string) : ''

  const comptes = new Map<string, Map<string | null, number>>(dims.map((d) => [d.clau, new Map()]))
  const out: T[] = []

  for (const fila of files) {
    const falla: string[] = []
    for (const r of rangs) {
      const dia = (r.data(fila) ?? '').slice(0, 10)
      if (!dia || (r.desde && dia < r.desde) || (r.hasta && dia > r.hasta)) { falla.push(RANG); break }
    }
    if (q && !dc.cerca!(fila).some((c) => senseAccents(c ?? '').includes(q))) falla.push(CERCA)
    // Con dos fallas ya no cuenta en ninguna faceta ni sale: se pueden saltar las demás dimensiones.
    const valorsPerDim: (string | null)[][] = []
    for (const d of dims) {
      const vals = valorsFila(d.valor(fila, n), d.uuid)
      valorsPerDim.push(vals)
      if (d.sel.size > 0 && !vals.some((v) => d.sel.has(v))) falla.push(d.clau)
      if (falla.length > 1) break
    }
    if (falla.length > 1) continue
    if (falla.length === 0) out.push(fila)
    dims.forEach((d, i) => {
      if (falla.length === 1 && falla[0] !== d.clau) return
      const m = comptes.get(d.clau)!
      for (const v of valorsPerDim[i]) m.set(v, (m.get(v) ?? 0) + 1)
    })
  }

  const facetes: Record<string, FacetaClient[]> = {}
  for (const d of dims) {
    const m = comptes.get(d.clau)!
    for (const v of d.sel) if (!m.has(v)) m.set(v, 0)
    facetes[d.clau] = [...m.entries()]
      .map(([valor, c]) => ({ valor, n: c }))
      .sort((a, b) => (a.valor === null ? 1 : b.valor === null ? -1 : a.valor.localeCompare(b.valor, 'ca')))
  }
  return { files: out, facetes }
}

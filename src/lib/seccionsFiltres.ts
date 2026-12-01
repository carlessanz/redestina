// De las facetas (del servidor o de `facetesClient`) a las secciones del panel de filtros, y los
// textos de los chips (filtros unificados, 01-12-2026). Puro: generaliza lo que hacía a mano la
// pestaña de salidas de «Entrades i sortides».

import {
  estaSeleccionat, PRESETS_PERIODE, clauPreset, presetDeRang, rangDe, rangPreset, rangsDe, textDiaFiltre, valorsDe,
  type DefinicioFiltres, type FiltresGen, type XipDef,
} from './filtresDef'
import {
  ordenaOpcionsFaceta, type FacetesGen, type OpcioFaceta, type PeriodeFiltre, type SeccioFacetaDef,
} from './facetes'

type T = (clau: string, params?: Record<string, string | number>) => string

export interface TextosSeccions {
  /** El nombre de la dimensión (cabecera de la sección y del chip). */
  etiqueta: (dim: string) => string
  /** El texto de una opción (`etiqueta` es la que mandó la faceta, si la hay). */
  text: (dim: string, valor: string | null, etiqueta?: string | null) => string
  /** Las secciones que se abren desplegadas. */
  obertes?: readonly string[]
}

/**
 * Las secciones del panel, en el orden de la definición. Por dimensión: las opciones de la faceta
 * con su contador y si están marcadas (del estado de AHORA: las facetas pueden llegar con espera),
 * más lo marcado que la faceta aún no trae (con 0). Las cerradas, en el orden de `valors`; las
 * abiertas, por número y nombre, «sense valor» al final. Sin facetas (aún cargando), ninguna; una
 * sección sin opciones no se pinta.
 */
export function seccionsDe(
  def: DefinicioFiltres, facetes: FacetesGen | null | undefined, filtres: FiltresGen, textos: TextosSeccions,
): SeccioFacetaDef[] {
  if (!facetes) return []
  return def.dimensions.map((d): SeccioFacetaDef => {
    const font = facetes[d.clau] ?? []
    const ambKg = font.some((o) => o.kg !== undefined)
    const opcions: OpcioFaceta[] = font.map((o) => ({
      valor: o.valor,
      text: textos.text(d.clau, o.valor, o.etiqueta ?? null),
      n: o.n,
      ...(o.kg !== undefined ? { kg: o.kg } : {}),
      seleccionat: estaSeleccionat(def, filtres, d.clau, o.valor),
    }))
    for (const v of valorsDe(def, filtres, d.clau)) {
      if (!opcions.some((o) => o.valor === v)) {
        opcions.push({ valor: v, text: textos.text(d.clau, v, null), n: 0, ...(ambKg ? { kg: 0 } : {}), seleccionat: true })
      }
    }
    return {
      clau: d.clau,
      etiqueta: textos.etiqueta(d.clau),
      opcions: ordenaOpcionsFaceta(opcions, d.tipus === 'tancada' ? d.valors : undefined),
      oberta: textos.obertes?.includes(d.clau) ?? false,
    }
  }).filter((s) => s.opcions.length > 0)
}

/** «01/01/2026 – 31/12/2026», «des del 01/01/2026» o «fins al 31/12/2026». */
export function textRang(desde: string | null, hasta: string | null, t: T): string {
  if (desde && hasta) return `${textDiaFiltre(desde)} – ${textDiaFiltre(hasta)}`
  if (desde) return t('pf.des_del', { data: textDiaFiltre(desde) })
  return t('pf.fins_al', { data: textDiaFiltre(hasta) })
}

/**
 * El texto de un chip, en dos partes `[qué, valor]` (la hoja «Filtres» del Excel las quiere
 * separadas): «Comarca», «Garraf»; «Data», «01/01/2026 – …»; «Cerca», ««pera»».
 */
export function partsXip(
  x: XipDef, o: { etiqueta: (dim: string) => string; text: (dim: string, valor: string | null) => string; etiquetaRang: (rang: string) => string; t: T },
): [string, string] {
  if (x.tipus === 'rang') return [o.etiquetaRang(x.rang), textRang(x.desde, x.hasta, o.t)]
  if (x.tipus === 'cerca') return [o.t('pf.cerca'), `«${x.text}»`]
  return [o.etiqueta(x.dim), o.text(x.dim, x.valor)]
}

/** El texto del chip en una línea: «Comarca: Garraf»; el buscador, solo ««pera»». */
export function textXipDe(x: XipDef, parts: [string, string]): string {
  return x.tipus === 'cerca' ? parts[1] : `${parts[0]}: ${parts[1]}`
}

/**
 * Un rango del panel listo para `PanellFiltres` (con los periodos rápidos si `rapids`): lee y
 * escribe el rango `rang` de los filtros. Volver a pulsar el rápido activo lo quita.
 */
export function periodeDe(
  def: DefinicioFiltres,
  fm: { filtres: FiltresGen; posaRang: (rang: string, desde: string, hasta: string) => void },
  rang: string,
  o: { t: T; etiqueta?: string; rapids?: boolean; avui?: string },
): PeriodeFiltre {
  const { desde, hasta } = rangDe(def, fm.filtres, rang)
  const avui = o.avui ?? ''
  const actiu = o.rapids && avui ? presetDeRang(desde, hasta, avui) : null
  return {
    clau: rang,
    etiqueta: o.etiqueta ?? o.t('pf.periode'),
    desde,
    hasta,
    onCanvi: (d, h) => fm.posaRang(rang, d, h),
    rapids: o.rapids && avui
      ? PRESETS_PERIODE.map((p) => ({
        clau: p,
        text: o.t(clauPreset(p)),
        actiu: actiu === p,
        onTria: () => {
          if (actiu === p) { fm.posaRang(rang, '', ''); return }
          const r = rangPreset(p, avui)
          fm.posaRang(rang, r.desde, r.hasta)
        },
      }))
      : undefined,
  }
}

/** Los rangos de la definición, en su orden (para pintar un `periodeDe` por rango). */
export function clausRangs(def: DefinicioFiltres): string[] {
  return rangsDe(def).map((r) => r.clau)
}

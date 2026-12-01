// «Envasos pendents de retorn» con el sistema de filtros unificado (01-12-2026): la definición de
// los filtros, la lectura de las facetas, las columnas que ordenan y las del Excel/PDF. Sin React
// ni red (la red, en `lib/envasosApi.ts`; el resto de la lógica de envases, en `lib/envasos.ts`).
//
//   · Filtros (`DEF_FILTRES_ENVASOS`): estat y propietari (listas cerradas), entitat y ofertant
//     (uuid), producte (texto) y el rango de la fecha de recogida. Por defecto, «per retornar»
//     (estat = pendent + parcial), que sale como chip. Lo guardado por la barra vieja
//     (`redestina-filtres:equip-envasos`, un valor por dimensión, `per_retornar` incluido) se migra
//     al leer. En la URL, con su propio prefijo `fe_` (la misma ruta lleva los `f_` de Sortides).
//   · Orden: en el servidor (`envasos_seguiment(…, p_ordre)`). El de hoy —lo pendiente primero—
//     no es ninguna columna: `ORDRE_ENVASOS_PER_DEFECTE` (columna `defecte`) → `p_ordre = null`.
//   · Exportación: las columnas de la tabla y, además, la oferta y las observaciones.
//
// Se prueba en `tests/envasosLlistat.test.ts`.

import type { EnvasosSeguimentFila } from '../types'
import type { DefinicioFiltres } from './filtresDef'
import { clauErrorFiltres } from './filtresDef'
import type { FacetaOpcioGen } from './facetes'
import type { DefExport } from './exportLlistat'
import { aParamServidor, type ColOrdre, type Ordre } from './ordreTaula'
import {
  ESTATS_ENVASOS, PROPIETARIS_ENVASOS, clauErrorEnvasos, clauEstatEnvasos, clauPropietari,
} from './envasos'

type T = (clau: string, params?: Record<string, string | number>) => string

// ---------------------------------------------------------------------------
// Filtros
// ---------------------------------------------------------------------------

export type DimEnvasos = 'estat' | 'propietari' | 'entitat' | 'ofertant' | 'producte'
export const DIMENSIONS_ENVASOS: readonly DimEnvasos[] = ['estat', 'propietari', 'entitat', 'ofertant', 'producte']

/** «Per retornar»: lo que falta por volver (el filtro de por defecto). */
export const ESTATS_PER_RETORNAR = ['pendent', 'parcial'] as const

/** Dónde se recuerdan los filtros: la MISMA clave de la barra vieja (se migra su versión 1). */
export const CLAU_FILTRES_ENVASOS = 'equip-envasos'

export const DEF_FILTRES_ENVASOS: DefinicioFiltres<DimEnvasos> = {
  dimensions: [
    {
      clau: 'estat', tipus: 'tancada', valors: ESTATS_ENVASOS,
      // La barra vieja tenía la opción `per_retornar` (= pendent + parcial).
      v1: { valors: (v) => (v === 'per_retornar' ? ESTATS_PER_RETORNAR : [v]) },
    },
    { clau: 'propietari', tipus: 'tancada', valors: PROPIETARIS_ENVASOS },
    { clau: 'entitat', tipus: 'uuid' },
    { clau: 'ofertant', tipus: 'uuid' },
    { clau: 'producte', tipus: 'oberta' },
  ],
  // El rango por defecto (`periode`: `desde`/`hasta`, en la v1 `desDe`/`finsA`): la fecha de recogida.
  perDefecte: { estat: [...ESTATS_PER_RETORNAR] },
  prefixUrl: 'fe_',
}

/** El nombre de cada dimensión (cabecera de la sección del panel y del chip). */
const CLAU_DIM: Record<DimEnvasos, string> = {
  estat: 'env.f_estat',
  propietari: 'env.f_propietari',
  entitat: 'env.c_entitat',
  ofertant: 'env.c_ofertant',
  producte: 'env.c_producte',
}
export function clauDimEnvasos(dim: string): string {
  return (CLAU_DIM as Record<string, string>)[dim] ?? dim
}

/**
 * El texto de una opción: estado y propietario, traducidos; entidad, ofertante y producto, la
 * etiqueta de la faceta (el nombre) o, si aún no se sabe, el valor. `null` = «Sense valor».
 */
export function textOpcioEnvasos(dim: string, valor: string | null, etiqueta: string | null | undefined, t: T): string {
  if (valor === null) return t('pf.sense_valor')
  if (dim === 'estat') return t(clauEstatEnvasos(valor))
  if (dim === 'propietari') return t(clauPropietari(valor))
  return etiqueta || valor
}

export type FacetesEnvasos = Record<DimEnvasos, FacetaOpcioGen[]>

function llegeixOpcio(v: unknown): FacetaOpcioGen | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  const valor = typeof o.valor === 'string' && o.valor !== '' ? o.valor : o.valor === null ? null : undefined
  if (valor === undefined) return null
  const n = Number(o.n)
  return {
    valor,
    n: Number.isFinite(n) ? n : 0,
    etiqueta: typeof o.etiqueta === 'string' && o.etiqueta !== '' ? o.etiqueta : null,
  }
}

/** Lo que devuelve `envasos_facetes()`, leído con tolerancia (una dimensión que falta, vacía). */
export function llegeixFacetesEnvasos(v: unknown): FacetesEnvasos {
  const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const out = {} as FacetesEnvasos
  for (const d of DIMENSIONS_ENVASOS) {
    const llista = o[d]
    out[d] = Array.isArray(llista)
      ? llista.map(llegeixOpcio).filter((x): x is FacetaOpcioGen => x !== null)
      : []
  }
  return out
}

/** Las etiquetas de unas facetas (`dim:valor` → nombre), para los chips y la hoja «Filtres». */
export function etiquetesFacetesEnvasos(f: FacetesEnvasos): [string, string][] {
  return DIMENSIONS_ENVASOS.flatMap((d) => f[d]
    .filter((o) => o.valor !== null && !!o.etiqueta)
    .map((o): [string, string] => [`${d}:${o.valor}`, o.etiqueta as string]))
}

/** La clave i18n de un error de la página o de las facetas. */
export function clauErrorLlistatEnvasos(missatge: string): string {
  if (/rang_invertit/.test(missatge)) return 'env.err_rang'
  return clauErrorEnvasos(missatge, null) ?? clauErrorFiltres(missatge) ?? 'env.err_carrega'
}

// ---------------------------------------------------------------------------
// Orden
// ---------------------------------------------------------------------------

/**
 * Las columnas que ordenan, las de `p_ordre` de `envasos_seguiment`. El primer clic: texto de la A
 * a la Z; cifras y fecha de recogida, de más a menos; el retorno previsto, lo más próximo primero.
 */
export const COLS_ORDRE_ENVASOS: readonly ColOrdre<EnvasosSeguimentFila>[] = [
  { col: 'producte', tipus: 'text', valor: (f) => f.producto },
  { col: 'ofertant', tipus: 'text', valor: (f) => f.ofertant_nom },
  { col: 'entitat', tipus: 'text', valor: (f) => f.entitat_nom },
  { col: 'data', tipus: 'data', valor: (f) => f.data_recollida },
  { col: 'lliurats', tipus: 'nombre' },
  { col: 'retornats', tipus: 'nombre' },
  { col: 'pendents', tipus: 'nombre' },
  { col: 'previst', tipus: 'data', primer: 'asc', valor: (f) => f.envasos_retorn_previst },
  { col: 'propietari', tipus: 'text' },
  { col: 'estat', tipus: 'text', primer: 'asc' },
]

/** El orden de hoy (lo pendiente primero, por retorno previsto): ninguna columna, `p_ordre = null`. */
export const ORDRE_ENVASOS_PER_DEFECTE: Ordre = { col: 'defecte', dir: 'asc' }

/** El parámetro de la URL del orden (propio: la ruta comparte la URL con Sortides). */
export const PARAM_ORDRE_ENVASOS = 'fe_ordre'

/** `p_ordre` de la RPC: `<col>_<dir>`, o null (el orden de hoy) si la columna no es de la tabla. */
export function ordreServidorEnvasos(o: Ordre): string | null {
  return COLS_ORDRE_ENVASOS.some((c) => c.col === o.col) ? aParamServidor(o) : null
}

const CLAU_COL: Record<string, string> = {
  producte: 'env.c_producte',
  ofertant: 'env.c_ofertant',
  entitat: 'env.c_entitat',
  data: 'env.c_data',
  lliurats: 'env.c_lliurats',
  retornats: 'env.c_retornats',
  pendents: 'env.c_pendents',
  previst: 'env.c_previst',
  propietari: 'env.c_propietari',
  estat: 'env.c_estat',
}
/** La cabecera de una columna que ordena. */
export function clauColEnvasos(col: string): string {
  return CLAU_COL[col] ?? col
}

/** El orden en texto («Pendents (descendent)» u «Ordre per defecte»), para el Excel y el PDF. */
export function textOrdreEnvasos(o: Ordre, t: T): string {
  if (ordreServidorEnvasos(o) === null) return t('ord.per_defecte')
  return t('ord.opcio', { col: t(clauColEnvasos(o.col)), dir: t(o.dir === 'asc' ? 'ord.asc' : 'ord.desc') })
}

// ---------------------------------------------------------------------------
// Columnas que caben (AGENTS.md §2: sin scroll horizontal)
// ---------------------------------------------------------------------------

/** 0: producto, pendientes y estado · 1: + entidad y acciones · 2: + ofertante, fecha y previsto · 3: todas. */
export type NivellColumnesEnvasos = 0 | 1 | 2 | 3

/**
 * El ancho mínimo (px del contenedor de la tabla) de cada nivel, medido en el navegador con las
 * flechas de la cabecera y nombres largos partidos en dos líneas.
 */
export const AMPLE_NIVELL_ENVASOS: readonly [number, number, number] = [440, 800, 1080]

/** Cuántas columnas caben en un ancho (0 = aún sin medir: lo mínimo). */
export function nivellColumnesEnvasos(ample: number): NivellColumnesEnvasos {
  const [a1, a2, a3] = AMPLE_NIVELL_ENVASOS
  if (ample >= a3) return 3
  if (ample >= a2) return 2
  if (ample >= a1) return 1
  return 0
}

/** Las columnas que se pintan en un nivel (para el `colSpan` de la fila vacía). */
export function nombreColumnesEnvasos(nivell: NivellColumnesEnvasos): number {
  return 3 + (nivell >= 1 ? 2 : 0) + (nivell >= 2 ? 3 : 0) + (nivell >= 3 ? 3 : 0)
}

// ---------------------------------------------------------------------------
// Exportación (Excel y PDF de lo filtrado, en el orden de la tabla)
// ---------------------------------------------------------------------------

/** Filas por petición al exportar (el máximo de la RPC) y tope de filas del fichero. */
export const MIDA_EXPORT_ENVASOS = 500
export const TOPE_EXPORT_ENVASOS = 20_000

/** El estado, con «Ha passat la data prevista» si toca. */
export function textEstatEnvasos(f: Pick<EnvasosSeguimentFila, 'estat' | 'endarrerit'>, t: T): string {
  const e = t(clauEstatEnvasos(f.estat))
  return f.endarrerit ? `${e} · ${t('env.endarrerit')}` : e
}

/**
 * Las columnas del fichero: las de la tabla (las del PDF) y, solo en el Excel, la oferta y las
 * observaciones de los envases.
 */
export function defExportEnvasos(t: T): DefExport<EnvasosSeguimentFila> {
  return {
    nom: 'envasos-pendents',
    titol: t('env.tab'),
    columnes: [
      { clau: 'oferta', capcalera: t('env.c_oferta'), valor: (f) => f.id_excedente, ampleExcel: 22 },
      { clau: 'producte', capcalera: t('env.c_producte'), valor: (f) => f.producto, ampleExcel: 20, pdf: { pes: 3 } },
      { clau: 'ofertant', capcalera: t('env.c_ofertant'), valor: (f) => f.ofertant_nom, ampleExcel: 28, pdf: { pes: 4 } },
      { clau: 'entitat', capcalera: t('env.c_entitat'), valor: (f) => f.entitat_nom, ampleExcel: 28, pdf: { pes: 4 } },
      { clau: 'data', capcalera: t('env.c_data'), valor: (f) => f.data_recollida, tipus: 'data', pdf: { pes: 2 } },
      { clau: 'lliurats', capcalera: t('env.c_lliurats'), valor: (f) => f.lliurats, tipus: 'nombre', formatExcel: '0', pdf: { pes: 1.5, alinea: 'dreta' } },
      { clau: 'retornats', capcalera: t('env.c_retornats'), valor: (f) => f.retornats, tipus: 'nombre', formatExcel: '0', pdf: { pes: 1.5, alinea: 'dreta' } },
      { clau: 'pendents', capcalera: t('env.c_pendents'), valor: (f) => f.pendents, tipus: 'nombre', formatExcel: '0', pdf: { pes: 1.5, alinea: 'dreta' } },
      { clau: 'previst', capcalera: t('env.c_previst'), valor: (f) => f.envasos_retorn_previst, tipus: 'data', ampleExcel: 14, pdf: { pes: 2 } },
      { clau: 'propietari', capcalera: t('env.c_propietari'), valor: (f) => t(clauPropietari(f.propietari)), ampleExcel: 16, pdf: { pes: 2 } },
      { clau: 'estat', capcalera: t('env.c_estat'), valor: (f) => textEstatEnvasos(f, t), ampleExcel: 34, pdf: { pes: 3 } },
      { clau: 'observacions', capcalera: t('env.f_observacions'), valor: (f) => f.envasos_observacions, ampleExcel: 40 },
    ],
  }
}

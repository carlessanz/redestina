// «Interaccions i seguiment» (proceso 1.2 del cliente, 25-11-2026): la lógica de la sección del
// equipo `/equip/interaccions`, sin React ni red.
//
// La sección no tiene tabla propia: lee las MISMAS filas de `notes_internes` que registra la ficha
// de cada entidad (pestaña «Gestió interna»), con tres vistas (`?vista=`):
//   · `pendents`: los próximos pasos sin hacer, por fecha de seguimiento (lo vencido primero);
//   · `historial`: todas las interacciones, la más reciente arriba;
//   · `previsions`: las que llevan previsión de producto, por fecha prevista.
//
// FILTROS UNIFICADOS (01-12-2026): los datos los dan `interaccions_filtrades()` (la página, con
// `p_filtres` de listas y `p_ordre`) e `interaccions_facetes()` (los contadores por opción y los de
// las tres pestañas en una sola llamada), de 20270627100300. Aquí vive:
//   · la definición de los filtros (`DEF_INTERACCIONS`), con la migración de lo guardado por la
//     barra de antes: «Municipi o zona» (un valor que era comarca o código INE) se reparte entre
//     `comarca` y `municipi`, y el «Pendent» de antes (vencido o no) pasa a `pendent` + `vencut`;
//   · las columnas que ordenan cada vista y su orden por defecto (el de siempre);
//   · las columnas de la exportación (`defExportInteraccions`), con la marca de uso interno;
//   · las etiquetas de vista, tipo, canal y estado, por clave i18n LITERAL (las ve
//     `tests/cobertura.test.ts`);
//   · la lectura defensiva de lo que devuelven las RPC (los `numeric` pueden llegar como texto).
//
// 🔴 Las notas internas y sus previsiones nunca salen por ningún canal (AGENTS §8). La única
//    excepción es la descarga manual del equipo (Excel/PDF generado en el navegador, con
//    confirmación previa y la marca «ÚS INTERN» en el fichero: `usIntern` de `DefExport`).
//
// Puro: se prueba desde Vitest (`tests/interaccions.test.ts`).

import type { EstatSeguimentFiltre, FilaInteraccio, PaginaInteraccions, VistaInteraccions } from '../types'
import { CANALS_NOTA, TIPUS_NOTA_LLEGITS, esTipusNota } from './notesInternes'
import type { DefinicioFiltres } from './filtresDef'
import type { FacetaOpcioGen, FacetesGen } from './facetes'
import type { ColOrdre, Ordre } from './ordreTaula'
import type { ColExport, DefExport } from './exportLlistat'

type T = (clau: string, params?: Record<string, string | number>) => string

// ---------------------------------------------------------------------------
// Vocabulario
// ---------------------------------------------------------------------------

export const VISTES_INTERACCIONS: readonly VistaInteraccions[] = ['pendents', 'historial', 'previsions']
/** Los valores REALES de `estat_seguiment`, en el orden del panel. */
export const ESTATS_SEGUIMENT_FILTRE: readonly EstatSeguimentFiltre[] = ['pendent', 'vencut', 'fet', 'sense']

/** Las filas de una página de la tabla (las de «Entrades i sortides»). */
export const MIDA_PAGINA_INTERACCIONS = 25

const CLAU_VISTA: Record<VistaInteraccions, string> = {
  pendents: 'ixs.tab_pendents',
  historial: 'ixs.tab_historial',
  previsions: 'ixs.tab_previsions',
}

/** La tabla vacía, sin filtros puestos. */
const CLAU_BUIT: Record<VistaInteraccions, string> = {
  pendents: 'ixs.buit_pendents',
  historial: 'ixs.buit_historial',
  previsions: 'ixs.buit_previsions',
}

/** El tipo, con las claves de la ficha (`ni.tipus_*`), también el heredado `seguiment`. */
const CLAU_TIPUS: Record<(typeof TIPUS_NOTA_LLEGITS)[number], string> = {
  prospeccio: 'ni.tipus_prospeccio',
  captacio: 'ni.tipus_captacio',
  operativa: 'ni.tipus_operativa',
  incidencia: 'ni.tipus_incidencia',
  documentacio: 'ni.tipus_documentacio',
  altres: 'ni.tipus_altres',
  seguiment: 'ni.tipus_seguiment',
}

/** El canal, con las claves de la ficha (`ni.canal_*`). */
const CLAU_CANAL: Record<(typeof CANALS_NOTA)[number], string> = {
  telefon: 'ni.canal_telefon',
  whatsapp: 'ni.canal_whatsapp',
  email: 'ni.canal_email',
  visita: 'ni.canal_visita',
  reunio: 'ni.canal_reunio',
  altres: 'ni.canal_altres',
}

const CLAU_ESTAT: Record<EstatSeguimentFiltre, string> = {
  pendent: 'ixs.estat_pendent',
  vencut: 'ixs.estat_vencut',
  fet: 'ixs.estat_fet',
  sense: 'ixs.estat_sense',
}

/**
 * El color del estado (§2bis, solo tokens). Lo vencido es «lo que te toca»: `aviso`, no rojo
 * (no es un error, es trabajo pendiente). Lo hecho, en `exito`.
 */
const CLASSE_ESTAT: Record<EstatSeguimentFiltre, string> = {
  pendent: 'bg-muted text-muted-foreground',
  vencut: 'bg-aviso-fondo text-aviso',
  fet: 'bg-exito-fondo text-exito',
  sense: 'border border-input bg-background text-muted-foreground',
}

export function esVista(v: unknown): v is VistaInteraccions {
  return typeof v === 'string' && (VISTES_INTERACCIONS as readonly string[]).includes(v)
}
export function esEstatSeguiment(v: unknown): v is EstatSeguimentFiltre {
  return typeof v === 'string' && (ESTATS_SEGUIMENT_FILTRE as readonly string[]).includes(v)
}

export function clauVista(v: VistaInteraccions): string {
  return CLAU_VISTA[v]
}
export function clauBuit(v: VistaInteraccions): string {
  return CLAU_BUIT[v]
}
export function clauTipus(t: string): string {
  return esTipusNota(t) ? CLAU_TIPUS[t] : 'ixs.desconegut'
}
export function clauCanal(c: string): string {
  return (CANALS_NOTA as readonly string[]).includes(c) ? CLAU_CANAL[c as (typeof CANALS_NOTA)[number]] : 'ixs.desconegut'
}
export function clauEstatSeguiment(e: string): string {
  return esEstatSeguiment(e) ? CLAU_ESTAT[e] : 'ixs.desconegut'
}
export function classeEstatSeguiment(e: string): string {
  return esEstatSeguiment(e) ? CLASSE_ESTAT[e] : 'bg-muted text-muted-foreground'
}

/** La vista de la URL (`?vista=`); por defecto, los pendientes. */
export function llegeixVista(v: string | null | undefined): VistaInteraccions {
  return esVista(v) ? v : 'pendents'
}

/** La ficha de la entidad, abierta en «Gestió interna» (donde vive su hilo de interacciones). */
export function rutaFitxaInteraccions(orgId: string): string {
  return `/equip/entitats/${orgId}?pestanya=intern`
}

/** Un valor de la vieja «Municipi o zona»: un municipio (código INE de 5 cifras) o una comarca. */
export function esCodiIne(v: string): boolean {
  return /^\d{5}$/.test(v)
}

// ---------------------------------------------------------------------------
// Los filtros (panel unificado)
// ---------------------------------------------------------------------------

/** Las dimensiones del panel, en su orden (= claves de `interaccions_facetes`). */
export const DIMENSIONS_INTERACCIONS = ['entitat', 'comarca', 'municipi', 'tipus', 'responsable', 'producte', 'estat'] as const
export type DimInteraccions = (typeof DIMENSIONS_INTERACCIONS)[number]

/** La etiqueta de cada dimensión (cabecera de la sección y del chip). */
const CLAU_DIM: Record<DimInteraccions, string> = {
  entitat: 'ixs.f_entitat',
  comarca: 'ixs.f_comarca',
  municipi: 'ixs.f_municipi',
  tipus: 'ixs.f_tipus',
  responsable: 'ixs.f_responsable',
  producte: 'ixs.f_producte',
  estat: 'ixs.f_estat',
}
export function clauDimInteraccions(dim: string): string {
  return (CLAU_DIM as Record<string, string>)[dim] ?? 'ixs.desconegut'
}

/** Los dos rangos de fechas: el de la interacción y el de la disponibilidad prevista. */
export const RANG_DATA = 'periode'
export const RANG_PREVISIO = 'previsio'
const CLAU_RANG: Record<string, string> = { [RANG_DATA]: 'ixs.r_data', [RANG_PREVISIO]: 'ixs.r_prev' }
export function clauRangInteraccions(rang: string): string {
  return CLAU_RANG[rang] ?? 'pf.periode'
}

/**
 * La definición del panel. Se recuerda con la MISMA clave que la barra de antes
 * (`equip-interaccions`): lo guardado en la versión 1 se traduce al entrar.
 *   · `zona` (un solo valor): si es un código INE, va a `municipi`; si no, a `comarca`.
 *   · `estat: 'pendent'` de antes incluía los vencidos: pasa a `pendent` + `vencut`.
 *   · la previsión vivía dentro de `valors` (`prev_desde`/`prev_hasta`).
 * `null` en una lista = «sense valor» (sin comarca, sin responsable, sin producto previsto).
 */
export const DEF_INTERACCIONS: DefinicioFiltres<DimInteraccions> = {
  dimensions: [
    { clau: 'entitat', tipus: 'uuid', ambNull: false },
    { clau: 'comarca', tipus: 'oberta', v1: { clau: 'zona', valors: (v) => (esCodiIne(v) ? [] : [v]) } },
    { clau: 'municipi', tipus: 'oberta', v1: { clau: 'zona', valors: (v) => (esCodiIne(v) ? [v] : []) } },
    { clau: 'tipus', tipus: 'tancada', valors: TIPUS_NOTA_LLEGITS },
    { clau: 'responsable', tipus: 'uuid' },
    { clau: 'producte', tipus: 'oberta' },
    {
      clau: 'estat', tipus: 'tancada', valors: ESTATS_SEGUIMENT_FILTRE,
      v1: { valors: (v) => (v === 'pendent' ? ['pendent', 'vencut'] : [v]) },
    },
  ],
  rangs: [
    { clau: RANG_DATA, desde: 'desde', hasta: 'hasta', v1: { desde: 'desDe', hasta: 'finsA', dins: 'arrel' } },
    { clau: RANG_PREVISIO, desde: 'prev_desde', hasta: 'prev_hasta', v1: { desde: 'prev_desde', hasta: 'prev_hasta', dins: 'valors' } },
  ],
}

/**
 * El texto de una opción del panel (y de su chip). Las cerradas se traducen; las demás usan la
 * etiqueta de la faceta (el nombre de la entidad, del municipio o de la persona) o el valor.
 */
export function textOpcioInteraccions(dim: string, valor: string | null, etiqueta: string | null | undefined, t: T): string {
  if (dim === 'tipus') return t(clauTipus(valor ?? ''))
  if (dim === 'estat') return t(clauEstatSeguiment(valor ?? ''))
  if (valor === null) return t('pf.sense_valor')
  return (etiqueta ?? '').trim() || valor
}

/** La clave del mensaje de un error de la RPC (`22023 <codi>: …`); por defecto, el genérico. */
export function clauErrorInteraccions(missatge: string | null | undefined): string {
  const m = missatge ?? ''
  if (m.includes('rang_invertit')) return 'ixs.err_rang'
  if (/filtre_desconegut|filtre_invalid|tipus_invalid|estat_invalid/.test(m)) return 'pf.err_filtre'
  return 'c.load_error'
}

// ---------------------------------------------------------------------------
// El orden por columna (cambia por vista; = listas blancas de `interaccions_filtrades`)
// ---------------------------------------------------------------------------

const COL_ENTITAT: ColOrdre<FilaInteraccio> = { col: 'entitat', tipus: 'text', valor: (f) => f.organitzacio }
const COL_TIPUS: ColOrdre<FilaInteraccio> = { col: 'tipus', tipus: 'text' }

export const COLS_ORDRE_INTERACCIONS: Record<VistaInteraccions, readonly ColOrdre<FilaInteraccio>[]> = {
  pendents: [
    { col: 'propera_data', tipus: 'data', primer: 'asc' },
    COL_ENTITAT,
    COL_TIPUS,
  ],
  historial: [
    { col: 'data', tipus: 'data' },
    COL_ENTITAT,
    COL_TIPUS,
    { col: 'responsable', tipus: 'text', valor: (f) => f.responsable_nom },
  ],
  previsions: [
    { col: 'previsio_data', tipus: 'data', primer: 'asc' },
    COL_ENTITAT,
    { col: 'producte', tipus: 'text', valor: (f) => f.previsio_producte },
    { col: 'kg', tipus: 'nombre', valor: (f) => f.previsio_kg },
    { col: 'ubicacio', tipus: 'text', valor: (f) => f.previsio_ubicacio_nom },
  ],
}

/**
 * Los anchos (px) del CONTENEDOR de la tabla desde los que se ven sus columnas secundarias
 * (`@sm` = 24rem y `@xl` = 36rem: las esconde el contenedor, no la ventana, porque el panel de
 * filtros abierto se come un ancho que la ventana no ve).
 */
export const AMPLE_SM = 384
export const AMPLE_XL = 576

/** ¿Alguna columna que ORDENA está escondida con este ancho? Entonces sale «Ordena» (desplegable). */
export function ambColumnesOrdreAmagades(vista: VistaInteraccions, ample: number): boolean {
  if (ample <= 0) return false
  return vista === 'pendents' ? ample < AMPLE_SM : ample < AMPLE_XL
}

/** El orden de siempre de cada vista (lo que se ve al entrar; `p_ordre` null daría el mismo). */
export const ORDRE_PER_DEFECTE_INTERACCIONS: Record<VistaInteraccions, Ordre> = {
  pendents: { col: 'propera_data', dir: 'asc' },
  historial: { col: 'data', dir: 'desc' },
  previsions: { col: 'previsio_data', dir: 'asc' },
}

/** El nombre de cada columna ordenable (cabecera, «Ordena» del móvil y hoja «Filtres»). */
const CLAU_COL_ORDRE: Record<string, string> = {
  propera_data: 'ixs.c_data_seguiment',
  data: 'ixs.c_data_interaccio',
  previsio_data: 'ixs.c_disponibilitat',
  entitat: 'ixs.c_entitat',
  tipus: 'ixs.c_tipus',
  responsable: 'ixs.c_responsable',
  producte: 'ixs.c_producte',
  kg: 'ixs.c_quantitat',
  ubicacio: 'ixs.c_ubicacio',
}
export function clauColOrdreInteraccions(col: string): string {
  return CLAU_COL_ORDRE[col] ?? 'ixs.desconegut'
}

// ---------------------------------------------------------------------------
// La exportación (Excel y PDF), con la marca de uso interno
// ---------------------------------------------------------------------------

type ClauColExport =
  | 'propera_data' | 'estat' | 'data' | 'entitat' | 'comarca' | 'municipi' | 'tipus' | 'canal' | 'text' | 'autor'
  | 'responsable' | 'propera_accio' | 'resultat' | 'previsio_producte' | 'previsio_kg' | 'previsio_data' | 'previsio_ubicacio'

function colsExport(t: T): Record<ClauColExport, ColExport<FilaInteraccio>> {
  const previsio = (clau: string) => `${t('ni.previsio')}: ${t(clau)}`
  return {
    propera_data: { clau: 'propera_data', capcalera: t('ixs.c_data_seguiment'), tipus: 'data', valor: (f) => f.propera_data },
    estat: { clau: 'estat', capcalera: t('ixs.f_estat'), valor: (f) => t(clauEstatSeguiment(f.estat_seguiment)), ampleExcel: 16 },
    data: { clau: 'data', capcalera: t('ni.data'), tipus: 'data', valor: (f) => f.data },
    entitat: { clau: 'entitat', capcalera: t('ixs.c_entitat'), valor: (f) => f.organitzacio, ampleExcel: 32 },
    comarca: { clau: 'comarca', capcalera: t('ixs.f_comarca'), valor: (f) => f.comarca, ampleExcel: 20 },
    municipi: { clau: 'municipi', capcalera: t('ixs.f_municipi'), valor: (f) => f.municipi, ampleExcel: 20 },
    tipus: { clau: 'tipus', capcalera: t('ixs.c_tipus'), valor: (f) => t(clauTipus(f.tipus)), ampleExcel: 16 },
    canal: { clau: 'canal', capcalera: t('ni.canal'), valor: (f) => t(clauCanal(f.canal)), ampleExcel: 14 },
    text: { clau: 'text', capcalera: t('ni.text'), valor: (f) => f.text, ampleExcel: 60 },
    autor: { clau: 'autor', capcalera: t('ixs.c_autor'), valor: (f) => f.autor_nom, ampleExcel: 22 },
    responsable: { clau: 'responsable', capcalera: t('ixs.c_responsable'), valor: (f) => f.responsable_nom, ampleExcel: 22 },
    propera_accio: { clau: 'propera_accio', capcalera: t('ni.propera_accio'), valor: (f) => f.propera_accio, ampleExcel: 40 },
    resultat: { clau: 'resultat', capcalera: t('ni.resultat'), valor: (f) => f.resultat, ampleExcel: 40 },
    previsio_producte: { clau: 'previsio_producte', capcalera: previsio('ni.previsio_producte'), valor: (f) => f.previsio_producte, ampleExcel: 20 },
    previsio_kg: { clau: 'previsio_kg', capcalera: previsio('ni.previsio_kg'), tipus: 'kg', valor: (f) => f.previsio_kg, ampleExcel: 16 },
    previsio_data: { clau: 'previsio_data', capcalera: previsio('ni.previsio_data'), tipus: 'data', valor: (f) => f.previsio_data, ampleExcel: 16 },
    previsio_ubicacio: { clau: 'previsio_ubicacio', capcalera: previsio('ni.previsio_ubicacio'), valor: (f) => f.previsio_ubicacio_nom, ampleExcel: 24 },
  }
}

/**
 * Las columnas de cada vista: primero las de su tabla, después el resto de la interacción (nota
 * completa, canal, autor, próximo paso, resultado y previsión). Con peso, también salen en el PDF
 * (A4 apaisado: caben unas ocho).
 */
const COLS_EXPORT_VISTA: Record<VistaInteraccions, readonly (readonly [ClauColExport, number?])[]> = {
  pendents: [
    ['propera_data', 1.1], ['estat', 1], ['entitat', 2], ['tipus', 1.1], ['propera_accio', 3], ['responsable', 1.5],
    ['text', 4], ['data'], ['canal'], ['autor'], ['resultat'],
    ['previsio_producte'], ['previsio_kg'], ['previsio_data'], ['previsio_ubicacio'], ['comarca'], ['municipi'],
  ],
  historial: [
    ['data', 1.1], ['entitat', 2], ['tipus', 1.1], ['canal', 1], ['text', 4], ['responsable', 1.5],
    ['propera_accio', 2.5], ['resultat', 2.5], ['autor'], ['propera_data'], ['estat'],
    ['previsio_producte'], ['previsio_kg'], ['previsio_data'], ['previsio_ubicacio'], ['comarca'], ['municipi'],
  ],
  previsions: [
    ['previsio_data', 1.1], ['entitat', 2], ['previsio_producte', 1.5], ['previsio_kg', 1.1], ['previsio_ubicacio', 1.6],
    ['text', 3.5], ['responsable', 1.5], ['data'], ['tipus'], ['canal'], ['autor'],
    ['propera_accio'], ['propera_data'], ['estat'], ['resultat'], ['comarca'], ['municipi'],
  ],
}

/** La exportación de una vista: lleva notas internas, así que va marcada de uso interno. */
export function defExportInteraccions(vista: VistaInteraccions, t: T): DefExport<FilaInteraccio> {
  const cols = colsExport(t)
  return {
    nom: `interaccions-${vista}`,
    titol: t('ixs.title'),
    usIntern: true,
    columnes: COLS_EXPORT_VISTA[vista].map(([clau, pes]) => {
      const c = cols[clau]
      if (pes === undefined) return c
      const dreta = c.tipus === 'kg' || c.tipus === 'nombre' || c.tipus === 'euro'
      return { ...c, pdf: { pes, ...(dreta ? { alinea: 'dreta' as const } : {}) } }
    }),
  }
}

// ---------------------------------------------------------------------------
// Lectura defensiva de lo que devuelven las RPC
// ---------------------------------------------------------------------------

const textONull = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null)
const numONull = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) ? n : null
}

export function llegeixFilaInteraccio(v: unknown): FilaInteraccio {
  const f = (v ?? {}) as Record<string, unknown>
  return {
    id: String(f.id ?? ''),
    organizacion_id: String(f.organizacion_id ?? ''),
    organitzacio: textONull(f.organitzacio),
    municipi: textONull(f.municipi),
    municipi_ine: textONull(f.municipi_ine),
    comarca: textONull(f.comarca),
    data: String(f.data ?? ''),
    tipus: typeof f.tipus === 'string' ? f.tipus : '',
    canal: typeof f.canal === 'string' ? f.canal : '',
    text: typeof f.text === 'string' ? f.text : '',
    autor_id: textONull(f.autor_id),
    autor_nom: textONull(f.autor_nom),
    responsable_id: textONull(f.responsable_id),
    responsable_nom: textONull(f.responsable_nom),
    propera_accio: textONull(f.propera_accio),
    propera_data: textONull(f.propera_data),
    estat_seguiment: esEstatSeguiment(f.estat_seguiment) ? f.estat_seguiment : 'sense',
    seguiment_fet_at: textONull(f.seguiment_fet_at),
    fet_per_nom: textONull(f.fet_per_nom),
    resultat: textONull(f.resultat),
    previsio_producte: textONull(f.previsio_producte),
    previsio_kg: numONull(f.previsio_kg),
    previsio_data: textONull(f.previsio_data),
    previsio_ubicacio_id: textONull(f.previsio_ubicacio_id),
    previsio_ubicacio_nom: textONull(f.previsio_ubicacio_nom),
    created_at: String(f.created_at ?? ''),
  }
}

export function llegeixPaginaInteraccions(v: unknown): PaginaInteraccions {
  const r = (v ?? {}) as Record<string, unknown>
  const total = Number(r.total)
  return {
    total: Number.isFinite(total) ? total : 0,
    files: Array.isArray(r.files) ? r.files.map(llegeixFilaInteraccio) : [],
  }
}

/** Lo que devuelve `interaccions_facetes()`: las facetas de la vista y los totales de las tres. */
export interface FacetesInteraccions {
  facetes: FacetesGen
  comptes: Record<VistaInteraccions, number>
}

function llegeixOpcioFaceta(v: unknown): FacetaOpcioGen | null {
  if (!v || typeof v !== 'object') return null
  const o = v as Record<string, unknown>
  if (o.valor !== null && typeof o.valor !== 'string') return null
  const n = Number(o.n)
  return {
    valor: o.valor as string | null,
    n: Number.isFinite(n) ? n : 0,
    etiqueta: typeof o.etiqueta === 'string' ? o.etiqueta : null,
  }
}

export function llegeixFacetesInteraccions(v: unknown): FacetesInteraccions {
  const r = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
  const facetes: Record<string, FacetaOpcioGen[]> = {}
  for (const d of DIMENSIONS_INTERACCIONS) {
    const llista = Array.isArray(r[d]) ? (r[d] as unknown[]) : []
    facetes[d] = llista.map(llegeixOpcioFaceta).filter((o): o is FacetaOpcioGen => o !== null)
  }
  const c = (r.comptes && typeof r.comptes === 'object' ? r.comptes : {}) as Record<string, unknown>
  const n = (x: unknown) => { const k = Number(x); return Number.isFinite(k) ? k : 0 }
  return { facetes, comptes: { pendents: n(c.pendents), historial: n(c.historial), previsions: n(c.previsions) } }
}

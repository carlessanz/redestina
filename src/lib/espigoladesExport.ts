// La exportación de la pestaña «Espigolades» de «Entrades i sortides» (filtros unificados,
// 01-12-2026): Excel y PDF de EXACTAMENTE lo que se ve —todas las páginas del resultado filtrado,
// en el orden de la tabla— con el aviso «S'exportaran N files…» antes de pulsar
// (`components/exporta/BotonsExporta`).
//
//   · Una fila por espigolada: fecha, oferta, producto, productor, lugar, kilos (ofrecidos,
//     canalizados y conciliados), proyecto, entidad social, participantes con su desglose,
//     responsable, estado, salidas que cuentan y observaciones. El PDF (A4 apaisado) lleva las
//     principales.
//   · En el Excel, además, la hoja de las SALIDAS (una fila por canalización, con la espigolada a
//     la que pertenece y sus albaranes), entre la de datos y la de «Filtres».
//
// Puro salvo `blobExcelEspigolades()`, que carga `write-excel-file` con `import()` (chunk aparte,
// como `blobExcelLlistat()`). Se prueba en `tests/espigoladesExport.test.ts`.

import type { EspigoladaFila, EspigoladaSortida } from '../types'
import { etiquetaEstatOferta } from './procesOferta'
import { clauEstat, clauModalitat } from './sortides'
import { sortidesVives, textAlbara, textProjecte } from './espigolades'
import { filesExcel, llibreExcel, nomFulla, type ContextExport, type DefExport } from './exportLlistat'

type T = (clau: string, params?: Record<string, string | number>) => string

/** Una salida con la espigolada a la que pertenece (una fila de la hoja de salidas). */
export interface SortidaExport {
  f: EspigoladaFila
  s: EspigoladaSortida
}

const producte = (f: EspigoladaFila): string => [f.producto, f.variedad].filter(Boolean).join(' · ')
const lloc = (f: EspigoladaFila): string => [f.municipi, f.comarca].filter(Boolean).join(' · ')

/** Las columnas de la hoja principal (y, las que llevan `pdf`, del PDF). */
export function defExportEspigolades(t: T): DefExport<EspigoladaFila> {
  return {
    nom: 'espigolades',
    titol: t('esp.exp_titol'),
    columnes: [
      { clau: 'data', capcalera: t('esp.c_data'), tipus: 'data', valor: (f) => f.data, pdf: { pes: 1.1 } },
      { clau: 'oferta', capcalera: t('esp.c_oferta'), valor: (f) => f.id_excedente, ampleExcel: 22 },
      { clau: 'producte', capcalera: t('esp.c_producte'), valor: producte, pdf: { pes: 1.8 } },
      { clau: 'productor', capcalera: t('esp.c_productor'), valor: (f) => f.productor_nom, pdf: { pes: 1.8 } },
      { clau: 'lloc', capcalera: t('esp.c_lloc'), valor: lloc, ampleExcel: 28, pdf: { pes: 1.6 } },
      { clau: 'kg', capcalera: t('esp.x_kg'), tipus: 'kg', valor: (f) => f.kg_total, pdf: { pes: 1, alinea: 'dreta' } },
      { clau: 'kg_canalitzats', capcalera: t('esp.x_kg_canalitzats'), tipus: 'kg', valor: (f) => f.kg_canalitzats, ampleExcel: 14 },
      { clau: 'kg_conciliats', capcalera: t('esp.x_kg_conciliats'), tipus: 'kg', valor: (f) => f.kg_conciliats, ampleExcel: 14 },
      {
        clau: 'projecte', capcalera: t('esp.f_projecte'), ampleExcel: 30, pdf: { pes: 1.5 },
        valor: (f) => (f.projecte_id ? textProjecte({ codi: f.projecte_codi, nom: f.projecte_nom }) : null),
      },
      { clau: 'entitat_social', capcalera: t('esp.exp_entitat_social'), valor: (f) => f.entitat_social_nom, ampleExcel: 28, pdf: { pes: 1.6 } },
      { clau: 'participants', capcalera: t('esp.c_participants'), tipus: 'nombre', valor: (f) => f.participants_totals, pdf: { pes: 1, alinea: 'dreta' } },
      { clau: 'nous', capcalera: t('esp.exp_part_nous'), tipus: 'nombre', valor: (f) => f.participants_nous },
      { clau: 'homes', capcalera: t('esp.exp_part_homes'), tipus: 'nombre', valor: (f) => f.participants_homes },
      { clau: 'dones', capcalera: t('esp.exp_part_dones'), tipus: 'nombre', valor: (f) => f.participants_dones },
      { clau: 'responsable', capcalera: t('esp.c_responsable'), valor: (f) => f.responsable_nom, pdf: { pes: 1.3 } },
      { clau: 'estat', capcalera: t('esp.c_estat'), valor: (f) => t(etiquetaEstatOferta(f.estado).key), ampleExcel: 16, pdf: { pes: 1.2 } },
      { clau: 'sortides', capcalera: t('esp.c_sortides'), tipus: 'nombre', valor: (f) => sortidesVives(f.sortides).length },
      { clau: 'observacions', capcalera: t('esp.f_observacions'), valor: (f) => f.observacions, ampleExcel: 40 },
    ],
  }
}

/** Las columnas de la hoja de salidas (solo Excel). */
export function defExportSortidesEspigolades(t: T): DefExport<SortidaExport> {
  const albara = (a: EspigoladaSortida['albara_ent']) => (a ? textAlbara(a, (tipus) => t('esp.albara_esborrany', { tipus })) : null)
  return {
    nom: 'espigolades-sortides',
    titol: t('esp.exp_full_sortides'),
    columnes: [
      { clau: 'data_espigolada', capcalera: t('esp.r_data'), tipus: 'data', valor: (x) => x.f.data, ampleExcel: 14 },
      { clau: 'oferta', capcalera: t('esp.c_oferta'), valor: (x) => x.f.id_excedente, ampleExcel: 22 },
      { clau: 'producte', capcalera: t('esp.c_producte'), valor: (x) => producte(x.f), ampleExcel: 24 },
      { clau: 'entitat', capcalera: t('esp.exp_s_entitat'), valor: (x) => x.s.entitat_nom, ampleExcel: 30 },
      { clau: 'data', capcalera: t('esp.exp_s_data'), tipus: 'data', valor: (x) => x.s.data, ampleExcel: 14 },
      { clau: 'kg', capcalera: t('esp.c_kg'), tipus: 'kg', valor: (x) => x.s.kg, ampleExcel: 12 },
      { clau: 'kg_recollits', capcalera: t('esp.exp_s_kg_recollits'), tipus: 'kg', valor: (x) => x.s.kg_recollits, ampleExcel: 14 },
      { clau: 'modalitat', capcalera: t('esp.exp_s_modalitat'), valor: (x) => t(clauModalitat(x.s.modalitat)), ampleExcel: 16 },
      { clau: 'estat', capcalera: t('esp.c_estat'), valor: (x) => t(clauEstat(x.s.estat)), ampleExcel: 16 },
      { clau: 'albara_ent', capcalera: t('esp.exp_s_albara_ent'), valor: (x) => albara(x.s.albara_ent), ampleExcel: 20 },
      { clau: 'albara_rec', capcalera: t('esp.exp_s_albara_rec'), valor: (x) => albara(x.s.albara_rec), ampleExcel: 20 },
    ],
  }
}

/** Las salidas de las espigolades, en el orden de las espigolades (anuladas incluidas: se ven en la tabla). */
export function sortidesExport(files: readonly EspigoladaFila[]): SortidaExport[] {
  return files.flatMap((f) => f.sortides.map((s) => ({ f, s })))
}

/**
 * El libro: hoja de espigolades, hoja de salidas y hoja «Filtres» (la de `llibreExcel`, con el
 * número de ESPIGOLADES exportadas: es lo que dice el aviso).
 */
export function llibreEspigolades(
  def: DefExport<EspigoladaFila>, defSortides: DefExport<SortidaExport>, files: readonly EspigoladaFila[], ctx: ContextExport,
) {
  const [dades, filtres] = llibreExcel(def, files, ctx)
  const noms = new Set([dades.sheet.toLowerCase(), filtres.sheet.toLowerCase()])
  let nomSortides = nomFulla(defSortides.titol, 'Sortides')
  if (noms.has(nomSortides.toLowerCase())) nomSortides = nomFulla(`${nomSortides} (2)`)
  const sortides = {
    sheet: nomSortides,
    data: filesExcel(defSortides, sortidesExport(files), ctx),
    columns: defSortides.columnes.map((c) => ({ width: c.ampleExcel ?? 16 })),
    stickyRowsCount: 1,
  }
  return [dades, sortides, filtres]
}

/** El Excel, listo para descargar. Lanza si la librería no carga (el botón lo traduce). */
export async function blobExcelEspigolades(
  def: DefExport<EspigoladaFila>, defSortides: DefExport<SortidaExport>, files: readonly EspigoladaFila[], ctx: ContextExport,
): Promise<Blob> {
  const { default: writeXlsxFile } = await import('write-excel-file/browser')
  type Fulles = Parameters<typeof writeXlsxFile>[0]
  return await writeXlsxFile(llibreEspigolades(def, defSortides, files, ctx) as unknown as Fulles).toBlob()
}

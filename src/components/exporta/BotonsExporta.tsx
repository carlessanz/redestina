// Los dos botones de exportar un listado (Excel y PDF) con el aviso, SIEMPRE a la vista, de
// cuántas filas saldrán: «S'exportaran N files amb els filtres actuals» (01-12-2026).
//
// POR QUÉ EL AVISO ANTES DE PULSAR. Lo que se exporta es exactamente lo que se ve —todas las
// páginas del resultado filtrado, en el orden de la tabla—, y lo que pidió la Fundació es no
// llevarse sorpresas: que un filtro olvidado no deje fuera media lista sin que nadie lo note.
//
// El componente no sabe nada del listado: la pantalla le da el total filtrado (`n`) y dos
// funciones que generan y descargan el fichero y devuelven cuántas filas han salido
// (con `carregaTot`, `blobExcelLlistat`/`blobPdfLlistat`, `nomFitxer` y `descarregarBlob`).
// Aquí viven los toasts, el bloqueo mientras se exporta, el tope del PDF y la confirmación
// de uso interno (Interaccions: lleva notas internas, AGENTS.md §8).

import { useState } from 'react'
import { FileSpreadsheet, FileText } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useConfirma } from '@/components/DialegConfirma'
import { useT } from '@/lib/i18n'
import { cn } from '@/lib/utils'
import { ErrorMassaFilesPdf, MAX_FILES_PDF } from '@/lib/pdfLlistat'

export interface BotonsExportaProps {
  /** Filas que saldrían (el total FILTRADO, no la página). `null` = aún cargando. */
  n: number | null
  /** Hay algún filtro activo (cambia el texto del aviso). */
  ambFiltres: boolean
  /** Genera y descarga el Excel; devuelve las filas exportadas. Si lanza, toast de error. */
  onExcel: () => Promise<number>
  /** Genera y descarga el PDF; devuelve las filas exportadas. `ErrorMassaFilesPdf` → `expl.massa_pdf`. */
  onPdf: () => Promise<number>
  /** Lleva notas internas: confirmación previa antes de exportar. */
  usIntern?: boolean
  /** Por defecto `exp-excel` (Sortides pasa `es-exporta`; Entitats, `el-exporta`). */
  testidExcel?: string
  /** Por defecto `exp-pdf`. */
  testidPdf?: string
  className?: string
}

type Format = 'excel' | 'pdf'

export default function BotonsExporta({
  n, ambFiltres, onExcel, onPdf, usIntern = false, testidExcel = 'exp-excel', testidPdf = 'exp-pdf', className,
}: BotonsExportaProps) {
  const { t } = useT()
  const { confirma, dialeg } = useConfirma()
  const [exportant, setExportant] = useState<Format | null>(null)

  const buit = n === 0
  const desactivat = n === null || buit || exportant !== null

  const avis = n === null
    ? null
    : buit
      ? t('expl.avis_buit')
      : t(ambFiltres ? 'expl.avis_filtrat' : 'expl.avis_tot', { n })

  async function exporta(format: Format) {
    if (exportant !== null) return
    if (format === 'pdf' && n !== null && n > MAX_FILES_PDF) {
      toast.error(t('expl.massa_pdf', { max: MAX_FILES_PDF, n }))
      return
    }
    if (usIntern) {
      const ok = await confirma({
        titol: t('expl.intern_titol'), descripcio: t('expl.intern_desc'), confirmar: t('expl.intern_ok'),
      })
      if (!ok) return
    }
    setExportant(format)
    const id = toast.loading(t('expl.preparant'))
    try {
      const fet = await (format === 'excel' ? onExcel() : onPdf())
      if (fet === 0) toast.info(t('expl.avis_buit'), { id })
      else toast.success(t('expl.ok', { n: fet }), { id })
    } catch (e) {
      if (e instanceof ErrorMassaFilesPdf) toast.error(t('expl.massa_pdf', { max: e.max, n: e.n }), { id })
      else toast.error(t('expl.err'), { id })
    } finally {
      setExportant(null)
    }
  }

  return (
    <div className={cn('flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1', className)}>
      <div className="flex shrink-0 items-center gap-2">
        <Button
          variant="outline"
          className="h-11 shrink-0 whitespace-nowrap md:h-8"
          onClick={() => void exporta('excel')}
          disabled={desactivat}
          aria-label={t('expl.a_excel')}
          title={t('expl.a_excel')}
          aria-busy={exportant === 'excel'}
          data-testid={testidExcel}
        >
          <FileSpreadsheet aria-hidden />
          {t('expl.excel')}
        </Button>
        <Button
          variant="outline"
          className="h-11 shrink-0 whitespace-nowrap md:h-8"
          onClick={() => void exporta('pdf')}
          disabled={desactivat}
          aria-label={t('expl.a_pdf')}
          title={t('expl.a_pdf')}
          aria-busy={exportant === 'pdf'}
          data-testid={testidPdf}
        >
          <FileText aria-hidden />
          {t('expl.pdf')}
        </Button>
      </div>
      <p
        className="min-w-0 text-xs text-muted-foreground"
        data-testid="exp-avis"
        aria-live="polite"
      >
        {avis}
      </p>
      {dialeg}
    </div>
  )
}

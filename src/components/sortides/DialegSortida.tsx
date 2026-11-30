// La ficha de una salida en «Entrades i sortides» (punto 6.7): el diálogo con `FitxaOperacio`
// —la misma ficha que ven las partes, que al equipo le llega por `operacio_detall`— y el enlace a
// la oferta.
//
// 30-11-2026 (reunión con la Fundació): a la derecha (≥lg; en móvil, debajo), los albaranes de
// la operación con «Veure», «Descarrega», «Comparteix» y «Edita» (`AlbaransRecollida`, el mismo
// bloque que el diálogo de la recogida), en vez de dos enlaces sueltos a la ficha de cada uno. En
// una venta o maquila sin albarán, sus documentos propios (`DocumentsCanalitzacio`), igual que
// `DialegRegistraRecollida`.
//
// El enlace a la oferta va AQUÍ y no dentro de `FitxaOperacio`: la ficha la comparten el
// receptor y el productor, que no tienen esa ruta. Sale de la fila de la tabla; si el diálogo se
// abre desde un enlace compartido (`?canalitzacio=<id>`) y la salida no está en la página que se
// ve, se lee aparte: la oferta de la canalización, su modalidad y si tiene albarán de salida.

import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { Package } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useT } from '../../lib/i18n'
import { esVendaOMaquila } from '../../lib/albaransRecollida'
import type { SortidaFila } from '../../types'
import FitxaOperacio from '../FitxaOperacio'
import DocumentsCanalitzacio from '../DocumentsCanalitzacio'
import AlbaransRecollida from '../equip/AlbaransRecollida'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'

/** Lo que el diálogo necesita de la salida, además de la ficha. */
interface DadesSortida {
  excedenteId: string | null
  /** La modalidad REAL (`valorizacion`): una venta o maquila sin salida no tiene albarán. */
  modalitat: string | null
  /** Tiene ENT u OPE vivo. */
  teSortida: boolean
}

interface Props {
  /** La canalización abierta (de la URL), o null. */
  canalizacionId: string | null
  /** Su fila, si está en la página que se ve. */
  fila: SortidaFila | undefined
  onTanca: () => void
  /** La ficha ha cambiado algo (p. ej. un registro de recogida): la tabla se relee. */
  onCanvi: () => void
}

/** Lo que hace falta de una salida que no está en la página (nunca lanza: sin datos, lo mínimo). */
async function carregaDades(id: string): Promise<DadesSortida> {
  try {
    // ⚠️ Cada lista de columnas, en UN literal (§7).
    const [canal, albs] = await Promise.all([
      supabase.from('canalizaciones').select('excedente_id, valorizacion').eq('id', id).maybeSingle(),
      supabase.from('albaranes').select('id, tipo')
        .eq('canalizacion_id', id)
        .not('estado', 'in', '(anulado,rectificado)'),
    ])
    const c = canal.data as { excedente_id: string | null; valorizacion: string | null } | null
    const files = (albs.data ?? []) as { id: string; tipo: string }[]
    return {
      excedenteId: c?.excedente_id ?? null,
      modalitat: c?.valorizacion ?? null,
      teSortida: files.some((a) => a.tipo === 'ENT' || a.tipo === 'OPE'),
    }
  } catch {
    return { excedenteId: null, modalitat: null, teSortida: false }
  }
}

export default function DialegSortida({ canalizacionId, fila, onTanca, onCanvi }: Props) {
  const { t } = useT()
  // Lo leído aparte, por la canalización a la que pertenece.
  const [llegits, setLlegits] = useState<{ id: string; d: DadesSortida } | null>(null)
  // Sube cuando la ficha cambia algo (p. ej. valida la recogida): los albaranes se releen.
  const [versio, setVersio] = useState(0)
  useEffect(() => {
    if (!canalizacionId || fila) return
    let viu = true
    void carregaDades(canalizacionId).then((d) => { if (viu) setLlegits({ id: canalizacionId, d }) })
    return () => { viu = false }
  }, [canalizacionId, fila, versio])

  const dades: DadesSortida | null = fila
    ? { excedenteId: fila.excedente_id, modalitat: fila.modalitat, teSortida: fila.albara_ent != null }
    : llegits && llegits.id === canalizacionId ? llegits.d : null
  // Venta o maquila sin albarán de salida (fase 3 de los puntos 4-6): sus documentos propios.
  const senseAlbara = dades != null && esVendaOMaquila(dades.modalitat) && !dades.teSortida

  const canvi = () => { setVersio((v) => v + 1); onCanvi() }

  return (
    <Dialog open={canalizacionId !== null} onOpenChange={(v) => { if (!v) onTanca() }}>
      {canalizacionId && (
        <DialogContent className="max-h-[85dvh] overflow-y-auto" data-testid="es-dialeg">
          <DialogHeader><DialogTitle>{t('op.title')}</DialogTitle></DialogHeader>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="min-w-0 space-y-3">
              <FitxaOperacio key={canalizacionId} canalizacionId={canalizacionId} onCanvi={canvi} />
              {dades?.excedenteId && (
                <div className="flex flex-wrap gap-2 border-t pt-3" data-testid="es-enllacos">
                  <Button asChild variant="outline" className="h-auto min-h-11 whitespace-normal md:min-h-8">
                    <Link to={`/equip/ofertes/${dades.excedenteId}`}>
                      <Package className="size-4" aria-hidden /> {t('sort.obre_oferta')}
                    </Link>
                  </Button>
                </div>
              )}
            </div>
            <section className="min-w-0 space-y-2" data-testid="es-albarans">
              <h3 className="text-sm font-semibold">{t(senseAlbara ? 'dcan.title' : 'arec.title')}</h3>
              {dades === null ? (
                <p className="text-sm text-muted-foreground">{t('c.loading')}</p>
              ) : senseAlbara ? (
                <DocumentsCanalitzacio canalitzacio={canalizacionId} idPrefix={`es-doc-${canalizacionId}`} />
              ) : (
                <AlbaransRecollida canalitzacio={canalizacionId} excedentId={dades.excedenteId} versio={versio} />
              )}
            </section>
          </div>
        </DialogContent>
      )}
    </Dialog>
  )
}

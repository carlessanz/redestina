// El responsable de una oferta (fase 4 de diciembre, 30-11-2026; `excedentes.responsable_id`):
// quién del equipo la lleva. Lo rellena un trigger (quien la valida o la da de alta si es del
// equipo) y el equipo lo cambia aquí (`fixar_responsable_oferta`). Lo usan el detalle de la oferta
// y la ficha de la espigolada.
//
// En reposo, una línea «Responsable: Nom» con «Canvia»; al pulsarlo, el desplegable de las cuentas
// del equipo activas (`useMembresEquip`) y «Desa», en el mismo sitio (sin un diálogo encima de
// otro diálogo, que en un móvil cuesta de cerrar).

import { useState } from 'react'
import { Loader2, UserCog } from 'lucide-react'
import { toast } from 'sonner'
import { useT } from '../../lib/i18n'
import { fixaResponsable, textErrorEspigolades } from '../../lib/espigoladesApi'
import { useMembresEquip } from '../../hooks/useMembresEquip'
import Desplegable from '../Desplegable'
import { Button } from '@/components/ui/button'

interface Props {
  excedenteId: string
  responsableId: string | null | undefined
  /** El nombre que ya trae la fila (si la cuenta ya no está en la lista del equipo). */
  responsableNom?: string | null
  /** Tras guardar: el nuevo responsable. */
  onCanviat: (id: string) => void
  /** Prefijo de los `id` y `data-testid`. */
  id?: string
}

export default function CanviResponsable({ excedenteId, responsableId, responsableNom, onCanviat, id = 'resp' }: Props) {
  const { t } = useT()
  const { membres, nomDe } = useMembresEquip()
  const [editant, setEditant] = useState(false)
  const [triat, setTriat] = useState('')
  const [ocupat, setOcupat] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const nom = (responsableId ? nomDe.get(responsableId) : null) ?? responsableNom ?? null

  function obre() {
    setTriat(responsableId ?? '')
    setError(null)
    setEditant(true)
  }

  async function desa() {
    if (!triat) { setError(t('esp.err_cal_responsable')); return }
    if (triat === responsableId) { setEditant(false); return }
    setOcupat(true)
    setError(null)
    const r = await fixaResponsable(excedenteId, triat)
    setOcupat(false)
    if (!r.ok) { setError(textErrorEspigolades(t, r)); return }
    toast.success(t('esp.ok_responsable', { nom: r.data.responsable_nom ?? nomDe.get(triat) ?? '' }))
    setEditant(false)
    onCanviat(triat)
  }

  if (!editant) {
    return (
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm" data-testid={`${id}-responsable`}
        data-responsable={responsableId ?? ''}>
        <span className="text-muted-foreground">{t('esp.responsable')}:</span>
        <span className="font-medium wrap-anywhere" data-testid={`${id}-responsable-nom`}>{nom ?? t('esp.sense_responsable')}</span>
        <Button variant="outline" size="sm" className="h-11 whitespace-normal md:h-8" onClick={obre}
          data-testid={`${id}-canvia-responsable`}>
          <UserCog className="size-4" aria-hidden /> {t('esp.canvia_responsable')}
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-2 rounded-lg border p-3" data-testid={`${id}-form-responsable`}>
      <label htmlFor={`${id}-responsable-tria`} className="text-sm font-medium">{t('esp.responsable')}</label>
      <Desplegable id={`${id}-responsable-tria`} value={triat} onChange={setTriat}
        placeholder={t('esp.tria_responsable')} data-testid={`${id}-responsable-tria`}
        opcions={membres.map((m) => ({ valor: m.id, text: m.nom }))} />
      {error && <p role="alert" className="text-sm text-error">{error}</p>}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="outline" className="h-11 md:h-8" onClick={() => setEditant(false)} disabled={ocupat}>
          {t('c.cancel')}
        </Button>
        <Button className="h-11 whitespace-normal md:h-8" onClick={() => void desa()} disabled={ocupat}
          data-testid={`${id}-responsable-desa`}>
          {ocupat && <Loader2 className="animate-spin" />}{t('esp.desa_responsable')}
        </Button>
      </div>
    </div>
  )
}

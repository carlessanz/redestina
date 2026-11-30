// «Nou projecte» y «Edita el projecte» (fase 4 de diciembre, 30-11-2026): el alta y la edición de
// un proyecto o subvención del catálogo (`desar_projecte_subvencio`). Código (único sin distinguir
// mayúsculas, ≤40) y nombre (≤200); al editar, también si está activo.

import { useEffect, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useT } from '../../lib/i18n'
import { codiRepetit, MAX_CODI_PROJECTE, MAX_NOM_PROJECTE, validaProjecte } from '../../lib/espigolades'
import { desaProjecte, textErrorEspigolades } from '../../lib/espigoladesApi'
import type { ProjecteSubvencio } from '../../types'
import { FilaCasella } from '../Casella'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'

interface Props {
  obert: boolean
  onObert: (v: boolean) => void
  /** El proyecto que se edita, o null (alta). */
  projecte: ProjecteSubvencio | null
  /** Todo el catálogo: avisa de un código repetido antes de llamar. */
  projectes: readonly ProjecteSubvencio[]
  onDesat: () => void
}

export default function DialegProjecte({ obert, onObert, projecte, projectes, onDesat }: Props) {
  const { t } = useT()
  const [codi, setCodi] = useState('')
  const [nom, setNom] = useState('')
  const [actiu, setActiu] = useState(true)
  const [intentat, setIntentat] = useState(false)
  const [ocupat, setOcupat] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Al abrirse, lo del proyecto (o vacío).
  useEffect(() => {
    if (!obert) return
    setCodi(projecte?.codi ?? '')
    setNom(projecte?.nom ?? '')
    setActiu(projecte?.actiu ?? true)
    setIntentat(false)
    setError(null)
  }, [obert, projecte])

  const problema = validaProjecte({ codi, nom })
    ?? (codiRepetit(codi, projectes, projecte?.id) ? 'esp.err_codi_duplicat' : null)

  async function desa() {
    setIntentat(true)
    setError(null)
    if (problema) return
    setOcupat(true)
    const r = await desaProjecte({ id: projecte?.id ?? null, codi, nom, actiu: projecte ? actiu : null })
    setOcupat(false)
    if (!r.ok) { setError(textErrorEspigolades(t, r)); return }
    toast.success(t(r.data.nou ? 'esp.ok_projecte_creat' : 'esp.ok_projecte_desat', { p: r.data.codi }))
    onObert(false)
    onDesat()
  }

  return (
    <Dialog open={obert} onOpenChange={(v) => { if (!ocupat) onObert(v) }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto" data-testid="proj-dialeg">
        <DialogHeader>
          <DialogTitle>{t(projecte ? 'esp.proj_edita_t' : 'esp.proj_nou_t')}</DialogTitle>
          <DialogDescription>{t('esp.proj_d')}</DialogDescription>
        </DialogHeader>
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void desa() }}>
          <div className="space-y-1.5">
            <Label htmlFor="proj-codi">{t('esp.proj_f_codi')}</Label>
            <Input id="proj-codi" value={codi} maxLength={MAX_CODI_PROJECTE} autoFocus
              aria-invalid={intentat && (problema === 'esp.err_cal_codi' || problema === 'esp.err_codi_llarg' || problema === 'esp.err_codi_duplicat') || undefined}
              onChange={(e) => setCodi(e.target.value)} />
            <p className="text-xs text-muted-foreground">{t('esp.proj_codi_hint')}</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="proj-nom">{t('esp.proj_f_nom')}</Label>
            <Input id="proj-nom" value={nom} maxLength={MAX_NOM_PROJECTE}
              aria-invalid={intentat && (problema === 'esp.err_cal_nom' || problema === 'esp.err_nom_llarg') || undefined}
              onChange={(e) => setNom(e.target.value)} />
          </div>
          {projecte && (
            <FilaCasella checked={actiu} onChange={setActiu}>
              <span className="text-sm">{t('esp.proj_f_actiu')}</span>
              <span className="block text-xs text-muted-foreground">{t('esp.proj_actiu_hint')}</span>
            </FilaCasella>
          )}
          {intentat && problema && <p role="alert" className="text-sm text-error">{t(problema)}</p>}
          {error && <p role="alert" className="text-sm text-error">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" className="h-11 md:h-8" onClick={() => onObert(false)} disabled={ocupat}>
              {t('c.cancel')}
            </Button>
            <Button type="submit" className="h-11 whitespace-normal md:h-8" disabled={ocupat} data-testid="proj-desa">
              {ocupat && <Loader2 className="animate-spin" />}{t(projecte ? 'esp.proj_desa' : 'esp.proj_crea')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

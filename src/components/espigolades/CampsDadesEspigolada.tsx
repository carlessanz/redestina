// Los campos de los datos de una espigolada (fase 4 de diciembre, 30-11-2026): proyecto o
// subvención, entidad social que acompaña, participantes (totales, nuevos, hombres y mujeres) y
// observaciones. Controlados: el estado lo lleva quien los monta —el bloque «Dades de
// l'espigolada» del alta y la edición de la oferta, y la ficha de la espigolada—, que es quien
// guarda con `desar_dades_espigolada`.
//
// Los participantes pueden quedar vacíos: se completan DESPUÉS de la actividad, desde la ficha.

import { useT } from '../../lib/i18n'
import { opcionsProjecte, MAX_OBSERVACIONS_ESPIGOLADA, type EntradaEspigolada, type ErrorEspigolada } from '../../lib/espigolades'
import type { OpcioSelector } from '../../lib/opcionsSelector'
import type { ProjecteSubvencio } from '../../types'
import Desplegable from '../Desplegable'
import SelectorEntitat from '../SelectorEntitat'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

interface Props {
  /** Prefijo de los `id` (dos formularios en la misma página no chocan). */
  id: string
  valor: EntradaEspigolada
  onChange: (e: EntradaEspigolada) => void
  projectes: readonly ProjecteSubvencio[]
  opcionsEntitat: readonly OpcioSelector[]
  /** El proyecto que ya llevaba (si está desactivado, sigue en la lista). */
  projecteActual?: string | null
  /** El problema a marcar (solo tras intentar guardar). */
  problema?: ErrorEspigolada | null
  disabled?: boolean
}

const CAMPS_PARTICIPANTS = ['totals', 'nous', 'homes', 'dones'] as const

/** Qué campos marca cada problema. */
function marcats(p: ErrorEspigolada | null | undefined): Set<string> {
  switch (p) {
    case 'esp.err_participants': return new Set(CAMPS_PARTICIPANTS)
    case 'esp.err_sense_total': return new Set(['totals'])
    case 'esp.err_nous': return new Set(['nous', 'totals'])
    case 'esp.err_homes_dones': return new Set(['homes', 'dones', 'totals'])
    case 'esp.err_obs_llargues': return new Set(['observacions'])
    default: return new Set()
  }
}

const ETIQUETA_PARTICIPANT: Record<typeof CAMPS_PARTICIPANTS[number], string> = {
  totals: 'esp.f_totals',
  nous: 'esp.f_nous',
  homes: 'esp.f_homes',
  dones: 'esp.f_dones',
}

export default function CampsDadesEspigolada({
  id, valor, onChange, projectes, opcionsEntitat, projecteActual, problema, disabled,
}: Props) {
  const { t } = useT()
  const mal = marcats(problema)
  const set = (k: keyof EntradaEspigolada, v: string) => onChange({ ...valor, [k]: v })
  const opcions = opcionsProjecte(projectes, projecteActual ?? valor.projecte, (x) => t('esp.projecte_inactiu', { p: x }))

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2" data-testid={`${id}-camps`}>
      <div className="min-w-0 space-y-1.5">
        <Label htmlFor={`${id}-projecte`}>
          {t('esp.f_projecte')} <span className="font-normal text-muted-foreground">{t('po.optional')}</span>
        </Label>
        <Desplegable id={`${id}-projecte`} value={valor.projecte} onChange={(v) => set('projecte', v)}
          opcions={opcions} buit={t('esp.cap_projecte')} disabled={disabled} data-testid={`${id}-projecte`} />
        {projectes.length > 0 && opcions.length === 0 && (
          <p className="text-xs text-muted-foreground">{t('esp.sense_projectes_actius')}</p>
        )}
      </div>
      <div className="min-w-0 space-y-1.5">
        <Label htmlFor={`${id}-entitat`}>
          {t('esp.f_entitat_social')} <span className="font-normal text-muted-foreground">{t('po.optional')}</span>
        </Label>
        <SelectorEntitat id={`${id}-entitat`} opcions={opcionsEntitat} valor={valor.entitat}
          onChange={(v) => set('entitat', v)} buit={t('esp.cap_entitat')} disabled={disabled}
          data-testid={`${id}-entitat`} />
      </div>

      <fieldset className="min-w-0 space-y-2 sm:col-span-2">
        <legend className="text-sm font-medium">
          {t('esp.f_participants')} <span className="font-normal text-muted-foreground">{t('po.optional')}</span>
        </legend>
        <p className="text-xs text-muted-foreground">{t('esp.participants_despres')}</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {CAMPS_PARTICIPANTS.map((k) => (
            <div key={k} className="min-w-0 space-y-1.5">
              <Label htmlFor={`${id}-${k}`} className="text-xs">{t(ETIQUETA_PARTICIPANT[k])}</Label>
              <Input id={`${id}-${k}`} inputMode="numeric" value={valor[k]} disabled={disabled}
                aria-invalid={mal.has(k) || undefined} onChange={(e) => set(k, e.target.value)} />
            </div>
          ))}
        </div>
      </fieldset>

      <div className="min-w-0 space-y-1.5 sm:col-span-2">
        <Label htmlFor={`${id}-observacions`}>
          {t('esp.f_observacions')} <span className="font-normal text-muted-foreground">{t('po.optional')}</span>
        </Label>
        <Textarea id={`${id}-observacions`} rows={2} maxLength={MAX_OBSERVACIONS_ESPIGOLADA} value={valor.observacions}
          disabled={disabled} aria-invalid={mal.has('observacions') || undefined}
          onChange={(e) => set('observacions', e.target.value)} />
        <p className="text-right text-xs text-muted-foreground tabular-nums">
          {valor.observacions.length}/{MAX_OBSERVACIONS_ESPIGOLADA}
        </p>
      </div>
    </div>
  )
}

// El detalle de una entrega en «Envasos pendents de retorn» (fase 3 de diciembre, 30-11-2026):
// cuántos envases se llevó la entidad, cuántos ha devuelto y cuándo, y las acciones del equipo.
//
// Se abre desde la URL (`?envasos=<canalización>`, y `&accio=retorn|corregir` para abrir ya con su
// formulario: los iconos de la fila). Los formularios van DENTRO del diálogo y no en otro diálogo
// encima: uno dentro de otro en un móvil es difícil de cerrar.
//   · «Registrar retorn» → `registrar_retorn_envasos` (cantidad ≤ pendientes, fecha ≤ hoy y no
//     anterior a la recogida, nota opcional).
//   · «Anul·la» un movimiento → `anular_retorn_envasos` (motivo obligatorio). El anulado se queda
//     en la lista, tachado y con su motivo: no suma.
//   · «Corregir envasos» → `fixar_envasos_canalitzacio` (lo lliurat, la fecha prevista y la nota).
// La entrega se lee por su canalización (`carregaFilaEnvasos`), así que sigue aquí aunque tras la
// acción los filtros de la tabla ya no la enseñen.

import { useEffect, useState, type ReactNode } from 'react'
import { Ban, Loader2, Package, PackageCheck, Pencil } from 'lucide-react'
import { toast } from 'sonner'
import { useT } from '../../lib/i18n'
import { avuiMadrid, dataHora, nombre } from '../../lib/format'
import { textDia } from '../../lib/sortides'
import { textError } from '../../lib/textError'
import {
  argsEnvasos, classeEstatEnvasos, clauErrorEnvasos, clauEstatEnvasos, clauPropietari, entradaEnvasos,
  llegeixEnvasos, retornVigent, validaEnvasos, validaMotiuAnulacio, validaRetorn,
  type EntradaEnvasos, type EntradaRetorn,
} from '../../lib/envasos'
import {
  anulaRetornEnvasos, carregaFilaEnvasos, fixaEnvasosCanalitzacio, registraRetornEnvasos,
} from '../../lib/envasosApi'
import type { EnvasosRetorn, EnvasosSeguimentFila } from '../../types'
import { cn } from '../../lib/utils'
import type { AccioEnvasos } from './TaulaEnvasos'
import BotoIcona from '../BotoIcona'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

type Traductor = (clau: string, params?: Record<string, string | number>) => string

/** El texto de un rechazo: el código propio de envases o, si no, el común. */
function textRebuig(t: Traductor, r: { missatge: string; codi: string | null }): string {
  const clau = clauErrorEnvasos(r.missatge, r.codi)
  return clau ? t(clau) : textError(t, r)
}

const n0 = (v: number | null | undefined) => (v == null ? '—' : nombre(v, 0))

// ---------------------------------------------------------------------------
// Los formularios (componentes aparte: nunca uno dentro de otro)
// ---------------------------------------------------------------------------

function FormRetorn({ fila, onFet, onCancel }: {
  fila: EnvasosSeguimentFila
  onFet: () => void
  onCancel: () => void
}) {
  const { t } = useT()
  const avui = avuiMadrid()
  const [e, setE] = useState<EntradaRetorn>(() => ({
    quantitat: fila.pendents != null && fila.pendents > 0 ? String(fila.pendents) : '', data: avui, nota: '',
  }))
  const [intentat, setIntentat] = useState(false)
  const [ocupat, setOcupat] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const problema = validaRetorn(e, { pendents: fila.pendents, avui, diaRecollida: fila.data_recollida })

  async function desa() {
    setIntentat(true)
    if (problema) return
    setOcupat(true)
    setError(null)
    const r = await registraRetornEnvasos({
      canalitzacio: fila.canalizacion_id, quantitat: llegeixEnvasos(e.quantitat) ?? 0, data: e.data, nota: e.nota.trim() || null,
    })
    setOcupat(false)
    if (!r.ok) { setError(textRebuig(t, r)); return }
    toast.success(t(r.data.estat === 'retornat' ? 'env.ok_retorn_tot' : 'env.ok_retorn', { n: llegeixEnvasos(e.quantitat) ?? 0 }))
    onFet()
  }

  return (
    <div className="space-y-3 rounded-lg border p-3" data-testid="env-form-retorn">
      <p className="text-sm font-medium">{t('env.registra_retorn')}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="env-ret-q">{t('env.f_quantitat')}</Label>
          <Input id="env-ret-q" inputMode="numeric" value={e.quantitat}
            aria-invalid={intentat && (problema === 'env.err_quantitat' || problema === 'env.err_excedeix')}
            onChange={(x) => setE({ ...e, quantitat: x.target.value })} />
          <p className="text-xs text-muted-foreground">{t('env.queden', { n: n0(fila.pendents) })}</p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="env-ret-data">{t('env.f_data_retorn')}</Label>
          <Input id="env-ret-data" type="date" value={e.data} max={avui} min={fila.data_recollida ?? undefined}
            aria-invalid={intentat && (problema === 'env.err_cal_data' || problema === 'env.err_data_futura' || problema === 'env.err_data_anterior')}
            onChange={(x) => setE({ ...e, data: x.target.value })} />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="env-ret-nota">
            {t('env.f_nota')} <span className="font-normal text-muted-foreground">{t('po.optional')}</span>
          </Label>
          <Textarea id="env-ret-nota" rows={2} maxLength={400} value={e.nota}
            onChange={(x) => setE({ ...e, nota: x.target.value })} />
        </div>
      </div>
      {intentat && problema && <p role="alert" className="text-sm text-error">{t(problema)}</p>}
      {error && <p role="alert" className="text-sm text-error">{error}</p>}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="outline" className="h-11 md:h-8" onClick={onCancel} disabled={ocupat}>{t('c.cancel')}</Button>
        <Button className="h-11 whitespace-normal md:h-8" onClick={() => void desa()} disabled={ocupat} data-testid="env-ret-desa">
          {ocupat && <Loader2 className="animate-spin" />}{t('env.registra_retorn')}
        </Button>
      </div>
    </div>
  )
}

function FormCorregir({ fila, onFet, onCancel }: {
  fila: EnvasosSeguimentFila
  onFet: () => void
  onCancel: () => void
}) {
  const { t } = useT()
  const [e, setE] = useState<EntradaEnvasos>(() => entradaEnvasos({
    lliurats: fila.lliurats, previst: fila.envasos_retorn_previst, observacions: fila.envasos_observacions,
  }))
  const [intentat, setIntentat] = useState(false)
  const [ocupat, setOcupat] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const problema = validaEnvasos(e, { diaRecollida: fila.data_recollida, retornats: fila.retornats })

  async function desa() {
    setIntentat(true)
    if (problema) return
    setOcupat(true)
    setError(null)
    // Unas observaciones borradas se vacían (`''`); la fecha prevista no se puede quitar.
    const a = argsEnvasos(e, true)
    const r = await fixaEnvasosCanalitzacio({
      canalitzacio: fila.canalizacion_id, envasos: a.envasos, previst: a.previst, observacions: a.observacions,
    })
    setOcupat(false)
    if (!r.ok) { setError(textRebuig(t, r)); return }
    toast.success(t('env.ok_corregit'))
    onFet()
  }

  return (
    <div className="space-y-3 rounded-lg border p-3" data-testid="env-form-corregir">
      <p className="text-sm font-medium">{t('env.corregeix')}</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="env-cor-n">{t('env.f_envasos')}</Label>
          <Input id="env-cor-n" inputMode="numeric" value={e.envasos}
            aria-invalid={intentat && (problema === 'env.err_cal_envasos' || problema === 'env.err_envasos' || problema === 'env.err_menys_que_retornats')}
            onChange={(x) => setE({ ...e, envasos: x.target.value })} />
          {fila.retornats > 0 && <p className="text-xs text-muted-foreground">{t('env.ja_retornats', { n: n0(fila.retornats) })}</p>}
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="env-cor-previst">
            {t('env.f_previst')} <span className="font-normal text-muted-foreground">{t('po.optional')}</span>
          </Label>
          <Input id="env-cor-previst" type="date" value={e.previst} min={fila.data_recollida ?? undefined}
            aria-invalid={intentat && (problema === 'env.err_previst' || problema === 'env.err_previst_anterior')}
            onChange={(x) => setE({ ...e, previst: x.target.value })} />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor="env-cor-obs">
            {t('env.f_observacions')} <span className="font-normal text-muted-foreground">{t('po.optional')}</span>
          </Label>
          <Textarea id="env-cor-obs" rows={2} maxLength={400} value={e.observacions}
            onChange={(x) => setE({ ...e, observacions: x.target.value })} />
        </div>
      </div>
      {intentat && problema && <p role="alert" className="text-sm text-error">{t(problema)}</p>}
      {error && <p role="alert" className="text-sm text-error">{error}</p>}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="outline" className="h-11 md:h-8" onClick={onCancel} disabled={ocupat}>{t('c.cancel')}</Button>
        <Button className="h-11 whitespace-normal md:h-8" onClick={() => void desa()} disabled={ocupat} data-testid="env-cor-desa">
          {ocupat && <Loader2 className="animate-spin" />}{t('env.desa_correccio')}
        </Button>
      </div>
    </div>
  )
}

function FormAnulacio({ retorn, onFet, onCancel }: {
  retorn: EnvasosRetorn
  onFet: () => void
  onCancel: () => void
}) {
  const { t } = useT()
  const [motiu, setMotiu] = useState('')
  const [intentat, setIntentat] = useState(false)
  const [ocupat, setOcupat] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const problema = validaMotiuAnulacio(motiu)

  async function anula() {
    setIntentat(true)
    if (problema) return
    setOcupat(true)
    setError(null)
    const r = await anulaRetornEnvasos(retorn.id, motiu.trim())
    setOcupat(false)
    if (!r.ok) { setError(textRebuig(t, r)); return }
    toast.success(t('env.ok_anulat'))
    onFet()
  }

  return (
    <div className="mt-2 space-y-2 rounded-md border border-aviso p-2" data-testid="env-form-anula">
      <Label htmlFor={`env-anula-${retorn.id}`}>{t('env.f_motiu_anulacio')}</Label>
      <Input id={`env-anula-${retorn.id}`} maxLength={400} value={motiu} aria-invalid={intentat && !!problema}
        onChange={(x) => setMotiu(x.target.value)} />
      {intentat && problema && <p role="alert" className="text-sm text-error">{t(problema)}</p>}
      {error && <p role="alert" className="text-sm text-error">{error}</p>}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="outline" className="h-11 md:h-8" onClick={onCancel} disabled={ocupat}>{t('c.cancel')}</Button>
        <Button variant="destructive" className="h-11 whitespace-normal md:h-8" onClick={() => void anula()} disabled={ocupat}
          data-testid="env-anula-confirma">
          {ocupat && <Loader2 className="animate-spin" />}{t('env.anula')}
        </Button>
      </div>
    </div>
  )
}

/** Un movimiento de la lista; los anulados, tachados y con su motivo. */
function Moviment({ r, anulant, onAnula, onFet, onCancel }: {
  r: EnvasosRetorn
  anulant: boolean
  onAnula: () => void
  onFet: () => void
  onCancel: () => void
}) {
  const { t } = useT()
  const viu = retornVigent(r)
  return (
    <li className="rounded-md border px-3 py-2" data-testid="env-moviment" data-anulat={viu ? 'false' : 'true'}>
      <div className="flex items-start justify-between gap-2">
        <div className={cn('min-w-0 text-sm', !viu && 'text-muted-foreground line-through')}>
          <span className="font-medium tabular-nums">{t('env.mov_n', { n: n0(r.quantitat) })}</span>
          <span className="text-muted-foreground"> · {textDia(r.data)}</span>
          {r.registrat_per && <span className="block text-xs text-muted-foreground">{t('env.mov_per', { nom: r.registrat_per })}</span>}
          {r.nota && <span className="block text-xs wrap-anywhere">{r.nota}</span>}
        </div>
        {viu && !anulant && (
          <BotoIcona icona={Ban} etiqueta={t('env.anula')} onClick={onAnula} data-testid="env-mov-anula" />
        )}
      </div>
      {!viu && (
        <p className="mt-1 text-xs wrap-anywhere text-aviso" data-testid="env-mov-motiu">
          {t('env.mov_anulat', { motiu: r.motiu_anulacio ?? '—', quan: r.anulat_at ? dataHora(r.anulat_at) : '—' })}
        </p>
      )}
      {anulant && <FormAnulacio retorn={r} onFet={onFet} onCancel={onCancel} />}
    </li>
  )
}

// ---------------------------------------------------------------------------
// El diálogo
// ---------------------------------------------------------------------------

interface Props {
  /** La canalización de la URL, o null (cerrado). */
  canalizacionId: string | null
  accio: AccioEnvasos | null
  onAccio: (a: AccioEnvasos | null) => void
  onTanca: () => void
  /** Algo ha cambiado: la tabla se relee. */
  onCanvi: () => void
  /** «Obre l'operació»: la ficha de la salida (`?canalitzacio=`). */
  onObreOperacio: (canalizacionId: string) => void
}

export default function DialegEnvasos({ canalizacionId, accio, onAccio, onTanca, onCanvi, onObreOperacio }: Props) {
  const { t } = useT()
  // La entrega, por la canalización a la que pertenece (sin leer o de otra = leyendo; null = no está).
  const [llegida, setLlegida] = useState<{ id: string; fila: EnvasosSeguimentFila | null } | null>(null)
  const [versio, setVersio] = useState(0)
  const [anulant, setAnulant] = useState<string | null>(null)
  useEffect(() => {
    if (!canalizacionId) return
    let viu = true
    void carregaFilaEnvasos(canalizacionId).then((f) => { if (viu) setLlegida({ id: canalizacionId, fila: f }) })
    return () => { viu = false }
  }, [canalizacionId, versio])
  const fila = llegida && llegida.id === canalizacionId ? llegida.fila : undefined

  const fet = () => {
    setAnulant(null)
    onAccio(null)
    setVersio((v) => v + 1)
    onCanvi()
  }

  const potRetornar = fila != null && fila.pendents != null && fila.pendents > 0
  const dada = (etiqueta: string, valor: ReactNode) => (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
      <dd className="text-sm wrap-anywhere">{valor}</dd>
    </div>
  )

  return (
    <Dialog open={canalizacionId !== null} onOpenChange={(v) => { if (!v) { setAnulant(null); onTanca() } }}>
      {canalizacionId && (
        <DialogContent className="max-h-[85dvh] overflow-y-auto" data-testid="env-dialeg">
          <DialogHeader>
            <DialogTitle>{t('env.detall_t')}</DialogTitle>
            <DialogDescription>
              {fila ? [fila.producto, fila.entitat_nom].filter(Boolean).join(' · ') : t('env.detall_d')}
            </DialogDescription>
          </DialogHeader>

          {fila === undefined && <p className="text-sm text-muted-foreground">{t('c.loading')}</p>}
          {fila === null && <p className="rounded-md bg-aviso-fondo p-3 text-sm text-aviso" data-testid="env-no-disponible">{t('env.no_disponible')}</p>}

          {fila && (
            <div className="space-y-4">
              {/* Lo que más importa, primero: cuántos faltan. */}
              <dl className="grid grid-cols-3 gap-2" data-testid="env-xifres">
                {[
                  { k: 'lliurats', e: t('env.c_lliurats'), v: fila.lliurats },
                  { k: 'retornats', e: t('env.c_retornats'), v: fila.retornats },
                  { k: 'pendents', e: t('env.c_pendents'), v: fila.pendents },
                ].map((x) => (
                  <div key={x.k} className="min-w-0 rounded-lg bg-muted/50 p-2 sm:p-3" data-testid={`env-xifra-${x.k}`}>
                    <dt className="text-xs text-muted-foreground">{x.e}</dt>
                    <dd className="font-titulos text-xl font-semibold tabular-nums">{n0(x.v)}</dd>
                  </div>
                ))}
              </dl>
              <div className="flex flex-wrap items-center gap-2">
                <Badge className={`${classeEstatEnvasos(fila.estat, fila.endarrerit)} whitespace-normal`}
                  data-testid="env-dialeg-estat" data-estat={fila.estat}>
                  {t(clauEstatEnvasos(fila.estat))}
                </Badge>
                {fila.endarrerit && <span className="text-xs text-aviso">{t('env.endarrerit')}</span>}
              </div>
              <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {dada(t('env.c_ofertant'), fila.ofertant_nom ?? '—')}
                {dada(t('env.c_entitat'), fila.entitat_nom ?? '—')}
                {dada(t('env.c_data'), textDia(fila.data_recollida))}
                {dada(t('env.c_previst'), textDia(fila.envasos_retorn_previst))}
                {dada(t('env.c_propietari'), fila.propietari ? t(clauPropietari(fila.propietari)) : '—')}
                {dada(t('env.c_oferta'), fila.id_excedente ?? '—')}
                {fila.envasos_observacions && (
                  <div className="min-w-0 sm:col-span-2">
                    <dt className="text-xs text-muted-foreground">{t('env.f_observacions')}</dt>
                    <dd className="text-sm whitespace-pre-wrap wrap-anywhere">{fila.envasos_observacions}</dd>
                  </div>
                )}
              </dl>

              {accio === 'retorn' && potRetornar && (
                <FormRetorn key={`r-${versio}`} fila={fila} onFet={fet} onCancel={() => onAccio(null)} />
              )}
              {accio === 'corregir' && (
                <FormCorregir key={`c-${versio}`} fila={fila} onFet={fet} onCancel={() => onAccio(null)} />
              )}
              {/* Sin formulario abierto (o un «retorn» de la URL sin nada que retornar): las acciones. */}
              {(accio === null || (accio === 'retorn' && !potRetornar)) && (
                <div className="flex flex-wrap gap-2">
                  {potRetornar && (
                    <Button className="h-11 whitespace-normal md:h-8" onClick={() => onAccio('retorn')} data-testid="env-obre-retorn">
                      <PackageCheck className="size-4" aria-hidden /> {t('env.registra_retorn')}
                    </Button>
                  )}
                  <Button variant="outline" className="h-11 whitespace-normal md:h-8" onClick={() => onAccio('corregir')}
                    data-testid="env-obre-corregir">
                    <Pencil className="size-4" aria-hidden /> {t('env.corregeix')}
                  </Button>
                  <Button variant="outline" className="h-11 whitespace-normal md:h-8"
                    onClick={() => onObreOperacio(fila.canalizacion_id)} data-testid="env-obre-operacio">
                    <Package className="size-4" aria-hidden /> {t('env.obre_operacio')}
                  </Button>
                </div>
              )}

              <section className="space-y-2" data-testid="env-moviments">
                <h3 className="text-sm font-semibold">{t('env.moviments')}</h3>
                {fila.retorns.length === 0
                  ? <p className="text-sm text-muted-foreground">{t('env.cap_moviment')}</p>
                  : (
                    <ul className="space-y-2">
                      {fila.retorns.map((r) => (
                        <Moviment key={r.id} r={r} anulant={anulant === r.id}
                          onAnula={() => setAnulant(r.id)} onFet={fet} onCancel={() => setAnulant(null)} />
                      ))}
                    </ul>
                  )}
              </section>
            </div>
          )}
        </DialogContent>
      )}
    </Dialog>
  )
}

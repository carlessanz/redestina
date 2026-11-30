// La ficha de una espigolada (fase 4 de diciembre, 30-11-2026; feedback Dani & Sebas 4.1-4.2): lo
// que el ARA guardaba de cada jornada, ahora en Redestina.
//
// Se abre desde la URL (`?espigolada=<excedente_id>`): al clicar una fila de la pestaña
// «Espigolades» de «Entrades i sortides» y desde el detalle de la oferta («Dades de l'espigolada»).
//   · Los datos de la oferta (fecha, productor, lugar, kilos, estado) y sus salidas, con sus
//     albaranes.
//   · El formulario COMPLETO de `desar_dades_espigolada`: proyecto, entidad social que acompaña,
//     participantes (totales, nuevos, hombres, mujeres; se completan DESPUÉS de la actividad) y
//     observaciones. Guarda el estado entero: un campo vacío se vacía en la base.
//   · El responsable (`fixar_responsable_oferta`).
//   · «Obre l'oferta» → `/equip/ofertes/:id` (no sale si ya se está en ella).
// La espigolada se lee por su oferta (`carregaFilaEspigolada`), así que sigue aquí aunque tras
// guardar los filtros de la tabla ya no la enseñen.

import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { ExternalLink, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { useT } from '../../lib/i18n'
import { dataHora, kg } from '../../lib/format'
import { textDia } from '../../lib/sortides'
import { etiquetaEstatOferta } from '../../lib/procesOferta'
import {
  entradaEspigolada, entradesIguals, validaEspigolada, type EntradaEspigolada,
} from '../../lib/espigolades'
import { carregaFilaEspigolada, desaDadesEspigolada, textErrorEspigolades } from '../../lib/espigoladesApi'
import { useCatalegsEspigolada } from '../../hooks/useCatalegsEspigolada'
import type { EspigoladaFila } from '../../types'
import { cn } from '../../lib/utils'
import BadgeEspigolada from '../BadgeEspigolada'
import CampsDadesEspigolada from './CampsDadesEspigolada'
import CanviResponsable from './CanviResponsable'
import SortidesEspigolada from './SortidesEspigolada'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'

// ---------------------------------------------------------------------------
// El formulario (componente aparte: nunca uno dentro de otro)
// ---------------------------------------------------------------------------

function FormDades({ fila, onDesat }: { fila: EspigoladaFila; onDesat: () => void }) {
  const { t } = useT()
  const { projectes, opcionsEntitat } = useCatalegsEspigolada(true)
  const inicial = entradaEspigolada(fila)
  const [e, setE] = useState<EntradaEspigolada>(inicial)
  const [intentat, setIntentat] = useState(false)
  const [ocupat, setOcupat] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const problema = validaEspigolada(e)
  const tocat = !entradesIguals(e, inicial)

  async function desa() {
    setIntentat(true)
    setError(null)
    if (problema) return
    setOcupat(true)
    const r = await desaDadesEspigolada(fila.excedente_id, e)
    setOcupat(false)
    if (!r.ok) { setError(textErrorEspigolades(t, r)); return }
    toast.success(t('esp.ok_dades'))
    setIntentat(false)
    onDesat()
  }

  return (
    <section className="space-y-3" data-testid="esp-form-dades">
      <h3 className="text-sm font-semibold">{t('esp.dades_titol')}</h3>
      <CampsDadesEspigolada id="esp-fitxa" valor={e} onChange={(x) => { setE(x); setError(null) }}
        projectes={projectes} opcionsEntitat={opcionsEntitat} projecteActual={fila.projecte_id}
        problema={intentat ? problema : null} disabled={ocupat} />
      {intentat && problema && <p role="alert" className="text-sm text-error" data-testid="esp-form-error">{t(problema)}</p>}
      {error && <p role="alert" className="text-sm text-error" data-testid="esp-form-error">{error}</p>}
      {fila.dades_actualitzades_at && (
        <p className="text-xs text-muted-foreground">{t('esp.actualitzat', { quan: dataHora(fila.dades_actualitzades_at) })}</p>
      )}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="outline" className="h-11 md:h-8" onClick={() => { setE(inicial); setIntentat(false); setError(null) }}
          disabled={ocupat || !tocat}>
          {t('esp.desfes')}
        </Button>
        <Button className="h-11 whitespace-normal md:h-8" onClick={() => void desa()} disabled={ocupat}
          data-testid="esp-desa-dades">
          {ocupat && <Loader2 className="animate-spin" />}{t('esp.desa_dades')}
        </Button>
      </div>
    </section>
  )
}

// ---------------------------------------------------------------------------
// El diálogo
// ---------------------------------------------------------------------------

interface Props {
  /** La oferta de la URL, o null (cerrado). */
  excedenteId: string | null
  onTanca: () => void
  /** Algo ha cambiado: quien lo monta se relee. */
  onCanvi: () => void
  /** «Obre l'oferta» (no tiene sentido desde la propia oferta). Por defecto, sí. */
  ambObreOferta?: boolean
}

export default function DialegEspigolada({ excedenteId, onTanca, onCanvi, ambObreOferta = true }: Props) {
  const { t } = useT()
  // La espigolada, por la oferta a la que pertenece (sin leer o de otra = leyendo; null = no está).
  const [llegida, setLlegida] = useState<{ id: string; fila: EspigoladaFila | null } | null>(null)
  const [versio, setVersio] = useState(0)
  useEffect(() => {
    if (!excedenteId) return
    let viu = true
    void carregaFilaEspigolada(excedenteId).then((f) => { if (viu) setLlegida({ id: excedenteId, fila: f }) })
    return () => { viu = false }
  }, [excedenteId, versio])
  const fila = llegida && llegida.id === excedenteId ? llegida.fila : undefined

  const fet = () => {
    setVersio((v) => v + 1)
    onCanvi()
  }

  const dada = (etiqueta: string, valor: ReactNode, testid?: string) => (
    <div className="min-w-0">
      <dt className="text-xs text-muted-foreground">{etiqueta}</dt>
      <dd className="text-sm wrap-anywhere" data-testid={testid}>{valor}</dd>
    </div>
  )
  const estat = fila ? etiquetaEstatOferta(fila.estado) : null

  return (
    <Dialog open={excedenteId !== null} onOpenChange={(v) => { if (!v) onTanca() }}>
      {excedenteId && (
        <DialogContent className="max-h-[88dvh] overflow-y-auto" data-testid="esp-dialeg">
          <DialogHeader>
            <DialogTitle>{t('esp.fitxa_t')}</DialogTitle>
            <DialogDescription>
              {fila ? [fila.producto, fila.productor_nom].filter(Boolean).join(' · ') : t('esp.fitxa_d')}
            </DialogDescription>
          </DialogHeader>

          {fila === undefined && <p className="text-sm text-muted-foreground">{t('c.loading')}</p>}
          {fila === null && (
            <p className="rounded-md bg-aviso-fondo p-3 text-sm text-aviso" data-testid="esp-no-disponible">{t('esp.no_disponible')}</p>
          )}

          {fila && estat && (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-2">
                <BadgeEspigolada />
                <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', estat.clase)}>{t(estat.key)}</span>
                {fila.jornada_heretada && (
                  <Badge variant="outline" className="whitespace-normal" data-testid="esp-jornada-heretada">
                    {fila.jornada_heretada.num_voluntarios != null
                      ? t('esp.jornada_heretada_n', { n: fila.jornada_heretada.num_voluntarios })
                      : t('esp.jornada_heretada')}
                  </Badge>
                )}
              </div>
              <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {dada(t('esp.c_data'), textDia(fila.data))}
                {dada(t('esp.c_oferta'), fila.id_excedente ?? '—')}
                {dada(t('esp.c_productor'), fila.productor_nom ?? '—')}
                {dada(t('esp.c_lloc'), [fila.municipi, fila.comarca].filter(Boolean).join(' · ') || '—')}
                {dada(t('esp.c_kg'), t('esp.kg_resum', {
                  total: kg(fila.kg_total), canalitzats: kg(fila.kg_canalitzats), conciliats: kg(fila.kg_conciliats),
                }), 'esp-fitxa-kg')}
              </dl>

              <CanviResponsable id="esp-fitxa" excedenteId={fila.excedente_id} responsableId={fila.responsable_id}
                responsableNom={fila.responsable_nom} onCanviat={fet} />

              <section className="space-y-2" data-testid="esp-fitxa-sortides">
                <h3 className="text-sm font-semibold">{t('esp.sortides_titol', { n: fila.sortides.length })}</h3>
                <SortidesEspigolada sortides={fila.sortides} id="esp-fitxa" />
              </section>

              {/* `key` por la última escritura: tras guardar, el formulario vuelve a partir de lo que
                  dice la base (y cambiar el responsable no se lleva lo que se está escribiendo). */}
              <FormDades key={`${fila.excedente_id}-${fila.dades_actualitzades_at ?? 'nou'}`} fila={fila} onDesat={fet} />

              {ambObreOferta && (
                <div className="flex flex-wrap gap-2 border-t pt-4">
                  <Button asChild variant="outline" className="h-11 whitespace-normal md:h-8">
                    <Link to={`/equip/ofertes/${fila.excedente_id}`} data-testid="esp-obre-oferta">
                      <ExternalLink className="size-4" aria-hidden /> {t('esp.obre_oferta')}
                    </Link>
                  </Button>
                </div>
              )}
            </div>
          )}
        </DialogContent>
      )}
    </Dialog>
  )
}

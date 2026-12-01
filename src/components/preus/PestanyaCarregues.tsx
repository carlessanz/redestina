// «Càrregues» (punto 3, fase D1): lo que se ha descargado de cada fuente de precios.
//
// Arriba, una tarjeta por fuente: la dirección, si el job diario está encendido (solo el
// super_admin lo cambia, y la URL de Gencat también —el nombre del fichero cambiará en 2027—),
// la última comprobación con su resultado y «Actualitza ara» (admin o super_admin). Debajo,
// la lista de cargas con el fichero ORIGINAL para descargar; filtrando por Mercabarna, los días
// capturados. Una carga `pendent` se puede descartar (con motivo): sus precios dejan de proponerse.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { AlertTriangle, Download, Info, RefreshCw, RotateCcw, XCircle } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useT } from '../../lib/i18n'
import { textError } from '../../lib/textError'
import { avuiLocal, dataCurta, dataHora } from '../../lib/format'
import type { DefinicioFiltres, XipDef } from '../../lib/filtresDef'
import { calculaFacetes, type DefClient } from '../../lib/facetesClient'
import { partsXip, periodeDe, seccionsDe, textXipDe } from '../../lib/seccionsFiltres'
import { ordenaFiles, type ColOrdre, type Ordre } from '../../lib/ordreTaula'
import { useFiltresMultiples } from '../../hooks/useFiltresMultiples'
import { useOrdreTaula } from '../../hooks/useOrdreTaula'
import { useAmpleElement } from '../../hooks/useAmpleElement'
import { refrescaComptadors } from '../../lib/pendentsEquip'
import {
  COLUMNES_CARREGA, COLUMNES_ESTAT_FONT, accionsCarregues, actualitzaFont, claveMes, descarregaFitxerCarrega, fixaFont,
  marcaCarrega, mesActual, mesDeData, pasCarrega, rutaPreusMes,
  type AccionsCarregues, type CarregaPreus, type EstatFont, type FontDescarrega,
} from '../../lib/preus'
import BotoIcona from '../BotoIcona'
import DialegMotiu from '../DialegMotiu'
import { FilaCasella } from '../Casella'
import LlistatAmbFiltres from '../filtres/LlistatAmbFiltres'
import CapOrdenable from '../taula/CapOrdenable'
import SelectorOrdre from '../taula/SelectorOrdre'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'

const ESTIL_ESTAT: Record<CarregaPreus['estat'], string> = {
  pendent: 'bg-aviso-fondo text-aviso',
  validada: 'bg-exito-fondo text-exito',
  descartada: 'bg-muted text-muted-foreground',
}

// --- Filtros (filtros unificados, 01-12-2026) ---------------------------------------------------
// El desplegable «Font» pasó al panel, con el estado de la carga, su origen y la fecha de la fuente.
// Sin buscador: no hay texto que buscar. Se recuerda en este navegador, no en la URL.
const ESTATS_CARREGA = ['pendent', 'validada', 'descartada'] as const
const CLAU_FILTRES_CARREGUES = 'equip-preus-carregues'
const DEF_CARREGUES: DefinicioFiltres = {
  dimensions: [
    { clau: 'font', tipus: 'tancada', valors: ['gencat', 'mercabarna'] },
    { clau: 'estat', tipus: 'tancada', valors: ESTATS_CARREGA },
    { clau: 'origen', tipus: 'tancada', valors: ['job', 'manual'] },
  ],
  rangs: [{ clau: 'periode', desde: 'desde', hasta: 'hasta' }],
  cerca: false,
}
const DC_CARREGUES: DefClient<CarregaPreus> = {
  dims: [
    { clau: 'font', valor: (c) => c.font },
    { clau: 'estat', valor: (c) => c.estat },
    { clau: 'origen', valor: (c) => c.origen },
  ],
  rangs: [{ clau: 'periode', data: (c) => c.data_font }],
}
const ETIQUETA_DIM_CARREGUES: Record<string, string> = {
  font: 'preu.c_source', estat: 'preu.c_state', origen: 'preu.f_origen',
}
const OBERTES_CARREGUES = ['font', 'estat']

// --- Orden por columna: por defecto, la más reciente primero (la consulta) -----------------------
const ORDRE_CARREGUES_DEFECTE: Ordre = { col: 'baixada', dir: 'desc' }
/**
 * Columnas por el ancho del CONTENEDOR (`@container`), no de la ventana: el panel de filtros
 * abierto se come ~270 px. «Files» desde `@lg` (512 px); «Baixada» y las acciones en fila desde
 * `@2xl` (672 px). Por debajo, el desplegable «Ordena».
 */
const AMPLE_TOTES_CARREGUES = 672
const COLS_CARREGUES: readonly ColOrdre<CarregaPreus>[] = [
  { col: 'font', tipus: 'text', valor: (c) => c.font },
  { col: 'data_font', tipus: 'data', valor: (c) => c.data_font },
  { col: 'baixada', tipus: 'data', valor: (c) => c.created_at },
  { col: 'files', tipus: 'nombre', valor: (c) => c.files },
  // El estado, en el orden del circuito (pendiente → validada → descartada).
  { col: 'estat', tipus: 'nombre', primer: 'asc', valor: (c) => ESTATS_CARREGA.indexOf(c.estat) },
]

interface PropsFont {
  estat: EstatFont
  potAprovar: boolean
  esSuperAdmin: boolean
  ocupat: boolean
  diesMes: number
  onActualitza: () => void
  onAutomatic: (v: boolean) => void
  onUrl: (url: string) => void
}

function TargetaFont({ estat, potAprovar, esSuperAdmin, ocupat, diesMes, onActualitza, onAutomatic, onUrl }: PropsFont) {
  const { t } = useT()
  const [url, setUrl] = useState(estat.url)
  useEffect(() => { setUrl(estat.url) }, [estat.url])
  return (
    <Card data-testid={`font-${estat.font}`}>
      <CardHeader>
        <CardTitle className="text-base">{t(`preu.font_${estat.font}_long`)}</CardTitle>
        <p className="mt-1 text-sm text-muted-foreground">{t(`preu.font_${estat.font}_desc`)}</p>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="min-w-0 break-all text-xs text-muted-foreground">{estat.url}</p>
        <div className="flex flex-wrap items-center gap-2">
          {estat.darrer_resultat && (
            <Badge className={estat.darrer_resultat === 'error' ? 'bg-error-fondo text-error'
              : estat.darrer_resultat === 'nou' ? 'bg-exito-fondo text-exito' : 'bg-secondary text-secondary-foreground'}>
              {t(`preu.res_${estat.darrer_resultat}`)}
            </Badge>
          )}
          <span className="text-muted-foreground">
            {t('preu.last_check', { d: estat.darrera_comprovacio_at ? dataHora(estat.darrera_comprovacio_at) : '—' })}
          </span>
        </div>
        {/* Qué quiere decir el resultado: «Duplicada» parecía un error y no lo es (18-11-2026). */}
        {estat.darrer_resultat && (
          <p className="text-muted-foreground" data-testid={`font-${estat.font}-resultat`}>
            {t(`preu.res_${estat.darrer_resultat}_desc`)}
          </p>
        )}
        {estat.darrer_error && <p className="break-words text-error">{estat.darrer_error}</p>}
        {estat.font === 'mercabarna' && <p className="text-muted-foreground">{t('preu.days_month', { n: diesMes })}</p>}
        <p className="text-muted-foreground">{t(estat.automatic ? 'preu.auto_on' : 'preu.auto_off')}</p>
        {esSuperAdmin && (
          <FilaCasella checked={estat.automatic} onChange={onAutomatic} disabled={ocupat}>
            {t('preu.auto_label')}
          </FilaCasella>
        )}
        {esSuperAdmin && estat.font === 'gencat' && (
          <form className="grid grid-cols-1 items-end gap-2 sm:grid-cols-[minmax(0,1fr)_auto]"
            onSubmit={(e) => { e.preventDefault(); onUrl(url) }}>
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor="preu-url-gencat">{t('preu.f_url')}</Label>
              <Input id="preu-url-gencat" value={url} onChange={(e) => setUrl(e.target.value)} />
            </div>
            <Button type="submit" variant="outline" className="h-11 md:h-8" disabled={ocupat || url.trim() === estat.url}>
              {t('c.save')}
            </Button>
          </form>
        )}
        {potAprovar && (
          <Button className="h-11 md:h-8" disabled={ocupat} onClick={onActualitza} data-testid={`actualitza-${estat.font}`}>
            <RefreshCw className="size-4" aria-hidden /> {t('preu.a_update')}
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

/** Bajo el estado de una carga pendiente: a qué espera, o el enlace al mes que la valida. */
function PasDeCarrega({ carrega }: { carrega: CarregaPreus }) {
  const { t } = useT()
  const pas = pasCarrega(carrega)
  if (!pas) return null
  const m = `${t(`preu.mes_${pas.mes.mes}`)} ${pas.mes.exercici}`
  if (pas.tipus === 'esperar_mes') {
    return <span className="mt-1 block text-xs text-muted-foreground" data-testid="carrega-pas">{t('preu.pas_esperar', { m })}</span>
  }
  return (
    <Link to={rutaPreusMes(claveMes(pas.mes))} className="mt-1 block text-xs font-medium text-primary hover:underline"
      data-testid="carrega-pas">
      {t('preu.pas_validar', { m })}
    </Link>
  )
}

/**
 * «Què cal fer» (18-11-2026): el equipo veía «Pendent» en Mercabarna y no sabía si tenía que
 * hacer algo. Lo dice en una frase por caso, con el enlace al mes que se puede validar.
 */
function QueCalFer({ accions }: { accions: AccionsCarregues }) {
  const { t } = useT()
  const nomMes = (m: { exercici: number; mes: number }) => `${t(`preu.mes_${m.mes}`)} ${m.exercici}`
  const res = accions.validar.length === 0 && accions.esperar.length === 0 && accions.errors.length === 0
  const urgent = accions.validar.length > 0 || accions.errors.length > 0
  return (
    <div className={urgent ? 'rounded-md border border-aviso bg-aviso-fondo p-3 text-sm' : 'rounded-md border bg-muted/30 p-3 text-sm'}
      data-testid="carregues-que-cal-fer">
      <p className={urgent ? 'flex items-center gap-2 font-medium text-aviso' : 'flex items-center gap-2 font-medium'}>
        {urgent ? <AlertTriangle className="size-4 shrink-0" aria-hidden /> : <Info className="size-4 shrink-0" aria-hidden />}
        {t('preu.todo_title')}
      </p>
      <ul className="mt-1.5 space-y-1.5 text-foreground">
        {res && <li>{t('preu.todo_res')}</li>}
        {accions.errors.map((f) => (
          <li key={`e-${f}`} className="text-error">{t('preu.todo_error', { f: t(`preu.font_${f}`) })}</li>
        ))}
        {accions.validar.map((m) => (
          <li key={`v-${claveMes(m)}`}>
            {t('preu.todo_validar', { m: nomMes(m) })}{' '}
            <Link to={rutaPreusMes(claveMes(m))} className="font-medium text-primary hover:underline">
              {t('preu.pas_validar', { m: nomMes(m) })}
            </Link>
          </li>
        ))}
        {accions.esperar.map((m) => (
          <li key={`w-${claveMes(m)}`} className="text-muted-foreground">{t('preu.todo_esperar', { m: nomMes(m) })}</li>
        ))}
      </ul>
    </div>
  )
}

export default function PestanyaCarregues({ potAprovar, esSuperAdmin }: { potAprovar: boolean; esSuperAdmin: boolean }) {
  const { t } = useT()
  const [carregues, setCarregues] = useState<CarregaPreus[]>([])
  const [fonts, setFonts] = useState<EstatFont[]>([])
  const [carregant, setCarregant] = useState(true)
  const [error, setError] = useState(false)
  const [ocupat, setOcupat] = useState(false)
  const fm = useFiltresMultiples(CLAU_FILTRES_CARREGUES, DEF_CARREGUES)
  const ord = useOrdreTaula({ cols: COLS_CARREGUES, perDefecte: ORDRE_CARREGUES_DEFECTE })
  const [refTaula, ampleTaula] = useAmpleElement()
  const [descartant, setDescartant] = useState<string | null>(null)

  const carrega = useCallback(async () => {
    // ⚠️ Cada lista de columnas, en UN literal (§7).
    const [c, f] = await Promise.all([
      supabase.from('preus_carregues').select(COLUMNES_CARREGA).order('created_at', { ascending: false }).limit(400),
      supabase.from('preus_fonts_estat').select(COLUMNES_ESTAT_FONT).order('font'),
    ])
    setError(Boolean(c.error || f.error))
    setCarregues((c.data as CarregaPreus[] | null) ?? [])
    setFonts((f.data as EstatFont[] | null) ?? [])
  }, [])

  useEffect(() => {
    let viu = true
    void carrega().finally(() => { if (viu) setCarregant(false) })
    return () => { viu = false }
  }, [carrega])

  const { files: filtrades, facetes } = useMemo(
    () => calculaFacetes(carregues, DC_CARREGUES, DEF_CARREGUES, fm.filtres), [carregues, fm.filtres])
  const visibles = useMemo(() => ordenaFiles(filtrades, COLS_CARREGUES, ord.ordre), [filtrades, ord.ordre])
  const textValor = useCallback((dim: string, v: string | null): string => {
    if (v === null) return t('pf.sense_valor')
    if (dim === 'font') return t(`preu.font_${v}`)
    if (dim === 'estat') return t(`preu.estat_${v}`)
    if (dim === 'origen') return t(`preu.origen_${v}`)
    return v
  }, [t])
  const etiquetaDim = useCallback((dim: string) => t(ETIQUETA_DIM_CARREGUES[dim] ?? dim), [t])
  const seccions = useMemo(
    () => seccionsDe(DEF_CARREGUES, facetes, fm.filtres, { etiqueta: etiquetaDim, text: textValor, obertes: OBERTES_CARREGUES }),
    [facetes, fm.filtres, etiquetaDim, textValor],
  )
  const textXip = (x: XipDef) => textXipDe(x, partsXip(x, {
    etiqueta: etiquetaDim, text: textValor, etiquetaRang: () => t('preu.c_source_date'), t,
  }))
  const periode = periodeDe(DEF_CARREGUES, fm, 'periode', { t, etiqueta: t('preu.c_source_date'), rapids: true, avui: avuiLocal() })
  const diesMes = useMemo(() => {
    const ara = mesActual()
    return carregues.filter((c) => {
      const m = mesDeData(c.data_font)
      return c.font === 'mercabarna' && c.estat !== 'descartada' && m?.exercici === ara.exercici && m.mes === ara.mes
    }).length
  }, [carregues])
  const accions = useMemo(() => accionsCarregues(carregues, fonts), [carregues, fonts])

  async function actualitza(font: FontDescarrega) {
    setOcupat(true)
    const r = await actualitzaFont(font)
    setOcupat(false)
    if (!r.ok) { toast.error(textError(t, r)); await carrega(); return }
    if (!r.data.ok) toast.error(t('preu.update_error', { e: r.data.error ?? '' }))
    else toast.success(t(`preu.update_${r.data.resultat ?? 'nou'}`, { n: r.data.files ?? 0 }))
    void refrescaComptadors()
    await carrega()
  }

  async function canviaFont(font: FontDescarrega, automatic: boolean | null, url: string | null) {
    setOcupat(true)
    const r = await fixaFont(font, automatic, url)
    setOcupat(false)
    if (!r.ok) { toast.error(textError(t, r)); return }
    toast.success(t('preu.font_saved'))
    await carrega()
  }

  async function descarrega(id: string) {
    const r = await descarregaFitxerCarrega(id)
    if (!r.ok) toast.error(textError(t, r))
  }

  async function marca(id: string, estat: 'pendent' | 'descartada', motiu: string | null) {
    setOcupat(true)
    const r = await marcaCarrega(id, estat, motiu)
    setOcupat(false)
    setDescartant(null)
    if (!r.ok) { toast.error(textError(t, r)); return }
    toast.success(t(estat === 'descartada' ? 'preu.discarded' : 'preu.restored'))
    void refrescaComptadors()
    await carrega()
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">{t('preu.loads_subtitle')}</p>
      {!carregant && !error && <QueCalFer accions={accions} />}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {fonts.map((f) => (
          <TargetaFont key={f.font} estat={f} potAprovar={potAprovar} esSuperAdmin={esSuperAdmin} ocupat={ocupat}
            diesMes={diesMes}
            onActualitza={() => void actualitza(f.font)}
            onAutomatic={(v) => void canviaFont(f.font, v, null)}
            onUrl={(u) => void canviaFont(f.font, null, u)} />
        ))}
      </div>

      <LlistatAmbFiltres
        id="carrega-pf"
        fm={fm}
        seccions={seccions}
        textXip={textXip}
        periodes={[periode]}
        n={carregant ? null : visibles.length}
        total={carregues.length}
        eines={(
          // Con «Baixada» o «Files» escondidas (y sus flechas), el orden también como desplegable.
          ampleTaula > 0 && ampleTaula < AMPLE_TOTES_CARREGUES && (
          <SelectorOrdre id="carrega-ordre" className="w-full sm:w-72" ordre={ord.ordre} onCanvi={ord.posa}
            perDefecte={ORDRE_CARREGUES_DEFECTE} cols={[
              { col: 'font', etiqueta: t('preu.c_source') },
              { col: 'data_font', etiqueta: t('preu.c_source_date') },
              { col: 'baixada', etiqueta: t('preu.c_downloaded') },
              { col: 'files', etiqueta: t('preu.c_rows') },
              { col: 'estat', etiqueta: t('preu.c_state') },
            ]} />
          )
        )}
      >
        {carregant && <p className="text-sm text-muted-foreground">{t('c.loading')}</p>}
        {error && <p className="text-sm text-destructive">{t('c.load_error')}</p>}
        {!carregant && visibles.length === 0 && (
          <p className="text-sm text-muted-foreground">{t(carregues.length === 0 ? 'preu.no_loads' : 'preu.no_loads_match')}</p>
        )}

        {/* El contenedor que miden las columnas (`@container`) y `useAmpleElement`. */}
        <div ref={refTaula} className="@container min-w-0">
          {visibles.length > 0 && (
            <Table data-testid="carregues-taula">
              <TableHeader>
                <TableRow>
                  <CapOrdenable col="font" ordre={ord.ordre} onAlterna={ord.alterna}>{t('preu.c_source')}</CapOrdenable>
                  <CapOrdenable col="data_font" ordre={ord.ordre} onAlterna={ord.alterna}>{t('preu.c_source_date')}</CapOrdenable>
                  <CapOrdenable col="baixada" ordre={ord.ordre} onAlterna={ord.alterna} className="hidden @2xl:table-cell">
                    {t('preu.c_downloaded')}
                  </CapOrdenable>
                  <CapOrdenable col="files" ordre={ord.ordre} onAlterna={ord.alterna} className="hidden @lg:table-cell">
                    {t('preu.c_rows')}
                  </CapOrdenable>
                  <CapOrdenable col="estat" ordre={ord.ordre} onAlterna={ord.alterna}>{t('preu.c_state')}</CapOrdenable>
                  <TableHead className="w-15 text-center whitespace-normal @2xl:w-22">
                    <span className="sr-only @2xl:not-sr-only">{t('doc.c_actions')}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibles.map((c) => (
                  <TableRow key={c.id} data-carrega={c.id}>
                    <TableCell className="text-center whitespace-normal">
                      {t(`preu.font_${c.font}`)}
                      <span className="block text-xs text-muted-foreground">{t(`preu.origen_${c.origen}`)}</span>
                    </TableCell>
                    <TableCell className="text-center tabular-nums whitespace-normal">
                      {dataCurta(c.data_font)}
                      {c.font === 'gencat' && c.periode_fins && (
                        <span className="block text-xs text-muted-foreground">
                          {t('preu.until', { m: `${t(`preu.mes_${mesDeData(c.periode_fins)?.mes ?? 1}`)} ${mesDeData(c.periode_fins)?.exercici ?? ''}` })}
                        </span>
                      )}
                    </TableCell>
                    <TableCell className="hidden text-center tabular-nums text-muted-foreground @2xl:table-cell">{dataHora(c.created_at)}</TableCell>
                    <TableCell className="hidden text-center tabular-nums @lg:table-cell">
                      {c.files}
                      <span className="block text-xs text-muted-foreground">{t('preu.n_products', { n: c.productes })}</span>
                    </TableCell>
                    <TableCell className="text-center whitespace-normal">
                      <Badge className={ESTIL_ESTAT[c.estat]} title={t(`preu.estat_${c.estat}_desc`)}>{t(`preu.estat_${c.estat}`)}</Badge>
                      {c.motiu && <span className="block text-xs break-words text-muted-foreground">{c.motiu}</span>}
                      <PasDeCarrega carrega={c} />
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-col items-center justify-center gap-1 @2xl:flex-row">
                        <BotoIcona icona={Download} etiqueta={t('preu.a_download')} onClick={() => void descarrega(c.id)}
                          data-testid="carrega-descarrega" />
                        {potAprovar && c.estat === 'pendent' && (
                          <BotoIcona icona={XCircle} etiqueta={t('preu.a_discard')} className="text-destructive hover:text-destructive"
                            disabled={ocupat} onClick={() => setDescartant(c.id)} />
                        )}
                        {potAprovar && c.estat === 'descartada' && (
                          <BotoIcona icona={RotateCcw} etiqueta={t('preu.a_restore')} disabled={ocupat}
                            onClick={() => void marca(c.id, 'pendent', null)} />
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </div>
      </LlistatAmbFiltres>

      <DialegMotiu
        obert={descartant !== null}
        onObert={(v) => { if (!v) setDescartant(null) }}
        titol={t('preu.discard_title')}
        descripcio={t('preu.discard_desc')}
        etiqueta={t('preu.f_discard_reason')}
        confirmar={t('preu.a_discard')}
        destructiu
        ocupat={ocupat}
        onConfirma={(m) => { if (descartant) void marca(descartant, 'descartada', m) }}
      />
    </div>
  )
}

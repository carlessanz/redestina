// La campaña de firma (§3.2.6): las dos mitades que el equipo mira cada semana.
//
// ARRIBA, EL SEGUIMIENTO (`v_campanya_convenis`): qué porcentaje está firmado por modelo y
// por comarca. Una organización cuenta **una vez por modelo** y con su estado más avanzado,
// porque una campaña se mide por lo conseguido y no por los borradores que se generaron
// por el camino. Es la vista la que lo decide, no esta pantalla.
//
// ABAJO, EL TRABAJO (`v_fitxes_incompletes_conveni`): a quién se le puede mandar hoy y qué
// le falta a quien no. La diferencia que importa es **el correo**: sin correo no hay a
// dónde mandarlo y esa organización va a la lista de firma presencial (§3.2.5). Lo demás
// —NIF, domicilio, población— son avisos: se piden en la propia página de firma, que es
// donde la persona los sabe mejor que nuestro CSV.
//
// EL ENVÍO VA POR TANDAS DE 25 y en serie, no en paralelo. Son tres pasos por organización
// (preparar el borrador, crear el enlace, mandar el correo) y cada uno puede fallar por su
// cuenta; en serie se sabe exactamente cuál falló y en quién, y una tanda a medias se puede
// repetir sin duplicar nada —`preparar_convenio` es idempotente y reenviar revoca el
// enlace anterior—. Veinticinco correos de golpe tampoco es algo que convenga acelerar.
//
// Filtros unificados (01-12-2026): «Què vols veure» sigue siendo un selector —no filtra, cambia
// qué lista se trabaja—; la comarca, el modelo y lo que le falta a la ficha van al panel lateral
// (`LlistatAmbFiltres`, multiselección con contadores sobre la vista elegida). Se recuerdan en
// este navegador (`equip-campanya-convenis`; antes no se recordaban). Las dos tablas ordenan por
// columna; la tanda («Tria'n 25») sigue el orden que se ve.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { Eye, Loader2 } from 'lucide-react'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { useT } from '../../lib/i18n'
import { useCanals } from '../../hooks/useAppContext'
import { motiuCanal } from '../../lib/canals'
import BotoAmbMotiu from '../../components/proces/BotoAmbMotiu'
import BotoIcona from '../../components/BotoIcona'
import { TitolFila } from '../../components/FilaClicable'
import type { DefinicioFiltres, XipDef } from '../../lib/filtresDef'
import { calculaFacetes, type DefClient } from '../../lib/facetesClient'
import { partsXip, seccionsDe, textXipDe } from '../../lib/seccionsFiltres'
import { ordenaFiles, type ColOrdre, type Ordre } from '../../lib/ordreTaula'
import { useFiltresMultiples } from '../../hooks/useFiltresMultiples'
import { useOrdreTaula } from '../../hooks/useOrdreTaula'
import { useAmpleElement } from '../../hooks/useAmpleElement'
import LlistatAmbFiltres from '../../components/filtres/LlistatAmbFiltres'
import CapOrdenable from '../../components/taula/CapOrdenable'
import SelectorOrdre from '../../components/taula/SelectorOrdre'
import Desplegable from '../../components/Desplegable'
import { textError } from '../../lib/textError'
import { dataCurta } from '../../lib/albarans'
import { TIPUS_CONVENI, enviarConveniPerCorreu } from '../../lib/convenis'
import type { CampanyaFila, FitxaIncompleta } from '../../lib/convenis'
import { Casella } from '../../components/Casella'
import { useConfirma } from '../../components/DialegConfirma'
import { getTestMode } from '../../lib/settings'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'

const TANDA = 25

type Vista = 'llestes' | 'incompletes' | 'sense_correu' | 'totes'
const VISTES: readonly { valor: Vista; clau: string }[] = [
  { valor: 'llestes', clau: 'camp.v_ready' },
  { valor: 'incompletes', clau: 'camp.v_incomplete' },
  { valor: 'sense_correu', clau: 'camp.v_nomail' },
  { valor: 'totes', clau: 'camp.v_all' },
]

/** Lo recordado en este navegador (`redestina-filtres:equip-campanya-convenis:v2`). */
const CLAU_FILTRES = 'equip-campanya-convenis'

/** Lo que le puede faltar a una ficha (`v_fitxes_incompletes_conveni.falta`). */
const FALTES = ['correu', 'nif', 'domicili', 'poblacio'] as const

/** Los filtros del panel (sin periodo: una ficha no tiene fecha de campaña). */
const DEF_CAMPANYA: DefinicioFiltres = {
  dimensions: [
    { clau: 'comarca', tipus: 'oberta' },
    { clau: 'tipus', tipus: 'tancada', valors: TIPUS_CONVENI },
    // «Sense valor» = no le falta nada: «Fitxa completa».
    { clau: 'falta', tipus: 'tancada', valors: FALTES, ambNull: true },
  ],
  rangs: [],
}

const DEF_CLIENT: DefClient<FitxaIncompleta> = {
  dims: [
    { clau: 'comarca', valor: (f) => f.comarca },
    { clau: 'tipus', valor: (f) => f.tipo },
    { clau: 'falta', valor: (f) => f.falta ?? [] },
  ],
  cerca: (f) => [f.nom, f.email, f.comarca],
}

const ETIQUETA_DIM: Record<string, string> = {
  comarca: 'conv.f_region', tipus: 'conv.f_model', falta: 'camp.c_missing',
}

/** Las fichas: por nombre, como llegan de la vista. */
const ORDRE_FITXES: Ordre = { col: 'org', dir: 'asc' }
/**
 * La lista de fichas esconde columnas por ancho del CONTENEDOR (`@container`): el panel de filtros
 * abierto se come 256 px que la ventana no ve. Desde `@4xl` (56rem ≈ la ventana `xl`) se ven todas.
 */
const AMPLE_TOTES = 896
const COLS_FITXES: ColOrdre<FitxaIncompleta>[] = [
  { col: 'org', tipus: 'text', valor: (f) => f.nom },
  { col: 'model', tipus: 'text', valor: (f) => f.tipo },
  { col: 'comarca', tipus: 'text', valor: (f) => f.comarca },
  // Cuántas cosas faltan (sin correo, la que más pesa: va a la firma presencial).
  { col: 'falta', tipus: 'nombre', valor: (f) => (f.falta ?? []).length + (f.nomes_firma_assistida ? 10 : 0) },
]

/** El seguimiento: por comarca, como llega de la vista. */
const ORDRE_RESUM: Ordre = { col: 'comarca', dir: 'asc' }
const enMarxaDe = (r: CampanyaFila) => r.pendents_firma + r.per_contrasignar + r.retornats
const COLS_RESUM: ColOrdre<CampanyaFila>[] = [
  { col: 'model', tipus: 'text', valor: (r) => r.tipo },
  { col: 'comarca', tipus: 'text', valor: (r) => r.comarca },
  { col: 'orgs', tipus: 'nombre', valor: (r) => r.organitzacions },
  { col: 'vigents', tipus: 'nombre', valor: (r) => r.vigents },
  { col: 'en_marxa', tipus: 'nombre', valor: enMarxaDe },
  { col: 'sense', tipus: 'nombre', valor: (r) => r.sense_conveni },
  { col: 'pct', tipus: 'nombre', valor: (r) => r.pct_vigent ?? 0 },
]

interface Resultat {
  clau: string
  nom: string
  ok: boolean
  missatge: string | null
}

/** `tipo_org:org_id` — las dos tablas pueden repetir id, así que la clave lleva las dos. */
function clauDe(f: FitxaIncompleta): string {
  return `${f.tipo_org}:${f.org_id}`
}

export default function CampanyaConvenis() {
  const { t, lang } = useT()
  const navigate = useNavigate()
  // La tanda manda el enlace de firma por correo: con el correo apagado (§8) no se ofrece.
  const motiuEmail = motiuCanal(useCanals(), 'email')
  const [fitxes, setFitxes] = useState<FitxaIncompleta[]>([])
  const [resum, setResum] = useState<CampanyaFila[]>([])
  const [dataCorte, setDataCorte] = useState<string | null>(null)
  const [carregant, setCarregant] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [vista, setVista] = useState<Vista>('llestes')
  const fm = useFiltresMultiples(CLAU_FILTRES, DEF_CAMPANYA)
  const [refTaula, ampleTaula] = useAmpleElement()
  const ordFitxes = useOrdreTaula({ cols: COLS_FITXES, perDefecte: ORDRE_FITXES })
  const ordResum = useOrdreTaula({ cols: COLS_RESUM, perDefecte: ORDRE_RESUM })
  const [triades, setTriades] = useState<Set<string>>(new Set())

  const [enviant, setEnviant] = useState(false)
  const [progres, setProgres] = useState<{ fetes: number; total: number } | null>(null)
  const [resultats, setResultats] = useState<Resultat[]>([])
  const { confirma, dialeg: dialegConfirma } = useConfirma()

  const carrega = useCallback(async () => {
    // ⚠️ Cada lista de columnas, en UN literal (§7, deuda 46).
    const [inc, camp, par] = await Promise.all([
      supabase.from('v_fitxes_incompletes_conveni')
        .select('tipo_org, org_id, nom, email, comarca, es_test, tipo, te_conveni_vigent, falta, nomes_firma_assistida')
        .order('nom', { ascending: true }),
      supabase.from('v_campanya_convenis')
        .select('tipo_org, tipo, comarca, organitzacions, vigents, per_contrasignar, pendents_firma, retornats, esborranys, resolts, sense_conveni, pct_vigent')
        .order('comarca', { ascending: true }),
      supabase.from('parametros_documentales')
        .select('fecha_corte_convenios')
        .eq('id', 1)
        .maybeSingle(),
    ])
    if (inc.error) { setError(inc.error.message); setCarregant(false); return }
    setFitxes((inc.data as FitxaIncompleta[] | null) ?? [])
    setResum((camp.data as CampanyaFila[] | null) ?? [])
    setDataCorte((par.data as { fecha_corte_convenios: string | null } | null)?.fecha_corte_convenios ?? null)
    setCarregant(false)
  }, [])

  useEffect(() => { void carrega() }, [carrega])

  // Primero la vista (qué lista se trabaja); sobre ella, los filtros del panel y sus contadores.
  const delaVista = useMemo(() => {
    return fitxes.filter((f) => {
      // Quien ya tiene convenio vigente no es trabajo de la campaña, en ninguna vista
      // salvo la de «totes»: si sale ahí es para poder comprobarlo, no para reenviarle.
      if (f.te_conveni_vigent && vista !== 'totes') return false
      const falta = f.falta ?? []
      if (vista === 'llestes' && (f.nomes_firma_assistida || falta.length > 0)) return false
      if (vista === 'incompletes' && (f.nomes_firma_assistida || falta.length === 0)) return false
      if (vista === 'sense_correu' && !f.nomes_firma_assistida) return false
      return true
    })
  }, [fitxes, vista])
  const { files: filtrades, facetes } = useMemo(
    () => calculaFacetes(delaVista, DEF_CLIENT, DEF_CAMPANYA, fm.filtres),
    [delaVista, fm.filtres],
  )
  const visibles = useMemo(() => ordenaFiles(filtrades, COLS_FITXES, ordFitxes.ordre), [filtrades, ordFitxes.ordre])
  const resumOrdenat = useMemo(() => ordenaFiles(resum, COLS_RESUM, ordResum.ordre), [resum, ordResum.ordre])

  const etiqueta = useCallback((dim: string) => t(ETIQUETA_DIM[dim] ?? dim), [t])
  const textValor = useCallback((dim: string, valor: string | null): string => {
    if (dim === 'falta') return valor === null ? t('camp.f_complet') : t(`camp.miss_${valor}`)
    if (valor === null) return t('pf.sense_valor')
    if (dim === 'tipus') return t(`sig.model_${valor}`)
    return valor
  }, [t])
  const seccions = useMemo(
    () => seccionsDe(DEF_CAMPANYA, facetes, fm.filtres, { etiqueta, text: textValor, obertes: ['comarca'] }),
    [facetes, fm.filtres, etiqueta, textValor],
  )
  const textXip = (x: XipDef) =>
    textXipDe(x, partsXip(x, { etiqueta, text: textValor, etiquetaRang: () => t('pf.periode'), t }))

  /** Solo se puede mandar a quien tiene correo: sin él, la vía es la firma presencial. */
  const enviables = useMemo(
    () => visibles.filter((f) => !f.nomes_firma_assistida && !f.te_conveni_vigent),
    [visibles],
  )

  function commuta(clau: string) {
    setTriades((p) => {
      const nou = new Set(p)
      if (nou.has(clau)) nou.delete(clau)
      else nou.add(clau)
      return nou
    })
  }

  function triaTanda() {
    setTriades(new Set(enviables.slice(0, TANDA).map(clauDe)))
  }

  async function enviaTanda() {
    const llista = enviables.filter((f) => triades.has(clauDe(f)))
    if (llista.length === 0) return
    // Antes de crear convenios y mandar correos a organizaciones de verdad, se pregunta:
    // cuántas, de qué modelo y si los correos saldrán o los cortará el modo test (§8).
    // `getTestMode()` es fail-safe hacia «activo», así que ante la duda no promete envíos.
    const modeTest = await getTestMode()
    const models = [...new Set(llista.map((f) => f.tipo))].map((m) => t(`sig.model_${m}`)).join(', ')
    const nTest = llista.filter((f) => f.es_test).length
    const ok = await confirma({
      titol: t('camp.confirm_title', { n: llista.length }),
      descripcio: [
        t('camp.confirm_desc', { n: llista.length, models }),
        modeTest ? t('camp.confirm_test_on', { m: nTest }) : t('camp.confirm_test_off'),
      ].join('\n\n'),
      confirmar: t('camp.send_batch', { n: llista.length }),
    })
    if (!ok) return
    setEnviant(true)
    setResultats([])
    setProgres({ fetes: 0, total: llista.length })
    const sortida: Resultat[] = []

    for (const f of llista) {
      const nom = f.nom ?? '—'
      const r = await enviarConveniPerCorreu({
        tipusOrg: f.tipo_org, orgId: f.org_id, tipus: f.tipo, email: f.email, nom,
        textos: {
          assumpte: t('conv.mail_subject'), titol: t('conv.mail_title'), preheader: t('conv.mail_preheader'),
          cos: t('conv.mail_body'), boto: t('conv.mail_button'), nota: t('conv.mail_note'),
        },
        idioma: lang,
      })
      // El enlace ya existe aunque el correo no salga (modo test, dirección mala): eso no
      // es un fallo del convenio, es un fallo del envío, y se dice como tal para que el
      // dinamizador sepa que puede copiar el enlace desde el detalle en vez de repetirlo.
      sortida.push({
        clau: clauDe(f),
        nom,
        ok: r.ok,
        missatge: r.ok ? null : r.fase === 'correu' ? t('camp.res_mail_ko') : textError(t, r.error),
      })
      setProgres((p) => (p ? { ...p, fetes: p.fetes + 1 } : p))
      setResultats([...sortida])
    }

    setResultats(sortida)
    setEnviant(false)
    setProgres(null)
    setTriades(new Set())
    const be = sortida.filter((r) => r.ok).length
    // Si alguno no salió, el resumen no puede ir en verde: la lista de abajo dice cuáles.
    if (be === sortida.length) toast.success(t('camp.batch_done', { ok: be, total: sortida.length }))
    else toast.warning(t('camp.batch_done', { ok: be, total: sortida.length }))
    await carrega()
  }

  const totals = useMemo(() => {
    const t0 = { organitzacions: 0, vigents: 0, per_contrasignar: 0, pendents_firma: 0, sense_conveni: 0 }
    for (const r of resum) {
      t0.organitzacions += r.organitzacions
      t0.vigents += r.vigents
      t0.per_contrasignar += r.per_contrasignar
      t0.pendents_firma += r.pendents_firma
      t0.sense_conveni += r.sense_conveni
    }
    return t0
  }, [resum])

  const pctTotal = totals.organitzacions > 0
    ? Math.round((1000 * totals.vigents) / totals.organitzacions) / 10
    : 0

  return (
    <div className="space-y-4">
      {dialegConfirma}
      {/* ── Seguimiento ── */}
      <Card>
        <CardHeader>
          <CardTitle>{t('camp.title')}</CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">{t('camp.subtitle')}</p>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="rounded-md bg-secondary p-3 text-sm text-secondary-foreground">
            {dataCorte
              ? t('camp.cutoff', { date: dataCurta(dataCorte) })
              : t('camp.cutoff_none')}
          </p>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Xifra etiqueta={t('camp.k_orgs')} valor={String(totals.organitzacions)} />
            <Xifra etiqueta={t('camp.k_signed')} valor={`${pctTotal}%`} />
            <Xifra etiqueta={t('camp.k_tocounter')} valor={String(totals.per_contrasignar)} />
            <Xifra etiqueta={t('camp.k_none')} valor={String(totals.sense_conveni)} />
          </div>

          {carregant && <p className="text-sm text-muted-foreground">{t('c.loading')}</p>}
          {error && <p className="text-sm text-destructive">{t('c.load_error')}</p>}

          {resum.length > 0 && (
            // Criterio de las tablas (03-11-2026, AGENTS.md §2): a 360 px quedan comarca,
            // organizaciones y % firmado; el modelo y el desglose van bajo la comarca hasta
            // que tienen columna —vigentes y sin convenio desde `md`, modelo y en marcha
            // desde `lg`—.
            <>
            <SelectorOrdre id="camp-ordre-resum" className="w-full md:hidden" ordre={ordResum.ordre} onCanvi={ordResum.posa}
              perDefecte={ORDRE_RESUM}
              cols={[
                { col: 'comarca', etiqueta: t('conv.c_region') },
                { col: 'orgs', etiqueta: t('camp.c_orgs') },
                { col: 'pct', etiqueta: t('camp.c_pct') },
                { col: 'vigents', etiqueta: t('camp.c_current') },
                { col: 'en_marxa', etiqueta: t('camp.c_pending') },
                { col: 'sense', etiqueta: t('camp.c_none') },
                { col: 'model', etiqueta: t('conv.c_model') },
              ]} />
            <Table data-testid="camp-taula-resum">
              <TableHeader>
                <TableRow>
                  <CapOrdenable col="model" ordre={ordResum.ordre} onAlterna={ordResum.alterna} className="hidden lg:table-cell">{t('conv.c_model')}</CapOrdenable>
                  <CapOrdenable col="comarca" ordre={ordResum.ordre} onAlterna={ordResum.alterna}>{t('conv.c_region')}</CapOrdenable>
                  <CapOrdenable col="orgs" ordre={ordResum.ordre} onAlterna={ordResum.alterna}>{t('camp.c_orgs')}</CapOrdenable>
                  <CapOrdenable col="vigents" ordre={ordResum.ordre} onAlterna={ordResum.alterna} className="hidden md:table-cell">{t('camp.c_current')}</CapOrdenable>
                  <CapOrdenable col="en_marxa" ordre={ordResum.ordre} onAlterna={ordResum.alterna} className="hidden lg:table-cell">{t('camp.c_pending')}</CapOrdenable>
                  <CapOrdenable col="sense" ordre={ordResum.ordre} onAlterna={ordResum.alterna} className="hidden md:table-cell">{t('camp.c_none')}</CapOrdenable>
                  <CapOrdenable col="pct" ordre={ordResum.ordre} onAlterna={ordResum.alterna}>{t('camp.c_pct')}</CapOrdenable>
                </TableRow>
              </TableHeader>
              <TableBody>
                {resumOrdenat.map((r) => {
                  const enMarxa = enMarxaDe(r)
                  return (
                    <TableRow key={`${r.tipo}-${r.comarca}`}>
                      <TableCell className="hidden text-center lg:table-cell">
                        <Badge variant="outline" className="whitespace-normal">{t(`sig.model_${r.tipo}`)}</Badge>
                      </TableCell>
                      <TableCell>
                        <span className="font-medium">{r.comarca}</span>
                        <span className="block text-xs text-muted-foreground lg:hidden">{t(`sig.model_${r.tipo}`)}</span>
                        {/* El desglose que esconden las columnas: «en marxa» tiene columna
                            desde `lg`, vigentes y sin convenio desde `md`. El «·» va delante
                            de los que se esconden antes, para que nunca quede colgando. */}
                        <span className="block text-xs text-muted-foreground tabular-nums lg:hidden">
                          {t('camp.c_pending')}: {enMarxa}
                          <span className="md:hidden">
                            {' · '}{t('camp.c_current')}: {r.vigents}
                            {' · '}{t('camp.c_none')}: {r.sense_conveni}
                          </span>
                        </span>
                      </TableCell>
                      <TableCell className="text-center tabular-nums">{r.organitzacions}</TableCell>
                      <TableCell className="hidden text-center tabular-nums md:table-cell">{r.vigents}</TableCell>
                      <TableCell className="hidden text-center tabular-nums lg:table-cell">{enMarxa}</TableCell>
                      <TableCell className="hidden text-center tabular-nums md:table-cell">{r.sense_conveni}</TableCell>
                      <TableCell className="text-center tabular-nums whitespace-nowrap">{r.pct_vigent ?? 0}%</TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
            </>
          )}
        </CardContent>
      </Card>

      {/* ── Fichas y envío por tandas ── */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t('camp.list_title')}</CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">{t('camp.list_subtitle')}</p>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* La vista no es un filtro: cambia qué lista se trabaja. Por eso no va al panel. */}
          <div className="space-y-1.5 sm:w-72">
            <Label htmlFor="camp-vista">{t('camp.f_view')}</Label>
            <Desplegable id="camp-vista" value={vista} onChange={(v) => setVista(v as Vista)}
              opcions={VISTES.map((v) => ({ valor: v.valor, text: t(v.clau) }))} data-testid="camp-vista" />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" className="h-11 whitespace-normal md:h-8"
              disabled={enviant || enviables.length === 0} onClick={triaTanda}>
              {t('camp.pick_batch', { n: TANDA })}
            </Button>
            <BotoAmbMotiu className="h-11 whitespace-normal md:h-8"
              disabled={enviant || triades.size === 0 || !!motiuEmail}
              motiu={motiuEmail ? t(motiuEmail) : undefined} onClick={() => void enviaTanda()}>
              {enviant && <Loader2 className="size-4 animate-spin" />}
              {t('camp.send_batch', { n: triades.size })}
            </BotoAmbMotiu>
            {progres && (
              <span className="text-sm tabular-nums text-muted-foreground">
                {t('camp.progress', { done: progres.fetes, total: progres.total })}
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground">{t('camp.test_note')}</p>

          {resultats.length > 0 && (
            <div className="space-y-1 rounded-md border p-3">
              <p className="text-sm font-medium">{t('camp.results')}</p>
              {resultats.map((r) => (
                <p key={r.clau} className={`text-xs ${r.ok ? 'text-exito' : 'text-error'}`}>
                  {r.nom} · {r.ok ? t('camp.res_ok') : (r.missatge ?? t('camp.res_ko'))}
                </p>
              ))}
            </div>
          )}

          <LlistatAmbFiltres
            id="camp-pf"
            clauPanell={CLAU_FILTRES}
            fm={fm}
            seccions={seccions}
            textXip={textXip}
            cerca={{ placeholder: t('camp.search'), testid: 'camp-cerca' }}
            n={carregant ? null : visibles.length}
            total={delaVista.length}
            eines={
              ampleTaula > 0 && ampleTaula < AMPLE_TOTES && <SelectorOrdre id="camp-ordre" className="w-full min-w-0 sm:w-72" ordre={ordFitxes.ordre} onCanvi={ordFitxes.posa}
                perDefecte={ORDRE_FITXES}
                cols={[
                  { col: 'org', etiqueta: t('conv.c_org') },
                  { col: 'falta', etiqueta: t('camp.c_missing') },
                  { col: 'model', etiqueta: t('conv.c_model') },
                  { col: 'comarca', etiqueta: t('conv.c_region') },
                ]} />
            }
          >
          <div ref={refTaula} className="@container">
          {visibles.length === 0
            ? <p className="text-sm text-muted-foreground">{t('camp.list_empty')}</p>
            : (
              // Criterio de las tablas (03-11-2026, AGENTS.md §2): a 360 px quedan la casilla,
              // la organización (con su correo debajo), el estado de la ficha y la acción; el
              // modelo tiene columna desde `lg` y la comarca desde `xl`, y hasta entonces van
              // bajo el correo.
              <Table data-testid="camp-taula">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10"><span className="sr-only">{t('camp.c_pick')}</span></TableHead>
                    <CapOrdenable col="org" ordre={ordFitxes.ordre} onAlterna={ordFitxes.alterna}>{t('conv.c_org')}</CapOrdenable>
                    <CapOrdenable col="model" ordre={ordFitxes.ordre} onAlterna={ordFitxes.alterna} className="hidden @xl:table-cell">{t('conv.c_model')}</CapOrdenable>
                    <CapOrdenable col="comarca" ordre={ordFitxes.ordre} onAlterna={ordFitxes.alterna} className="hidden @4xl:table-cell">{t('conv.c_region')}</CapOrdenable>
                    <CapOrdenable col="falta" ordre={ordFitxes.ordre} onAlterna={ordFitxes.alterna}>{t('camp.c_missing')}</CapOrdenable>
                    <TableHead className="w-15 @sm:w-22">
                      <span className="sr-only @sm:not-sr-only">{t('doc.c_actions')}</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibles.map((f) => {
                    const clau = clauDe(f)
                    const falta = f.falta ?? []
                    return (
                      <TableRow key={clau}>
                        <TableCell>
                          <Casella
                            aria-label={f.nom ?? clau}
                            disabled={f.nomes_firma_assistida || f.te_conveni_vigent || enviant}
                            checked={triades.has(clau)}
                            onChange={() => commuta(clau)}
                          />
                        </TableCell>
                        <TableCell>
                          {/* Tabla de SELECCIÓN: la fila no navega (se perdería lo marcado); el
                              título sí es enlace a la ficha, como el ojo (§2, «Tablas»). */}
                          <TitolFila to={`/equip/entitats/${f.org_id}`}>{f.nom ?? '—'}</TitolFila>
                          {f.es_test && <Badge className="ml-2 bg-secondary text-secondary-foreground">{t('camp.badge_test')}</Badge>}
                          {/* `wrap-anywhere`: el correo es una sola palabra y, en una tabla de
                              ancho automático, solo así deja de imponer su ancho. */}
                          <span className="block text-xs wrap-anywhere text-muted-foreground">{f.email ?? t('camp.no_mail')}</span>
                          {/* La comarca tiene columna en `xl` y el modelo en `lg`: el «·» va
                              delante del modelo para que nunca quede colgando. */}
                          <span className="block text-xs text-muted-foreground @4xl:hidden">
                            {f.comarca}
                            <span className="@xl:hidden">{f.comarca ? ' · ' : ''}{t(`sig.model_${f.tipo}`)}</span>
                          </span>
                        </TableCell>
                        <TableCell className="hidden text-center @xl:table-cell">
                          <Badge variant="outline" className="whitespace-normal">{t(`sig.model_${f.tipo}`)}</Badge>
                        </TableCell>
                        <TableCell className="hidden text-muted-foreground @4xl:table-cell">{f.comarca ?? '—'}</TableCell>
                        <TableCell className="text-center">
                          <div className="flex flex-wrap items-center justify-center gap-1">
                            {f.te_conveni_vigent && (
                              <Badge className="whitespace-normal bg-exito-fondo text-exito">{t('camp.has_current')}</Badge>
                            )}
                            {f.nomes_firma_assistida && (
                              <Badge className="whitespace-normal bg-aviso-fondo text-aviso">{t('camp.only_assisted')}</Badge>
                            )}
                            {falta.filter((x) => x !== 'correu').map((x) => (
                              <Badge key={x} variant="outline" className="whitespace-normal">{t(`camp.miss_${x}`)}</Badge>
                            ))}
                            {!f.te_conveni_vigent && !f.nomes_firma_assistida && falta.length === 0 && (
                              <span className="text-xs text-muted-foreground">{t('camp.ready')}</span>
                            )}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col items-center justify-center gap-1 @sm:flex-row">
                            <BotoIcona
                              icona={Eye}
                              etiqueta={t('camp.a_open_record')}
                              onClick={() => navigate(`/equip/entitats/${f.org_id}`)}
                            />
                          </div>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            )}
          </div>
          </LlistatAmbFiltres>
        </CardContent>
      </Card>
    </div>
  )
}

/** Una cifra del seguimiento. Mismo patrón que los KPI del Dashboard. */
function Xifra({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div className="rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">{etiqueta}</p>
      <p className="text-xl tabular-nums font-titulos">{valor}</p>
    </div>
  )
}

// Listado de convenios del equipo.
//
// Los filtros son los tres con los que se reparte el trabajo de la campaña (§3.2.6): el
// **estado** dice qué hay que hacer hoy (contrafirmar lo firmado, insistir en lo pendiente),
// el **modelo** separa a quien dona de quien recibe y de quien compra, y la **comarca** es
// como se reparten los dinamizadores. Se filtra en cliente, sobre lo ya cargado, igual que
// `OffersList` y `Entitats`: son cientos de filas, no cientos de miles (deuda §12.5).
//
// Filtros unificados (01-12-2026): los tres desplegables pasan al panel lateral
// (`LlistatAmbFiltres`, multiselección con contadores de `calculaFacetes`), con un periodo
// sobre la fecha que enseña la tabla; el buscador sigue a la vista. Se recuerdan en este
// navegador (`equip-convenis`; antes no se recordaban, no hay nada que migrar). La tabla
// ordena por columna (`CapOrdenable`); el orden de entrada es el de siempre, el de alta
// más reciente primero (`ORDRE_DEFECTE`: ninguna columna lo enseña).
//
// La comarca no está en `convenios`: sale de la ficha (`area_geografica`), que se pide
// **solo de los ids que salen en pantalla**, como en `Albarans`. Traerse las 343 fichas
// para poner una comarca en 12 filas sería cometer la deuda a propósito.

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useNavigate } from 'react-router'
import { Eye } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useT } from '../../lib/i18n'
import { cn } from '../../lib/utils'
import { avuiLocal } from '../../lib/format'
import { dataCurta } from '../../lib/albarans'
import { ESTATS_CONVENI, TIPUS_CONVENI, estilEstatConveni, nomOrganitzacio } from '../../lib/convenis'
import type { DefinicioFiltres, XipDef } from '../../lib/filtresDef'
import { calculaFacetes, type DefClient } from '../../lib/facetesClient'
import { partsXip, periodeDe, seccionsDe, textXipDe } from '../../lib/seccionsFiltres'
import { ordenaFiles, type ColOrdre, type Ordre } from '../../lib/ordreTaula'
import { useFiltresMultiples } from '../../hooks/useFiltresMultiples'
import { useOrdreTaula } from '../../hooks/useOrdreTaula'
import { useAmpleElement } from '../../hooks/useAmpleElement'
import type { ConvenioEstado, ConvenioTipo } from '../../types'
import BotoIcona from '../../components/BotoIcona'
import { FilaClicable } from '../../components/FilaClicable'
import LlistatAmbFiltres from '../../components/filtres/LlistatAmbFiltres'
import CapOrdenable from '../../components/taula/CapOrdenable'
import SelectorOrdre from '../../components/taula/SelectorOrdre'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'

interface Fila {
  id: string
  tipo: ConvenioTipo
  tipo_org: 'productor' | 'entidad'
  productor_id: string | null
  entidad_id: string | null
  numero_completo: string | null
  estado: ConvenioEstado
  idioma: string
  datos_org: Record<string, unknown> | null
  enviado_at: string | null
  firmado_at: string | null
  contrafirmado_at: string | null
  created_at: string
}

interface Org { nom: string; comarca: string | null }

/** Lo recordado en este navegador (`redestina-filtres:equip-convenis:v2`). */
const CLAU_FILTRES = 'equip-convenis'

/** Los filtros del panel. La fecha es la que enseña la tabla (contrafirma › firma › envío › alta). */
const DEF_CONVENIS: DefinicioFiltres = {
  dimensions: [
    { clau: 'estat', tipus: 'tancada', valors: ESTATS_CONVENI },
    { clau: 'tipus', tipus: 'tancada', valors: TIPUS_CONVENI },
    { clau: 'comarca', tipus: 'oberta' },
  ],
}

/** El nombre de cada dimensión (cabecera de la sección y del chip). */
const ETIQUETA_DIM: Record<string, string> = {
  estat: 'conv.f_status', tipus: 'conv.f_model', comarca: 'conv.f_region',
}

/**
 * El orden de entrada: el de la consulta (alta más reciente primero). Ninguna columna lo
 * enseña, así que es una columna que no existe: `ordenaFiles` deja el orden original.
 */
const ORDRE_DEFECTE: Ordre = { col: 'defecte', dir: 'asc' }

/** Desde este ancho del contenedor (`@4xl` = 56rem) se ven todas las columnas; por debajo, «Ordena» como desplegable. */
const AMPLE_TOTES = 896

/** La fecha que enseña la fila. */
function dataFila(f: Fila): string {
  return f.contrafirmado_at ?? f.firmado_at ?? f.enviado_at ?? f.created_at
}

/**
 * Lo que una columna escondida por ancho deja de enseñar, en una línea bajo la organización
 * (criterio de las tablas, 03-11-2026, AGENTS.md §2; la misma pieza que `equip/Documents`).
 * Las piezas van de la que tiene columna MÁS TARDE a la que antes: cada una lleva su «·»
 * delante y, al esconderse las últimas, nunca queda un separador colgando.
 */
type Peca = { text: ReactNode; fins: 'md' | 'lg' | 'xl' }
// Por ancho del CONTENEDOR (`@container`), no de la ventana: el panel de filtros abierto se come
// 256 px que la ventana no ve. `@sm` ≈ la ventana `md` (con el menú lateral), `@xl` ≈ `lg`, `@4xl` ≈ `xl`.
const AMAGA: Record<Peca['fins'], string> = { md: '@sm:hidden', lg: '@xl:hidden', xl: '@4xl:hidden' }
const RANG: Record<Peca['fins'], number> = { xl: 0, lg: 1, md: 2 }

function Secundari({ peces }: { peces: Peca[] }) {
  const visibles = peces
    .filter((p) => p.text !== null && p.text !== undefined && p.text !== '')
    .sort((a, b) => RANG[a.fins] - RANG[b.fins])
  if (visibles.length === 0) return null
  return (
    <span className={cn('block text-xs text-muted-foreground', AMAGA[visibles[0].fins])}>
      {visibles.map((p, i) => (
        <span key={i} className={AMAGA[p.fins]}>{i > 0 && ' · '}{p.text}</span>
      ))}
    </span>
  )
}

export default function Convenis() {
  const { t } = useT()
  const navigate = useNavigate()
  const [files, setFiles] = useState<Fila[]>([])
  const [orgs, setOrgs] = useState<Record<string, Org>>({})
  const [carregant, setCarregant] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const fm = useFiltresMultiples(CLAU_FILTRES, DEF_CONVENIS)
  const [refTaula, ampleTaula] = useAmpleElement()

  const carrega = useCallback(async () => {
    // ⚠️ La lista de columnas va en UN literal (§7, deuda 46): partida, supabase-js pierde
    // el tipo de la fila y deja de compilar.
    const { data, error: err } = await supabase
      .from('convenios')
      .select('id, tipo, tipo_org, productor_id, entidad_id, numero_completo, estado, idioma, datos_org, enviado_at, firmado_at, contrafirmado_at, created_at')
      .order('created_at', { ascending: false })
    if (err) return { llista: [] as Fila[], err }
    return { llista: (data as Fila[] | null) ?? [], err: null }
  }, [])

  useEffect(() => {
    let viu = true
    void (async () => {
      const { llista, err } = await carrega()
      if (!viu) return
      if (err) { setError(err.message); setCarregant(false); return }
      setFiles(llista)

      const idsProd = [...new Set(llista.map((f) => f.productor_id).filter((v): v is string => !!v))]
      const idsEnt = [...new Set(llista.map((f) => f.entidad_id).filter((v): v is string => !!v))]
      const [prod, ent] = await Promise.all([
        idsProd.length
          ? supabase.from('productores').select('id, name, empresa, area_geografica').in('id', idsProd)
          : Promise.resolve({ data: [] }),
        idsEnt.length
          ? supabase.from('entidades').select('id, nombre, area_geografica').in('id', idsEnt)
          : Promise.resolve({ data: [] }),
      ])
      if (!viu) return

      const mapa: Record<string, Org> = {}
      for (const p of (prod.data ?? []) as { id: string; name: string | null; empresa: string | null; area_geografica: string | null }[]) {
        mapa[p.id] = { nom: p.empresa || p.name || '—', comarca: p.area_geografica }
      }
      for (const e of (ent.data ?? []) as { id: string; nombre: string | null; area_geografica: string | null }[]) {
        mapa[e.id] = { nom: e.nombre || '—', comarca: e.area_geografica }
      }
      setOrgs(mapa)
      setCarregant(false)
    })()
    return () => { viu = false }
  }, [carrega])

  const orgDe = useCallback((f: Fila): Org => {
    const id = f.productor_id ?? f.entidad_id
    return (id ? orgs[id] : undefined) ?? { nom: '—', comarca: null }
  }, [orgs])

  /** El nombre que enseña la fila (y por el que se ordena y se busca). */
  const nomDe = useCallback((f: Fila): string => {
    const o = orgDe(f)
    return o.nom !== '—' ? o.nom : nomOrganitzacio(f.datos_org, null)
  }, [orgDe])

  // --- Filtros: el extractor de cada dimensión (la comarca, de la ficha) ---------------------
  const defClient = useMemo<DefClient<Fila>>(() => ({
    dims: [
      { clau: 'estat', valor: (f) => f.estado },
      { clau: 'tipus', valor: (f) => f.tipo },
      { clau: 'comarca', valor: (f) => orgDe(f).comarca },
    ],
    rangs: [{ clau: 'periode', data: dataFila }],
    cerca: (f) => {
      const o = orgDe(f)
      return [f.numero_completo, o.nom, o.comarca, nomOrganitzacio(f.datos_org, null)]
    },
  }), [orgDe])
  const { files: filtrades, facetes } = useMemo(
    () => calculaFacetes(files, defClient, DEF_CONVENIS, fm.filtres),
    [files, defClient, fm.filtres],
  )

  // --- Orden por columna ------------------------------------------------------------------------
  const cols = useMemo<ColOrdre<Fila>[]>(() => [
    { col: 'numero', tipus: 'text', valor: (f) => f.numero_completo },
    { col: 'org', tipus: 'text', valor: nomDe },
    { col: 'model', tipus: 'text', valor: (f) => t(`sig.model_${f.tipo}`) },
    { col: 'comarca', tipus: 'text', valor: (f) => orgDe(f).comarca },
    // El estado, en el orden del circuito (no alfabético).
    { col: 'estat', tipus: 'nombre', primer: 'asc', valor: (f) => ESTATS_CONVENI.indexOf(f.estado) },
    { col: 'data', tipus: 'data', valor: dataFila },
  ], [t, nomDe, orgDe])
  const ot = useOrdreTaula({ cols, perDefecte: ORDRE_DEFECTE })
  const visibles = useMemo(() => ordenaFiles(filtrades, cols, ot.ordre), [filtrades, cols, ot.ordre])

  // --- Textos del panel y de los chips ----------------------------------------------------------
  const etiqueta = useCallback((dim: string) => t(ETIQUETA_DIM[dim] ?? dim), [t])
  const textValor = useCallback((dim: string, valor: string | null): string => {
    if (valor === null) return t('pf.sense_valor')
    if (dim === 'estat') return t(`conv.st_${valor}`)
    if (dim === 'tipus') return t(`sig.model_${valor}`)
    return valor
  }, [t])
  const seccions = useMemo(
    () => seccionsDe(DEF_CONVENIS, facetes, fm.filtres, { etiqueta, text: textValor, obertes: ['estat'] }),
    [facetes, fm.filtres, etiqueta, textValor],
  )
  const textXip = (x: XipDef) =>
    textXipDe(x, partsXip(x, { etiqueta, text: textValor, etiquetaRang: () => t('conv.c_date'), t }))
  const periode = periodeDe(DEF_CONVENIS, fm, 'periode', { t, etiqueta: t('conv.c_date'), rapids: true, avui: avuiLocal() })

  const cap = (col: string, text: string, className?: string) => (
    <CapOrdenable col={col} ordre={ot.ordre} onAlterna={ot.alterna} className={className}>{text}</CapOrdenable>
  )

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <CardTitle>{t('conv.title')}</CardTitle>
          <Button asChild variant="outline" className="h-11 whitespace-normal md:h-8">
            <Link to="/equip/convenis/campanya">{t('conv.go_campaign')}</Link>
          </Button>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">{t('conv.subtitle')}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <LlistatAmbFiltres
          id="conv-pf"
          clauPanell={CLAU_FILTRES}
          fm={fm}
          seccions={seccions}
          textXip={textXip}
          periodes={[periode]}
          cerca={{ placeholder: t('conv.search'), testid: 'conv-cerca' }}
          n={carregant || error ? null : visibles.length}
          total={files.length}
          eines={
            ampleTaula > 0 && ampleTaula < AMPLE_TOTES && <SelectorOrdre id="conv-ordre" className="w-full min-w-0 sm:w-72" ordre={ot.ordre} onCanvi={ot.posa}
              perDefecte={ORDRE_DEFECTE}
              cols={[
                { col: 'org', etiqueta: t('conv.c_org') },
                { col: 'estat', etiqueta: t('conv.c_status') },
                { col: 'data', etiqueta: t('conv.c_date') },
                { col: 'numero', etiqueta: t('conv.c_number') },
                { col: 'model', etiqueta: t('conv.c_model') },
                { col: 'comarca', etiqueta: t('conv.c_region') },
              ]} />
          }
        >
        <div ref={refTaula} className="@container space-y-3">
        {carregant && <p className="text-sm text-muted-foreground">{t('c.loading')}</p>}
        {error && <p className="text-sm text-destructive">{t('c.load_error')}</p>}

        {!carregant && !error && (
          visibles.length === 0
            ? <p className="text-sm text-muted-foreground">{t(files.length === 0 ? 'conv.empty' : 'conv.no_match')}</p>
            : (
              // Criterio de las tablas (03-11-2026, AGENTS.md §2): a 360 px quedan
              // organización, estado y acción; lo demás va bajo la organización hasta que
              // tiene columna —número desde `md`, modelo y fecha desde `lg`, comarca en `xl`—.
              <Table data-testid="conv-taula">
                <TableHeader>
                  <TableRow>
                    {cap('numero', t('conv.c_number'), 'hidden @sm:table-cell')}
                    {cap('org', t('conv.c_org'))}
                    {cap('model', t('conv.c_model'), 'hidden @xl:table-cell')}
                    {cap('comarca', t('conv.c_region'), 'hidden @4xl:table-cell')}
                    {cap('estat', t('conv.c_status'))}
                    {cap('data', t('conv.c_date'), 'hidden @xl:table-cell')}
                    <TableHead className="w-15 @sm:w-22">
                      <span className="sr-only @sm:not-sr-only">{t('doc.c_actions')}</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibles.map((f) => {
                    const o = orgDe(f)
                    const ruta = `/equip/convenis/${f.id}`
                    const numero = f.numero_completo ?? t('conv.no_number')
                    const data = dataCurta(dataFila(f))
                    return (
                      <FilaClicable key={f.id} to={ruta}>
                        <TableCell className="hidden text-center font-medium tabular-nums @sm:table-cell">
                          {numero}
                        </TableCell>
                        {/* La organización ACTUAL, que es por lo que se busca; la razón social
                            con la que se firmó, debajo, solo si es otra cosa. Enlaza al
                            detalle, como el icono de la última columna. */}
                        <TableCell>
                          <Link to={ruta} className="font-medium text-primary hover:underline">
                            {o.nom !== '—' ? o.nom : nomOrganitzacio(f.datos_org, null)}
                          </Link>
                          {o.nom !== '—' && nomOrganitzacio(f.datos_org, o.nom) !== o.nom && (
                            <span className="block text-xs text-muted-foreground">{nomOrganitzacio(f.datos_org, o.nom)}</span>
                          )}
                          <Secundari peces={[
                            { text: o.comarca, fins: 'xl' },
                            { text: t(`sig.model_${f.tipo}`), fins: 'lg' },
                            { text: data, fins: 'lg' },
                            { text: numero, fins: 'md' },
                          ]} />
                        </TableCell>
                        <TableCell className="hidden text-center @xl:table-cell">
                          <Badge variant="outline" className="whitespace-normal">{t(`sig.model_${f.tipo}`)}</Badge>
                        </TableCell>
                        <TableCell className="hidden text-muted-foreground @4xl:table-cell">{o.comarca ?? '—'}</TableCell>
                        <TableCell className="text-center">
                          <Badge className={`whitespace-normal ${estilEstatConveni(f.estado)}`}>{t(`conv.st_${f.estado}`)}</Badge>
                        </TableCell>
                        <TableCell className="hidden text-center whitespace-nowrap text-muted-foreground @xl:table-cell">
                          {data}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col items-center justify-center gap-1 @sm:flex-row">
                            <BotoIcona icona={Eye} etiqueta={t('conv.a_open')} onClick={() => navigate(ruta)} />
                          </div>
                        </TableCell>
                      </FilaClicable>
                    )
                  })}
                </TableBody>
              </Table>
            )
        )}
        </div>
        </LlistatAmbFiltres>
      </CardContent>
    </Card>
  )
}

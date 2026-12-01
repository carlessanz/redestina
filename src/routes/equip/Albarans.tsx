// Listado de albaranes del equipo.
//
// Lee `v_albaranes_bandeja`, que es una vista con `security_invoker`: no es un agujero en
// la RLS, evalúa las políticas de quien consulta. Aquí siempre consulta el equipo, pero eso
// importa porque la misma vista la usa la bandeja de documentos.
//
// Desde la fase 3 de los puntos 4-6 (20270608100100) una donación tiene un REC por recogida, y
// validar la recogida emite y concilia su ENT y su REC en un acto: lo normal es que un albarán
// pase de borrador a conciliado sin pararse en las pestañas de en medio. Lo que queda en ellas
// son las excepciones (espigoladas y el circuito heredado). La lista va por fecha, la más
// reciente primero, y cada fila enlaza a su oferta.
//
// Las pestañas siguen el circuito, no el alfabeto: un albarán nace en BORRADOR (lo crea el
// trigger al canalizar), se EMITE con número, se marca ENTREGAT cuando la recogida se ha
// hecho —y ahí sale el enlace de confirmación—, la otra parte lo CONFIRMA y el equipo lo
// CONCILIA. Cada pestaña es una parada de ese camino y, sobre todo, una cosa que alguien
// tiene que hacer hoy. «Pendents de confirmar» va ordenada por días de espera porque es la
// única que se resuelve sola con el tiempo… o no se resuelve nunca.
//
// Flechas en la cabecera (01-12-2026): un orden para las cinco pestañas, en la URL (`?ordre=col.dir`).
// Al entrar no hay ninguna columna activa: cada pestaña conserva su orden de siempre (por fecha;
// «Pendents de confirmar», por días de espera). Por debajo de `xl`, el desplegable «Ordena».

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { Eye } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useT } from '../../lib/i18n'
import { filtraCerca } from '../../lib/cerca'
import { useCerca } from '../../hooks/useCerca'
import { useOrdreTaula } from '../../hooks/useOrdreTaula'
import { ordenaFiles, type ColOrdre, type Ordre } from '../../lib/ordreTaula'
import { dataCurta, estilEstatAlbara, kg } from '../../lib/albarans'
import type { AlbaranBandeja } from '../../lib/albarans'
import BotoIcona from '../../components/BotoIcona'
import { FilaClicable } from '../../components/FilaClicable'
import CapOrdenable from '../../components/taula/CapOrdenable'
import SelectorOrdre from '../../components/taula/SelectorOrdre'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'

type Noms = Record<string, string>

/** Los kilos que se enseñan: el mejor dato que haya (validados → confirmados → neto → previstos). */
const kilosDe = (f: AlbaranBandeja) => f.kg_validados ?? f.kg_confirmados ?? f.kg_neto ?? f.kg_previstos
/** Los estados en el orden del circuito (ordenar por «Estat» sigue el camino, no el alfabeto). */
const ORDRE_ESTATS = ['borrador', 'emitido', 'entregado', 'confirmado', 'conciliado', 'anulado', 'rectificado']
/** El de cada pestaña: no es ninguna columna, así que ninguna flecha sale activa al entrar. */
const ORDRE_DEFECTE: Ordre = { col: 'defecte', dir: 'asc' }

export default function Albarans() {
  const { t } = useT()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const PESTANYES = ['tots', 'esborranys', 'pendents', 'conciliar', 'tancats'] as const
  const tabParam = params.get('tab')
  const tab = (PESTANYES as readonly string[]).includes(tabParam ?? '') ? (tabParam as string) : 'tots'
  const [files, setFiles] = useState<AlbaranBandeja[]>([])
  const [productors, setProductors] = useState<Noms>({})
  const [entitats, setEntitats] = useState<Noms>({})
  // Canalizaciones y ofertas con una diferencia de kilos declarada por la receptora
  // (17-10-2026): sus albaranes llevan la marca «Incidència» hasta que se concilian.
  const [incidencies, setIncidencies] = useState<{ canals: Set<string>; ofertes: Set<string> }>(
    { canals: new Set(), ofertes: new Set() })
  const [carregant, setCarregant] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const { cerca, setCerca, q } = useCerca()

  const carrega = useCallback(async () => {
    // ⚠️ La lista de columnas va en UN literal (§7, deuda 46): partida, supabase-js pierde
    // el tipo de la fila y deja de compilar.
    const { data, error: err } = await supabase
      .from('v_albaranes_bandeja')
      .select('id, tipo, numero_completo, estado, ejercicio, excedente_id, espigolada_id, canalizacion_id, id_excedente, producto, productor_id, entidad_id, codigo_lote, emitido_at, entregado_at, confirmado_at, conciliado_at, rechazo, kg_previstos, kg_neto, kg_confirmados, kg_validados, dias_esperando')
      // Por fecha, el más reciente primero (fase 3 de los puntos 4-6). La vista no expone
      // `created_at`: manda lo emitido. Los borradores van al final: desde que la validación de
      // la recogida emite y concilia en un acto, un borrador es una recogida que aún no se ha
      // hecho, no trabajo de esta pantalla (lo cuenta «Esborranys» y su cola del tablero).
      .order('emitido_at', { ascending: false, nullsFirst: false })
      .order('numero_completo', { ascending: false, nullsFirst: false })

    if (err) return { llista: [] as AlbaranBandeja[], err }
    return { llista: (data as AlbaranBandeja[] | null) ?? [], err: null }
  }, [])

  useEffect(() => {
    let viu = true
    void (async () => {
      const { llista, err } = await carrega()
      if (!viu) return
      if (err) { setError(err.message); setCarregant(false); return }
      setFiles(llista)

      // Los nombres se piden SOLO de los ids que salen en pantalla. Traerse las 343 fichas
      // de productor para poner un nombre en 12 filas es exactamente la deuda §12.5, y aquí
      // no hace falta cometerla: el listado ya sabe a quién necesita.
      const idsProd = [...new Set(llista.map((f) => f.productor_id).filter((v): v is string => !!v))]
      const idsEnt = [...new Set(llista.map((f) => f.entidad_id).filter((v): v is string => !!v))]

      const [prod, ent, inc] = await Promise.all([
        idsProd.length
          ? supabase.from('productores').select('id, name, empresa').in('id', idsProd)
          : Promise.resolve({ data: [] }),
        idsEnt.length
          ? supabase.from('entidades').select('id, nombre').in('id', idsEnt)
          : Promise.resolve({ data: [] }),
        supabase.from('canalizaciones').select('id, excedente_id').not('incidencia_recollida', 'is', null),
      ])
      if (!viu) return

      const mapaProd: Noms = {}
      for (const p of (prod.data ?? []) as { id: string; name: string | null; empresa: string | null }[]) {
        mapaProd[p.id] = p.empresa || p.name || '—'
      }
      const mapaEnt: Noms = {}
      for (const e of (ent.data ?? []) as { id: string; nombre: string | null }[]) {
        mapaEnt[e.id] = e.nombre || '—'
      }
      const ambInc = (inc.data ?? []) as { id: string; excedente_id: string | null }[]
      setIncidencies({
        canals: new Set(ambInc.map((c) => c.id)),
        ofertes: new Set(ambInc.map((c) => c.excedente_id).filter((v): v is string => !!v)),
      })
      setProductors(mapaProd)
      setEntitats(mapaEnt)
      setCarregant(false)
    })()
    return () => { viu = false }
  }, [carrega])

  const contraparte = useCallback((f: AlbaranBandeja): string => {
    if (f.tipo === 'REC') return f.productor_id ? (productors[f.productor_id] ?? '—') : '—'
    return f.entidad_id ? (entitats[f.entidad_id] ?? '—') : '—'
  }, [productors, entitats])

  // Las columnas que ordenan. La contraparte se lee del nombre que se pinta (las fichas llegan después).
  const cols = useMemo((): ColOrdre<AlbaranBandeja>[] => [
    { col: 'numero', tipus: 'text', valor: (f) => f.numero_completo },
    { col: 'tipus', tipus: 'text', valor: (f) => f.tipo },
    { col: 'contrapart', tipus: 'text', valor: (f) => { const n = contraparte(f); return n === '—' ? null : n } },
    { col: 'producte', tipus: 'text', valor: (f) => f.producto },
    { col: 'kg', tipus: 'nombre', valor: kilosDe },
    { col: 'estat', tipus: 'nombre', primer: 'asc', valor: (f) => ORDRE_ESTATS.indexOf(f.estado) },
    { col: 'espera', tipus: 'nombre', valor: (f) => f.dias_esperando },
  ], [contraparte])
  const ord = useOrdreTaula({ cols, perDefecte: ORDRE_DEFECTE, url: 'ordre' })

  /** ¿Este albarán espera la revisión de una diferencia declarada por la receptora? */
  const teIncidencia = (f: AlbaranBandeja): boolean => {
    if (f.estado === 'conciliado' || f.estado === 'anulado' || f.estado === 'rectificado') return false
    // Un REC propio (fase 3) es de UNA recogida: la incidencia es la de su canalización.
    if (f.tipo === 'REC' && f.canalizacion_id) return incidencies.canals.has(f.canalizacion_id)
    if (f.tipo === 'REC') return !f.espigolada_id && !!f.excedente_id && incidencies.ofertes.has(f.excedente_id)
    return !!f.canalizacion_id && incidencies.canals.has(f.canalizacion_id)
  }

  const grups = useMemo(() => {
    const tots = filtraCerca(files, q,
      (f) => [f.numero_completo, f.tipo, f.id_excedente, f.producto, f.codigo_lote, contraparte(f)])
    // Con una columna elegida, todas las pestañas por ella; si no, el orden de cada una.
    const o = (llista: AlbaranBandeja[]) => ordenaFiles(llista, cols, ord.ordre)
    return {
      tots: o(tots),
      esborranys: o(tots.filter((f) => f.estado === 'borrador')),
      // Ordenados por espera: quien lleva más días sin contestar es quien bloquea el cierre.
      pendents: o(tots
        .filter((f) => f.estado === 'entregado')
        .sort((a, b) => (b.dias_esperando ?? 0) - (a.dias_esperando ?? 0))),
      perConciliar: o(tots.filter((f) => f.estado === 'entregado' || f.estado === 'confirmado')),
      tancats: o(tots.filter((f) => f.estado === 'conciliado')),
    }
  }, [files, q, contraparte, cols, ord.ordre])

  function taula(llista: AlbaranBandeja[], buitKey: string) {
    if (llista.length === 0) return <p className="text-sm text-muted-foreground">{t(buitKey)}</p>
    // El criterio de las tablas (03-11-2026, AGENTS.md §2): cabe sin scroll horizontal. En
    // móvil quedan el número (enlazado al detalle, con el tipo al lado y la contraparte y el
    // producto debajo), el estado (con la espera debajo) y la acción; los kilos salen desde
    // `sm`, la contraparte y la espera desde `lg`, y el tipo y el producto desde `xl`.
    return (
      <Table>
        <TableHeader>
          <TableRow>
            <CapOrdenable col="numero" ordre={ord.ordre} onAlterna={ord.alterna}>{t('alb.c_number')}</CapOrdenable>
            <CapOrdenable col="tipus" ordre={ord.ordre} onAlterna={ord.alterna} className="hidden w-20 xl:table-cell">
              {t('alb.c_type')}
            </CapOrdenable>
            <CapOrdenable col="contrapart" ordre={ord.ordre} onAlterna={ord.alterna} className="hidden lg:table-cell">
              {t('alb.c_counterpart')}
            </CapOrdenable>
            <CapOrdenable col="producte" ordre={ord.ordre} onAlterna={ord.alterna} className="hidden xl:table-cell">
              {t('alb.c_product')}
            </CapOrdenable>
            <CapOrdenable col="kg" ordre={ord.ordre} onAlterna={ord.alterna} className="hidden w-24 sm:table-cell">
              {t('alb.c_kg')}
            </CapOrdenable>
            <CapOrdenable col="estat" ordre={ord.ordre} onAlterna={ord.alterna} className="w-24 sm:w-32">
              {t('alb.c_status')}
            </CapOrdenable>
            <CapOrdenable col="espera" ordre={ord.ordre} onAlterna={ord.alterna} className="hidden w-28 lg:table-cell">
              {t('alb.c_waiting')}
            </CapOrdenable>
            <TableHead className="w-15 md:w-16"><span className="sr-only">{t('doc.c_actions')}</span></TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {llista.map((f) => {
            const ruta = `/equip/albarans/${f.id}`
            const kilos = kg(kilosDe(f))
            const espera = f.dias_esperando != null
              ? t('alb.days', { n: f.dias_esperando })
              : dataCurta(f.emitido_at)
            return (
              <FilaClicable key={f.id} to={ruta}>
                <TableCell>
                  <Link to={ruta} className="font-medium text-primary tabular-nums hover:underline sm:whitespace-nowrap">
                    {f.numero_completo ?? t('alb.no_number')}
                  </Link>
                  <Badge variant="outline" className="ml-1 xl:hidden">{f.tipo}</Badge>
                  <span className="block text-xs text-muted-foreground lg:hidden">{contraparte(f)}</span>
                  <span className="block text-xs text-muted-foreground xl:hidden">
                    {f.producto ?? '—'}<span className="sm:hidden"> · {kilos} kg</span>
                  </span>
                  {/* La oferta de la que sale (fase 3 de los puntos 4-6): ida y vuelta. */}
                  {f.excedente_id && f.id_excedente && (
                    <Link to={`/equip/ofertes/${f.excedente_id}`} data-testid="alb-oferta"
                      className="block text-xs text-primary tabular-nums hover:underline xl:hidden">
                      {f.id_excedente}
                    </Link>
                  )}
                </TableCell>
                <TableCell className="hidden text-center xl:table-cell"><Badge variant="outline">{f.tipo}</Badge></TableCell>
                <TableCell className="hidden lg:table-cell">{contraparte(f)}</TableCell>
                <TableCell className="hidden text-muted-foreground xl:table-cell">
                  {f.producto ?? '—'}
                  {f.excedente_id && f.id_excedente && (
                    <Link to={`/equip/ofertes/${f.excedente_id}`}
                      className="block text-xs text-primary tabular-nums hover:underline">
                      {f.id_excedente}
                    </Link>
                  )}
                </TableCell>
                <TableCell className="hidden text-center tabular-nums whitespace-nowrap sm:table-cell">{kilos}</TableCell>
                <TableCell className="text-center">
                  <div className="flex flex-col items-center gap-1">
                    <Badge className={`${estilEstatAlbara(f.estado)} max-w-full whitespace-normal`}>{t(`alb.st_${f.estado}`)}</Badge>
                    {f.rechazo !== 'cap' && (
                      <Badge className="max-w-full bg-error-fondo whitespace-normal text-error">{t(`alb.rj_${f.rechazo}`)}</Badge>
                    )}
                    {teIncidencia(f) && (
                      <Badge className="max-w-full bg-aviso-fondo whitespace-normal text-aviso">{t('alb.inc_badge')}</Badge>
                    )}
                    <span className="text-xs text-muted-foreground tabular-nums lg:hidden">{espera}</span>
                  </div>
                </TableCell>
                <TableCell className="hidden text-center tabular-nums text-muted-foreground lg:table-cell">
                  {espera}
                </TableCell>
                <TableCell>
                  <div className="flex flex-col items-center justify-center gap-1 md:flex-row">
                    <BotoIcona icona={Eye} etiqueta={t('alb.a_open')} onClick={() => navigate(ruta)} />
                  </div>
                </TableCell>
              </FilaClicable>
            )
          })}
        </TableBody>
      </Table>
    )
  }

  const buitKey = files.length === 0 ? 'alb.empty' : 'alb.no_match'

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('alb.title')}</CardTitle>
        <p className="mt-1 text-sm text-muted-foreground">{t('alb.subtitle')}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <Input
            type="search"
            className="min-w-0 flex-1 basis-64"
            placeholder={t('alb.search')}
            aria-label={t('c.search')}
            value={cerca}
            onChange={(e) => setCerca(e.target.value)}
          />
          {/* Por debajo de `xl` alguna columna no se ve, y su flecha tampoco: el desplegable. */}
          <SelectorOrdre id="alb-ordre" className="w-full sm:w-72 xl:hidden" ordre={ord.ordre} onCanvi={ord.posa}
            perDefecte={ORDRE_DEFECTE} cols={[
              { col: 'numero', etiqueta: t('alb.c_number') },
              { col: 'tipus', etiqueta: t('alb.c_type') },
              { col: 'contrapart', etiqueta: t('alb.c_counterpart') },
              { col: 'producte', etiqueta: t('alb.c_product') },
              { col: 'kg', etiqueta: t('alb.c_kg') },
              { col: 'estat', etiqueta: t('alb.c_status') },
              { col: 'espera', etiqueta: t('alb.c_waiting') },
            ]} />
        </div>
        {carregant && <p className="text-sm text-muted-foreground">{t('c.loading')}</p>}
        {error && <p className="text-sm text-destructive">{t('c.load_error')}</p>}

        {!carregant && !error && (
          <Tabs value={tab} onValueChange={(v) => setParams((prev) => {
            const n = new URLSearchParams(prev)
            if (v === 'tots') n.delete('tab')
            else n.set('tab', v)
            return n
          }, { replace: true })}>
            {/* La pestaña se lee de la URL (`?tab=esborranys|pendents|conciliar|tancats`): es lo
                que permite que «Pendent de l'equip» (tablero) y los badges lleven a la cola
                exacta y no a «Tots». Un valor desconocido cae en «tots». */}
            {/* Cinco etiquetas no caben a 360 px: la lista scrollea sola en vez de empujar
                la página entera hacia la derecha. */}
            <div className="min-w-0 overflow-x-auto pb-1">
              <TabsList className="w-max">
                <TabsTrigger value="tots">{t('alb.tab_all', { n: grups.tots.length })}</TabsTrigger>
                <TabsTrigger value="esborranys">{t('alb.tab_drafts', { n: grups.esborranys.length })}</TabsTrigger>
                <TabsTrigger value="pendents">{t('alb.tab_waiting', { n: grups.pendents.length })}</TabsTrigger>
                <TabsTrigger value="conciliar">{t('alb.tab_toreconcile', { n: grups.perConciliar.length })}</TabsTrigger>
                <TabsTrigger value="tancats">{t('alb.tab_done', { n: grups.tancats.length })}</TabsTrigger>
              </TabsList>
            </div>

            <TabsContent value="tots" className="space-y-2">{taula(grups.tots, buitKey)}</TabsContent>
            <TabsContent value="esborranys" className="space-y-2">
              <p className="text-sm text-muted-foreground">{t('alb.hint_drafts')}</p>
              {taula(grups.esborranys, 'alb.empty_drafts')}
            </TabsContent>
            <TabsContent value="pendents" className="space-y-2">
              <p className="text-sm text-muted-foreground">{t('alb.hint_waiting')}</p>
              {taula(grups.pendents, 'alb.empty_waiting')}
            </TabsContent>
            <TabsContent value="conciliar" className="space-y-2">
              <p className="text-sm text-muted-foreground">{t('alb.hint_toreconcile')}</p>
              {taula(grups.perConciliar, 'alb.empty_toreconcile')}
            </TabsContent>
            <TabsContent value="tancats" className="space-y-2">
              {taula(grups.tancats, 'alb.empty_done')}
            </TabsContent>
          </Tabs>
        )}
      </CardContent>
    </Card>
  )
}

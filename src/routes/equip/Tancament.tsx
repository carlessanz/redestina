// Los cierres del ejercicio: la lista y la apertura de uno nuevo.
//
// UN CIERRE NO ES UN INFORME, ES UN ACTO. Abrir el cierre **real** de un año consume las
// series legales de ese año (`RES-2026-…`, `CD-2026-…`), y esos números no se devuelven:
// por eso la base solo deja abrirlo al super_admin y por eso aquí el modo se elige con dos
// opciones separadas, con su aviso, y no con un desplegable donde `real` esté a un pixel
// de `prova`.
//
// Los de prueba se pueden abrir tantas veces como haga falta —uno por ensayo— y se
// reinician enteros desde el detalle. Los kilos y los euros que enseña esta pantalla salen
// de `cierres_donante`, o sea del cálculo ya hecho: aquí no se suma nada en el cliente.
//
// 19-11-2026: la lista se filtra con el buscador común (`useCerca` + `filtraCerca`) por
// ejercicio, modo, estado o notas.
// 01-12-2026: flechas en la cabecera (orden en la URL, `?ordre=col.dir`). Al entrar, el de siempre:
// el ejercicio más reciente primero (y, dentro de él, el último abierto: el orden es estable).
// Por debajo de `xl`, el desplegable «Ordena».

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { AlertTriangle, Eye } from 'lucide-react'
import { toast } from 'sonner'
import { supabase } from '../../lib/supabase'
import { useT } from '../../lib/i18n'
import { textError } from '../../lib/textError'
import { useConfirma } from '../../components/DialegConfirma'
import { useAppContext } from '../../hooks/useAppContext'
import { useCerca } from '../../hooks/useCerca'
import { filtraCerca } from '../../lib/cerca'
import { useOrdreTaula } from '../../hooks/useOrdreTaula'
import { ordenaFiles, type ColOrdre, type Ordre } from '../../lib/ordreTaula'
import CapOrdenable from '../../components/taula/CapOrdenable'
import SelectorOrdre from '../../components/taula/SelectorOrdre'
import BotoIcona from '../../components/BotoIcona'
import { FilaClicable } from '../../components/FilaClicable'
import {
  dataTancament, estilEstatTancament, euros, obrirTancament,
} from '../../lib/tancament'
import { kg } from '../../lib/albarans'
import type { CierreEjercicio } from '../../types'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'

/** Lo que se pinta de la cabecera. `Pick` para que el tipo lo siga mandando types.ts. */
type Fila = Pick<
  CierreEjercicio,
  'id' | 'ejercicio' | 'modo' | 'estado' | 'abierto_at' | 'calculado_at' | 'cerrado_at' | 'declarado_at' | 'notas'
>

/** Totales por cierre, que salen de `cierres_donante` (una consulta, no una por fila). */
interface Totals {
  donants: number
  kg: number
  valor: number
  certificats: number
}

/** El de siempre (el de la consulta): ejercicio descendente. */
const ORDRE_DEFECTE: Ordre = { col: 'exercici', dir: 'desc' }

/**
 * El badge del modo.
 *
 * Es la pieza que más importa de toda la pantalla: un cierre de prueba y uno real se
 * parecen en todo menos en lo único que cuenta. Por eso el de prueba lleva icono, fondo de
 * aviso y la frase entera («PROVA · sense validesa fiscal»), no la palabra sola.
 */
export function BadgeMode({ mode, gran = false }: { mode: 'prueba' | 'real'; gran?: boolean }) {
  const { t } = useT()
  if (mode === 'real') {
    return (
      <Badge className={`bg-primary text-primary-foreground ${gran ? 'text-sm' : ''}`}>
        {t('tan.mode_real')}
      </Badge>
    )
  }
  return (
    <Badge className={`bg-aviso-fondo text-aviso whitespace-normal ${gran ? 'text-sm' : ''}`}>
      <AlertTriangle className="mr-1 size-3.5 shrink-0" aria-hidden />
      {t('tan.mode_test')}
    </Badge>
  )
}

export default function Tancament() {
  const { t } = useT()
  const { ctx } = useAppContext()
  const potAprovar = ctx?.potAprovar ?? false
  const esSuperAdmin = ctx?.esSuperAdmin ?? false
  const { confirma, dialeg: dialegConfirma } = useConfirma()
  const navigate = useNavigate()

  const [files, setFiles] = useState<Fila[]>([])
  const [totals, setTotals] = useState<Record<string, Totals>>({})
  const [carregant, setCarregant] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const { cerca, setCerca, q } = useCerca()
  // Modo y estado se ordenan por lo que se lee; las cifras, por los totales de `cierres_donante`.
  const cols = useMemo((): ColOrdre<Fila>[] => [
    { col: 'exercici', tipus: 'nombre', valor: (f) => f.ejercicio },
    { col: 'mode', tipus: 'text', valor: (f) => t(f.modo === 'real' ? 'tan.mode_real' : 'tan.mode_test') },
    { col: 'estat', tipus: 'text', valor: (f) => t(`tan.st_${f.estado}`) },
    { col: 'donants', tipus: 'nombre', valor: (f) => totals[f.id]?.donants ?? 0 },
    { col: 'kg', tipus: 'nombre', valor: (f) => totals[f.id]?.kg ?? 0 },
    { col: 'valor', tipus: 'nombre', valor: (f) => totals[f.id]?.valor ?? 0 },
    { col: 'certificats', tipus: 'nombre', valor: (f) => totals[f.id]?.certificats ?? 0 },
    { col: 'obert', tipus: 'data', valor: (f) => f.abierto_at },
  ], [t, totals])
  const ord = useOrdreTaula({ cols, perDefecte: ORDRE_DEFECTE, url: 'ordre' })
  // Modo y estado como se leen, para que «prova» o «tancat» encuentren sus filas.
  const visibles = useMemo(() => ordenaFiles(filtraCerca(files, q, (f) => [
    String(f.ejercicio), t(f.modo === 'real' ? 'tan.mode_real' : 'tan.mode_test'), t(`tan.st_${f.estado}`), f.notas,
  ]), cols, ord.ordre), [files, q, t, cols, ord.ordre])

  const anyActual = new Date().getFullYear()
  const [exercici, setExercici] = useState(String(anyActual))
  const [obrint, setObrint] = useState(false)

  const carrega = useCallback(async () => {
    // ⚠️ La lista de columnas va en UN literal (§7, deuda 46).
    const { data, error: err } = await supabase
      .from('cierres_ejercicio')
      .select('id, ejercicio, modo, estado, abierto_at, calculado_at, cerrado_at, declarado_at, notas')
      .order('ejercicio', { ascending: false })
      .order('abierto_at', { ascending: false })
    if (err) return { llista: [] as Fila[], err }
    return { llista: (data as Fila[] | null) ?? [], err: null }
  }, [])

  const carregaTotals = useCallback(async () => {
    // Se trae también `tipo` para poder separar donación de transacción: sumarlos daría un
    // total que no es de ninguno de los dos, y «donants» contaría dos veces a una
    // organización que este año haya donado Y vendido.
    const { data } = await supabase
      .from('cierres_donante')
      .select('cierre_id, tipo, kg_total, valor_total, certificado_numero')
    const acumulat: Record<string, Totals> = {}
    for (const d of (data as { cierre_id: string; tipo: string | null; kg_total: number | string; valor_total: number | string; certificado_numero: string | null }[] | null) ?? []) {
      if ((d.tipo ?? 'donacio') !== 'donacio') continue
      const t0 = acumulat[d.cierre_id] ?? { donants: 0, kg: 0, valor: 0, certificats: 0 }
      t0.donants += 1
      t0.kg += Number(d.kg_total ?? 0)
      t0.valor += Number(d.valor_total ?? 0)
      if (d.certificado_numero) t0.certificats += 1
      acumulat[d.cierre_id] = t0
    }
    return acumulat
  }, [])

  const refresca = useCallback(async () => {
    const [{ llista, err }, sumes] = await Promise.all([carrega(), carregaTotals()])
    if (err) { setError(err.message); setCarregant(false); return }
    setError(null)
    setFiles(llista)
    setTotals(sumes)
    setCarregant(false)
  }, [carrega, carregaTotals])

  useEffect(() => {
    let viu = true
    void (async () => {
      const [{ llista, err }, sumes] = await Promise.all([carrega(), carregaTotals()])
      if (!viu) return
      if (err) { setError(err.message); setCarregant(false); return }
      setFiles(llista)
      setTotals(sumes)
      setCarregant(false)
    })()
    return () => { viu = false }
  }, [carrega, carregaTotals])

  const any = useMemo(() => {
    const n = Number(exercici)
    return Number.isInteger(n) && n >= 2020 && n <= anyActual ? n : null
  }, [exercici, anyActual])

  async function obre(mode: 'prueba' | 'real') {
    if (any === null) { toast.error(t('tan.bad_year')); return }
    // Hay UN solo cierre real por ejercicio y la aplicación no sabe retirarlo (§4, el del
    // 28-09-2026 se quitó a mano): se pregunta antes, diciéndolo.
    if (mode === 'real' && !(await confirma({
      titol: t('tan.open_real_confirm_t', { y: any }),
      descripcio: t('tan.open_real_confirm'),
      confirmar: t('tan.open_real_do'),
      destructiu: true,
    }))) return
    setObrint(true)
    const res = await obrirTancament(any, mode)
    setObrint(false)
    if (!res.ok) { toast.error(textError(t, res)); return }
    toast.success(t(mode === 'real' ? 'tan.opened_real' : 'tan.opened_test', { y: any }))
    await refresca()
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>{t('tan.title')}</CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">{t('tan.subtitle')}</p>
        </CardHeader>
        <CardContent className="space-y-4">
          {carregant && <p className="text-sm text-muted-foreground">{t('c.loading')}</p>}
          {error && <p className="text-sm text-destructive">{t('c.load_error')}</p>}

          {!carregant && !error && files.length === 0 && (
            <p className="text-sm text-muted-foreground">{t('tan.empty')}</p>
          )}

          {files.length > 0 && (
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Input id="tan-cerca" type="search" placeholder={t('tan.search')} aria-label={t('c.search')}
                className="min-w-0 flex-1 basis-64" value={cerca} onChange={(e) => setCerca(e.target.value)} />
              {/* Por debajo de `xl` alguna columna no se ve, y su flecha tampoco: el desplegable. */}
              <SelectorOrdre id="tan-ordre" className="w-full sm:w-72 xl:hidden" ordre={ord.ordre} onCanvi={ord.posa}
                perDefecte={ORDRE_DEFECTE} cols={[
                  { col: 'exercici', etiqueta: t('tan.c_year') },
                  { col: 'mode', etiqueta: t('tan.c_mode') },
                  { col: 'estat', etiqueta: t('tan.c_status') },
                  { col: 'donants', etiqueta: t('tan.c_donors') },
                  { col: 'kg', etiqueta: t('tan.c_kg') },
                  { col: 'valor', etiqueta: t('tan.c_value') },
                  { col: 'certificats', etiqueta: t('tan.c_certs') },
                  { col: 'obert', etiqueta: t('tan.c_opened') },
                ]} />
            </div>
          )}
          {files.length > 0 && visibles.length === 0 && (
            <p className="text-sm text-muted-foreground">{t('od.no_match_ent')}</p>
          )}

          {visibles.length > 0 && (
            // Criterio de las tablas (§2): en móvil, ejercicio (con modo, estado y fecha
            // debajo), valor (con quilos, donantes y certificados debajo) y la acción. Las
            // columnas aparecen por ancho; lo escondido sigue debajo del dato principal.
            <Table>
              <TableHeader>
                <TableRow>
                  <CapOrdenable col="exercici" ordre={ord.ordre} onAlterna={ord.alterna}>{t('tan.c_year')}</CapOrdenable>
                  <CapOrdenable col="mode" ordre={ord.ordre} onAlterna={ord.alterna} className="hidden md:table-cell">
                    {t('tan.c_mode')}
                  </CapOrdenable>
                  <CapOrdenable col="estat" ordre={ord.ordre} onAlterna={ord.alterna} className="hidden md:table-cell">
                    {t('tan.c_status')}
                  </CapOrdenable>
                  <CapOrdenable col="donants" ordre={ord.ordre} onAlterna={ord.alterna} className="hidden lg:table-cell">
                    {t('tan.c_donors')}
                  </CapOrdenable>
                  <CapOrdenable col="kg" ordre={ord.ordre} onAlterna={ord.alterna} className="hidden lg:table-cell">
                    {t('tan.c_kg')}
                  </CapOrdenable>
                  <CapOrdenable col="valor" ordre={ord.ordre} onAlterna={ord.alterna}>{t('tan.c_value')}</CapOrdenable>
                  <CapOrdenable col="certificats" ordre={ord.ordre} onAlterna={ord.alterna} className="hidden xl:table-cell">
                    {t('tan.c_certs')}
                  </CapOrdenable>
                  <CapOrdenable col="obert" ordre={ord.ordre} onAlterna={ord.alterna} className="hidden xl:table-cell">
                    {t('tan.c_opened')}
                  </CapOrdenable>
                  <TableHead>{t('doc.c_actions')}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibles.map((f) => {
                  const s = totals[f.id]
                  return (
                    <FilaClicable key={f.id} to={`/equip/tancament/${f.id}`}>
                      <TableCell>
                        <Link
                          to={`/equip/tancament/${f.id}`}
                          className="font-medium text-primary tabular-nums hover:underline"
                        >
                          {f.ejercicio}
                        </Link>
                        {/* El modo debajo también en móvil: es lo que más importa de la fila. */}
                        <span className="mt-1 block md:hidden"><BadgeMode mode={f.modo} /></span>
                        <span className="mt-1 block md:hidden">
                          <Badge className={estilEstatTancament(f.estado)}>{t(`tan.st_${f.estado}`)}</Badge>
                        </span>
                        <span className="mt-1 block text-xs text-muted-foreground xl:hidden">
                          {t('tan.c_opened')} {dataTancament(f.abierto_at)}
                        </span>
                      </TableCell>
                      <TableCell className="hidden text-center md:table-cell"><BadgeMode mode={f.modo} /></TableCell>
                      <TableCell className="hidden text-center md:table-cell">
                        <Badge className={estilEstatTancament(f.estado)}>
                          {t(`tan.st_${f.estado}`)}
                        </Badge>
                      </TableCell>
                      <TableCell className="hidden text-center tabular-nums lg:table-cell">{s?.donants ?? 0}</TableCell>
                      <TableCell className="hidden text-center tabular-nums whitespace-nowrap lg:table-cell">
                        {kg(s?.kg ?? 0)}
                      </TableCell>
                      <TableCell className="text-center tabular-nums">
                        <span className="whitespace-nowrap">{euros(s?.valor ?? 0)}</span>
                        <span className="block text-xs whitespace-nowrap text-muted-foreground lg:hidden">
                          {kg(s?.kg ?? 0)}
                        </span>
                        <span className="block text-xs text-muted-foreground lg:hidden">
                          {t('tan.c_donors')}: {s?.donants ?? 0}
                        </span>
                        <span className="block text-xs text-muted-foreground xl:hidden">
                          {t('tan.c_certs')}: {s?.certificats ?? 0}
                        </span>
                      </TableCell>
                      <TableCell className="hidden text-center tabular-nums xl:table-cell">{s?.certificats ?? 0}</TableCell>
                      <TableCell className="hidden text-center text-muted-foreground xl:table-cell">
                        {dataTancament(f.abierto_at)}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col items-center justify-center gap-1 md:flex-row">
                          <BotoIcona
                            icona={Eye}
                            etiqueta={t('tan.a_open_detail')}
                            onClick={() => navigate(`/equip/tancament/${f.id}`)}
                          />
                        </div>
                      </TableCell>
                    </FilaClicable>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {potAprovar && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">{t('tan.open_title')}</CardTitle>
            <p className="mt-1 text-sm text-muted-foreground">{t('tan.open_hint')}</p>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="tan-exercici">{t('tan.f_year')}</Label>
                <Input
                  id="tan-exercici"
                  inputMode="numeric"
                  value={exercici}
                  onChange={(e) => setExercici(e.target.value)}
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-md border border-input p-3">
                <p className="font-medium">{t('tan.open_test')}</p>
                <p className="mt-1 text-sm text-muted-foreground">{t('tan.open_test_hint')}</p>
                <Button
                  className="mt-3 h-11 w-full whitespace-normal md:h-8"
                  disabled={obrint || any === null}
                  onClick={() => void obre('prueba')}
                >
                  {t('tan.open_test_do')}
                </Button>
              </div>

              {/* El real solo se le enseña a quien puede hacerlo: un botón que siempre
                  responde 42501 no informa de nada, solo invita a pulsarlo. */}
              <div className="rounded-md border border-error bg-error-fondo p-3">
                <p className="font-medium text-error">{t('tan.open_real')}</p>
                <p className="mt-1 text-sm text-error">{t('tan.open_real_hint')}</p>
                {esSuperAdmin ? (
                  <Button
                    variant="destructive"
                    className="mt-3 h-11 w-full whitespace-normal md:h-8"
                    disabled={obrint || any === null}
                    onClick={() => void obre('real')}
                  >
                    {t('tan.open_real_do')}
                  </Button>
                ) : (
                  <p className="mt-3 text-sm text-error">{t('tan.open_real_denied')}</p>
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      )}
      {dialegConfirma}
    </div>
  )
}

// «Projectes i subvencions» (fase 4 de diciembre, 30-11-2026; feedback Dani & Sebas 4.1-4.2): el
// catálogo al que se imputa cada espigolada. Lo gestionan los dos roles del equipo (`pot_aprovar()`).
//
//   · Tabla: código (abre la edición), nombre, cuántas espigolades lo llevan, estado y acciones
//     en iconos (editar, activar/desactivar, borrar).
//   · «Nou projecte» y «Edita» → `DialegProjecte` (`desar_projecte_subvencio`).
//   · Desactivar: deja de salir al elegir proyecto, pero las espigolades que ya lo llevan lo
//     conservan.
//   · Borrar (`esborrar_projecte_subvencio`): si alguna espigolada lo lleva, la base lo DESACTIVA en
//     vez de borrarlo, y el aviso lo dice.
//
// El criterio de las tablas (AGENTS.md §2): sin scroll horizontal. En móvil, el código con el nombre
// debajo, el estado y las acciones; el nombre aparte desde `md` y el número de espigolades desde `sm`.
// Flechas en la cabecera (01-12-2026), con el orden en la URL (`?ordre=col.dir`); al entrar, por
// código (el de la consulta). Por debajo de `md`, el desplegable «Ordena».

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Pencil, Plus, Power, PowerOff, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { useT } from '../../lib/i18n'
import { casaCerca } from '../../lib/cerca'
import { useCerca } from '../../hooks/useCerca'
import { useOrdreTaula } from '../../hooks/useOrdreTaula'
import { ordenaFiles, type ColOrdre, type Ordre } from '../../lib/ordreTaula'
import { useAmpleElement } from '../../hooks/useAmpleElement'
import { nombre } from '../../lib/format'
import { usosPerProjecte } from '../../lib/espigolades'
import {
  carregaProjectes, carregaUsosProjectes, desaProjecte, esborraProjecte, textErrorEspigolades,
} from '../../lib/espigoladesApi'
import type { ProjecteSubvencio } from '../../types'
import { useConfirma } from '../../components/DialegConfirma'
import BotoIcona from '../../components/BotoIcona'
import { FilaClicable, TitolFila } from '../../components/FilaClicable'
import DialegProjecte from '../../components/espigolades/DialegProjecte'
import CapOrdenable from '../../components/taula/CapOrdenable'
import SelectorOrdre from '../../components/taula/SelectorOrdre'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'

/** El de siempre: por código (el de `carregaProjectes`). */
const ORDRE_DEFECTE: Ordre = { col: 'codi', dir: 'asc' }
/** Anchos del CONTENEDOR de la tabla (`@container`): con el menú lateral, la página es más
 *  estrecha que la ventana; el punto de corte de la ventana no sirve. `@md` = 448, `@2xl` = 672. */
const AMPLE_ESPIGOLADES = 448
const AMPLE_TOTES = 672

export default function Projectes() {
  const { t } = useT()
  const { confirma, dialeg: dialegConfirma } = useConfirma()
  const [projectes, setProjectes] = useState<ProjecteSubvencio[]>([])
  const [usos, setUsos] = useState<Map<string, number>>(new Map())
  const [carregant, setCarregant] = useState(true)
  const [error, setError] = useState(false)
  const [ocupat, setOcupat] = useState<string | null>(null)
  const { cerca, setCerca, q } = useCerca()
  /** El diálogo: cerrado, alta (`null`) o edición de un proyecto. */
  const [dialeg, setDialeg] = useState<{ projecte: ProjecteSubvencio | null } | null>(null)

  const carrega = useCallback(async () => {
    const [p, u] = await Promise.all([carregaProjectes(), carregaUsosProjectes()])
    if (!p.ok) { setError(true); setCarregant(false); return }
    setError(false)
    setProjectes(p.data)
    setUsos(u.ok ? usosPerProjecte(u.data) : new Map())
    setCarregant(false)
  }, [])

  useEffect(() => {
    let viu = true
    void Promise.all([carregaProjectes(), carregaUsosProjectes()]).then(([p, u]) => {
      if (!viu) return
      if (!p.ok) { setError(true); setCarregant(false); return }
      setProjectes(p.data)
      setUsos(u.ok ? usosPerProjecte(u.data) : new Map())
      setCarregant(false)
    })
    return () => { viu = false }
  }, [])

  const cols = useMemo((): ColOrdre<ProjecteSubvencio>[] => [
    { col: 'codi', tipus: 'text', valor: (p) => p.codi },
    { col: 'nom', tipus: 'text', valor: (p) => p.nom },
    { col: 'espigolades', tipus: 'nombre', valor: (p) => usos.get(p.id) ?? 0 },
    // Actius primero al primer clic.
    { col: 'estat', tipus: 'nombre', primer: 'asc', valor: (p) => (p.actiu ? 0 : 1) },
  ], [usos])
  const ord = useOrdreTaula({ cols, perDefecte: ORDRE_DEFECTE, url: 'ordre' })
  const files = useMemo(
    () => ordenaFiles(projectes.filter((p) => casaCerca([p.codi, p.nom], q)), cols, ord.ordre),
    [projectes, q, cols, ord.ordre],
  )
  const actius = projectes.filter((p) => p.actiu).length
  // La fila del mensaje vacío ocupa las columnas VISIBLES (§2).
  const [refTaula, ampleTaula] = useAmpleElement()
  const nCols = 3 + Number(ampleTaula >= AMPLE_ESPIGOLADES) + Number(ampleTaula >= AMPLE_TOTES)

  async function commutaActiu(p: ProjecteSubvencio) {
    setOcupat(p.id)
    const r = await desaProjecte({ id: p.id, codi: p.codi, nom: p.nom, actiu: !p.actiu })
    setOcupat(null)
    if (!r.ok) { toast.error(textErrorEspigolades(t, r)); return }
    toast.success(t(r.data.actiu ? 'esp.ok_projecte_activat' : 'esp.ok_projecte_desactivat', { p: p.codi }))
    await carrega()
  }

  async function esborra(p: ProjecteSubvencio) {
    const n = usos.get(p.id) ?? 0
    if (!(await confirma({
      titol: t('esp.proj_esborra_t', { p: p.codi }),
      descripcio: n > 0 ? t('esp.proj_esborra_en_us', { n }) : t('esp.proj_esborra_d'),
      confirmar: n > 0 ? t('esp.proj_desactiva') : t('c.delete'),
      destructiu: n === 0,
    }))) return
    setOcupat(p.id)
    const r = await esborraProjecte(p.id)
    setOcupat(null)
    if (!r.ok) { toast.error(textErrorEspigolades(t, r)); return }
    if (r.data.accio === 'desactivat') toast.info(t('esp.ok_projecte_desactivat_us', { p: p.codi, n: r.data.usos }))
    else toast.success(t('esp.ok_projecte_esborrat', { p: p.codi }))
    await carrega()
  }

  return (
    <div className="space-y-4">
      {dialegConfirma}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <CardTitle>{t('esp.proj_titol')}</CardTitle>
              <p className="mt-1 text-sm text-muted-foreground">{t('esp.proj_subtitle')}</p>
            </div>
            <Button className="h-11 whitespace-normal md:h-8" onClick={() => setDialeg({ projecte: null })} data-testid="proj-nou">
              <Plus className="size-4" aria-hidden /> {t('esp.proj_nou')}
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <Input type="search" value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder={t('esp.proj_cerca')}
              className="min-w-0 flex-1 basis-64" aria-label={t('esp.proj_cerca')} data-testid="proj-cerca" />
            {/* Con columnas escondidas (el nombre o el número), el desplegable. */}
            {ampleTaula > 0 && ampleTaula < AMPLE_TOTES && (
              <SelectorOrdre id="proj-ordre" className="w-full sm:w-72" ordre={ord.ordre} onCanvi={ord.posa}
                perDefecte={ORDRE_DEFECTE} cols={[
                  { col: 'codi', etiqueta: t('esp.proj_c_codi') },
                  { col: 'nom', etiqueta: t('esp.proj_c_nom') },
                  { col: 'espigolades', etiqueta: t('esp.proj_c_espigolades') },
                  { col: 'estat', etiqueta: t('esp.proj_c_estat') },
                ]} />
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge className="bg-secondary text-secondary-foreground">{t('esp.proj_n_actius', { n: actius })}</Badge>
            {projectes.length > actius && (
              <Badge variant="outline">{t('esp.proj_n_inactius', { n: projectes.length - actius })}</Badge>
            )}
          </div>

          {carregant && <p className="text-sm text-muted-foreground">{t('c.loading')}</p>}
          {error && <p className="text-sm text-error" role="alert">{t('c.load_error')}</p>}

          {/* El contenedor que miden las columnas (`@container`) y `useAmpleElement`. */}
          <div ref={refTaula} className="@container min-w-0">
            {!carregant && !error && (
              <Table data-testid="proj-taula">
                <TableHeader>
                  <TableRow>
                    <CapOrdenable col="codi" ordre={ord.ordre} onAlterna={ord.alterna}>{t('esp.proj_c_codi')}</CapOrdenable>
                    <CapOrdenable col="nom" ordre={ord.ordre} onAlterna={ord.alterna} className="hidden @2xl:table-cell">
                      {t('esp.proj_c_nom')}
                    </CapOrdenable>
                    <CapOrdenable col="espigolades" ordre={ord.ordre} onAlterna={ord.alterna} alinea="dreta"
                      className="hidden w-32 @md:table-cell">
                      {t('esp.proj_c_espigolades')}
                    </CapOrdenable>
                    <CapOrdenable col="estat" ordre={ord.ordre} onAlterna={ord.alterna} className="w-28">
                      {t('esp.proj_c_estat')}
                    </CapOrdenable>
                    <TableHead className="w-15 @2xl:w-28"><span className="sr-only">{t('doc.c_actions')}</span></TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {files.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={nCols} className="py-6 text-center text-sm whitespace-normal text-muted-foreground" data-testid="proj-buit">
                        {t(projectes.length === 0 ? 'esp.proj_buit' : 'esp.proj_no_match')}
                      </TableCell>
                    </TableRow>
                  ) : files.map((p) => {
                    const n = usos.get(p.id) ?? 0
                    return (
                      <FilaClicable key={p.id} onObre={() => setDialeg({ projecte: p })} data-testid="proj-fila"
                        data-codi={p.codi} data-actiu={p.actiu ? 'true' : 'false'}>
                        <TableCell className="align-top whitespace-normal">
                          <TitolFila onObre={() => setDialeg({ projecte: p })} className="wrap-anywhere">{p.codi}</TitolFila>
                          <span className="block text-xs wrap-anywhere text-muted-foreground @2xl:hidden">{p.nom}</span>
                          <span className="block text-xs text-muted-foreground @md:hidden">{t('esp.proj_n_espigolades', { n })}</span>
                        </TableCell>
                        <TableCell className="hidden align-top whitespace-normal @2xl:table-cell">
                          <span className="wrap-anywhere">{p.nom}</span>
                        </TableCell>
                        <TableCell className="hidden text-right align-top tabular-nums @md:table-cell" data-testid="proj-usos">
                          {nombre(n, 0)}
                        </TableCell>
                        <TableCell className="align-top">
                          <Badge className={`${p.actiu ? 'bg-exito-fondo text-exito' : 'bg-muted text-muted-foreground'} whitespace-normal`}
                            data-testid="proj-estat">
                            {t(p.actiu ? 'esp.proj_actiu' : 'esp.proj_inactiu')}
                          </Badge>
                        </TableCell>
                        <TableCell className="align-top">
                          <div className="flex flex-col items-center justify-end gap-1 @2xl:flex-row">
                            <BotoIcona icona={Pencil} etiqueta={t('esp.proj_edita')} data-testid="proj-edita"
                              disabled={ocupat === p.id} onClick={() => setDialeg({ projecte: p })} />
                            <BotoIcona icona={p.actiu ? PowerOff : Power} data-testid="proj-commuta"
                              etiqueta={t(p.actiu ? 'esp.proj_desactiva' : 'esp.proj_activa')}
                              disabled={ocupat === p.id} onClick={() => void commutaActiu(p)} />
                            <BotoIcona icona={Trash2} etiqueta={t('esp.proj_esborra')} data-testid="proj-esborra"
                              className="text-destructive hover:text-destructive"
                              disabled={ocupat === p.id} onClick={() => void esborra(p)} />
                          </div>
                        </TableCell>
                      </FilaClicable>
                    )
                  })}
                </TableBody>
              </Table>
            )}
          </div>
        </CardContent>
      </Card>

      <DialegProjecte obert={dialeg !== null} onObert={(v) => { if (!v) setDialeg(null) }}
        projecte={dialeg?.projecte ?? null} projectes={projectes} onDesat={() => void carrega()} />
    </div>
  )
}

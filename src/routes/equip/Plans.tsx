// `/equip/plans` — los expedientes de prevención (fase 11 de la revisión del 08-10-2026).
// La lista y, para quien puede aprobar, abrir uno nuevo para una entidad productora.
// 19-11-2026: la productora se elige con un buscador (`SelectorEntitat`) y la lista se filtra
// con el buscador común de los listados (`useCerca` + `filtraCerca`).
// 01-12-2026: flechas en la cabecera (orden en la URL, `?ordre=col.dir`); al entrar, el de
// siempre: el último actualizado primero. Por debajo de `lg`, el desplegable «Ordena».

import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { Eye } from 'lucide-react'
import { supabase } from '../../lib/supabase'
import { useT } from '../../lib/i18n'
import { textError } from '../../lib/textError'
import { dataCurta } from '../../lib/format'
import { useAppContext } from '../../hooks/useAppContext'
import BotoIcona from '../../components/BotoIcona'
import { FilaClicable } from '../../components/FilaClicable'
import Desplegable from '../../components/Desplegable'
import SelectorEntitat from '../../components/SelectorEntitat'
import { opcioFitxa, type OpcioSelector } from '../../lib/opcionsSelector'
import { filtraCerca } from '../../lib/cerca'
import { useCerca } from '../../hooks/useCerca'
import { useOrdreTaula } from '../../hooks/useOrdreTaula'
import { ordenaFiles, type ColOrdre, type Ordre } from '../../lib/ordreTaula'
import CapOrdenable from '../../components/taula/CapOrdenable'
import SelectorOrdre from '../../components/taula/SelectorOrdre'
import { llistaExpedients, obrirExpedient, type Expedient } from '../../lib/expedientApi'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

/** El de siempre (el de `llistaExpedients`): el último actualizado primero. */
const ORDRE_DEFECTE: Ordre = { col: 'actualitzat', dir: 'desc' }

export default function Plans() {
  const { t } = useT()
  const { ctx } = useAppContext()
  const navigate = useNavigate()
  const potAprovar = ctx?.potAprovar ?? false
  const [files, setFiles] = useState<Expedient[]>([])
  const [error, setError] = useState<string | null>(null)
  const [carregant, setCarregant] = useState(true)
  /** Las productoras, ya como opciones del buscador (`opcioFitxa`). */
  const [productors, setProductors] = useState<OpcioSelector[]>([])
  const { cerca, setCerca, q } = useCerca()
  const [tria, setTria] = useState('')
  const [nivell, setNivell] = useState<'basic' | 'personalitzat'>('basic')
  const [obrint, setObrint] = useState(false)

  useEffect(() => {
    let viu = true
    void llistaExpedients().then((r) => {
      if (!viu) return
      if (!r.ok) setError(r.missatge)
      else setFiles(r.data)
      setCarregant(false)
    })
    void supabase.from('productores').select('id, name, empresa, poblacion, nif, razon_social').order('empresa').then(({ data }) => {
      if (!viu) return
      setProductors(((data ?? []) as {
        id: string; name: string | null; empresa: string | null; poblacion: string | null; nif: string | null; razon_social: string | null
      }[])
        .map((p) => opcioFitxa({ id: p.id, nom: p.empresa || p.name, poblacio: p.poblacion, nif: p.nif, rao: p.razon_social })))
    })
    return () => { viu = false }
  }, [])

  // Solo se ofrecen las que no tienen ya un expediente abierto (la base lo impide igual).
  const disponibles = useMemo(() => {
    const amb = new Set(files.filter((f) => f.estat !== 'tancat').map((f) => f.productor_id))
    return productors.filter((p) => !amb.has(p.valor))
  }, [files, productors])

  // Lo que se lista: por organización, número, estado o nivel (los dos últimos, como se leen).
  // Nivel y estado se ordenan por lo que se lee (traducido), como se buscan.
  const cols = useMemo((): ColOrdre<Expedient>[] => [
    { col: 'organitzacio', tipus: 'text', valor: (f) => f.productores?.empresa || f.productores?.name },
    { col: 'nivell', tipus: 'text', valor: (f) => t(f.nivell === 'personalitzat' ? 'exp.nivell_personalitzat' : 'exp.nivell_basic') },
    { col: 'estat', tipus: 'text', valor: (f) => t(`exp.estat_${f.estat}`) },
    { col: 'numero', tipus: 'text', valor: (f) => f.numero_completo },
    { col: 'actualitzat', tipus: 'data', valor: (f) => f.updated_at },
  ], [t])
  const ord = useOrdreTaula({ cols, perDefecte: ORDRE_DEFECTE, url: 'ordre' })
  const visibles = useMemo(() => ordenaFiles(filtraCerca(files, q, (f) => [
    f.productores?.empresa, f.productores?.name, f.numero_completo,
    t(`exp.estat_${f.estat}`), t(f.nivell === 'personalitzat' ? 'exp.nivell_personalitzat' : 'exp.nivell_basic'),
  ]), cols, ord.ordre), [files, q, t, cols, ord.ordre])

  async function obre() {
    if (!tria) return
    setObrint(true)
    const r = await obrirExpedient(tria, nivell)
    setObrint(false)
    if (!r.ok) { toast.error(textError(t, r.missatge)); return }
    navigate(`/equip/plans/${r.data}`)
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>{t('nav.plans')}</CardTitle>
          <p className="mt-1 text-sm text-muted-foreground">{t('exp.h_llista')}</p>
        </CardHeader>
        <CardContent className="space-y-4">
          {potAprovar && (
            <div className="grid grid-cols-1 gap-3 rounded-lg border border-border p-3 sm:grid-cols-[1fr_12rem_auto] sm:items-end">
              <div className="space-y-1">
                <Label htmlFor="plans-org" className="text-xs text-muted-foreground">{t('exp.f_organitzacio')}</Label>
                <SelectorEntitat id="plans-org" valor={tria} onChange={setTria} buit={t('c.none')}
                  placeholder={t('canalz.nova_cerca')} opcions={disponibles} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="plans-nivell" className="text-xs text-muted-foreground">{t('exp.f_nivell')}</Label>
                <Desplegable id="plans-nivell" value={nivell} onChange={(v) => setNivell(v as 'basic' | 'personalitzat')}
                  opcions={[
                    { valor: 'basic', text: t('exp.nivell_basic') },
                    { valor: 'personalitzat', text: t('exp.nivell_personalitzat') },
                  ]} />
              </div>
              <Button className="h-11 md:h-8" disabled={!tria || obrint} onClick={() => void obre()}>{t('exp.obre')}</Button>
            </div>
          )}

          {files.length > 0 && (
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <Input id="plans-cerca" type="search" placeholder={t('exp.search')} aria-label={t('c.search')}
                className="min-w-0 flex-1 basis-64" value={cerca} onChange={(e) => setCerca(e.target.value)} />
              {/* Por debajo de `lg` alguna columna no se ve, y su flecha tampoco: el desplegable. */}
              <SelectorOrdre id="plans-ordre" className="w-full sm:w-72 lg:hidden" ordre={ord.ordre} onCanvi={ord.posa}
                perDefecte={ORDRE_DEFECTE} cols={[
                  { col: 'organitzacio', etiqueta: t('exp.f_organitzacio') },
                  { col: 'nivell', etiqueta: t('exp.f_nivell') },
                  { col: 'estat', etiqueta: t('exp.f_estat_exp') },
                  { col: 'numero', etiqueta: t('exp.f_numero') },
                  { col: 'actualitzat', etiqueta: t('diagl.c_updated') },
                ]} />
            </div>
          )}

          {carregant && <p className="text-sm text-muted-foreground">{t('c.loading')}</p>}
          {error && <p className="text-sm text-destructive">{textError(t, error)}</p>}
          {!carregant && !error && files.length > 0 && visibles.length === 0 && (
            <p className="text-sm text-muted-foreground">{t('od.no_match_ent')}</p>
          )}
          {!carregant && !error && (files.length === 0 ? <p className="text-sm text-muted-foreground">{t('exp.cap_expedient')}</p> : visibles.length > 0 && (
            // El criterio de las tablas (03-11-2026, AGENTS.md §2): sin scroll horizontal a 360 px.
            // En móvil, organización (enlazada, con nivel, número y fecha debajo mientras no tienen
            // columna), estado y la acción; el nivel desde `md`, número y fecha desde `lg`.
            <Table>
              <TableHeader>
                <TableRow>
                  <CapOrdenable col="organitzacio" ordre={ord.ordre} onAlterna={ord.alterna}>{t('exp.f_organitzacio')}</CapOrdenable>
                  <CapOrdenable col="nivell" ordre={ord.ordre} onAlterna={ord.alterna} className="hidden md:table-cell">
                    {t('exp.f_nivell')}
                  </CapOrdenable>
                  <CapOrdenable col="estat" ordre={ord.ordre} onAlterna={ord.alterna}>{t('exp.f_estat_exp')}</CapOrdenable>
                  <CapOrdenable col="numero" ordre={ord.ordre} onAlterna={ord.alterna} className="hidden lg:table-cell">
                    {t('exp.f_numero')}
                  </CapOrdenable>
                  <CapOrdenable col="actualitzat" ordre={ord.ordre} onAlterna={ord.alterna} className="hidden lg:table-cell">
                    {t('diagl.c_updated')}
                  </CapOrdenable>
                  <TableHead className="w-15">
                    <span className="sr-only md:not-sr-only">{t('doc.c_actions')}</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {visibles.map((f) => {
                  const nivell = t(f.nivell === 'personalitzat' ? 'exp.nivell_personalitzat' : 'exp.nivell_basic')
                  return (
                    <FilaClicable key={f.id} to={`/equip/plans/${f.id}`}>
                      <TableCell className="font-medium">
                        <Link to={`/equip/plans/${f.id}`} className="text-primary hover:underline">
                          {f.productores?.empresa || f.productores?.name || '—'}
                        </Link>
                        <span className="block text-xs font-normal text-muted-foreground md:hidden">{nivell}</span>
                        <span className="block text-xs font-normal tabular-nums text-muted-foreground lg:hidden">
                          {[f.numero_completo, dataCurta(f.updated_at)].filter(Boolean).join(' · ')}
                        </span>
                      </TableCell>
                      <TableCell className="hidden text-center md:table-cell">{nivell}</TableCell>
                      <TableCell className="text-center"><Badge variant="outline" className="whitespace-normal">{t(`exp.estat_${f.estat}`)}</Badge></TableCell>
                      <TableCell className="hidden text-center whitespace-nowrap tabular-nums text-muted-foreground lg:table-cell">{f.numero_completo ?? '—'}</TableCell>
                      <TableCell className="hidden text-center whitespace-nowrap text-muted-foreground lg:table-cell">{dataCurta(f.updated_at)}</TableCell>
                      <TableCell>
                        <div className="flex flex-col items-center justify-center gap-1 md:flex-row">
                          <BotoIcona icona={Eye} etiqueta={t('exp.a_veure')} onClick={() => navigate(`/equip/plans/${f.id}`)} />
                        </div>
                      </TableCell>
                    </FilaClicable>
                  )
                })}
              </TableBody>
            </Table>
          ))}
        </CardContent>
      </Card>
    </div>
  )
}

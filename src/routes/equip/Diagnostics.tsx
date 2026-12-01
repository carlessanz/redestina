// `/equip/diagnostics` — en qué punto está el diagnóstico operativo de cada productor.
//
// Desde A1 (`20270520100000`) hay un diagnóstico por productor y cuatro estados (sin
// cuestionario · sin empezar · a medias · contestado): las columnas del plan básico
// (medidas, número) se fueron con él.
//
// Una sola llamada (`diagnostics_equip()`) trae las fichas con su estado ya calculado, igual
// que `pendents_equip()` trae la cola de trabajo: el cálculo de «qué falta» vive en SQL y no
// se rehace aquí, así que esta pantalla y la ficha de una organización no pueden discrepar.
//
// ⚠️ EL CONTADOR VIVE AQUÍ Y NO EN EL MENÚ. No se ha añadido una cola a `pendents_equip()`
//    a propósito: sería «N diagnòstics pendents» de forma permanente —lo están casi todas
//    las organizaciones y lo seguirán estando— y ahogaría las colas que sí bloquean el
//    circuito. Aquí la cifra significa algo porque va junto al filtro que la explica.
//
// Los filtros: el **estado** dice qué hay que hacer hoy y el buscador encuentra una
// organización concreta. Se filtra en cliente sobre lo ya cargado, como `Convenis` y `Albarans` (deuda §12.5).
// Filtros unificados (01-12-2026): el estado pasa al panel lateral (`LlistatAmbFiltres`,
// multiselección con contadores), con un periodo sobre la última actualización; el buscador
// sigue a la vista. Se recuerdan en este navegador (`equip-diagnostics`; antes no se
// recordaban). La tabla ordena por columna; el orden de entrada es el de `diagnostics_equip()`.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Eye } from 'lucide-react'
import { avuiLocal, dataCurta } from '../../lib/format'
import { useT } from '../../lib/i18n'
import { textError } from '../../lib/textError'
import { ESTATS_DIAGNOSTIC, estilEstatDiagnostic } from '../../lib/diagnostic'
import { diagnosticsEquip } from '../../lib/diagnosticApi'
import type { DefinicioFiltres, XipDef } from '../../lib/filtresDef'
import { calculaFacetes, type DefClient } from '../../lib/facetesClient'
import { partsXip, periodeDe, seccionsDe, textXipDe } from '../../lib/seccionsFiltres'
import { ordenaFiles, type ColOrdre, type Ordre } from '../../lib/ordreTaula'
import { useFiltresMultiples } from '../../hooks/useFiltresMultiples'
import { useOrdreTaula } from '../../hooks/useOrdreTaula'
import { useAmpleElement } from '../../hooks/useAmpleElement'
import type { DiagnosticEquip } from '../../types'
import BotoIcona from '../../components/BotoIcona'
import { FilaClicable } from '../../components/FilaClicable'
import LlistatAmbFiltres from '../../components/filtres/LlistatAmbFiltres'
import CapOrdenable from '../../components/taula/CapOrdenable'
import SelectorOrdre from '../../components/taula/SelectorOrdre'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Table, TableBody, TableCell, TableHead, TableHeader, TableRow,
} from '@/components/ui/table'

/** Lo recordado en este navegador (`redestina-filtres:equip-diagnostics:v2`). */
const CLAU_FILTRES = 'equip-diagnostics'

const DEF_DIAGNOSTICS: DefinicioFiltres = {
  dimensions: [{ clau: 'estat', tipus: 'tancada', valors: ESTATS_DIAGNOSTIC }],
}

const DEF_CLIENT: DefClient<DiagnosticEquip> = {
  dims: [{ clau: 'estat', valor: (f) => f.estat }],
  rangs: [{ clau: 'periode', data: (f) => f.darrera_actualitzacio }],
  cerca: (f) => [f.nom],
}

/** El orden de entrada: el que da `diagnostics_equip()` (ninguna columna lo enseña). */
const ORDRE_DEFECTE: Ordre = { col: 'defecte', dir: 'asc' }

/**
 * Las columnas se esconden por ancho del CONTENEDOR (`@container`), no de la ventana: el panel de
 * filtros abierto se come 256 px que la ventana no ve. Desde `@xl` (36rem ≈ la ventana `lg` con el
 * menú lateral) se ven todas; por debajo, «Ordena» como desplegable.
 */
const AMPLE_TOTES = 576

const COLS: ColOrdre<DiagnosticEquip>[] = [
  { col: 'org', tipus: 'text', valor: (f) => f.nom },
  { col: 'actualitzat', tipus: 'data', valor: (f) => f.darrera_actualitzacio },
  // El estado, en el orden en que se avanza (no alfabético).
  { col: 'estat', tipus: 'nombre', primer: 'asc', valor: (f) => ESTATS_DIAGNOSTIC.indexOf(f.estat) },
  // Sin nada que falte, «—»: cuenta como vacío y va al final.
  { col: 'falten', tipus: 'nombre', valor: (f) => (f.falten_n > 0 ? f.falten_n : null) },
]

export default function Diagnostics() {
  const { t } = useT()
  const navigate = useNavigate()
  const [files, setFiles] = useState<DiagnosticEquip[]>([])
  const [carregant, setCarregant] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const fm = useFiltresMultiples(CLAU_FILTRES, DEF_DIAGNOSTICS)
  const [refTaula, ampleTaula] = useAmpleElement()

  useEffect(() => {
    let viu = true
    void diagnosticsEquip().then((r) => {
      if (!viu) return
      if (!r.ok) { setError(r.missatge); setCarregant(false); return }
      setFiles(r.data ?? [])
      setCarregant(false)
    })
    return () => { viu = false }
  }, [])

  const { files: filtrades, facetes } = useMemo(
    () => calculaFacetes(files, DEF_CLIENT, DEF_DIAGNOSTICS, fm.filtres),
    [files, fm.filtres],
  )
  const ot = useOrdreTaula({ cols: COLS, perDefecte: ORDRE_DEFECTE })
  const visibles = useMemo(() => ordenaFiles(filtrades, COLS, ot.ordre), [filtrades, ot.ordre])

  const etiqueta = useCallback(() => t('diagl.f_status'), [t])
  const textValor = useCallback((_dim: string, valor: string | null) =>
    (valor === null ? t('pf.sense_valor') : t(`diag.st_${valor}`)), [t])
  const seccions = useMemo(
    () => seccionsDe(DEF_DIAGNOSTICS, facetes, fm.filtres, { etiqueta, text: textValor, obertes: ['estat'] }),
    [facetes, fm.filtres, etiqueta, textValor],
  )
  const textXip = (x: XipDef) =>
    textXipDe(x, partsXip(x, { etiqueta, text: textValor, etiquetaRang: () => t('diagl.c_updated'), t }))
  const periode = periodeDe(DEF_DIAGNOSTICS, fm, 'periode', { t, etiqueta: t('diagl.c_updated'), rapids: true, avui: avuiLocal() })
  const cap = (col: string, text: string, className?: string) => (
    <CapOrdenable col={col} ordre={ot.ordre} onAlterna={ot.alterna} className={className}>{text}</CapOrdenable>
  )

  // Lo que de verdad queda por hacer. `sense_questionari` no entra: eso no es trabajo de
  // esta pantalla sino de la configuración, y contarlo aquí lo convertiría en una cifra que
  // nadie puede bajar desde aquí.
  const pendents = files.filter((f) => f.estat === 'sense_comencar' || f.estat === 'incomplet').length

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('diagl.title')}</CardTitle>
        <p className="mt-1 text-sm text-muted-foreground">{t('diagl.subtitle')}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* La cifra que importa (lo que queda por hacer) vive aquí y no en el menú: va junto
            al filtro que la explica. */}
        <p className="text-sm text-muted-foreground" data-testid="diagl-pendents">{t('diagl.pendents', { p: pendents })}</p>

        <LlistatAmbFiltres
          id="diagl-pf"
          clauPanell={CLAU_FILTRES}
          fm={fm}
          seccions={seccions}
          textXip={textXip}
          periodes={[periode]}
          cerca={{ placeholder: t('diagl.search'), testid: 'diagl-cerca' }}
          n={carregant || error ? null : visibles.length}
          total={files.length}
          eines={
            ampleTaula > 0 && ampleTaula < AMPLE_TOTES && <SelectorOrdre id="diagl-ordre" className="w-full min-w-0 sm:w-72" ordre={ot.ordre} onCanvi={ot.posa}
              perDefecte={ORDRE_DEFECTE}
              cols={[
                { col: 'org', etiqueta: t('diagl.c_org') },
                { col: 'estat', etiqueta: t('diagl.c_status') },
                { col: 'falten', etiqueta: t('diagl.c_missing') },
                { col: 'actualitzat', etiqueta: t('diagl.c_updated') },
              ]} />
          }
        >
        <div ref={refTaula} className="@container space-y-3">
        {carregant && <p className="text-sm text-muted-foreground">{t('c.loading')}</p>}
        {/* Se traduce al pintar: el mensaje puede ser una clave i18n. */}
        {error && <p className="text-sm text-destructive">{textError(t, error)}</p>}

        {!carregant && !error && (
          visibles.length === 0
            ? <p className="text-sm text-muted-foreground">
                {t(files.length === 0 ? 'diagl.empty' : 'diagl.no_match')}
              </p>
            : (
              // El criterio de las tablas (03-11-2026, AGENTS.md §2): sin scroll horizontal a
              // 360 px. En móvil, organización (enlazada, con la fecha debajo mientras no tiene
              // columna), estado y la acción; «Falten» desde `md` y la fecha desde `lg`.
              <Table data-testid="diagl-taula">
                <TableHeader>
                  <TableRow>
                    {cap('org', t('diagl.c_org'))}
                    {cap('actualitzat', t('diagl.c_updated'), 'hidden @xl:table-cell')}
                    {cap('estat', t('diagl.c_status'))}
                    {cap('falten', t('diagl.c_missing'), 'hidden @sm:table-cell')}
                    <TableHead className="w-15">
                      <span className="sr-only @sm:not-sr-only">{t('doc.c_actions')}</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibles.map((f) => {
                    const ruta = `/equip/diagnostics/${f.tipo_org}/${f.org_id}`
                    return (
                      <FilaClicable key={`${f.tipo_org}-${f.org_id}`} to={ruta}>
                        {/* Parte en líneas en vez de cortar: con `truncate` el nombre salía
                            «Comercial de Prova SL…» y la marca «Prova» desaparecía justo en
                            los nombres largos. */}
                        <TableCell className="font-medium">
                          <Link to={ruta} className="text-primary hover:underline">{f.nom ?? '—'}</Link>
                          {f.es_test && (
                            <Badge variant="outline" className="ml-2">{t('diagl.test')}</Badge>
                          )}
                          <span className="block text-xs font-normal text-muted-foreground @xl:hidden">
                            {dataCurta(f.darrera_actualitzacio)}
                          </span>
                        </TableCell>
                        {/* La ficha viva (fase 9): cuándo se actualizó por última vez. */}
                        <TableCell className="hidden text-center whitespace-nowrap text-muted-foreground @xl:table-cell">
                          {dataCurta(f.darrera_actualitzacio)}
                        </TableCell>
                        <TableCell className="text-center">
                          <Badge className={`whitespace-normal ${estilEstatDiagnostic(f.estat)}`}>
                            {t(`diag.st_${f.estat}`)}
                          </Badge>
                        </TableCell>
                        <TableCell className="hidden text-center tabular-nums @sm:table-cell">
                          {f.falten_n > 0 ? f.falten_n : '—'}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col items-center justify-center gap-1 @sm:flex-row">
                            <BotoIcona icona={Eye} etiqueta={t('diagl.a_obre')} onClick={() => navigate(ruta)} />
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

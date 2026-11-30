// «Envasos pendents de retorn» (fase 3 de diciembre, 30-11-2026; feedback Dani & Sebas 3.5.A-C):
// la pestaña de «Entrades i sortides» (`?pestanya=envasos`) que sustituye el seguimiento de cajas
// del ARA. Una fila por entrega de una oferta con retorno de envases, con lo lliurat, lo retornat y
// lo pendiente, la fecha prevista y de quién son.
//
//   · Totales arriba (de TODO lo filtrado), filtros propios (estado —por defecto lo que falta por
//     volver: pendent + parcial—, propietario, entidad, ofertante, fecha de recogida y buscador) y
//     paginación de 25.
//   · Clicar la fila abre el detalle con los movimientos (`DialegEnvasos`, `?envasos=<id>`); los
//     iconos de la fila lo abren ya con «Registrar retorn» o «Corregir envasos» (`&accio=`).
//
// Datos: `envasos_seguiment()` (solo el equipo). Patrones copiados de «Interaccions»: la página va
// atada a la clave de los filtros, el buscador va al servidor con espera y cada petición lleva su
// número para que una respuesta lenta no pise a una nueva. La lógica pura vive en `lib/envasos.ts`.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useT } from '../../lib/i18n'
import { nombre } from '../../lib/format'
import { nombrePagines, textPagina } from '../../lib/llistatOfertes'
import {
  ESTATS_FILTRE_ENVASOS, FILTRES_ENVASOS_PER_DEFECTE, LIMIT_OPCIONS_ENVASOS, MIDA_PAGINA_ENVASOS, PROPIETARIS_ENVASOS,
  ambFiltresEnvasos, argsFiltresEnvasos, clauErrorEnvasos, clauFiltreEstat, clauPropietari, opcionsEnvasos,
  rangInvertitEnvasos, type FiltresEnvasos, type OpcionsEnvasos, type PaginaEnvasos,
} from '../../lib/envasos'
import { carregaSeguimentEnvasos } from '../../lib/envasosApi'
import { useFiltresLlistat } from '../../hooks/useFiltresLlistat'
import { useCerca } from '../../hooks/useCerca'
import { useDialegPerUrl } from '../../hooks/useDialegPerUrl'
import BarraFiltres from '../BarraFiltres'
import CarregantSeccio from '../CarregantSeccio'
import FranjaXifres from '../sortides/FranjaXifres'
import TaulaEnvasos, { type AccioEnvasos } from './TaulaEnvasos'
import DialegEnvasos from './DialegEnvasos'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

/** La espera del buscador antes de preguntar al servidor (la de «Entrades i sortides»). */
const ESPERA_CERCA_MS = 300
const OPCIONS_BUIDES: OpcionsEnvasos = { ids: [], noms: {} }

function esAccio(v: string | null): v is AccioEnvasos {
  return v === 'retorn' || v === 'corregir'
}

export default function EnvasosPendents() {
  const { t } = useT()
  const [, setParams] = useSearchParams()

  // --- El detalle de una entrega, en la URL (`?envasos=<id>&accio=retorn|corregir`) ----------
  const dialeg = useDialegPerUrl(['envasos', 'accio'] as const)
  const obert = dialeg.valors.envasos
  const accio = esAccio(dialeg.valors.accio) ? dialeg.valors.accio : null
  // «Obre l'operació»: cierra este y abre la ficha de la salida, en UNA escritura de la URL.
  const obreOperacio = (id: string) => setParams((prev) => {
    const n = new URLSearchParams(prev)
    n.delete('envasos')
    n.delete('accio')
    n.set('canalitzacio', id)
    return n
  }, { replace: true, preventScrollReset: true })

  // --- Filtros y buscador --------------------------------------------------------------------
  const f = useFiltresLlistat('equip-envasos', FILTRES_ENVASOS_PER_DEFECTE)
  const { cerca, setCerca } = useCerca()
  const [cercaServ, setCercaServ] = useState(cerca)
  useEffect(() => {
    const id = setTimeout(() => setCercaServ(cerca), ESPERA_CERCA_MS)
    return () => clearTimeout(id)
  }, [cerca])
  const args = useMemo(
    () => argsFiltresEnvasos({ valors: f.valors, desDe: f.desDe, finsA: f.finsA, cerca: cercaServ }),
    [f.valors, f.desDe, f.finsA, cercaServ],
  )
  const clauArgs = JSON.stringify(args)
  const invertit = rangInvertitEnvasos(args)
  const filtrat = ambFiltresEnvasos(args)
  // Sube tras registrar, anular o corregir: todo se relee.
  const [versio, setVersio] = useState(0)
  const recarrega = useCallback(() => setVersio((v) => v + 1), [])

  // --- Las opciones de entidad y ofertante: las que salen en el seguimiento sin filtros ------
  const [opcions, setOpcions] = useState<{ entitats: OpcionsEnvasos; ofertants: OpcionsEnvasos }>({
    entitats: OPCIONS_BUIDES, ofertants: OPCIONS_BUIDES,
  })
  const [totalSenseFiltres, setTotalSenseFiltres] = useState(0)
  useEffect(() => {
    let viu = true
    void carregaSeguimentEnvasos({}, LIMIT_OPCIONS_ENVASOS, 0).then((r) => {
      if (!viu || !r.ok) return
      setOpcions(opcionsEnvasos(r.data.files))
      setTotalSenseFiltres(r.data.total)
    })
    return () => { viu = false }
  }, [versio])

  // --- La página, atada a la clave de los filtros --------------------------------------------
  const [paginaFiltres, setPaginaFiltres] = useState({ clau: clauArgs, n: 0 })
  const pagina = paginaFiltres.clau === clauArgs ? paginaFiltres.n : 0
  const anaAPagina = (n: number) => setPaginaFiltres({ clau: clauArgs, n })
  const [dades, setDades] = useState<PaginaEnvasos | null>(null)
  const [carregant, setCarregant] = useState(true)
  const [errorKey, setErrorKey] = useState<string | null>(null)
  const peticio = useRef(0)

  useEffect(() => {
    const meva = ++peticio.current
    if (invertit) { setErrorKey('env.err_rang'); setCarregant(false); return }
    setErrorKey(null)
    setCarregant(true)
    void carregaSeguimentEnvasos(JSON.parse(clauArgs) as FiltresEnvasos, MIDA_PAGINA_ENVASOS, pagina * MIDA_PAGINA_ENVASOS).then((r) => {
      if (meva !== peticio.current) return
      if (!r.ok) { setErrorKey(clauErrorEnvasos(r.missatge, r.codi) ?? 'env.err_carrega'); setDades(null); setCarregant(false); return }
      // La página se ha quedado más allá del final (algo ha dejado de estar pendiente): a la última.
      if (r.data.files.length === 0 && pagina > 0 && r.data.total > 0) {
        setPaginaFiltres({ clau: clauArgs, n: nombrePagines(r.data.total, MIDA_PAGINA_ENVASOS) - 1 })
        return
      }
      setErrorKey(null)
      setDades(r.data)
      setCarregant(false)
    })
  }, [clauArgs, invertit, pagina, versio])

  // --- Lo que se pinta -----------------------------------------------------------------------
  const files = dades?.files ?? []
  const total = dades?.total ?? 0
  const nPagines = nombrePagines(total, MIDA_PAGINA_ENVASOS)
  const pag = textPagina(pagina, files.length, total, MIDA_PAGINA_ENVASOS)
  // Con solo el filtro de por defecto (lo que falta por volver), «no hi ha res pendent».
  const nomesDefecte = f.valors.estat === 'per_retornar' && Object.keys(args).length === 1
  const buitKey = filtrat && !nomesDefecte ? 'env.no_match' : 'env.buit'

  return (
    <div className="space-y-4" data-testid="env-pestanya">
      <p className="text-sm text-muted-foreground">{t('env.subtitle')}</p>
      <Input type="search" placeholder={t('env.search')} value={cerca} onChange={(e) => setCerca(e.target.value)}
        aria-label={t('env.search')} data-testid="env-cerca" />
      <BarraFiltres
        id="env"
        desplegables={[
          { clau: 'estat', etiquetaKey: 'env.f_estat', opcions: [...ESTATS_FILTRE_ENVASOS], text: (v: string) => t(clauFiltreEstat(v)), cercador: false },
          { clau: 'propietari', etiquetaKey: 'env.f_propietari', opcions: [...PROPIETARIS_ENVASOS], text: (v: string) => t(clauPropietari(v)), cercador: false },
          { clau: 'entitat', etiquetaKey: 'env.c_entitat', opcions: opcions.entitats.ids, text: (v: string) => opcions.entitats.noms[v] ?? v },
          { clau: 'ofertant', etiquetaKey: 'env.c_ofertant', opcions: opcions.ofertants.ids, text: (v: string) => opcions.ofertants.noms[v] ?? v },
        ]}
        valors={f.valors}
        onValors={f.setValors}
        rang={{ etiquetaKey: 'env.c_data', desDe: f.desDe, finsA: f.finsA, onCanvi: f.setRang }}
        mostrant={total}
        total={totalSenseFiltres}
      />

      {errorKey ? (
        <p className="text-sm text-error" role="alert">{t(errorKey)}</p>
      ) : !dades ? (
        <CarregantSeccio files={5} ambCapcalera={false} />
      ) : (
        <>
          <FranjaXifres carregant={carregant} xifres={[
            { clau: 'env-lliurats', etiqueta: t('env.x_lliurats'), valor: nombre(dades.totals.lliurats, 0) },
            { clau: 'env-retornats', etiqueta: t('env.x_retornats'), valor: nombre(dades.totals.retornats, 0) },
            { clau: 'env-pendents', etiqueta: t('env.x_pendents'), valor: nombre(dades.totals.pendents, 0) },
          ]} />
          <TaulaEnvasos files={files} buitKey={buitKey} carregant={carregant}
            onObre={(x, a) => dialeg.obre({ envasos: x.canalizacion_id, accio: a ?? null })} />
          {total > MIDA_PAGINA_ENVASOS && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2" data-testid="env-paginacio">
              <span className="text-sm text-muted-foreground tabular-nums" aria-live="polite">
                {t('off.pag_rang', { a: pag.a, b: pag.b, total: pag.total })}
              </span>
              <div className="flex gap-2">
                <Button variant="outline" className="h-11 shrink-0 whitespace-nowrap md:h-8" disabled={pagina === 0 || carregant}
                  onClick={() => anaAPagina(pagina - 1)}>
                  <ChevronLeft className="size-4" aria-hidden /> {t('off.pag_anterior')}
                </Button>
                <Button variant="outline" className="h-11 shrink-0 whitespace-nowrap md:h-8" disabled={pagina >= nPagines - 1 || carregant}
                  onClick={() => anaAPagina(pagina + 1)}>
                  {t('off.pag_seguent')} <ChevronRight className="size-4" aria-hidden />
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      <DialegEnvasos canalizacionId={obert} accio={accio}
        onAccio={(a) => dialeg.obre({ envasos: obert, accio: a })}
        onTanca={dialeg.tanca} onCanvi={recarrega} onObreOperacio={obreOperacio} />
    </div>
  )
}

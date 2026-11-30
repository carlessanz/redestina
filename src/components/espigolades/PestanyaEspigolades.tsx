// «Espigolades» (fase 4 de diciembre, 30-11-2026; feedback Dani & Sebas 4.1-4.2): la pestaña de
// «Entrades i sortides» (`?pestanya=espigolades`) que sustituye el seguimiento de jornadas del ARA.
// Una fila por espigolada (oferta de tipo espigolada) con sus salidas desplegables.
//
//   · Totales arriba (de TODO lo filtrado): espigolades, kilos, participantes y cuántas no los
//     tienen todavía.
//   · Filtros propios: periodo (sobre la fecha de la espigolada), proyecto, responsable, productor,
//     comarca, estado de la oferta, «Participants» (sense · amb) y buscador; paginación de 25.
//   · Clicar la fila abre la ficha (`DialegEspigolada`, `?espigolada=<id>`); el chevron despliega
//     las salidas con sus albaranes.
//
// Datos: `espigolades_llistat()` (solo el equipo). Patrones copiados de «Envasos pendents de
// retorn»: la página va atada a la clave de los filtros, el buscador va al servidor con espera y
// cada petición lleva su número para que una respuesta lenta no pise a una nueva. La lógica pura
// vive en `lib/espigolades.ts`.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useT } from '../../lib/i18n'
import { kg, nombre } from '../../lib/format'
import { nombrePagines, textPagina } from '../../lib/llistatOfertes'
import { etiquetaEstatOferta } from '../../lib/procesOferta'
import {
  ESTATS_FILTRE_ESPIGOLADES, FILTRE_PARTICIPANTS, LIMIT_OPCIONS_ESPIGOLADES, MIDA_PAGINA_ESPIGOLADES,
  ambFiltresEspigolades, argsFiltresEspigolades, clauErrorEspigolades, clauFiltreParticipants, opcionsEspigolades,
  rangInvertitEspigolades, textProjecte, type OpcionsLlista, type PaginaEspigolades,
} from '../../lib/espigolades'
import { carregaEspigolades, carregaProjectes } from '../../lib/espigoladesApi'
import type { EspigoladesFiltres, EstadoExcedente, ProjecteSubvencio } from '../../types'
import { useFiltresLlistat } from '../../hooks/useFiltresLlistat'
import { useCerca } from '../../hooks/useCerca'
import { useDialegPerUrl } from '../../hooks/useDialegPerUrl'
import { useMembresEquip } from '../../hooks/useMembresEquip'
import BarraFiltres from '../BarraFiltres'
import CarregantSeccio from '../CarregantSeccio'
import FranjaXifres from '../sortides/FranjaXifres'
import TaulaEspigolades from './TaulaEspigolades'
import DialegEspigolada from './DialegEspigolada'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

/** La espera del buscador antes de preguntar al servidor (la de «Entrades i sortides»). */
const ESPERA_CERCA_MS = 300
const OPCIONS_BUIDES: { productors: OpcionsLlista; comarques: string[] } = { productors: { ids: [], noms: {} }, comarques: [] }

export default function PestanyaEspigolades() {
  const { t } = useT()

  // --- La ficha de una espigolada, en la URL (`?espigolada=<excedente_id>`) -----------------
  const dialeg = useDialegPerUrl(['espigolada'] as const)
  const oberta = dialeg.valors.espigolada

  // --- Filtros y buscador --------------------------------------------------------------------
  const f = useFiltresLlistat('equip-espigolades')
  const { cerca, setCerca } = useCerca()
  const [cercaServ, setCercaServ] = useState(cerca)
  useEffect(() => {
    const id = setTimeout(() => setCercaServ(cerca), ESPERA_CERCA_MS)
    return () => clearTimeout(id)
  }, [cerca])
  const args = useMemo(
    () => argsFiltresEspigolades({ valors: f.valors, desDe: f.desDe, finsA: f.finsA, cerca: cercaServ }),
    [f.valors, f.desDe, f.finsA, cercaServ],
  )
  const clauArgs = JSON.stringify(args)
  const invertit = rangInvertitEspigolades(args)
  const filtrat = ambFiltresEspigolades(args)
  // Sube tras guardar en la ficha: todo se relee.
  const [versio, setVersio] = useState(0)
  const recarrega = useCallback(() => setVersio((v) => v + 1), [])

  // --- Las opciones: productores y comarcas del listado sin filtros; proyectos y equipo --------
  const [opcions, setOpcions] = useState(OPCIONS_BUIDES)
  const [totalSenseFiltres, setTotalSenseFiltres] = useState(0)
  const [projectes, setProjectes] = useState<ProjecteSubvencio[]>([])
  const { membres } = useMembresEquip()
  useEffect(() => {
    let viu = true
    void Promise.all([carregaEspigolades({}, LIMIT_OPCIONS_ESPIGOLADES, 0), carregaProjectes()]).then(([r, p]) => {
      if (!viu) return
      if (r.ok) {
        setOpcions(opcionsEspigolades(r.data.files))
        setTotalSenseFiltres(r.data.total)
      }
      if (p.ok) setProjectes(p.data)
    })
    return () => { viu = false }
  }, [versio])
  const nomProjecte = useMemo(() => Object.fromEntries(projectes.map((p) => [p.id, textProjecte(p)])) as Record<string, string>, [projectes])
  const nomMembre = useMemo(() => Object.fromEntries(membres.map((m) => [m.id, m.nom])) as Record<string, string>, [membres])

  // --- La página, atada a la clave de los filtros --------------------------------------------
  const [paginaFiltres, setPaginaFiltres] = useState({ clau: clauArgs, n: 0 })
  const pagina = paginaFiltres.clau === clauArgs ? paginaFiltres.n : 0
  const anaAPagina = (n: number) => setPaginaFiltres({ clau: clauArgs, n })
  const [dades, setDades] = useState<PaginaEspigolades | null>(null)
  const [carregant, setCarregant] = useState(true)
  const [errorKey, setErrorKey] = useState<string | null>(null)
  const peticio = useRef(0)

  useEffect(() => {
    const meva = ++peticio.current
    if (invertit) { setErrorKey('esp.err_rang'); setCarregant(false); return }
    setErrorKey(null)
    setCarregant(true)
    void carregaEspigolades(JSON.parse(clauArgs) as EspigoladesFiltres, MIDA_PAGINA_ESPIGOLADES, pagina * MIDA_PAGINA_ESPIGOLADES).then((r) => {
      if (meva !== peticio.current) return
      if (!r.ok) { setErrorKey(clauErrorEspigolades(r.missatge, r.codi) ?? 'esp.err_carrega'); setDades(null); setCarregant(false); return }
      // La página se ha quedado más allá del final: a la última.
      if (r.data.files.length === 0 && pagina > 0 && r.data.total > 0) {
        setPaginaFiltres({ clau: clauArgs, n: nombrePagines(r.data.total, MIDA_PAGINA_ESPIGOLADES) - 1 })
        return
      }
      setErrorKey(null)
      setDades(r.data)
      setCarregant(false)
    })
  }, [clauArgs, invertit, pagina, versio])

  // --- El desglose de las salidas: qué filas están abiertas -----------------------------------
  const [oberts, setOberts] = useState<Set<string>>(new Set())
  const desplega = (id: string) => setOberts((ant) => {
    const n = new Set(ant)
    if (n.has(id)) n.delete(id); else n.add(id)
    return n
  })

  // --- Lo que se pinta -----------------------------------------------------------------------
  const files = dades?.files ?? []
  const total = dades?.total ?? 0
  const nPagines = nombrePagines(total, MIDA_PAGINA_ESPIGOLADES)
  const pag = textPagina(pagina, files.length, total, MIDA_PAGINA_ESPIGOLADES)
  const buitKey = filtrat ? 'esp.no_match' : 'esp.buit'

  return (
    <div className="space-y-4" data-testid="esp-pestanya">
      <p className="text-sm text-muted-foreground">{t('esp.subtitle')}</p>
      <Input type="search" placeholder={t('esp.search')} value={cerca} onChange={(e) => setCerca(e.target.value)}
        aria-label={t('esp.search')} data-testid="esp-cerca" />
      <BarraFiltres
        id="esp"
        desplegables={[
          { clau: 'projecte', etiquetaKey: 'esp.f_projecte', opcions: projectes.map((p) => p.id), text: (v: string) => nomProjecte[v] ?? v },
          { clau: 'responsable', etiquetaKey: 'esp.c_responsable', opcions: membres.map((m) => m.id), text: (v: string) => nomMembre[v] ?? v, cercador: false },
          { clau: 'productor', etiquetaKey: 'esp.c_productor', opcions: opcions.productors.ids, text: (v: string) => opcions.productors.noms[v] ?? v },
          { clau: 'comarca', etiquetaKey: 'fl.d_comarca', opcions: opcions.comarques },
          { clau: 'estat', etiquetaKey: 'esp.c_estat', opcions: [...ESTATS_FILTRE_ESPIGOLADES], text: (v: string) => t(etiquetaEstatOferta(v as EstadoExcedente).key), cercador: false },
          { clau: 'participants', etiquetaKey: 'esp.c_participants', opcions: [...FILTRE_PARTICIPANTS], text: (v: string) => t(clauFiltreParticipants(v)), cercador: false },
        ]}
        valors={f.valors}
        onValors={f.setValors}
        rang={{ etiquetaKey: 'esp.c_data', desDe: f.desDe, finsA: f.finsA, onCanvi: f.setRang }}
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
            { clau: 'esp-espigolades', etiqueta: t('esp.x_espigolades'), valor: nombre(dades.totals.espigolades, 0) },
            { clau: 'esp-kg', etiqueta: t('esp.x_kg'), valor: `${kg(dades.totals.kg_total)} kg` },
            { clau: 'esp-kg-canalitzats', etiqueta: t('esp.x_kg_canalitzats'), valor: `${kg(dades.totals.kg_canalitzats)} kg` },
            { clau: 'esp-kg-conciliats', etiqueta: t('esp.x_kg_conciliats'), valor: `${kg(dades.totals.kg_conciliats)} kg` },
            { clau: 'esp-participants', etiqueta: t('esp.x_participants'), valor: nombre(dades.totals.participants_totals, 0) },
            { clau: 'esp-sense-participants', etiqueta: t('esp.x_sense_participants'), valor: nombre(dades.totals.sense_participants, 0) },
          ]} />
          <TaulaEspigolades files={files} buitKey={buitKey} carregant={carregant} oberts={oberts} onDesplega={desplega}
            onObre={(x) => dialeg.obre({ espigolada: x.excedente_id })} />
          {total > MIDA_PAGINA_ESPIGOLADES && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2" data-testid="esp-paginacio">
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

      <DialegEspigolada excedenteId={oberta} onTanca={dialeg.tanca} onCanvi={recarrega} />
    </div>
  )
}

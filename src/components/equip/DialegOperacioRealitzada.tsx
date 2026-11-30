// «Registrar operació realitzada» (proceso 3.7 del cliente; fase 5 del plan de noviembre de 2026).
//
// POR QUÉ EXISTE. Parte de lo que canaliza la Fundació pasa fuera de la plataforma (una llamada,
// una entrega que ya se hizo): hasta ahora no había forma de que constara sin recorrer el ciclo
// entero —publicar, interés, asignación, recogida, validación— con fechas que no eran las reales.
// Aquí el equipo (Superadmin y Dinamitzador, `pot_aprovar()`) la registra de una vez, con la
// FECHA EN QUE OCURRIÓ, y la base hace el ciclo en una transacción sin avisar a nadie
// (`registrar_operacio_realitzada()`, 20270619100200): oferta `origen = 'registre'` → asignación →
// recogida validada con esa fecha → ENT + REC (donación) o conciliada sin albarán → destinos del
// sobrante → `cerrada`.
//
// ⚠️ NO es un segundo formulario de alta: no pregunta lo que solo sirve para publicar (franja,
//    disponibilidad, envases, fotos). Reutiliza las piezas del alta asistida: la lista de
//    productoras (`useProductorsActius`), el descriptor de `crear-oferta/campos` para productos,
//    lugares y subcausas, las entidades con su compatibilidad (`useEntitatsAssignables`) y el
//    catálogo de destinos de `DestiFinal`. Lo que la base rechazaría lo anticipa
//    `errorOperacio()` (`lib/operacioRealitzada.ts`, puro y con pruebas).
//
// VARIOS PRODUCTOS (feedback Dani & Sebas 3.6, fase 6 de diciembre): lo común (productora, fecha,
// hora, lugar, tipo, modalidad, causa, envases y observaciones) se rellena una vez y cada producto
// es una tarjeta (`TargetaProducteOperacio`) con sus kg, sus entidades y sus destinos, que se
// pliega con un resumen. Con UN producto se llama a la RPC de siempre, sin cambios; con dos o más,
// a `registrar_operacio_realitzada_multiple()` (20270626100000), que las registra todas o ninguna
// y las agrupa en una disponibilitat `D-…`. Un error de la base con `detail.linia` se pinta en la
// tarjeta de ese producto; los de lo común, en el pie.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { Loader2, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { useT } from '../../lib/i18n'
import { avuiMadrid, nombre } from '../../lib/format'
import { textError } from '../../lib/textError'
import { carregaCamps, carregaCatalegDestins, etiquetaFamilia } from '../../lib/ofertes'
import type { CatalogosOferta, DestiCataleg } from '../../lib/ofertes'
import { catalegDelDescriptor, opcionsSubcausa } from '../../lib/causes'
import { opcioFitxa } from '../../lib/opcionsSelector'
import { comprovaConvenis } from '../../lib/aprovarResposta'
import {
  MAX_OBSERVACIONS, MAX_PRODUCTES, argumentsOperacio, argumentsOperacioMultiple, clauErrorOperacioMultiple,
  entitatAdmet, errorOperacio, errorsOperacioMultiple, formDeLinia, formInicial, horaMadrid, limitsData,
  producteBuit, producteSeguent, propietariOperacio, resumKg, resumProducte, separaForm, textOfertaOperacio,
} from '../../lib/operacioRealitzada'
import type {
  ComunsOperacio, ContextTextOperacio, ProducteOperacio, RespostaOperacioMultiple,
} from '../../lib/operacioRealitzada'
import { registraOperacioRealitzada, registraOperacioRealitzadaMultiple } from '../../lib/operacioRealitzadaApi'
import { useProductorsActius } from '../../hooks/useProductorsActius'
import { useEntitatsAssignables } from '../../hooks/useEntitatsAssignables'
import type { EntitatTria } from '../../hooks/useEntitatsAssignables'
import type { Modalitat, ResultatOperacioRealitzada } from '../../types'
import { cn } from '../../lib/utils'
import CercadorOpcions from '../CercadorOpcions'
import SelectorModalitat from '../SelectorModalitat'
import Desplegable from '../Desplegable'
import TriaSiNo from '../TriaSiNo'
import TargetaProducteOperacio, {
  ETIQUETA, OPCIONAL, colorQueden, textQueden,
} from './TargetaProducteOperacio'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'

interface Props {
  obert: boolean
  onTancar: () => void
  /** Tras registrar: quien monta el diálogo decide si relee algo. El diálogo ya se ha cerrado. */
  onFet?: (r: ResultatOperacioRealitzada | RespostaOperacioMultiple) => void
}

type Traductor = (clau: string, params?: Record<string, string | number>) => string

const MODALITATS: readonly Modalitat[] = ['donacio', 'venda', 'maquila']
/** Un solo aviso de error a la vez: el siguiente intento sustituye al anterior. */
const TOAST_ERROR = 'operacio-realitzada-error'

/** Un producto en pantalla: su clave estable (para React), si está plegado y lo tecleado. */
interface Targeta {
  clau: number
  plegat: boolean
  p: ProducteOperacio
}

/** Un error de la base: de lo común (`linia = null`) o de un producto (1-based). */
interface ErrorServidor {
  linia: number | null
  msg: string
}

function comunsInicials(): ComunsOperacio {
  return separaForm(formInicial(avuiMadrid())).comuns
}

/** Un título de bloque del formulario. */
function TitolBloc({ children }: { children: string }) {
  return <h3 className="text-base font-semibold">{children}</h3>
}

/**
 * `sense_conveni`: a QUIÉN le falta (el genérico no dice de qué parte). Mira las entidades que se
 * le pasan (las del producto que falló o, si no se sabe, todas). `null` = no se pudo concretar.
 */
async function textSenseConveni(
  t: Traductor, modalitat: Modalitat, productor: string, ids: readonly string[], entitats: readonly EntitatTria[],
): Promise<string | null> {
  const parts: string[] = []
  for (const id of [...new Set(ids)]) {
    const falta = await comprovaConvenis({ modalitat, productor_id: productor }, id, t)
    const nom = entitats.find((e) => e.id === id)?.nombre
    if (falta && !parts.includes(falta)) parts.push(nom && falta.includes(t('od.conv_entity')) ? `${falta} (${nom})` : falta)
  }
  return parts.length ? t('od.conv_missing', { parts: parts.join(' · ') }) : null
}

export default function DialegOperacioRealitzada({ obert, onTancar, onFet }: Props) {
  const { t, lang } = useT()
  const navega = useNavigate()
  const avui = avuiMadrid()
  const limits = limitsData(avui)
  const [comuns, setComuns] = useState<ComunsOperacio>(comunsInicials)
  const [targetes, setTargetes] = useState<Targeta[]>(() => [{ clau: 0, plegat: false, p: producteBuit() }])
  const seguentClau = useRef(1)
  const cos = useRef<HTMLDivElement>(null)
  const { productors, carregant } = useProductorsActius(obert)
  const { entitats, matriu, reglaNat } = useEntitatsAssignables(obert)
  /** El descriptor de la productora elegida: productos, lugares y subcausas. */
  const [cat, setCat] = useState<CatalogosOferta | null>(null)
  const [carregantCat, setCarregantCat] = useState(false)
  const [destinsCat, setDestinsCat] = useState<DestiCataleg[]>([])
  /** Tras el primer intento se enseña qué falta (antes, el formulario no riñe a medio rellenar). */
  const [intentat, setIntentat] = useState(false)
  const [enviant, setEnviant] = useState(false)
  const [errorServidor, setErrorServidor] = useState<ErrorServidor | null>(null)

  // Al cerrar, todo de cero: el siguiente registro no hereda nada del anterior.
  useEffect(() => {
    if (obert) return
    setComuns(comunsInicials())
    setTargetes([{ clau: 0, plegat: false, p: producteBuit() }])
    seguentClau.current = 1
    setCat(null)
    setIntentat(false)
    setErrorServidor(null)
  }, [obert])

  useEffect(() => {
    if (!obert) return
    let viu = true
    carregaCatalegDestins().then((c) => { if (viu) setDestinsCat(c) }).catch(() => { /* sin catálogo, sin destinos */ })
    return () => { viu = false }
  }, [obert])

  // El descriptor de la productora: el mismo que el alta (`crear-oferta/campos`).
  useEffect(() => {
    if (!obert || !comuns.productor) { setCat(null); return }
    let viu = true
    setCarregantCat(true)
    void carregaCamps(comuns.productor).then((r) => {
      if (!viu) return
      setCarregantCat(false)
      if (!r.ok || !r.data) { setCat(null); toast.error(textError(t, r.error)); return }
      const c = r.data.catalogos
      setCat(c)
      // El lugar: el principal (o el que propone la Operativa); si no hay, el que diga la base.
      const principal = c.ubicaciones.find((u) => u.es_principal)?.id
        ?? r.data.predeterminats?.ubicacio ?? c.ubicaciones[0]?.id ?? ''
      setComuns((f) => ({ ...f, ubicacio: c.ubicaciones.some((u) => u.id === f.ubicacio) ? f.ubicacio : principal }))
    })
    return () => { viu = false }
  }, [obert, comuns.productor, t])

  const opcionsProductor = useMemo(
    () => productors.map((p) => ({ valor: p.id, text: p.nom, detall: p.poblacio ?? undefined })),
    [productors],
  )
  const opcionsProducte = useMemo(
    () => (cat?.productos ?? []).map((p) => ({
      valor: p.nombre, text: p.nombre, detall: p.familia ? etiquetaFamilia(p.familia, cat, lang) : undefined,
    })),
    [cat, lang],
  )
  const catalegCauses = useMemo(() => catalegDelDescriptor(cat?.causas), [cat])
  const opcionsCausa = useMemo(() => opcionsSubcausa(catalegCauses, lang), [catalegCauses, lang])
  const opcionsLloc = useMemo(
    () => (cat?.ubicaciones ?? []).map((u) => ({
      valor: u.id, text: [u.alias, u.municipio].filter(Boolean).join(' · ') || '—',
    })),
    [cat],
  )
  // Solo las entidades que pueden recibir la modalidad elegida (tipo y P8): las demás, la base las
  // rechazaría.
  const opcionsEntitat = useMemo(() => {
    const m = comuns.modalitat
    return entitats
      .filter((e) => !m || entitatAdmet(e, m, matriu, reglaNat))
      .map((e) => opcioFitxa({ id: e.id, nom: e.nombre, poblacio: e.poblacion, nif: e.nif, rao: e.razon_social }))
  }, [entitats, comuns.modalitat, matriu, reglaNat])

  const productes = targetes.map((x) => x.p)
  const multi = targetes.length > 1
  // Con un producto, la validación de siempre; con varios, lo común aparte y cada producto el suyo.
  const errorUnic = multi ? null : errorOperacio(formDeLinia(comuns, productes[0]), avui, horaMadrid())
  const errorsMulti = multi ? errorsOperacioMultiple(comuns, productes, avui, horaMadrid()) : null
  const venda = comuns.modalitat === 'venda'
  const espigolada = comuns.tipus === 'espigolada'

  const set = <K extends keyof ComunsOperacio>(camp: K, v: ComunsOperacio[K]) => {
    setErrorServidor(null)
    setComuns((f) => ({ ...f, [camp]: v }))
  }
  function canviaProductor(id: string) {
    setErrorServidor(null)
    // Otra productora: otros lugares; los productos del catálogo siguen valiendo.
    setComuns((f) => ({ ...f, productor: id, ubicacio: '' }))
  }
  function canviaModalitat(m: Modalitat | '') {
    setErrorServidor(null)
    setComuns((f) => ({ ...f, modalitat: m }))
    // Una entidad que no puede recibir la nueva modalidad se vacía, en todos los productos (la
    // base la rechazaría).
    setTargetes((ts) => ts.map((x) => ({
      ...x,
      p: {
        ...x.p,
        destinataris: x.p.destinataris.map((d) => {
          const e = entitats.find((y) => y.id === d.entitat)
          return e && m && !entitatAdmet(e, m, matriu, reglaNat) ? { ...d, entitat: '' } : d
        }),
      },
    })))
  }
  function canviaTipus(v: string) {
    // La espigolada solo es donación (`espigolada_nomes_donacio`).
    if (v === 'espigolada') canviaModalitat('donacio')
    set('tipus', v === 'espigolada' ? 'espigolada' : 'excedent')
  }
  function canviaProducte(clau: number, fn: (p: ProducteOperacio) => ProducteOperacio) {
    setErrorServidor(null)
    setTargetes((ts) => ts.map((x) => (x.clau === clau ? { ...x, p: fn(x.p) } : x)))
  }
  function afegeixProducte() {
    setErrorServidor(null)
    const clau = seguentClau.current++
    // Los de antes se pliegan (enseñan su resumen) y el nuevo hereda sus entidades, sin kg.
    setTargetes((ts) => [
      ...ts.map((x) => ({ ...x, plegat: true })),
      { clau, plegat: false, p: producteSeguent(ts[ts.length - 1]?.p) },
    ])
  }
  function treuProducte(clau: number) {
    setErrorServidor(null)
    setTargetes((ts) => {
      const r = ts.filter((x) => x.clau !== clau)
      // Con uno solo vuelve a ser el formulario de siempre: desplegado.
      return r.length === 1 ? [{ ...r[0], plegat: false }] : r
    })
  }
  /** Despliega los productos con error (1-based) y lleva la vista al primero. */
  function mostraLinies(linies: readonly number[]) {
    if (linies.length === 0) return
    setTargetes((ts) => ts.map((x, i) => (linies.includes(i + 1) ? { ...x, plegat: false } : x)))
    window.setTimeout(() => {
      cos.current?.querySelector(`[data-linia="${linies[0]}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    }, 0)
  }

  /** Lo que el texto de la oferta necesita y el formulario no tiene. */
  function contextText(): ContextTextOperacio {
    const prod = productors.find((p) => p.id === comuns.productor)
    const lloc = cat?.ubicaciones.find((u) => u.id === comuns.ubicacio)
    return {
      productor: prod?.nom ?? '',
      municipi: lloc?.municipio ?? prod?.poblacio ?? '',
      mapsLloc: lloc?.gmaps_url ?? null,
      cataleg: catalegCauses,
    }
  }

  async function registraUnic() {
    const form = formDeLinia(comuns, productes[0])
    const err = errorOperacio(form, avuiMadrid(), horaMadrid())
    if (err) { toast.error(t(err), { id: TOAST_ERROR }); return }
    // El texto de «Comparteix»: el mismo compositor que el alta (`_shared/textOferta.ts`).
    const text = textOfertaOperacio(form, contextText())
    setEnviant(true)
    const r = await registraOperacioRealitzada(argumentsOperacio(form, text))
    if (!r.ok) {
      let msg = textError(t, r)
      if (r.missatge.includes('sense_conveni') && form.modalitat) {
        const ids = form.destinataris.filter((x) => x.entitat).map((x) => x.entitat)
        msg = (await textSenseConveni(t, form.modalitat, form.productor, ids, entitats)) ?? msg
      }
      setEnviant(false)
      setErrorServidor({ linia: null, msg })
      toast.error(msg, { id: TOAST_ERROR })
      return
    }
    setEnviant(false)
    const id = r.data.excedente_id
    toast.dismiss(TOAST_ERROR)
    toast.success(t('opr.ok', { id: r.data.id_excedente }), {
      duration: 10_000,
      action: { label: t('opr.obre'), onClick: () => navega(`/equip/ofertes/${id}`) },
    })
    onTancar()
    onFet?.(r.data)
  }

  async function registraMultiple() {
    const { general, perLinia } = errorsOperacioMultiple(comuns, productes, avuiMadrid(), horaMadrid())
    const ambError = perLinia.flatMap((e, i) => (e ? [i + 1] : []))
    if (general || ambError.length) {
      toast.error(general ? t(general) : textRevisa(ambError[0]), { id: TOAST_ERROR })
      mostraLinies(ambError)
      return
    }
    const ctx = contextText()
    const textos = productes.map((p) => textOfertaOperacio(formDeLinia(comuns, p), ctx))
    setEnviant(true)
    const r = await registraOperacioRealitzadaMultiple(argumentsOperacioMultiple(comuns, productes, textos))
    if (!r.ok) {
      const clau = clauErrorOperacioMultiple(r.missatge)
      let msg = clau ? t(clau) : textError(t, r)
      if (r.missatge.includes('sense_conveni') && comuns.modalitat) {
        const de = r.linia ? [productes[r.linia - 1]] : productes
        const ids = de.flatMap((p) => p.destinataris.filter((x) => x.entitat).map((x) => x.entitat))
        msg = (await textSenseConveni(t, comuns.modalitat, comuns.productor, ids, entitats)) ?? msg
      }
      setEnviant(false)
      setErrorServidor({ linia: r.linia, msg })
      toast.error(r.linia ? `${t('opm.producte_num', { num: r.linia })}: ${msg}` : msg, { id: TOAST_ERROR })
      if (r.linia) mostraLinies([r.linia])
      return
    }
    setEnviant(false)
    const primera = r.data.linies[0]?.excedente_id
    toast.dismiss(TOAST_ERROR)
    toast.success(t('opm.ok', { codi: r.data.codi, n: r.data.n_linies }), {
      duration: 10_000,
      action: primera ? { label: t('opr.obre'), onClick: () => navega(`/equip/ofertes/${primera}`) } : undefined,
    })
    onTancar()
    onFet?.(r.data)
  }

  async function registra() {
    setIntentat(true)
    if (multi) await registraMultiple()
    else await registraUnic()
  }

  /** «Revisa el producte 2 (Porro).» */
  function textRevisa(linia: number): string {
    const nom = resumProducte(productes[linia - 1] ?? producteBuit()).producte
    return nom ? t('opm.revisa', { num: linia, producte: nom }) : t('opm.revisa_sense_nom', { num: linia })
  }

  /** El error de un producto (ya traducido): el de la base para esa línea o, tras intentarlo, el del cliente. */
  function errorDeLinia(idx: number): string | null {
    if (!multi) return null
    if (errorServidor?.linia === idx + 1) return errorServidor.msg
    const e = intentat ? errorsMulti?.perLinia[idx] : null
    return e ? t(e) : null
  }

  // El pie: con un producto, lo de siempre; con varios, lo común o a qué producto ir.
  let errorPeu: string | null = null
  if (errorServidor && errorServidor.linia == null) errorPeu = errorServidor.msg
  else if (!multi && intentat && errorUnic) errorPeu = t(errorUnic)
  else if (multi && errorServidor?.linia) errorPeu = textRevisa(errorServidor.linia)
  else if (multi && intentat && errorsMulti) {
    const primera = errorsMulti.perLinia.findIndex((e) => e)
    if (errorsMulti.general) errorPeu = t(errorsMulti.general)
    else if (primera >= 0) errorPeu = textRevisa(primera + 1)
  }

  const resumUnic = resumKg(productes[0])
  const kgTotal = productes.reduce((a, p) => a + resumKg(p).total, 0)
  const totsQuadren = productes.every((p) => resumKg(p).queden === 0)

  return (
    <Dialog open={obert} onOpenChange={(v) => { if (!v && !enviant) onTancar() }}>
      {/* Sin cerrar al pinchar fuera, como el alta asistida: un clic despistado a media
          operación sería caro. */}
      <DialogContent
        className="flex max-h-[88dvh] flex-col gap-4 p-4 sm:p-6"
        onPointerDownOutside={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
        data-testid="dialeg-operacio-realitzada"
      >
        <DialogHeader className="shrink-0 pr-8 text-left">
          <DialogTitle className="text-left">{t('opr.titol')}</DialogTitle>
          <DialogDescription className="max-sm:sr-only">{t('opr.hint')}</DialogDescription>
        </DialogHeader>

        <div ref={cos} className="min-h-0 flex-1 space-y-6 overflow-x-hidden overflow-y-auto pr-1">
          {/* 1. Quién y dónde (común a todos los productos) */}
          <section className="space-y-3">
            <TitolBloc>{t('opr.s_qui')}</TitolBloc>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <Label htmlFor="opr-productor" className={ETIQUETA}>{t('canalz.c_productor')}</Label>
                <CercadorOpcions id="opr-productor" name="productor" opcions={opcionsProductor}
                  valor={comuns.productor || null} onChange={canviaProductor}
                  placeholder={t('canalz.nova_cerca')} disabled={carregant}
                  invalid={intentat && !comuns.productor} />
              </div>
              <div className="min-w-0">
                <Label htmlFor="opr-lloc" className={ETIQUETA}>{t('opr.f_lloc')}</Label>
                {cat && opcionsLloc.length === 0
                  ? <p className="text-sm text-muted-foreground">{t('opr.lloc_cap')}</p>
                  : (
                    <Desplegable id="opr-lloc" value={comuns.ubicacio} opcions={opcionsLloc}
                      placeholder={t('desti.tria')} disabled={!cat} onChange={(v) => set('ubicacio', v)} />
                  )}
              </div>
            </div>
            {carregantCat && (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin" />{t('c.loading')}
              </p>
            )}
          </section>

          {/* 2. Cuándo */}
          <section className="space-y-3">
            <TitolBloc>{t('opr.s_quan')}</TitolBloc>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <Label htmlFor="opr-data" className={ETIQUETA}>{t('opr.f_data')}</Label>
                <Input id="opr-data" type="date" value={comuns.data} min={limits.min} max={limits.max}
                  className="h-11 md:h-8" onChange={(e) => set('data', e.target.value)} />
                <p className="mt-1 text-xs text-muted-foreground">{t('opr.data_hint')}</p>
              </div>
              <div className="min-w-0">
                <Label htmlFor="opr-hora" className={ETIQUETA}>
                  {t('opr.f_hora')}<span className={OPCIONAL}>{t('po.optional')}</span>
                </Label>
                <Input id="opr-hora" type="time" value={comuns.hora} className="h-11 md:h-8"
                  onChange={(e) => set('hora', e.target.value)} />
              </div>
            </div>
          </section>

          {/* 3. Qué operación */}
          <section className="space-y-3">
            <TitolBloc>{t('opr.s_operacio')}</TitolBloc>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="min-w-0">
                <p id="opr-tipus-l" className={cn(ETIQUETA, 'text-sm font-medium')}>{t('fl.d_tipus_operacio')}</p>
                <TriaSiNo id="opr-tipus" aria-labelledby="opr-tipus-l" valor={comuns.tipus} onChange={canviaTipus}
                  opcions={[
                    { valor: 'excedent', text: t('tipop.excedent') },
                    { valor: 'espigolada', text: t('tipop.espigolada') },
                  ]} />
              </div>
              <div className="min-w-0">
                <Label htmlFor="opr-modalitat" className={ETIQUETA}>{t('opr.f_modalitat')}</Label>
                {espigolada
                  ? <p className="text-sm">{t('od.mod_donacio')} <span className="text-muted-foreground">· {t('opr.espigolada_donacio')}</span></p>
                  : (
                    <SelectorModalitat id="opr-modalitat" name="modalitat" modalitats={MODALITATS}
                      valor={comuns.modalitat} onCanvi={canviaModalitat} className="w-full" />
                  )}
              </div>
              <div className="min-w-0 sm:col-span-2">
                <Label htmlFor="opr-subcausa" className={ETIQUETA}>
                  {t('opr.f_subcausa')}<span className={OPCIONAL}>{t('po.optional')}</span>
                </Label>
                <Desplegable id="opr-subcausa" value={comuns.subcausa} opcions={opcionsCausa}
                  buit={t('c.none')} disabled={!cat} onChange={(v) => set('subcausa', v)} />
              </div>
              {/* Envases con retorno (fase 3 de diciembre): si se devuelven y de quién son. */}
              <div className="min-w-0" data-testid="opr-retorn-envasos">
                <p id="opr-retorn-l" className={cn(ETIQUETA, 'text-sm font-medium')}>
                  {t('env.f_retorn')}<span className={OPCIONAL}>{t('po.optional')}</span>
                </p>
                <TriaSiNo id="opr-retorn" aria-labelledby="opr-retorn-l" valor={comuns.retornEnvasos || null}
                  onChange={(v) => set('retornEnvasos', v === 'si' ? 'si' : 'no')}
                  opcions={[{ valor: 'si', text: t('c.yes') }, { valor: 'no', text: t('c.no') }]} />
              </div>
              {comuns.retornEnvasos === 'si' && (
                <div className="min-w-0" data-testid="opr-envasos-propietari">
                  <p id="opr-propietari-l" className={cn(ETIQUETA, 'text-sm font-medium')}>{t('env.f_propietari')}</p>
                  <TriaSiNo id="opr-propietari" aria-labelledby="opr-propietari-l" valor={propietariOperacio(comuns)}
                    onChange={(v) => set('propietariEnvasos', v === 'fundacio' ? 'fundacio' : 'ofertant')}
                    opcions={[
                      { valor: 'ofertant', text: t('env.prop_ofertant') },
                      { valor: 'fundacio', text: t('env.prop_fundacio') },
                    ]} />
                  {!comuns.propietariEnvasos && (
                    <p className="mt-1 text-xs text-muted-foreground">{t('env.prop_suggerit')}</p>
                  )}
                </div>
              )}
            </div>
          </section>

          {/* 4. Los productos: cada uno con sus kg, sus entidades y sus destinos */}
          <section className="space-y-3">
            <TitolBloc>{t(multi ? 'opm.s_productes' : 'opm.s_producte')}</TitolBloc>
            {multi && <p className="text-sm text-muted-foreground">{t('opm.productes_hint')}</p>}
            {comuns.modalitat && opcionsEntitat.length === 0 && entitats.length > 0 && (
              <p className="rounded-md bg-aviso-fondo p-2 text-sm text-aviso">{t('opr.sense_compat')}</p>
            )}
            {targetes.map((x, idx) => (
              <TargetaProducteOperacio key={x.clau} idx={idx} multi={multi} producte={x.p} plegat={multi && x.plegat}
                onPlega={() => setTargetes((ts) => ts.map((y) => (y.clau === x.clau ? { ...y, plegat: !y.plegat } : y)))}
                onCanvia={(fn) => canviaProducte(x.clau, fn)} onTreu={() => treuProducte(x.clau)}
                opcionsProducte={opcionsProducte} catalegCarregat={!!cat} teProductor={!!comuns.productor}
                opcionsEntitat={opcionsEntitat} venda={venda} destinsCat={destinsCat} intentat={intentat}
                error={errorDeLinia(idx)}
                kgInvalid={intentat && (multi ? errorsMulti?.perLinia[idx] : errorUnic) === 'opr.err_kg'} />
            ))}
            {targetes.length < MAX_PRODUCTES && (
              <Button variant="outline" type="button" data-testid="opm-afegeix-producte"
                className="h-11 w-full whitespace-normal sm:w-auto md:h-8" onClick={afegeixProducte}>
                <Plus className="size-4" /> {t('opm.afegeix_producte')}
              </Button>
            )}
          </section>

          {/* 5. Observaciones */}
          <section className="space-y-1.5">
            <Label htmlFor="opr-obs" className={ETIQUETA}>
              {t('opr.f_observacions')}<span className={OPCIONAL}>{t('po.optional')}</span>
            </Label>
            <Textarea id="opr-obs" value={comuns.observacions} maxLength={MAX_OBSERVACIONS} rows={3}
              className="text-base md:text-sm" onChange={(e) => set('observacions', e.target.value)} />
          </section>
        </div>

        {/* El contador y lo que falta, siempre a la vista. */}
        <div className="shrink-0 space-y-1 border-t pt-3">
          {/* Sin kg recogidos todavía no hay nada que contar. */}
          {!multi && resumUnic.total > 0 && (
            <p data-testid="opr-queden" className={cn('text-sm font-medium', colorQueden(resumUnic.queden))}>
              {textQueden(t, resumUnic.queden)}
            </p>
          )}
          {multi && (
            <p data-testid="opr-queden" className={cn('text-sm font-medium', totsQuadren ? 'text-exito' : 'text-aviso')}>
              {t('opm.total', { n: targetes.length, kg: nombre(kgTotal, 2) })}
              {' · '}
              {t(totsQuadren ? 'opm.total_quadra' : 'opm.total_queden')}
            </p>
          )}
          {errorPeu && (
            <p role="alert" data-testid="opr-error" className="text-sm text-error">{errorPeu}</p>
          )}
        </div>
        <DialogFooter className="shrink-0">
          <Button variant="ghost" type="button" className="h-11 w-full whitespace-normal sm:w-auto md:h-8"
            disabled={enviant} onClick={onTancar}>
            {t('c.cancel')}
          </Button>
          <Button type="button" className="h-11 w-full whitespace-normal sm:w-auto md:h-8" disabled={enviant}
            data-testid="opr-registra" onClick={() => void registra()}>
            {enviant && <Loader2 className="size-4 animate-spin" />}
            {multi ? t('opm.registra', { n: targetes.length }) : t('opr.registra')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

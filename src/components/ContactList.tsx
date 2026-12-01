// La lista de contactos de Missatgeria (columna estrecha a la izquierda de la conversación).
//
// Filtros unificados (01-12-2026): el filtro de tipo (tots · productors · receptors, tres
// botones) pasa al panel de filtros, que aquí se abre SIEMPRE como hoja (`mode="fulla"`: la
// columna es demasiado estrecha para un panel lateral). Dimensiones: tipo de contacto
// (productora, receptora —un contacto de doble rol cuenta en las dos— o sin ficha) y
// consentimiento. El buscador sigue a la vista y acepta un teléfono escrito con espacios o con
// «+» (busca solo sus cifras), como antes. Se recuerda en este navegador (`equip-missatgeria`).
// Es una lista, no una tabla: sin flechas; el orden es el de siempre (los que tienen mensajes
// sin contestar, arriba).
//
// ⚠️ Contrato de alturas (AGENTS.md §2, ruta `fullBleed`): la cabecera no crece sin límite y
// la lista es la única que scrollea (`min-h-0 flex-1 overflow-y-auto`). La hoja del panel va en
// un portal y no ocupa sitio en la columna.

import { useCallback, useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Plus } from 'lucide-react'
import { supabase } from '../lib/supabase'
import { cn } from '../lib/utils'
import { useT } from '../lib/i18n'
import { pendentsPerTelefon } from '../lib/contactes'
import { casaCerca, consultaCerca } from '../lib/cerca'
import { cercaDe, type DefinicioFiltres, type XipDef } from '../lib/filtresDef'
import { calculaFacetes, type DefClient } from '../lib/facetesClient'
import { partsXip, seccionsDe, textXipDe } from '../lib/seccionsFiltres'
import { useFiltresMultiples } from '../hooks/useFiltresMultiples'
import LlistatAmbFiltres from './filtres/LlistatAmbFiltres'
import type { WaContact } from '../types'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'

interface Props {
  contacts: WaContact[]
  loading: boolean
  error: string | null
  selectedPhone: string | null
  onSelect: (phone: string) => void
  onReload: () => void
}

const E164_SIN_MAS = /^[1-9]\d{6,14}$/

/** Lo recordado en este navegador (`redestina-filtres:equip-missatgeria:v2`). */
const CLAU_FILTRES = 'equip-missatgeria'

/** Sin periodo. El buscador es el de siempre (nombre o cifras del teléfono), fuera de `calculaFacetes`. */
const DEF_CONTACTES: DefinicioFiltres = {
  dimensions: [
    // «Sense valor» = el teléfono no es de ninguna ficha.
    { clau: 'tipus', tipus: 'tancada', valors: ['productor', 'receptor'], ambNull: true },
    { clau: 'consentiment', tipus: 'tancada', valors: ['si', 'no'] },
  ],
  rangs: [],
}

const ETIQUETA_DIM: Record<string, string> = { tipus: 'msg.f_tipus', consentiment: 'msg.f_consentiment' }
const TEXT_VALOR: Record<string, string> = {
  'tipus:productor': 'msg.filter_producers',
  'tipus:receptor': 'msg.filter_receivers',
  'consentiment:si': 'msg.optin',
  'consentiment:no': 'msg.no_consent',
}

const normTel = (p: string | null) => (p ?? '').replace(/\D/g, '')

export default function ContactList({ contacts, loading, error, selectedPhone, onSelect, onReload }: Props) {
  const { t } = useT()
  const [showForm, setShowForm] = useState(false)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const fm = useFiltresMultiples(CLAU_FILTRES, DEF_CONTACTES)
  const q = consultaCerca(cercaDe(fm.filtres))
  const [unanswered, setUnanswered] = useState<Record<string, number>>({})
  const [prodSet, setProdSet] = useState<Set<string>>(new Set())
  const [entSet, setEntSet] = useState<Set<string>>(new Set())

  // Carga los mensajes para contar los "sin contestar" por contacto y se suscribe a
  // Realtime, de modo que la lista se reordena en cuanto llega un mensaje nuevo.
  useEffect(() => {
    let cancelled = false
    // Los pendientes los cuenta la BASE (§12.5). Antes esto se traía `wa_messages` entera
    // —sin filtro ni paginación— para calcular un número por teléfono, y volvía a hacerlo
    // ante cualquier evento de Realtime.
    const recompta = () => {
      void pendentsPerTelefon().then((c) => { if (!cancelled) setUnanswered(c) })
    }
    recompta()
    const channel = supabase
      .channel('wa-messages-contactos')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'wa_messages' },
        // Un mensaje nuevo **invalida** la cuenta; no se acumula en memoria. La diferencia
        // importa: acumulando, la pestaña abierta desde ayer llevaba encima todo el día.
        () => recompta())
      .subscribe()
    return () => { cancelled = true; void supabase.removeChannel(channel) }
  }, [])

  // Clasifica los contactos como productor y/o receptor cruzando su teléfono con
  // productores.phone y entidades.telefono (normalizado a solo dígitos), para el
  // filtro de tipo. Un contacto puede ser ambos (doble rol) y sale en los dos.
  useEffect(() => {
    const norm = normTel
    void Promise.all([
      supabase.from('productores').select('phone'),
      supabase.from('entidades').select('telefono'),
    ]).then(([prod, ent]) => {
      setProdSet(new Set((prod.data ?? []).map((r) => norm(r.phone)).filter(Boolean)))
      setEntSet(new Set((ent.data ?? []).map((r) => norm(r.telefono)).filter(Boolean)))
    })
  }, [])

  // Primero el buscador (nombre, o las cifras del teléfono); sobre lo que queda, los filtros
  // del panel con sus contadores. Luego se ordena poniendo primero los contactos con mensajes
  // sin contestar (más pendientes arriba), conservando el resto del orden.
  const trobats = useMemo(() => {
    const qDigits = q.replace(/\D/g, '')
    return q
      ? contacts.filter((c) =>
          casaCerca([c.name], q) ||
          (qDigits !== '' && c.phone.includes(qDigits)))
      : contacts
  }, [contacts, q])
  const defClient = useMemo<DefClient<WaContact>>(() => ({
    dims: [
      {
        clau: 'tipus',
        valor: (c) => [
          ...(prodSet.has(normTel(c.phone)) ? ['productor'] : []),
          ...(entSet.has(normTel(c.phone)) ? ['receptor'] : []),
        ],
      },
      { clau: 'consentiment', valor: (c) => (c.opt_in ? 'si' : 'no') },
    ],
  }), [prodSet, entSet])
  const { files: filtrats, facetes } = useMemo(
    () => calculaFacetes(trobats, defClient, DEF_CONTACTES, fm.filtres),
    [trobats, defClient, fm.filtres],
  )
  const filtrados = useMemo(
    () => [...filtrats].sort((a, b) => (unanswered[b.phone] ?? 0) - (unanswered[a.phone] ?? 0)),
    [filtrats, unanswered],
  )

  const etiqueta = useCallback((dim: string) => t(ETIQUETA_DIM[dim] ?? dim), [t])
  const textValor = useCallback((dim: string, valor: string | null) =>
    (valor === null ? t('msg.sense_fitxa') : t(TEXT_VALOR[`${dim}:${valor}`] ?? valor)), [t])
  const seccions = useMemo(
    () => seccionsDe(DEF_CONTACTES, facetes, fm.filtres, { etiqueta, text: textValor, obertes: ['tipus'] }),
    [facetes, fm.filtres, etiqueta, textValor],
  )
  const textXip = (x: XipDef) =>
    textXipDe(x, partsXip(x, { etiqueta, text: textValor, etiquetaRang: () => t('pf.periode'), t }))

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setFormError(null)
    const cleanPhone = phone.trim()
    if (!E164_SIN_MAS.test(cleanPhone)) {
      setFormError(t('msg.phone_invalid'))
      return
    }
    setSaving(true)
    const { error: insertError } = await supabase.from('wa_contacts').insert({
      phone: cleanPhone, name: name.trim() || null, opt_in: true, opt_in_at: new Date().toISOString(),
    })
    setSaving(false)
    if (insertError) {
      setFormError(insertError.code === '23505' ? t('msg.exists') : t('c.error'))
      return
    }
    setName(''); setPhone(''); setShowForm(false)
    onReload(); onSelect(cleanPhone)
  }

  return (
    <aside className="flex h-full w-full flex-col border-r bg-card">
      <div className="border-b">
        <div className="flex items-center justify-between px-4 py-3">
          <h1 className="font-semibold">{t('msg.contacts')}</h1>
          <Button size="sm" variant={showForm ? 'outline' : 'default'}
            onClick={() => { setShowForm((v) => !v); setFormError(null) }}>
            {showForm ? t('c.cancel') : <><Plus className="size-4" /> {t('c.add')}</>}
          </Button>
        </div>
        {/* Tope de alto: con muchos chips, la cabecera scrollea ella sola y la lista de
            contactos nunca se queda sin sitio. Sin margen inferior propio: el hueco del
            listado (vacío: la lista va debajo, con su propio scroll) ya lo separa. */}
        <div className="max-h-[40dvh] overflow-y-auto px-3">
          <LlistatAmbFiltres
            id="msg-pf"
            clauPanell={CLAU_FILTRES}
            mode="fulla"
            fm={fm}
            seccions={seccions}
            textXip={textXip}
            cerca={{ placeholder: t('msg.search_contact'), testid: 'msg-cerca' }}
            n={loading || error ? null : filtrados.length}
            total={contacts.length}
          >
            {null}
          </LlistatAmbFiltres>
        </div>
      </div>

      {showForm && (
        <form className="grid gap-2 border-b bg-muted/40 p-4" onSubmit={handleSubmit}>
          <Input placeholder={t('msg.name_ph')} value={name} onChange={(e) => setName(e.target.value)} disabled={saving} />
          <Input type="tel" placeholder="34612345678" value={phone} onChange={(e) => setPhone(e.target.value)} disabled={saving} required />
          <Button type="submit" disabled={saving}>{saving ? t('c.saving') : t('msg.save_contact')}</Button>
          {formError && <p className="text-sm text-destructive">{formError}</p>}
        </form>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto" data-testid="msg-llista">
        {loading && <p className="p-4 text-sm text-muted-foreground">{t('c.loading')}</p>}
        {error && (
          <div className="p-4 text-sm text-destructive">
            {error} <button type="button" className="underline" onClick={onReload}>{t('msg.retry')}</button>
          </div>
        )}
        {!loading && !error && contacts.length === 0 && (
          <p className="p-4 text-sm text-muted-foreground">{t('msg.no_contacts')}</p>
        )}
        {!loading && !error && contacts.length > 0 && filtrados.length === 0 && (
          <p className="p-4 text-sm text-muted-foreground">{t('msg.no_match_contact')}</p>
        )}
        {filtrados.map((c) => {
          const pendientes = unanswered[c.phone] ?? 0
          return (
            <button key={c.id} type="button" onClick={() => onSelect(c.phone)} data-testid="msg-contacte"
              className={cn('flex w-full items-center gap-2.5 border-b px-3 py-1.5 text-left hover:bg-muted/50',
                c.phone === selectedPhone && 'bg-secondary/40')}>
              <span className={cn('size-2 shrink-0 rounded-full', c.opt_in ? 'bg-exito' : 'bg-muted-foreground')}
                title={c.opt_in ? t('msg.optin') : t('msg.no_consent')} />
              <span className="truncate text-sm font-medium">{c.name ?? c.phone}</span>
              {pendientes > 0 ? (
                <Badge variant="destructive" className="ml-auto shrink-0 px-1.5"
                  title={t('msg.unanswered', { n: pendientes })}>{pendientes}</Badge>
              ) : (
                c.name && <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">{c.phone}</span>
              )}
            </button>
          )
        })}
      </div>
    </aside>
  )
}

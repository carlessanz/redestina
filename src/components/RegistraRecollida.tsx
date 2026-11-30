// «Registra la recollida» (17-10-2026): el receptor, después de recoger, dice cuántos kilos
// se ha llevado (`registrar_recollida()`). Desde la regla de Carles del mismo día, eso NO
// genera los albaranes: el registro queda «pendent de validació de l'equip» y es un admin
// quien lo valida en Aprovacions —y entonces se emiten los dos, ofertant → Espigoladors y
// Espigoladors → receptor— o se lo devuelve con un motivo.
//
// Va DENTRO de la ficha de la operación y no en un diálogo propio: la ficha ya se abre en
// un diálogo (Interessos, Històric), y uno dentro de otro en un móvil es difícil de cerrar.
//
// ⚠️ No pide nada al ofertante: el REC se confirma por la declaración del receptor, validada
//    por el equipo. Si los kilos no coinciden con lo asignado, el motivo es obligatorio.
// ⚠️ Registrar NO gasta ningún número de la serie legal: el texto ya no puede decir que se
//    generan albaranes al pulsar (lo dijo hasta el 17-10-2026).
//
// 🔁 **`mode="assistit"`** (27-10-2026, gestión autónoma, fase 3): el MISMO formulario, para que
//    el equipo registre en nombre de la receptora con lo que ella le dice por teléfono. Llama a
//    `registrar_recollida_assistida()`, que registra con el mismo código que el receptor y
//    valida en la misma transacción: aquí SÍ salen los albaranes al pulsar, con número legal,
//    y el texto lo dice antes. Lo monta `DialegRegistraRecollida`. Dos diferencias más: la
//    foto opcional —se sube después, sobre el albarán ya emitido— y que se abre directamente.
//
// 🔁 **Venta y maquila sin albarán** (fase 3 de los puntos 4-6, 20270608100200): se registran
//    igual, pero validar no emite nada: la recogida queda conciliada. La foto (aquí también la de
//    la receptora) cuelga de la canalización (`documentos_externos.objeto_tipo = 'canalizacion'`).
//
// 🔁 **Envases con retorno** (fase 3 de diciembre, 30-11-2026, `20270623100000`): si la oferta
//    tiene retorno de envases, el bloque «Envasos amb retorn» pide cuántos se lleva la entidad
//    (obligatorio aquí, precargado con las «Caixes» de la asignación), cuándo los devolverá
//    (opcional, no antes de la recogida) y una nota (≤400). Van en la misma llamada; en el modo
//    asistido, antes de validar, así que el ENT y el REC salen con `num_cajas`. Sin retorno, nada.

import { useEffect, useState } from 'react'
import { Loader2, PackageCheck } from 'lucide-react'
import { toast } from 'sonner'
import { useT } from '../lib/i18n'
import { avuiLocal, kg as fmtKg } from '../lib/format'
import { esPassat, minDataHora } from '../lib/datesPassades'
import { localDateTime } from '../lib/franja'
import { textError } from '../lib/textError'
import { pujarDocumentExtern } from '../lib/documents'
import { refrescaComptadors } from '../lib/pendentsEquip'
import { registraRecollida, registraRecollidaAssistida } from '../lib/operacio'
import type { EnvasosRegistre, Operacio } from '../lib/operacio'
import { argsEnvasos, diaDe, entradaEnvasos, validaEnvasos } from '../lib/envasos'
import type { EntradaEnvasos } from '../lib/envasos'
import { carregaEnvasosCanalitzacio } from '../lib/envasosApi'
import type { EnvasosCanalitzacio } from '../lib/envasosApi'
import {
  campsAssistit, clauErrorAssistit, clauErrorBase, diferenciaKg, kgDelRegistre, validaRegistre,
  validaRegistreAssistit,
} from '../lib/registreRecollida'
import type { ResultatRecollida } from '../lib/registreRecollida'
import { cn } from '../lib/utils'
import AvisPosteriori from './AvisPosteriori'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

/** Los errores que son del campo de los kilos (para marcarlo). */
const ERRORS_KG: string[] = ['rrec.err_kg', 'rrec.err_kg_zero', 'rrec.err_no_menys', 'rrec.err_no_mes']
/** Los de cada campo de los envases. */
const ERRORS_ENV_N: string[] = ['env.err_cal_envasos', 'env.err_envasos', 'env.err_menys_que_retornats']
const ERRORS_ENV_PREVIST: string[] = ['env.err_previst', 'env.err_previst_anterior']

/**
 * El bloque de los envases (solo con retorno). Fuera del formulario para no definir un
 * componente dentro de otro (`tests/componentsNiats.test.ts`).
 */
function BlocEnvasos({
  mode, valor, onCanvi, diaRecollida, errorCamp,
}: {
  mode: ModeRegistre
  valor: EntradaEnvasos
  onCanvi: (v: EntradaEnvasos) => void
  diaRecollida: string | null
  errorCamp: string | null
}) {
  const { t } = useT()
  return (
    <fieldset className="space-y-3 rounded-lg border p-3" data-testid="rrec-envasos">
      <legend className="px-1 text-sm font-medium">{t('env.bloc_t')}</legend>
      <p className="text-xs text-muted-foreground">{t('env.bloc_d')}</p>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`rrec-envasos-${mode}`}>{t('env.f_envasos')}</Label>
          <Input id={`rrec-envasos-${mode}`} inputMode="numeric" value={valor.envasos}
            onChange={(e) => onCanvi({ ...valor, envasos: e.target.value })}
            aria-invalid={errorCamp != null && ERRORS_ENV_N.includes(errorCamp)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`rrec-envasos-previst-${mode}`}>
            {t('env.f_previst')} <span className="font-normal text-muted-foreground">{t('po.optional')}</span>
          </Label>
          <Input id={`rrec-envasos-previst-${mode}`} type="date" value={valor.previst}
            min={diaRecollida ?? undefined}
            onChange={(e) => onCanvi({ ...valor, previst: e.target.value })}
            aria-invalid={errorCamp != null && ERRORS_ENV_PREVIST.includes(errorCamp)} />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor={`rrec-envasos-obs-${mode}`}>
            {t('env.f_observacions')} <span className="font-normal text-muted-foreground">{t('po.optional')}</span>
          </Label>
          <Textarea id={`rrec-envasos-obs-${mode}`} rows={2} maxLength={400} value={valor.observacions}
            onChange={(e) => onCanvi({ ...valor, observacions: e.target.value })}
            placeholder={t('env.f_observacions_ph')}
            aria-invalid={errorCamp === 'env.err_obs_llargues'} />
        </div>
      </div>
    </fieldset>
  )
}

export type ModeRegistre = 'propi' | 'assistit'

/** La hora acordada si ya pasó; si no, ahora (se recogió antes de lo previsto). */
function dataInicial(op: Operacio): string {
  const prevista = op.data_hora_recollida && new Date(op.data_hora_recollida) <= new Date()
    ? op.data_hora_recollida : new Date().toISOString()
  return localDateTime(prevista)
}

export default function RegistraRecollida({
  op, onFet, mode = 'propi', onCancel, desplegat = false,
}: {
  op: Operacio
  onFet: () => void
  /**
   * En el modo propio, abierto desde el principio (el enlace directo del mensaje RECOLLIDA
   * CONFIRMADA, fase 4 de los puntos 4-6): con los kilos asignados y la hora ya puestos.
   */
  desplegat?: boolean
  /** `assistit`: el equipo, en nombre de la receptora; registra Y valida. */
  mode?: ModeRegistre
  /** Solo en `assistit`: «Cancel·la» cierra quien lo contiene (el diálogo). */
  onCancel?: () => void
}) {
  const { t } = useT()
  const assistit = mode === 'assistit'
  const assignats = op.kg_assignats != null ? Number(op.kg_assignats) : null
  const kgInicial = assignats != null ? String(assignats).replace('.', ',') : ''
  // En el modo asistido se abre directamente: ya va dentro de un diálogo que se abrió a eso. Y
  // en el propio, si se llega por el enlace directo (`desplegat`), igual que si se pulsara.
  const obertInicial = assistit || desplegat
  const [obert, setObert] = useState(obertInicial)
  const [resultat, setResultat] = useState<ResultatRecollida>('coincideix')
  const [kg, setKg] = useState(obertInicial ? kgInicial : '')
  const [obs, setObs] = useState('')
  const [data, setData] = useState(() => (obertInicial ? dataInicial(op) : ''))
  const [foto, setFoto] = useState<File | null>(null)
  const [ocupat, setOcupat] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [intentat, setIntentat] = useState(false)
  // Los envases de la entrega (con retorno): `undefined` mientras se leen; null si no se pudo.
  const [infoEnv, setInfoEnv] = useState<EnvasosCanalitzacio | null | undefined>(undefined)
  const [env, setEnv] = useState<EntradaEnvasos>(() => entradaEnvasos())
  useEffect(() => {
    let viu = true
    void carregaEnvasosCanalitzacio(op.canalizacion_id).then((i) => {
      if (!viu) return
      setInfoEnv(i)
      if (i?.retorn) setEnv(entradaEnvasos({ lliurats: i.lliurats, previst: i.previst, observacions: i.observacions }))
    })
    return () => { viu = false }
  }, [op.canalizacion_id])
  const ambEnvasos = infoEnv?.retorn === true

  const venda = op.modalitat === 'venda' || op.modalitat === 'maquila'
  // Fase 3 de los puntos 4-6: una venta o maquila no tiene albarán de Redestina (un OPE heredado
  // sí). Entonces la foto —también la de la receptora— cuelga de la propia recogida.
  const senseAlbara = venda && !op.albara_numero
  const ambFoto = assistit || senseAlbara

  /** Sube la foto: al albarán emitido si lo hay; si no, a la canalización. Avisa si falla. */
  const pujaFoto = async (f: File, albaraId: string | null) => {
    const p = await pujarDocumentExtern(albaraId
      ? { fitxer: f, objecteTipus: 'albaran', objecteId: albaraId, tipus: 'foto_incidencia' }
      : { fitxer: f, objecteTipus: 'canalizacion', objecteId: op.canalizacion_id, tipus: 'foto_incidencia' })
    if (!p.ok) toast.warning(`${t('recol.foto_no')} ${t(p.motiuKey)}`)
  }

  const obre = () => {
    setResultat('coincideix')
    setKg(kgInicial)
    setObs('')
    setData(dataInicial(op))
    setFoto(null)
    setError(null)
    setIntentat(false)
    if (infoEnv?.retorn) {
      setEnv(entradaEnvasos({ lliurats: infoEnv.lliurats, previst: infoEnv.previst, observacions: infoEnv.observacions }))
    }
    setObert(true)
  }

  const tanca = () => {
    if (assistit) onCancel?.()
    else setObert(false)
  }

  const dataIso = data ? new Date(data).toISOString() : null
  const entrada = { resultat, kg, kgAssignats: assignats, observacions: obs, data: dataIso }
  const diaRecollida = diaDe(data)
  const problema = (assistit ? validaRegistreAssistit(entrada) : validaRegistre(entrada))
    ?? (ambEnvasos ? validaEnvasos(env, { diaRecollida, retornats: infoEnv?.retornats ?? null }) : null)
  /** Lo que va a la base de los envases: solo con retorno. */
  const envasosArgs = (): EnvasosRegistre | null => (ambEnvasos ? argsEnvasos(env) : null)
  const kgFinal = kgDelRegistre(entrada)
  const dif = diferenciaKg(entrada)
  const ambDiferencia = resultat !== 'coincideix'

  const tria = (r: ResultatRecollida) => {
    setResultat(r)
    setError(null)
    // Al pasar a «menys»/«més» se deja el número para que lo corrija, no vacío.
    if (r !== 'coincideix' && kg.trim() === '' && assignats != null) setKg(String(assignats).replace('.', ','))
  }

  const confirmaPropi = async () => {
    const r = await registraRecollida({
      canalitzacio: op.canalizacion_id,
      resultat,
      kgReals: resultat === 'coincideix' ? null : kgFinal,
      data: dataIso,
      observacions: obs.trim() || null,
      envasos: envasosArgs(),
    })
    if (!r.ok) {
      setOcupat(false)
      const clau = clauErrorBase(r.missatge, r.codi)
      setError(clau ? t(clau) : textError(t, r))
      return
    }
    // Una venta o maquila sin albarán: la foto, sobre la recogida (ya existe; no espera a nada).
    if (foto && senseAlbara) await pujaFoto(foto, null)
    setOcupat(false)
    // Lo que ha quedado registrado, y que ahora le toca al equipo. Sin números de albarán:
    // todavía no existen.
    const kgDecl = r.data?.kg_declarats ?? kgFinal
    // Venta y maquila no llevan albarán (fase 3): no se promete ninguno.
    const clau = venda
      ? (ambDiferencia ? 'rrec.ok_diferencia_sense_albara' : 'rrec.ok_sense_albara')
      : (ambDiferencia ? 'rrec.ok_diferencia' : 'rrec.ok')
    toast.success(t(clau, { kg: fmtKg(kgDecl) }))
    setObert(false)
    onFet()
  }

  const confirmaAssistit = async () => {
    const { observacions, motiu } = campsAssistit(entrada)
    const r = await registraRecollidaAssistida({
      canalitzacio: op.canalizacion_id,
      resultat,
      kgReals: resultat === 'coincideix' ? null : kgFinal,
      data: dataIso,
      observacions,
      motiu,
      envasos: envasosArgs(),
    })
    if (!r.ok) {
      setOcupat(false)
      const clau = clauErrorAssistit(r.missatge, r.codi)
      setError(clau ? t(clau) : textError(t, r))
      return
    }
    // La foto, sobre el albarán de salida YA emitido: un borrador no tiene ejercicio, y la
    // carpeta de un documento externo sale del ejercicio de su objeto. Una venta o maquila no
    // tiene albarán (fase 3 de los puntos 4-6): la foto cuelga de la propia recogida.
    if (foto && (r.data.albara_id || r.data.sense_albara)) {
      await pujaFoto(foto, r.data.albara_id ?? null)
    }
    setOcupat(false)
    // Los números que han salido, que es lo que hay que poder decirle a la entidad.
    const nums = [r.data.albara, r.data.rec?.numero].filter(Boolean).join(' · ')
    if (r.data.sense_albara) toast.success(t('rrec.as_ok_sense_albara', { kg: fmtKg(r.data.kg_reals ?? kgFinal) }))
    else toast.success(t(r.data.conciliat ? 'rrec.as_ok_conciliat' : 'rrec.as_ok', { num: nums || '—' }))
    if (r.data.esperant_altres && !r.data.rec?.numero) toast.info(t('vrec.fet_esperant'))
    void refrescaComptadors()
    onFet()
  }

  const confirma = async () => {
    setIntentat(true)
    if (problema) return
    setOcupat(true)
    setError(null)
    if (assistit) await confirmaAssistit()
    else await confirmaPropi()
  }

  if (!obert) {
    return (
      <div className="space-y-2 rounded-lg border border-aviso bg-aviso-fondo p-3" data-testid="registra-recollida">
        <p className="flex items-center gap-1.5 text-sm font-medium text-aviso">
          <PackageCheck className="size-4 shrink-0" aria-hidden />{t('rrec.crida_t')}
        </p>
        <p className="text-sm">{t(venda ? 'rrec.crida_venda' : 'rrec.crida')}</p>
        <Button className="h-11 w-full sm:w-auto md:h-8" onClick={obre}>{t('rrec.obre')}</Button>
      </div>
    )
  }

  const opcions: { valor: ResultatRecollida; text: string }[] = [
    { valor: 'coincideix', text: assignats != null ? t('rrec.op_coincideix', { kg: fmtKg(assignats) }) : t('rrec.op_coincideix_sense') },
    { valor: 'menys', text: t('rrec.op_menys') },
    { valor: 'mes', text: t('rrec.op_mes') },
  ]
  const errorCamp = intentat ? problema : null
  // Las etiquetas del texto: la receptora cuenta qué pasó; el equipo deja el motivo, que es a
  // la vez el de la incidencia y el de la validación (`campsAssistit`).
  const etiquetaObs = assistit
    ? t(ambDiferencia ? 'rrec.as_motiu' : 'rrec.obs')
    : t(ambDiferencia ? 'rrec.motiu' : 'rrec.obs')
  const resum = assistit
    ? t(venda ? 'rrec.as_resum_venda' : 'rrec.as_resum', { kg: kgFinal != null ? fmtKg(kgFinal) : '—', entitat: op.entitat_nom ?? '' })
    : t(venda ? 'rrec.resum_venda' : 'rrec.resum', { kg: kgFinal != null ? fmtKg(kgFinal) : '—', entitat: op.entitat_nom ?? '' })

  return (
    <div className="space-y-4 rounded-lg border p-3" data-testid="registra-recollida">
      {!assistit && (
        <div>
          <p className="font-medium">{t('rrec.title')}</p>
          <p className="text-sm text-muted-foreground">{t('rrec.desc')}</p>
        </div>
      )}

      <div className="space-y-1.5">
        <p className="text-sm font-medium" id={`rrec-resultat-${mode}`}>{t('rrec.resultat')}</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3" role="radiogroup" aria-labelledby={`rrec-resultat-${mode}`}>
          {opcions.map((o) => (
            <button
              key={o.valor}
              type="button"
              role="radio"
              aria-checked={resultat === o.valor}
              onClick={() => tria(o.valor)}
              className={cn(
                'min-h-11 rounded-md border px-3 py-2 text-left text-base whitespace-normal md:min-h-9 md:text-sm',
                resultat === o.valor ? 'border-primary bg-secondary text-secondary-foreground font-medium' : 'border-input bg-background',
              )}
            >
              {o.text}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {ambDiferencia && (
          <div className="space-y-1.5">
            <Label htmlFor={`rrec-kg-${mode}`}>{t('rrec.kg')}</Label>
            <Input id={`rrec-kg-${mode}`} inputMode="decimal" value={kg} onChange={(e) => setKg(e.target.value)}
              aria-invalid={errorCamp != null && ERRORS_KG.includes(errorCamp)} />
            {assignats != null && dif != null && (
              <p className={dif !== 0 ? 'text-xs text-aviso' : 'text-xs text-muted-foreground'}>
                {t('rrec.diferencia', { assignats: fmtKg(assignats), dif: dif > 0 ? `+${fmtKg(dif)}` : fmtKg(dif) })}
              </p>
            )}
          </div>
        )}
        <div className="space-y-1.5">
          <Label htmlFor={`rrec-data-${mode}`}>{t('rrec.data')}</Label>
          {/* El equipo (asistido) registra a posteriori desde el 1 de enero (fase 2 de diciembre). */}
          <Input id={`rrec-data-${mode}`} type="datetime-local" value={data} onChange={(e) => setData(e.target.value)}
            min={minDataHora(avuiLocal(), assistit)} />
          <AvisPosteriori visible={assistit && esPassat(data)} />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label htmlFor={`rrec-obs-${mode}`}>{etiquetaObs}</Label>
          <Textarea id={`rrec-obs-${mode}`} rows={3} value={obs} onChange={(e) => setObs(e.target.value)}
            placeholder={t(assistit ? 'recol.obs_ph' : (ambDiferencia ? 'rrec.motiu_ph' : 'rrec.obs_ph'))} />
          {ambDiferencia && !assistit && <p className="text-xs text-muted-foreground">{t('rrec.incidencia_nota')}</p>}
        </div>
        {ambEnvasos && (
          <div className="sm:col-span-2">
            <BlocEnvasos mode={mode} valor={env} diaRecollida={diaRecollida} errorCamp={errorCamp}
              onCanvi={(v) => { setEnv(v); setError(null) }} />
          </div>
        )}
        {ambFoto && (
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor={`rrec-foto-${mode}`}>{t('recol.foto')}</Label>
            <Input id={`rrec-foto-${mode}`} type="file" accept="image/jpeg,image/png,application/pdf"
              onChange={(e) => setFoto(e.target.files?.[0] ?? null)} />
          </div>
        )}
      </div>

      {/* Lo que va a pasar, dicho antes de pulsar. La receptora: se registra y lo revisa el
          equipo. El equipo: se registra y se valida, y salen albaranes con número legal. */}
      {kgFinal != null && (
        <p className={cn('rounded-md px-3 py-2 text-sm', assistit ? 'bg-aviso-fondo text-aviso' : 'bg-muted/60')}>
          {resum}
        </p>
      )}

      {errorCamp && <p role="alert" className="text-sm text-error">{t(errorCamp)}</p>}
      {error && <p role="alert" className="text-sm text-error">{error}</p>}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="outline" className="h-11 md:h-8" onClick={tanca} disabled={ocupat}>{t('c.cancel')}</Button>
        {/* Hasta saber si la oferta lleva envases de vuelta, no se envía: se registraría sin ellos. */}
        <Button className="h-11 whitespace-normal md:h-8" onClick={confirma} disabled={ocupat || infoEnv === undefined}>
          {ocupat && <Loader2 className="animate-spin" />}
          {t(assistit ? 'rrec.as_go' : 'rrec.go')}
        </Button>
      </div>
    </div>
  )
}

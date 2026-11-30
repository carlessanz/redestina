// «Registrar operació realitzada» (proceso 3.7 del cliente, fase 5 del plan de noviembre de 2026).
//
// El equipo registra A POSTERIORI una operación que ya ocurrió fuera del circuito (sin publicar →
// interés → asignación → recogida): ofertante, producto, kg reales recogidos, fecha, lugar, tipo
// de operación, modalidad, a qué entidades fue y, si sobró algo, a qué destino final. La base lo
// hace todo en una transacción (`registrar_operacio_realitzada()`, 20270619100200) y es la
// autoridad: oferta `origen = 'registre'`, asignación, recogida validada con la fecha real,
// ENT + REC (donación) o conciliada sin albarán, destinos y oferta `cerrada`, sin avisos.
//
// PURO y sin red (pruebas en `tests/operacioRealitzada.test.ts`): lo que el diálogo necesita para
// no dejar enviar lo que la base rechazaría —kg que no cuadran, fecha fuera del ejercicio, venta
// sin precio— y para construir los argumentos de la RPC. Las reglas son las mismas que en SQL;
// si una cambia allí, cambia aquí.
//
// 🔴 El texto de la oferta («Comparteix», deuda 208) sale de `textoOfertaDeDades()`, el módulo
//    hoja `_shared/textOferta.ts` que usa el servidor en el alta: importado, no copiado (§7).

import type {
  DestiOperacio, DestinatariOperacio, EnvasosPropietari, Modalitat, ResultatOperacioRealitzada,
} from '../types'
import { kgDeText } from './destiFinal'
import { propietariSuggerit } from './envasos'
import { modalitatsDelTipus } from './modalitats'
import { modalitatsDeLaNaturalesa } from './naturalesa'
import { llegeixDetall } from './sollicitudMultiproducte'
import { textoOfertaDeDades } from '../../supabase/functions/_shared/textOferta.ts'
import { trobaSubcausa, type CausaAmbSubcauses } from '../../supabase/functions/_shared/causes.ts'

/** El tipus d'operació: ya cosechado o espigolada (solo donación). */
export type TipusOperacioForm = 'excedent' | 'espigolada'

/** Una entidad destinataria, tal como se teclea. */
export interface FilaDestinatari {
  entitat: string
  kg: string
  /** Solo en venta: el precio acordado por kg. */
  preu: string
  caixes: string
}

/** Un destino final del sobrante (`destins_finals.codi`), tal como se teclea. */
export interface FilaDestiOperacio {
  desti: string
  kg: string
  receptor: string
}

export interface FormOperacio {
  productor: string
  /** `productos.nombre` (el valor del catálogo). */
  producte: string
  varietat: string
  /** `productor_ubicaciones.id`; vacío = el principal (lo decide la base). */
  ubicacio: string
  /** `subcausas.codigo`, opcional. */
  subcausa: string
  /** Kg reales recogidos. */
  kg: string
  /** `AAAA-MM-DD`. */
  data: string
  /** `HH:MM`, opcional. */
  hora: string
  tipus: TipusOperacioForm
  modalitat: Modalitat | ''
  destinataris: FilaDestinatari[]
  destins: FilaDestiOperacio[]
  observacions: string
  /**
   * Retorno de envases (fase 3 de diciembre, 20270623100000): `''` = no se ha dicho (la oferta
   * nace sin la respuesta, como antes). Con `si`, de quién son: `''` = la sugerencia
   * (espigolada → Fundació; si no, el ofertante).
   */
  retornEnvasos: '' | 'si' | 'no'
  propietariEnvasos: EnvasosPropietari | ''
}

/** Tope de las observaciones (el mismo que la RPC: `observacions_llargues`). */
export const MAX_OBSERVACIONS = 1000

export const FILA_DESTINATARI_BUIDA: FilaDestinatari = { entitat: '', kg: '', preu: '', caixes: '' }
export const FILA_DESTI_BUIDA: FilaDestiOperacio = { desti: '', kg: '', receptor: '' }

/** El formulario vacío: hoy, ya cosechado, donación (el core) y una fila de entidad para rellenar. */
export function formInicial(avui: string): FormOperacio {
  return {
    productor: '', producte: '', varietat: '', ubicacio: '', subcausa: '',
    kg: '', data: avui, hora: '', tipus: 'excedent', modalitat: 'donacio',
    destinataris: [{ ...FILA_DESTINATARI_BUIDA }], destins: [], observacions: '',
    retornEnvasos: '', propietariEnvasos: '',
  }
}

/** El calendario: del 1 de enero del ejercicio en curso a hoy (Madrid). */
export function limitsData(avui: string): { min: string; max: string } {
  return { min: `${avui.slice(0, 4)}-01-01`, max: avui }
}

/** Dos decimales, como redondea la base cada línea antes de sumar. */
export function arrodoneix2(n: number): number {
  return Math.round(n * 100) / 100
}

export function filaDestinatariBuida(f: FilaDestinatari): boolean {
  return !f.entitat && !f.kg.trim() && !f.preu.trim() && !f.caixes.trim()
}

export function filaDestiBuida(f: FilaDestiOperacio): boolean {
  return !f.desti && !f.kg.trim() && !f.receptor.trim()
}

/**
 * Cuánto hay recogido, cuánto va a entidades y a destinos y cuánto QUEDA por asignar (negativo =
 * se ha asignado de más). Con la misma regla que la RPC: cada línea redondeada a dos decimales.
 */
export function resumKg(form: Pick<FormOperacio, 'kg' | 'destinataris' | 'destins'>): {
  total: number
  destinataris: number
  destins: number
  queden: number
} {
  const n = (v: string) => {
    const x = kgDeText(v)
    return x != null && x > 0 ? arrodoneix2(x) : 0
  }
  const total = n(form.kg)
  const destinataris = arrodoneix2(form.destinataris.reduce((a, f) => a + n(f.kg), 0))
  const destins = arrodoneix2(form.destins.reduce((a, f) => a + n(f.kg), 0))
  return { total, destinataris, destins, queden: arrodoneix2(total - destinataris - destins) }
}

/** «HH:MM» de ahora en Madrid (para no registrar una hora que aún no ha llegado hoy). */
export function horaMadrid(ara: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Madrid', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).format(ara)
}

const DIA = /^\d{4}-\d{2}-\d{2}$/
const HORA = /^([01]\d|2[0-3]):[0-5]\d$/

/** El producto y sus kg: lo primero que se rellena de cada producto. */
function errorProducteBase(p: Pick<FormOperacio, 'producte' | 'kg'>): string | null {
  if (!p.producte.trim()) return 'opr.err_producte'
  const kg = kgDeText(p.kg)
  if (kg == null || kg <= 0 || kg > 1_000_000) return 'opr.err_kg'
  return null
}

/** Fecha, hora, modalidad y tipo de operación: lo común de la operación. */
function errorDataModalitat(
  c: Pick<FormOperacio, 'data' | 'hora' | 'modalitat' | 'tipus'>, avui: string, araHora?: string,
): string | null {
  if (!DIA.test(c.data)) return 'opr.err_data'
  if (c.data > avui) return 'opr.err_data_futura'
  if (c.data.slice(0, 4) !== avui.slice(0, 4)) return 'opr.err_fora_exercici'
  if (c.hora) {
    if (!HORA.test(c.hora)) return 'opr.err_hora'
    if (c.data === avui && araHora && c.hora > araHora) return 'opr.err_hora_futura'
  }
  if (!c.modalitat) return 'opr.err_modalitat'
  if (c.tipus === 'espigolada' && c.modalitat !== 'donacio') return 'opr.err_espigolada'
  return null
}

/** El reparto de UN producto: entidades, destinos y que los kg cuadren. */
function errorRepartiment(
  p: Pick<FormOperacio, 'kg' | 'destinataris' | 'destins'>, modalitat: Modalitat | '',
): string | null {
  const destinataris = p.destinataris.filter((f) => !filaDestinatariBuida(f))
  if (destinataris.length === 0) return 'opr.err_cal_destinatari'
  const vistes = new Set<string>()
  for (const f of destinataris) {
    if (!f.entitat) return 'opr.err_entitat'
    if (vistes.has(f.entitat)) return 'opr.err_entitat_repetida'
    vistes.add(f.entitat)
    const k = kgDeText(f.kg)
    if (k == null || k <= 0) return 'opr.err_kg_entitat'
    if (modalitat === 'venda') {
      const pr = kgDeText(f.preu)
      if (pr == null || pr < 0) return 'opr.err_cal_preu'
    }
    if (f.caixes.trim()) {
      const c = Number(f.caixes.trim())
      if (!Number.isInteger(c) || c < 0) return 'opr.err_caixes'
    }
  }
  for (const d of p.destins.filter((x) => !filaDestiBuida(x))) {
    if (!d.desti) return 'opr.err_desti'
    const k = kgDeText(d.kg)
    if (k == null || k <= 0) return 'opr.err_kg_desti'
  }
  const { queden } = resumKg(p)
  if (queden > 0) return 'opr.err_queden'
  if (queden < 0) return 'opr.err_sobren'
  return null
}

function errorObservacions(c: Pick<FormOperacio, 'observacions'>): string | null {
  return c.observacions.trim().length > MAX_OBSERVACIONS ? 'opr.err_observacions' : null
}

/**
 * Qué impide registrar, como clave i18n (`opr.err_*`), o `null` si se puede. En el orden en que
 * se rellena el formulario, para señalar el primer problema y no el último.
 */
export function errorOperacio(form: FormOperacio, avui: string, araHora?: string): string | null {
  if (!form.productor) return 'opr.err_productor'
  return errorProducteBase(form)
    ?? errorDataModalitat(form, avui, araHora)
    ?? errorRepartiment(form, form.modalitat)
    ?? errorObservacions(form)
}

/** Los argumentos de `registrar_operacio_realitzada()`, con nombre (los de la RPC). */
export interface ArgsOperacio {
  p_productor: string
  p_producto: string
  p_kg: number
  p_data: string
  p_modalitat: Modalitat
  p_destinataris: DestinatariOperacio[]
  p_destins: DestiOperacio[]
  p_variedad: string | null
  p_ubicacion: string | null
  p_espigolada: boolean
  p_subcausa: string | null
  p_hora: string | null
  p_observacions: string | null
  p_texto_oferta: string | null
  /** Solo si se ha contestado el retorno de envases (20270623100000). */
  p_retorn_envasos?: boolean
  /** Solo con retorno: el elegido o la sugerencia. */
  p_envasos_propietari?: EnvasosPropietari
}

/** De quién son los envases que se mostrarán: el elegido o, si no, la sugerencia del tipo de operación. */
export function propietariOperacio(form: Pick<FormOperacio, 'propietariEnvasos' | 'tipus'>): EnvasosPropietari {
  return form.propietariEnvasos || propietariSuggerit(form.tipus === 'espigolada')
}

/**
 * Los argumentos de la RPC a partir de un formulario VÁLIDO (`errorOperacio` = null): sin las
 * filas vacías, con los números convertidos y el precio solo en venta.
 */
export function argumentsOperacio(form: FormOperacio, textoOferta: string | null = null): ArgsOperacio {
  const venda = form.modalitat === 'venda'
  return {
    p_productor: form.productor,
    p_producto: form.producte.trim(),
    p_kg: arrodoneix2(kgDeText(form.kg) ?? 0),
    p_data: form.data,
    p_modalitat: (form.modalitat || 'donacio') as Modalitat,
    p_destinataris: form.destinataris.filter((f) => !filaDestinatariBuida(f)).map((f) => ({
      entidad_id: f.entitat,
      kg: arrodoneix2(kgDeText(f.kg) ?? 0),
      ...(venda ? { preu_kg: kgDeText(f.preu) ?? 0 } : {}),
      ...(f.caixes.trim() ? { caixes: Number(f.caixes.trim()) } : {}),
    })),
    p_destins: form.destins.filter((d) => !filaDestiBuida(d)).map((d) => ({
      desti: d.desti,
      kg: arrodoneix2(kgDeText(d.kg) ?? 0),
      ...(d.receptor.trim() ? { receptor: d.receptor.trim() } : {}),
    })),
    p_variedad: form.varietat.trim() || null,
    p_ubicacion: form.ubicacio || null,
    p_espigolada: form.tipus === 'espigolada',
    p_subcausa: form.subcausa || null,
    p_hora: form.hora || null,
    p_observacions: form.observacions.trim() || null,
    p_texto_oferta: textoOferta,
    // Sin respuesta, ni se mandan: la llamada es la de antes.
    ...(form.retornEnvasos === 'si'
      ? { p_retorn_envasos: true, p_envasos_propietari: propietariOperacio(form) }
      : form.retornEnvasos === 'no' ? { p_retorn_envasos: false } : {}),
  }
}

/** Lo que el texto de la oferta necesita y el formulario no tiene. */
export interface ContextTextOperacio {
  /** El nombre de la organización (`empresa`, o `name` de respaldo). */
  productor: string
  /** El municipio del lugar o, si no, el de la ficha. */
  municipi: string
  mapsLloc?: string | null
  /** El catálogo de causas del descriptor (para nombrar la subcausa, en catalán como el servidor). */
  cataleg: readonly CausaAmbSubcauses[]
}

/**
 * El `texto_oferta` de la operación: el MISMO compositor que el alta (`textoOfertaDeDades`) sobre
 * la fila que va a crear la RPC (disponible hasta el día de la operación, una sola modalidad).
 */
export function textOfertaOperacio(form: FormOperacio, ctx: ContextTextOperacio): string {
  const espigolada = form.tipus === 'espigolada'
  const causa = trobaSubcausa(ctx.cataleg, form.subcausa || null)
  return textoOfertaDeDades({
    producto: form.producte.trim(),
    variedad: form.varietat.trim() || null,
    kg_total: arrodoneix2(kgDeText(form.kg) ?? 0),
    modalitats: form.modalitat ? [form.modalitat] : [],
    disponible_hasta: form.data,
    producte_al_camp: espigolada,
    espigolada_demanada: espigolada,
    observacions: form.observacions.trim() || null,
  }, {
    productor: ctx.productor,
    municipi: ctx.municipi,
    mapsLloc: ctx.mapsLloc ?? null,
    causa: causa?.causa.nombre ?? null,
    subcausa: causa?.subcausa.nombre ?? null,
  })
}

/**
 * ¿Puede esta entidad recibir esta modalidad? Su tipo (`modalitat_receptor_compat`) y, con la
 * naturalesa confirmada, P8 (`modalitat_naturalesa_compat`): el mismo cruce que `comprova_interes()`.
 * Una regla que no se pudo leer (`null`) no filtra: decide la base.
 */
export function entitatAdmet(
  ent: {
    tipo_receptor: string | null
    organizaciones: { naturalesa: string | null; naturalesa_origen: string | null } | null
  },
  modalitat: Modalitat,
  matriu: readonly { modalitat: string; tipo_receptor: string }[] | null,
  reglaNat: readonly { modalitat: string; naturalesa: string }[] | null,
): boolean {
  if (matriu && !modalitatsDelTipus(ent.tipo_receptor, matriu).includes(modalitat)) return false
  const o = ent.organizaciones
  const perNat = modalitatsDeLaNaturalesa(o?.naturalesa, o?.naturalesa_origen, reglaNat)
  return perNat ? perNat.includes(modalitat) : true
}

/**
 * Los códigos propios de la RPC (22023). Todos tienen texto en `textError()` (`lib/textError.ts`);
 * la prueba lo vigila.
 */
export const CODIS_OPERACIO = [
  'modalitat_invalida', 'espigolada_nomes_donacio', 'kg_invalids', 'cal_data', 'data_futura',
  'fora_exercici', 'observacions_llargues', 'preu_invalid', 'productor_inexistent',
  'producte_desconegut', 'ubicacio_aliena', 'cal_destinatari', 'destinatari_invalid',
  'entitat_repetida', 'entitat_inexistent', 'cal_preu_acordat', 'destins_invalids',
  'desti_desconegut', 'kg_no_quadren', 'periode_certificat', 'id_excedent_invalid',
  'id_excedent_ocupat', 'sense_conveni', 'entitat_inactiva',
  // 20270623100000: el retorno y el propietario de los envases.
  'propietari_invalid', 'sense_retorn',
] as const

// ---------------------------------------------------------------------------------------
// VARIOS productos en una operación (feedback Dani & Sebas 3.6; fase 6 de diciembre,
// `registrar_operacio_realitzada_multiple()`, 20270626100000).
//
// El diálogo guarda lo COMÚN una vez (productora, fecha, hora, lugar, tipo de operación,
// modalidad, causa, observaciones y envases) y una lista de PRODUCTOS (producto, variedad, kg,
// entidades y destinos del sobrante). Con un producto se llama a la RPC de siempre
// (`argumentsOperacio` sobre `formDeLinia`); con dos o más, a la nueva, que pasa cada línea por
// la de un producto en una transacción y las agrupa en una disponibilitat `D-…`.
//
// La interfaz NO sobrescribe lo común por línea (la RPC lo admite: `modalitat`, `espigolada`…
// en la línea); cada línea lleva solo lo suyo.
// ---------------------------------------------------------------------------------------

/** Lo que es de cada producto (el resto del formulario es común a la operación). */
export const CAMPS_PRODUCTE = ['producte', 'varietat', 'kg', 'destinataris', 'destins'] as const
type CampProducte = typeof CAMPS_PRODUCTE[number]

/** Un producto de la operación, tal como se teclea. */
export type ProducteOperacio = Pick<FormOperacio, CampProducte>
/** Lo común de la operación, tal como se teclea. */
export type ComunsOperacio = Omit<FormOperacio, CampProducte>

/** Tope de la RPC (`linies_invalides`: de 2 a 10). */
export const MAX_PRODUCTES = 10

/** Un producto vacío, con una fila de entidad para rellenar. */
export function producteBuit(): ProducteOperacio {
  return { producte: '', varietat: '', kg: '', destinataris: [{ ...FILA_DESTINATARI_BUIDA }], destins: [] }
}

/**
 * El producto que se añade: vacío, pero con las MISMAS entidades que el anterior (sin kg, precio
 * ni cajas), porque lo habitual es que varios productos vayan a las mismas entidades.
 */
export function producteSeguent(anterior: ProducteOperacio | undefined): ProducteOperacio {
  const ents = (anterior?.destinataris ?? []).filter((d) => d.entitat)
  return {
    ...producteBuit(),
    destinataris: ents.length ? ents.map((d) => ({ ...FILA_DESTINATARI_BUIDA, entitat: d.entitat })) : [{ ...FILA_DESTINATARI_BUIDA }],
  }
}

/** Parte un formulario en lo común y su producto. */
export function separaForm(form: FormOperacio): { comuns: ComunsOperacio; producte: ProducteOperacio } {
  const { producte, varietat, kg, destinataris, destins, ...comuns } = form
  return { comuns, producte: { producte, varietat, kg, destinataris, destins } }
}

/** El formulario de UN producto: lo común más ese producto (para validar, argumentos y texto). */
export function formDeLinia(comuns: ComunsOperacio, p: ProducteOperacio): FormOperacio {
  return { ...comuns, ...p }
}

/** Lo que se enseña de una tarjeta plegada: producto, kg y cuántas entidades. */
export function resumProducte(p: ProducteOperacio): { producte: string; kg: number; entitats: number } {
  return {
    producte: p.producte.trim(),
    kg: resumKg(p).total,
    entitats: new Set(p.destinataris.filter((d) => d.entitat).map((d) => d.entitat)).size,
  }
}

/** La clave de `producte_repetit`: producto, variedad (sin mayúsculas ni espacios) y modalidad. */
function clauProducte(p: ProducteOperacio, modalitat: Modalitat | ''): string {
  return `${p.producte.trim()}|${p.varietat.trim().toLowerCase()}|${modalitat}`
}

/**
 * Qué impide registrar una operación de varios productos: lo COMÚN (`general`, se enseña aparte)
 * y lo de CADA producto (`perLinia`, en su tarjeta), como claves i18n. Las mismas reglas que
 * `errorOperacio`, más `producte_repetit` (el mismo producto y variedad dos veces: sus entidades
 * van en una sola tarjeta; se marca la segunda).
 */
export function errorsOperacioMultiple(
  comuns: ComunsOperacio, productes: readonly ProducteOperacio[], avui: string, araHora?: string,
): { general: string | null; perLinia: (string | null)[] } {
  const general = !comuns.productor
    ? 'opr.err_productor'
    : productes.length > MAX_PRODUCTES
      ? 'opm.err_massa_productes'
      : errorDataModalitat(comuns, avui, araHora) ?? errorObservacions(comuns)
  const vistes = new Set<string>()
  const perLinia = productes.map((p) => {
    if (!p.producte.trim()) return 'opr.err_producte'
    const clau = clauProducte(p, comuns.modalitat)
    if (vistes.has(clau)) return 'opm.err_producte_repetit'
    vistes.add(clau)
    return errorProducteBase(p) ?? errorRepartiment(p, comuns.modalitat)
  })
  return { general, perLinia }
}

/** Una línea de `p_linies` tal como la construye la interfaz (la RPC admite más claves). */
export interface LiniaOperacioMultiple {
  producto: string
  kg: number
  destinataris: DestinatariOperacio[]
  destins: DestiOperacio[]
  variedad?: string
  texto_oferta?: string
}

/** Los argumentos de `registrar_operacio_realitzada_multiple()`, con nombre (los de la RPC). */
export interface ArgsOperacioMultiple {
  p_productor: string
  p_data: string
  p_linies: LiniaOperacioMultiple[]
  p_modalitat: Modalitat
  p_ubicacion: string | null
  p_hora: string | null
  p_espigolada: boolean
  p_subcausa: string | null
  p_observacions: string | null
  p_retorn_envasos?: boolean
  p_envasos_propietari?: EnvasosPropietari
}

/**
 * Los argumentos de la RPC de varios productos a partir de un formulario VÁLIDO: lo común sale de
 * `argumentsOperacio` (mismas conversiones) y cada línea, de lo suyo. `textos[i]` es el texto de
 * la oferta de la línea i (el mismo compositor que el alta), o `null`.
 */
export function argumentsOperacioMultiple(
  comuns: ComunsOperacio, productes: readonly ProducteOperacio[], textos: readonly (string | null)[] = [],
): ArgsOperacioMultiple {
  const linies = productes.map((p, i) => argumentsOperacio(formDeLinia(comuns, p), textos[i] ?? null))
  const a = argumentsOperacio(formDeLinia(comuns, productes[0] ?? producteBuit()))
  return {
    p_productor: a.p_productor,
    p_data: a.p_data,
    p_linies: linies.map((l) => ({
      producto: l.p_producto,
      kg: l.p_kg,
      destinataris: l.p_destinataris,
      destins: l.p_destins,
      ...(l.p_variedad ? { variedad: l.p_variedad } : {}),
      ...(l.p_texto_oferta ? { texto_oferta: l.p_texto_oferta } : {}),
    })),
    p_modalitat: a.p_modalitat,
    p_ubicacion: a.p_ubicacion,
    p_hora: a.p_hora,
    p_espigolada: a.p_espigolada,
    p_subcausa: a.p_subcausa,
    p_observacions: a.p_observacions,
    ...(a.p_retorn_envasos !== undefined ? { p_retorn_envasos: a.p_retorn_envasos } : {}),
    ...(a.p_envasos_propietari ? { p_envasos_propietari: a.p_envasos_propietari } : {}),
  }
}

/** Lo que devuelve `registrar_operacio_realitzada_multiple()`. */
export interface RespostaOperacioMultiple {
  disponibilitat_id: string
  /** `D-AAMMDD-XXX-N`, con la fecha de la operación. */
  codi: string
  productor_id: string
  data: string
  data_hora: string
  n_linies: number
  kg_total: number
  /** Cada línea = la respuesta de la de un producto + su posición (1-based) y su producto. */
  linies: (ResultatOperacioRealitzada & { linia: number; producto: string })[]
}

/**
 * La línea (1-based) de un error de la RPC de varios productos (`error.details` = JSON
 * `{"linia": n, "producto": "…"}`), o `null` si es de lo común.
 */
export function liniaDelError(details: string | null | undefined, nLinies: number): number | null {
  const n = llegeixDetall(details)?.linia ?? null
  return n != null && n >= 1 && n <= nLinies ? n : null
}

/**
 * Los códigos PROPIOS de la RPC de varios productos, con su clave. Los demás (los de la de un
 * producto) los traduce `textError()` (`CODIS_OPERACIO`). Ninguno contiene a otro.
 */
export const ERRORS_OPERACIO_MULTIPLE: readonly [string, string][] = [
  ['linies_invalides', 'opm.err_linies'],
  ['linia_invalida', 'opm.err_linia_invalida'],
  ['producte_repetit', 'opm.err_producte_repetit'],
  ['disponibilitat_ocupada', 'opm.err_disponibilitat'],
]

export function clauErrorOperacioMultiple(missatge: string | null | undefined): string | null {
  const m = missatge ?? ''
  for (const [c, clau] of ERRORS_OPERACIO_MULTIPLE) if (m.includes(c)) return clau
  return null
}

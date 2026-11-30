// Cliente de las operaciones de los paneles externos.
//
// El formulario de alta NO lleva los campos escritos: los pide a la Edge Function
// `crear-oferta`, que los sirve desde el mismo descriptor que usa el bot de WhatsApp
// (`_shared/camposOferta.ts`). El resto son RPC con `security definer`, que es donde
// viven las validaciones (§4bis).

import { supabase, supabaseUrl } from './supabase'
import type { Canalizacion, Excedente, OfertaRespuesta } from '../types'
import { CODIS_DESTI } from './destiFinal'
import { perLots } from './lots'

export type TipoCampo = 'familia' | 'producte' | 'text' | 'numero' | 'opcions' | 'ubicacio' | 'causa' | 'dies'

/** Los cinco bloques del cuestionario, en el orden en que se pintan. */
export type SeccioOferta = 'producte' | 'quantitat' | 'recollida' | 'modalitat' | 'causa'

export interface BlocOferta {
  clau: SeccioOferta
  titol: string
  descripcio?: string
  /** En castellano (28-09-2026). Un servidor anterior no los manda: se cae al catalán. */
  titol_es?: string
  descripcio_es?: string
}

export interface OpcioOferta {
  id: string
  titulo: string
  /** Una línea: qué implica elegir esta opción. La traen las tres modalidades. */
  descripcion?: string
  titulo_es?: string
  descripcion_es?: string
  /** El título largo del panel cuando el de WhatsApp es corto (17-11-2026, maquila). */
  titulo_panel?: string
  titulo_panel_es?: string
}

export interface CampoOferta {
  clave: string
  tipo: TipoCampo
  etiqueta: string
  ayuda?: string
  /** Los mismos textos en castellano; los sirve `crear-oferta` desde `camposOferta.ts`. */
  etiqueta_es?: string
  ayuda_es?: string
  /**
   * En qué bloque va. **Opcional en el cliente aunque el servidor la dé siempre**: este
   * fichero se despliega antes que la Edge Function (§11, de abajo arriba), así que hay una
   * ventana en la que la respuesta todavía es la vieja. Sin `seccion` el formulario pinta
   * un solo bloque sin título, que es lo que había antes.
   */
  seccion?: SeccioOferta
  obligatorio: boolean
  opciones?: OpcioOferta[]
  /** Se pueden marcar varias (05-10-2026, `modalitat`): el valor es una lista de ids. */
  multiple?: boolean
  /** `franja` (05-10-2026, `horari`): dos pares de desplegables, el valor es `{inici, fi}`. */
  format?: 'franja'
  /** Una lista es un «o»: basta con que se cumpla una (desde el 27-09-2026). */
  condicion?: CondicioCamp | CondicioCamp[]
  /**
   * La lista completa cuando la condición es compuesta. `crear-oferta` la sirve aparte y deja
   * en `condicion` solo la primera, para no romper el panel anterior durante la publicación.
   */
  condicions?: CondicioCamp[]
  /** Oculto temporalmente (17-11-2026, `transport`): no se pregunta. El servidor ya no lo sirve. */
  oculto?: boolean
  /** Solo lo pregunta el panel (17-11-2026, `dies_recollida`). */
  soloPanel?: boolean
}

export interface CondicioCamp { campo: string; en: string[] }

/**
 * ¿Este campo se pregunta, dados los datos? Espejo de `aplica()` en
 * `_shared/camposOferta.ts` —que es Deno y no entra en el bundle—; divergir no rompería
 * nada (el servidor valida con el suyo), pero la pantalla preguntaría otra cosa que el bot.
 *
 * Con `campos` (el descriptor entero), la condición se ENCADENA como en el servidor (17-11-2026):
 * solo cuenta si el campo del que depende también se pregunta. Lo `oculto` no se pregunta nunca.
 */
export function aplicaCamp(
  campo: CampoOferta, datos: Record<string, unknown>, campos?: readonly CampoOferta[],
): boolean {
  if (campo.oculto) return false
  const conds = campo.condicions
    ?? (campo.condicion ? (Array.isArray(campo.condicion) ? campo.condicion : [campo.condicion]) : [])
  if (conds.length === 0) return true
  return conds.some((c) => {
    const del = campos?.find((x) => x.clave === c.campo)
    if (del && del !== campo && !aplicaCamp(del, datos, campos)) return false
    return valorsDe(datos[c.campo]).some((v) => c.en.includes(v))
  })
}

/** Espejo de `valorsDe()` de `camposOferta.ts`: una lista cuenta valor por valor. */
export function valorsDe(v: unknown): string[] {
  if (v === 'totes') return ['donacio', 'venda', 'maquila']
  if (Array.isArray(v)) return v.map((x) => String(x))
  return [String(v ?? '')]
}

/** Espejo de `esBuit()`: una lista vacía o una franja sin horas también cuentan como vacías. */
export function esBuit(v: unknown): boolean {
  if (Array.isArray(v)) return v.length === 0
  if (v && typeof v === 'object') return Object.values(v).every((x) => x == null || String(x).trim() === '')
  return v === undefined || v === null || String(v).trim() === ''
}

/**
 * Da de alta un lugar de recogida del productor (campo, almacén…) desde el alta de oferta.
 * Escribe directo en la tabla: la RLS deja al productor gestionar SUS ubicaciones y al
 * equipo las de cualquiera (`ubicaciones: gestio intern o propia`), que es lo mismo que
 * hace falta aquí. Devuelve la fila para añadirla al desplegable sin recargar.
 */
/**
 * Lo que hace de un lugar de recogida una ficha reutilizable: dirección, persona y teléfono
 * de contacto, horario y observaciones (fase 2 de la revisión del 08-10-2026). Lo que el
 * receptor ve en la ficha de la operación sale de aquí, sin teclearlo otra vez.
 */
export interface DadesLloc {
  direccion: string | null
  contacto_nombre: string | null
  contacto_telefono: string | null
  horario: string | null
  observaciones: string | null
  /** A4 (20270521100000): días de recogida, 1 = dilluns … 7 = diumenge. */
  dies_setmana?: number[] | null
  /** A4: franjas de recogida `[{inici, fi}]` (≤4). La primera del principal propone el horario de la oferta. */
  franges?: { inici: string; fi: string }[] | null
}

export async function creaUbicacio(args: {
  productorId: string
  alias: string
  gmapsUrl: string | null
  municipi: { codi_ine: string; nom: string } | null
  /** La ficha completa del lugar (fase 2 de la revisión del 08-10-2026): opcional. */
  extra?: DadesLloc
}): Promise<Resultat<{ id: string; alias: string | null; municipio: string | null; es_principal: boolean | null }>> {
  const { data, error } = await supabase
    .from('productor_ubicaciones')
    .insert({
      productor_id: args.productorId,
      alias: args.alias,
      gmaps_url: args.gmapsUrl,
      municipio: args.municipi?.nom ?? null,
      municipio_ine: args.municipi?.codi_ine ?? null,
      ...(args.extra ?? {}),
    })
    // `es_principal`: el primer lugar de un productor nace principal (trigger, A4).
    .select('id, alias, municipio, es_principal')
    .single()
  if (error || !data) return { ok: false, error: error?.message ?? 'c.error' }
  return { ok: true, data }
}

export interface CatalogosOferta {
  familias: string[]
  /** `foto_mini` y `cost_referencia` llegan desde el 27-09-2026; un servidor anterior no los manda. */
  productos: {
    nombre: string; familia: string | null; foto_mini?: string | null; cost_referencia?: number | null
    /** D2 (17-11-2026): de qué mes y fuente sale la propuesta y si es provisional (mes sin validar). */
    cost_referencia_mes?: string | null; cost_referencia_font?: string | null; cost_referencia_provisional?: boolean | null
    /** Solo Mercabarna sin el mes validado: el día del precio propuesto (`aaaa-mm-dd`). */
    cost_referencia_dia?: string | null
    /** Solo con fuente `manual` (20270604100000): cómo se decidió y de qué fuente sale. */
    cost_referencia_origen?: { criteri: string | null; font_origen: string | null } | null
  }[]
  /**
   * Fase B del punto 3 (20270529100000): las causas ACTIVAS en orden, cada una con sus
   * `subcausas`. El panel elige una subcausa y la manda en `datos.causa`. Un servidor anterior
   * manda las causas sin `subcausas`.
   */
  causas: {
    codigo: string; nombre: string | null; nombre_es?: string | null; activa?: boolean
    subcausas?: { codigo: string; nombre: string; nombre_es: string | null; activa?: boolean }[]
  }[]
  /**
   * `es_principal`, `horario`, `dies_setmana` y `franges` llegan desde A4; `gmaps_url`, desde el
   * 17-11-2026. Un servidor anterior no los manda.
   */
  ubicaciones: {
    id: string; alias: string | null; municipio: string | null; gmaps_url?: string | null
    es_principal?: boolean | null; horario?: string | null; dies_setmana?: number[] | null; franges?: unknown
  }[]
  /** Familia (valor catalán, el que se guarda) → cómo se enseña en castellano. */
  familias_es?: Record<string, string>
}

/**
 * El descriptor en el idioma de la pantalla. Los textos en castellano viven en
 * `_shared/camposOferta.ts` junto al catalán; aquí solo se elige. Lo que falte en castellano
 * sale en catalán, nunca vacío. **Los valores no cambian** —ids, familias y códigos de causa
 * son los mismos—: solo cambia lo que se lee.
 */
export function localitzaDescriptor(
  campos: CampoOferta[],
  seccions: BlocOferta[],
  catalogos: CatalogosOferta | null,
  lang: string,
): { campos: CampoOferta[]; seccions: BlocOferta[]; catalogos: CatalogosOferta | null } {
  // El título largo del panel (`titulo_panel`, 17-11-2026) manda en los dos idiomas.
  const ambTitolPanel = (cs: CampoOferta[]) => cs.map((c) => (c.opciones?.some((o) => o.titulo_panel)
    ? { ...c, opciones: c.opciones.map((o) => (o.titulo_panel ? { ...o, titulo: o.titulo_panel } : o)) }
    : c))
  if (lang !== 'es') return { campos: ambTitolPanel(campos), seccions, catalogos }
  return {
    campos: campos.map((c) => ({
      ...c,
      etiqueta: c.etiqueta_es ?? c.etiqueta,
      ayuda: c.ayuda_es ?? c.ayuda,
      opciones: c.opciones?.map((o) => ({
        ...o,
        titulo: o.titulo_panel_es ?? o.titulo_panel ?? o.titulo_es ?? o.titulo,
        descripcion: o.descripcion_es ?? o.descripcion,
      })),
    })),
    seccions: seccions.map((b) => ({
      ...b,
      titol: b.titol_es ?? b.titol,
      descripcio: b.descripcio_es ?? b.descripcio,
    })),
    catalogos: catalogos && {
      ...catalogos,
      causas: catalogos.causas.map((c) => ({
        ...c,
        nombre: c.nombre_es ?? c.nombre,
        subcausas: c.subcausas?.map((x) => ({ ...x, nombre: x.nombre_es ?? x.nombre })),
      })),
    },
  }
}

/** Cómo se enseña una familia en el idioma de la pantalla. */
export function etiquetaFamilia(f: string, catalogos: CatalogosOferta | null, lang: string): string {
  return lang === 'es' ? catalogos?.familias_es?.[f] ?? f : f
}

export interface Resultat<T> {
  ok: boolean
  data?: T
  error?: string
}

async function token(): Promise<string | null> {
  const { data } = await supabase.auth.getSession()
  return data.session?.access_token ?? null
}

/** Lo que la Operativa propone en una oferta nueva (A4; `_shared/predeterminatsOferta.ts`). */
export interface PredeterminatsOferta {
  ubicacio: string | null
  horari: { inici: string; fi: string } | null
  format_entrega: string | null
  /** Los días del lugar propuesto (17-11-2026); un servidor anterior no los manda. */
  dies_recollida?: number[] | null
}

/** Descriptor de los pasos + catálogos. Nunca lanza. */
export async function carregaCamps(
  productorId: string,
): Promise<Resultat<{
  campos: CampoOferta[]
  /** Igual que `CampoOferta.seccion`: puede no llegar todavía. */
  secciones?: BlocOferta[]
  catalogos: CatalogosOferta
  /** Lo que propone la ficha (A4, `predeterminats`): puede no llegar (función anterior). */
  predeterminats?: PredeterminatsOferta
}>> {
  try {
    const t = await token()
    if (!t) return { ok: false, error: 'unauthorized' }
    const res = await fetch(
      `${supabaseUrl}/functions/v1/crear-oferta/campos?productor=${encodeURIComponent(productorId)}`,
      { headers: { Authorization: `Bearer ${t}` } },
    )
    const body = await res.json().catch(() => null)
    if (!res.ok) return { ok: false, error: (body as { error?: string })?.error ?? 'error' }
    return { ok: true, data: body }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

/** Crea la oferta. Devuelve el identificador legible (E-AAMMDD-XXX-YYY-N). */
/**
 * Qué ha pasado con el correo de confirmación de la oferta. `omes` = la ficha no tiene
 * correo o el modo test lo bloquea; `simulat` = `RESEND_ENVIO_REAL` apagado. Ninguno hace
 * fallar el alta: la oferta ya está creada y su referencia va en la misma respuesta.
 */
export type ConfirmacioEmail = 'enviat' | 'simulat' | 'omes' | 'desactivat' | 'error'

export async function creaOferta(
  productorId: string,
  datos: Record<string, unknown>,
): Promise<
  Resultat<{
    id: string
    id_excedente: string
    confirmacio_email?: ConfirmacioEmail
    /** `pendent_validacio` o `publicada` (05-10-2026). Un servidor anterior no lo manda. */
    estado?: string
    /** Las modalidades marcadas para las que falta el convenio (no impiden publicar). */
    modalitats_sense_conveni?: string[]
    /**
     * Multiproducto (fase 6a): con dos o más productos, la disponibilidad creada. `id` e
     * `id_excedente` son entonces los de la PRIMERA oferta del grupo.
     */
    disponibilitat_id?: string
    /** `D-…`: solo lo enseña el equipo (el ofertante no ve códigos internos). */
    codi?: string
    ofertes?: { id: string; id_excedente: string; estado: string; producto: string }[]
    texto_disponibilitat?: string | null
  }> & {
    /**
     * Las claves (`CampoOferta.clave`) que la RPC echa en falta, cuando el rechazo es
     * `code: 'campos_faltantes'`. El cliente ya valida esto ANTES de llamar (§12.123), así
     * que en el camino normal no se llega aquí con la lista vacía; esto es la red para
     * cuando el descriptor cambió entre que se cargó el formulario y que se envió —la
     * función se despliega antes que este fichero (§11)— y el servidor sabe algo que el
     * cliente no sabía todavía.
     */
    faltan?: string[]
    /** El motivo del rechazo (`campos_faltantes`, `producte_repetit`, `kg_invalid`…). */
    code?: string
    /** Multiproducto: el producto que falla (0 = el primero), si es uno concreto. */
    producte_index?: number
  }
> {
  try {
    const t = await token()
    if (!t) return { ok: false, error: 'unauthorized' }
    const res = await fetch(`${supabaseUrl}/functions/v1/crear-oferta`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ productor_id: productorId, datos }),
    })
    const body = await res.json().catch(() => null)
    if (!res.ok) return rebuig(body)
    return { ok: true, data: body }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

/** Un rechazo de `crear-oferta` (alta o publicar): el mensaje, lo que falta, el código y el producto. */
function rebuig(body: unknown): { ok: false; error: string; faltan?: string[]; code?: string; producte_index?: number } {
  const b = body as { error?: string; faltan?: string[]; code?: string; producte_index?: number } | null
  return {
    ok: false, error: b?.error ?? 'error', faltan: b?.faltan, code: b?.code,
    producte_index: typeof b?.producte_index === 'number' ? b.producte_index : undefined,
  }
}

/**
 * Edita una oferta publicada (05-10-2026, rebanada 2). Pasa por la Edge Function porque es
 * la que recompone el `texto_oferta`; la regla (quién, estado, kg ≥ canalizado, D4) la
 * impone `editar_oferta()` en la base. `code` es el motivo del rechazo, para traducirlo
 * (`edit.err_<code>`). `estado` dice si ha vuelto a validación.
 */
export async function editaOferta(
  id: string,
  canvis: Record<string, unknown>,
): Promise<Resultat<{ estado: string | null }> & { code?: string }> {
  try {
    const t = await token()
    if (!t) return { ok: false, error: 'unauthorized' }
    const res = await fetch(`${supabaseUrl}/functions/v1/crear-oferta/editar`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, canvis }),
    })
    const body = await res.json().catch(() => null) as { error?: string; code?: string; estado?: string | null } | null
    if (!res.ok) return { ok: false, error: body?.error ?? 'error', code: body?.code }
    return { ok: true, data: { estado: body?.estado ?? null } }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

/** Los códigos de rechazo de `editar_oferta()` que tienen texto propio. */
export const CODIS_EDICIO = [
  'kg_menys_canalitzats', 'kg_invalids', 'modalitats_buides', 'modalitat_amb_canalitzacions',
  'oferta_no_editable', 'sense_canvis', 'forbidden', 'subcausa_invalida',
  // Fase C del punto 3 (17-11-2026): lo que se edita ahora además.
  'ubicacio_aliena', 'maps_invalid', 'format_invalid', 'retorn_invalid', 'retorn_quantitat_invalid',
  'dies_invalids', 'massa_fotos', 'foto_aliena', 'fotos_invalides',
  // 19-11-2026: las hectáreas.
  'hectarees_invalid',
] as const

/**
 * Guarda un ESBORRANY de oferta en el servidor (fase C del punto 3, 17-11-2026): sin `id`, lo
 * crea; con `id`, lo reescribe. Basta con el producto; lo demás se guarda como esté. `code` es
 * el motivo del rechazo (`falta_producte`, `kg_invalid`…).
 */
export async function desaEsborranyOferta(
  productorId: string,
  datos: Record<string, unknown>,
  id?: string | null,
): Promise<Resultat<{ id: string }> & { code?: string; producte_index?: number }> {
  try {
    const t = await token()
    if (!t) return { ok: false, error: 'unauthorized' }
    const res = await fetch(`${supabaseUrl}/functions/v1/crear-oferta/esborrany`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: id ?? undefined, productor_id: productorId, datos }),
    })
    const body = await res.json().catch(() => null) as { error?: string; code?: string; id?: string } | null
    if (!res.ok || !body?.id) {
      const r = rebuig(body)
      return { ok: false, error: r.error, code: r.code, producte_index: r.producte_index }
    }
    return { ok: true, data: { id: body.id } }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

/**
 * Publica un esborrany con lo que hay en el formulario: las MISMAS comprobaciones y el mismo
 * resultado que `creaOferta()` (la referencia `E-…` nace aquí).
 */
export async function publicaEsborrany(
  id: string,
  datos: Record<string, unknown>,
): ReturnType<typeof creaOferta> {
  try {
    const t = await token()
    if (!t) return { ok: false, error: 'unauthorized' }
    const res = await fetch(`${supabaseUrl}/functions/v1/crear-oferta/publicar`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${t}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, datos }),
    })
    const body = await res.json().catch(() => null)
    if (!res.ok) return rebuig(body)
    return { ok: true, data: body }
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) }
  }
}

/** Borra un esborrany (RPC: el productor, los suyos; el equipo, todos; nunca una publicada). */
export async function esborraEsborranyOferta(id: string): Promise<Resultat<null>> {
  const { error } = await supabase.rpc('esborrar_esborrany_oferta', { p_id: id })
  return error ? { ok: false, error: error.message } : { ok: true, data: null }
}

/** El productor cancela su propia oferta (RPC con comprobación de pertenencia). */
export async function cancelaOferta(excedenteId: string, motiu: string): Promise<Resultat<Excedente>> {
  const { data, error } = await supabase.rpc('cancelar_meva_oferta', {
    p_excedente: excedenteId,
    p_motiu: motiu,
  })
  if (error) return { ok: false, error: error.message }
  return { ok: true, data: data as Excedente }
}

/** Una fila de `excedente_destins` (fase 1 de la revisión del 08-10-2026). */
export interface DestiRegistrat {
  id: string
  excedente_id: string
  desti_codi: string
  kg: number
  receptor: string | null
  data: string | null
  origen: 'productor' | 'equip'
}

/** Una entrada del catálogo `destins_finals`. */
export interface DestiCataleg { codi: string; ordre: number; nom_ca: string; nom_es: string }

let cataleg: Promise<DestiCataleg[]> | null = null

/** El catálogo de destinos, una vez por sesión (es estático). */
export function carregaCatalegDestins(): Promise<DestiCataleg[]> {
  if (!cataleg) {
    cataleg = (async () => {
      const { data, error } = await supabase
        .from('destins_finals').select('codi, ordre, nom_ca, nom_es')
        .eq('actiu', true).order('ordre')
      if (error) { cataleg = null; throw error }
      return (data ?? []) as DestiCataleg[]
    })()
  }
  return cataleg
}

/** Los destinos externos ya registrados de unas ofertas (la RLS deja solo los propios). */
export async function carregaDestins(excedenteIds: string[]): Promise<Resultat<DestiRegistrat[]>> {
  if (excedenteIds.length === 0) return { ok: true, data: [] }
  // Por lotes (`lib/lots.ts`): la lista de una productora grande no cabe en una URL.
  const { data, error } = await perLots(excedenteIds, (lot) => supabase
    .from('excedente_destins')
    .select('id, excedente_id, desti_codi, kg, receptor, data, origen')
    .in('excedente_id', lot)
    .order('created_at'))
  if (error) return { ok: false, error: error.message }
  return { ok: true, data: data as DestiRegistrat[] }
}

/**
 * Guarda TODOS los destinos externos de la oferta (sustituye los anteriores). Devuelve el
 * estado en que queda: `cerrada` si ya no falta ningún kilo y no hay recogidas en marcha.
 * `code` es el motivo del rechazo para traducirlo (`desti.err_<code>`).
 */
export async function registraDestiFinal(
  excedenteId: string,
  destins: { desti: string; kg: number; receptor?: string; data?: string }[],
): Promise<Resultat<{ estado: string; kg_sense_desti: number }> & { code?: string }> {
  const { data, error } = await supabase.rpc('registrar_desti_final', {
    p_excedente: excedenteId,
    p_destins: destins,
  })
  if (error) {
    const code = CODIS_DESTI.find((c) => error.message.includes(c))
    return { ok: false, error: error.message, code }
  }
  const r = data as { estado: string; kg_sense_desti: number }
  return { ok: true, data: { estado: r.estado, kg_sense_desti: Number(r.kg_sense_desti) } }
}

/** El receptor muestra interés: cae en la misma cola de aprobación que WhatsApp. */
export async function manifestaInteres(args: {
  excedenteId: string
  entidadId: string
  kg: number
  preu?: number | null
  caixes?: number | null
  /** Cómo la quiere recibir, si la oferta se ofrece de varias maneras (05-10-2026). */
  modalitat?: string | null
  /** Cuándo quiere recogerla (ISO), dentro de la franja y la disponibilidad (rebanada 3). */
  recollida?: string | null
}): Promise<Resultat<OfertaRespuesta>> {
  const { data, error } = await supabase.rpc('manifestar_interes', {
    p_excedente: args.excedenteId,
    p_entidad: args.entidadId,
    p_kg: args.kg,
    p_preu: args.preu ?? null,
    p_caixes: args.caixes ?? null,
    p_modalitat: args.modalitat ?? null,
    p_recollida: args.recollida ?? null,
  })
  if (error) return { ok: false, error: error.message }
  return { ok: true, data: data as OfertaRespuesta }
}

/**
 * El rechazo de `manifestar_interes()` traducido a una clave i18n.
 *
 * La base responde en catalán sin acentos («Aquesta oferta ja no esta disponible»), y
 * pintarlo tal cual era enseñar a la entidad el texto de Postgres —en castellano incluido—.
 * Se reconoce por el prefijo o por una subcadena estable del mensaje, no por el SQLSTATE:
 * `22023` lo comparten casi todos. Lo que no se reconoce cae a `c.error`.
 */
export function clauErrorInteres(missatge: string | null | undefined): {
  clau: string
  vars?: Record<string, string>
} {
  const m = missatge ?? ''
  const num = (re: RegExp, decimals: number) => {
    const x = m.match(re)?.[1]
    if (x == null) return null
    const n = Number(x.replace(',', '.'))
    if (Number.isNaN(n)) return null
    return new Intl.NumberFormat('ca-ES', {
      minimumFractionDigits: decimals, maximumFractionDigits: decimals || 2,
    }).format(n)
  }
  // 1A: una entidad inactiva no muestra interés (ni desde el Mercat ni en asistido).
  if (m.startsWith('entitat_inactiva')) return { clau: 'org.err_entitat_inactiva' }
  // Fase 2 del plan de diciembre (20270622200000): el equipo con una fecha pasada fuera del
  // ejercicio o dentro de un periodo ya certificado. Mismos textos que «Registrar operació».
  if (m.includes('fora_exercici')) return { clau: 'opr.err_fora_exercici' }
  if (m.includes('periode_certificat')) return { clau: 'opr.err_periode_certificat' }
  if (m.includes('sense_conveni')) return { clau: 'mk.err_sense_conveni' }
  if (m.startsWith('cal_modalitat')) return { clau: 'mk.err_cal_modalitat' }
  if (m.startsWith('albara_pendent')) return { clau: 'mk.err_albara_pendent' }
  // Fase 4 (20270618100200): un día de la semana que no está en `dies_recollida`.
  if (m.startsWith('dia_fora_dies')) return { clau: 'rrec.err_dia_fora_dies' }
  if (m.startsWith('hora_')) return { clau: 'mk.err_hora' }
  if (m.startsWith('kg_maxim')) {
    const n = num(/(\d+(?:[.,]\d+)?)\s*kg/, 0)
    return n ? { clau: 'mk.err_kg_maxim', vars: { n } } : { clau: 'c.error' }
  }
  if (m.includes('ja no esta disponible')) return { clau: 'mk.err_no_disponible' }
  if (m.includes('no encaixa')) return { clau: 'mk.err_no_encaixa' }
  if (m.includes('preu ha de ser')) {
    const min = num(/(\d+(?:[.,]\d+)?)\s*EUR/, 2)
    return min ? { clau: 'mk.err_preu', vars: { min } } : { clau: 'c.error' }
  }
  if (m.includes('ja esta resolta')) return { clau: 'mk.err_resolta' }
  if (m.includes('Cal indicar quants kg')) return { clau: 'mk.need_kg' }
  return { clau: 'c.error' }
}

/** Kg ya canalizados por oferta, para pintar el progreso. Sin las anuladas (no cubren nada). */
export async function kgPerOferta(ids: string[]): Promise<Record<string, number>> {
  if (ids.length === 0) return {}
  const { data } = await supabase
    .from('canalizaciones').select('excedente_id, kg_confirmados').in('excedente_id', ids)
    .neq('estado', 'anulada')
  const acc: Record<string, number> = {}
  for (const c of (data ?? []) as Pick<Canalizacion, 'excedente_id' | 'kg_confirmados'>[]) {
    if (!c.excedente_id) continue
    acc[c.excedente_id] = (acc[c.excedente_id] ?? 0) + Number(c.kg_confirmados ?? 0)
  }
  return acc
}

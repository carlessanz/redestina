import type { EstatCrm } from './lib/estatCrm'
import type { Naturalesa, OrigenNaturalesa } from './lib/naturalesa'
import type { BlocExcedentsLlegible } from '../supabase/functions/_shared/excedentsLlegible.ts'

export interface WaContact {
  id: string
  phone: string
  name: string | null
  opt_in: boolean
  opt_in_at: string | null
  opt_out_at: string | null
  /** Última vez que el contacto nos escribió; define la ventana de servicio de 24 h */
  last_inbound_at: string | null
  created_at: string
}

export interface Productor {
  id: string
  name: string
  email: string | null
  /** E.164 sin '+'. Nullable: hay productores del Excel sin teléfono utilizable */
  phone: string | null
  created_at: string
  empresa: string | null
  codigo: string | null
  comentario: string | null
  visitado: string | null
  conveni: string | null
  tipo_empresa: string | null
  /** Teléfonos adicionales encontrados en la misma celda del Excel */
  telefono_alt: string | null
  direccion: string | null
  codigo_postal: string | null
  nif: string | null
  area_geografica: string | null
  poblacion: string | null
  /** Lugar que no es un municipio (Mercabarna…); la población es siempre un municipio */
  ubicacio: string | null
  productos_habituales: string[] | null
  data_alta: string | null
  activo: boolean | null
  /** Usuario de prueba: solo estos reciben WhatsApp/email (fuente de verdad, §8) */
  es_test: boolean
  /** La organización de la que esta ficha es el papel de generadora (§1bis, brecha 2) */
  organizacion_id: string | null
}

export interface WaMessage {
  id: string
  wa_message_id: string | null
  contact_phone: string
  direction: 'inbound' | 'outbound'
  type: string | null
  body: string | null
  status: string | null
  /**
   * La respuesta cruda de Meta. En un saliente rechazado, `registrarFallo()` deja aquí el
   * error de la Graph API — el código y el mensaje que explican POR QUÉ no se entregó.
   *
   * Estaba sin modelar (deuda §12.9) y la consecuencia no era cosmética: **el panel tenía el
   * dato y no lo podía enseñar**, así que un envío fallido decía «NO ENVIAT» sin decir si era
   * un token caducado (190), un número fuera de la lista de prueba (131030) o la ventana de
   * 24 h cerrada (131047) — tres cosas con tres arreglos distintos (§8ter).
   */
  raw: Record<string, unknown> | null
  created_at: string
}

/**
 * Lo que devuelven `v_productores_llistat` / `v_entidades_llistat`: la ficha más la marca de
 * que su alta del registro público fue **rechazada** (deuda §12.29).
 *
 * `rebutjar_registre()` no borra nada a propósito —queda la auditoría y la persona ve el
 * motivo—, pero solo marca la **membresía**: la ficha se quedaba en los listados del equipo
 * como una organización más. Se marca y **no se esconde**: el super_admin llega a la ficha
 * desde ese listado y es quien tiene que borrarla; esconderla la volvería inalcanzable.
 */
export type ProductorLlistat = Productor & { rebutjada: boolean }
export type EntidadLlistat = Entidad & {
  rebutjada: boolean
  /** Fase 7 (20270421100000): qué hace y qué modalidades le interesan. */
  tipo_receptor?: string | null
  tipus_activitat?: string[] | null
  modalitats_interes?: string[] | null
}

// --- Organización unificada (etapa 1, migración 20270310100000) ---
//
// La identidad común de las dos tablas de fichas. ⚠️ `Organizacion` **no tiene nombre ni
// NIF**: eso vive en las fichas y se lee por `v_organizaciones`, para que no haya dos
// fuentes de verdad que puedan divergir. Para pintar algo, usa `OrganizacioVista`.

export interface Organizacion {
  id: string
  /** Canal que la organización PIDE, frente al que se deduce hoy de su ficha (deuda §12.22) */
  canal_preferido: 'whatsapp' | 'email' | 'telefon' | null
  notas: string | null
  creada_por: string | null
  created_at: string
}

/** Lo que devuelve `v_organizaciones`: la identidad más lo que dicen sus fichas. */
export interface OrganizacioVista {
  id: string
  nombre: string | null
  nif: string | null
  email: string | null
  telefono: string | null
  poblacion: string | null
  productor_id: string | null
  entidad_id: string | null
  /** DERIVADOS de tener ficha, no declarados: es receptora porque tiene ficha de entidad */
  es_generadora: boolean
  es_receptora: boolean
  tipo_receptor: string | null
  canal_preferido: 'whatsapp' | 'email' | 'telefon' | null
  created_at: string
  // --- 1A (20270501100000) ---
  /** DERIVADA (D7): activa si lo está alguno de sus papeles; no hay columna propia */
  activa: boolean
  productor_activo: boolean | null
  entidad_activo: boolean | null
  razon_social: string | null
  nom_comercial: string | null
  persona_contacte: string | null
  municipio_ine: string | null
  /** `area_geografica` de la ficha (la escribe el trigger del municipio) */
  comarca: string | null
  /** Unión de las actividades de sus dos fichas */
  tipus_activitat: string[]
  te_compte: boolean
  compte_estat: CompteEstat
  // --- B1 (20270518100000): estado CRM por papel; null si no tiene ese papel ---
  productor_estat_crm: EstatCrm | null
  entidad_estat_crm: EstatCrm | null
  // --- A5 (20270523100000): naturalesa de la organización (2.7) y si está confirmada ---
  naturalesa?: Naturalesa | null
  naturalesa_origen?: OrigenNaturalesa | null
}

/**
 * Una fila de `v_entitats_llistat` (1C, 20270501200000): el listado «Entitats» del equipo, una
 * por organización, con lo que `v_organizaciones` no trae (prueba, alta rechazada, convenio
 * vigente por papel, última actividad).
 */
export interface EntitatLlistat {
  id: string
  nom_comercial: string | null
  razon_social: string | null
  nif: string | null
  persona_contacte: string | null
  email: string | null
  telefono: string | null
  poblacion: string | null
  comarca: string | null
  municipio_ine: string | null
  productor_id: string | null
  entidad_id: string | null
  es_generadora: boolean
  es_receptora: boolean
  productor_activo: boolean | null
  entidad_activo: boolean | null
  activa: boolean
  tipo_receptor: string | null
  tipus_activitat: string[]
  te_compte: boolean
  compte_estat: CompteEstat
  canal_preferido: 'whatsapp' | 'email' | 'telefon' | null
  created_at: string
  es_test: boolean
  rebutjada: boolean
  modalitats_interes: string[]
  prioritat: number | null
  conveni_productor: boolean
  conveni_entitat: boolean
  darrera_activitat: string | null
  /** La nota interna más reciente (1F, `notes_internes`); null para quien no es del equipo. */
  darrer_contacte_at: string | null
  darrer_contacte_canal: string | null
  /** Próximas acciones sin hacer (Taula mestra 1.5, 20270504100000) y la fecha más próxima. */
  seguiments_pendents: number
  propera_seguiment: string | null
  // --- B1 (20270518100000) ---
  productor_estat_crm: EstatCrm | null
  entidad_estat_crm: EstatCrm | null
  /** De la organización: `actiu` si algún papel lo es; si no, el más avanzado */
  estat_crm: EstatCrm
}

/** Estado de la cuenta de una organización, derivado de `membresias` (1A). */
export type CompteEstat = 'cap' | 'pendent' | 'activa' | 'desactivada'

/** Una fila de `cerca_entitats()` (D6): solo equipo. */
export interface ResultatCercaEntitat {
  organizacion_id: string
  nom_comercial: string | null
  razon_social: string | null
  nif: string | null
  persona_contacte: string | null
  poblacion: string | null
  comarca: string | null
  productor_id: string | null
  entidad_id: string | null
  es_generadora: boolean
  es_receptora: boolean
  productor_activo: boolean | null
  entidad_activo: boolean | null
  activa: boolean
  te_compte: boolean
  compte_estat: CompteEstat
  /** Por qué sale: NIF idéntico, NIF que empieza por lo escrito, o nombre */
  coincidencia: 'nif_exacte' | 'nif' | 'nom'
  similitud: number
}

export interface ProductorUbicacion {
  id: string
  productor_id: string | null
  alias: string | null
  gmaps_url: string | null
  coord_lat: number | null
  coord_lng: number | null
  municipio: string | null
  /** Municipio del catálogo. Nulo mientras no se case con el texto libre de `municipio` */
  municipio_ine: string | null
  es_principal: boolean | null
}

export interface Entidad {
  id: string
  nombre: string
  codigo: string | null
  familia: string | null
  prioritat: number | null
  estat: string | null
  gestio: string | null
  /** Modalitat d'aprofitament: Donació · Transformació · Venda · Maquila · Altres */
  modalitat: string | null
  comentarios: string | null
  area_geografica: string | null
  poblacion: string | null
  /** Lugar que no es un municipio (Mercabarna…); la población es siempre un municipio */
  ubicacio: string | null
  direccion: string | null
  codigo_postal: string | null
  horario: string | null
  nif: string | null
  telefono: string | null
  telefono2: string | null
  telefono3: string | null
  email: string | null
  email2: string | null
  contacto: string | null
  contacto2: string | null
  calendari_repartiment: string | null
  /** Derivado del texto libre del Excel; null cuando no es concluyente */
  productes_frescos: boolean | null
  productes_frescos_txt: string | null
  transport_plataforma: boolean | null
  transport_plataforma_txt: string | null
  descarrega_toro: boolean | null
  descarrega_toro_txt: string | null
  data_alta: string | null
  opt_in: boolean | null
  /** Usuario de prueba: solo estos reciben WhatsApp/email (fuente de verdad, §8) */
  es_test: boolean
  /** La ficha opera (Mercat, priorización, interés). Activar exige NIF y razón social (1A) */
  activo: boolean
  /** La organización de la que esta ficha es el papel de receptora (§1bis, brecha 2) */
  organizacion_id: string | null
  created_at: string
}

export type EstadoExcedente =
  /**
   * La oferta a medio rellenar, guardada en el servidor (fase C del punto 3, 20270530100000):
   * solo la ven su productor y el equipo, no circula y no tiene `E-…` ni texto hasta publicarla.
   */
  | 'esborrany'
  /** ⚠️ No es el esborrany: es la oferta convertida en espigolada mientras se cosecha. */
  | 'borrador'
  /** Espera a que el equipo la valide antes de salir al Mercat (05-10-2026). */
  | 'pendent_validacio'
  | 'publicada'
  | 'parcial'
  | 'bloqueada'
  | 'cerrada'
  | 'no_colocada'
  | 'cancelada'

export type Modalitat = 'donacio' | 'venda' | 'maquila'

/** Envases con retorno (fase 3 del feedback Dani & Sebas, 30-11-2026, `20270623100000`). */
export type EnvasosPropietari = 'ofertant' | 'fundacio'
export type EstatEnvasos = 'pendent' | 'parcial' | 'retornat' | 'sense_recompte'

/** Un movimiento de retorno (`envasos_retorns`), tal como lo da `envasos_seguiment`. */
export interface EnvasosRetorn {
  id: string
  quantitat: number
  data: string
  nota: string | null
  /** Nombre de quien lo registró. */
  registrat_per: string | null
  created_at: string
  anulat_at: string | null
  motiu_anulacio: string | null
}

/** Una fila de `envasos_seguiment(p_filtres, p_limit, p_offset)`. */
export interface EnvasosSeguimentFila {
  canalizacion_id: string
  excedente_id: string
  id_excedente: string | null
  producto: string | null
  data_recollida: string | null
  propietari: EnvasosPropietari | null
  ofertant_id: string | null
  ofertant_nom: string | null
  entitat_id: string | null
  entitat_nom: string | null
  lliurats: number | null
  retornats: number
  pendents: number | null
  envasos_retorn_previst: string | null
  envasos_observacions: string | null
  estat: EstatEnvasos
  endarrerit: boolean
  retorns: EnvasosRetorn[]
}

/**
 * Entrades i sortides analizable (fase 5 del feedback Dani & Sebas, 30-11-2026, `20270625100000`):
 * `sortides_llistat`, `sortides_resum` y `sortides_facetes` sobre la interna `sortides_files`.
 * Un `null` dentro de una lista de filtro selecciona las filas sin valor.
 */
export type SortidesDimensio = 'ofertant' | 'receptor' | 'producte' | 'familia' | 'zona' | 'modalitat'
  | 'tipus_operacio' | 'estat' | 'causa' | 'responsable' | 'projecte'
export type SortidesFalla = SortidesDimensio | 'periode' | 'cerca'
export type SortidesModalitat = ModalitatSortida
export type SortidesTipusOperacio = TipusOperacio
export type SortidesEstat = EstatSortida

export interface SortidesFiltres {
  desde?: string | null
  hasta?: string | null
  cerca?: string | null
  ofertant?: (string | null)[]
  receptor?: (string | null)[]
  responsable?: (string | null)[]
  projecte?: (string | null)[]
  producte?: (string | null)[]
  familia?: (string | null)[]
  zona?: (string | null)[]
  causa?: (string | null)[]
  modalitat?: SortidesModalitat[]
  tipus_operacio?: SortidesTipusOperacio[]
  estat?: SortidesEstat[]
}

export type SortidesOrdre = 'data_desc' | 'data_asc' | 'kg_desc' | 'ofertant' | 'receptor' | 'producte'
export type SortidesPer = 'mes' | 'trimestre' | 'any' | 'modalitat' | 'tipus_operacio' | 'producte' | 'familia'
  | 'causa' | 'comarca' | 'entitat' | 'ofertant' | 'responsable' | 'projecte' | 'estat'

/** Una fila de `sortides_llistat` (todas las columnas de `sortides_files` salvo `falla`). */
export interface SortidaFila {
  canalizacion_id: string
  excedente_id: string | null
  id_excedente: string | null
  espigolada_id: string | null
  created_at: string
  data_sortida: string
  productor_id: string | null
  productor_nom: string | null
  productor_org: string | null
  entidad_id: string | null
  entidad_nom: string | null
  entidad_org: string | null
  producto: string | null
  variedad: string | null
  kg_sortida: number | null
  kg_recollits: number | null
  modalitat: SortidesModalitat
  estat: SortidesEstat
  causa_codigo: string | null
  causa_nom: string | null
  subcausa_codigo: string | null
  subcausa_nom: string | null
  municipi: string | null
  municipi_ine: string | null
  zona: string | null
  familia: string | null
  caixes_entregades: number | null
  caixes_retornades: number | null
  envasos_propietari: EnvasosPropietari | null
  retorn_envasos: string | null
  /** Precio por kg de siempre (en venta, el acordado). */
  preu_kg: number | null
  valor: number | null
  /** €/kg de la canalización (precio del mes del albarán, D2) y kg recogidos × ese precio. */
  coste_kg: number | null
  valor_cost: number | null
  albara_ent: AlbaraSortida | null
  albara_rec: AlbaraSortida | null
  tipus_operacio: SortidesTipusOperacio
  registre_posteriori: boolean
  responsable_id: string | null
  responsable_nom: string | null
  projecte_id: string | null
  projecte_codi: string | null
  projecte_nom: string | null
}

export interface SortidesXifresBase { sortides: number; kg_sortida: number; kg_recollits: number }

export interface SortidesTotals extends SortidesXifresBase {
  kg: number
  valor: number
  valor_cost: number
  ofertants: number
  receptors: number
  ofertes: number
  espigolades: number
  caixes_entregades: number
  caixes_retornades: number
}

export interface SortidesLlistat { total: number; totals: SortidesTotals; files: SortidaFila[] }

export interface SortidesXifres extends SortidesTotals {
  per_modalitat: Record<SortidesModalitat, SortidesXifresBase>
  per_tipus_operacio: Record<SortidesTipusOperacio, SortidesXifresBase>
}

export interface SortidesResum {
  per: SortidesPer
  total: SortidesXifres
  grups: (SortidesXifres & { clau: string | null; etiqueta: string | null })[]
}

export interface SortidesFacetaOpcio { valor: string | null; etiqueta: string | null; n: number; kg: number; seleccionat: boolean }
export type SortidesFacetes = Record<SortidesDimensio, SortidesFacetaOpcio[]>

/** Espigolades (fase 4 del feedback Dani & Sebas, 30-11-2026, `20270624100000`). */
export interface ProjecteSubvencio {
  id: string
  codi: string
  nom: string
  actiu: boolean
  created_at: string
  creat_per: string | null
  actualitzat_at: string | null
  actualitzat_per: string | null
}

/** Los datos de una espigolada (`espigolada_dades`, 1:1 con la oferta). */
export interface EspigoladaDades {
  excedente_id: string
  projecte_id: string | null
  entitat_social_id: string | null
  participants_totals: number | null
  participants_nous: number | null
  participants_homes: number | null
  participants_dones: number | null
  observacions: string | null
  actualitzat_at: string
}

export type EstatSortidaEspigolada = 'pendent' | 'programada' | 'registrada' | 'entregada' | 'confirmada' | 'conciliada' | 'anulada'

export interface AlbaraRef { id: string; tipo: string; numero: string | null; estado: string }

/** Una salida (canalización) de una espigolada, en `espigolades_llistat`. */
export interface EspigoladaSortida {
  canalizacion_id: string
  entitat_id: string | null
  entitat_nom: string | null
  data: string
  kg: number | null
  kg_recollits: number | null
  modalitat: Modalitat
  estat: EstatSortidaEspigolada
  albara_ent: AlbaraRef | null
  albara_rec: AlbaraRef | null
}

/** Una fila de `espigolades_llistat(p_filtres, p_limit, p_offset)`. */
export interface EspigoladaFila {
  excedente_id: string
  id_excedente: string | null
  estado: EstadoExcedente
  origen: string
  data: string
  productor_id: string
  productor_nom: string | null
  producto: string
  variedad: string | null
  municipi_ine: string | null
  municipi: string | null
  comarca: string | null
  kg_total: number | null
  kg_canalitzats: number
  kg_conciliats: number
  projecte_id: string | null
  projecte_codi: string | null
  projecte_nom: string | null
  projecte_actiu: boolean | null
  entitat_social_id: string | null
  entitat_social_nom: string | null
  participants_totals: number | null
  participants_nous: number | null
  participants_homes: number | null
  participants_dones: number | null
  observacions: string | null
  dades_actualitzades_at: string | null
  responsable_id: string | null
  responsable_nom: string | null
  /** Registro de una jornada del modelo heredado (deuda 192). */
  jornada_heretada: { id: string; fecha: string; estado: 'oberta' | 'tancada'; num_voluntarios: number | null } | null
  sortides: EspigoladaSortida[]
}

export interface EspigoladesTotals {
  espigolades: number
  kg_total: number
  kg_canalitzats: number
  kg_conciliats: number
  participants_totals: number
  participants_nous: number
  participants_homes: number
  participants_dones: number
  sense_participants: number
}

export interface EspigoladesFiltres {
  desde?: string
  hasta?: string
  projecte?: string[]
  responsable?: string[]
  productor?: string[]
  comarca?: string[]
  estat?: EstadoExcedente[]
  cerca?: string
  sense_participants?: boolean
}

export interface Excedente {
  id: string
  /** Formato E-AAMMDD-XXX-YYY-N */
  id_excedente: string | null
  productor_id: string | null
  ubicacion_id: string | null
  familia: string | null
  producto: string | null
  variedad: string | null
  kg_total: number | null
  num_caixes: number | null
  tipo_caixa: string | null
  retorn_envasos: string | null
  modalitat: Modalitat | null
  causa: string | null
  causa_codigo: string | null
  /** Fase B del punto 3 (20270529100000): la subcausa; nula en lo antiguo y en lo de WhatsApp. */
  subcausa_codigo?: string | null
  disponible_desde: string | null
  disponible_hasta: string | null
  horari_recollida: string | null
  responsable: string | null
  observacions: string | null
  valor_eur: number | null
  /** Preu mínim (€/kg) que fixa el productor; només venda/maquila */
  preu_minim: number | null
  texto_oferta: string | null
  estado: EstadoExcedente
  motivo_no_colocada: string | null
  created_at: string  // --- fase 3 ---
  /** `registre` = operación registrada a posteriori (3.7, 20270619100000). */
  origen: 'intake' | 'panel' | 'asistido' | 'espigolament' | 'registre'
  espigolada_id: string | null
  /** Previsión para el futuro módulo de espigolament: evita duplicar kilos */
  ref_externa: string | null
  /**
   * La oferta declara producto SIN COSECHAR: hay que ir a recogerlo (F3).
   * Es lo que la hace convertible en espigolada, y lo que la mete en la cola
   * `espigolades_per_convertir` del equipo.
   */
  producte_al_camp: boolean
  /** Se eligió «Espigolada» en el alta (20270614100000): lo pide quien la dio de alta. */
  espigolada_demanada?: boolean
  /**
   * Tipus d'operació (columna generada, 20270617100000): `espigolada` si se pidió espigolada o
   * viene de una jornada heredada (`espigolada_id`); si no, `excedent` (ya cosechado). La
   * espigolada es una oferta de DONACIÓN normal: no crea jornada.
   */
  tipus_operacio?: TipusOperacio
  /** Oferta multiproducto: su cabecera (`disponibilitats`, fase 6, 20270620100000). */
  disponibilitat_id?: string | null
  /** Derivados por el trigger `excedentes_ubica` (20270331100000). El receptor ve la comarca. */
  municipi_ine: string | null
  comarca: string | null
  /** 20270401100000: cómo se entrega y si la lleva la productora (null = no se preguntó). */
  format_entrega: 'caixes' | 'palet' | 'envasos_propis' | 'altres' | null
  transport_propi: boolean | null
  /** Rutas en el bucket `fotos-ofertes` (20270404100000), como mucho 3; la primera es la principal. */
  fotos: string[]
  /** Sin fotos propias, enseñar la del producto del catálogo (20270405100100). */
  foto_producte: boolean
  /** Coste por kilo que declara el productor; null = el de referencia del producto. */
  coste_kg: number | null
  /**
   * Las modalidades en que se ofrece, en orden canónico (05-10-2026). `modalitat` es la
   * primera. La de cada entrega la fija la aprobación (`canalizaciones.valorizacion`).
   * Opcional: una consulta con columnas explícitas puede no pedirla.
   */
  modalitats?: Modalitat[] | null
  /** La franja de recogida, «HH:MM:SS» (05-10-2026). */
  hora_recollida_inici?: string | null
  hora_recollida_fi?: string | null
  validada_at?: string | null
  /** Cuándo pasó a `cerrada` (todos los kilos con destino). Fase 1, revisión del 08-10-2026. */
  tancada_at?: string | null
  /** Cuándo el job de vencidas pidió al productor el destino de lo que quedaba. */
  desti_reclamat_at?: string | null
  /** 17-11-2026: qué envases devolver y cuántos (solo con retorno «Sí»). */
  retorn_envasos_detall?: string | null
  retorn_envasos_quantitat?: number | null
  /** De quién son los envases con retorno (30-11-2026, `20270623100000`; lo sugiere un trigger). */
  envasos_propietari?: EnvasosPropietari | null
  /** Miembro del equipo responsable (30-11-2026, `20270624100000`; lo rellena un trigger). */
  responsable_id?: string | null
  /** Hectáreas aproximadas, con el producto en el campo (19-11-2026, opcional). */
  hectarees?: number | string | null
  /** 17-11-2026: los días de recogida (1 = dilluns … 7 = diumenge). */
  dies_recollida?: number[] | null
  /** 17-11-2026: el enlace de Maps PROPIO de la oferta (manda sobre el del lugar). */
  gmaps_url?: string | null
  /** Fase C del punto 3: el formulario tal cual, solo mientras es `esborrany`. */
  dades_esborrany?: Record<string, unknown> | null
}

export interface Canalizacion {
  id: string
  /** Solicitud multiproducto de la que sale (fase 6, 20270620100100). */
  sollicitud_id?: string | null
  excedente_id: string | null
  entidad_id: string | null
  kg_confirmados: number | null
  kg_reales: number | null
  /** Envases recogidos (nace de las «Caixes» de la asignación; 30-11-2026). */
  caixes_entregades: number | null
  /** Suma de los retornos no anulados (`envasos_retorns`, por trigger). */
  caixes_retornades: number | null
  envasos_retorn_previst?: string | null
  envasos_observacions?: string | null
  data_hora_recollida: string | null
  albaran_aprofitat: string | null
  albaran_entrada: string | null
  firmado_entidad: boolean | null
  firmado_productor: boolean | null
  comentarios: string | null
  estado: string | null
  created_at: string  // --- fase 3: valorización, lote y conciliación ---
  valorizacion: 'donacio' | 'venda' | 'maquila' | null
  /** Coste por kilo del ejercicio, copiado al crear y congelado al conciliar. Null bloquea el cierre */
  coste_kg: number | null
  nota_lote: string | null
  codigo_lote: string | null
  /** Los únicos kilos que cuentan para indicadores y certificados (D13) */
  kg_conciliados: number | null
  conciliada_at: string | null
  conciliada_por: string | null
  motivo_conciliacion: string | null
  conciliacion_retroactiva: boolean
  /**
   * Punto 3, fase D2 (20270601100000): de dónde sale `coste_kg`. Los escribe solo la base
   * (trigger `canalizaciones_protegeix_preu`); opcionales porque un `select` explícito puede no
   * pedirlos. `preu_provisional` = el mes del albarán aún no estaba validado: el valor es el
   * último publicado y se ajustará solo al validarlo.
   */
  preu_font?: 'declarat' | 'gencat' | 'mercabarna' | 'manual' | 'fixat' | 'historic' | null
  preu_mes_albara?: string | null
  preu_mes_font?: string | null
  preu_font_dies?: number | null
  preu_provisional?: boolean
  /** El certificado emitido que congeló el valor (número); null = aún se puede ajustar. */
  preu_certificat?: string | null
  preu_certificat_at?: string | null
  /** Anulación de la asignación (20270606100100): solo por anular_assignacio / anular_albaran. */
  anulada_at?: string | null
  anulada_per?: string | null
  motiu_anulacio?: string | null
  /** Venta: precio acordado (EUR/kg) y aceptación del ofertante (20270607100000). */
  preu_acordat_kg?: number | null
  preu_acceptat_at?: string | null
  preu_acceptat_per?: string | null
  /** Quién registró la recogida: la entidad (nivel 2) o el equipo (nivel 1). 20270610100100. */
  recollida_origen?: 'entitat_receptora' | 'equip' | null
}

export interface OfertaRespuesta {
  id: string
  /** Solicitud multiproducto (una entidad, una fecha; fase 6, 20270620100100). */
  sollicitud_id?: string | null
  excedente_id: string
  entidad_id: string | null
  /** E.164 sin '+'; casa la respuesta entrante con la fila pendiente */
  telefono: string | null
  /** `manual`: el equipo la copió y la pegó a mano (20270430100100) */
  canal: 'whatsapp' | 'email' | 'panel' | 'asistido' | 'manual'
  /** Respuesta de la ENTIDAD */
  estado: 'pendent' | 'acceptada' | 'rebutjada'
  kg_solicitados: number | null
  caixes_solicitades: number | null
  preu_ofert: number | null
  /** La modalidad que pide quien muestra interés; la confirma el equipo (05-10-2026). */
  modalitat?: Modalitat | null
  /** Los kg que aprobó el equipo; `kg_solicitados` se queda con lo pedido (05-10-2026). */
  kg_aprovats?: number | null
  /** Cuándo quiere recoger quien muestra interés (rebanada 3). */
  recollida_at?: string | null
  /** Decisión del SUPERADMIN (aprueba y convierte en canalización) */
  /** `proposada`: el equipo propuso cambios y espera a la entidad (20270610100000). */
  aprovacio: 'pendent' | 'aprovada' | 'rebutjada' | 'proposada'
  aprovat_at: string | null
  motiu_aprovacio: string | null
  canalizacion_id: string | null
  /** Propuesta de cambios del equipo (20270610100000): valores efectivos; los pedidos, en `proposta_original`. */
  proposta_kg?: number | null
  proposta_modalitat?: Modalitat | null
  proposta_recollida_at?: string | null
  proposta_motiu?: string | null
  proposta_at?: string | null
  proposta_per?: string | null
  proposta_original?: {
    kg_solicitados: number | null
    modalitat: Modalitat | null
    recollida_at: string | null
    preu_ofert: number | null
  } | null
  proposta_resposta?: 'acceptada' | 'rebutjada' | null
  proposta_resposta_at?: string | null
  proposta_resposta_motiu?: string | null
  proposta_resposta_per?: string | null
  /** Quién aprobó o asignó (20270607100000). */
  aprovat_per?: string | null
  /** true = asignación directa de nivel 1 (`assignar_directe`), sin pasar por Aprovacions. */
  assignacio_directa?: boolean
  /** Estado del diálogo de aceptación por WhatsApp */
  dialeg_pas: string | null
  dialeg_dades: Record<string, unknown>
  mensaje_respuesta: string | null
  enviado_at: string
  respondido_at: string | null
  created_at: string
}

export interface IntakeSession {
  id: string
  telefono: string | null
  productor_id: string | null
  paso_actual: string | null
  datos_parciales: Record<string, unknown>
  excedente_id: string | null
  updated_at: string
}

/**
 * Vincula una cuenta con su ficha de organización (§4bis). `aprovacio` es un eje
 * SEPARADO de `activo` a propósito: `activo=false` tendría que significar a la vez
 * «todavía no validada» (registro público, sale en la cola de aprobaciones) y
 * «desactivada por el equipo» (no debe reaparecer nunca).
 */
export interface Membresia {
  id: string
  user_id: string
  tipo: 'productor' | 'entidad'
  /** Exactamente una de las dos, coherente con `tipo` */
  productor_id: string | null
  entidad_id: string | null
  rol_org: 'titular' | 'operador'
  activo: boolean
  /** Decisión del equipo sobre el alta: solo la mueven las RPC aprovar/rebutjar_registre */
  aprovacio: 'pendent' | 'aprovada' | 'rebutjada'
  aprovat_at: string | null
  aprovat_per: string | null
  motiu_aprovacio: string | null
  created_at: string
}

export interface Producto {
  nombre: string
  familia: string | null
  eur_kg: number | null
  /** Rutas en el bucket `fotos-productes` (20270405100000): grande 1000×750 y miniatura 240×240. */
  foto: string | null
  foto_mini: string | null
  foto_credit: Record<string, string | null> | null
}

export interface Causa {
  codigo: string
  nombre: string | null
}

export interface FactorConversion {
  producto: string
  kg_por_unidad: number | null
}

// --- Sistema documental (fase 1, migraciones 20260928*) ---

export type DocumentoTipo =
  | 'REC' | 'ENT' | 'OPE'
  | 'R-REC' | 'R-ENT' | 'R-OPE'
  | 'CONV' | 'RES' | 'CD' | 'CT' | 'CR' | 'PLA' | 'PROVA'

export type DocumentoObjetoTipo =
  | 'albaran' | 'convenio' | 'cierre_donante' | 'cierre_periodo' | 'cierre_receptor'
  | 'espigolada' | 'plan' | 'prova'

export type DocumentoEstado = 'pendiente_fichero' | 'emitido' | 'error'

export interface Documento {
  id: string
  tipo: DocumentoTipo
  subtipo: 'emes' | 'conciliat' | 'firmat' | 'contrafirmat' | 'provisional' | 'definitiu' | 'signat' | null
  objeto_tipo: DocumentoObjetoTipo
  objeto_id: string
  numero_completo: string
  version: number
  serie: string
  ejercicio: number
  /** El modo vive en el dato: decide serie P-*, marca de agua y destinatarios */
  modo: 'real' | 'prueba'
  idioma: 'ca' | 'es'
  plantilla_id: string | null
  /** Snapshot congelado de lo que dice el documento; el PDF se regenera desde aquí */
  datos: Record<string, unknown>
  /** Huella del snapshot. Es la que se IMPRIME como código de verificación */
  sha256_datos: string
  /** Ruta dentro del bucket `documentos`, fijada por ruta_documento() al insertar */
  ruta: string | null
  /** Huella de los bytes del PDF; verifica la descarga */
  sha256_fichero: string | null
  bytes: number | null
  paginas: number | null
  estado: DocumentoEstado
  /** Generaciones que fallaron Y lo reportaron (lo sube `marcar_documento_error`) */
  intentos: number
  /**
   * Veces que el job de reintento lo ha encolado, conteste el generador o no.
   * ⚠️ `estado === 'error' && intentos === 0` es la firma de «nadie contestó»: la función
   * murió sin reportar, típicamente cortada por el límite de CPU del runtime. Es la única
   * forma de distinguir ese caso de un error normal, y no hace falta ningún marcador.
   */
  reencolados: number
  ultimo_error: string | null
  envio: Record<string, unknown> | null
  vigente: boolean
  sustituido_por: string | null
  emitido_por: string | null
  emitido_at: string
  fichero_at: string | null
}

/**
 * ⚠️ Este tipo se quedó en la versión de `20260928100200` y describía mal la tabla desde
 * que `20270307100000` la generalizó: entonces dejó de ser «los envíos de un documento»
 * para ser **el rastro de TODOS los correos** (accesos, recuperaciones, ofertas, el código
 * de firma), con `documento_id` nullable. Corregido el 14-09-2026 al estrenar la pantalla
 * que la lee (deuda §12.25).
 *
 * ⚠️ **No guarda el asunto, y es deliberado**: el correo del código de firma lleva las seis
 * cifras en el propio `subject`, y esta tabla la lee todo el equipo (§12.25).
 */
export interface DocumentoEnvio {
  id: string
  /** Nullable desde 20270307100000: la mayoría de los correos no llevan documento. */
  documento_id: string | null
  /** El objeto del dominio al que se refiere, polimórfico y sin FK. */
  objeto_tipo: string | null
  objeto_id: string | null
  /**
   * Para qué se mandó: `oferta`, `oferta_confirmacio`, `missatge`, `acces`, `recuperacio`,
   * `document`, `codi_firma`… Es texto libre, cada Edge Function pone el suyo, así que la
   * pantalla enseña en crudo el que no conozca en vez de inventarle una traducción.
   */
  proposito: string
  /** Qué Edge Function lo mandó: por dónde empezar a mirar cuando algo no sale. */
  funcion: string | null
  destinatario: string
  canal: 'email'
  /** `simulat` = `RESEND_ENVIO_REAL` apagado: no salió, y no es un fallo (§10). */
  estado: 'pendent' | 'enviat' | 'simulat' | 'error'
  proveedor_id: string | null
  error: string | null
  enviado_at: string | null
  created_at: string
}

export interface SerieDocumental {
  serie: string
  ejercicio: number
  ultimo: number
  /** Relleno con ceros: REC-2026-00042 son 5, RES-2026-0012 son 4 */
  digitos: number
}

export interface BloquePlantilla {
  tipo: 'h1' | 'h2' | 'h3' | 'p' | 'lista' | 'salt'
  /** En `lista`, una entrada por elemento. En `salt`, nada */
  text?: string | string[]
}

export interface PlantillaDocumento {
  id: string
  tipo: DocumentoTipo
  idioma: 'ca' | 'es'
  version: number
  titulo: string
  /** Bloques {tipo, text} con {{marcadores}}: la forma que consume _shared/pdf/plantilla.ts */
  cuerpo: BloquePlantilla[]
  /** Contrato declarado: qué claves espera el texto. Sirve para negarse a emitir con huecos */
  marcadores: string[]
  /**
   * Los tres modelos de convenio comparten el tipo `CONV`, y el índice único
   * `(tipo, idioma) where vigente` solo dejaba uno: la variante es lo que los separa.
   */
  variante: ConvenioTipo | null
  vigente: boolean
  valida_desde: string
  created_by: string | null
  created_at: string
}

/**
 * ⚠️ `token_hash` y `codigo_hash` NO están aquí a propósito: quedan fuera del GRANT de
 * SELECT (20260928100300), así que un `select('*')` responde 42501. Pide columnas.
 */
export interface EnlaceToken {
  id: string
  proposito: 'firma_convenio' | 'confirmacion_albaran' | 'subida_factura' | 'consentiment_rgpd' | 'firma_document'
  objeto_tipo: 'albaran' | 'convenio' | 'cierre_donante' | 'organizacion' | 'documento'
  objeto_id: string
  destinatario_email: string | null
  destinatario_nombre: string | null
  /** `panel` desde 20270318100000: lo acuña el propio titular con su sesión, y caduca en 1 h. */
  canal: 'email' | 'asistido' | 'panel'
  /**
   * De qué parte del albarán es este enlace (20270304100200). **Nulo en los anteriores, y
   * no se rellenan**: en REC y ENT la parte se deduce del tipo, y un dato inventado en una
   * tabla de evidencia vale menos que un hueco (§4).
   */
  rol_parte: 'entrega' | 'recibe' | null
  codigo_caduca_at: string | null
  caduca_at: string
  abierto_at: string | null
  usado_at: string | null
  /** Estado escrito. La caducidad por reloj la calcula resolver_enlace() como estado_efectivo */
  estado: 'activo' | 'usado' | 'caducado' | 'revocado'
  recordatorios: number
  ultimo_recordatorio_at: string | null
  creado_por: string | null
  created_at: string
}

/** Lo que devuelve resolver_enlace() (solo service_role, desde una Edge Function) */
export interface EnlaceResuelto extends Omit<EnlaceToken, 'creado_por'> {
  tiene_codigo: boolean
  estado_efectivo: 'activo' | 'usado' | 'caducado' | 'revocado'
}

/** ⚠️ Sin `documento_identidad`: fuera del GRANT de SELECT (solo lo lee el renderizador) */
export interface Evidencia {
  id: string
  enlace_id: string
  tipo: 'apertura' | 'firma' | 'confirmacion' | 'subida' | 'codigo'
  nombre: string | null
  cargo: string | null
  declaracion_representacion: boolean
  trazo_firma_ruta: string | null
  ip: string | null
  user_agent: string | null
  /** Huella del texto aceptado: es lo que convierte un «firmó» en un «firmó ESTO» */
  sha256_texto: string | null
  payload: Record<string, unknown> | null
  asistido_por: string | null
  created_at: string
}

/** Fila única (id = 1). ⚠️ Sin `apoderada_dni`: se escribe pero no se lee */
export interface ParametrosDocumentales {
  id: 1
  razon_social: string | null
  cif: string | null
  domicilio: string | null
  codigo_postal: string | null
  poblacion: string | null
  inscripcion: string | null
  apoderada_nombre: string | null
  apoderada_cargo: string | null
  /** Ruta dentro del bucket privado `activos`, no una URL */
  firma_ruta: string | null
  sello_ruta: string | null
  email_equipo: string | null
  caducidad_enlace_dias: number
  caducidad_confirmacion_dias: number
  tolerancia_conciliacion_pct: number
  plazo_conciliar_sin_confirmacion_dias: number
  fecha_corte_convenios: string | null
  /** 'MM-DD': el año lo pone el ejercicio que se cierra */
  cierre_apertura: string
  cierre_provisional: string
  /** true mientras los datos sembrados no sean los reales de la Fundación */
  datos_provisionales: boolean
  actualizado_at: string
  actualizado_por: string | null
}

export interface Municipio {
  /** Código INE de 5 dígitos. Texto, no número: los de Barcelona empiezan por 0 */
  codi_ine: string
  /** Nombre oficial con artículo pospuesto: «Ametlla del Vallès, l'» */
  nom: string
  comarca: string
  provincia: 'Barcelona' | 'Girona' | 'Lleida' | 'Tarragona'
}

// --- Albaranes y espigoladas (fase 3, migraciones 20261012*) ---

export type TipoAlbaran = 'REC' | 'ENT' | 'OPE'
export type EstadoAlbaran =
  | 'borrador' | 'emitido' | 'entregado' | 'confirmado' | 'conciliado' | 'anulado' | 'rectificado'

export interface Albaran {
  id: string
  tipo: TipoAlbaran
  serie: string | null
  ejercicio: number | null
  numero: number | null
  /** Se pide al EMITIR, nunca en borrador: un borrador descartado no deja hueco en la serie */
  numero_completo: string | null
  excedente_id: string | null
  espigolada_id: string | null
  canalizacion_id: string | null
  estado: EstadoAlbaran
  /** Quién entrega y quién recibe, congelado al emitir: si la ficha cambia, el albarán no */
  partes: Record<string, unknown> | null
  recogida: Record<string, unknown> | null
  retorn_envasos: string | null
  observaciones: string | null
  incidencias: Record<string, unknown>[] | null
  rechazo: 'cap' | 'parcial' | 'total'
  motivo_rechazo: string | null
  idioma: 'ca' | 'es'
  emitido_at: string | null
  emitido_por: string | null
  entregado_at: string | null
  confirmado_at: string | null
  conciliado_at: string | null
  conciliado_por: string | null
  motivo_conciliacion: string | null
  destino_final: string | null
  anulado_at: string | null
  motivo_anulacion: string | null
  rectifica_a: string | null
  rectificado_por: string | null
  created_at: string
}

export interface AlbaranLinea {
  id: string
  albaran_id: string
  orden: number
  producto: string | null
  variedad: string | null
  familia: string | null
  causa: string | null
  num_cajas: number | null
  tipo_caja: string | null
  kg_bruto: number | null
  /** Tara TOTAL de la línea, no por caja */
  tara_kg: number | null
  kg_neto: number | null
  kg_previstos: number | null
  kg_entregados: number | null
  kg_confirmados: number | null
  /** Los oficiales: solo estos cuentan para indicadores y certificados */
  kg_validados: number | null
  lote_origen: string | null
  created_at: string
  // Sin importes, a propósito: en un albarán no hay dinero.
}

export interface Espigolada {
  id: string
  productor_id: string
  ubicacion_id: string | null
  fecha: string
  num_voluntarios: number | null
  notas: string | null
  ref_externa: string | null
  /** Oferta «producte al camp» de la que nació esta jornada, si nació de una (F3) */
  oferta_origen_id: string | null
  estado: 'oberta' | 'tancada'
  creada_por: string | null
  created_at: string
}

export interface TipoCaja {
  codigo: string
  nombre: string
  tara_kg: number
  retornable: boolean
  activo: boolean
  /** true mientras la Fundación no dé la lista real de taras */
  provisional: boolean
  orden: number
}

/** El coste de REFERENCIA de un producto: uno, sin ejercicio (20270405100200). */
export interface CosteProducto {
  producto: string
  coste_kg: number
  motivo: string
  fijado_por: string | null
  updated_at: string
}

/** El vocabulario lo fija el CHECK de la tabla (20270329100000), no este tipo. */
export type DocumentExternObjecte =
  | 'albaran' | 'cierre_donante' | 'convenio'
  /** Documentos propios de una venta o maquila, sin albarán de Redestina (fase 3, 20270608100400) */
  | 'canalizacion'
  /** Archivo de la organización: cuelga de la FICHA, no de una operación */
  | 'productor' | 'entidad'
  /** Evidencias del expediente de prevención (fase 11) */
  | 'expedient'

export type DocumentExternTipus =
  | 'albaran_productor' | 'factura' | 'foto_incidencia'
  /** El convenio firmado EN PAPEL, escaneado: es lo que lo acredita (20270329100300) */
  | 'conveni_signat'
  /** Certificado fiscal de un ejercicio anterior a Redestina */
  | 'certificat_previ'
  /** Plan de prevención hecho fuera de la plataforma */
  | 'pla_previ'
  /** Evidencia de una visita, una acción o un seguimiento del Pla de Prevenció (fase 11) */
  | 'evidencia'
  | 'altre'

export interface DocumentoExterno {
  id: string
  objeto_tipo: DocumentExternObjecte
  objeto_id: string
  tipo: DocumentExternTipus
  numero: string | null
  fecha: string | null
  ruta: string
  sha256: string | null
  mime: string | null
  bytes: number | null
  origen: 'panel' | 'enlace' | 'whatsapp'
  subido_por: string | null
  created_at: string
}

// --- Cierre anual y certificados (fase 4, migraciones 20261109*) ---

export interface CierreEjercicio {
  id: string
  ejercicio: number
  /** Vive en el dato: decide serie P-*, marca de agua y destinatarios. Varios ensayos por año, un solo cierre real */
  modo: 'prueba' | 'real'
  estado: 'obert' | 'provisional' | 'tancat' | 'declarat'
  abierto_at: string
  calculado_at: string | null
  provisional_at: string | null
  cerrado_at: string | null
  declarado_at: string | null
  creado_por: string | null
  notas: string | null
  created_at: string
}

export type EstatCierreDonante =
  | 'calculat' | 'resum_enviat' | 'factura_pendent' | 'factura_rebuda'
  | 'coincident' | 'discrepancia' | 'certificat_emes' | 'enviat' | 'declarat'

/** Con algún `bloqueja` en true, el certificado no se puede emitir */
export interface BloqueigCierre {
  codigo: string
  detall: string
  bloqueja: boolean
  /** Solo `preus_provisionals` (D2): los productos y meses (`aaaa-mm`) que faltan por validar. */
  mesos?: { producto: string; mes: string; n: number; sense_preu: number }[]
}

export interface CierreDonante {
  id: string
  cierre_id: string
  productor_id: string
  /**
   * `donacio` = certificado de donación (con importes y factura) · `transaccio` = de
   * transacción, retirado el 05-11-2026: no se calculan filas nuevas, las emitidas se conservan.
   */
  tipo: 'donacio' | 'transaccio'
  datos_fiscales: Record<string, string | null> | null
  kg_total: number
  valor_total: number
  estado: EstatCierreDonante
  bloqueos: BloqueigCierre[]
  resumen_numero: string | null
  certificado_numero: string | null
  certificado_at: string | null
  factura_numero: string | null
  factura_fecha: string | null
  factura_importe: number | null
  factura_doc_externo_id: string | null
  /** D4: solo el super_admin, y con motivo registrado */
  excepcion_sin_factura: boolean
  excepcion_motivo: string | null
  excepcion_por: string | null
  recordatorios: number
  ultimo_recordatorio_at: string | null
  requiere_llamada: boolean
  rectificaciones: number
  calculado_at: string | null
  enviado_at: string | null
  declarado_at: string | null
  created_at: string
  /** La fecha que imprime el certificado anual (por defecto, 31-12 del ejercicio; 20270509100200). */
  data_expedicio: string | null
  /** Con la segunda página del detalle por producto. */
  annex: boolean
}

export interface CierreDonanteLinea {
  id: string
  cierre_donante_id: string
  canalizacion_id: string
  albaran_rec_id: string | null
  producto: string | null
  mes: number | null
  kg_neto: number
  coste_kg: number | null
  valor: number
  entidad_id: string | null
  /** Conciliada a mano para el ensayo: `cierre_base()` la excluye en modo real */
  retroactiva: boolean
  created_at: string
}

// --- Certificado de donación a demanda (CDP, migraciones 20270303*) ---
//
// Tabla hermana de `cierres_donante`: el mismo acumulado, pero de una VENTANA de fechas
// dentro de un ejercicio en vez del año natural. No cuelga de ningún `cierres_ejercicio`
// —un certificado a demanda no abre cierre, menos aún el real— y por eso lleva su propio
// `modo`.

export type EstatCierrePeriodo =
  | 'calculat' | 'factura_rebuda' | 'coincident' | 'discrepancia'
  | 'certificat_emes' | 'enviat' | 'substituit'

export interface CierrePeriodo {
  id: string
  productor_id: string
  /** Ventana certificada, cerrada por los dos lados y dentro de un solo año natural */
  periodo_desde: string
  periodo_hasta: string
  ejercicio: number
  /** `prueba` → serie P-CDP, marca de agua y destinatario forzado */
  modo: 'prueba' | 'real'
  datos_fiscales: Record<string, string | null> | null
  kg_total: number
  valor_total: number
  estado: EstatCierrePeriodo
  /** Además de los del anual: `periode_parteix_excedent` y `periode_encavalcat` */
  bloqueos: BloqueigCierre[]
  /** Serie propia `CDP-2026-0001`, nunca la del cierre anual */
  certificado_numero: string | null
  certificado_at: string | null
  rectificaciones: number
  factura_numero: string | null
  factura_fecha: string | null
  factura_importe: number | null
  factura_doc_externo_id: string | null
  /** D4: solo el super_admin, y con motivo registrado */
  excepcion_sin_factura: boolean
  excepcion_motivo: string | null
  excepcion_por: string | null
  /** El acumulado ANUAL que lo sustituyó: el anual manda */
  cierre_donante_id: string | null
  /** O el certificado a demanda POSTERIOR que contiene a este periodo */
  sustituido_por_periodo: string | null
  sustituido_at: string | null
  calculado_at: string | null
  enviado_at: string | null
  creado_por: string | null
  created_at: string
  /**
   * `periode` = una ventana de fechas · `oferta` = una sola oferta (`excedente_id`), con la
   * ventana derivada de sus recogidas certificables (20270509100100).
   */
  abast: 'periode' | 'oferta'
  excedente_id: string | null
  /** La fecha que imprime el certificado; la elige el super_admin al emitir (20270509100200). */
  data_expedicio: string | null
  /** Con la segunda página del detalle por producto. */
  annex: boolean
  /** Fase 4: en REAL no se firma sin la revisión del donante. */
  revisio_estat: string | null
}

export interface CierrePeriodoLinea {
  id: string
  cierre_periodo_id: string
  canalizacion_id: string
  albaran_rec_id: string | null
  producto: string | null
  mes: number | null
  kg_neto: number
  coste_kg: number | null
  valor: number
  entidad_id: string | null
  retroactiva: boolean
  /** La ventana parte su excedente: estos kg son una PARTE del neto del REC */
  excedente_partido: boolean
  created_at: string
}

// --- Convenios y firma (fase 2, migraciones 20270111*) ---

// `col_*`: el Conveni de col·laboració único (fase 5, 12-10-2026). Los tres anteriores siguen
// existiendo en los convenios firmados antes.
export type ConvenioTipo = 'col_productor' | 'col_receptor' | 'don_gen' | 'don_rec' | 'com'
export type ConvenioEstado =
  | 'esborrany' | 'pendent_firma' | 'firmat' | 'vigent' | 'retornat' | 'resolt' | 'substituit'

export interface Convenio {
  id: string
  tipo: ConvenioTipo
  tipo_org: 'productor' | 'entidad'
  productor_id: string | null
  entidad_id: string | null
  plantilla_id: string | null
  idioma: 'ca' | 'es'
  serie: string | null
  ejercicio: number | null
  numero: number | null
  /** Se pide al FIRMAR, no al preparar: un borrador descartado no deja hueco en la serie */
  numero_completo: string | null
  /**
   * De dónde viene la firma. `paper` = se firmó fuera y lo registró el super_admin
   * (20270329100300): vale igual para operar, pero **no consume número de serie** —las
   * series numeran lo que Redestina emite— y por eso lleva `referencia_paper` en su lugar.
   * `declarat` = el super_admin lo dio por vigente sin firma ni papel (20270430100000): SÍ
   * consume número, y su PDF lo declara.
   */
  origen: 'plataforma' | 'paper' | 'declarat'
  /** Quién del equipo lo declaró y cuándo (solo `origen = 'declarat'`) */
  declarat_per?: string | null
  declarat_at?: string | null
  /** La referencia impresa en el papel. Solo en `origen = 'paper'`, donde sustituye al número */
  referencia_paper: string | null
  estado: ConvenioEstado
  roles_com: ('venedora' | 'compradora' | 'obrador')[]
  /** Copia congelada de la ficha en el momento de firmar */
  datos_org: Record<string, unknown>
  /** Quién firmó. ⚠️ SIN documento de identidad: eso vive solo en `evidencias` */
  firmante: { nombre?: string; cargo?: string; email?: string; declarat?: boolean; referencia?: string; notes?: string } | null
  enlace_id: string | null
  enviado_at: string | null
  firmado_at: string | null
  contrafirmado_at: string | null
  contrafirmado_por: string | null
  devuelto_at: string | null
  motivo_devolucion: string | null
  resuelto_at: string | null
  fecha_efecto_resolucion: string | null
  motivo_resolucion: string | null
  sustituido_por: string | null
  creado_por: string | null
  created_at: string
  updated_at: string
}

/** Matriz en tabla: qué convenio exige cada valorización a cada parte */
export interface ConvenioExigido {
  valorizacion: 'donacio' | 'venda' | 'maquila'
  parte: 'entrega' | 'recibe'
  tipo_convenio: ConvenioTipo
}

// --- Plan de prevención (fase 5, migraciones 20270301*) ---

export interface PlanPrevencion {
  id: string
  tipo_org: 'productor' | 'entidad'
  productor_id: string | null
  entidad_id: string | null
  nivel: 'basic' | 'personalitzat'
  /**
   * El sobre del diagnóstico, AUTOCONTENIDO (ver `SobreDiagnostic`). La unión cubre los
   * planes anteriores a la F2, que no tienen cuestionario detrás y cuyo `pregunta` era una
   * cadena suelta.
   *
   * ⚠️ El cuestionario que hay sembrado es PROVISIONAL: texto de trabajo hasta que la
   * Fundación cierre el anexo B. La versión 1 será la suya.
   */
  respuestas: SobreDiagnostic | {
    questionari?: string
    versio_questionari?: number
    respostes?: { id: string; pregunta?: string; valor?: unknown }[]
    notes?: string
  }
  /** Con qué versión del cuestionario se hizo. NULL en los planes anteriores a la F2 */
  questionari_id: string | null
  /** Las medidas propuestas, COPIADAS con su texto ya resuelto (ver `MesuresPla`) */
  mesures: MesuresPla
  version: number
  vigente: boolean
  estado: 'esborrany' | 'emes' | 'substituit'
  idioma: 'ca' | 'es'
  serie: string | null
  ejercicio: number | null
  numero: number | null
  numero_completo: string | null
  creado_por: string | null
  emitido_por: string | null
  emitido_at: string | null
  sustituido_por: string | null
  created_at: string
  updated_at: string
}

// --- Certificado de recepción (CR, migraciones 20270328101100 / 223246) ---
//
// El espejo del certificado del donante, para la entidad que RECIBE: los kilos que le han
// entrado en una ventana de fechas, donación y compra juntas. No cuelga de ningún
// `cierres_ejercicio` —es siempre a demanda— y por eso lleva su propio `modo`.
//
// 🔴 NO TIENE NI UNA CIFRA DE EUROS, y no es que no se muestren: las columnas NO EXISTEN
//    (el arnés lo comprueba esperando `42703`, igual que con `albaran_lineas.coste_kg`).
//    No es un documento fiscal, no va al 182 y no acredita ninguna donación deducible.

export type EstatCierreReceptor =
  | 'calculat' | 'certificat_emes' | 'enviat' | 'substituit'

export interface CierreReceptor {
  id: string
  entidad_id: string
  /** Ventana certificada, cerrada por los dos lados y dentro de un solo año natural */
  periodo_desde: string
  periodo_hasta: string
  ejercicio: number
  /** `prueba` → serie P-CR, marca de agua y destinatario forzado */
  modo: 'prueba' | 'real'
  datos_fiscales: Record<string, string | null> | null
  /** `kg_donacio + kg_compra = kg_total` siempre */
  kg_total: number
  kg_donacio: number
  kg_compra: number
  estado: EstatCierreReceptor
  /** `sense_conciliar` y `periode_encavalcat` bloquean; el resto solo avisa */
  bloqueos: BloqueigCierre[]
  /** Serie propia `CR-2026-0001`, nunca la del certificado del donante */
  certificado_numero: string | null
  certificado_at: string | null
  rectificaciones: number
  /** El certificado POSTERIOR que contiene esta ventana y la sustituye */
  sustituido_por: string | null
  sustituido_at: string | null
  /** Nota INTERNA del motivo de emisión. No se imprime en el documento */
  notas: string | null
  calculado_at: string | null
  enviado_at: string | null
  creado_por: string | null
  created_at: string
}

export interface CierreReceptorLinea {
  id: string
  cierre_receptor_id: string
  canalizacion_id: string
  /** ENT en donación, OPE en venta/maquila: los dos cuelgan 1:1 de la canalización */
  albaran_id: string | null
  albaran_tipo: 'ENT' | 'OPE' | null
  valorizacion: 'donacio' | 'venda' | 'maquila'
  producto: string | null
  mes: number | null
  kg_neto: number
  /** El origen que permite D3. Van siempre, en los dos casos */
  municipio: string | null
  comarca: string | null
  /** 🔴 SOLO en venta y maquila. En donación son null POR CHECK: D3 (§4) */
  productor_id: string | null
  productor_nom: string | null
  productor_nif: string | null
  retroactiva: boolean
  created_at: string
}

/** Lo que devuelve `kg_rebuts_exercici()`: el acumulado del año del panel de la receptora */
export interface KgRebutsExercici {
  entidad_id: string
  ejercicio: number
  kg_donacio: number
  kg_compra: number
  kg_total: number
  operacions: number
  /** Entregas de ese año aún SIN conciliar: no cuentan como oficiales (D13) */
  kg_pendents: number
  operacions_pendents: number
}

// --- Diagnóstico de prevención (F2, migraciones 20270328101300…231950) ---
//
// ⚠️ El cuestionario sembrado es PROVISIONAL (`versio 0`, `provisional: true`): es texto de
//    trabajo hasta que la Fundación cierre el anexo B. La versión 1 será la suya. Un plan
//    emitido con un cuestionario provisional lo dice IMPRESO.

export type TipusPregunta = 'opcio' | 'multi' | 'boolea' | 'numero' | 'text'
  // La ficha viva del productor (fase 9, 11-10-2026):
  | 'productes' | 'per_producte_num' | 'mesos' | 'ubicacio'
export type BlocMesura =
  | 'planificacio' | 'collita' | 'conservacio' | 'canalitzacio' | 'seguiment'

/**
 * Texto en las dos lenguas. Las DOS son obligatorias: el plan se emite en el idioma de la
 * organización, y una etiqueta que solo existe en catalán produce un PDF en castellano con
 * una frase en catalán dentro.
 */
export interface TextBilingue { ca: string; es: string }

// A3 (`20270522100000`): `OpcioPregunta`, `CondicioPregunta`, `PreguntaDiagnostic`,
// `QuestionariDiagnostic` y `OperadorRegla` se retiraron con el formulario del motor genérico y
// el editor de Configuració › Diagnòstic. Las respuestas ya guardadas se siguen leyendo
// (`RespostaDiagnostic`, `SobreDiagnostic`).

/**
 * Una medida dentro del plan. 🔴 `titol` y `descripcio` van COPIADOS y ya resueltos al idioma
 * del plan: un plan de hace cinco años no puede depender de que el catálogo siga vivo, ni de
 * que quien lo lee pueda leer `mesures_prevencio` — que es del equipo.
 */
export interface MesuraPla {
  codi: string
  bloc: BlocMesura
  titol: string
  descripcio: string
  obligatoria: boolean
  origen: 'regla' | 'manual'
}

export interface MesuresPla {
  generat_at?: string
  /** TODAS las reglas que dispararon, antes de desduplicar por `codi` */
  regles_aplicades?: string[]
  /** true en cuanto alguien pasa por `desar_mesures_pla()`: regenerar exige `forcar` */
  editat?: boolean
  observacions?: string | null
  llista?: MesuraPla[]
}

/**
 * Una respuesta, AUTOCONTENIDA. ⚠️ `pregunta` es un objeto `{ca, es}` y no una cadena: el
 * sobre tiene que poder imprimirse sin el cuestionario delante.
 */
export interface RespostaDiagnostic {
  id: string
  tipus: TipusPregunta
  seccio: string
  pregunta: TextBilingue
  valor: unknown
  /** `opcio` y `boolea` */
  etiqueta?: TextBilingue | null
  /** `multi` */
  etiquetes?: TextBilingue[]
}

export interface SobreDiagnostic {
  questionari: string
  questionari_id?: string | null
  versio_questionari: number
  questionari_provisional?: boolean
  titol?: TextBilingue
  respostes: RespostaDiagnostic[]
  /**
   * Lo que se tecleó, tal cual: permite reabrir el formulario exacto, y es sobre esto —el
   * valor, nunca su etiqueta— sobre lo que se evalúan las reglas.
   */
  respostes_crues?: Record<string, unknown>
  notes?: string | null
  desat_at?: string
}

/**
 * El estado del diagnóstico operativo de un productor (A1, `20270520100000`). Desde A1 el plan
 * básico ya no existe en pantalla: los estados `a_punt` y `emes` se retiraron con él.
 */
export type EstatDiagnostic = 'sense_questionari' | 'sense_comencar' | 'incomplet' | 'complet'

/**
 * Lo que devuelve `diagnostic_estat()`. Las claves del plan básico (`pla_*`, `numero`,
 * `mesures_*`) siguen llegando a `null`/`0`/`false` por compatibilidad con el frontend
 * anterior, y por eso no se declaran aquí: nadie debe leerlas.
 */
export interface DiagnosticEstat {
  estat: EstatDiagnostic
  /** La fila de `diagnostics`, o `null` si todavía no se ha guardado nunca */
  diagnostic_id: string | null
  idioma: 'ca' | 'es' | null
  /**
   * Lo que falta, en vivo (A3): `operativa_productes` · `operativa_principals` · `operativa_lloc` ·
   * `excedents:<producte>` · `dades:<producte>:<causa>`.
   */
  falten: string[]
  questionari_id: string | null
  versio_questionari: number | null
  /** Igual que `actualitzat_at` (se conserva por compatibilidad) */
  darrera_actualitzacio?: string | null
  actualitzat_at: string | null
  /** El nombre de quien lo guardó por última vez (`perfiles.nombre`), si lo tiene */
  actualitzat_per_nom: string | null
  /**
   * Ante la duda, `true`: decir que un documento está validado cuando no lo está es el único
   * error caro.
   */
  provisional: boolean
  /** A3: excedentes (producto × causa) guardados. Un servidor anterior no la manda. */
  excedents_n?: number
  /** A3: acciones del diagnóstico en `pendent` o `en_curs`. */
  accions_pendents?: number
}

/** Una fila de `diagnostics_equip()`: solo productores desde A1. */
export interface DiagnosticEquip {
  tipo_org: 'productor' | 'entidad'
  org_id: string
  nom: string
  es_test: boolean
  estat: EstatDiagnostic
  falten_n: number
  versio_questionari: number | null
  provisional: boolean
  darrera_actualitzacio?: string | null
}

/**
 * Una fila de `diagnostics` (A1): EL diagnóstico de un productor, uno solo, que se sobrescribe.
 * Solo lectura por RLS (el equipo todas, el productor la suya); se escribe por
 * `desar_diagnostic()`, que solo puede llamar el equipo (D5).
 */
export interface Diagnostic {
  id: string
  productor_id: string
  questionari_id: string | null
  versio_questionari: number | null
  /** El mapa plano `{pregunta_id: valor}`: lo que reabre el formulario */
  respostes: Record<string, unknown>
  /** El sobre autocontenido, mismo formato que `planes_prevencion.respuestas` */
  sobre: SobreDiagnostic | Record<string, unknown>
  complet: boolean
  falten: string[]
  notes: string | null
  idioma: 'ca' | 'es' | null
  actualitzat_at: string
  actualitzat_per: string | null
  created_at: string
}

/** Lo que devuelve `diagnostic_datos()`: el diagnóstico listo para leerlo (resumen y PDF). */
/** Un lugar de recogida tal como lo cuenta `diagnostic_datos()` (A4). */
export interface LlocOperativa {
  alias: string | null
  municipi: string | null
  principal: boolean
  dies: number[] | null
  franges: { inici: string; fi: string }[] | null
  horari: string | null
}

/** La Operativa de la ficha dentro de `diagnostic_datos()` (A4, clave `operativa`). */
export interface OperativaDiagnostic {
  activitat: string[] | null
  productes: string[] | null
  principals: string[] | null
  varietats: Record<string, string[]> | null
  volum: Record<string, number> | null
  temporada: Record<string, number[]> | null
  envasos: string[] | null
  canals: string[] | null
  clients: string[] | null
  /** Retirada (16-11-2026): siempre nula; no se pinta. */
  facturacio_eur?: number | null
  facturacio_rang: string | null
  volum_comercialitzat_kg: number | null
  suport: string[] | null
  llocs: LlocOperativa[]
}

export interface DiagnosticDatos {
  /** `null` si el productor todavía no tiene diagnóstico (entonces `respostes` va vacío) */
  diagnostic_id: string | null
  organitzacio: { nom: string | null; nif: string | null; municipi: string | null }
  /** Desde A4; un servidor anterior no la manda. */
  operativa?: OperativaDiagnostic | null
  questionari: { titol: TextBilingue; versio: number; provisional: boolean } | null
  /** Legado: las respuestas del cuestionario v3 (se enseñan solo si no hay ningún bloque de excedentes). */
  respostes: RespostaDiagnostic[]
  /**
   * A3 (`20270522100000`): los bloques de excedentes por producto × causa, con sus acciones
   * (forma de `diagnostic_excedents_json()`). Se leen con `blocsExcedents()` de
   * `lib/excedentsLlegible.ts`, que normaliza sin lanzar. Un servidor anterior no la manda.
   */
  excedents?: BlocExcedentsLlegible[] | null
  notes: string | null
  /** En vivo (`diagnostic_falten_productor()`): `false` si no hay diagnóstico guardado. */
  complet: boolean
  /**
   * Lo que falta, en vivo. Desde A3, códigos: `operativa_productes` · `operativa_principals` ·
   * `operativa_lloc` · `excedents:<producte>` · `dades:<producte>:<causa>`.
   */
  falten: string[]
  actualitzat_at: string | null
  actualitzat_per_nom: string | null
  provisional: boolean
}

// ---------------------------------------------------------------------------
// Excedentes del diagnóstico (Plan 2, A3, `20270522100000`): producto principal × causa del
// catálogo `causas`, con una acción por destino. Solo lectura por RLS; los escribe el equipo con
// `desar_excedents_diagnostic()` y `fixar_estat_accio()` (D5). Las formas de lectura viven en el
// módulo hoja `_shared/excedentsLlegible.ts` (las comparte el PDF) y se reexportan aquí.
// ---------------------------------------------------------------------------

export type {
  AccioExcedentLlegible as AccioDiagnostic,
  BlocExcedentsLlegible as BlocExcedentsDiagnostic,
  CausaExcedentLlegible as CausaExcedentDiagnostic,
  DestiExcedent,
  EstatAccio,
  Frequencia as FrequenciaExcedent,
  GestioActual,
} from '../supabase/functions/_shared/excedentsLlegible.ts'

/** Una causa del catálogo `causas` (el mismo código que `excedentes.causa_codigo`, D7). */
export interface CausaCataleg {
  codigo: string
  nombre: string
  /** Desde A3; si falta, se cae al catalán. */
  nombre_es: string | null
  /** Fase B del punto 3 (20270529100000): false = una causa de antes (se lee, no se elige). */
  activa?: boolean
  /** Fase B del punto 3: sus subcausas, en orden (con `activa`). */
  subcausas?: { codigo: string; nombre: string; nombre_es: string | null; activa?: boolean }[]
}

/** Una acción en el payload de `desar_excedents_diagnostic()`: una por destino marcado. */
export interface PayloadAccioDiagnostic {
  desti: string
  descripcio: string
}

/** Una causa en el payload de `desar_excedents_diagnostic()`. */
export interface PayloadCausaDiagnostic {
  causa: string
  /** Fase B del punto 3: subcausas de esta causa (varias, opcionales). */
  subcausas: string[]
  frequencia: string | null
  volum_kg: number | null
  gestio_actual: string[]
  destins: string[]
  detall: string | null
  accions: PayloadAccioDiagnostic[]
}

/** Un bloque del payload: REEMPLAZA el conjunto del productor (lo ausente se borra). */
export interface PayloadBlocDiagnostic {
  producte: string
  sense_excedent: boolean
  observacions: string | null
  causes: PayloadCausaDiagnostic[]
}

/** Lo que devuelve `desar_excedents_diagnostic()`. */
export interface ResultatDesatExcedents {
  diagnostic_id: string
  complet: boolean
  falten: string[]
  productes_n: number
  excedents_n: number
  accions_n: number
}

/** La fila de `diagnostic_accions` que devuelve `fixar_estat_accio()`. */
export interface FilaAccioDiagnostic {
  id: string
  excedent_id: string
  desti: string
  descripcio: string
  estat: string
  notes: string | null
  feta_at: string | null
  actualitzat_at: string | null
}

// ---------------------------------------------------------------------------
// Circuito de firma (`20270510100000`, 05-11-2026): la contraparte firma CD · CR · REC · ENT
// (con el trazo en el panel o subiendo el PDF firmado) y CONV (solo subiendo). «pendent» no se
// guarda: lo deriva la vista `v_signatura_document`. El DNI no está en ninguna de estas filas
// (vive en `evidencias.documento_identidad`, fuera del GRANT).
// ---------------------------------------------------------------------------

export type TipusDocSignable = 'CD' | 'CR' | 'REC' | 'ENT' | 'CONV'
export type PartSignant = 'donant' | 'receptor' | 'organitzacio'
export type ViaSignatura = 'canvas' | 'pujat' | 'correu'
export type EstatFirma = 'signat' | 'tancat' | 'rebutjat'
/** Derivado en `v_signatura_document`: «pendent» no se guarda. */
export type EstatSignatura = 'pendent' | 'signat' | 'tancat'

/** Una fila de `firmes_document` (una firma registrada sobre una versión de `documentos`). */
export interface FirmaDocument {
  id: string
  documento_id: string
  document_signat_id: string | null
  objeto_tipo: string
  objeto_id: string
  tipo_doc: TipusDocSignable
  modo: 'real' | 'prueba'
  part: PartSignant
  tipo_org: 'productor' | 'entidad'
  org_id: string
  via: ViaSignatura
  estat: EstatFirma
  enlace_id: string | null
  evidencia_id: string | null
  fitxer_ruta: string | null
  fitxer_sha256: string | null
  fitxer_mime: 'application/pdf' | 'image/jpeg' | 'image/png' | null
  fitxer_bytes: number | null
  signant_nom: string | null
  signant_carrec: string | null
  data_signatura: string | null
  signat_per: string | null
  signat_at: string
  tancat_per: string | null
  tancat_at: string | null
  nota_tancament: string | null
  rebutjat_per: string | null
  rebutjat_at: string | null
  motiu_rebuig: string | null
  created_at: string
}

/** Una fila de `v_signatura_document`: el estado de firma de un documento vigente. */
export interface SignaturaDocument {
  documento_id: string
  tipo: TipusDocSignable
  numero_completo: string
  version: number
  estat: EstatSignatura
  firma_id: string | null
  via: ViaSignatura | null
  signant_nom: string | null
  signat_at: string | null
  tancat_at: string | null
  fitxer_mime: string | null
  part: PartSignant
  tipo_org: 'productor' | 'entidad'
  org_id: string
  /** `false` en el CONV: solo admite subir el PDF firmado (y no sale como «te toca firmar»). */
  admet_canvas: boolean
  ultim_motiu_rebuig: string | null
  ultim_rebutjat_at: string | null
}

/** Una fila de `v_signatures_bandeja` (solo equipo). */
export interface SignaturaBandeja extends SignaturaDocument {
  modo: 'real' | 'prueba'
  objeto_tipo: string
  objeto_id: string
  ejercicio: number
  emitido_at: string
  signant_carrec: string | null
  data_signatura: string | null
  signat_per: string | null
  fitxer_bytes: number | null
  nota_tancament: string | null
  org_nom: string | null
  fitxa_id: string
  organizacion_id: string | null
}

// ---------------------------------------------------------------------------
// Importador de entidades desde Excel (20270511100000, B4 20270519100000; AGENTS.md §4 y §6).
// Contrato de `previsualitzar_importacio_entitats` e `importar_entitats`.
// ---------------------------------------------------------------------------
export type ImportacioEstat = 'nova' | 'existent' | 'dubtosa' | 'error'
export type ImportacioAccioPrevista = 'crear' | 'actualitzar' | 'afegir_paper' | 'sense_canvis' | 'ometre' | 'error'
export type ImportacioAccio = 'creada' | 'actualitzada' | 'paper_afegit' | 'sense_canvis' | 'omesa' | 'error'
export type ImportacioMotiu = 'correu' | 'telefon' | 'nom'
export interface ImportacioCandidat {
  organizacion_id: string
  nom: string | null
  nif: string | null
  motiu: ImportacioMotiu
  motius: ImportacioMotiu[]
  similitud: number | null
}
/** Hasta 20270519100000: una diferencia que no se aplicaba. Desde B4 la base la devuelve siempre vacía. */
export interface ImportacioConflicte {
  taula: 'productores' | 'entidades'
  columna: string
  camp: string
  actual: string | null
  fitxer: string | null
}
/**
 * B4 (20270519100000, D11): un cambio de la fila. `camp` es la clave del contrato (`ie.camp_<camp>`);
 * `abans` null = hueco que se rellena; `camp: 'nota'` = un bloque que se AÑADE al comentario
 * (`despres`, multilínea). Una organización de doble rol da el mismo cambio una vez por tabla.
 */
export interface ImportacioCanvi {
  taula: 'productores' | 'entidades'
  columna: string
  camp: string
  abans: string | null
  despres: string | null
}
export interface PrevisualitzacioFila {
  fila: number
  estat: ImportacioEstat
  accio_prevista: ImportacioAccioPrevista
  /** `id` (B4): por la columna «ID Redestina». */
  identificada_per: 'id' | 'nif' | 'airtable' | 'ref' | 'decisio' | null
  organizacion_id: string | null
  rols_existents: ('productor' | 'entidad')[]
  candidats: ImportacioCandidat[]
  omplira: string[]
  canvis: ImportacioCanvi[]
  /** Siempre `[]` desde B4: se conserva por el contrato. */
  conflictes: ImportacioConflicte[]
  avisos: string[]
  errors: string[]
}
export interface Previsualitzacio {
  files: PrevisualitzacioFila[]
  resum: {
    total: number
    per_estat: Record<ImportacioEstat, number>
    per_accio: Record<ImportacioAccioPrevista, number>
  }
}
export interface ImportacioFilaResultat {
  fila: number
  accio: ImportacioAccio
  organizacion_id: string | null
  productor_id: string | null
  entidad_id: string | null
  camps_omplerts: string[]
  canvis: ImportacioCanvi[]
  /** Siempre `[]` desde B4: se conserva por el contrato. */
  conflictes: ImportacioConflicte[]
  avisos: string[]
  errors: string[]
}
export interface ResultatImportacio {
  importacio_id: string
  ja_importat_at: string | null
  resum: { creades: number; actualitzades: number; paper_afegit: number; sense_canvis: number; omeses: number; errors: number }
  files: ImportacioFilaResultat[]
}

// ---------------------------------------------------------------------------
// «Entrades i sortides» (punto 6.7, migración 20270612100000): `entrades_sortides()` y
// `entrades_sortides_resum()`, solo equipo. Una fila por salida (canalización) de un ofertante
// a un receptor. Los numéricos pueden llegar como texto: se leen con `Number()` (`lib/sortides.ts`).
// ---------------------------------------------------------------------------
/** Modalidad REAL de la salida (`canalizaciones.valorizacion`); la espigolada ya no es modalidad (fase 4). */
export type ModalitatSortida = 'donacio' | 'venda' | 'maquila'
/** Tipus d'operació de la oferta (`excedentes.tipus_operacio`, 20270617100000). */
export type TipusOperacio = 'excedent' | 'espigolada'
export type EstatSortida = 'pendent' | 'programada' | 'registrada' | 'entregada' | 'confirmada' | 'conciliada' | 'anulada'
export type AgrupacioSortides = 'ofertant' | 'receptor' | 'producte' | 'modalitat' | 'tipus_operacio' | 'mes' | 'zona' | 'estat'
export interface AlbaraSortida {
  id: string
  tipo: 'ENT' | 'OPE' | 'REC'
  numero: string | null
  estado: string
}
export interface FilaSortida {
  canalizacion_id: string
  excedente_id: string | null
  id_excedente: string | null
  espigolada_id: string | null
  created_at: string
  /** `AAAA-MM-DD` (día de Madrid): la recogida real, la prevista, la conciliación o el alta. */
  data_sortida: string
  productor_id: string | null
  productor_nom: string | null
  productor_org: string | null
  entidad_id: string | null
  entidad_nom: string | null
  entidad_org: string | null
  producto: string | null
  variedad: string | null
  kg_sortida: number | null
  kg_recollits: number | null
  modalitat: ModalitatSortida
  tipus_operacio: TipusOperacio
  estat: EstatSortida
  causa_codigo: string | null
  municipi: string | null
  municipi_ine: string | null
  zona: string | null
  caixes_entregades: number | null
  caixes_retornades: number | null
  preu_kg: number | null
  valor: number | null
  albara_ent: AlbaraSortida | null
  albara_rec: AlbaraSortida | null
  /** Oferta registrada a posteriori (`origen = 'registre'`, 20270619100300). */
  registre_posteriori?: boolean
}
export interface EntradesSortides {
  total: number
  kg_sortida: number
  kg_recollits: number
  files: FilaSortida[]
}
export interface XifresModalitat {
  sortides: number
  kg_sortida: number
  kg_recollits: number
}
export interface XifresSortides extends XifresModalitat {
  ofertants: number
  receptors: number
  /** Ofertas distintas de tipo espigolada (20270618100000). */
  espigolades: number
  /** Llega aún `per_modalitat.espigolada` (OBSOLETA, para el frontend viejo): no se lee. */
  per_modalitat: Record<ModalitatSortida, XifresModalitat>
  per_tipus_operacio: Record<TipusOperacio, XifresModalitat>
}
export type GrupSortides = XifresSortides & { clau: string | null; etiqueta: string | null }
export interface ResumSortides {
  total: XifresSortides
  grups: GrupSortides[]
}

// --- «Interaccions i seguiment» (proceso 1.2, 20270616100000 + 20270616100100) ---
//
// La sección global del equipo `/equip/interaccions` sobre las MISMAS filas de `notes_internes`
// que registra la ficha. Lo devuelven `interaccions_llistat()` (`{total, files}`) e
// `interaccions_opcions()`; la lectura defensiva vive en `lib/interaccions.ts`.

/** Las tres vistas de la sección (`?vista=`, `p_vista`). */
export type VistaInteraccions = 'pendents' | 'historial' | 'previsions'
/** El filtro de estado del seguimiento (`p_estat`): `pendent` incluye los vencidos. */
export type EstatSeguimentFiltre = 'pendent' | 'vencut' | 'fet' | 'sense'
/** Una interacción, como la devuelve `interaccions_llistat()`. */
export interface FilaInteraccio {
  id: string
  organizacion_id: string
  organitzacio: string | null
  municipi: string | null
  municipi_ine: string | null
  comarca: string | null
  /** El momento del contacto (`timestamptz`). */
  data: string
  /** Uno de los seis de ahora o el heredado `seguiment`. */
  tipus: string
  canal: string
  text: string
  autor_id: string | null
  autor_nom: string | null
  responsable_id: string | null
  responsable_nom: string | null
  propera_accio: string | null
  /** `AAAA-MM-DD`. */
  propera_data: string | null
  /** El de cada fila: `sense` · `pendent` · `vencut` · `fet`. */
  estat_seguiment: EstatSeguimentFiltre
  seguiment_fet_at: string | null
  fet_per_nom: string | null
  resultat: string | null
  previsio_producte: string | null
  previsio_kg: number | null
  /** `AAAA-MM-DD`. */
  previsio_data: string | null
  previsio_ubicacio_id: string | null
  /** El alias o municipio del lugar de la ficha o, si no, el texto libre. */
  previsio_ubicacio_nom: string | null
  created_at: string
}
export interface PaginaInteraccions {
  /** Todo lo filtrado de la vista, no solo la página. */
  total: number
  files: FilaInteraccio[]
}
/** Los valores de los desplegables de filtro: solo lo que aparece en alguna interacción. */
export interface OpcionsInteraccions {
  responsables: { id: string; nom: string }[]
  productes: string[]
  zones: string[]
  municipis: { ine: string; nom: string }[]
}

// ---------------------------------------------------------------------------
// «Registrar operació realitzada» (proceso 3.7, 20270619100200):
// `registrar_operacio_realitzada(...)`, solo `pot_aprovar()`, con la sesión del usuario.
// ---------------------------------------------------------------------------
export interface DestinatariOperacio {
  entidad_id: string
  kg: number
  /** Obligatorio (≥ 0) solo en venta. */
  preu_kg?: number | null
  caixes?: number | null
}
export interface DestiOperacio {
  /** `destins_finals.codi` */
  desti: string
  kg: number
  receptor?: string | null
  notes?: string | null
}
export interface ResultatOperacioRealitzada {
  excedente_id: string
  id_excedente: string
  estado: string
  data: string
  data_hora: string
  kg_total: number
  kg_destinataris: number
  kg_destins: number
  canalitzacions: {
    canalizacion_id: string
    entidad_id: string
    kg: number
    estado: string
    conciliat: boolean
    sense_albara: boolean
    albara: { id: string; numero: string | null; estat: string } | null
    rec: { id: string; numero: string | null; estat: string } | null
  }[]
}

// ---------------------------------------------------------------------------
// Ofertas multiproducto (proceso 3.3, fase 6, 20270620100000…100600). Oferta, interés y
// canalización siguen siendo uno por producto; esto son solo los identificadores de grupo.
// ---------------------------------------------------------------------------
export interface Disponibilitat {
  id: string
  /** `D-AAMMDD-XXX-N` */
  codi: string
  productor_id: string
  created_by: string | null
  created_at: string
}
export type EstatSollicitud = 'pendent' | 'resolta' | 'rebutjada'
export interface SollicitudRecollida {
  id: string
  disponibilitat_id: string
  entidad_id: string
  recollida_at: string | null
  canal: 'whatsapp' | 'email' | 'panel' | 'asistido' | 'manual'
  estat: EstatSollicitud
  resolta_at: string | null
  created_by: string | null
  created_at: string
}
/** Fila de `ofertes_disponibilitat()` (20270620100300). `modalitats_meves`: null para equipo y productor. */
export interface OfertaDisponibilitat {
  excedente_id: string
  id_excedente: string | null
  disponibilitat_id: string
  productor_id: string
  producto: string
  variedad: string | null
  kg_total: number | null
  kg_lliures: number | null
  estado: EstadoExcedente
  modalitat: Modalitat | null
  modalitats: Modalitat[] | null
  modalitats_meves: Modalitat[] | null
  preu_minim: number | null
  disponible_desde: string | null
  disponible_hasta: string | null
  hora_recollida_inici: string | null
  hora_recollida_fi: string | null
  dies_recollida: number[] | null
  ubicacion_id: string | null
  municipi_ine: string | null
  comarca: string | null
  gmaps_url: string | null
  tipus_operacio: TipusOperacio
  created_at: string
}

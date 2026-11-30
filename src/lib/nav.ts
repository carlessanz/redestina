// Menú declarativo por rol. Mismo espíritu que el NAV que vivía en App.tsx (array de
// objetos con clave i18n), ampliado a grupos, iconos y contadores en vivo.
//
// El menú es lo que hace visible el modelo de roles: cada panel enseña sus secciones y,
// cuando una misma cuenta tiene varios (productora y receptora a la vez), el sidebar los
// pinta TODOS, uno debajo de otro y separados. Antes enseñaba uno y había que conmutar,
// lo que además no funcionaba: el conmutador cambiaba el panel sin navegar y la guarda de
// la ruta lo revertía en el render siguiente.
//
// Por eso ningún `labelKey` puede repetirse entre paneles: en modo icono la etiqueta solo
// se ve como tooltip, y dos «La meva organització» seguidos no distinguen nada.

import {
  Apple, ArrowLeftRight, Building2, Calculator, ClipboardCheck, ClipboardList, FileSignature, FileText, FolderOpen, Handshake, History,
  FolderKanban, Home, Inbox, LayoutDashboard, Leaf, NotebookPen, Receipt,
  MessageSquare, Package, PlusCircle, Settings2, ShieldCheck, Sprout, Store, Truck, Workflow,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { Rol } from './rols'

/** Contadores que el sidebar pinta como badge; se resuelven en AppSidebar. */
export type Comptador =
  | 'aprovacions' | 'missatges' | 'documents'
  // Albarans que esperan al EQUIPO (borradores por emitir + REC por conciliar; no cuenta
  // los que esperan a la otra parte) y productos canalizados este año sin coste por kilo.
  // Los alimenta `pendents_equip()` (14-09-2026), la misma fuente que el tablero.
  | 'albarans' | 'costos'
  // Ofertas pendientes de validar (05-10-2026).
  | 'ofertes'
  // Lo que el panel externo tiene pendiente de firmar o confirmar (`pendents_meus()`).
  // Uno por panel: una cuenta con doble rol no debe ver en su menú de productor lo que
  // espera su entidad.
  | 'pendents_productor' | 'pendents_receptor'
  // Avisos sin leer (05-10-2026, rebanada 2): los de productor en «Les meves ofertes», los
  // de entidad en «Els meus interessos»; y las ofertas nuevas del Mercat desde la última
  // visita (`perfiles.mercat_vist_at`).
  | 'avisos_ofertes' | 'avisos_interessos' | 'mercat_noves'

export interface NavItem {
  to: string
  labelKey: string
  icon: LucideIcon
  /** Coincidencia exacta (para los índices de sección). */
  end?: boolean
  comptador?: Comptador
  /**
   * `false` = fuera de la barra inferior de móvil; sigue en el menú lateral.
   *
   * La barra reparte el ancho a partes iguales, así que a 360 px cada celda da ~62 px de
   * texto y las etiquetas de este proyecto piden 62-113 px (son largas a propósito: §2,
   * `nav.ts` las elige únicas entre paneles para que los tooltips del menú plegado no se
   * repitan). Con cinco entradas la barra desborda hasta 94 px en catalán, y `truncate` no
   * lo arregla: el `li` es `flex-1` y un flex item con `min-width:auto` no encoge por
   * debajo de su contenido, así que el `nowrap` convierte el salto de línea en
   * desbordamiento. Cuatro es el máximo real.
   */
  barra?: false
  /**
   * Etiqueta corta SOLO para la barra inferior de móvil. Existe por «Excedents disponibles»
   * (revisión del 08-10-2026): medida con Inter a 11 px pide ~118 px en catalán y ~125 en
   * castellano, y a 360 px cada una de las tres celdas del receptor da 116. El menú lateral y
   * el título de la barra superior siguen diciendo el nombre completo.
   */
  labelBarraKey?: string
  /**
   * Solo para quien tiene ficha de ese papel (fase 9): el diagnóstico es del productor y el
   * perfil de recepción, del receptor. Lo filtra `AppSidebar`.
   */
  paper?: 'productor' | 'entidad'
  /**
   * Solo si ese canal de notificaciones está encendido (27-10-2026, §8). Missatgeria es la
   * consola de WhatsApp: con WhatsApp apagado no hay nada que hacer ahí. Lo filtran
   * `AppSidebar` y la barra inferior con `filtraPerCanals`, y la ruta lo comprueba también.
   */
  requereix?: 'email' | 'whatsapp'
}

export interface NavGrup {
  titolKey?: string
  items: NavItem[]
}

// El menú del equipo sigue, de arriba abajo, EL CAMINO DE UNA OFERTA; lo que no es de la
// oferta (organizaciones, archivo técnico, configuración) va debajo. Hasta el 14-09-2026 el
// orden era el de las fases de desarrollo, y se leía al revés: «Costos per quilo» iba detrás
// del Tancament al que precede (sin coste no hay certificado), «Convenis» —lo que habilita
// operar— era la última entrada. («Espigolades» salió del menú el 25-11-2026: una espigolada
// es una oferta de donación más y se gestiona en Ofertes.) Sin números en las etiquetas: son
// también el título de la barra superior y el tooltip del menú plegado. La secuencia numerada vive en el «Com funciona» del tablero
// (`FASES_EQUIP` en procesOferta.ts), que enlaza a cada entrada en este mismo orden.
const EQUIP: NavGrup[] = [
  { items: [{ to: '/equip/tauler', labelKey: 'nav.dashboard', icon: LayoutDashboard, end: true }] },
  {
    titolKey: 'nav.grp_operacio',
    items: [
      // Primero el camino entero: la pantalla guiada lleva un lote de punta a punta
      // (modelo asistido, §1bis). Las de debajo son sus paradas sueltas.
      // `barra: false` — el equipo tiene siete secciones y la barra de móvil admite cuatro.
      { to: '/equip/canalitzacio', labelKey: 'nav.canalitzacio', icon: Workflow, barra: false },
      { to: '/equip/ofertes', labelKey: 'nav.offers', icon: Package, comptador: 'ofertes' },
      { to: '/equip/aprovacions', labelKey: 'nav.approvals', icon: ClipboardCheck, comptador: 'aprovacions' },
      { to: '/equip/missatgeria', labelKey: 'nav.messaging', icon: MessageSquare, comptador: 'missatges', requereix: 'whatsapp' },
      { to: '/equip/albarans', labelKey: 'nav.albarans', icon: Truck, comptador: 'albarans' },
      // La vista global de lo que ha salido (punto 6.7, la hoja «Aprofitat» del ARA): una fila por
      // salida, indicadores y Excel. Al final del grupo: no es una parada del camino, es su
      // registro. `barra: false`, como las demás del equipo que no caben en la barra de móvil.
      { to: '/equip/entrades-sortides', labelKey: 'nav.entrades_sortides', icon: ArrowLeftRight, barra: false },
    ],
  },
  {
    titolKey: 'nav.grp_tancament',
    items: [
      // ANTES del Tancament: su coste de referencia es un prerrequisito (`cost.blocking_hint`).
      // Se llamó «Costos per quilo» hasta el 27-09-2026; ahora es el catálogo, con foto.
      { to: '/equip/productes', labelKey: 'nav.productes', icon: Apple, comptador: 'costos' },
      // «Projectes i subvencions» (fase 4 de diciembre, 30-11-2026): el catálogo al que se imputa
      // cada espigolada (feedback 4.1-4.2). Catálogo como Productes, y junto a él; los dos roles.
      // `barra: false`: la barra de móvil admite cuatro (§2).
      { to: '/equip/projectes', labelKey: 'nav.projectes', icon: FolderKanban, barra: false },
      { to: '/equip/tancament', labelKey: 'nav.tancament', icon: Calculator },
    ],
  },
  {
    titolKey: 'nav.grp_base',
    items: [
      // Una sola entrada desde 1C (plan 1, D1): el listado «Entitats» cubre los dos papeles.
      { to: '/equip/entitats', labelKey: 'nav.entitats', icon: Building2 },
      // «Interaccions i seguiment» (proceso 1.2): las interacciones de TODAS las fichas en un
      // sitio (las mismas filas de `notes_internes` que el hilo de cada ficha), con los
      // pendientes, el historial y las previsiones de producto. `barra: false`, como el resto.
      { to: '/equip/interaccions', labelKey: 'nav.interaccions', icon: NotebookPen, barra: false },
      // Papeleo POR ORGANIZACIÓN (la campaña va por fichas), no una etapa de la oferta.
      // Sin badge: los «per contrasignar» ya suman en Aprovacions.
      { to: '/equip/convenis', labelKey: 'nav.convenis', icon: FileSignature },
      // El diagnóstico va aquí y no en «Operació»: no es una parada del camino de una
      // oferta —no la bloquea ni la desbloquea—, es algo que se sabe de una organización,
      // como su convenio. `barra: false` por el mismo motivo que el resto del equipo: son
      // ocho secciones y la barra de móvil admite cuatro (§2).
      { to: '/equip/diagnostics', labelKey: 'nav.diagnostics', icon: ClipboardList, barra: false },
      // El Pla de Prevenció como expediente (fase 11): un servicio, aparte del diagnóstico.
      { to: '/equip/plans', labelKey: 'nav.plans', icon: ShieldCheck, barra: false },
    ],
  },
  {
    titolKey: 'nav.grp_sistema',
    items: [
      // Archivo técnico (PDF, envíos), no trabajo del lote.
      { to: '/equip/documents', labelKey: 'nav.documents', icon: FileText, comptador: 'documents' },
      { to: '/equip/configuracio', labelKey: 'nav.settings', icon: Settings2 },
    ],
  },
]

const PRODUCTOR: NavGrup[] = [
  {
    items: [
      { to: '/productor/inici', labelKey: 'nav.home', icon: Home, end: true },
      { to: '/productor/ofertes/nova', labelKey: 'nav.new_offer', icon: PlusCircle, barra: false },
      // `Sprout` y no `Package`: el panel del equipo ya usa `Package` para «Ofertes», y
      // con los dos menús a la vez el mismo icono dos veces no distingue nada.
      { to: '/productor/ofertes', labelKey: 'nav.my_offers', icon: Sprout, end: true, comptador: 'avisos_ofertes' },
      { to: '/productor/documents', labelKey: 'nav.my_documents', icon: FolderOpen, comptador: 'pendents_productor' },
    ],
  },
]

const RECEPTOR: NavGrup[] = [
  {
    items: [
      { to: '/receptor/mercat', labelKey: 'nav.market', labelBarraKey: 'nav.market_barra', icon: Store, end: true, comptador: 'mercat_noves' },
      { to: '/receptor/interessos', labelKey: 'nav.my_interests', icon: Handshake, comptador: 'avisos_interessos' },
      { to: '/receptor/historic', labelKey: 'nav.history', icon: History, barra: false },
      // «El meu impacte» (fase 10). Fuera de la barra de móvil: ya va al límite (§2).
      { to: '/receptor/impacte', labelKey: 'nav.impacte', icon: Leaf, barra: false },
      { to: '/receptor/documents', labelKey: 'nav.entity_documents', icon: Receipt, comptador: 'pendents_receptor' },
    ],
  },
]

/**
 * La ficha de la organización, FUERA de los dos paneles (16-09-2026).
 *
 * Estaba dentro de cada uno —«La meva explotació» en productor, «La meva entitat» en
 * receptor— y con doble rol eso daba dos entradas con dos nombres para una misma
 * organización. Ahora es una sola, con un nombre único, y se pinta después de todos los
 * paneles: no pertenece a ninguno, igual que la organización no es «de» un papel.
 *
 * ⚠️ NO la ve el equipo: opera en nombre de otros y no tiene organización propia. Quien la
 *    monta (`AppSidebar`) la añade solo si hay algún panel externo.
 */
export const ORGANITZACIO: NavGrup[] = [
  {
    items: [
      // `end: true` desde que hay una segunda entrada debajo: sin él, estar en
      // `/organitzacio/diagnostic` marcaría las DOS como activas.
      { to: '/organitzacio', labelKey: 'nav.my_org', icon: Building2, end: true, barra: false },
      // El diagnóstico de prevención (F2). Cuelga de la organización y no de un panel por
      // lo mismo que la ficha: una organización es una, y sus papeles son un detalle suyo
      // — con doble rol son dos diagnósticos, pero se entra por un solo sitio.
      { to: '/organitzacio/diagnostic', labelKey: 'nav.my_diagnostic', icon: ClipboardList, barra: false, paper: 'productor' },
      // El expediente de prevención, en solo lectura (fase 11): sección DISTINTA del diagnóstico.
      { to: '/organitzacio/pla', labelKey: 'nav.my_pla', icon: ShieldCheck, barra: false, paper: 'productor' },
      // «El meu perfil de recepció» (fase 9): lo que el receptor necesita y puede recibir.
      // Sustituye a su diagnóstico, que ya no existe.
      { to: '/organitzacio/perfil-recepcio', labelKey: 'nav.perfil_recepcio', icon: Inbox, barra: false, paper: 'entidad' },
    ],
  },
]

export function navPerRol(rol: Rol | null): NavGrup[] {
  switch (rol) {
    case 'intern': return EQUIP
    case 'productor': return PRODUCTOR
    case 'receptor': return RECEPTOR
    default: return []
  }
}

/** Entradas planas, para la barra inferior de móvil. */
export function itemsPlans(grups: NavGrup[]): NavItem[] {
  return grups.flatMap((g) => g.items)
}

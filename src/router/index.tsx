// Mapa de rutas. Dos mitades:
//
//   · Pública: landing, los dos accesos y el registro. No sabe nada de roles.
//   · Privada: todo lo demás, bajo RequireSessio, que es quien monta el contexto de rol.
//
// Dentro de la privada, prefijo por rol (`/equip`, `/productor`, `/receptor`) porque una
// misma cuenta puede tener varios paneles (doble rol productor+entidad, §12.16) y así
// la guarda es inequívoca y el enlace, compartible.
//
// Cada ruta declara en `handle` su título y, solo la Mensajería, `fullBleed` (gestiona su
// propio alto). El ANCHO no se declara: es uno solo para todas las pantallas, listados,
// detalles y formularios, y lo pone el shell (10-11-2026, AGENTS.md §2; el flag `ample`,
// que hacía anchos unos listados y dejaba estrecho todo lo demás, se retiró).

import { createBrowserRouter, Navigate } from 'react-router'
import AppShell from '../layout/AppShell'
import { ArrelApp, ArrelPerRol, RequireSessio, RoleGuard, SenseAcces } from '../routes/Comuns'
import Landing from '../routes/public/Landing'
import LoginUsuaris from '../routes/public/LoginUsuaris'
import LoginEquip from '../routes/public/LoginEquip'
import Registre from '../routes/public/Registre'
import Privacitat from '../routes/public/Privacitat'
import RestablirClau from '../routes/public/RestablirClau'
import Dashboard from '../components/Dashboard'
import Settings from '../components/Settings'
import { Ofertes } from '../routes/equip/Llistats'
import Entitats from '../routes/equip/Entitats'
import EntitatDetall, { RedireccioFitxa } from '../routes/equip/EntitatDetall'
import NovaEntitat from '../routes/equip/NovaEntitat'
import ImportaEntitats from '../routes/equip/ImportaEntitats'
import OfertaDetall from '../routes/equip/OfertaDetall'
import Missatgeria from '../routes/equip/Missatgeria'
import Documents from '../routes/equip/Documents'
import Albarans from '../routes/equip/Albarans'
import AlbaraDetall from '../routes/equip/AlbaraDetall'
import EntradesSortides from '../routes/equip/EntradesSortides'
import Interaccions from '../routes/equip/Interaccions'
import Canalitzacio from '../routes/equip/Canalitzacio'
import CanalitzacioDetall from '../routes/equip/CanalitzacioDetall'
import Confirmar from '../routes/public/Confirmar'
import Verificar from '../routes/public/Verificar'
import Signar from '../routes/public/Signar'
import SignarDocument from '../routes/public/SignarDocument'
import Consentiment from '../routes/public/Consentiment'
import Tancament from '../routes/equip/Tancament'
import TancamentDetall from '../routes/equip/TancamentDetall'
import Productes from '../routes/equip/Productes'
import ProducteDetall from '../routes/equip/ProducteDetall'
import Projectes from '../routes/equip/Projectes'
import Convenis from '../routes/equip/Convenis'
import ConveniDetall from '../routes/equip/ConveniDetall'
import CampanyaConvenis from '../routes/equip/CampanyaConvenis'
import ProductorDocuments from '../routes/productor/Documents'
import ReceptorDocuments from '../routes/receptor/Documents'
import Factura from '../routes/public/Factura'
import Aprovacions from '../routes/equip/Aprovacions'
import { ProductorInici, ProductorOfertes } from '../routes/productor/Ofertes'
import NovaOferta from '../routes/productor/NovaOferta'
import ProductorOfertaDetall from '../routes/productor/OfertaDetall'
import LaMevaOrganitzacio from '../routes/LaMevaOrganitzacio'
import Diagnostic from '../routes/Diagnostic'
import PerfilRecepcio from '../routes/PerfilRecepcio'
import PlaOrganitzacio from '../routes/PlaOrganitzacio'
import Plans from '../routes/equip/Plans'
import PlaDetall from '../routes/equip/PlaDetall'
import ReceptorImpacte from '../routes/receptor/Impacte'
import Diagnostics from '../routes/equip/Diagnostics'
import DiagnosticDetall from '../routes/equip/DiagnosticDetall'
import Mercat from '../routes/receptor/Mercat'
import { Historic, Interessos } from '../routes/receptor/Interessos'

export const router = createBrowserRouter([
  {
    element: <ArrelApp />,
    children: [
      // ── Pública ──
      { path: '/', element: <Landing /> },
      { path: '/login', element: <LoginUsuaris /> },
      { path: '/admin', element: <LoginEquip /> },
      { path: '/registre', element: <Registre /> },
      { path: '/confirmar/:token', element: <Confirmar /> },
      { path: '/factura/:token', element: <Factura /> },
      { path: '/signar/:token', element: <Signar /> },
      // La firma de un documento —certificado o albarán— por el enlace del correo (05-11-2026):
      // sin cuenta, por token, como `/signar/:token`.
      { path: '/signar-document/:token', element: <SignarDocument /> },
      // El consentimiento RGPD que pide el equipo por correo (04-11-2026): sin cuenta, por token.
      { path: '/consentiment/:token', element: <Consentiment /> },
      // Verificación de un certificado (F4). Pública sin matices: quien llega es un
      // tercero sin cuenta —un ayuntamiento, quien revisa una subvención— que ha
      // escaneado el código del PDF o ha pulsado el sello de una web. Lo único que
      // «autoriza» es conocer el código, igual que en `/confirmar` lo hace el token.
      { path: '/verificar/:codi', element: <Verificar /> },
      { path: '/restablir', element: <RestablirClau /> },
      // La política de privacidad (27-10-2026): la enlazan las casillas RGPD del alta.
      { path: '/privacitat', element: <Privacitat /> },

      // ── Privada ──
      {
        element: <RequireSessio />,
        children: [
          { path: '/panell', element: <ArrelPerRol /> },
          { path: '/sense-acces', element: <SenseAcces /> },
          {
            element: <AppShell />,
            children: [
              // Fuera de los tres paneles a propósito: una organización no es «de» un
              // papel, y con doble rol una sola entrada evita dos nombres para lo mismo.
              {
                path: '/organitzacio',
                element: <LaMevaOrganitzacio />,
                handle: { titleKey: 'nav.my_org' },
              },
              // El diagnóstico de prevención (F2). Cuelga de `/organitzacio` y no de un
              // panel por lo mismo que la ficha: con doble rol son dos diagnósticos, pero
              // se entra por un solo sitio.
              {
                path: '/organitzacio/diagnostic',
                element: <Diagnostic />,
                handle: { titleKey: 'nav.my_diagnostic' },
              },
              // El Pla de Prevenció de la organización, en solo lectura (fase 11).
              {
                path: '/organitzacio/pla',
                element: <PlaOrganitzacio />,
                handle: { titleKey: 'nav.my_pla' },
              },
              // «El meu perfil de recepció» (fase 9): las preferencias del receptor.
              {
                path: '/organitzacio/perfil-recepcio',
                element: <PerfilRecepcio />,
                handle: { titleKey: 'nav.perfil_recepcio' },
              },
              {
                path: '/equip',
                element: <RoleGuard rol="intern" />,
                children: [
                  { index: true, element: <Navigate to="/equip/tauler" replace /> },
                  { path: 'tauler', element: <Dashboard />, handle: { titleKey: 'nav.dashboard' } },
                  // El ciclo guiado va ANTES de Ofertes, como en el menú: es el camino
                  // entero, y las demás pantallas son sus paradas.
                  { path: 'canalitzacio', element: <Canalitzacio />, handle: { titleKey: 'nav.canalitzacio' } },
                  { path: 'canalitzacio/:id', element: <CanalitzacioDetall />, handle: { titleKey: 'nav.canalitzacio' } },
                  { path: 'ofertes', element: <Ofertes />, handle: { titleKey: 'nav.offers' } },
                  { path: 'ofertes/:id', element: <OfertaDetall />, handle: { titleKey: 'nav.offers' } },
                  { path: 'aprovacions', element: <Aprovacions />, handle: { titleKey: 'nav.approvals' } },
                  // Las rutas de antes de 1C (plan 1, D1): el listado de productores es el de
                  // entidades filtrado por papel; una ficha de productor es la de su organización
                  // (`EntitatDetall` resuelve un id de ficha y redirige).
                  { path: 'productors', element: <Navigate to="/equip/entitats?rol=ofertant" replace /> },
                  { path: 'productors/nou', element: <Navigate to="/equip/entitats/nova?rol=ofertant" replace /> },
                  { path: 'productors/:id', element: <RedireccioFitxa /> },
                  { path: 'entitats', element: <Entitats />, handle: { titleKey: 'nav.entitats' } },
                  // «Nova entitat» en dos pasos (plan 1, 1B): buscar antes de dar de alta.
                  { path: 'entitats/nova', element: <NovaEntitat />, handle: { titleKey: 'nav.entitats' } },
                  { path: 'entitats/importa', element: <ImportaEntitats />, handle: { titleKey: 'nav.entitats' } },
                  // La ficha ÚNICA por organización (1C): `:id` es el de la organización; un id de
                  // ficha de antes se resuelve y redirige.
                  { path: 'entitats/:id', element: <EntitatDetall />, handle: { titleKey: 'nav.entitats' } },
                  // «Interaccions i seguiment» (proceso 1.2): `?vista=pendents|historial|previsions`.
                  { path: 'interaccions', element: <Interaccions />, handle: { titleKey: 'nav.interaccions' } },
                  { path: 'missatgeria', element: <Missatgeria />, handle: { titleKey: 'nav.messaging', fullBleed: true } },
                  { path: 'documents', element: <Documents />, handle: { titleKey: 'nav.documents' } },
                  { path: 'albarans', element: <Albarans />, handle: { titleKey: 'nav.albarans' } },
                  { path: 'albarans/:id', element: <AlbaraDetall />, handle: { titleKey: 'nav.albarans' } },
                  // «Entrades i sortides» (punto 6.7): una fila por salida, el resumen y el Excel.
                  // `?pestanya=sortides|resum|envasos|espigolades`, `?per=`, `?canalitzacio=` (la ficha
                  // de una salida) y `?espigolada=` (la de una espigolada) en la URL.
                  { path: 'entrades-sortides', element: <EntradesSortides />, handle: { titleKey: 'nav.entrades_sortides' } },
                  // «Espigolades» se retiró el 25-11-2026 (fase 3): una espigolada es una oferta de
                  // donación más. Los enlaces guardados (la lista, `nova` y `:id`) van a Ofertes.
                  { path: 'espigolades/*', element: <Navigate to="/equip/ofertes" replace /> },
                  { path: 'tancament', element: <Tancament />, handle: { titleKey: 'nav.tancament' } },
                  { path: 'tancament/:id', element: <TancamentDetall />, handle: { titleKey: 'nav.tancament' } },
                  { path: 'productes', element: <Productes />, handle: { titleKey: 'nav.productes' } },
                  { path: 'productes/:nom', element: <ProducteDetall />, handle: { titleKey: 'nav.productes' } },
                  // «Projectes i subvencions» (fase 4 de diciembre, 30-11-2026): el catálogo al que se
                  // imputa cada espigolada. Las espigolades en sí viven en «Entrades i sortides»
                  // (`?pestanya=espigolades`), no aquí.
                  { path: 'projectes', element: <Projectes />, handle: { titleKey: 'nav.projectes' } },
                  // «Costos per quilo» se llamó así hasta el 27-09-2026: hay enlaces guardados.
                  { path: 'costos', element: <Navigate to="/equip/productes" replace /> },
                  { path: 'convenis', element: <Convenis />, handle: { titleKey: 'nav.convenis' } },
                  { path: 'convenis/campanya', element: <CampanyaConvenis />, handle: { titleKey: 'nav.convenis' } },
                  { path: 'convenis/:id', element: <ConveniDetall />, handle: { titleKey: 'nav.convenis' } },
                  { path: 'diagnostics', element: <Diagnostics />, handle: { titleKey: 'nav.diagnostics' } },
                  // `:tipus` decide el cuestionario y la tabla de la ficha; la pantalla lo
                  // valida antes de llamar a nada, para que una URL a mano no acabe en un
                  // `22023` de la RPC.
                  { path: 'diagnostics/:tipus/:id', element: <DiagnosticDetall />, handle: { titleKey: 'nav.diagnostics' } },
                  { path: 'plans', element: <Plans />, handle: { titleKey: 'nav.plans' } },
                  { path: 'plans/:id', element: <PlaDetall />, handle: { titleKey: 'nav.plans' } },
                  { path: 'missatgeria/:phone', element: <Missatgeria />, handle: { titleKey: 'nav.messaging', fullBleed: true } },
                  { path: 'configuracio', element: <Settings />, handle: { titleKey: 'nav.settings' } },
                ],
              },
              {
                path: '/productor',
                element: <RoleGuard rol="productor" />,
                children: [
                  { index: true, element: <Navigate to="/productor/inici" replace /> },
                  { path: 'inici', element: <ProductorInici />, handle: { titleKey: 'nav.home' } },
                  { path: 'ofertes', element: <ProductorOfertes />, handle: { titleKey: 'nav.my_offers' } },
                  { path: 'ofertes/nova', element: <NovaOferta />, handle: { titleKey: 'nav.new_offer' } },
                  { path: 'ofertes/:id', element: <ProductorOfertaDetall />, handle: { titleKey: 'nav.my_offers' } },
                  // `key` explícita: los dos «perfil» tienen la misma forma de match y sin
                  // ella React reutiliza la instancia entre paneles, arrastrando el estado
                  // de la organización anterior.
                  { path: 'documents', element: <ProductorDocuments />, handle: { titleKey: 'nav.my_documents' } },
                  // La ficha vive ahora en `/organitzacio`, fuera de los paneles. Estas
                  // dos rutas se quedan como redirección: hay enlaces y marcadores hechos.
                  { path: 'perfil', element: <Navigate to="/organitzacio" replace /> },
                ],
              },
              {
                path: '/receptor',
                element: <RoleGuard rol="receptor" />,
                children: [
                  { index: true, element: <Navigate to="/receptor/mercat" replace /> },
                  { path: 'mercat', element: <Mercat />, handle: { titleKey: 'nav.market' } },
                  { path: 'interessos', element: <Interessos />, handle: { titleKey: 'nav.my_interests' } },
                  { path: 'historic', element: <Historic />, handle: { titleKey: 'nav.history' } },
                  { path: 'impacte', element: <ReceptorImpacte />, handle: { titleKey: 'nav.impacte' } },
                  { path: 'documents', element: <ReceptorDocuments />, handle: { titleKey: 'nav.entity_documents' } },
                  { path: 'perfil', element: <Navigate to="/organitzacio" replace /> },
                ],
              },
            ],
          },
        ],
      },

      // Ruta desconocida → landing. Con sesión, la landing reenvía sola a /panell.
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
])

# AGENTS.md §8 — 8. Reglas de negocio

> Detalle de la sección 8 de `AGENTS.md` (partido el 02-11-2026 para que el canónico quepa en el contexto).
> `AGENTS.md` conserva lo vigente en forma compacta; aquí está la referencia completa, con su historia.
> Se lee bajo demanda, cuando una tarea toca esta parte. Las citas «AGENTS.md §8» del código apuntan aquí.

## 8. Reglas de negocio

> ⚠️ **Envío real ACTIVADO en remoto** (`WHATSAPP_ENVIO_REAL=true`, 2026-07-22). El interruptor
> (env var) gobierna el único punto que llama a la Graph API (`enviar()` en `_shared/whatsapp.ts`):
> solo si vale exactamente `"true"` sale algo. En remoto ya lo está, así que **sí se contacta con
> Meta**; sin el secreto, o con cualquier otro valor, se **simula** (`status='simulat'`). Lo que evita el desastre en
> remoto es que el número **sigue en el entorno de test de Meta**: Meta solo entrega a los ≤5
> verificados (los de `meta_test_recipients`); el resto lo rechaza con `131030`. **Aviso: si el
> número pasa a producción con el interruptor en `true`, enviaría a TODOS** — revisar lista y flujo
> antes. Afecta a TODO: intake, recordatorios, ALTA/BAJA y ofertas a entidades. Para volver a
> simular: `supabase secrets set WHATSAPP_ENVIO_REAL=false`. El webhook siempre recibe.

### Las notas internas nunca salen por ningún canal (plan 1, rebanada 1F, 02-11-2026)

🔴 `notes_internes` (§4) es el CRM del equipo: lo que se habla por teléfono, en una visita o por
WhatsApp con una entidad. **No sale por ningún canal**: ni correo, ni WhatsApp, ni documento, ni aviso,
ni la ficha del actor («La meva organització»). Ninguna Edge Function ni plantilla la lee, y la RLS
(`es_intern()`) se lo esconde a cualquier cuenta externa. Si un día una función necesitara leerla (con
`service_role`, que se salta la RLS), es una decisión de negocio que cambia esta regla, no un detalle.

**Única excepción (Carles, 01-12-2026): la exportación de Interaccions.** El equipo puede descargar a mano el listado
(Excel o PDF) con el texto de las notas: se genera en el navegador (sin Edge Function, sin envío ni almacenamiento), solo
la sesión del equipo lee las RPC (`es_intern`), pide confirmación antes (`BotonsExporta usIntern`) y lleva la marca
«ÚS INTERN · conté notes internes · no compartir amb entitats» en la primera fila del Excel, el pie de cada página del PDF
y el nombre del fichero (`US-INTERN-…`). Cualquier otra salida sigue prohibida.

### Interruptores de notificaciones: el general, el correo y WhatsApp (27-10-2026)

**Tres interruptores en Configuració › Notificacions, solo para el super_admin**: el **general**
(`notificacions_actives`), el **correo** (`email_activo`) y el de **WhatsApp** de abajo. El canal
EFECTIVO es «general Y canal», y así lo devuelven todos los helpers (SQL `email_activo()`/`whatsapp_activo()`,
Deno `canalsActius()`/`whatsappActivo()`, contexto `useCanals()`).
- **Apagar el general apaga los dos canales; encenderlo no los enciende**: se activan uno a uno.
  Lo impone la base (`fixar_notificacions`, `fixar_canal_notificacio`, §4bis), no la pantalla.
- **Cortan TODA comunicación operativa**, automática o pulsada por alguien (también el super_admin):
  ofertas, avisos, recordatorios, documentos con su PDF, enlaces de firma y de confirmación, el código
  de la firma asistida, la confirmación de oferta y los mensajes manuales.
- 🔴 **No cortan lo TRANSACCIONAL**: el acceso y la bienvenida al aprobar o crear un alta
  (`enviar-acceso`) y la recuperación de contraseña. Es una opción explícita de `sendEmail(…, traza,
  { transaccional: true })` que pasan **solo** esas dos funciones; `enviar-email` no puede, porque su
  propósito viene del cliente. Los gates de prueba (§8) siguen aplicando.
- **El correo de «Dona-li accés» (`donar-acces`, plan 1 1D, 02-11-2026) NO es transaccional**, por
  decisión del plan (§4 de 1D): con el correo apagado la función contesta 409 `correu_desactivat` **antes
  de crear nada**, y el botón sale gris con el motivo (`motiuCanal`). Con el modo test encendido solo da
  acceso a organizaciones cuyas fichas activas sean todas `es_test` (403 `no_test_user`). `sendEmail()` lo
  vuelve a mirar al enviar, y si entonces corta, se deshace todo (§9).
- **Un solo punto de corte por canal**: `sendEmail()` (correo) y `enviar()` (WhatsApp). Cortado,
  devuelve `ok:false`, `status 503`, `desactivado:true` y el código `email_desactivat` o
  `notificacions_desactivades` —nunca un simulado, por lo mismo que §8 explica del de WhatsApp— y lo
  traza en `documento_envios` con estado **`desactivat`**. Sin `traza`, falla cerrado.
- **Por llamador**: `enviar-avis` marca el aviso y **no lo reintenta** (al reactivar no sale una
  avalancha; el aviso sigue en la campana); `recollides-programades` con el correo apagado **no
  renueva los tokens** (`recordar_confirmacions_recollida`), porque dejaría muerto el enlace que la
  persona ya tiene; `generar-documento` genera el PDF y lo deja `desactivat` (se reenvía después desde
  Documents); `enlace-publico` `enviar_codi` responde 503; `decidirCanal()` recibe `email_activo` y
  `notificacions_actives` y devuelve `cap` con el motivo del interruptor, no «sense_canal».
- **La interfaz**: un apartado de un canal apagado desaparece (Missatgeria es WhatsApp: menú, barra,
  ruta —que vuelve al tablero—, KPI y cola del tablero, con `NavItem.requereix` y `filtraPerCanals`);
  **excepción (03-11-2026, decisión de Carles): en el listado «Entitats», «Missatge» y «Correu»
  desaparecen** con su canal apagado (o con todas las notificaciones apagadas), en vez de quedar
  grises: es una tabla de cientos de filas y un botón gris por fila solo ocupa sitio. «Correu» (icono
  `Mail`, «Envia un correu») sigue gris, con motivo, si la organización no tiene correo; «Missatge»
  (`MessageCircle`, «Envia un WhatsApp»), gris si no tiene teléfono. Fuera de ese listado,
  un botón que envía se queda gris con el motivo (`BotoAmbMotiu`, `motiuCanal()` de `lib/canals.ts`):
  «Correu» y «Enviar» de la oferta, «Envia un correu», enviar el enlace del convenio, la tanda de la
  campaña, «Reenvia». Emitir documentos no se bloquea (acto legal): `AvisCorreuDesactivat` avisa en el
  cierre y en el certificado a demanda, y la contrafirma lo dice en su confirmación. «Marcar entregat»
  sigue funcionando y dice que los enlaces no se han enviado. Aprobar un alta no cambia (transaccional).
  En el panel externo, el menú de la persona y la ficha solo ofrecen los canales encendidos.
- ✅ **Probado en el clon** (27-10-2026): reglas de la RPC, `enviar-email` → 503 y traza `desactivat`,
  `enviar-acceso` sale (simulado) con todo apagado, y la E2E `tests/e2e/notificacions.e2e.ts`.
- ✅ **Publicado el 27-10-2026** (`7a5f9b2`): migraciones, las 20 funciones (17 con bundle nuevo,
  `alta-assistida` nueva) y el frontend. En producción los tres interruptores quedan **encendidos**; CORS de
  `alta-assistida` correcto, `registro` rechaza un alta sin privacidad y `generar-documento` sigue generando
  (PDF de prueba de 123.610 bytes, retirado después).
- **Estado en producción (04-11-2026): los tres interruptores APAGADOS** (general, correo y
  WhatsApp), visto en Configuració › Notificacions; lo decide Carles. Con ellos apagados, la ficha
  de una entidad no puede pedir el RGPD ni mandar el convenio por correo, así que el botón pasa a
  **«Copia l’enllaç»** (`components/fitxa/EnllacPerCopiar`): se acuña el mismo enlace
  (`crearEnllacConsentiment` / `crearEnllacConveni`, sin `enviar-email`) y se da el texto con el
  enlace para pegarlo en un correo propio. La respuesta de la persona queda registrada igual. Es
  el mismo criterio que los mensajes para copiar del modo autónomo (§6ter). Desde el mismo día
  conviven con el envío manual (siguiente apartado): el botón de correo vuelve a funcionar, con
  confirmación, y «Copia l’enllaç» queda al lado.

### Automático y manual: qué cortan los interruptores (04-11-2026, decisión de Carles)

🔴 **Desactivar las notificaciones corta todo lo que sale de forma AUTOMÁTICA**: triggers, jobs
(`pg_cron`), avisos, recordatorios, el PDF que `generar-documento` manda al generarse, el correo
que acompaña a «Marcar entregat»… **Unos pocos envíos que alguien del equipo lanza a mano con un
botón SÍ salen, si lo acepta en el momento.** El porqué: con las notificaciones apagadas en
producción (para que nada salga solo mientras se prueba), el equipo se quedaba sin poder pedir un
consentimiento o mandar un albarán, que son actos deliberados de una persona.

La lista es **cerrada** y la elige Carles (no se amplía sin preguntarle):

| Botón | Dónde | Cómo sale |
| --- | --- | --- |
| «Demana el consentiment per correu» | Gestió interna de la ficha | `enviar-email`, propósito `consentiment_rgpd` |
| «Envia’l per correu per signar» | Documentació › Convenis de la ficha y detalle del convenio | `enviar-email`, propósito `firma_conveni` |
| «Reenvia» | Documents (las dos pestañas) | `reenviar-documento` con `manual` |
| «Dona-li accés» / «Torna a enviar» y la casilla de «Nova entitat» | Contacte i accés | `donar-acces` con `manual` |
| «Envia per correu» del albarán | Detalle del albarán | `enviar-albara` (nueva) con `manual` |

**No** entran, y con las notificaciones apagadas siguen en gris: la campaña masiva de convenios,
la oferta por correo y el correo libre a una entidad (`DialegCorreu`).

Cómo funciona:
- **Un solo punto decide**: `sendEmail(…, traza, { manual: true })` (`_shared/resend.ts`) se salta
  los dos interruptores (general y correo) y **mantiene el modo test**; la lista blanca y los
  documentos de prueba los siguen mirando los llamadores, como siempre. La traza de
  `documento_envios` lleva `funcion = '<funció>:manual'`, así que lo que salió a mano con las
  notificaciones apagadas se puede auditar.
- **`enviar-email` no se fía del cliente**: acepta `manual: true` solo si el propósito está en
  `PROPOSITS_MANUALS` (`_shared/enviamentManual.ts`, puro, con test); con otro, lo ignora y el
  correo se corta (503). Las funciones propias (`reenviar-documento`, `donar-acces`,
  `enviar-albara`) leen `manual` del cuerpo; las tres exigen equipo (y `donar-acces`, `pot_aprovar`).
  Sin `manual`, todas se comportan como antes (compatible con el frontend publicado).
- **El cliente pregunta siempre**: `acceptaEnviament(confirma, t, motiuCorreu, base?)`
  (`src/lib/enviamentManual.ts`). Con el correo encendido, la confirmación propia del botón (o
  ninguna) y sin `manual`; apagado, siempre un diálogo con el aviso «Les notificacions estan
  apagades… sortirà igualment perquè l’envies tu» y, si se acepta, `manual: true`. Los botones ya no
  salen grises por el interruptor; solo por falta de correo u otros motivos propios.
- **Añadir un envío manual**: un propósito nuevo en `PROPOSITS_MANUALS` (si va por `enviar-email`)
  o `manual` en la función propia, el botón con `acceptaEnviament`, una línea en esta tabla y en
  AGENTS.md §8. Nunca para algo que se dispare solo o en masa.
- E2E: `tests/e2e/enviament-manual.e2e.ts` (oferta cortada aunque diga `manual`; convenio, reenvío y
  albarán, conciliado y entregado, con el correo apagado). Desde el circuito de firma (05-11-2026), un albarán
  que espera la firma con trazo abre el diálogo con la casilla «Inclou l’enllaç per signar» **marcada** y entonces
  sale por `reenviar-documento:manual` con un enlace `firma_document`; la prueba la desmarca para seguir probando
  `enviar-albara:manual` (estuvo en rojo hasta el 17-11-2026 por no saberlo: era la prueba, no la aplicación).

### Interruptor global `whatsapp_activo` (14-09-2026)

**El super_admin puede apagar WhatsApp en toda la plataforma** desde Configuración
(`app_settings.whatsapp_activo`, §4). Apagado: **no sale ni un mensaje** por WhatsApp —intake,
recordatorios, ALTA/BAJA, ofertas, accesos— y todo lo que tiene equivalente sale por correo (§8bis).

**Por qué no servía ninguno de los interruptores que ya había.** `WHATSAPP_ENVIO_REAL` es un
secreto de entorno (no lo toca nadie desde el panel) y, sobre todo, **simula devolviendo
`ok:true`**: ningún respaldo a correo se dispara y el mensaje se pierde en silencio. `test_mode`
decide **a quién** se envía, no **por dónde**.

| Capa | Qué hace con el interruptor apagado |
| --- | --- |
| `_shared/gate.ts` `whatsappActivo()` | La lectura. Fail-safe **encendido** (§4) |
| `_shared/canal.ts` `decidirCanal()` | `whatsapp_activo: false` → `whatsappPosible = false` y motivo `whatsapp_desactivat`; el resto de la cascada es la de siempre (§8bis) |
| `_shared/whatsapp.ts` `enviar()` | **Último cierre**: `503 {code:'whatsapp_desactivat'}` |
| `whatsapp-webhook` | Registra el entrante y abre la ventana; **no contesta nada** (§5) |
| `whatsapp-send` | `503 whatsapp_desactivat` **antes** de los gates de destinatario |
| `intake-recordatorios` | No-op, y el job de `pg_cron` ni la despierta (`disparar_recordatorios_intake()` lo comprueba en SQL) |
| `priorizar-entidades` / `enviar-acceso` | Pasan el flag a `decidirCanal()`; el sobre lleva `whatsapp_actiu` |
| Frontend | Lo recibe en `get_my_session_context()` (`useWhatsappActiu()`): botones de WhatsApp ocultos, composer bloqueado, lista de Meta atenuada |

⚠️ **`enviar()` devuelve `ok:false`, NO un simulado**, y ahí está todo el mecanismo: con `ok:true`
el intake avanzaría de paso sin haber preguntado nada (deuda 3), `enviar-acceso` no caería a correo
y el panel daría por enviada una oferta que nadie ha recibido.

✅ **Ejercitado en producción el 14-09-2026**, apagando y volviendo a encender desde la sesión del
super_admin. Lo medido, con el mismo envío en los dos estados: encendido, `whatsapp-send` responde
`403 no_test_user` (el gate del destinatario); apagado, **`503 whatsapp_desactivat`** —o sea que el
interruptor corta **antes**, como dice el orden de más abajo—. `priorizar-entidades` pasa a
`whatsapp_actiu: false` y el motivo de canal de cada entidad cambia de `telefon_no_mobil` a
`whatsapp_desactivat`. `get_my_session_context()` devuelve `whatsapp_actiu: false`, que es lo que
apaga los botones del panel. Y **ni un `wa_messages` nuevo** en toda la prueba. Dos cosas más que
quedaron comprobadas de paso: un `admin` que no es super_admin recibe **200 con cero filas
afectadas** al intentar escribir la clave (así deniega un `update` la RLS, §12.48), y el cambio es
**inmediato en los dos sentidos** sin redesplegar ni cerrar sesiones —los isolates calientes
obedecieron al instante—, que es justo lo que compra leerlo sin caché (§12.93).

⚠️ **No se registra nada en `wa_messages` al cortar.** Un corte nuestro no es un rechazo de Meta:
una fila `status='error'` pintada en rojo mandaría al equipo a diagnosticar un token que está
perfectamente (§8ter). Queda un `console.warn`.

⚠️ **Se lee en cada envío, sin caché**, a propósito: una caché de unos segundos dejaría a los
isolates calientes enviando después de apagarlo, que es exactamente lo que promete no pasar. El
coste es una lectura por clave primaria de una tabla de tres filas, y solo en el camino de salida.

⚠️ **El precio, y hay que verlo ANTES de pulsar**: las fichas con móvil y **sin correo** quedan
incontactables (`canal: 'cap'`). La confirmación de Configuración cuenta cuántas son
(`fitxesSenseCorreuAmbTelefon()`). Y el **intake conversacional no tiene equivalente por correo**
—no hay sesión de intake sin WhatsApp—: la vía para publicar es el panel del productor
(`crear-oferta`), que ya existía y no toca WhatsApp en ningún punto.

**Lo que gana el correo** para cubrir los momentos que eran solo de WhatsApp: el correo de la
oferta lleva botón **«Mostra interès»** a `/receptor/mercat` (donde `manifestar_interes()` cae en la
misma cola de aprobación); `crear-oferta` manda la **confirmación de oferta registrada** con su
referencia (`proposito='oferta_confirmacio'`), que es lo que el intake manda por WhatsApp; y las
fichas y los listados del equipo tienen **«Envia un correu»** (`DialegCorreu`), que sustituye a la
mensajería manual y queda en `documento_envios` (`proposito='missatge'`).

**Reglas de envío** (decisión D1 del manual; implementadas en `whatsapp-send`; se evalúan
antes del interruptor de arriba, así que en modo PoC un envío bloqueado por regla ni siquiera
llega a simularse):

| Tipo | Condición | Si no se cumple | Por qué |
| --- | --- | --- | --- |
| cualquiera | que no se haya dado de baja (`opt_out_at` ≤ `opt_in_at`) | `403 opt_out` | Escribió BAIXA: no se le escribe nada hasta que vuelva a escribir ALTA |
| `text` | ventana de 24 h abierta (`last_inbound_at` < 24 h) | `409 window_closed` | Es una respuesta de servicio; **no** requiere opt-in |
| `template` | `opt_in = true` | `403 no_opt_in` | La iniciamos nosotros: requiere consentimiento (RGPD + Meta) |

Contacto inexistente → `404 unknown_contact`. Sin sesión válida → `401 unauthorized`.

⚠️ **Orden real de las comprobaciones en `whatsapp-send`**: los gates `403` van **antes** que el
`404`/`409` de esta tabla. Secuencia: `exigirEquipo` (`401`) → validación de campos (`400`) →
**interruptor global (`503 whatsapp_desactivat`)** → gate
`es_test` (`403 no_test_user`) → gate `meta_test_recipients` (`403 no_test_recipient`) → contacto
inexistente (`404`) → ventana/opt-in (`409`/`403`). Un destinatario existente pero no-test recibe
`403`, nunca llega al `404`.

**Modo test global + gate `es_test`** — **fuente de verdad de la app** para permitir el envío,
**independiente de la fase de Meta**. Un interruptor global, **`app_settings.test_mode`** (default
`'true'`, editable desde **Configuració › Notificacions** como «Destinataris», §6ter), decide si se aplica el gate: con el **modo test
ACTIVADO** solo se envía a los usuarios `es_test`; **apagado**, a todos (producción). `es_test` (bool en
`productores` y `entidades`, `20260723110000_es_test.sql`) marca quién puede recibir; se edita por ficha
(CRUD) y decide los listados y los botones del panel. El gate vive en `_shared/gate.ts` (`modoTestActivo`,
`esTelefonoTest`, `esEmailTest`, `esCuentaPermitida`) y se aplica en **seis** sitios: el **webhook** (no
responde a quien no sea `es_test`), **whatsapp-send** y **enviar-email** (`403 no_test_user`),
**intake-recordatorios** (salta a los no-test) y —desde el 30-07-2026— **`enviar-acceso`** y
**`recuperar-password`**. Cubre **todo**: ofertas, intake, recordatorios, ALTA/BAJA, accesos y resets, por
WhatsApp y correo.
**Fail-safe**: si `test_mode` falta o no se puede leer, se trata como ACTIVADO (no se envía a no-test).
Sobrevive al paso a producción de Meta: al vaciar `meta_test_recipients`, el modo test sigue filtrando.
Se arrancó con `test_mode='true'` y `es_test=true` a quienes ya estaban en las whitelists. Solo el
`super_admin` puede togglear `test_mode` (§4bis): apagarlo es sensible y la UI pide confirmación.

⚠️ `esEmailTest` mira **productores y entidades** (antes solo entidades): con el correo como canal por
defecto (§8bis), mirar solo una tabla dejaba sin poder recibir nada a un productor de prueba sin WhatsApp.

🔴 **Revisado entero el 27-10-2026, antes de una importación masiva de productores y receptoras.**
- **Los quince puntos de envío aplican el gate**: `whatsapp-send`, `enviar-email`, `enviar-avis` (la
  ficha `es_test`), el webhook, `intake-recordatorios`, `recollides-programades` (correo y WhatsApp),
  `recordatorios-documentales` (enlaces y facturas), `generar-documento`/`reenviar-documento`
  (`envia-document.ts`), la confirmación de oferta (`correu-oferta.ts`, también la del intake),
  `enlace-publico` (código de firma y aviso de rechazo) y, transaccionales, `enviar-acceso` y
  `recuperar-password` (`esCuentaPermitida`).
- 🔴 **Y ahora también en las dos únicas puertas de salida**, como red para el envío que se olvide del
  gate: `enviar()` (WhatsApp) y `sendEmail()` (correo) devuelven `ok:false` con `no_test_user` si el
  modo test está activo y el destinatario no es `es_test`. Pasan el buzón del equipo (`bustiaEquip`) y
  lo **transaccional** (`sendText(…, { transaccional: true })` del código de acceso,
  `sendEmail(…, { transaccional: true })`), que filtra `esCuentaPermitida`.
- 🔴 **Fallo cerrado ese día**: `esEmailTest` y `esCuentaPermitida` pasaban el correo a `ilike` sin
  escapar, y el `_` vale por cualquier carácter: `joan_puig@x.cat` casaba con una ficha de prueba
  `joan.puig@x.cat`, o sea que un correo real podía pasar por «de prueba». Ahora `patroLiteral()`.
- **Insertar fichas no dispara nada**: los únicos triggers de `productores`/`entidades` son
  organización, municipio y NIF. Ningún job actúa sobre una ficha sin ofertas, enlaces ni avisos.
  `import-ara.ts` no escribe `es_test` ni `opt_in`, así que las fichas importadas nacen `false`.
- **Abrir a todos** («Tots els usuaris») exige el general encendido y pide confirmar con la cifra de
  fichas que no son de prueba (`fitxesNoProva()`); volver a «solo prueba» no pide nada.

**Gate de cuenta** (`esCuentaPermitida`) — los correos de **acceso** y de **recuperación de contraseña**
no van a un productor ni a un receptor, sino a alguien con credenciales de la plataforma, así que `es_test`
no les aplica directamente. Con el modo test activo pasa quien sea **equipo interno** (tiene fila en
`usuario_roles`) **o** esté vinculado por `membresias` a una organización `es_test`. El equipo interno pasa
siempre **a propósito**: dejarlos sin poder recuperar su contraseña los bloquearía fuera de la aplicación
que administran, y para recibir algo hay que tener ya una cuenta con un rol concedido a mano.
`recuperar-password` es **pública** (`--no-verify-jwt`), así que sin este gate cualquiera podría provocar
un correo nuestro a cualquier dirección con cuenta; sigue respondiendo el 200 genérico de siempre, que no
revela si el correo existe ni si pasó el gate.

**Barrera del modo prueba de un documento** (`destinatariosPrueba` en `_shared/gate.ts`, fase 4) —
con `documentos.modo = 'prueba'` solo pasan las direcciones de una organización `es_test` y el buzón
`parametros_documentales.email_equipo`, **aunque `test_mode` esté apagado**. Y esa es toda la
cuestión: el modo test global se apaga el día que Redestina sale a producción, pero los cierres de
prueba se siguen ensayando **cada diciembre**, así que un resumen o un certificado de ensayo no
puede llegar nunca a un donante real. Es la **segunda** barrera —`cierre_destinatario()` en SQL ya
elige a quién se escribe—, y su fail-safe es el de siempre: si no se puede leer el buzón del equipo,
esa dirección se bloquea.

**Gate de la lista de test de Meta** (segunda barrera, requisito técnico del entorno de test): si
`meta_test_recipients` tiene alguna fila y el destinatario **no** está en ella →
`403 no_test_recipient`. Si la tabla está **vacía**, no restringe (§4). Es defensa en
profundidad: la UI ya desactiva el botón, pero el servidor corta aunque la UI fallara. Es
**independiente** del interruptor `WHATSAPP_ENVIO_REAL`: el gate limita **a quién** se podría
enviar; el interruptor, si sale **algo** (hoy, no).

Consecuencia práctica: se puede responder a cualquiera que escriba espontáneamente aunque no
tenga opt-in, pero no iniciar una conversación sin consentimiento.

### El correo con el enlace de firma es manual (05-11-2026)

«Envia per correu» de un CD, CR, REC o ENT pendiente de firma puede llevar la casilla «Inclou l'enllaç
per signar en línia»: entonces sale por `reenviar-documento {manual:true, amb_enllac_signatura:true}`,
que acuña el enlace de 30 días (`preparar_enviament_signatura`) y lo pone en el botón del correo. Entra
en la **lista cerrada de lo manual** de §8: sale aunque las notificaciones estén apagadas, con la
confirmación de quien pulsa, y con las barreras del modo test. REC y ENT solo se envían por esta vía
con enlace. ⚠️ El enlace se acuña (y el anterior de correo se revoca) **antes** de saber si el correo pasa
los gates (deuda 159). La firma en sí nunca manda correo: el aviso `document_signat` al cerrar es
automático y respeta los interruptores.


### El diagnóstico y las ofertas hablan el mismo idioma (Plan 2, A3, 10-11-2026)

Desde A3 (`20270522100000`, D7) los excedentes del diagnóstico usan **los catálogos de la oferta**: la causa es
`causas.codigo` (el mismo que `excedentes.causa_codigo`; nombre en catalán `nombre`, en castellano `nombre_es`) y los
destinos de interés son las **modalidades** (`donacio · venda · maquila`, `MODALITATS_IDS`). Así lo que el productor
declara (producto × causa) se cruza con lo que de verdad ofrece con una consulta simple por `(productor_id, producto =
producte, causa_codigo = causa_codi)`. El vocabulario propio del cuestionario v2/v3 (`exces_oferta`,
`qualitat_estetica`, `indiferent`…) queda solo en las respuestas antiguas. **Volumen (P7)**: kg libres, «aproximat,
cada vegada que es produeix l'excedent» (la frecuencia va al lado). La **gestión actual** (2.4) se pregunta por causa,
con la lista de la jerarquía de usos (venda alternativa · donació · transformació · altres aprofitaments · residu ·
altres); no vuelve a preguntar por los destinos de interés. Las acciones (una por destino) y su estado los mantiene el
equipo; la organización los ve, nota de seguimiento incluida.

**Causas y subcausas (fase B del punto 3, 17-11-2026, `20270529100000`; fila 3.6 de la Fundació).** El catálogo
común son **7 categorías (C1–C7) con 20 subcausas**; Excedent, Canalització y Maquila **no son causas** (con las otras
cinco de antes, inactivas: se leen, no se eligen). Reglas:

- **Una oferta tiene UNA causa principal**, la categoría de su subcausa: la causa **se deriva** de la subcausa (trigger
  `excedentes_subcausa`), nunca se elige aparte. En el panel la subcausa es **obligatoria**; por WhatsApp se pregunta
  solo la categoría (la lista no cabe) y el equipo completa la subcausa al editar. «Observacions» sigue libre.
- **Un excedente del diagnóstico** (producto × causa) puede marcar **varias subcausas, opcionales**, siempre de su causa.
  El cruce con las ofertas sigue siendo por `(productor, producto, causa)`: las subcausas no lo cambian.
- Un excedente del diagnóstico con una causa vieja se conserva y se edita; uno nuevo solo con una causa activa.
- 🟡 **Pendiente de la Fundació (decisión de negocio, no deuda)**: a qué causa nueva corresponden «Final de cultiu» (FC)
  y «Gestió deficient» (GD); hasta entonces, inactivas, y lo guardado con ellas no se migra.

### P8: qué puede recibir una empresa (Plan 2, A5, 10-11-2026; confirmada por la Fundació el mismo día)

**La Fundació la confirmó el 10-11-2026**: «una empresa no recibe donaciones; las donaciones son para las entidades
sociales». Era la propuesta por defecto del plan (§8, P8): una organización con
naturalesa **confirmada** «empresa» solo recibe **compra (`venda`) y maquila**; nunca donación. Una entidad social
confirmada, las tres (no se le quita nada: los chips le proponen donació y compra, 2.8, pero la regla no la restringe).
Sugerida o sin naturalesa: exactamente como antes (requisito de compatibilidad con el frontend publicado durante la
ventana base → frontend). La regla vive en la tabla `modalitat_naturalesa_compat`, así que cambiarla es una fila.
Se cruza con la de `tipo_receptor`. Desde `20270524100000` (deuda 178) `animal` admite **donación y compra**, así que
una empresa confirmada de tipo `animal` (una granja que compra para pienso) ve la compra; antes no veía nada. Y la
priorización la aplica también (deuda 176, `admesaPerNaturalesa` en `_shared/priorizacion.ts`): una entidad con la
naturalesa confirmada que no admite ninguna modalidad de la oferta no entra en el ranking. Si la regla no se puede
leer, no se filtra (la base corta igualmente al mostrar interés).

**Sugerencia para F, H y V** (deuda 177): sin forma jurídica que lo diga, entidad social si la ficha receptora es de
tipo `social` (una cooperativa de iniciativa social que reparte alimentos) y empresa en cualquier otro caso (las SAT,
las cooperativas agrarias). Sigue siendo sugerida: la confirma una persona. `naturalesa_suggerida(nif, forma,
tipo_receptor)` y su espejo `naturalesaSuggerida()`; el trigger de `entidades` recalcula también al cambiar el tipo.

### El valor de una donación: el precio del mes del albarán (punto 3, D2, 17-11-2026)

Opción A del cliente: **el certificado aplica el precio de referencia del mes en que se generó el albarán** (el REC de
la oferta). Reglas:
1. Coste **declarado** por el productor en la oferta → manda, es definitivo y no se ajusta nunca. Solo se declara si el
   productor **cambia** la propuesta (el formulario y el bot proponen el precio de referencia de hoy; aceptarlo no
   guarda nada).
2. Sin declarar: el precio validado del mes del albarán → definitivo. Cómo se propone ese precio (17-11-2026,
   `20270602100000`): **Gencat va por encima de Mercabarna**. Si el producto está en Gencat, vale el del mes o, si
   Gencat no lo trae ese mes, **el último que haya publicado** (de un mes anterior; se dice cuál). Mercabarna solo
   para lo que Gencat no tiene, y como **un valor por mes**: el del último día capturado, con el mes cerrado (los
   precios no cambian cada día). Si no, manual. Lo validado con el último Gencat **no se actualiza** cuando Gencat
   publica después el mes. **En el alta de oferta** (solo la propuesta, 17-11-2026, `20270603100000`): un producto
   solo de Mercabarna sin el mes validado propone el precio del último día capturado; aceptarlo no guarda nada.
   🔴 **Un precio manual no es oficial** (17-11-2026, `20270604100000`, petición del cliente): donde se enseñe
   (Preus, ficha del producto, alta de oferta) dice «No oficial», **cómo se decidió** (producto parecido, mediana de
   la familia, mediana global, fuente externa o fijado por el equipo) y **de qué fuente sale**, o «sense font
   disponible». Gencat publica en €/100 kg: se divide entre 100 al cargar (comprobado el 17-11-2026).
3. Si ese mes aún no está validado (Gencat publica con dos meses de retraso): el último validado, **provisional**.
   Al validar el mes, se ajusta solo, con rastro (anterior, nuevo, motivo, quién, cuándo).
4. Lo **certificado** (sellado al emitir, también en prueba) no se mueve aunque se revalide el mes.
5. Un certificado (anual, intervalo u oferta) con algún valor provisional **no se emite**: `22023
   preus_provisionals` con la lista producto (mes); la pantalla enlaza a Productes › Preus de ese mes.
6. El REC de donación imprime la fuente bajo el total («Valor de referència: Gencat, preus percebuts pel pagès, setembre
   2026» —con el mes de origen, que puede ser anterior—, «Mercabarna (darrer preu del mes), …», «Preu fixat per la Fundació», «Valor declarat pel donant» o la frase
   de provisional); el certificado, una nota «Fonts dels valors: …» y, en el anexo, la columna «Font del valor».
   La nota legal fija del REC (`nota_valor`) no cambia (deuda 187).

### Albaranes automáticos por correo en el nivel 2 (19-11-2026, fase 5 de los puntos 4-6)

Lo AUTOMÁTICO (§8, cortado por los interruptores) incluye ahora el ENT y el REC conciliados de una recogida **declarada
por la entidad** (`canalizaciones.recollida_origen='entitat_receptora'`), en cuanto existe el PDF de su versión
`conciliat` (primera y vigente). Solo correo, con el PDF; la parte sin correo lo tiene en «Documents». En el nivel 1
(registra el equipo) no sale nada: el super_admin comparte a mano. Modo test, `destinatariosPrueba()` y
`email_test_recipients` mandan igual. Condiciones y motivos, en `context/06ter`.

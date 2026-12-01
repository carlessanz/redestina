# AGENTS.md §4 — 4. Modelo de datos

> Detalle de la sección 4 de `AGENTS.md` (partido el 02-11-2026 para que el canónico quepa en el contexto).
> `AGENTS.md` conserva lo vigente en forma compacta; aquí está la referencia completa, con su historia.
> Se lee bajo demanda, cuando una tarea toca esta parte. Las citas «AGENTS.md §4» del código apuntan aquí.

## 4. Modelo de datos

### Mensajería (fase 1)

**`wa_contacts`** — `id`, `phone` (UNIQUE, E.164 sin `+`), `name`, `opt_in`, `opt_in_at`,
`opt_out_at`, **`last_inbound_at`**, `created_at`.
`last_inbound_at` es la última vez que el contacto escribió: modela la ventana de servicio
de 24 h y decide si se puede enviar texto libre (§8).

**`wa_messages`** — `id`, `wa_message_id` (**índice único**: idempotencia frente a
los reintentos de Meta), `contact_phone`, `direction` (`inbound`/`outbound`), `type`,
`body`, `status`, `raw` (jsonb), `created_at`. Índice `(contact_phone, created_at)`.

### Redestina (fase 2)

**`productores`** — la tabla original (`id`, `name`, `email` UNIQUE, `phone` UNIQUE,
`created_at`) **ampliada** con `empresa`, `codigo`, `comentario`, `visitado`, `conveni`,
`tipo_empresa`, `telefono_alt`, `direccion`, `codigo_postal`, `nif`, `area_geografica`,
`poblacion`, `productos_habituales text[]`, `data_alta`, `activo`.
**`phone` es nullable**: 61 de los 339 productores importados no tienen móvil utilizable y
aun así conservamos su ficha. La UI deshabilita el envío para ellos. Campo **`es_test`** (bool,
default false, `20260723110000_es_test.sql`): marca de "usuario de prueba"; **solo estos reciben
WhatsApp/correo** (fuente de verdad del envío, §8), editable por ficha.

**`productor_ubicaciones`** — un productor puede tener varias: `alias`, `gmaps_url`,
`coord_lat`, `coord_lng`, `municipio`, `es_principal`.

**`organizaciones`** (`20270310100000`) — **la identidad común de las dos tablas de fichas**, y
la etapa 1 de la brecha 2 de §1bis. `productores.organizacion_id` y `entidades.organizacion_id`
apuntan a ella, con índice único parcial: **una organización tiene como mucho una ficha de cada
tipo**. La vista `v_organizaciones` (`security_invoker`) dice quién es cada una **leyéndolo de
sus fichas**; `es_generadora`/`es_receptora` son **derivados de tener ficha**, no declarados.

⚠️ **`canal_preferido` se escribe por RPC, no por `update`.** La tabla no tiene GRANT de
escritura para nadie, como el resto del circuito documental: la única entrada es
`actualizar_meu_canal()` (§4bis), y la pantalla es la ficha propia (`PerfilOrganitzacio`). No es
una columna más de `actualizar_mi_productor` **porque no es de la ficha**: una organización con
los dos papeles tiene UN canal preferido, y meterlo en las dos RPC crearía dos escrituras que
pueden discrepar sobre el mismo dato — justo lo que esta tabla existe para evitar.

⚠️ **No guarda ni nombre ni NIF a propósito.** Duplicarlos crearía dos fuentes de verdad para el
mismo dato, y en cuanto alguien editara una ficha nadie sabría cuál manda. Aquí solo vive lo que
no tiene otro sitio: la identidad y `canal_preferido`, que es el campo que pide el funcional para
que la organización pueda **decir** su canal en vez de que se deduzca de lo que tenga la ficha
(§8bis).

⚠️ **Y lo que los datos dijeron, que cambia lo que §12.28 daba por hecho.** Esa deuda afirma que
unificar «exigiría deduplicar 111 entidades sin clave única». **Medido contra producción el
11-09-2026: no hay nada que deduplicar.** De 345 productores y 119 entidades hay exactamente
**cuatro** pares que son la misma organización —los del equipo, §9—, y coinciden por **correo o
teléfono exactos**. Las otras 456 fichas son organizaciones distintas entre sí. El **NIF no sirve
de clave**: lo tiene el 49 % de los productores y el 55 % de las entidades, y **cero NIF aparecen
en las dos tablas**. El relleno es, por tanto, una fila por ficha y cuatro enlaces conocidos, no
una fusión con riesgo de juntar lo que no va junto.

⚠️ **El criterio de enganche es correo o teléfono, nunca el parecido del nombre.** Juntar dos
organizaciones distintas significa mezclar los kilos y el certificado fiscal de dos donantes: se
prefiere dejar dos filas separadas —el estado de hoy, que funciona— a arriesgar una fusión mala.
**Sigue valiendo tal cual para el relleno inicial y para `registro`** (el alta self-service, que
no cambió); no vale ya para `organitzacions_candidates()`, que desde el 22-09-2026 añade NIF
exacto y nombre por similitud calibrada (D3, ver más abajo) — y aun así **nunca fusiona sola**:
solo sugiere, al equipo, que decide con `enllacar_organitzacio()`. La frase de arriba sigue
siendo la razón de fondo por la que el nombre no se usó a la ligera: se calibró primero.

⚠️ **El relleno inicial no basta, y esto casi se escapa.** `20270310100000` rellenó las 464
fichas que había **en ese momento** y ahí se acababa: cualquier ficha creada después —un alta desde
`/registre`, una del panel, un fixture— nacía **sin organización y sin dar ningún error**, porque la
columna era nullable. Se vio por casualidad a los pocos minutos, al cambiar la clave de `convenios`.
Lo que mantiene la invariante es el trigger `*_estrena_organizacion` (`20270313100000`) más el
`not null`: el primero la rellena, el segundo hace que no se pueda saltar. **Migrar los datos y
mantener la invariante son dos cosas distintas**, y un `update` de relleno solo hace la primera.

✅ **La etapa 1 no cerraba ninguna deuda por sí sola, y hoy ya las cerró todas** — corregido
el 22-09-2026: este párrafo llegó a decir «las otras seis siguen necesitando su trabajo encima»
mucho después de que dejara de ser cierto. Desbloqueaba las ocho de la brecha 2 (11, 16, 20, 22,
27, 28, 31, 79) y las ocho están resueltas: **31** (una ficha por tipo, `20270311100000`), **79**
(convenios por organización, `20270312100000`), **11** (FK `wa_messages`↔contacto,
`20270321100000`), **20** (rol único por usuario, `20270311100000`), **22** (preferencia de canal,
11-09-2026), **28** (el registro deduplica, `20270315100000`) y **16** (WhatsApp distingue las dos
fichas por `organizacion_id`, 11-09-2026); **27** se reclasificó como decisión deliberada, no
defecto (§12bis). ⚠️ **Que las ocho sub-deudas estén cerradas no cierra la brecha 2**: lo que
queda —`usuario`/`rol_organizacion` propios, una organización con campos suyos, y que TODOS los
consumidores (no solo el registro) traten `organizaciones` como la identidad— es trabajo de
arquitectura sin desglosar en números, no un bug con ficha propia. Su plan vive en
`3. Claude Code/2026-09-22-plan-organizacion-unificada.md` (§1).

**`entidades`** — entidades sociales receptoras (25 columnas del Excel SDA). Los tres campos
de capacidad (`productes_frescos`, `transport_plataforma`, `descarrega_toro`) vienen como
texto libre: se guarda el original en `*_txt` y se deriva el boolean, que queda `null`
cuando el texto no es concluyente (`"1 furgo"`, `"Transpalet"`, `"In situ"`). Ampliada con
**`modalitat`** (`20260722160000_entidad_modalitat.sql`): modalitat d'aprofitament
(Donació/Transformació/Venda/Maquila/Altres), editable con desplegable en el detalle (CRUD). Y
con **`es_test`** (bool, default false, `20260723110000_es_test.sql`): como en productores, marca
de prueba que habilita el envío a la entidad (§8).

**`excedentes`** — cabecera de la oferta. `id_excedente` UNIQUE con formato
`E-AAMMDD-XXX-YYY-N`. `estado` ∈ `borrador` · `publicada` · `parcial` · `bloqueada` ·
`cerrada` · `no_colocada` · **`cancelada`** · **`pendent_validacio`** (05-10-2026: espera al equipo antes del Mercat, §6ter rebanada 1) (anulada desde el panel; check en
`20260722130100_estado_cancelada.sql`). `modalitat` ∈ `donacio` · `venda` · `maquila`. **`preu_minim`**
(numeric €/kg, `20260723130000_aceptacion_ofertas.sql`): preu mínim que fija el productor en el intake,
solo en `venda`/`maquila`; sale en `texto_oferta` y la entidad lo confirma al aceptar (§5).
**Cierre automático** (30-11-2026, `20270622100000`): con el 100 % de los kg con destino (canalizaciones no anuladas +
`excedente_destins`, eliminación incluida) y nada abierto, la oferta pasa sola a `cerrada`; con algo abierto, a
`bloqueada`. Una `no_colocada` solo avanza (nunca vuelve a `publicada`: el job la volvería a marcar); el trigger de
conciliación también cierra una `publicada`. Deuda 220: `registrar_desti_final` no baja de estado.

**`fotos`** (`text[]`, como mucho 3, `20270404100000`): rutas del bucket `fotos-ofertes`; la
primera es la principal. Llegan en el alta (`crear-oferta`, que valida que son de la carpeta de
ese productor) y se cambian después con **`fixar_fotos_oferta(excedente, fotos)`** —el
productor de la oferta o el equipo; el permiso se comprueba ANTES que la existencia
(`20270404100100`)—. Se ven en el Mercat (tarjeta y detalle), en Interessos, en Històric, en el
detalle del productor y en el del equipo. ⚠️ **Por WhatsApp no llegan**: el bot todavía no
descarga imágenes (brecha 8).

**`foto_producte`** (bool, default `true`) y **`coste_kg`** (numeric > 0, null) —`20270405100100`,
27-09-2026—. La primera: si la oferta **no trae fotos propias**, se enseña la foto del producto del
catálogo (§6ter); `false` deja el icono genérico. La segunda: el **coste por kilo que declara el
productor** para esta oferta, partiendo de la referencia de `costes_producto` (§6bis); null = vale
la referencia. `fixar_fotos_oferta()` gana `p_foto_producte` y con `p_fotos = null` no toca las fotos.

**`format_entrega`** (`caixes`·`palet`·`envasos_propis`·`altres`, check) y **`transport_propi`**
(bool; null = no se preguntó), `20270401100000` — §6bis. `tipo_caixa` se queda para las ofertas
anteriores y ya no se escribe.

**`municipi_ine`** y **`comarca`** (`20270331100000`) — de dónde es la oferta, **copiado en
la propia oferta** porque el receptor no puede leer la ficha del productor ni sus ubicaciones.
Los rellena el trigger `excedentes_ubica` (al insertar, y al cambiar `ubicacion_id` o
`productor_id`) con `ubicar_excedente()`: la ubicación de recogida si tiene `municipio_ine`; si
no, el CP de la ficha por `codis_postals` —un municipio si el CP apunta a uno solo; si apunta a
varios, solo la comarca cuando todos comparten la misma—; si no, null. **Por trigger** porque
`excedentes` se inserta desde varios caminos (panel, WhatsApp, espigolada, fixtures).
⚠️ **El Mercat enseña la COMARCA, no el municipio** (D3: un municipio con un solo generador lo
identifica). Relleno hecho: 17 de 17 ofertas con comarca el 27-09-2026.
⚠️ **Y D3 ya se rompía antes por otro lado, sin decirlo**: el diálogo de interés del Mercat
enseñaba el `texto_oferta` entero, que lleva la línea «PRODUCTOR: …». Desde el 27-09-2026 el
detalle es estructurado y ya no la muestra; si la Fundación decide que el receptor sí debe ver
quién ofrece (lo pide la revisión del 23-09), se añade explícitamente.

**`producte_al_camp`** (bool, default false, `20260921221806`) — la oferta declara producto **sin
cosechar**: hay que ir a recogerlo. Es lo que la hace **convertible en espigolada** (§6ter) y lo que
la mete en la cola 13 del equipo. Se pregunta por los dos canales (§6bis) y sale en `texto_oferta`
**solo cuando es cierto**, con la misma asimetría que el `preu_minim`: un «PRODUCTE AL CAMP: no» en
el caso normal es ruido en un mensaje que se lee en el móvil.
⚠️ **Columna propia y no un campo en jsonb** a propósito: decide un flujo —quién crea el REC, si
sale en la cola, si se puede convertir— y un campo que decide un flujo no puede vivir en texto libre
donde una errata no la detecta nadie. `excedentes` tiene GRANT **de tabla**, así que la columna nace
legible sin tocar nada; eso **no** valdría en una tabla con GRANT por columnas (§4, `documentos`).
⚠️ La escribe **solo el equipo**: la única política de UPDATE de `excedentes` es `es_intern()`, y el
generador la fija al publicar pero **por el servidor** (`authenticated` no tiene INSERT).

**`canalizaciones`** — detalle por entidad: `kg_confirmados`, `kg_reales`, cajas, albaranes,
firmas. Relación **`excedentes` 1—N `canalizaciones`** (una oferta, varias entidades).

⚠️ **El productor ya NO lee `oferta_respuestas` de sus ofertas** (`20270324100000`). La política de
SELECT de `20260730098000` traía la rama `excedente_id in (select
excedents_dels_meus_productors())`, que le concedía `entidad_id`, `telefono` y `preu_ofert` —
comprobado el 14-09-2026 con sesión real de `TEST-PROD-1`: tres filas—. Ninguna pantalla lo pedía;
la rama nació en una migración que arreglaba una recursión entre políticas, antes de que existiera
ninguna decisión sobre qué ve el generador. Desde entonces el productor ve su embudo **solo
agregado**, por `progres_meves_ofertes()`. ⚠️ Se retiró **una referencia** a
`excedents_dels_meus_productors()`, no la función: la política de `canalizaciones` la sigue usando,
y eso es lo que hace que el productor no quede a ciegas —al aprobarse un interés nace la
canalización, y esa sí la ve, porque a esas alturas hay una entrega que coordinar.

**`oferta_respuestas`** — flujo de **aceptación** (`20260723100000_oferta_respuestas.sql`; ampliada
en `20260723130000_aceptacion_ofertas.sql`): `excedente_id` (FK, `on delete cascade`), `entidad_id`
(FK, `on delete set null`), `telefono`, `canal` (`whatsapp`·`email`·`panel`·`asistido`·**`manual`**, este desde `20270430100100`: la oferta enviada a mano), `mensaje_respuesta`,
`enviado_at`, `respondido_at`, `unique (excedente_id, entidad_id)` (reenviar actualiza, no duplica)
e índice `(telefono, estado)`. Tiene **dos ejes**: **`estado`** (`pendent`·`acceptada`·`rebutjada`) =
respuesta de la **entidad**; **`aprovacio`** (`pendent`·`aprovada`·`rebutjada`) = decisión del
**superadmin**. La aceptación guarda `kg_solicitados`, `caixes_solicitades` y `preu_ofert`; el diálogo
de WhatsApp (SÍ → kg → confirmar preu, §5) guarda su avance en `dialeg_pas`/`dialeg_dades`; al aprobar
se crea una fila en `canalizaciones` y se enlaza con `canalizacion_id` (+`aprovat_at`,
`motiu_aprovacio`). Es **distinta de `canalizaciones`**: aquella registra los kg definitivos; esta, el
sí/no de la entidad y su aprobación. Al enviar desde `OfferDetail` se deja una fila `pendent`; el
webhook la actualiza (§5). Realtime activo.

**`intake_sessions`** — estado del flujo conversacional: `telefono`, `paso_actual`,
`datos_parciales jsonb`, `excedente_id` (sin uso), `updated_at` y
**`recordatorio_enviado_at`** (marca del aviso de 10 min; `guardar()` la vuelve a `null` en
cada actividad, así el recordatorio salta 10 min tras la última interacción — §5).

**Listas maestras** — `productos` (`nombre` PK, `familia`, `eur_kg`), `causas` (`codigo` PK),
`factores_conversion` (`producto` PK, `kg_por_unidad`). Los nombres de
`factores_conversion` **no casan** con `productos` (van en mayúsculas): es tabla de
consulta, no clave foránea.

**`meta_test_recipients`** — `phone` PK (E.164 sin `+`), `etiqueta`, `created_at`
(`20260722120000_meta_test_recipients.sql`). Whitelist de destinatarios: en el entorno de
test la Cloud API solo entrega a los ≤5 números dados de alta en Meta, y **Meta no expone
ninguna API** para listarlos ni añadirlos (se gestionan en su panel confirmando un código).
La app guarda aquí su copia y la usa como fuente de verdad para separar productores (§6ter) y
para el gate de envío (§8). **Semántica clave**: si la tabla tiene filas, solo se envía a
quien esté en ella; si está **vacía**, no restringe nada (así, al pasar a un número de
producción sin el límite de 5, se vacía la lista y el gate desaparece solo). La gestiona
`src/lib/metaTest.ts` desde el Dashboard.

**`email_test_recipients`** — `email` PK, `etiqueta`, `created_at`
(`20260722150000_email_test_recipients.sql`). Whitelist análoga a `meta_test_recipients` pero
para el canal **email** (Resend): si tiene filas, `enviar-email` solo manda a esos correos;
vacía = sin límite. RLS: `authenticated` select/insert/delete. La gestiona `src/lib/emailTest.ts`
desde el Dashboard. **Ojo**: Resend sin dominio verificado solo entrega al correo propietario de
la cuenta, así que esta lista es la segunda barrera, no la única.
⚠️ **Guarda un correo suelto, sin FK**: por eso conserva `tecnologia@espigoladors.com` sin ficha
detrás a propósito (arriba en este §, es el correo propietario de la cuenta de Resend). El
31-07-2026 quedaron dos filas huérfanas (`TEST-ENT-ANIMAL`, `TEST-PROD-PENDENT`) y volvió a pasar
el 16-09-2026 con el borrado de doble rol de Carles Sanz (deuda §12.33) — dos veces la misma
disciplina manual fallando.
✅ **Ya no puede volver a pasar** (22-09-2026, `20260922025820_borrar_fitxa_purga_whitelist.sql`):
`borrar_una_fitxa()` captura el correo de la ficha antes de borrarla y purga, en la MISMA
transacción, la fila de `email_test_recipients` que coincida EXACTO — nunca toca
`tecnologia@espigoladors.com`, que no cuelga de ninguna ficha desde el origen. Lo que sigue siendo
disciplina manual es un `insert`/`update` directo en la whitelist fuera de
`borrar_ficha_completa()`, que no lleva ninguna validación — pero ese no es el caso que producía
huérfanos.

**`app_config`** — `key` PK, `value`, `updated_at` (`20260722130000_intake_recordatorios.sql`).
Clave/valor para secretos que un **job** necesita y que no pueden ir en git. Hoy guarda
`recordatorios_secret` (el que el job pasa a `intake-recordatorios`, §5). **Solo `service_role`**:
RLS activa sin política y `revoke` explícito del `SELECT` que `authenticated` heredaría por
default privileges (§9). La fila del secreto se inserta fuera de git con la service key.

**`app_settings`** — `key` PK, `value`, `updated_at` (`20260723140000_app_settings.sql`).
Clave/valor de **configuración no secreta** que gestiona el equipo desde **Configuración** (a
diferencia de `app_config`, solo `service_role` para secretos). RLS: `authenticated`
select/insert/update, y `service_role`. Hoy guarda **`test_mode`** (`'true'`/`'false'`, default
`'true'`): el **modo test global** (§8), y **`whatsapp_activo`** (`'true'`/`'false'`, default
`'true'`, `20270317100000`): el **interruptor global de WhatsApp** (§8). Desde el 27-10-2026
(`20270429100000`) también **`notificacions_actives`** (el general) y **`email_activo`** (el canal de
correo), y los tres se escriben **solo por RPC** (`fixar_notificacions`, `fixar_canal_notificacio`,
§4bis), ya no por upsert. Los leen las Edge Functions (`modoTestActivo`, `canalsActius`) y los
togglea `src/lib/settings.ts` desde Configuració › Notificacions.

⚠️ **Los dos son fail-safe, pero en sentidos CONTRARIOS, y es deliberado.** En `test_mode` la duda
—fila ausente, error de lectura, valor raro— debe **cortar** un envío a quien no es de prueba; en
`whatsapp_activo` la duda no puede dejar la plataforma **muda**, así que solo un `'false'` explícito
lo apaga. Confundirlos al copiar el patrón invierte la garantía sin que nada falle. Escribir exige
`es_super_admin()` (`20260730095000:147-156`), igual para los dos.

**`consentiments`** (`20270429100100`, 27-10-2026) — los consentimientos RGPD de las altas, **solo
inserción**: `user_id`, `organizacion_id`, `tipus` (`privacitat` · `comunicacions_plataforma` ·
`comunicacions_espigoladors`), `valor`, `versio_text`, **`sha256_text`** (huella del texto que compone
el SERVIDOR, `_shared/textosRgpd.ts`), `idioma`, `origen` (`registre` · `alta_assistida`),
`registrat_per` (quién del equipo lo declaró), `ip`, `user_agent`. Un check impide guardar una
privacidad no aceptada. Sin GRANT de escritura: la escriben `registro` y `alta-assistida` con
`service_role`. RLS de lectura: la propia cuenta o `es_intern()`. Vista `v_consentiments_vigents`
(`security_invoker`): el último valor por persona y tipo.
⚠️ **No condiciona ningún envío operativo**: los avisos del servicio los gobiernan los interruptores
(§8); esto es para comunicaciones informativas o de marketing, que hoy no existen.
`documento_envios.estado` admite además **`desactivat`**: un correo cortado por un interruptor.

### Sistema documental (fase 1)

**Regla que lo ordena todo: el número pertenece a la fila, no al fichero.**
`siguiente_numero(serie, ejercicio)` se llama DENTRO de la transacción que crea la fila del
dominio y su fila en `documentos`. Si la transacción cae, el número no se consume; si lo que
falla es el PDF (después, en la Edge Function), la fila ya existe y no hay hueco legal. Por eso
**no** es una `sequence`: `nextval()` no se deshace con el `rollback`.

**`series_documentales`** — `serie`, `ejercicio` (PK compuesta), `ultimo`, `digitos`
(`20260928100000_series_documentales.sql`). `siguiente_numero()` es un
`insert … on conflict (serie, ejercicio) do update set ultimo = ultimo + 1 returning`: el
`on conflict` toma el bloqueo de la fila y serializa; el valor solo se consolida con el `commit`
de quien lo pidió. `formato_numero(serie, ejercicio, n)` → `REC-2026-00042`. Sembradas 16 series
× ejercicios 2026-2030: REC/ENT/OPE y sus `R-` con 5 dígitos; CONV-DON-GEN/CONV-DON-REC/CONV-COM/
RES/CD/CT/PLA y `P-RES`/`P-CD` con 4; `PROVA` con 4. RLS: select `es_intern()`.
**`siguiente_numero` NO la puede ejecutar `authenticated`**, ni el super_admin: quemar un número
de una serie legal solo puede pasar dentro de la transacción de una RPC de emisión.
Verificado con `scripts/prueba-numeracion.ts` (§11): 50 emisiones concurrentes con un 20 % de
rollback, cinco pasadas, `1..N` sin huecos; y en estrés, 200 × 30 % de fallos.

**`documentos`** (`20260928100200_documentos.sql`) — una fila por documento emitido.
Polimórfica (`objeto_tipo`/`objeto_id`, sin FK por tipo ni FK inversa desde el dominio); el
dominio nunca apunta al PDF, se le pregunta con `documento_vigente()`. Columnas: `tipo` (13
valores en el CHECK vigente, de REC a PROVA; eran 12 al crearse la tabla) · `subtipo` · `objeto_tipo` (8 hoy,
con `cierre_periodo` y `cierre_receptor`; eran 6) · `objeto_id` · `numero_completo` ·
`version` · `serie` · `ejercicio` · **`modo`** (`real`/`prueba`) · `idioma` · `plantilla_id` ·
`datos jsonb` · `sha256_datos` · `ruta` · `sha256_fichero` · `bytes` · `paginas` · `estado`
(`pendiente_fichero`/`emitido`/`error`) · `intentos` · **`reencolados`** · `ultimo_error` · `envio jsonb` ·
`vigente` · `sustituido_por` · `emitido_por` · `emitido_at` · `fichero_at`. Índices:
`unique (numero_completo, version)`; único parcial `(objeto_tipo, objeto_id, tipo) where vigente`;
`(objeto_tipo, objeto_id)`; parcial `(estado) where estado <> 'emitido'`.

⚠️ **`plantilla_id` no tiene FK todavía**: `plantillas_documento` la crea `20260928100100`, que
no entró en el spike. Esa migración añadirá la FK con `alter table`.

**Dos huellas, no una.** `sha256_datos` = huella del snapshot canónico (`datos::text`, que en
`jsonb` es determinista), calculada en SQL al emitir, y **es la que se imprime** como código de
verificación. `sha256_fichero` = huella de los bytes, calculada en Deno antes del `upload`. Un
PDF no puede contener su propio hash.

**El modo vive en el dato.** `documentos.modo` decide serie con prefijo `P-`, marca de agua y
destinatarios. **No depende de `test_mode`** (§8): un cierre de prueba no llega nunca a un
donante real aunque el modo test global esté apagado. Y los documentos `modo='prueba'` no los ve
ningún externo, ni de su propia organización.

**Inmutabilidad por trigger.** `documentos_inmutable` congela tipo, objeto, número, serie, modo,
idioma, `datos`, `sha256_datos`, `ruta` y la autoría; solo deja las transiciones
`pendiente_fichero→emitido|error`, `error→emitido|pendiente_fichero` (**`emitido` es terminal**)
y `vigente` true→false. ⚠️ La transición `error→emitido` no estaba prevista y la encontró la
prueba, no la lectura: sin ella, el job de reintento —que reencola sin devolver la fila a
`pendiente_fichero`— dejaba un documento fallado imposible de recuperar.
`documentos_no_esborrar` prohíbe el `delete` salvo con
`current_setting('redestina.reinicio_prueba', true) = 'on'` **y** `modo='prueba'`; ese
interruptor solo lo fija `reiniciar_documentos_prova()` con `set_config(..., is_local => true)`,
así que no se puede dejar encendido. `documentos_objeto_existe` (before insert) sustituye a la FK
que el modelo polimórfico no puede tener: resuelve la tabla con `to_regclass`, así que **no hay
que editarlo en cada fase** —cuando la fase 3 cree `albaranes`, empieza a comprobarlos solo—.
`objeto_tipo = 'prova'` está exento.

**`documento_envios`** — `id`, `documento_id` (FK cascade), `destinatario`, `canal` (**solo
`email`**), `estado` (`pendent`/`enviat`/`error`), `proveedor_id`, `error`, `enviado_at`,
`created_at`. `canal` admite solo correo a propósito: un
documento o un enlace de firma por WhatsApp quedaría publicado en la consola de Mensajería, que
lee todo el equipo.

**Envío de documentos por correo** (28-09-2026, cierra §12.129). `generar-documento`, en
cuanto sube el PDF y lo marca generado, lo manda **adjunto** a `envio.destinatario`. Qué se
dice lo decide `_shared/correu-document.ts` (puro, con 9 pruebas), según tipo, subtipo e idioma:

| Documento | Se manda | Nota |
| --- | --- | --- |
| `CONV` firmado / contrafirmado | ✅ | «Hem rebut el teu conveni signat» / «El teu conveni ja és vigent» |
| `RES`, `CD` (anual y a demanda), `CT`, `CR` | ✅ | El **cuerpo del correo** del resumen no pide la factura. ⚠️ Pero `emitir_resumen()` sigue acuñando el enlace `subida_factura` (60 días), el PDF del resumen imprime la caja «Per què cal la factura» y el RES definitivo deja al donante en `factura_pendent`: la afirmación «no pide la factura» solo vale para el texto del correo (§12.127, abierta; verificado contra el código el 07-10-2026) |
| `REC`/`ENT`/`OPE` y sus `R-` | ❌ | Se manda el ENLACE de confirmación, no el PDF (`enviaEnllacosConfirmacio`, cliente) |
| `PLA`, `PROVA` | ❌ | El plan se descarga al momento; `envio` va a null |

- **Gates** (§8): documento de prueba → `destinatariosPrueba()` (solo `es_test` y el buzón del
  equipo); documento real → con el modo test activo, solo fichas `es_test`; y en los dos, la
  lista `email_test_recipients` si tiene filas (`enLlistaCorreuTest()`, nueva en `gate.ts`).
- **Solo al generar el fichero por primera vez**: la idempotencia (`fichero_at`) corta antes,
  así que los documentos que ya existían el día del estreno **no se reenviaron**.
- **Un correo que falla no marca el documento en `error`**: el documento está bien. Queda en
  `documento_envios` (`proposito = 'document'`, con `documento_id`) y se ve en la pestaña
  Enviaments de Documents. No hay reintento automático; hay **botón «Reenvia»** (abajo).
- ✅ **«Reenvia»** (28-09-2026): en `/equip/documents`, en la fila de cada documento que se
  manda por correo (CONV, RES, CD, CT, CR emitidos) y en la de cada envío de la pestaña
  Enviaments. Pregunta antes y llama a la Edge Function **`reenviar-documento`** (JWT,
  `exigirEquipo`), que manda **el PDF que ya está en el bucket** —no lo vuelve a renderizar—
  **al destinatario de `documentos.envio`** —nunca a uno que llegue en la petición: el botón no
  puede ser «manda este certificado a cualquier correo»; si la dirección está mal se corrige la
  ficha y se emite de nuevo—. Pasa por **las mismas barreras**, porque el envío vive en
  `_shared/envia-document.ts` y lo llaman las dos funciones: con dos copias, el reenvío podría
  acabar siendo la forma de saltarse el modo test. Responde `429 enviat_fa_poc` si ya salió
  (enviat o simulat) hace menos de 2 minutos, que es lo que para un doble clic; un error
  reciente no lo impide. Sirve también para los documentos anteriores al envío automático.
  Probado en producción: una productora recibe `403`, el equipo `429` justo después del
  envío y, pasados los dos minutos, el reenvío sale (`funcion = 'reenviar-documento'`).
- Por encima de 25 MB se manda sin adjunto (Resend limita a 40 MB y base64 infla un 33 %).
- ✅ **Probado en producción el 28-09-2026**: un certificado de recepción de prueba
  (`P-CR-2026-0001`, Obrador de Prova) se generó (3 páginas) y salió por Resend con el PDF
  adjunto (`enviat`); un `PROVA` se generó igual (6 páginas, 123.621 bytes) y sin envío.
  Retirados los dos después.
- ⚠️ El aviso «conveni signat» de `enlace-publico` va ya **solo al equipo**: a quien firma le
  llega su copia en PDF por aquí.

**Buckets** (`20260928100600_storage_buckets.sql`) — `documentos` (privado, 20 MB,
pdf/png/jpeg) y `activos` (privado, 5 MB, png/jpeg, para la firma y el sello de la apoderada).
**Sin una sola política en `storage.objects` para estos dos buckets**: nadie los toca directo, ni
para leer ni para listar. Se leen por la Edge Function `descargar-documento`, que autoriza con
`puede_ver_documento()` y firma una URL de 60 s.

⚠️ **La excepción es `fotos-ofertes`** (`20270404100000`, 27-09-2026), el bucket de las **fotos del
producto**: privado, 5 MB, jpeg/png/webp, y **con políticas propias en `storage.objects`** —las
primeras del proyecto, limitadas a `bucket_id = 'fotos-ofertes'`—. Una foto de producto no
necesita la lógica de un documento legal: se ve si se ve la oferta, y eso ya lo dice la RLS de
`excedentes`. Sube el productor **solo en su carpeta** (`<productor_id>/<uuid>.jpg`) o el equipo;
ven el equipo, el productor en su carpeta y **cualquiera que pueda ver una oferta que cite la
ruta** en `excedentes.fotos` (el `exists` se evalúa con la RLS de quien pregunta); borra el
productor en su carpeta o el equipo. **No hay política de UPDATE**: una foto no se sobrescribe, se
sube otra con otro nombre. El cliente (`src/lib/fotos.ts`) firma URLs de 1 h en lote.
✅ **Probado con sesiones reales**: el productor sube en su carpeta (200) y no en la de otro
(rechazado); la entidad social que ve la oferta firma la URL (200) y la empresa compradora —que
no ve donaciones— y otro productor no; `crear-oferta` rechaza citar una foto de otra carpeta
(`fotos_invalides`).
🔴 **La foto se recomprime en el navegador** (JPEG, lado mayor 1600 px) y eso **borra el EXIF**,
posición GPS incluida: sin ese paso, una foto hecha en la finca publicaría dónde está (D3).
⚠️ Las imágenes van con `loading="lazy"`: en una pestaña oculta (el panel del navegador integrado
cerrado) no cargan, y parece que la foto está rota. No lo está.

⚠️ **Sin uso desde el 29-09-2026: el catálogo pasó a iconos propios (§6ter)**; lo que sigue describe el bucket, que se conserva.
✅ **Y el catálogo tiene su propio bucket, `fotos-productes`** (`20270405100000`, 27-09-2026),
**separado a propósito** del de las ofertas: aquellas son del productor —se ven si se ve la oferta y
pueden enseñar su finca— y estas son del catálogo, sin dueño. Privado, 2 MB, jpeg/webp. Políticas:
**ver** cualquier `authenticated` (el receptor la necesita como respaldo en el Mercat); **subir y
borrar solo `es_super_admin()`**, ni siquiera un admin; sin UPDATE. `productos` gana `foto` (grande,
1000×750), `foto_mini` (240×240) —van juntas o ninguna, por check— y `foto_credit` (autor, licencia
y fuente: aunque sea CC0 se guarda). Se escriben solo por **`fixar_foto_producte()`**, que comprueba
el rol ANTES que la existencia y devuelve las rutas viejas para que el cliente retire los ficheros.
Las fotos iniciales salen de `scripts/fotos-cataleg.json` (§11): **solo CC0 o dominio público**.

**La carpeta ordena; la tabla autoriza.** `ruta_documento()` compone en SQL, al insertar:

```text
productors/<productor_id>/<ejercicio>/<CARPETA>/<numero>-v<n>.pdf
entitats/<entidad_id>/<ejercicio>/<CARPETA>/<numero>-v<n>.pdf
productors/<productor_id>/proves/<ejercicio>/<CARPETA>/…    (modo = 'prueba')
proves/<ejercicio>/PROVA/<numero>-v<n>.pdf                  (tipo = 'PROVA')
```

`<CARPETA>` es el `tipo` sin el prefijo `R-`: el rectificativo se archiva junto al original. Un
fichero se guarda **una sola vez**, bajo su organización propietaria; la otra parte de un
documento a dos bandas lo ve por `documents_meus()`, nunca por la ruta. La Edge Function sube
exactamente a `documentos.ruta` y no elige carpeta: si la eligiera ella, la estructura del bucket
dependería del código desplegado en cada momento. ⚠️ La función es **`stable`, no `immutable`**:
resolver el propietario exige leer tablas del dominio.

**`plantillas_documento`** — el TEXTO de los documentos, versionado y en la base
(`20260928100100`): `tipo` (mismo vocabulario que `documentos.tipo`), `idioma` (`ca`/`es`),
`version`, `titulo`, `cuerpo jsonb`, `marcadores text[]`, `vigente`, `valida_desde`.
`unique (tipo, idioma, version)` e índice único parcial `(tipo, idioma) where vigente`. `cuerpo` =
bloques `{tipo:'h1'|'h2'|'h3'|'p'|'lista'|'salt', text}` con `{{marcadores}}`: exactamente lo que
consume `_shared/pdf/plantilla.ts`. **Está en la base y no en el código** porque el texto lo
redacta la Fundación, cambia sin que cambie el software, y hay que poder responder con qué texto
EXACTO se emitió un documento de hace cinco años. Un documento ya emitido **no cambia** si la
plantilla cambia: lleva su snapshot en `documentos.datos`. Trigger `plantillas_inmutables`: en
cuanto un `documentos` la referencia, tipo/idioma/versión/título/cuerpo/marcadores quedan
congelados (42501); solo se puede mover `vigente` y `valida_desde`. **Sin GRANT de DELETE**: una
plantilla se retira, no se borra. Se siembra solo la de `PROVA` (ca+es), que no es texto de
negocio sino el ejemplo ejecutable del formato.

⚠️ La FK `documentos.plantilla_id → plantillas_documento(id)` vive en
**`20260928100250_fk_documentos_plantilla.sql`**, no en `…100100`, y no es una preferencia:
`100100 < 100200`, así que en cualquier entorno recreado desde cero ese fichero se aplica **antes**
de que exista `documentos` y el `alter table` fallaría. Que en su día funcionara fue un accidente
del orden en que se aplicaron —`100200` ya estaba y `100100` llegó después—, y entonces lo habría
destapado el primer `db reset`.
✅ **Y desde el 07-10-2026 está comprobado**: el clon local (§11) recrea el esquema desde cero con
las 148 migraciones y sale **idéntico al de producción** (comparado sin comentarios). Entre el
14-09 y el 07-10 este párrafo decía que el fallo estaba latente porque no había forma de
recrear nada; ahora la hay, y es la forma de comprobar cualquier migración nueva.

**`enlaces_token`** — firmar y confirmar **sin tener cuenta** (`20260928100300`): `proposito`
(`firma_convenio`·`confirmacion_albaran`·`subida_factura`), `objeto_tipo` + `objeto_id`,
`destinatario_email`, `canal` (`email`·`asistido`), **`token_hash` UNIQUE**, `codigo_hash`,
`caduca_at`, `abierto_at`, `usado_at`, `estado`, `recordatorios`, `ultimo_recordatorio_at`.
Índice parcial `(caduca_at) where estado='activo' and usado_at is null` (el de los recordatorios
de 7/14 días). **El token en claro solo existe en el correo**: en la base queda el sha256 de 32
bytes aleatorios, como una contraseña. `canal='asistido'` es el enlace que abre el dinamizador
delante de la persona (modelo asistido, §1bis), no un atajo.

⚠️ **`canal='panel'`** (`20270318100000`) lo acuña el propio titular desde su panel con
`acunar_enllac_propi()`, y **caduca en 1 hora**, no en 30 días: se consume al momento —el
frontend navega con él— pero la firma se comprueba en el POST, y rellenar un convenio puede
pasar del cuarto de hora. Los tres canales se imprimen **distintos** en la página de
evidencias del PDF: decir «firma asistida» de una firma propia, o «por correo» de una hecha
desde el panel, sería afirmar algo falso en un documento legal.

⚠️ **`enlaces_token.rol_parte`** (`entrega`/`recibe`, nullable, `20270304100200`) dice de qué parte
del albarán es cada enlace, con el mismo vocabulario que `albaranes.partes`. Existe por el **OPE**,
que crea **dos** enlaces —el generador entrega, la entidad recibe— y hasta ahora quedaban
indistinguibles (deuda 68). Los enlaces anteriores se quedan a `null` **y no se rellenan**: en REC y
ENT la parte se deduce del tipo, y un dato inventado en una tabla de evidencia vale menos que un
hueco. Lleva **`grant select` de columna propio**: en una tabla con GRANT por columnas, una columna
nueva no hereda nada.

**`evidencias`** — lo que hace que una firma propia valga algo: `enlace_id` (FK cascade), `tipo`
(`apertura`·`firma`·`confirmacion`·`subida`·`codigo`), `nombre`, `cargo`,
**`documento_identidad`**, `declaracion_representacion`, `trazo_firma_ruta`, `ip inet`,
`user_agent`, **`sha256_texto`** (huella del texto EXACTO que se aceptó: sin ella, «firmó» no dice
qué firmó), `payload jsonb`, `asistido_por`. No se borran nunca.

**`resolver_enlace(token_hash)`** — `security definer`, EXECUTE **solo `service_role`** (quien la
llama no tiene sesión: lo que autoriza es tener el token). Devuelve la fila **sin las
credenciales** —`tiene_codigo boolean` en vez de `codigo_hash`— más **`estado_efectivo`**
calculado al vuelo. **La caducidad no se guarda, se calcula**: si hubiera que escribirla, entre el
instante en que vence y el instante en que un job la marca el enlace seguiría funcionando. 0 filas
si el hash no coincide, y quien llama decide si eso es 404 o 410.

**`parametros_documentales`** — fila única (`id int pk check (id = 1)`, `20260928100400`) con los
datos de Espigoladors que encabezan todos los documentos y los umbrales del circuito
(`caducidad_enlace_dias` 30, `caducidad_confirmacion_dias` 15, `tolerancia_conciliacion_pct` 2,
`plazo_conciliar_sin_confirmacion_dias` 7, `fecha_corte_convenios`, `cierre_apertura`,
`cierre_provisional`). **No es `app_settings`** porque aquí hacen falta tipos: un `'2%'` mal
escrito en clave/valor no lo detecta nadie hasta que una conciliación decide mal. RLS: select
`es_intern()`, update `es_super_admin()`. `apoderada_dni` se **escribe pero no se lee** (GRANT de
UPDATE sí, de SELECT no), que es la asimetría correcta para ese dato. **Hoy está sembrada con
valores provisionales explícitos**: cada campo dice `PROVISIONAL — pendent de …` dentro del propio
texto (así sale impreso si alguien emite antes de tiempo), `cif = 'G00000000'` **no es un CIF
válido** a propósito, y `apoderada_dni`/`email_equipo` quedan NULL porque ninguna migración pone
datos personales en git. La columna **`datos_provisionales`** lo hace comprobable por código.

**`codis_postals`** (`20270328100000`) — **código postal ↔ municipio**, muchos a muchos:
`(codi_postal, codi_ine)` como clave, con FK a `municipios`. Del portal oficial de datos
abiertos de la Generalitat, conjunto «Codis postals per municipis de Catalunya»
(`analisi.transparenciacatalunya.cat`, id `tp8v-a58g`, descargado el 16-09-2026). **1.412
parejas y 1.132 códigos postales**, y **los 947 municipios de la tabla tienen alguno** —
comprobado antes de sembrar. Va en git por lo mismo que `municipios`: dato público sin nada
personal (§7). **No es un servicio externo**: es un fichero que se baja una vez; la
aplicación no llama a nadie en ejecución, y actualizarlo es otra migración.
⚠️ **Un CP no siempre es un municipio, y eso manda en la interfaz**: 936 de los 1.132 (82 %)
apuntan a uno solo —ahí `SuggerimentPoblacio` rellena sin preguntar— y 196 a varios, donde
**se ofrece a elegir**. Poner el primero sería escribir un dato que nadie ha dicho, y encima
parecería confirmado. Tampoco pisa una población ya escrita: la ofrece como sugerencia.
⚠️ El `codi_municipi` del CSV trae **seis** cifras (INE + dígito de control) y se guarda
recortado a cinco. Los centinelas `99998 No consta` y `99999 Altres/Diversos` se descartan.

**`municipios`** — el nomenclátor oficial (`20260928100500`): `codi_ine` (5 dígitos, **texto y no
int** porque los de Barcelona empiezan por 0), `nom` (forma oficial con artículo pospuesto:
`Ametlla del Vallès, l'`), `comarca`, `provincia`. **947 municipios y 43 comarcas** (Moianès y
Lluçanès incluidos), cruzados entre la API de IDESCAT y el dataset «Municipis Catalunya Geo» del
portal de datos abiertos: los 947 códigos y los 947 nombres coinciden en las dos fuentes, así que
no hay ninguna fila reconciliada a mano. Es dato público sin nada personal, así que **sí va en
git**, al revés que `scripts/data/` (§7). `productor_ubicaciones.municipio_ine` (nullable) **nace
nula en las 12 ubicaciones que hay**: casar el texto libre es un script aparte con ambigüedades
reales. Existe para dos cosas que hoy no se pueden hacer: que el «mismo municipio +2» de la
priorización deje de comparar cadenas, y que el albarán de entrega diga municipio y **comarca** de
origen sin nombrar al donante (D3).

**Jobs** (`20260928100700`, cierra la deuda 49) — trigger `documentos_encola_generacion`
(`after insert on documentos` → `net.http_post` a `generar-documento` con `x-documentos-secret` de
`app_config`) y dos de `pg_cron`: `documentos-pendientes` (`*/5 * * * *`, reencola
`pendiente_fichero`/`error` con `fichero_at is null` e `intentos < 5`, `limit 50`) y
`recordatorios-documentales` (`0 7 * * *`). **Hacen falta los dos, trigger y job**: solo el
trigger, un `net.http_post` perdido deja un documento sin PDF para siempre y nadie se entera; solo
el job, quien acaba de pulsar «Emet» mira cinco minutos una pantalla que dice «Generant…». El tope
de 5 intentos es deliberado: lo que falla cinco veces (una plantilla rota, un parámetro que falta)
no se arregla repitiendo. **Sin el secreto en `app_config`, los tres disparadores son no-op con
`notice`**, que es lo que permite emitir documentos de prueba sin que nada salga a la red.

⚠️ **Dos contadores, porque son dos fallos distintos** (`20270302100000`, §12.89). `intentos` son
las generaciones que fallaron **y lo dijeron** (lo sube `marcar_documento_error()`); `reencolados`,
las veces que el job lo intentó **conteste alguien o no**. El segundo existe porque un corte por CPU
mata el isolate sin dejar que se reporte nada: con solo `intentos`, ese documento se quedaba en 0
para siempre y el job lo reencolaba cada 5 minutos indefinidamente. Al agotarse cualquiera de los
dos topes, el job **lo da por perdido**: lo pasa a `error` con el motivo escrito, y así el caso
invisible entra por la misma puerta que ya existía —contador del menú, filtro y tooltip— sin
inventar un estado nuevo. **`estado = 'error'` con `intentos = 0` es la firma de «nadie contestó»**,
y la interfaz la deduce sin ningún marcador (badge «Encallat», `doc.st_encallat`).

**GRANT**: `authenticated` tiene `SELECT` completo en `documentos`, `documento_envios`,
`series_documentales`, `plantillas_documento` y `municipios`; `INSERT`/`UPDATE` (sin DELETE) en
`plantillas_documento`; y **`SELECT` y `UPDATE` por columnas** en `parametros_documentales`, más
`SELECT` por columnas en `enlaces_token` y `evidencias`. ⚠️ Lo del **UPDATE por columnas** es cierto
solo desde `20270325100000` (§12.104): hasta entonces la tabla arrastraba además un `UPDATE` de
tabla de los privilegios por defecto, que **subsume** al de columnas — o sea que esa frase describía
la intención y no lo que concedía la base. **Ninguna escritura en `documentos`,
`documento_envios`, `series_documentales`, `enlaces_token`, `evidencias` ni `municipios`**: la
superficie de escritura son las RPC `security definer` y `service_role`.

**Albaranes (fase 3, `20261012*`)** — `albaranes` (**REC** entrada del generador · **ENT** entrega
a la entidad · **OPE** venta o maquila) y `albaran_lineas`, donde viven **los kilos oficiales**
(`kg_bruto` / `tara_kg` / `kg_neto`, y `kg_previstos` / `kg_confirmados` / `kg_validados`); solo
`kg_validados` cuenta para indicadores y certificados (D13). **Sin ninguna columna de importe, a
propósito** —en un albarán no hay dinero— y el arnés lo comprueba esperando `42703`. ⚠️ Desde el 11-10-2026 el **PDF** del REC de donación sí imprime valor por kilo e importe (modelo de Espigoladors), calculados al renderizar desde el snapshot: la tabla sigue sin un euro (§6ter, fase 3). El número se
pide al **emitir** (`siguiente_numero`), nunca en borrador: un borrador descartado no deja hueco en
la serie. `partes` congela quién entrega y quién recibe, así que si luego cambia una ficha el
albarán no cambia. Estados: `borrador → emitido → entregado → confirmado → conciliado`, con
`anulado` y `rectificado` como salidas.

⚠️ **Un albarán nace por TRIGGER** (`canalizaciones_crea_albaranes`), no por una llamada, porque
`canalizaciones` se inserta desde más de un camino: la RPC `aprovar_resposta`, las tres llamadas
sueltas de `OfferDetail` (deuda 19) y ahora el reparto de una espigolada. El trigger **no** crea REC
para registros de espigolada —la jornada ya tiene el suyo—: sin esa excepción, el reparto duplicaba
la entrada y la conciliación contaba dos veces.

**`espigoladas`** agrupa una jornada de espigueo: sus registros son `excedentes` con
`origen='espigolament'` y su REC cuelga de `espigolada_id`.
✅ **Se cierra sola** (`20270406100300`, 28-09-2026): el trigger `canalizaciones_estat_espigolada`
pasa la jornada a `tancada` cuando cada registro tiene canalizaciones que suman al menos su
`kg_total` (`kg_confirmados`, la cuenta de la ficha) y la **reabre** si vuelve a quedar algo,
porque `repartir_espigolada()` solo admite jornadas `oberta`. Por trigger y no dentro del reparto:
las canalizaciones se tocan desde más de un camino. `recalcula_estat_espigolada()` no la puede
llamar nadie con sesión (el arnés lo vigila). Antes nada escribía `tancada`. Desde `20260921221806` guarda además
**`oferta_origen_id`**: de qué oferta «producte al camp» nació, cuando nació de una.
🔴 **Con `on delete set null`, y no es estilo**: `borrar_ficha_completa()` borra `excedentes`
**antes** que `espigoladas`, así que con el `no action` por defecto la **única puerta de borrado de
una ficha** (§7) habría quedado rota con `23503` para cualquier productor con una oferta convertida
— y no se puede arreglar reordenando aquella función, porque editar una migración aplicada está
prohibido. El enlace es trazabilidad, no evidencia fiscal: lo que certifica es el REC. `documentos_externos` (polimórfica) guarda lo que
aportan terceros: el albarán del productor, la factura del donante, fotos de incidencias. Desde
`20270329100000` cuelga además de un **`convenio`** y de la **ficha misma** (`productor`/`entidad`),
con tres tipos nuevos —`conveni_signat`, `certificat_previ`, `pla_previ`—: es el archivo anterior a
Redestina, que la Fundació ya tenía en papel.
⚠️ La rama `convenio` llevaba **meses medio puesta y rota**: `puc_pujar_document_extern()` y la
política de lectura la admitían desde `20270111100100`, pero el CHECK de la columna no, así que un
insert moría con `23514`. Lo cierra esa misma migración.
🔴 **Sobre una FICHA sube SOLO el equipo, y la lee también la organización.** Es la única rama con
esa asimetría —en albarán, cierre y convenio sube el titular—, y es deliberada: esto no es algo que
la organización aporte, es archivo que la Fundació guarda **sobre** ella. La decide
`puc_pujar_document_extern()`, no la Edge Function.
⚠️ **Y desde el 22-09-2026 un externo por fin se puede volver a ABRIR**: `descargar-documento`
acepta `{documento_extern_id}` y autoriza con **`puc_veure_document_extern()`** (§4bis). Hasta ese
día un externo se subía, se listaba y no lo descargaba nadie —esa función solo servía `documentos`—,
y `AlbaraDetall` los pintaba como texto sin botón. Guardar un certificado para que el productor lo
tenga no significa nada si no se puede bajar.

**`tipos_caja`** (con `tara_kg`) y **`costes_producto`** (+`costes_producto_hist`, con motivo
obligatorio en cada cambio).
🔴 **Desde el 27-09-2026 (`20270405100200`) `costes_producto` es el coste de REFERENCIA, uno por
producto y SIN ejercicio** (PK `producto`; el histórico conserva el año de las filas viejas). Quien
decide el coste de cada oferta es el **productor**, al publicarla (`excedentes.coste_kg`, panel y
WhatsApp, §6bis), partiendo de esta referencia. La canalización copia **al crearse** el de la oferta
o, si no hay, la referencia vigente (`trg_canalizaciones_valoriza`), y lo congela al conciliar;
`conciliar_albaran()` y `conciliacion_retroactiva()` hacen la misma cascada si llegan sin coste.
**Cambiar la referencia afecta solo a lo que se cree después** (decisión del cliente). **Sin
ninguno de los dos queda `null` y eso bloquea el cierre**, que es justo lo que se quiere —con el
1 €/kg plano de `productos.eur_kg` el bloqueo no saltaría nunca—. Lo fiscal no se movió: el cierre
y los certificados leen `canalizaciones.coste_kg`, nunca `costes_producto`.
⚠️ Hasta ese día el arnés fijaba y borraba un coste de Tomàquet «en 1999» en cada pasada; con una
fila por producto habría **sobrescrito y borrado el coste real**. Su check ahora autoriza sin
escribir (coste 0 → `22023`), y las 79 filas de histórico que dejó se borraron en la migración. `tipos_caja` nace **sembrada provisional y
desactivada** hasta que la Fundación dé la lista de taras.

Vista `v_albaranes_bandeja` (`security_invoker`) para la bandeja del equipo. Desde `20270406100100` (28-09-2026), un albarán **sin oferta** —el REC de una espigolada— toma el `producto` de sus líneas (los distintos, separados por coma) y, desde `20270406100200`, el `productor_id` de la jornada (`espigoladas`); antes los dos salían «—». GRANT: solo `SELECT` en
todas; `tipos_caja` es catálogo para cualquier autenticado, `costes_producto` solo `es_intern()`.

**`planes_prevencion` (fase 5, `20270301*`)** — el plan de prevención de una organización. Clave
excluyente `productor_id`/`entidad_id` como `convenios`, `respuestas jsonb`, `nivel`
(`basic`/`personalitzat`), `version`, `vigente`, `estado` (`esborrany`→`emes`→`substituit`), y la
numeración `PLA` pedida **al emitir**. Índices únicos parciales: **un vigente y un borrador** por
organización. Sin GRANT de escritura: todo por RPC. ⚠️ **El cuestionario real no existe** —es el
anexo B del funcional, material de la fase 0—, así que `respuestas` es un sobre
`{questionari, versio_questionari, respostes[], notes}` del que la base solo impone la forma;
`versio_questionari = 0` marca las filas hechas antes de que ese anexo exista. El plan se descarga
**al momento**: `documentos.envio` va `null` y quien lo pide hace polling.

**Diagnóstico y plan de prevención (F2, `20260921231946`…`231950`)** — **el cuestionario por fin
existe**. `questionaris_diagnostic` (`tipo_org`, `versio`, `provisional`, `vigente`, `titol jsonb`,
`preguntes jsonb`) guarda el catálogo de preguntas, versionado y validado por `questionari_valid()`
desde un CHECK; único parcial `(tipo_org) where vigente`, trigger de inmutabilidad en cuanto un plan
lo referencia, y **sin GRANT de escritura para nadie**: se publica con `publicar_questionari()`, que
retira la versión anterior en la misma transacción. RLS `vigente or es_intern()` — la organización
tiene que poder leer lo que va a contestar.

`mesures_prevencio` (catálogo, `codi` PK) y `regles_pla` (`pregunta → mesura`, con la gramática
`sempre|=|!=|in|conte|>=|<=|buit`) son la regla de negocio **en tabla**, como `convenios_exigidos`:
cambiarla es un `insert`. Lectura `es_intern()`, escritura `pot_aprovar()`, **sin delete** — una
medida se retira con `activa = false`, porque un plan emitido cita su código. La FK de `regles_pla`
es **compuesta** `(mesura_codi, tipo_org)`: una regla de productor no puede apuntar a una medida de
entidad. `planes_prevencion` gana `questionari_id` y **`mesures jsonb`**, las dos dentro de la lista
congelada de su trigger de control.

🔴 **Las respuestas y las medidas se guardan AUTOCONTENIDAS**: el sobre lleva el texto de cada
pregunta y de cada opción en ca y es, y cada medida su título y su descripción **ya resueltos al
idioma del plan**. Es el principio de `documentos.datos`: un plan de hace cinco años no puede
depender de que su cuestionario siga vigente, ni de que quien lo lee pueda leer `mesures_prevencio`,
que es del equipo.

🔴 **La generación del plan va en SQL, no en TypeScript.** Las reglas viven en tabla, la evaluación
es un join más un `jsonb_agg`, y —lo que lo decide— guardar el diagnóstico y generar su plan son **la
misma transacción**. Calculándolo fuera existiría un instante con un diagnóstico contestado y un plan
que dice otra cosa, y si la segunda llamada falla ese instante se queda para siempre.

🔴 **Solo las medidas de REGISTRO nacen obligatorias** (`registre_quantitats` en el generador;
`registre_entrades` y `registre_destinacions` en el receptor — verificado en la base: 3 de 20). Es lo
único que Redestina puede pedir con cara seria mientras el cuestionario sea provisional, y lo único
que el servicio necesita de verdad para medir. Todo lo demás se recomienda. **Lo sostiene el seed, no
un check**: el día que la fase 0 entregue el anexo B, la Fundación podrá declarar obligatoria otra
medida sin una migración — que es para lo que existe esta tabla.

✅ **Y el del PRODUCTOR ya tiene contenido real: versión 1** (`20270403100000`, 27-09-2026), con
las preguntas de la revisión funcional del 23-09 en cuatro secciones —A. Producció, B. Generació
de l'excedent, C. Gestió actual, D. Necessitats i oportunitats (`produccio`, `generacio`,
`gestio`, `necessitats`, añadidas a `SECCIONS_CONEGUDES`)—: 15 preguntas, 7 obligatorias.
Conserva los ids que ya existían donde la pregunta es la misma (`causes`, `canals_actuals`,
`volum_anual_perdut`, `transport_propi`, `registre_quantitats`), así que sus reglas siguen
valiendo; las 5 reglas de preguntas que desaparecen se **desactivan** (no se borran) y entran 7
nuevas. Resultado: 20 reglas activas y **cero huérfanas**. Probado con Mas de Prova: un
diagnóstico completo genera un plan de 8 medidas por 11 reglas, todas coherentes.
⚠️ **Sigue provisional**, y el PDF lo dice: las categorías de «Quin suport necessiteu» son del
Airtable de la Fundació y no las tenemos. Y **el motor obligó a cuatro adaptaciones** que hay que
revisar con ellos: productos por **familia** (no los 90 del catálogo), «los principales» y «los que
más excedente dan» como listas completas (no se construyen opciones a partir de otra respuesta),
un único volumen anual en kg (no por producto) y la temporalidad como doce meses.
✅ La segunda, a medias desde el 28-09-2026: «els principals» y «els que més excedent donen»
enseñan **solo las familias marcadas** en «Quins productes produïu?» (`opcionsVisibles()` en
`diagnostic.ts`, mapa `OPCIONS_DERIVADES`, con prueba). Es solo pantalla: el servidor sigue
aceptando cualquier opción, y lo ya elegido se queda visible aunque se desmarque arriba.
✅ **El editor de Configuració lo enseña** (28-09-2026): las reglas cuya pregunta ya no está en el
cuestionario vigente llevan «Pregunta retirada» y van al final, y una medida activa que ninguna
regla viva propone lleva «Cap regla la proposa» — hoy, `cadena_fred_minima` del productor, que
se quedó sin regla al retirar `capacitat_fred` en la versión 1. Antes, además, la regla
`sempre` salía «sempre sempre».
✅ **Y el PDF del plan ya conoce esas cuatro secciones** (28-09-2026, `render/pla.ts`): hasta
entonces el primer plan emitido con la versión 1 habría impreso «produccio» o «generacio» como
título de las respuestas, en un orden cualquiera. Comprobado renderizando en local el borrador de
Mas de Prova, sin emitir. De paso, el distintivo OBLIGATÒRIA/RECOMANADA tiene un ancho fijo (el
del más largo) y la columna de títulos de las medidas ya no sale torcida.
⚠️ **El del receptor sigue en la versión 0**: la revisión dice que su diagnóstico va «solo cuando
corresponda a prevención y gestión de excedentes», sin contenido.

⚠️ **El cuestionario sembrado es PROVISIONAL** (12 preguntas por tipo, 20 medidas, 32 reglas,
`versio 0`, `provisional = true`), con el mismo criterio que los seis convenios: texto de trabajo
marcado como tal para poder recorrer el circuito antes de que llegue el anexo B. Se sustituye
**publicando la versión 1**, no editando la 0: editar un cuestionario que ya ha generado
diagnósticos está prohibido por trigger. `plan_datos()` lleva `questionari_provisional` para que el
PDF lo diga impreso.
⚠️ **Y ese marcador NO es `versio_questionari === 0`**, que es lo que miraba el renderizador hasta
la F2: el seed **es** la versión 0 y **sí** tiene preguntas, así que el texto «el qüestionari encara
no està definit» pasaría a ser falso. Lo que hay que decir es que el cuestionario es texto de
trabajo sin validar, no que no exista.

⚠️ **`emitir_plan_basico()` exige ahora un diagnóstico completo** —ninguna obligatoria que aplique
sin contestar, y al menos una medida— **solo cuando el plan tiene `questionari_id`**. Los planes
anteriores a la F2 y los que entran por `guardar_plan_basico()` no lo tienen, y exigirles las
obligatorias de un cuestionario que nunca contestaron los dejaría sin poder emitirse jamás. Mismo
criterio que `20260921214526` con los datos provisionales.

**`cierres_donante.tipo`** — `donacio` (el CD, con importes y factura) · `transaccio` (el **CT**, de
venta y maquila, **sin importes**). Default `donacio`, que es lo que mantiene válidas las filas
anteriores. La clave pasa a `(cierre_id, productor_id, tipo)`: una organización puede donar **y**
vender el mismo año. El certificado de transacción **reutiliza el motor del cierre** en vez de
duplicarlo —hereda `cierre_emet_document()`, `cierre_destinatario()`, `ruta_documento()`, la RLS y
los puentes sin una línea nueva—; lo único que se duplica a propósito es la consulta base, porque
los kilos salen del **OPE** (1:1 con la canalización, sin el reparto proporcional que necesita el
REC). Un trigger `cierres_donante_tipo` impide cruzar los dos circuitos, y salta en el `update` que
pide el número, así que el rollback devuelve el número a la serie.

**Diagnóstico único (Plan 2 A1, `20270520100000`, 10-11-2026)** — decisiones D1, D3, D4, D5 y P10 del
`2026-11-09-plan-2-diagnostic-operativa-excel.md`.
- **`diagnostics`**: una fila por productor (`productor_id unique`, `on delete cascade`, así que
  `borrar_ficha_completa()` la arrastra), que **se sobrescribe**. `respostes` = el mapa tecleado `{id: valor}`;
  `sobre` = el mismo formato que `planes_prevencion.respuestas` (compuesto por `diagnostic_compon_sobre()`,
  interno); `complet`/`falten` guardados; `notes`, `idioma`, `actualitzat_at`/`actualitzat_per`. RLS de lectura
  «equip o propi»; ninguna escritura directa (solo `desar_diagnostic`, `service_role` aparte).
- **Por qué sale de `planes_prevencion`**: el borrador del plan era el diagnóstico porque de él se generaba el plan
  básico, que se retira (D4). **Un borrador no puede pasar a `substituit`** (`planes_control` solo deja
  `esborrany→emes→substituit` y `planes_numero_segons_estat` exige número), así que el backfill **copió y borró**:
  cada borrador de productor pasó a `diagnostics` (si no lo tenía, la última fila del historial; los sobres v0, por
  `respostes_planes()`), cada borrador (también los de entidad) dejó una fila en `diagnostics_historial` si no había
  una igual o más reciente, `expedients_prevencion.diagnostic_id` se rellenó y después
  `delete … where estado = 'esborrany'` (`planes_no_esborrar` lo permite sin número). Los emitidos se conservan.
- **`diagnostics_historial` ya no existe** (deuda 174, `20270524100000`, 10-11-2026; antes se volcó a `scripts/data/`).
  Con la deuda 175 se fueron también `questionaris_diagnostic`, `regles_pla`, `mesures_prevencio` y sus triggers; las FK
  de `planes_prevencion.questionari_id` y `diagnostics.questionari_id` se quitaron (las columnas se quedan como dato).
  `diagnostic_estat`, `diagnostic_datos`, `diagnostics_equip` y `expedient_datos` leen el título y la versión del
  cuestionario de la foto de `diagnostics.sobre`; `provisional` es siempre `false`. Los PDF PLA ya emitidos salen de
  su snapshot y no dependen de nada de esto.
- **`desar_diagnostic`** (misma firma): tipo → `22023`; externo → `42501` (también sobre lo suyo, D5); entidad →
  `22023 nomes_productors`; ficha inexistente → `22023 fitxa_inexistent`; validaciones de siempre; upsert. Devuelve
  las claves de antes con `pla: null` y las de medidas a 0/false, más `diagnostic_id`. Sigue derivando
  `productos_habituales`/`temporada` hasta A4.
- **`diagnostic_estat`**: `sense_questionari · sense_comencar · incomplet · complet` (las claves del plan, a null);
  `falten` contra el cuestionario **vigente** (una versión nueva lo devuelve a «incomplet»). `diagnostics_equip`,
  igual y con el mismo `returns table`. **`diagnostic_datos(p_tipo_org, p_org, p_user)`**: el snapshot de lectura
  (organización, cuestionario, `respostes` del sobre, `complet`/`falten` guardados, quién y cuándo — solo el
  **nombre** del perfil, nunca el correo—); con `service_role` exige `p_user` (`22023 falta_usuari`) y comprueba ese
  usuario (patrón `expedients_meus`).
- **Expediente**: `obrir_expedient` enlaza `pla_id` solo al plan **vigente** y `diagnostic_id`; `expedient_datos`
  añade `diagnostic {respostes, actualitzat_at, provisional}` (si no hay `diagnostic_id`, el actual del productor) y
  `mesures_pla_basic` vale `[]` sin plan; `exportar_expedient` toma el idioma de `coalesce(pla, diagnòstic, 'ca')`.
  El PDF lo imprime en la sección «Diagnòstic operatiu».
- **Plan básico retirado (T2)**: `revoke execute` de `generar_pla_des_de_diagnostic`, `emitir_plan_basico`,
  `desar_mesures_pla`, `fixar_nivell_pla` y `guardar_plan_basico` para `authenticated` (siguen para `service_role`:
  `scripts/crear-datos-documentales-prueba.ts` los usa); `revoke insert, update` de `mesures_prevencio` y
  `regles_pla` (el editor hacía `update` directo; sus políticas quedan sin alcance). Comentario de tabla «sense camí en
  pantalla des de 20270520100000» en las tres tablas.

**Convenios y firma (fase 2, `20270111*`)** — `convenios` es el convenio de colaboración de una
organización con su ciclo de firma. `tipo` ∈ `don_gen`·`don_rec`·`com`; clave **excluyente**
productor **o** entidad, como `membresias`; `estado` ∈ `esborrany`→`pendent_firma`→`firmat`→`vigent`,
con salidas `retornat`, `resolt` y `substituit`. Índice único parcial
`(coalesce(productor_id, entidad_id), tipo) where estado = 'vigent'`: **una organización tiene como
mucho un convenio vigente de cada tipo**. El número se pide **al firmar**, no al preparar, así que un
borrador descartado no deja hueco. `datos_org` es la copia congelada de la ficha y `firmante` quién
firmó: ⚠️ **ninguno de los dos lleva DNI** —el documento de identidad vive solo en
`evidencias.documento_identidad`, fuera del GRANT (§4)—. Sin GRANT de escritura para nadie. Triggers
`convenios_control` (inmutabilidad desde `firmat` y transiciones válidas) y `convenios_no_esborrar`.

✅ **Y un tercer origen, `declarat`** (`20270430100000`, 27-10-2026): vigente **sin firma ni papel**, con número de su serie y un PDF cuya página de evidencias lo dice («donat per vigent per l'equip (nom) el dd/mm en nom de X»). Lo da `declarar_conveni()` (§4bis), solo el super_admin. `conveni_cobreix_tot()` no lo cuenta, así que la organización puede firmar el suyo desde el panel y la contrafirma lo deja `substituit`. El check `convenios_numero_segons_estat` le exige número, `firmado_at` y `declarat_per`.

🔴 **`origen`** (`plataforma`/`paper`) y **`referencia_paper`** (`20270329100100`…`100300`) — el
convenio **firmado fuera de la plataforma**, que el super_admin registra desde la ficha y que **vale
igual para operar**: `convenio_vigente()` y `exigir_convenio()` no se tocan, porque miran
`estado = 'vigent'` y nada más. Existe porque desde el 16-09-2026 la fecha de corte está encendida y
una organización con su convenio firmado en papel **no podía operar**: la única salida era volver a
firmarlo electrónicamente una por una.
⚠️ **NO consume número de serie**, por decisión del 22-09-2026: las series numeran lo que Redestina
emite, correlativo y por ejercicio, y un papel de 2023 con número de 2026 rompería lo que esa
correlatividad significa. Por eso el check `convenios_numero_segons_estat` se recreó eximiendo al
papel y exigiéndole a cambio `referencia_paper` y `firmado_at`.
⚠️ **Una transición nueva y solo una**: `esborrany → vigent`, **solo si `origen = 'paper'`**. No pasa
por `pendent_firma` ni por `firmat` porque esos estados significan «hay un enlace vivo» y «alguien ha
firmado aquí», y ninguna de las dos cosas es cierta; fingir el recorrido dejaría un rastro de estados
que nunca ocurrieron. `origen` y `referencia_paper` entran además en la lista congelada del trigger.
🔴 **No se emite ningún `documentos`.** El PDF que compone Redestina lleva su página de evidencias
—huella del texto aceptado, IP, trazo de la firma— y aquí no hubo ninguna: emitirlo sería imprimir
una afirmación falsa. Lo que acredita es el escaneado, que va a `documentos_externos` con
`tipo = 'conveni_signat'`, y la RPC **se niega si no está subido ya** (`falta_escanejat`): un
convenio no puede quedar vigente con el papel «pendiente de adjuntar».

**`convenios_exigidos`** — matriz oferta↔convenio **en tabla**, como `modalitat_receptor_compat`:
`(valorizacion, parte, tipo_convenio)`. La donación exige `don_gen` a quien entrega y `don_rec` a
quien recibe; venta y maquila exigen `com` a las dos partes. Cambiar la regla es un `insert`.
🔴 **Desde el 11-10-2026 (`20270420100000`) la matriz pide UN convenio por papel**, el de
col·laboració (`col_productor` a quien entrega, `col_receptor` a quien recibe) en las tres
modalidades; los anteriores valen por `convenis_equivalents` para lo que valían (§6ter, fase 5).

**`plantillas_documento.variante`** (`don_gen`·`don_rec`·`com` o null) — los tres modelos comparten
el tipo `CONV`, y el índice `(tipo, idioma) where vigente` solo dejaba uno vigente: ahora es
`(tipo, coalesce(variante,''), idioma)`.

⚠️ **El texto de los seis convenios NO está validado por la asesoría.** `20270111100200` siembra
texto de trabajo completo, marcado como borrador en tres sitios (primer bloque, título y pie), para
que el circuito de firma se pueda probar antes de que la fase 0 entregue los textos definitivos.
Sustituirlo es publicar la **versión 2** desde la pantalla y retirar la 1: editar una plantilla que
ya ha emitido algo está prohibido por trigger.

**Cierre anual (fase 4, `20261109*`)** — `cierres_ejercicio`, `cierres_donante` y
`cierre_donante_lineas`. **`modo` (`prueba`/`real`) vive en el dato**, con un único parcial
`(ejercicio) where modo = 'real'`: varios ensayos por año, **un solo cierre real**.
`cierres_donante` guarda el acumulado del donante (kg, valor, `bloqueos jsonb`, `resumen_numero`,
`certificado_numero`, la factura citada y la excepción de D4) y `cierre_donante_lineas` el detalle
**congelado** por canalización, con `albaran_rec_id` y la marca `retroactiva`.

`bloqueos` = `[{codigo, detall, bloqueja}]`. Bloquean de verdad `sense_conciliar`, `sense_cost` y
`dades_fiscals`; `sense_rec` y `certificat_desactualitzat` solo avisan. ⚠️ `sense_rec` **no puede
bloquear**: las canalizaciones de 2026 que ya existen no tienen albarán, y con un bloqueo el ensayo
del plan sería inejecutable. Lo que las separa del cierre real es `retroactiva`, que `cierre_base()`
excluye cuando `modo = 'real'`.

**Ninguna de las tres tiene GRANT de escritura para nadie**: todo entra por RPC. RLS `es_intern()`, y
el donante ve su fila por `cierres_donante_meus()` —los cierres de **prueba** solo si su ficha es
`es_test`, para que un donante real no se encuentre en su panel un acumulado sin valor fiscal—.
Series `P-RES`/`P-CD` en prueba; `reiniciar_cierre_prueba()` las devuelve a 0 **sin tocar
canalizaciones ni albaranes**. ⚠️ Desde `20270430100400` (deuda 145) no a 0 a secas: al **último número
que siga vivo** en esa serie y año, porque puede haber varios cierres de prueba del mismo ejercicio y
reiniciar uno no puede dejar el contador por debajo de los documentos del otro.

⚠️ **El 28-09-2026 se retiró a mano un cierre REAL de 2026** abierto el 21-09 y nunca calculado
(0 donantes, 0 documentos, series `RES`/`CD`/`CT` de 2026 a 0): un `delete` con esas mismas
condiciones en el `where`. **Cerrarlo habría sido irreversible**: `cerrar_cierre()` recalcula
—y en modo real habría metido las donaciones de las fichas de prueba en el cierre fiscal—, lo
deja `tancat` para siempre y el único parcial `(ejercicio) where modo = 'real'` impediría abrir
otro. No hay RPC para retirar un cierre real vacío; si vuelve a pasar, el mismo `delete`
condicionado. Y conviene no abrir el real hasta que toque de verdad (D1).

Job `congelar-ejercicio` en `pg_cron` a `59 22 31 12 *` **UTC**, que son las 23:59 de Madrid en
horario de invierno.

✅ **Y desde el 21-09-2026 el certificado a demanda TIENE PANTALLA**, que es lo que le
faltaba: `CertificatsFitxa` vive en el slot `avisos` de la ficha de la entidad productora
—junto a `BadgeConveni`— y desde ahí se emite con `DialegCertificatPeriode`. Antes el
backend estaba entero y **no lo llamaba nadie**: la única forma de emitir uno era SQL a
mano. ⚠️ **Calcular ya ESCRIBE**: `calcular_certificado_periodo()` inserta la fila antes de
que nadie decida emitir, que es lo que permite enseñar kilos y bloqueos primero; el precio
es que probar tres ventanas deja tres borradores sin número (§12.112). ⚠️ **El modo no se
elige, se deduce de `es_test`**: un desplegable prueba/real ahí sería la forma de mandarle a
un donante real un certificado con marca de agua, o al revés.

**Certificado a demanda (`20270303*`)** — `cierres_periodo` y `cierre_periodo_lineas`: el mismo
acumulado de un donante, pero de una **ventana de fechas** dentro de un ejercicio. Tabla hermana y
no un `tipo` más de `cierres_donante`, por dos cosas que no se pueden forzar: aquella cuelga de
`cierres_ejercicio` —de donde salen modo y ejercicio, y un certificado a demanda **no abre cierre**,
menos aún el real— y su clave `(cierre_id, productor_id, tipo)` dejaría **uno** por año, cuando un
donante puede pedir varios. Serie propia **`CDP`** (+`P-CDP`), nunca la del anual: los números del
182 son correlativos y solo del cierre. **El documento se emite con `documentos.tipo = 'CD'`** —el
renderizador se elige por `tipo`, y `cd.ts` ya imprimía un periodo—, así que lo que lo distingue es
la serie y `objeto_tipo = 'cierre_periodo'`, el séptimo. Se archiva en la carpeta `CD/` del donante.

🔴 **LA FACTURA YA NO CONDICIONA EL CERTIFICADO** (`20260921211329`, decisión del cliente del
21-09-2026). Hasta esa fecha `emitir_certificado()` exigía una factura del donante que cuadrase
**al céntimo** con el valor calculado, o la **excepción de D4**: `es_super_admin()` más un motivo
que se imprimía en el PDF. Ahora se emite sin ella. La factura se sigue registrando si llega, y
`discrepancia` pasa de bloqueo a **aviso** — en el panel es ámbar, no rojo.

⚠️ **Lo que NO se relajó, y es lo que impide que esto sea un agujero**: el certificado solo
**cita** la factura cuando `round(factura_importe, 2) = round(valor_total, 2)`. Si no cuadra, el
PDF imprime «Certificat emès sense factura del donant» y no la nombra. Un certificado que dijera
12.340,00 € citando una factura de 11.900 € afirmaría dos cifras incompatibles en un papel con
efecto fiscal, que es justo lo que la regla vieja evitaba; lo que se ha retirado es el **bloqueo**,
no la coherencia.

⚠️ **`p_motivo_excepcion` sigue en la firma de las dos RPC y SE IGNORA.** Se conserva porque
`src/lib/tancament.ts` y el arnés la llaman, y cambiar la firma rompería a quien ya la usa; pero
`excepcion_sin_factura` no se vuelve a escribir desde ninguna parte. Las columnas `excepcion_*` y
su rama en `render/cd.ts` **se quedan para los documentos históricos**: `documentos` es inmutable
y los que se emitieron así tienen que seguir imprimiéndose como lo que son. Queda anotado como
decisión con su precio en §12.111.

✅ **Y aparece la emisión en bloque**: `emitir_certificados_cierre(cierre)` (`20260921211356`)
recorre los donantes de un cierre **`tancat`** y emite uno a uno, cada uno en su subbloque
`begin/exception`, devolviendo `{emesos, ja_tenien, saltats[{cd, donant, codi, motiu}]}`. **No la
llama `cerrar_cierre()` ni el job de `pg_cron` de fin de año, a propósito**: cerrar ya es el acto
irreversible, encadenarle la emisión quitaría el momento de revisar la lista, y el job corre a las
23:59 del 31 de diciembre **sin sesión**, así que emitiría N documentos legales con la autoría en
blanco y nadie mirando.

**El anual manda.** `emitir_certificado()` deja los parciales del mismo donante y ejercicio en
`substituit`, con su documento `vigente = false` y `sustituido_por` apuntando al anual; y
**`datos_182()` sigue leyendo solo el cierre anual**, o la gestoría recibiría filas duplicadas. Entre
parciales rige lo mismo: uno que **contenga** a otro lo sustituye —es el caso normal, «lo de este año
a fecha de hoy» repetido— y un solapamiento **a medias** lo bloquea `periode_encavalcat`.

⚠️ **El texto de alcance va en el CUERPO del PDF, no en una marca de agua**: un certificado a fecha
intermedia es un documento válido de otra cosa, no un borrador. Entra por `plantillas_documento` con
la variante **`parcial`** del tipo `CD` (`20270303100200`; texto de trabajo **no validado por la
asesoría**, marcado como borrador en tres sitios igual que los convenios), y por eso
`emitir_certificado_periodo()` se niega si esa plantilla no está vigente: sin ella el PDF saldría con
el cuerpo del certificado anual y afirmaría algo que no es cierto.

**Certificado de recepción (`20260921223245` / `…223246`)** — `cierres_receptor` y
`cierre_receptor_lineas`: los kilos que una **entidad receptora** ha recibido en una ventana de
fechas, **donación y compra juntas**. Sirve para acreditar sostenibilidad ante terceros; **no es un
documento fiscal**, no va al 182 y **no tiene ni una columna de importe** —igual que
`albaran_lineas`, y el arnés lo comprueba esperando `42703`, que es la única forma de verificar una
ausencia—. Tabla propia y no un `tipo` más de `cierres_donante` porque el eje es `entidad_id` y
porque **no abre cierre**. Serie propia **`CR`** (+`P-CR`) y `objeto_tipo = 'cierre_receptor'`, el
**octavo**. Se archiva en `entitats/<entidad_id>/<ejercicio>/CR/`. `documents_meus()` gana su rama;
`puede_ver_documento()` no se toca porque delega en ella.

⚠️ **Los kilos salen del ENT (donación) o del OPE (venta/maquila), que cuelgan 1:1 de la
canalización**, así que aquí **no hay reparto proporcional** y por tanto tampoco el bloqueo
`periode_parteix_excedent` que sí necesita el certificado del donante. Lo que sí hereda es
`periode_encavalcat`: dos certificados de la misma entidad que se solapen a medias acreditarían los
mismos kilos dos veces ante dos terceros distintos.

🔴 **Las dos mitades del papel NO se imprimen igual, y es decisión del cliente.** En **compra**
(venta y maquila) **sí se nombra al generador**: hay dos partes que ya han contratado entre ellas,
como en el albarán `OPE`. En **donación** rige D3 con todo su rigor —municipio y comarca, nunca la
organización— y eso **no lo sostiene un comentario, lo sostienen dos cosas**: el check
`cierre_receptor_lineas_d3_check`, que hace imposible guardar `productor_id`, `productor_nom` o
`productor_nif` en una línea de donación, y el tipo `ProcedenciaDonacio` de `render/cr.ts`, que **no
declara ninguna clave capaz de llevar un nombre** — así que imprimir al donante ahí no compila.
El check importa porque la entidad lee sus propias líneas por RLS (`cierres_receptor_meus()`): un
descuido no se quedaría en el PDF, **se serviría por la API**. Y las tablas **no guardan
`id_excedente` ni `excedente_id`** —ese formato filtra las tres primeras letras del productor (§9)—
ni `recogida.lugar` ni `responsable_origen`.
⚠️ Lo que esto **no** arregla: un municipio con un solo generador sigue siendo identificable, el
mismo límite que ya tiene el `ENT` desde la fase 3.

**Ninguna de las dos tiene GRANT de escritura**: todo por RPC. RLS `es_intern()` y el puente
`cierres_receptor_meus()` —los de **prueba** solo si la ficha es `es_test`, como
`cierres_donante_meus()`—. `reiniciar_recepcions_prova()` devuelve `P-CR` a 0 **sin tocar
canalizaciones ni albaranes** (comprobado al ejercitarlo: los 13 albaranes y las 8 canalizaciones
siguen ahí; las cifras que devuelve son lo revisado, no lo borrado).

⚠️ **El texto de la plantilla `CR` NO está validado por la asesoría** (ca+es, marcado como borrador
en tres sitios), igual que los convenios y el `CD/parcial`. Y `recepcio_emet_document()` pide la
plantilla con **`variante is null` y `order by version desc`**, no con un `limit 1` a secas: hoy solo
hay un modelo, pero ese `limit 1` es exactamente lo que en el `CD` podía imprimir el texto del
parcial en el certificado anual sin dar ningún error.

✅ **Ejercitado de punta a punta en modo prueba el 22-09-2026**: `calcular_certificat_recepcio` sobre
una entidad con entregas conciliadas devuelve sus kilos y sus bloqueos; con `sense_conciliar` puesto,
emitir **se niega** con `22023` y el motivo legible; sin bloqueos emite `P-CR-2026-0001` con su PDF
(3 páginas, 114 KB) en `entitats/<id>/proves/2026/CR/`. Limpiado después con
`reiniciar_recepcions_prova(2026)` y `limpiar-documentos-prueba`.

⚠️ **El reparto del neto del REC se calcula por `(coalesce(albaran_rec_id, excedente_id),
producto)`**, y esa clave es la invariante que hay que conservar si alguna vez se toca
(`20270320100000`): **por cada `(albaran_rec_id, producto)`, la suma de los `kg_neto` repartidos
es exactamente `rec_neto`**. El `producto` no es de adorno —un REC de espigolada con dos
productos tiene dos netos bajo el mismo albarán, y particionar solo por el albarán mezclaría dos
netos en un denominador—, y el `coalesce` tampoco: cuando `rec_neto` es null el id también lo es,
y todos los nulos caerían en una sola partición. La clave se calcula **una sola vez** en la CTE
`conrec` justo para que las cuatro ventanas que la usan no puedan volver a separarse, que es lo
que permitió que el fallo existiera. ⚠️ El SQL vivo está en **`20270303100500`**, no en
`20270303100000`: aquella se recreó con `create or replace` y la advertencia en prosa se quedó en
la vieja.

🔴 **El reparto del neto del REC estaba mal para cualquier ventana que no fuera el año entero.** Se
calculaba con `partition by excedente_id` **sobre las filas ya filtradas por fecha**, así que un
corte que partiera un excedente atribuía el neto ENTERO a las líneas visibles: kilos **inflados**, no
incompletos, en un documento con efecto fiscal. Medido: una ventana que dejaba fuera 40 de 1.000 kg
seguía diciendo 1.000. Desde `20270303100000` el reparto y el residuo se calculan sobre **todas** las
canalizaciones conciliadas del excedente y la fecha se filtra **después** (961,17 kg en ese mismo
caso); `cierre_base()` y `cierre_pendents()` pasan a ser envoltorios de las versiones por periodo,
para que no haya dos definiciones de «qué entra en un cierre». Como red, `cierre_base_periodo()`
marca `excedent_partit` y el certificado a demanda lo convierte en el bloqueo
`periode_parteix_excedent`, que **bloquea de verdad**: repartir un albarán entre dos certificados es
una decisión de negocio, no un detalle de cálculo.

🔴 **Y la base de cálculo la podía leer cualquier cuenta con sesión.** `cierre_base()` y
`cierre_pendents()` son `security definer` con GRANT a `authenticated` y **no comprobaban rol**, al
revés que sus vecinas `datos_182()` y `comparar_cierre_prueba()`: un productor o una entidad podía
llamar a `cierre_base(2026)` por PostgREST y recibir **la donación de todos los donantes** —nombre,
producto, kilos conciliados y coste por kilo, fila a fila—. No estaba en ninguna lista de deuda y el
arnés no lo miraba. Cerrado en `20270303100500` con el idioma de siempre
(`auth.uid() is not null and not es_intern()`, para no dejar fuera a `service_role`), y ahora lo
vigilan cuatro checks por cada cuenta externa.

⚠️ **Y un fallo silencioso que el seed de la plantilla habría introducido**: `cierre_emet_document()`
pedía la plantilla con `tipo` e `idioma` y un `limit 1` **sin mirar la variante ni ordenar**. En
cuanto existe una `CD`/`parcial` vigente hay dos plantillas vigentes de tipo `CD`, y ese `limit 1`
podía elegir cualquiera: **el certificado ANUAL podía salir impreso con el texto que dice que no
sirve para el 182**. No da ningún error; solo se ve leyendo el PDF.

⚠️ **CINCO columnas quedan fuera del GRANT de SELECT y ninguna política lo suple**:
`enlaces_token.token_hash`, `enlaces_token.codigo_hash`, `evidencias.documento_identidad`,
`parametros_documentales.apoderada_dni` y —desde `20270320100300`— **`documentos.envio`**. RLS no
sabe restringir columnas; el GRANT sí (mismo patrón que `perfiles`, §4bis). Consecuencia práctica:
**un `select('*')` sobre esas cuatro tablas responde `42501 permission denied for column`** — hay
que pedir columnas explícitas, y en un solo literal (§7).

⚠️ **`documentos.envio` es la única que un EXTERNO podía leer de verdad, y por eso se cerró**: el
sobre del correo lleva, en el resumen anual, **el token en claro** del enlace de subida de factura
(`emitir_resumen()`), y el donante ve su propia fila por `documents_meus()`. El mismo secreto que
`enlaces_token` guarda hasheado se servía en claro desde la tabla de al lado. Cuando se cerró no
había ninguno emitido (0 de 15 documentos), así que fue preventivo.
⚠️ **Corolario para quien añada una columna a `documentos`**: desde ese `revoke`, **toda columna
nueva nace sin SELECT** y hay que otorgarla a mano. Es la contrapartida del `alter default
privileges` de `20260721160000:66`, que actúa al crear la **tabla**, no al añadir una columna
(precedente: `enlaces_token.rol_parte`, `20270304100200:39`).

### El certificado de donación según el modelo de la Fundació (`20270509100000`…`100700`, 05-11-2026)

> Resumen que vivía en `AGENTS.md §4` hasta el 10-11-2026 (se compactó allí para hacer sitio a B3): lo no
> certificable va a `cierre_exclosos_periodo`; el ejercicio lleva `revisio_estat` (§6ter) y prefijo `P-*` en
> prueba, y `datos_182()` solo cuenta donación; el intervalo y la oferta usan `abast` y `excedente_id`;
> `data_expedicio` y `annex` van en la fila; plantillas `CD`/`CD parcial`; la factura es opcional; lo emitido
> del CT se conserva; el CR cumple D3 por CHECK.

El modelo es `Certificat_Donacio_Tabaquet.pdf` (Drive › `1. Fuentes/Certificats donacio/`). Pasa a ser la
**única** plantilla del certificado de donación: el diseño anterior de `render/cd.ts` y su texto provisional
se retiraron (lo emitido antes conserva su PDF).

🔴 **Lo certificable: donación conciliada a una entidad `social`, y nada más.** Un solo criterio,
`motiu_exclusio_certificat(valorizacion, entidad, tipo_receptor)` (`20270509100000`), que devuelve null si
entra y si no el motivo: `sense_valoritzacio` · `venda` · `maquila` · `sense_entitat` ·
`entitat_no_social:<tipo>` (`desconegut` si la entidad no tiene tipo). Lo usan `cierre_base_periodo` —y con
ella el anual, el periodo y la oferta— y `cierre_pendents_periodo`. Hasta ese día el filtro era solo
`valorizacion='donacio'` y no miraba `tipo_receptor`: entraban kilos de entidades animales y
transformadoras (en el clon, 4 líneas y 1.750 kg). **`cierre_exclosos_periodo(productor, desde, fins,
excedente, modo)`** (equipo) lista lo que se queda fuera y por qué —además `conciliacio_retroactiva` en
real—, y el diálogo lo enseña como «Excloses del certificat».

**Lo certificable y el REC mixto (`20270509100000` + `20270509100700`).** El REC suma todas las salidas de la
oferta (`validar_recollida()` no mira la modalidad) y se repartía solo entre las donaciones: en una oferta con
donación social 50 + donación animal 20 + venta 30 y un REC de 90, la social salía con 64,29 kg. Ahora el
universo del reparto es toda canalización conciliada bajo el REC, de cualquier modalidad o entidad. Cada una
recibe su parte proporcional `rec_neto · kg_conciliados / suma`, **sin tope**, y el céntimo del redondeo va a
la línea mayor; después se descartan las no certificables. Así la social queda en 45 y la parte de la venta y
de la entidad no social no llega a ningún certificado. Se certifica lo que el donante entregó a la Fundació
(el REC), no lo que confirmó la entidad: con un REC de 100 y un ENT de 99 se certifican 100. `20270509100000`
llevaba un tope por línea en `kg_conciliados` que se quitó el mismo día en `20270509100700`. Invariante por
`(clau_repartiment, producto)`: la suma de `kg_neto` de todas las líneas conciliadas es exactamente
`rec_neto`. Cierra la deuda 139.

**Tres ámbitos.** Ejercicio = el CD anual del cierre (`cierres_donante`, serie `CD`). Intervalo y **oferta** =
el certificado a demanda (`cierres_periodo`, serie `CDP`), con `abast` periode·oferta y `excedente_id`
(`20270509100100`, checks `not valid` + `validate`). Con oferta, `calcular_certificado_periodo(…, p_excedente)`
ignora desde/hasta y deriva la ventana del mínimo al máximo de `coalesce(data_hora_recollida, conciliada_at,
created_at)` (Madrid) de lo certificable de esa oferta; un solo borrador por oferta y modo; el solape entre
certificados se mide por **líneas** cuando interviene una oferta (por ventana entre dos de periodo). El anual
sigue sustituyendo todos los CDP del donante.

**Fecha de expedición y anexo** (`20270509100200`): `data_expedicio` y `annex` en `cierres_donante` y
`cierres_periodo` (en la fila, para que una rectificación reimprima lo mismo; deuda 155) y en el snapshot,
junto con `abast`. La elige quien emite: anual, por defecto el 31-12 del ejercicio (en real, nunca antes; en
prueba con el ejercicio en curso, hoy); periodo y oferta, por defecto hoy, rango `[periodo_hasta, hoy]`. Fuera
de rango, `22023 data_expedicio_fora_rang`. El anexo (detalle por producto en segunda página) es opcional
(D21). La revisión del donante sigue en el snapshot como evidencia, pero el PDF ya no la imprime.

**Plantilla del modelo** (`20270509100300`): `CD` sin variante v1 y `CD/parcial` v2, ca/es, con las cláusulas
Primer a Quart, el art. 16 y «expedeixo … a {lloc}, {data}». Las anteriores (incluida la `[ESBORRANY]`)
quedan `vigente=false`. Hasta ese día el anual **no tenía plantilla sin variante** e imprimía el cuerpo
provisional del código. Los 20 marcadores los rellena `_shared/certificatDonacio.ts` (módulo hoja); la
paridad con el SQL la vigila `tests/certificatDonacio.test.ts`. `{{factura.frase}}` es opcional: sin factura
(lo normal en una donación) se quita antes de interpolar.

**CT retirado** (`20270509100400`): `emitir_certificado_transaccion`, `emitir_certificados_transaccion_cierre`
y `rectificar_certificado_transaccion` responden `22023 certificat_transaccio_retirat` tras la guarda;
`calcular_cierre_transacciones` no escribe (la llaman `congelar_*`) y `calcular_cierre` devuelve
`transaccions: null`. Lo emitido se conserva y se descarga (deuda 154). **`datos_182()`** filtra
`tipo='donacio'` (`20270509100500`: un CT emitido habría acabado en el 182). **El CR** deja fuera las
canalizaciones sin modalidad (`20270509100600`; el `coalesce(…,'donacio')` las contaba como donación y
rompía D3).

### Circuito de firma unificado (`20270510100000`…`100200`, 05-11-2026)

Carles pidió (05-11-2026) que todo documento que deba firmarse se pueda firmar desde el panel **con el
dedo o el ratón** o **descargándolo, firmándolo fuera y volviéndolo a subir**, y que el **super_admin**
pueda enviarlo por correo, recibir la versión firmada y **subirla para darlo por cerrado**. Entran **CD**
(firma el donante), **CR** (la receptora), **REC** (el productor), **ENT** (la receptora) y **CONV** (solo
subiendo el PDF firmado: su firma en canvas y la contrafirma siguen como estaban). **No bloquea nada**:
recogida, conciliación, cierre y declaración siguen igual.

**El modelo.** `documentos` es inmutable, así que **una firma es una versión n+1** con `subtipo='signat'`
y **el mismo `datos` y `sha256_datos`** (el código de verificación impreso sigue valiendo), y la anterior
pasa a `vigente=false` con `sustituido_por`. Con trazo nace `pendiente_fichero` (el trigger encola
`generar-documento`, que pinta el trazo); con fichero subido nace `emitido` con `fichero_at`, la ruta del
fichero (`<carpeta>/<numero>-signat-<8hex>.<pdf|jpg|png>`, `ruta_document_signat()`), `sha256_fichero` y
`bytes`, y **no se encola** (`trg_documentos_encola_generacion` ya ignoraba filas con `fichero_at`). El PDF
subido se guarda **tal cual**: lo firmado son esos bytes.

**`firmes_document`** registra el acto: `documento_id` (la versión que se firmó), `document_signat_id` (la
n+1, null hasta cerrar), `objeto_tipo/objeto_id`, `tipo_doc`, `modo`, `part` (donant·receptor·organitzacio),
`tipo_org`, `org_id`, `via` (**canvas** · **pujat** por la organización · **correu** = la subió el
super_admin), `estat` (**signat** · **tancat** · **rebutjat**), `enlace_id`/`evidencia_id` (canvas),
`fitxer_ruta/sha256/mime/bytes` (pujat/correu), `signant_nom/carrec`, `data_signatura`, `signat_per/at`,
`tancat_per/at`, `nota_tancament`, `rebutjat_per/at`, `motiu_rebuig`. CHECKs de coherencia por vía y
estado; índice único «una firma viva por (documento, parte)» (`where estat <> 'rebutjat'`). **Sin DNI**: el
de la firma con trazo vive en `evidencias.documento_identidad` (fuera del GRANT). GRANT SELECT a
`authenticated` y nada más; RLS «intern o meves» (`documents_meus()` y `modo <> 'prueba'`). Un externo
**nunca firma en prueba**; el equipo sí recorre el circuito completo en prueba.

**«Pendent» no se guarda: se deriva.** `document_part_signant(doc)` devuelve `(part, tipo_org, org_id,
admet_canvas)` solo para la versión vigente, `emitido`, `subtipo <> 'signat'` y con el dominio en estado
firmable (CD: `cierre_donante`/`cierre_periodo` en `certificat_emes`/`enviat`; CR: `cierre_receptor`
ídem; REC/ENT: albarán `confirmado`/`conciliado`; CONV: `firmat`/`vigent`, `admet_canvas=false`). La
vista **`v_signatura_document`** (`security_invoker`) da por documento vigente `estat` pendent·signat·tancat,
`firma_id`, `via`, `signant_nom`, `signat_at`, `tancat_at`, `fitxer_mime`, `part`, `tipo_org`, `org_id`,
`admet_canvas`, `ultim_motiu_rebuig`; **`v_signatures_bandeja`** (solo equipo) añade `modo`, objeto,
`org_nom`, `fitxa_id`, `organizacion_id`. ⚠️ Un CONV vigente sale `pendent` con `admet_canvas=false`: no es
«te toca firmar» para la organización, solo «se le puede subir el firmado».

**Cómo se cierra cada vía.** Trazo (`signar_document_per_enllac`, solo servidor): valida enlace
`firma_document`, `sha256_texto = sha256_datos` (`document_canviat`), mínimos nombre/cargo 2 y DNI 5,
inserta la evidencia y **cierra al momento** (la evidencia es la revisión). Fichero de la organización
(`registrar_document_signat`, solo servidor): queda `signat` en la cola «Signatures per tancar» y el
super_admin **cierra** (`tancar_signatura`, nota opcional) o **rechaza** (`rebutjar_signatura`, motivo
obligatorio → vuelve a «pendent» con el motivo visible). Fichero del super_admin: vía `correu`, **cierra al
momento**. Trigger `documentos_firma_substituida`: si otra vía emite una versión nueva (una conciliación)
mientras una firma `signat` espera, esa firma se rechaza sola con `versio_substituida`; cerrar o rechazar
después responde `22023 versio_substituida`. Al cerrar, `firmes_document_avis` crea el aviso
`document_signat` a la organización (`objecte_tipo='documento'`). `rectificar_certificado_periodo`
devuelve `versio` sin contar las versiones `signat` intermedias (deuda 165).

**Enlaces.** `enlaces_token.proposito` gana `firma_document` y `objeto_tipo` gana `documento`
(`objeto_id` = la versión que se firma). `acunar_enllac_propi('firma_document','documento',doc)` (titular,
canal `panel`, 1 h; CONV → `usa_firma_conveni`) y `preparar_enviament_signatura(doc, email, per)` (solo
servidor; canal `email`, 30 días; la usa `reenviar-documento` con `amb_enllac_signatura`). Al borrar un
documento de prueba, `documentos_esborra_enllacos_firma` arrastra sus enlaces. **Colas**: `pendents_meus()`
añade filas `proposito='firma_document'` (sin CONV, solo real, a cualquier miembro activo; firmar solo
puede el titular) y `pendents_equip()` la 17.ª cola `signatures_per_tancar`.

### Borrado de una ficha: un único camino, `borrar_ficha_completa()`

✅ **Desde `20260921153439` hay UNA puerta** (§4bis), y es la que aplica la regla de §7.
Hace, en una sola transacción: (1) comprueba los **bloqueos** —desde `20270508100000` las
**ofertas** (abajo) y los fiscales: albaranes que ya no
son borrador, cierres anuales o a demanda, líneas de cierre que citan la ficha, convenios,
planes o —desde `20270525100000`, deuda 140— **expedientes de prevención** (`expedients`) **con número**,
y cualquier `documentos` emitido de esos objetos (también de `expedient` y `cierre_receptor`)— y si hay alguno se
niega con `22023 bloqueig_esborrat: <codis>` **sin tocar nada**; (2) si no, arrastra lo
operativo en orden —adjuntos y enlaces de los albaranes en borrador, esos albaranes, las
sesiones de intake (antes que los excedentes, que las referencian), respuestas,
canalizaciones, ofertas, espigoladas, ubicaciones, los enlaces de firma de sus convenios y los
**expedientes sin número** con sus evidencias (`documentos_externos` de `objeto_tipo='expedient'`)—;
(3) borra la ficha, que arrastra en `CASCADE` convenios, membresías y planes; y (4)
**retira la organización si se queda sin ninguna ficha**. Con `tambe_germana` hace lo mismo
con la otra ficha del doble rol **dentro de la misma transacción**: o las dos o ninguna.

⚠️ **Las claves foráneas NO se cambiaron, y es deliberado.** «Poner `CASCADE` en todo»
sería lo contrario de la regla: se llevaría por delante cierres y líneas de cierre, que son
la evidencia fiscal que el circuito existe para conservar. Las `NO ACTION` se quedan y
pasan a ser la **última red** —si algún día la función se dejara un camino, la base rechaza
en vez de dejar un hueco—. Lo que cambia es que ahora hay una sola puerta, que comprueba
antes y **dice el motivo**.

⚠️ **Una cosa se queda fuera a propósito**: `wa_contacts`/`wa_messages` (no tienen FK a la
ficha, solo comparten teléfono —§ «Integridad»—, y el hilo documenta por qué se retiró;
se borra desde la papelera de Mensajería). `email_test_recipients` **ya no** se queda fuera:
desde el 22-09-2026 se purga en el mismo paso, sin llevarse nunca
`tecnologia@espigoladors.com` (deuda §12.33, cerrada; detalle arriba en «Modelo de datos»).
Y lo que SQL no puede hacer: **retirar los ficheros de
Storage**. Sus rutas salen en `fitxers_orfes` del resultado, para que lo haga quien llama.

🔴 **Desde `20270526100000` (11-11-2026) nada se queda sin borrar ni sin fichero huérfano.** `borrar_una_fitxa()`
borra también el **archivo de la ficha** (`documentos_externos` con `objeto_tipo` = el de la ficha), los documentos de
sus **convenios sin número** y, al retirar la organización, sus **enlaces** (`enlaces_token` de `objeto_tipo='organizacion'`:
consentimiento y acceso); el resultado suma `arxiu_fitxa`, `documents_conveni` y `enllacos_organitzacio`. Los
ficheros (adjuntos y trazos de firma de `evidencias`) se apuntan además en la **cola `fitxers_orfes`** (`bucket`, `ruta`
única, `origen`; RLS sin políticas y sin GRANT: solo `service_role`), que vacía cada mañana `recordatorios-documentales`
(`fitxersOrfes.ts`, 500 por pasada, por la Storage API; lo que falla se queda para el día siguiente; no depende de los
interruptores de notificaciones). La migración limpió los huérfanos que ya había: enlaces de organizaciones borradas
y `documentos_externos` cuyo objeto ya no existe, con sus ficheros a la cola.

🔴 **Desde `20270508100000` (04-11-2026, decisión de Carles) las OFERTAS también bloquean.**
`bloqueigs_esborrat_fitxa()` suma dos motivos al principio: `ofertes` (el productor tiene algún
`excedentes`, **en cualquier estado**, también `cancelada` o `borrador`) y `ofertes_rebudes` (la
entidad ha participado en alguna oferta: una `oferta_respuestas` o una `canalizaciones`), con
`@germana` si lo aporta la hermana. `borrar_ficha_completa()` los lee de ahí sin cambiar su
lógica; solo su `hint` propone desactivar. Por qué: una entidad que ha operado tiene historia
—y, si se canalizó, la de otra organización—, y lo que se hace con ella es **desactivarla**
(`desactivar_fitxa` / `desactivar_organitzacio`); el borrado queda para lo que se dio de alta
por error y nunca operó. `borrar_una_fitxa()` **no se tocó**: sigue sabiendo borrar ofertas,
aunque la puerta ya no le deje llegar con ninguna (es la red si algún día se decide otra cosa).
En la práctica, de las fichas del clon el 04-11-2026, 6 de 557 productores y 8 de 179 entidades
tienen algún bloqueo. Para limpiar fixtures de E2E con oferta hay que quitar antes la oferta como
`postgres` (`tests/e2e/esborrar-fitxa.e2e.ts`); `scripts/limpiar-e2e.ts` lista el motivo y sigue.

**La pantalla (`hooks/useEsborrarFitxa.tsx`, «Esborra l’entitat» en Gestió interna)**:
(1) pregunta **antes** a `bloqueigs_esborrat_fitxa()` por cada papel; si no hay nada que se pueda
borrar, un diálogo dice por qué (los motivos, traducidos con `rec.block_<codi>`) y ofrece
«Desactiva l’entitat» (`desactivar_organitzacio`), o «Ja està inactiva» si no queda nada activo;
(2) con doble rol, elige un papel o los dos **solo entre lo que no está bloqueado**, y para el
papel bloqueado ofrece «Desactiva el paper …» (`desactivar_fitxa`); (3) **confirmación fuerte**:
qué se pierde (la ficha y lo operativo que cuelga de ella, las cuentas que se quedan sin panel,
la organización retirada si se queda vacía —y sus notas—, que no se puede deshacer), la
recomendación de desactivar con su botón, y «Esborra definitivament» **solo se enciende al
escribir la palabra** `esb.paraula` («esborrar» en ca, «borrar» en es; sin mayúsculas ni
espacios que cuenten). Si el servidor encuentra un bloqueo entre medias, abre el diálogo (1).

🔴 **Exige `es_super_admin()`, no `pot_aprovar()`**, y conviene saber por qué: borrar una
ficha ya lo exigía —lo imponen las políticas `productores: baixa super_admin` y
`entidades: baixa super_admin` (`20260730095000`)— y una función `security definer` **no
evalúa esas políticas por dentro**, así que su guarda es la única que queda. Ponerla en
`pot_aprovar()` no habría sido elegir un rol: habría **ampliado en silencio** a los `admin`
un privilegio destructivo, en el mismo cambio que les quita el `23503` que los frenaba.

**Por qué hizo falta: los TRES comportamientos que HABÍA** (histórico, hasta el
21-09-2026; se conserva porque explica qué compra la función y qué no se puede «simplificar»
después volviendo a tocar las FK).

Medido el 16-09-2026 sobre las 18 claves foráneas que apuntan a `productores`,
`entidades` y `organizaciones`. La regla de §7 decía qué debía pasar; esto es lo que pasaba
cuando el borrado era un `.delete()` a pelo desde el panel:

| `delete_rule` | Cuántas | Quiénes | Qué ocurría de verdad |
| --- | --- | --- | --- |
| `CASCADE` | 6 | `convenios`, `membresias`, `planes_prevencion` (×2 tablas) | Se van con la ficha ✅ |
| `NO ACTION` | 9 | `excedentes`, `canalizaciones`, `espigoladas`, `cierres_donante`, `cierres_periodo`, `intake_sessions`, `productor_ubicaciones`, y `organizaciones` desde las dos fichas | **Rechazan el borrado** con `23503`. No deja huérfanos, pero el panel enseña el error crudo de Postgres |
| `SET NULL` | 3 | `oferta_respuestas.entidad_id`, `cierre_donante_lineas.entidad_id`, `cierre_periodo_lineas.entidad_id` | 🔴 **El borrado pasa y la fila se queda apuntando a nadie** — el huérfano exacto que la regla prohíbe |

⚠️ **Lo peor no era ninguno de los tres por separado, era que fueran tres.** Borrar una
entidad cuyo único rastro eran respuestas a ofertas **funcionaba** y dejaba esas respuestas
sin entidad (el detalle de la oferta enseñaba entonces un interés de nadie); borrar una que
además tuviera una canalización **fallaba**; y las dos cosas salían del mismo botón,
`RecordDetail:116`, que hacía un `.delete()` a pelo sobre la tabla.

⚠️ **Y la organización SIEMPRE se quedaba**: `organizaciones` es `NO ACTION` desde las dos
fichas, así que al borrar la última ficha su organización sobrevivía vacía. Las dos purgas
del 16-09-2026 —las 451 del import y la de Carles Sanz— tuvieron que retirarla **a mano**,
en un paso aparte, justo por esto. Es el paso (4) de la función de arriba.

⚠️ **Lo que NO cambió y sigue vigente**: el reparto de las 18 FK es exactamente el mismo
—la tabla de arriba describe la base de hoy—. Lo que cambió es que ya no se llega a ellas
por un `.delete()` suelto. Un borrado que se salte `borrar_ficha_completa()` vuelve a tener
los tres comportamientos, así que **el panel y cualquier limpieza manual usan la RPC**.

**Revisión de los correos del 28-09-2026**: la confirmación de albarán se manda por fin por
correo (`enviaEnllacosConfirmacio`, desde `AlbaraDetall` y desde la pantalla guiada, que
**descartaba** el enlace); el aviso de «conveni signat» son dos correos, uno para quien firma
(a su panel) y otro para el equipo (a Aprovacions), en vez de mandar a quien firma a
`/equip/convenis`; se retiraron dos promesas falsas («te n’enviarem una còpia en PDF»,
«t’avisarem quan estigui canalitzada»); `plantillaEmail()` acepta `idioma` y el pie deja de salir
en catalán en un correo en castellano; y el recordatorio de factura al donante queda apagado
(§12.129).

**Revisión de avisos y mensajes del 28-09-2026** (WhatsApp, avisos de la aplicación y todo lo
que ve el receptor; migración `20270407100000`). Lo que cambia de comportamiento:
- **WhatsApp**: BAIXA corta de verdad (`403 opt_out`) y se acepta además de BAJA; la salutació
  pide ALTA, no «OK»; una oferta enviada por correo ya no captura respuestas de WhatsApp; los
  mensajes que no son sí/no reciben otra vez los botones; «t'avisarem quan estigui canalitzada»
  y «ho revisem i et diem alguna cosa» se retiraron (nadie avisaba); el intake acepta la
  ubicación de WhatsApp, no inventa kg si no hay factor de conversión, limita el texto libre a
  400 caracteres, repite la pregunta tras tres fallos y apostrofa («d'Albercoc»). §5, §6bis, §8.
- **Receptor**: «M'interessa» comprueba el convenio que exige la modalidad (en el Mercat y en
  la base); las consultas de sus pantallas ya **no reciben** `texto_oferta`, `id_excedente`,
  `productor_id` ni `ubicacion_id` (D3: ninguna los pintaba, pero llegaban al navegador); un
  interés sobre una oferta ya cubierta sale «No disponible» y no «Per respondre»; el Històric
  da por recibida una entrega confirmada; ofertas vencidas sin botón; errores traducidos.
- **Avisos**: Configuració ya no dice «desat» a un `admin` que la RLS ha rechazado; los avisos
  de éxito de `OfferDetail` miran el resultado; un envío simulado se anuncia como simulado; las
  bandas se recalculan tras actuar (`refrescAvisos`); `textError()` en todas las pantallas del
  equipo; la banda de convenio ya no enseña un instante «de moment pots seguir operant» al
  cargar (el contexto llega en dos tiempos, y sin organización no se avisa).
- ⚠️ **Queda una decisión**: el `texto_oferta` que se manda por WhatsApp y correo a las
  entidades sigue diciendo «PRODUCTOR: …» y el enlace de Maps de la finca, también en
  donación. El panel del receptor ya no lo recibe; el mensaje, sí. Lo decide la Fundació (D3,
  y la revisión del 23-09 pide que el receptor vea quién ofrece).
- Siguen con texto crudo, fuera de esta tanda: los errores de CARGA de los listados del equipo
  (`setError(err.message)`), `DadesFundacio` y las whitelists.

**Revisión de los paneles del productor y del equipo, 28-09-2026** (sin migraciones):
- **Servidor**: `crear-oferta` comprueba el convenio que exige la modalidad a quien entrega
  (`exigir_convenio(…, 'entrega')`, `403 sense_conveni` con la clave `po.cal_conveni_*`) cuando
  publica el propio productor; el alta asistida no, porque el equipo lo resuelve en la fase 1
  del ciclo guiado. Por WhatsApp ya no se acepta interés sobre una oferta cubierta, cancelada o
  cerrada (se le dice y la fila, que sigue `pendent`, pasa a `dialeg_pas = 'fet'`). Los correos
  a organizaciones (`enviar-email` y los documentos) llevan `reply_to` al buzón del equipo
  (`bustiaEquip()`): salían de `no-reply@` y las respuestas no llegaban a nadie.
- **Productor**: fuera las promesas falsas («t'avisarem quan estigui decidit»), los kg de
  «Tancada» dicen cuáles son los oficiales, la factura se presenta como opcional (no condiciona
  el certificado desde el 21-09), la venta o maquila no se publica sin el convenio `com`, quitar
  una foto ya no deja la oferta apuntando a un fichero borrado, y los errores de carga ya no se
  pintan como lista vacía. Su navegador deja de recibir `canalizaciones.*` y el REC entero.
- **Equipo**: un `tecnic` ve en gris, con el motivo, lo que la base le rechazaría (contrafirmar,
  aprobar, borrar, costes, listas de prueba, plan personalizado); las acciones irreversibles o
  que envían algo fuera (emitir albarán, marcar entregado, contrafirmar, aprobar un alta,
  resúmenes, cerrar el ejercicio, abrir el cierre real, campañas) preguntan antes y dicen qué
  pasará; los guardados comprueban filas (RLS devuelve 200 con 0 filas); una URL de ficha
  inexistente ya no abre el formulario de alta; en el ciclo guiado el interés asistido de venta
  o maquila pide precio (siempre fallaba) y «Prepara el conveni» prepara el tipo que toca.
- ⚠️ **Decisiones que quedan para Carles**: (1) `assegurarContacte()` y el alta manual de
  Missatgeria marcan `opt_in: true` al abrir un chat, sin que la persona lo haya dado (§8 dice
  que la plantilla exige consentimiento); quitarlo impide al equipo el primer contacto por
  plantilla. (2) ~~El descriptor del alta solo está en catalán~~ — traducido el mismo día (§6bis). (3)
  `cancelar_meva_oferta()` deja cancelar una oferta con canalizaciones sin tocarlas; el diálogo
  ya lo advierte. (4) El intake por WhatsApp comprueba el convenio **al final**, en
  `crearExcedenteDesdeSesion()` (el intake no pasa por `crear-oferta`, y hasta hoy publicaba sin
  él): sin convenio se le dice y se descarta la sesión. Preguntarlo al empezar exigiría saber
  la modalidad antes, que es el paso 13.

**Revisión de los PDF y del panel del 28-09-2026** (sin migraciones): en los albaranes, la
columna «Motiu fora de circuit» se montaba sobre «Caixes» (ahora «Motiu»), la línea salía
numerada «0» —el trigger crea las líneas con `ordre = 0`; ahora se numera por posición— y las
incidencias guardadas con la clave `descripcion` se imprimían como JSON crudo
(`textoIncidencias()` acepta ya las dos lenguas). En el panel: la columna «Espera» de Albarans
pasa a «Espera o data» (mezcla días y fechas), «Subtipus» de Documents a «Fase», el aviso de
convenio distingue productora («publicar ofertes») de receptora («mostrar interès»), `/registre`
pierde el único asterisco y la portada habla de tú en las dos tarjetas.

### Integridad

Las tablas Redestina sí tienen foreign keys. Las de mensajería **no**: `productores`,
`wa_contacts` y `wa_messages` siguen unidas solo por `phone`, sin FK.

### RLS y GRANTs — hacen falta LAS DOS capas

**Los GRANT dicen qué operaciones puede intentar un rol; las políticas, sobre qué filas.** El
reparto por rol de plataforma y por organización vive en **§4bis** (tabla `usuario_roles`,
`membresias` y el interruptor `roles_activos`); aquí queda el mapa de privilegios.

`service_role` acceso total en todas (lo usan las Edge Functions, y además ignora RLS por
`BYPASSRLS`). `anon` **no tiene ningún privilegio** desde `20260721160000_auth_authenticated.sql`.
**`authenticated`** tiene `SELECT` en todas —las políticas de §4bis deciden qué filas— más
escritura donde hace falta: `INSERT`/`UPDATE`/`DELETE` en `wa_contacts`, `productores`, `entidades`,
`canalizaciones`, `oferta_respuestas` y `productor_ubicaciones`; `DELETE` en `wa_messages`;
`UPDATE` en `excedentes`; `INSERT`/`DELETE` en las dos whitelists de test; `SELECT`/`INSERT`/
`UPDATE` en `app_settings`.

⚠️ **Y desde `20270322100100` eso es lo que dice el GRANT, no solo la intención.** Hasta esa fecha
`authenticated` tenía `INSERT`, `UPDATE` y `DELETE` **a nivel de tabla en casi todo `public`** —
`documentos`, `albaranes`, `convenios`, `enlaces_token`, `series_documentales`, `municipios`…—, no
por ningún GRANT del repo sino por el `alter default privileges` que Supabase deja puesto para
`postgres`: **cada `create table` heredaba `arwdxtm` sin que nadie escribiera una línea**. Las
frases de este párrafo —«sin `INSERT` en `wa_messages`», «sin `INSERT` en `excedentes`», «ninguna
escritura en `documentos`…»— describían lo que debía ser, no lo que había. Revocado en **33
relaciones** (27 tablas y 6 vistas) más cuatro parciales, con su `alter default privileges`, igual
que el TRUNCATE de `20270309100000`.
**No era alcanzable**: las 33 tienen RLS y ninguna política que autorice la operación revocada, así
que PostgREST las rechazaba igual. No se cerró una puerta: se repuso la segunda capa. Lo que cambia
es el mensaje (`42501` en vez de «0 filas afectadas») y que una política mal escrita mañana ya no
baste para abrir la escritura por accidente.
🔴 **Consecuencia al crear una tabla nueva**: `authenticated` nace con **SELECT y nada más**. Una
tabla escribible desde el panel necesita ahora su `grant insert, update, delete … to authenticated`
**explícito**, además de su política. Es lo que se quiere: que escribir sea una decisión que se lee
en el diff. Casos deliberadamente cerrados a nivel de GRANT, antes incluso de
evaluar RLS: **sin `INSERT` en `wa_messages`** (el envío pasa siempre por la Edge Function), **sin
`INSERT` en `excedentes`** (los crea el servidor, que es quien genera `id_excedente` y
`texto_oferta`), **sin escritura en `usuario_roles` ni `membresias`** (la escalada de privilegios
sería imposible aunque una política fallara), y `perfiles` con **`GRANT UPDATE` por columnas**
(`nombre`, `telefono`, `idioma`, `vista_defecto`: nadie reactiva su propia cuenta). `app_config` es
**solo `service_role`** (§9). Realtime en `wa_contacts`, `wa_messages`, `excedentes`,
`canalizaciones` y `oferta_respuestas`.

⚠️ **`authenticated` tenía `TRUNCATE` sobre 51 tablas de `public`, y eso no lo ve ninguna
política.** Venía del bootstrap de Supabase (`grant all`), que el proyecto revocó **a `anon`**
(`20260721160000:56`) pero nunca a `authenticated`. Importa por dos cosas: **la RLS no se aplica a
TRUNCATE** —así que para esa operación no había una capa, había cero— y **TRUNCATE no dispara
triggers de fila**, con lo que `documentos_no_esborrar` —la garantía sobre la que descansa el
circuito documental entero— se saltaba sin tocar ninguna de sus defensas. Revocado en
`20270309100000`, junto con el `alter default privileges` para que no vuelva con la siguiente
tabla.
**No era alcanzable**, y conviene decirlo sin exagerar: PostgREST expone SELECT/INSERT/UPDATE/
DELETE y RPC, no TRUNCATE, y no hay ninguna función que lo ejecute. No se cerró una puerta
abierta: se repuso una capa donde no había otra. Quedan fuera cinco tablas de `storage` y
`supabase_functions`, que son de la plataforma y tampoco son alcanzables.

**Las políticas RLS por sí solas no bastan.** Supabase ya no expone automáticamente las
tablas nuevas del esquema `public` a los roles de la Data API
(`auto_expose_new_tables` viene desactivado y el ajuste desaparece el 2026-10-30). Sin un
`GRANT` explícito, PostgREST devuelve `permission denied for table X` **antes** de evaluar
RLS, y fallan tanto el frontend como las Edge Functions.

Los GRANT están en `20260721120200_grants_data_api.sql`, que además fija
`alter default privileges` para que las tablas futuras los hereden. **Si creas una tabla
nueva, comprueba que es accesible**:
`select has_table_privilege('authenticated','public.X','SELECT')`.



### Origen de las fichas importadas (plan 1, rebanada 1E, `20270503100000`, 02-11-2026)

- **`productores.ref_externa`** y **`entidades.ref_externa`** (texto, nullable, sin default; índice
  **único parcial** `where ref_externa is not null`): `ARA26:<hoja>:<línea del CSV>` en las fichas que
  carga `scripts/import-ara-2026.ts` (§6.1), que las reencuentra por ahí en la segunda pasada. Las
  fichas creadas en el panel la dejan a `null`. GRANT de tabla de siempre (legible por RLS, escribible
  solo por el equipo); la interfaz no la enseña (`NO_ES_MOSTRA` en `campsFitxa.ts`). El plan la daba
  por puesta en 1A; 1A no la añadió.

### Importador de entidades desde Excel (`20270511100000`, 06-11-2026)

- **`importacions_entitats`** (`id`, `fitxer_nom`, `fitxer_sha256` —64 hex en minúsculas—, `files_total`,
  `resum jsonb`, `creat_per` → `auth.users`, `creat_at`) e **`importacions_entitats_files`** (pk
  `(importacio_id, fila)`; `accio` CHECK `creada · actualitzada · paper_afegit · sense_canvis · omesa ·
  error`; `organizacion_id`, `productor_id`, `entidad_id` con FK **`ON DELETE SET NULL`** —el registro no
  bloquea `borrar_ficha_completa()`: la fila se queda sin las referencias—; `camps_omplerts text[]`,
  `conflictes jsonb`, `avisos text[]`, `errors text[]`). RLS con lectura `(select es_intern())`, `grant
  select` explícito y **ninguna escritura directa** (ni el super_admin): solo las escribe `importar_entitats()`.
- **`ref_externa` de lo importado**: `AIRTABLE:<record id>` si la fila trae el ID de Airtable; si no,
  `IMP:NIF:<nif>` con NIF válido; si no, `IMP:<sha256(nombre normalizado | municipio_ine)>` (normalizado =
  `lower(unaccent)`, sin signos, espacios/guiones/barras a un espacio: «TEST-IMP Delta, S.L.» y «test-imp
  DELTA SL» dan lo mismo). La búsqueda por la ref `IMP:` se hace con toda fila sin NIF, venga o no con ID
  de Airtable. Una ficha que ya tenía `ref_externa` (p. ej. `ARA26:…`) no la cambia.

### Notas internas: el CRM mínimo (plan 1, rebanada 1F, `20270502100000`, 02-11-2026)

D4: un hilo cronológico por organización, **solo del equipo**, sin «próxima acción» ni cola.

- **`notes_internes`** (`id`, `organizacion_id` → `organizaciones` **`on delete cascade`** —cuando
  `borrar_ficha_completa()` retira una organización vacía, sus notas se van con ella—, `data` timestamptz
  `default now()` = cuándo fue el contacto, `canal` CHECK `telefon · whatsapp · email · visita · reunio ·
  altres`, `autor` → `perfiles` **`on delete set null`**, `text` CHECK 1–2.000 caracteres tras `btrim`,
  `created_at`). Índice `(organizacion_id, data desc, created_at desc)`.
- **Solo inserción.** Nadie tiene UPDATE (una nota se corrige escribiendo otra); el INSERT es por
  `afegir_nota_interna()` y el DELETE por `esborrar_nota_interna()` (super_admin), §4bis.
- **Dos capas**: `revoke all` a `anon` **y** a `authenticated`, `grant select` a `authenticated` con la
  política `notes_internes_llegir` = `(select es_intern())`. Un externo que hace `select` recibe **0 filas
  sin error** (no puede saber que hay notas suyas); `anon`, `42501`.
- **`v_entitats_llistat`** suma al final `darrer_contacte_at` y `darrer_contacte_canal` (la nota más
  reciente por `data desc, created_at desc`, `left join lateral`). Sigue `security_invoker`, así que a un
  actor le salen `null`.
- 🔴 **Las notas nunca salen por ningún canal** (§8): ninguna Edge Function, plantilla, documento ni
  la ficha del actor las lee.

### El CRM completo y el estado global (Taula mestra 1.5, `20270504100000`, 04-11-2026)

1.5 pide «data, canal, tipus, responsable, resultat/comentari, propera acció i data», historial,
«darrera interacció i seguiments pendents». Carles pidió el 04-11 acabar lo que D4 dejó fuera:

- **`notes_internes` +** `tipus` (`not null default 'seguiment'`, CHECK `seguiment · captacio ·
  operativa · incidencia · documentacio · altres`), `responsable` (quién lleva el seguimiento; las
  notas de 1F se rellenan con su autor), `propera_accio` (1–500) + `propera_data` (date; CHECK: las dos
  o ninguna), `seguiment_fet_at` + `seguiment_fet_per` (CHECK: solo con próxima acción). Índice parcial
  de pendientes `(organizacion_id, propera_data) where propera_accio is not null and seguiment_fet_at is null`.
- `responsable` y `seguiment_fet_per` → **`auth.users`**, no `perfiles`, **a propósito**: con tres FK a
  `perfiles`, el embed `autor:perfiles(nombre)` del frontend publicado pasaba a ser ambiguo (PGRST201) y
  dejaba de cargar las notas entre la migración y el `git push`. Como `usuario_roles.user_id`.
- La nota sigue sin UPDATE: lo único que cambia después es el cierre del seguimiento, por
  `tancar_seguiment()` (§4bis).
- **`v_entitats_llistat`** suma al final `seguiments_pendents` (int) y `propera_seguiment` (la fecha
  pendiente más próxima). A un actor, 0 y null.
- **`activar_organitzacio(p_org)`**: la pareja de `desactivar_organitzacio()` (§4bis).

### Població real, àrea editable i «Ubicació» (`20270505100000`, 04-11-2026)

En una ficha ponía «Mercabarna» como población: no es un municipio sino un lugar de Barcelona.
Carles pidió que la población sea siempre un municipio de verdad, que población y área se puedan
editar y un campo aparte para esos lugares.

- **`ubicacio`** (text, CHECK 1–120 sin blancos) en `productores` y `entidades`: el lugar que no es
  un municipio (Mercabarna, un polígono, un mercado).
- **`poblacion` ya no es texto libre**: `trg_fitxa_municipi()` (ahora `before insert or update of
  municipio_ine, poblacion`) la deriva SIEMPRE del municipio. Un texto que llega sin municipio
  (registro público, importación, dato antiguo) se casa con `municipi_de_text()` —sin acentos,
  mayúsculas ni el artículo pospuesto, y **solo con una coincidencia exacta y única**: «Sant Boi» o
  «Hospitalet» no casan—; si no casa, pasa a `ubicacio` (si estaba vacía) y la población queda null.
  Un texto escrito junto a un municipio que no es él («Polígon Can Calderon» + Viladecans) también va a
  `ubicacio`. Borrar el municipio a propósito vacía la población.
- **`area_geografica` = la comarca, editable**: sale del municipio al insertar y al cambiar de
  municipio, **salvo que la misma escritura cambie el área** (así respeta la que elige la pantalla).
  Las RPC del actor solo aceptan una comarca de `municipios` **o el valor que ya tenía** (los
  «Terres Ebre», «Girona», «Bages-Vallès»… del ARA son zonas de Espigoladors, no comarcas, y se
  conservan hasta que alguien los cambie): `comarca_desconeguda`. El equipo escribe directo (sin
  comprobación en la base; la pantalla solo ofrece la lista).
- `actualitzar_fitxa_productor/entitat` aceptan `ubicacio` (`ubicacio_massa_llarga`) y
  `area_geografica`; `crear_entitat` acepta `ubicacio`. `municipi_de_text()` sin EXECUTE para nadie.
- Datos: `update … set poblacion = poblacion where municipio_ine is null` los pasa por la regla. En el
  clon (con el ARA): 6 + 4 casados, 96 + 15 a `ubicacio`.

### Consentimiento RGPD por enlace y su exportación (`20270506100000`, 04-11-2026)

**Por qué.** Solo había consentimiento si la persona se registraba en `/registre`. Las entidades que da de
alta el equipo no tenían ninguno, y declararlo el equipo en su nombre (`alta_assistida`) no vale: el
consentimiento lo da la persona con una acción suya. Ahora el equipo lo **pide** y la persona lo **da**.

- `consentiments.user_id` admite nulo; columnas nuevas `email` y `enlace_id` (FK a `enlaces_token`,
  `on delete set null`); `origen` gana `enllac`. CHECK `consentiments_titular`: o hay cuenta, o es
  `enllac` con correo (la organización puede quedar nula si se borra la ficha; el correo no).
- `v_consentiments_vigents` agrupa por persona: la cuenta, o (sin cuenta) organización + correo; suma
  `email` al final.
- `enlaces_token`: propósito `consentiment_rgpd` sobre `objeto_tipo = 'organizacion'`.
- `demanar_consentiment(p_org, p_email)` (equipo, `es_intern()`): correo de la ficha si no se da,
  `sense_correu`/`organitzacio_desconeguda` (22023); revoca el enlace vivo anterior; caduca a los
  `caducidad_enlace_dias` (30); devuelve el token en claro, que solo viaja en el correo.
- `registrar_consentiment_enllac(p_token_hash, p_respostes, p_versio, p_idioma, p_ip, p_user_agent)`
  (solo `service_role`, la llama `enlace-publico`): `PT404`/`PT409`/`PT410` como los otros enlaces;
  exige los tres tipos con su huella y la privacidad en `true` (`falta_acceptacio`); inserta las tres
  filas, una evidencia `confirmacion` y gasta el enlace.
- `llista_consentiments()` (equipo): el valor vigente por persona y tipo con su correo (el de la
  cuenta, o el del enlace) y su organización. Lo usa «Entitats › Correus amb consentiment» (CSV con
  `;` y BOM, solo quien aceptó alguna comunicación; `lib/consentiments.ts`, con test).

### El listado «Entitats» (plan 1, rebanada 1C, `20270501200000`, 02-11-2026)

- **`v_entitats_llistat`** (`security_invoker`): una fila por organización con ficha (las
  organizaciones vacías no salen). Lo de `v_organizaciones` más `es_test` (alguna ficha), `rebutjada`
  (alguna membresía rechazada), `modalitats_interes` y `prioritat` de la entidad, `conveni_productor`
  / `conveni_entitat` (existe `convenios.estado = 'vigent'` de esa ficha) y `darrera_activitat`
  (`greatest` de la última oferta del productor y de la última respuesta o canalización de la
  entidad). `anon` nada; `authenticated` SELECT, y la RLS de las tablas de debajo decide: el equipo
  todas, un actor la suya (arnés: 9 checks).
- `v_productores_llistat` y `v_entidades_llistat` **se conservan sin consumidor** (§7, compatibles
  hacia atrás; deuda 149).

### Estado CRM por papel (Plan 2, rebanada B1, `20270518100000`, 10-11-2026)

Teams 1 de Sebas y Taula mestra 1.5. **D8 (Carles): el estado CRM manda y `activo` se deriva.**

- **`productores.estat_crm` / `entidades.estat_crm`** (`text not null`, CHECK `potencial · en_desenvolupament ·
  actiu · inactiu`). **Sin `default`, a propósito** (decisión de la sesión, desviación del plan que pedía
  `default 'potencial'`): en un BEFORE INSERT el default ya está aplicado y no se distinguiría «no viene» de «viene
  potencial»; sin él decide el trigger de alta y el NOT NULL se comprueba después de los triggers. Así
  `alta_fitxa_interna()` no cambia de firma (el plan le añadía `p_estat_crm`): manda `p_activo` y el trigger deriva.
- **`activo = (estat_crm = 'actiu')`**. Potencial y En desenvolupament **no operan**: todo lo que filtraba por
  `activo` (Mercat, `priorizar-entidades`, selectores, `comprova_interes`) sigue igual.
- **`trg_fitxa_estat()` fundido** (T5) sobre `before update of activo, estat_crm`: si cambia `estat_crm`, deriva
  `activo`; si no y cambia `activo` (camino legado: `activar_/desactivar_fitxa`, `*_organitzacio`, escritura directa
  del equipo), traduce: activar → `actiu`; desactivar un `actiu` → `inactiu`; una que nunca operó conserva su estado.
  Después, las guardas de siempre al activar y la fila en `fitxa_estat_hist`, ahora con `estat_crm`.
- **`trg_fitxa_estat_alta()`** (`before insert`): si viene `estat_crm`, manda (y fija `activo`); si no, `activo`
  decide `actiu`/`potencial`. No escribe historial. **`trg_fitxa_estat_hist_estat()`** (`before insert` en
  `fitxa_estat_hist`): las filas de alta que escriben `alta_fitxa_interna`/`crear_entitat` sin estado toman el de la ficha.
- **Backfill**: entidad con `estat` «No procedeix» e inactiva → `inactiu` (era lo único que excluía del ranking); activa →
  `actiu`; `ARA26:prod_potencials:` → `potencial`; `ARA26:*_inactius:` → `inactiu`; `ARA26:prod_actius:` y `ARA26:sda:` →
  `en_desenvolupament`; con algún `activo=true` en el historial → `inactiu`; resto → `potencial`. El historial anterior,
  `actiu`/`inactiu` según su `activo`. En el clon (721 importadas): productores 7 actiu · 347 en desenvolupament · 175
  potencial · 28 inactiu; entidades 8 actiu · 107 en desenvolupament · 64 inactiu.
- **Valor inicial por vía**: `crear_entitat()` → `actiu` (ya exige NIF válido y razón social); importador del panel →
  `potencial`; registro propio → `en_desenvolupament` (lo manda `registro/alta.ts`; **P1**) y `aprovar_registre()` intenta
  `actiu` (si el trigger lo corta, la aprobación sigue y Aprovacions lo avisa: `appr.reg_no_actiu`); importador ARA →
  `estatCrmDeHoja()`; `afegir_paper_org_equip` copia `activo` de la hermana, así que la nueva nace `actiu` o `potencial`.
- **Vistas** (columnas al final): `v_organizaciones` + `productor_estat_crm`, `entidad_estat_crm`; `v_entitats_llistat`
  + esos dos y `estat_crm` de la organización (`actiu` si algún papel lo es; si no, el más avanzado:
  en_desenvolupament > potencial > inactiu).
- **`entidades.estat`** (legado del Excel): se queda sin uso —fuera de la ficha (`NO_ES_MOSTRA`) y de
  `_shared/priorizacion.ts`—; `drop` pendiente de autorización (deuda 172). `prioritat` no se toca.

### Estado de las fichas y búsqueda (plan 1, rebanada 1A, `20270501100000`, 02-11-2026)

- **`entidades.activo`** (`boolean not null default true`): ya existía en `productores`. Las fichas de
  prueba nacen activas; las de una importación nacerán inactivas (D2, rebanada 1F).
- **D7**: la organización está activa si lo está alguno de sus papeles (`v_organizaciones.activa`).
- **Activar exige NIF válido y razón social** (P9). Lo hace cumplir el trigger `trg_fitxa_estat()`
  (`before update of activo`, en las dos tablas), así que ni una escritura directa del equipo se lo
  salta. Orden de los errores, todos `22023`: `falta_nif` (`nif_valid('')` da `true`, por eso tiene
  su comprobación propia) → `nif_invalid` → `falta_rao_social`. Desactivar no exige nada.
- **`fitxa_estat_hist`** (`tipus`, `productor_id`/`entidad_id` con `on delete cascade`, `activo`, `per`
  → `perfiles` `set null`, `at`): una fila por cambio real, escrita solo por el trigger. RLS: la lee
  `es_intern()`; `authenticated` solo tiene SELECT.
- **`equip_rols_hist`** (09-11-2026, `20270513100000`; `user_id` sin FK, `email`, `rol_abans`/`rol_despres` —null = sacada del
  equipo—, `per` → `perfiles` `set null`, `per_email`, `at`): una fila por cambio real de `canviar_rol_equip()`, que es la
  única que escribe. Los correos van copiados porque al sacar a alguien o borrar la cuenta el id ya no dice nada.
  RLS: la lee `es_super_admin()`; `authenticated` solo tiene SELECT.
  Desde `20270514100000` lleva `accio` (`rol`·`activa`·`desactiva`·`edita`·`esborra`·`traspas`) y `detall` jsonb.
- **`equip_traspassos`** (`20270514100000`; `origen_id`/`desti_id` y sus correos, `motiu` traspas·desactiva·esborra, `total`,
  `detall` = `[{taula, columna, n}]`, `per`, `per_email`, `at`): cada traspaso de acciones entre cuentas del equipo. **Sin FK a
  propósito** (sobrevive al borrado de las cuentas), solo inserción por las RPC `equip_*`, lectura `es_super_admin()`.
  Desde `20270515100000` nace con `total = 0` y se completa al final del mismo traspaso (sus filas cuelgan de ella).
- **`equip_traspassos_files`** (`20270515100000`; `traspas_id` → `equip_traspassos` `on delete cascade`, `taula`, `columna`, `fila`
  = la clave primaria de la fila movida en jsonb, p. ej. `{"id": "…"}`): el **rastro por fila** del traspaso. El autor original
  de una fila es el `origen_*` de su traspaso más antiguo (`equip_autoria_fila(taula, id)`, super_admin). Solo inserción por
  `equip_moure_accions()`, en la misma sentencia que mueve (CTE `update … returning` → `insert`); lectura `es_super_admin()`.

### Gestión del equipo (09-11-2026, `20270514100000`)

- 🔴 **Una cuenta del equipo no tiene organizaciones**, y por tanto ni ofertas propias (Carles, 09-11-2026): `trg_membresia_no_equip`
  (`22023 compte_equip`: no se crea ni reactiva una membresía a quien tiene rol) y `trg_rol_no_membre` (`22023 te_membresies`: no se da
  rol a quien tiene una membresía activa). Solo miran lo que entra: lo que ya hubiera no se toca (`equip_membres().membresies` lo avisa).
  Las ofertas **asistidas** del equipo en nombre de un productor siguen siendo legítimas: no son de la cuenta del equipo.
- **«Sus acciones» = toda columna de autoría**: `equip_columnes_autoria()` lee el catálogo (FK de `public` a `auth.users`/`perfiles` con
  `on delete set null`, 56 columnas hoy: `convenios.contrafirmado_por`, `documentos.emitido_por`, `notes_internes.autor`…) más dos sin FK
  (`excedente_destins.registrat_per`, `excedentes_canvis.revisat_per`), y excluye `equip_*`. Una tabla nueva con su `creado_por` entra sola;
  el diálogo la rotula «Altres» hasta que se añada a `GRUP_TAULA` (`lib/equip.ts`).
- 🔴 **La inmutabilidad deja mover QUIÉN, solo en las RPC `equip_*`.** Diez triggers (`albaranes`, `convenios`, `documentos`, `planes_prevencion`,
  `cierres_donante`, `canalizaciones`, `membresias`, `costes_producto`, `plantillas_documento`, `questionaris_diagnostic`) llevan al principio
  `if tg_op = 'UPDATE' and current_setting('redestina.traspas_autoria', true) = 'on' then return new`, parcheada desde la definición vigente
  con un `DO` que verifica que quedó puesta. La marca la pone `set_config(..., true)` dentro de la transacción y se apaga al acabar. Se probó
  antes: el traspaso toca SOLO la autoría (hash del resto de columnas idéntico antes y después). El PDF ya emitido conserva el nombre impreso.
- 🔴 **La autoría de una cuenta del equipo no tiene efectos fiscales** (análisis del 09-11-2026, pedido por Carles: «el usuario es un
  simple gestor; todo lo legal recae en la Fundació»). Comprobado en el código: el convenio, el CD, el CR y el cierre imprimen a la
  **apoderada** de `parametros_documentales` (nombre, cargo, DNI, firma y sello), nunca a quien emitió o contrafirmó; el albarán lo
  firma la **contraparte** y, si lo registró el equipo, dice «Registrada per l'equip en nom de X» sin nombre de persona; los
  `datos` congelados de `documentos` no guardan al emisor; `datos_182()` no toca usuarios; ninguna pantalla enseña las columnas de
  autoría. Son **trazabilidad interna**. Por eso borrar una cuenta y pasar lo suyo a otra no tiene impedimento legal, y no se
  bloquea «por motivos fiscales». Lo único con valor probatorio es quién condujo un acto asistido (`evidencias.asistido_por`): de ahí
  el rastro por fila de `20270515100000`, que conserva quién lo hizo de verdad. Lo fiscal que SÍ falta son los datos reales de la
  Fundació en Configuració › Fundació (checkpoint 10: `datos_provisionales`).
- 🔴 **La auditoría sobrevive a traspasos y borrados** (`20270516100000`, pedido por Carles: «traspasar es solo para que otra
  persona siga las acciones; la auditoría mantiene la fecha, los movimientos y quién los hizo, también si esa persona se borra»):
  `equip_persones_arxiu` (identidad —nombre, correo, teléfono, rol— de toda cuenta del equipo, guardada por el trigger BEFORE DELETE
  `equip_arxiva_persona` de `auth.users`, borre quien borre); `nom`/`per_nom` en `equip_rols_hist` y `origen_nom`/`desti_nom`/`per_nom`
  en `equip_traspassos`, rellenados por el trigger BEFORE INSERT `trg_equip_noms()` desde `perfiles` (los apuntes se escriben antes de
  borrar), así que ninguna RPC `equip_*` cambió; `equip_auditoria(p_user, p_limit)` (super_admin) junta cambios de rol, altas y bajas,
  ediciones, borrados y cada traspaso (`mou_accions`) con fecha, autor y afectado, con nombre y correo y `esborrat`. La fecha de cada
  acción es la de su propia fila, que el traspaso no toca. Pantalla: `AuditoriaEquip` en Configuració › Equip.
- **Destino propuesto** (`destiPerDefecte()`, `lib/equip.ts`): alguien activo **del mismo rol** que la cuenta que se va (y entre
  ellos quien pulsa); si no hay, quien pulsa. Solo se propone: el desplegable deja elegir cualquier cuenta activa del equipo.
- Bloqueos: nadie se activa/desactiva/borra a sí mismo (`no_et_pots_tocar`); nunca el equipo sin super_admin activo (`ultim_super_admin`,
  con `pg_advisory_xact_lock` para dos cambios a la vez); el destino ha de ser una cuenta ACTIVA del equipo distinta del origen.
- **`v_organizaciones`** (sigue `security_invoker`): columnas nuevas al final, en este orden: `activa`,
  `productor_activo`, `entidad_activo`, `razon_social`, `nom_comercial`
  (`coalesce(p.empresa, e.nombre, p.name)`), `persona_contacte`, `municipio_ine`, `comarca`
  (`area_geografica`), `tipus_activitat` (unión ordenada), `te_compte` y `compte_estat`
  (`activa`·`pendent`·`desactivada`·`cap`, por las membresías y el `perfiles.activo`; una
  rechazada cuenta como `cap`). La cuenta es independiente de la ficha: desactivar la ficha no toca
  la cuenta.
- **El Mercat**: `modalitats_compatibles_meves()` añade `and e.activo`, que vacía la rama del Mercat
  de la política de `excedentes` para una entidad inactiva. Las ramas de historial no cambian.


### Datos de la Fundació en los documentos y regeneración en modo test (09-11-2026, `20270516100100`)

- **Lo nuevo sale con lo de Configuració › Fundació**: cada emisor copia `parametros_documentales` al snapshot `documentos.datos`
  al emitir (`albaran_datos`, `convenio_emet_document`, `cierre_datos_certificado`/`periodo_datos_certificado`,
  `recepcio_datos_certificat`, `plan_datos`, `expedient_datos`); el DNI, la firma y el sello de CD/CT/CR se leen además al pintar
  (`generar-documento`). Desde el 09-11 los PDF también toman la **razón social** del snapshot en los textos legales y los pies,
  donde antes ponía «Fundació Espigoladors» a mano: `_shared/pdf/fundacio.ts` (`nomFundacio`, `peuFundacio`) busca
  `fundacio.raó_social|raso_social|razon_social|rao_social` y, en los REC/ENT antiguos (también `R-`), la parte que es la
  Fundació; si falta, «Fundació Espigoladors» (el OPE, donde no es parte, siempre ese). Lo usan las cláusulas provisionales de
  REC/ENT (`{{fundacio.rao_social}}`, clave nueva de los `valores` del albarán, también para las plantillas validadas), RES
  (`res_sub`, `factura_avis`), CONV (`signa_fundacio`, `pendent_contrafirma`; el texto firmado y su huella no cambian), el nombre
  bajo la firma de cierre y el pie `<razón social> · REDESTINA` de todo el maquetador. CD y el albarán de una página ya lo tomaban
  del snapshot. Pruebas: `tests/pdf/fundacio_test.ts` (14, incluida la razón social provisional larga, que sigue cabiendo). Deuda 170.
  Las claves del snapshot varían por tipo y época (`raó_social`/`raso_social`/`razon_social`, `cif`/`nif`, `domicili`/`domicilio`…);
  los REC/ENT antiguos no tienen `fundacio` y la Fundació es `partes.recibe` (REC) o `partes.entrega` (ENT).
- **Lo ya emitido es inmutable** y en producción así debe seguir. En **modo test** (`app_settings.test_mode = 'true'`) el super_admin
  puede regenerarlo: `regenerar_documents_fundacio(p_accepto)` — sin aceptar, informa `{mode_test, total, signats, detall}`; con
  `p_accepto = true` emite la **versión siguiente** (mismo número, la anterior `vigente = false` + `sustituido_por`, como la firma) de
  cada documento vigente cuyo snapshot cambie con `documento_datos_fundacio_actual(datos, tipo)` (interna: sustituye solo las claves
  que ya estaban, más `lloc`, `apoderada`, `dades_provisionals` y la parte de `partes` que es la Fundació), con `sha256_datos`
  recalculado y `pendiente_fichero` para el job. **Se saltan los firmados** (`subtipo = 'signat'` o con fila en `firmes_document`:
  perderían la firma). Con el modo test apagado: `22023 nomes_en_mode_test`. Cada ejecución, en `regeneracions_documents`.
  Probado en el clon (con rollback): 68 documentos regenerados, 3 firmados intactos, todas las huellas cuadran.
  Pantalla: `RegeneraDocuments` debajo de Configuració › Fundació, con recuento por tipo, aviso y diálogo «Accepto i regenero».

### La cortina, desde Configuració (09-11-2026, `20270517110000`)

Tabla `cortina_config` (una fila, `id = 1`): `activa` (nace **false**), `contrasenya` (en claro, 8–100),
`hash_token` (SHA-256 del token PBKDF2; `^[0-9a-f]{64}$`), `updated_at`, `updated_by` (correo como texto, sin
FK: el rastro no depende de que la cuenta siga existiendo). CHECK `cortina_config_parella`: contraseña y huella,
juntas o ninguna. RLS activada y **sin GRANT** para `anon` ni `authenticated`. RPC: `cortina_config()` y
`cortina_activar(bool)` (super_admin), `cortina_desar_contrasenya(...)` (solo `service_role`). Pantalla:
`SeccioCortina` (Configuració › General, solo la monta el super_admin), cliente `lib/cortina.ts`. Detalle del
funcionamiento y de la postura de seguridad en `context/09`.

### Datos fiscales y de facturación, CB y fecha de alta (09-11-2026, `20270517100000`)

Revisión de la Taula mestra por la Fundació (columna de Sebas, filas 1.3 y 1.5). En las dos fichas (`productores` y
`entidades`, como `nif` y `razon_social`):

- **`regim_iva`**, lista cerrada por CHECK `*_regim_iva`: `general` · `reagp` · `simplificat` · `exempt` (exento o no
  sujeto) · `altres`. Un valor fuera da `23514`.
- **Domicilio fiscal** en tres columnas, `domicili_fiscal`, `codi_postal_fiscal` (CHECK de cinco cifras, el mismo
  `errorCp` de la pantalla) y `poblacio_fiscal` (texto libre: puede no ser un municipio del catálogo). **Regla única, en
  bloque**: si `domicili_fiscal` tiene texto, los documentos usan los tres campos fiscales; si no, la dirección de la
  ficha (`direccion`, `codigo_postal`, `poblacion`). Nunca se mezcla calle fiscal con código postal de la ficha. La
  aplica `dada_fiscal(p_domicili_fiscal, p_fiscal, p_fitxa)` (inmutable, sin EXECUTE para nadie: solo la llaman
  funciones `security definer`) dentro de `convenio_datos_org()` (convenio y su firma), `calcular_cierre()` (CD anual),
  `calcular_certificado_periodo()` (CD por intervalo y por oferta; también la `provincia` del 182 sale del CP fiscal) y
  `calcular_certificat_recepcio()` (CR), copiadas de su última definición y cambiando solo eso y la comprobación de «falta
  domicili» (con el fiscal completo ya no bloquea aunque la dirección de la ficha esté vacía). Lo emitido no cambia: lleva
  su copia congelada. `firmar_convenio_por_enlace` y `registro` siguen rellenando la dirección de la ficha (lo que escribe
  quien firma ya manda en la copia congelada del convenio).
- **Contacto de facturación**: `contacte_facturacio_nom` y `contacte_facturacio_email` (CHECK de formato, el de
  `errorCorreu`). Solo se guardan: **no cambian a quién se envía nada** (certificados y facturas siguen saliendo al correo de
  la ficha). Si se quiere usarlos como destinatario, es otro cambio.
- El titular edita los seis campos por `actualitzar_fitxa_productor/entitat` (lista blanca ampliada; el arnés lo afirma con
  `errorExigit`: el valor inválido tiene que llegar a la columna y chocar con su CHECK).
- **`data_alta` automática**: trigger `BEFORE INSERT` `productores_data_alta`/`entidades_data_alta`
  (`trg_fitxa_data_alta()`): si llega vacía, hoy en Europe/Madrid (`date` en productores; texto `AAAA-MM-DD` en entidades,
  donde conviven valores heredados como «2020»). Las vacías se rellenaron con `created_at` (en el clon, 398 productores y 95
  entidades; las del ARA quedan con la fecha de la importación). Sigue editable por el equipo.
- **Dos fechas de alta (Plan 2 B4, `20270519100000`, 10-11-2026)**: `data_alta` = «Data d'alta a l'organització»
  (cuándo entró en la red de la Fundació; editable por el equipo y por el importador, que acepta `dd/mm/aaaa`, ISO o
  solo el año; en el ofertant un año se guarda como 1 de enero) y `created_at` = «Alta a la plataforma» (solo
  lectura, Gestió interna). Las dos, solo equipo. Detalle en `context/06` §6.4.
- **Forma jurídica `cb`** (Comunitat de béns) en `tipus_empresa_valid()`, junto a `sat` y `sc` (`20270512100000`).
- **«Cooperativa agrària» fuera del catálogo `tipus_activitat`**: la Fundació pidió **eliminarla**; `20270512100100` había
  hecho lo contrario (ampliarla a los dos papeles, leyendo la petición sin la palabra «Eliminar»). Se quita de las fichas
  (`array_remove`; no hay FK) y del catálogo. La forma jurídica `cooperativa` se queda: es la forma legal, no la actividad.


### Operativa del productor (Plan 2, A4, `20270521100000`, 10-11-2026)

**T4 · un solo origen**: lo que el productor hace (actividad, productos, comercialización, lugares) son columnas de
`productores` y filas de `productor_ubicaciones`. La ficha del equipo (pestaña Operativa), «La meva organització» del
productor y la sección 1 del diagnóstico editan **las mismas columnas** con los mismos controles (`campsFitxa.ts`,
bloque `ofertant`). El cuestionario ya no las pregunta.

- **Columnas nuevas de `productores`**: `productes_principals text[]` (⊆ habituales, sin tope; la pantalla recomienda
  ≤5), `varietats jsonb` (`{producte: [varietats]}`, solo de habituales, ≤80 caracteres), `volum_produccio jsonb`
  (`{producte: kg/any}`, solo de principales), `envasos_habituals text[]` (`caixes · palets · granel · sacs · altres`),
  `canals_comercials text[]` (8 valores), `tipologia_clients text[]` (8 valores), `facturacio_rang text`
  (`<100k · 100k-500k · 500k-2M · >2M`; **P2**; desde el 16-11-2026, `20270527100000`, **solo el rango**: la cifra
  `facturacio_anual_eur` se retiró por contradecirlo —5.000 € en «100k-500k»—, queda nula por trigger hasta su `drop`, deuda 179),
  `volum_comercialitzat_kg numeric ≥0`, `suport_interes text[]` (**P6**: se conserva como campo opcional; la Fundació
  confirma si se quita). `productos_habituales` y `temporada` ya existían: desde A4 **son origen** (antes los derivaba
  `desar_diagnostic`). Cada lista lleva su CHECK (`23514`).
- **Trigger `productores_operativa`** (`before insert or update of productos_habituales, productes_principals,
  varietats, volum_produccio, temporada`): **PODA, no rechaza** — limpia espacios y repetidos de los habituales, quita
  de principales lo que no es habitual, de variedades lo que no es habitual y de volumen y temporada lo que no es
  principal. Una forma incorrecta (un mapa que no es objeto, meses fuera de 1–12) sí da `22023 operativa_invalida:
  <camp>`. Se eligió podar porque desmarcar un habitual en pantalla no debe obligar a limpiar a mano tres mapas
  (`podaOperativa()` de `campsFitxa.ts` hace lo mismo en el navegador para que la pantalla no enseñe lo que se va a
  podar).
- **`productor_ubicaciones`**: `dies_setmana int[]` (⊆ 1..7, lunes = 1) y `franges jsonb` (`[{inici, fi}]`, como mucho
  4, `HH:MM`, inicio < fin: `franges_valides()`, IMMUTABLE). **Un solo `es_principal` por productor**: índice único
  parcial `productor_ubicaciones_un_principal`; el trigger `trg_ubicacio_principal` marca principal el primer lugar
  (before insert) y, si se borra el principal, marca el primero por alias (after delete). La migración dejó uno por
  productor (backfill) y limpió duplicados. Cambiarlo: `fixar_lloc_principal(p_lloc)` (§4bis).
- **Cuestionario v3** del productor (vigente; la v2 queda `vigente=false`): la v2 sin `families`, `productes`,
  `productes_principals`, `volum_producte`, `temporada`, `ubicacions`, `logistica_modes`, `condicions_logistiques` ni
  `suport` (2.6: «sin transporte ni otras condiciones logísticas»). Quedan 8 preguntas (excedentes, previsión, gestión
  actual, causas, salidas). Los diagnósticos ya guardados conservan sus respuestas.
- **Backfill** desde `diagnostics.respostes`, solo a huecos: `productes_principals`, `volum_produccio` (de
  `volum_producte`) y `suport_interes`.
- **`diagnostic_datos()`** añade la clave `operativa` (actividad, productos, principales, variedades, volumen,
  temporada, envases, canales, clientes, facturación, volumen comercializado, apoyo y `llocs` con alias, municipio,
  principal, días, franjas y horario, el principal primero). La pinta `ResumDiagnostic` con `lib/operativaLlegible.ts`.

### Excedentes del diagnóstico por producto y causa (Plan 2, A3, `20270522100000`, 10-11-2026)

Filas 2.3 y 2.4 de la Taula mestra y D7. Sustituye las 8 preguntas **generales** de excedentes del cuestionario v3
(`situacions_excedent`, `frequencia_excedent`, `volum_excedent`, `previsio`, `antelacio`, `canals_actuals`, `causes`,
`sortides_interes`), que tenían un vocabulario de causas propio, por un registro en **tablas propias** que habla el
idioma de las ofertas: causa = `causas.codigo` (el mismo de `excedentes.causa_codigo`) y destino = modalidad.

- **`diagnostic_productes`** (`productor_id` → `productores` cascade, `producte`, `sense_excedent`, `observacions`
  ≤2000; único `(productor_id, producte)`): un bloque por producto principal (o conservado).
- **`diagnostic_excedents`** (`productor_id`, `producte`, `causa_codi` → `causas`; FK compuesta
  `(productor_id, producte)` → `diagnostic_productes` cascade; único `(productor_id, producte, causa_codi)`):
  `frequencia` (puntual · estacional · mensual · setmanal · varies_setmana), `volum_kg ≥0` (**P7**: kg libres, «aproximat,
  cada vegada que es produeix»), `gestio_actual text[]` (2.4, **por causa**: venda_alternativa · donacio · transformacio ·
  altres_aprofitaments · residu · altres), `destins_interes text[]` (donacio · venda · maquila; puede quedar vacío) y
  `detall` ≤500. Frecuencia, kg y gestión son **nullable**: se guarda a medias y `complet` los exige.
- **`diagnostic_accions`** (`excedent_id` cascade, `desti`, `descripcio` ≤2000, `estat` pendent · en_curs · feta ·
  descartada, `notes` ≤2000, `feta_at/per`, `actualitzat_at/per`; único `(excedent_id, desti)`): **una acción por
  destino marcado** (decisión b de Carles). La nota de seguimiento **la ve la organización** (no es una nota interna).
- **Dos capas**: solo `select` a `authenticated` (RLS «equip o propi»; las acciones, por su excedente) y todo a
  `service_role`. El borrado de una ficha las arrastra por cascada (`borrar_ficha_completa()` no cambia). Las FK a
  `auth.users` entran solas en el traspaso de autoría del equipo.
- **`causas.nombre_es`**: los valores de `CAUSES_ES` (`_shared/camposOferta.ts`, que se conserva para el intake);
  `tests/excedentsLlegible.test.ts` vigila la paridad.
- **Productos que dejan de ser principales** (decisión a): su bloque, sus excedentes y sus acciones **se conservan**
  (`principal:false`, `ordre:null`, al final), no cuentan para `complet` y la pantalla los pone aparte («Ja no és
  principal», botón «Treu-lo»). Por eso `producte_fora_principals` solo salta al **crear** un bloque de un no-principal.
  Se descartó podar como en A4 porque el productor también edita sus principales y un clic suyo borraría el seguimiento
  del equipo.
- **`complet` en vivo**: `diagnostic_falten_productor(p)` (invoker, bajo RLS) devuelve `operativa_productes`,
  `operativa_principals`, `operativa_lloc` (sin lugar principal con días o franja), `excedents:<producte>` (principal sin
  causas ni «sense excedent») y `dades:<producte>:<causa>` (falta frecuencia, kg o gestión). La usan `diagnostic_estat`,
  `diagnostics_equip`, `diagnostic_datos` y el guardado; `diagnostics.complet/falten` quedan como foto del último
  guardado. `diagnostic_estat` añade `excedents_n` y `accions_pendents`.
- **`diagnostic_excedents_json(p)`** (interna, solo `service_role`): `[{producte, principal, ordre, sense_excedent,
  observacions, causes:[{id, causa, causa_nom{ca,es}, frequencia, volum_kg, gestio_actual, destins, detall,
  accions:[…]}]}]`; la sirven `diagnostic_datos.excedents` y `expedient_datos.diagnostic.excedents`.
- **Cuestionario**: el v3 del productor pasa a `vigente=false` **sin v4**; `questionaris_diagnostic`, `regles_pla` y
  `mesures_prevencio` quedan sin camino en pantalla (comentario de tabla). Las respuestas v3 guardadas se conservan en
  `diagnostics.respostes/sobre` y solo se enseñan («Respostes del qüestionari anterior») mientras el productor no tenga
  ningún bloque de excedentes. `provisional` sale `false` cuando el cuestionario con el que se contestó ya no es vigente.
- **Ventana base → frontend**: `desar_diagnostic` se conservó hasta publicar A3; se retiró con la deuda 175
  (`20270524100000`).
- **Cruce con las ofertas** (aceptación de A3): `excedentes e join diagnostic_excedents d on d.productor_id =
  e.productor_id and d.producte = e.producto and d.causa_codi = e.causa_codigo`.

### Naturalesa de la organización (Plan 2, A5, `20270523100000`, 10-11-2026)

**Qué es.** Fila 2.7 de la Taula mestra: «Entitat social» (fundacions, associacions, sense ànim de lucre) o «Empresa».
Es un eje de la **organización**, distinto del papel (ofertant/receptor) y de `tipo_receptor` (lo que la receptora hace
con el excedente). Columnas en `organizaciones`:

- `naturalesa` (`entitat_social` · `empresa`, CHECK) y `naturalesa_origen` (`suggerida` · `confirmada`, CHECK), con
  `organizaciones_naturalesa_coherent`: las dos nulas o las dos llenas.
- **Sugerida, no impuesta.** `naturalesa_suggerida(p_nif, p_forma)` (inmutable, pura; `authenticated` la ejecuta): NIF
  `G·R·P·Q·S` → entitat_social; `A·B·C·D·E·J·N·U·W`, DNI y NIE → empresa; **F (cooperativas), H y V no dicen nada**
  (pueden ser las dos cosas: el plan decía «G·R·F», se dejó F fuera a propósito) y decide la forma jurídica
  (`fundacio`/`associacio` → social; `sl`/`sa`/`autonom`/`sc`/`cb`/`sat` → empresa); si tampoco, `null`.
  `src/lib/naturalesa.ts` es el espejo (paridad en `tests/naturalesa.test.ts`).
- Los triggers `trg_entidades_naturalesa` y `trg_productores_naturalesa` (after insert or update of nif, forma,
  organizacion_id) llaman a `refresca_naturalesa_suggerida(org)` (interna, solo `service_role`): recalcula la
  sugerencia con el NIF de la entidad y, si no hay, el del productor; **nunca toca una confirmada**. Backfill en la
  migración (clon: 163 empresa y 47 entitat_social sugeridas, 522 sin sugerencia).
- **Solo la CONFIRMADA surte efecto** (decisión de la sesión, para cumplir la compatibilidad hacia atrás: las fichas de
  prueba con DNI o B salen «empresa» sugerida y no pueden perder nada). La confirma `fixar_naturalesa()` (§4bis), el
  importador (columna «Naturalesa», §6) o «Nova entitat» al crear.
- **Regla P8 en tabla**: `modalitat_naturalesa_compat(modalitat, naturalesa)`, catálogo legible por `authenticated`, sin
  escritura: entitat_social → donacio·venda·maquila (no se restringe nada a las sociales); empresa → venda·maquila.
  `modalitats_compatibles_meves()` (Mercat) y `comprova_interes()` (interés propio y asistido) cruzan con ella **solo si
  `naturalesa_origen = 'confirmada'`**; mismo mensaje de rechazo que la compatibilidad por tipo.
- `v_organizaciones` añade `naturalesa, naturalesa_origen` al final; `exportar_entitats()` (drop + create) añade la
  columna `naturalesa` al final, **solo la confirmada** (exportar → reimportar sigue siendo `sense_canvis`).
- Importador: los wrappers `importacio_normalitza_fila` / `importacio_aplica_fila` envuelven a las de B4 (renombradas
  `*_b4`) y añaden la clave `naturalesa`; desconocida → aviso `naturalesa_desconeguda`; distinta de la confirmada →
  `canvi` en `organizaciones.naturalesa` (antes = la confirmada, o nulo si solo era sugerida) y al aplicar queda
  confirmada.

### Detalle del retorno, días de recogida y Maps propio de la oferta (17-11-2026, `20270528100000`)

Fase A del punto 3. Cuatro columnas nuevas en `excedentes`, todas opcionales (nada se rellena hacia atrás) y sin
cambios de GRANT (la tabla ya da SELECT/UPDATE a `authenticated`, sin INSERT: escribe `crear-oferta` con
`service_role`):

- `retorn_envasos_detall text` (≤ 400, `excedentes_retorn_detall_llarg`): QUÉ envases hay que devolver. El nombre es
  distinto porque `retorn_envasos` ya existía y guarda la respuesta «Sí»/«No».
- `retorn_envasos_quantitat integer` (> 0, `excedentes_retorn_quantitat_positiva`): CUÁNTOS.
  Las dos solo se guardan con `retorn = «Sí»` (`retornDetall()` de `_shared/oferta.ts`).
- `dies_recollida smallint[]` (`<@ {1..7}`, `excedentes_dies_recollida`): días de la semana, 1 = dl … 7 = dg (los de
  `productor_ubicaciones.dies_setmana`); vacío = null. Solo lo pregunta el panel.
- `gmaps_url text` (`^https?://`, ≤ 500, `excedentes_gmaps_url`): el enlace de Maps de **esta oferta**, para cuando su
  lugar no tiene uno; en el texto manda sobre el del lugar (`mapsOferta(fila.gmaps_url) || ubi.gmaps_url`).

`textoOfertaDeFila` y `crearExcedente` los leen y escriben; ningún trigger los toca. Detalle del formulario en
`context/06ter` y de los pasos en `context/06bis`.

### Causas y subcausas (17-11-2026, `20270529100000`)

Fase B del punto 3 (fila 3.6): el mismo catálogo para la oferta y el Diagnòstic operatiu.

- **`causas`** gana `activa boolean not null default true` y `orden smallint`. Siembra (upsert) **C1–C7** con orden 1–7:
  Oferta i planificació · Demanda i comercialització · Preu i rendibilitat · Qualitat i requisits comercials ·
  Capacitat operativa · Logística i conservació · Factors externs i sanitaris (y su `nombre_es`). Las 8 de antes (CE,
  CL, CN, EX, FC, GD, MQ, PR) quedan `activa = false`, `orden = null`; **no se borran** (las citan ofertas, diagnósticos,
  albaranes y snapshots de documentos).
- **`subcausas`** (`codigo` pk `C<n>.<m>`, `causa_codigo` → `causas`, `nombre`, `nombre_es`, `orden`, `activa`; check
  `codigo like causa_codigo || '.%'` y nombres no vacíos): 20 filas sembradas. RLS activada, política `"subcausas:
  lectura"` (`using (true)`), **solo SELECT para `authenticated`** (sin escritura; `anon` nada).
- **`excedentes.subcausa_codigo`** (fk a `subcausas`, índice parcial). Trigger **`excedentes_subcausa`** (`before insert
  or update of subcausa_codigo, causa_codigo`; función `trg_excedentes_subcausa()`, sin EXECUTE para nadie): con
  subcausa, **deriva `causa_codigo` (su categoría) y `causa` (el nombre en catalán)**; rechaza con `22023`
  `subcausa_invalida` (no existe), `subcausa_inactiva` (solo al elegirla) o `subcausa_incoherent` (una `causa_codigo`
  explícita distinta). En un UPDATE que no toca ninguna de las dos, no hace nada. Sin subcausa (WhatsApp, ofertas de
  antes), la causa queda como venga.
- **`editar_oferta()`** (misma firma, solo `service_role`): admite `subcausa_codigo` en `p_canvis` (activa y existente,
  si no `22023 subcausa_invalida: …`); la causa la cambia el trigger.
- **`diagnostic_excedents.subcausas text[] not null default '{}'`**: varias subcausas de la causa del excedente,
  opcionales. `desar_excedents_diagnostic()` (cuerpo completo recreado) las valida —`subcausa_desconeguda`,
  `subcausa_incoherent: <causa>:<sub>`, `subcausa_inactiva` salvo que ya estuviera guardada— y las guarda en el orden
  del catálogo; además rechaza `causa_inactiva` al **crear** un excedente con una causa vieja (uno guardado se
  conserva). `diagnostic_excedents_json()` añade `subcausas: [{codi, nom: {ca, es}}]` en orden (lo leen el PDF del
  diagnóstico y el expediente: «Subcausa: …» en la celda de la causa, `celaCausa` de `_shared/excedentsLlegible.ts`).
- Comprobado en el clon: `auditoria_funcions_obertes()` = 0; el arnés suma 4 checks por cuenta (`causas` leer;
  `subcausas` leer, insertar y actualizar denegados).

### Esborranys de oferta y edición completa (17-11-2026, `20270530100000`)

Fase C del punto 3 (filas 3.1.2 y 3.7 del Excel de la Fundació). Pantallas en `context/06ter`; RPC en `context/04bis`.

- **`excedentes.estado = 'esborrany'`** (el check de estado lo admite). Es un estado NUEVO: `borrador` ya significaba
  «oferta convertida en espigolada» (su etiqueta pasa a «En espigolada»). Un esborrany **no circula**: sin
  `id_excedente` ni `texto_oferta` (se asignan al publicar: la fecha del `E-…` es la de publicación y no hay huecos), no
  sale en el Mercat ni en ninguna política de lectura de externos que no sea la del propio productor (la RLS de
  siempre: `mis_productores()` o `es_intern()`), no dispara avisos, correo, validación ni priorización.
- **`dades_esborrany jsonb`**: las respuestas del formulario tal cual (claves del cuestionario, no columnas). Check
  `excedentes_dades_esborrany` (solo con `estado = 'esborrany'`) y `excedentes_esborrany_minim` (un esborrany necesita
  `productor_id` y `producto`). Índice parcial por productor sobre los esborranys. Las columnas se rellenan también
  (`filaDeDades()`), para que la lista enseñe producto, kilos y foto.
- **Trigger `excedentes_esborrany`** (`before update of estado`, función sin EXECUTE para nadie): un esborrany solo
  pasa a `publicada` o `pendent_validacio` por la vía normal (`22023 esborrany_nomes_es_publica` para cualquier otro
  estado), una oferta nunca vuelve a esborrany (`22023 esborrany_no_torna`) y al salir se anula `dades_esborrany`.
- **`trg_excedentes_validacio`** se dispara también en `update of estado` desde esborrany (antes solo en insert): una
  oferta de productor publicada desde su esborrany nace `pendent_validacio` igual que un alta directa.
- **`trg_no_esborrany`** en `oferta_respuestas` y `canalizaciones` (before insert): `22023 oferta_esborrany`. Nadie
  muestra interés en un esborrany ni lo canaliza, ni por RPC asistida.
- **`trg_excedentes_fotos_orfes`** (after delete): las fotos de un esborrany borrado van a `fitxers_orfes` (las vacía
  `recordatorios-documentales`), como las de una ficha borrada.
- **`esborrar_esborrany_oferta(p_id uuid)`** (`security definer`, `revoke … from public, anon`): borra un esborrany. El
  permiso va antes que la existencia (`42501` si no es de `mis_productores()` ni `es_intern()`), después `22023
  oferta_inexistent` y `22023 no_es_esborrany` (una oferta publicada **no se borra nunca** por aquí).
- **Excluyen los esborranys**: `kpis_equip()`, `canalitzacions_actives()`, `bloqueigs_esborrat_fitxa()` (un esborrany no
  bloquea borrar la ficha: se arrastra) y `v_entitats_llistat` (contadores de ofertas).
- **`editar_oferta()`** (misma firma, solo `service_role`) acepta además, con su validación: `ubicacion_id` (de la
  misma entidad; `ubicacio_aliena`), `gmaps_url` (`maps_invalid`), `format_entrega` (`format_invalid`),
  `retorn_envasos` Sí/No (`retorn_invalid`), `retorn_envasos_detall`, `retorn_envasos_quantitat` (`retorn_quantitat_invalid`),
  `producte_al_camp`, `dies_recollida` (`dies_invalids`), `fotos` (≤3, de la carpeta de la entidad: `massa_fotos`,
  `foto_aliena`) y `foto_producte`. Cada clave que llega queda en `excedentes_canvis`. **Nunca escribe la ficha de la
  entidad ni sus lugares** (crear un lugar nuevo es «Afegir un lloc nou», que va por su RPC de siempre).
- Comprobado en el clon: `auditoria_funcions_obertes()` = 0; el arnés suma checks de esborranys (ver `context/13`).

### Precios de referencia por producto, año y mes (17-11-2026, punto 3 fase D1, `20270531100000`)

**Para qué**: un precio de referencia por producto y mes que el equipo valida, sacado de dos fuentes públicas, para
valorar las canalizaciones, albaranes y certificados. **Desde la D2 (`20270601100000`, sección siguiente) valora las
canalizaciones** con el precio del mes de su albarán.

- **`productos`** gana `preu_manual boolean not null default false` (no se busca en ninguna fuente: cada mes vale el
  manual vigente, `costes_producto`) y `nombre_es` (nombre en castellano, para casar con Mercabarna).
- **`preus_fonts_estat`** (PK `font` gencat·mercabarna): `url`, `automatic`, `etag`, `last_modified`,
  `darrera_comprovacio_at`, `darrer_resultat` (nou · sense_canvis · duplicat · error), `darrer_error`,
  `darrera_carrega_at`, `actualitzat_per`. Sembrada con la URL del XLS de Gencat («preus percebuts pels pagesos»,
  €/100 kg, mensual) y la página de estadísticas diarias de Mercabarna (€/kg, precio más frecuente del día).
- **`preus_carregues`**: cada fichero descargado, tal cual (`fitxer_path` en el bucket privado **`preus-fonts`**,
  sin políticas, 20 MB; `sha256`, `etag`, `last_modified`, `data_font`, `periode_fins` —el último mes con dato de
  Gencat—, `files`, `productes`, `estat` pendent · validada · descartada, `origen` job · manual, `motiu`). Únicos
  `(font, sha256)` y, en Mercabarna, `(font, data_font)`: una carga por día.
- **`preus_observats`**: las filas leídas (`codi_font`, `nom_font`, `exercici`, `mes`, `dia` —solo Mercabarna—,
  `valor_original`, `unitat`, `eur_kg` normalizado, máx./mín. de Mercabarna). Solo unidades de peso: «€/unitat»
  (CALÇOTS) o «€/dotzena» quedan con `eur_kg` null y no proponen nada.
- **`productes_fonts`**: la equivalencia producto ↔ nombre (y código Gencat) en cada fuente; `origen` sembra · equip.
  Sembradas 29 de Gencat por código y 105 de Mercabarna por nombre en mayúsculas. Única `(producto, font, upper(nom_font))`.
- **`preus_referencia`** (PK `producto, exercici, mes`): `eur_kg` (> 0), `font` gencat · mercabarna · manual,
  `font_nom`, `font_dies` (días de Mercabarna capturados en el mes), **`font_mes`** (de qué mes sale el valor; null =
  el mismo mes o manual; `20270602100000`), `proposta_eur_kg` (lo que proponía la fuente al validar:
  así se ve si la fuente cambia después), `carrega_id`, `motiu`, `validat_per`, `validat_at`.
  **`preus_referencia_hist`**: cada valor sobrescrito o borrado (trigger `trg_preus_referencia_hist`).
- **Precedencia** (`preus_fonts_mes` → `preus_calcula_mes`; regla del cliente del 17-11-2026, `20270602100000`):
  producto `preu_manual` → el manual vigente; si no, **Gencat manda**: el mes pedido o, si Gencat no lo trae, **el
  último mes publicado de ese producto hasta el mes pedido** (nunca uno posterior), de la carga no descartada más
  reciente; un producto con Gencat no mira Mercabarna. Solo sin Gencat: **Mercabarna, un valor por mes** = la media
  de los precios del **último día capturado** del mes, y solo con el mes **cerrado** (hora de Madrid); después, manual.
  La propuesta devuelve `gencat_mes`, `proposta_mes_font` y `validat_font_mes`; `preus_desa_mes` guarda `font_mes`.
- **Lo validado no se actualiza solo**: si se validó con el último Gencat de un mes anterior y después Gencat publica
  el mes, la pantalla no lo da por «la fuente ha cambiado» (`fontHaCanviat` lo excluye). Un fichero nuevo que revise
  el MISMO mes sí avisa. Cambiarlo es decisión del equipo (editar la celda con motivo).
- **Propuesta del alta de oferta** (`20270603100000`, 17-11-2026, petición del cliente): `preu_proposta_oferta(producto,
  fecha)` (interna) → `preus_vigents_oferta()` (gana la columna `dia`) y el bot (`_shared/intake.ts`). Orden: el validado
  del mes de hoy manda; si no, para un producto **solo de Mercabarna** (sin Gencat con datos y sin `preu_manual`), el
  **precio del día** (`preu_dia_mercabarna`: el último día capturado hasta hoy, media de sus equivalencias),
  provisional y con su fecha; si no, como antes (último validado o manual). Solo es la PROPUESTA: la tabla de
  referencia sigue mensual y la donación toma el precio validado del mes de su albarán (`preu_referencia_de`).
- **Origen de un precio manual** (`20270604100000`, 17-11-2026, petición del cliente): un precio `manual` **no es
  oficial** (ni Gencat ni Mercabarna) y tiene que decirlo siempre, con **cómo se decidió** y **de qué fuente sale**.
  `costes_producto` gana `criteri` (check: `producte_semblant` · `mediana_familia` · `mediana_global` · `font_externa`
  · `fixat_equip`) y `font_origen` (texto; NULL = «sense font disponible»); las dos también en `costes_producto_hist`,
  y el trigger `trg_costes_producto_hist` guarda la fila anterior cuando cambia el valor **o** el origen. Se fija con
  `fixar_origen_cost_producte(producto, criteri, font_origen)` (`pot_aprovar`; `criteri_invalid`, `cal_font` —un
  producto parecido o una fuente externa sin decir cuál—, `sense_cost`; 22023). No cambia ningún valor ni documento.
  Producción: los 19 manuales del 17-11-2026 con su origen (`scripts/data/origen-preus-manuals.sql`, fuera de git):
  7 producto parecido (Paraguaià←Préssec, Fesol←Mongeta, Xicòria←Escarola, Colrave←Col, Calçot←Ceba de Gencat;
  Nyora←Pebrot, Yuca←Moniato de Mercabarna), 4 mediana de familia, 6 mediana global, Nabiu y Garrofa fijados por el
  equipo sin fuente. **Unidades de Gencat**: vienen en €/100 kg y se guardan en €/kg (`eur_kg = valor/100`; 1.747
  filas comprobadas el 17-11-2026, 0 mal convertidas; el safrà ya viene en €/kg); de Mercabarna solo cuenta lo que da
  en €/kg (el calçot, por manat, queda con `eur_kg` nulo y no se usa).
- **`preu_referencia_de(p_producto, p_data)`** (interna, sin EXECUTE para sesiones; para D2): el validado del mes;
  si no lo hay, el último validado anterior (`provisional`, `origen = anterior`); si tampoco, el manual vigente.
- RLS en las seis tablas: SELECT con `es_intern()`; `authenticated` solo SELECT; `anon` nada. Se escribe por RPC
  (§4bis) y la Edge Function `preus-fonts`. Las columnas de autoría del equipo entran solas en `equip_columnes_autoria()`.
- `pendents_equip()` gana la cola 18.ª **`preus`**: cargas de Gencat `pendent` + fuentes con `darrer_resultat = 'error'`.

### El precio del mes del albarán (17-11-2026, punto 3 fase D2, `20270601100000`)

**La regla (opción A del cliente, «el certificat agafa els preus del mes en què es van generar els albarans»)**: cada
canalización guarda su valor por kilo, su FUENTE, el MES DEL ALBARÁN y si es PROVISIONAL. El certificado aplica lo
guardado; si algo es provisional, no se emite.

- **`canalizaciones`** gana `preu_font` (declarat · gencat · mercabarna · manual · fixat · historic), `preu_mes_albara`
  (día 1 del mes del albarán), `preu_mes_font` (mes de ORIGEN del precio: hereda `preus_referencia.font_mes`, así
  que con el último Gencat puede ser anterior al del albarán), `preu_font_dies` (Mercabarna),
  `preu_provisional boolean not null default false`, `preu_certificat` (número del certificado emitido que lo congeló)
  y `preu_certificat_at`. Índice parcial por `preu_mes_albara` (no anuladas).
- **Mes del albarán** (`mes_albara_canalitzacio`): el mes (Madrid) del **REC de la oferta** (el primero creado; o el
  de la jornada si es espigolada); sin REC, el de la canalización. Todas las salidas de una oferta comparten el valor
  de su único REC, que es el que imprime.
- **Al crear la canalización** (`trg_canalizaciones_valoriza` → `valoracio_canalitzacio`): coste declarado en la
  oferta → `declarat`, definitivo; si no, `preu_referencia_de(producto, mes del albarán)`: validado del mes →
  definitivo con su fuente; si no, el último validado → **provisional**; sin ninguno → null y provisional. Un coste
  explícito al insertar (sin sesión) → `fixat`. Venta y maquila se valoran igual (no van al certificado).
- **Protección** (`canalizaciones_protegeix_preu`, BEFORE INSERT/UPDATE): con sesión, nadie escribe `preu_*`; el coste
  de una conciliada o certificada no se cambia (`42501 preu_canalitzacio_protegit` / `canalitzacio_certificada`); un
  cambio directo del equipo en una no conciliada la deja `fixat`. Bypass solo `redestina.ajust_preus` (los ajustes de
  esta sección) y `redestina.traspas_autoria`.
- **Rastro** `canalizaciones_preu_hist` (coste/fuente/mes/provisional anterior y nuevo, `motiu` mes_validat ·
  mes_revalidat · conciliacio · conciliacio_retroactiva · canvi_directe, `detall`, `canviat_per`, `canviat_at`): trigger
  AFTER UPDATE si cambia algo de eso. RLS: SELECT `es_intern()`; sin escritura para sesiones. `canviat_per` entra en
  `equip_columnes_autoria()`.
- **Al validar un mes** (triggers por sentencia `preus_referencia_aplica_ins/_upd` → `preus_ajusta_canalitzacions`):
  las provisionales de ese mes de albarán y producto, no anuladas ni certificadas, pasan al precio validado
  (`mes_validat`); las definitivas del mismo mes con fuente de referencia cuyo precio cambia (revalidar) también
  (`mes_revalidat`). Nunca `declarat`, `fixat`, `historic` ni lo certificado. Después, `preus_recalcula_certificats`
  recalcula (best effort) los cierres abiertos y los certificados de intervalo/oferta en borrador afectados.
- **Certificados** (`trg_cierre_preus` en `cierres_donante` y `cierres_periodo`, antes de `*_revisio`): al calcular,
  bloqueo `preus_provisionals` (`bloqueja`, `detall`, `mesos` = [{producto, mes aaaa-mm, n, sense_preu}]; quita el
  `sense_cost` que ya explica); al emitir (o rectificar), `22023 preus_provisionals: <producto (mm/aaaa)…>` y `22023
  preus_canviats` si una línea no coincide con el coste de su canalización; al emitir, sella `preu_certificat`; al
  reiniciar uno de prueba, lo quita. Snapshots: `cierre_datos_certificado`/`periodo_datos_certificado` añaden
  `fonts_valor` (fuentes distintas) y `detall_fonts` (por línea); `albaran_datos` lleva por línea del REC de donación
  `valor_kg` y `valor_font` (`valor_linia_rec`).
- **Conciliación**: `conciliar_albaran` y `conciliacion_retroactiva` ya no pisan el coste: si falta, lo valoran
  (`valora_canalitzacio_si_cal`); un coste explícito en la retroactiva queda `fixat`.
- **Backfill** (deuda 128, cerrada): todas con `preu_mes_albara`; con coste → `historic` (no se mueven); las de
  certificados emitidos, selladas; sin coste ni certificado → provisionales (se valoran al validar su mes).
- **Lectura del equipo**: `preus_canalitzacions_mes(p_exercici, p_mes)` (producto, provisionales, sense_preu, kg, ids).
  Internas sin EXECUTE: `mes_albara_canalitzacio`, `valoracio_canalitzacio`, `preus_vigents_oferta` (solo
  `crear-oferta`), `valora_canalitzacio_si_cal`, `preus_ajusta_canalitzacions`, `preus_recalcula_certificats`,
  `preus_provisionals_certificat`, `preus_provisionals_text`, `fonts_valor_certificat`, `valor_linia_rec`.
- **La oferta**: `crear-oferta/campos` propone `cost_referencia` = `preus_vigents_oferta()` (el precio de referencia de
  hoy) con `cost_referencia_mes`, `_font` y `_provisional`; el panel solo manda `cost_kg` si el productor lo cambia
  (`lib/valoracio.ts`, `costADeclarar`) y WhatsApp «Mantenir» guarda null. Así, sin cambiarlo, manda el mes del albarán.
- Prueba: `scripts/sql/prova-preu-mes-albara.sql` (con ROLLBACK).

### Resumen de §4 movido de `AGENTS.md` (10-11-2026, A5, para hacer sitio)

**Operativa (A4,
`20270521100000`, T4)**: `productos_habituales`, `productes_principals`, `varietats`, `volum_produccio`, `temporada`,
`envasos_habituals`, `canals_comercials`, `tipologia_clients`, `facturacio_rang` (P2; la cifra, retirada el 16-11-2026),
`volum_comercialitzat_kg`, `suport_interes` (P6); el trigger `productores_operativa` **poda** lo que no cuelga.

### Hectáreas de la oferta (19-11-2026, `20270605100000`)

`excedentes.hectarees numeric(10,2)`, opcional, `excedentes_hectarees_positives` (null o > 0): superficie aproximada
cuando el producto sigue en el campo. Sin cambios de GRANT. `editar_oferta()` se recrea (misma firma; solo
`service_role`) con `hectarees` en la lista `permeses`: número > 0 (si no, `22023 hectarees_invalid`), redondeado a 2
decimales. Las columnas `retorn_envasos_detall`/`retorn_envasos_quantitat` siguen existiendo pero el intake ya no las
pide (deuda 188).

### Asignación viva, anulación y precio acordado (19-11-2026, `20270606100000`…`20270607100000`)

Fase 2 de los puntos 4-6 (RPC y códigos en `context/04bis`, «Asignación en un acto»).
- `canalizaciones`: `anulada_at`, `anulada_per` (FK `auth.users`, set null), `motiu_anulacio`; en **venta**
  `preu_acordat_kg` (≥ 0), `preu_acceptat_at`, `preu_acceptat_per`. Checks `canalizaciones_preu_acordat_check`,
  `_preu_acordat_venda` (fuera de venta, null) y `_preu_acceptat_amb_preu`. Las escribe solo el camino de las RPC
  (trigger `canalizaciones_protegeix_assignacio`).
- `oferta_respuestas`: `aprovat_per` y `assignacio_directa` (true = nivel 1, `assignar_directe`).
- `avisos_tipus_check` admite `assignacio_anulada`.
- 🔴 **Una canalización `anulada` no cuenta para nada**: ni kg cubiertos, ni estado de la oferta
  (`recalcula_estat_excedent`), ni `canalitzacions_actives`, ni las sumas de las pantallas.

### Un REC por recogida; venta y maquila sin albarán (19-11-2026, fase 3 de los puntos 4-6, `20270608100000`…`100400`)

- **Esquema (C1)**: un REC es de una oferta o de una espigolada y puede llevar `canalizacion_id` (solo si es de oferta).
  Índices únicos de REC vivo: `albaranes_rec_canalizacion_uidx` (por canalización), `albaranes_rec_excedente_uidx`
  (solo el **heredado**, sin `canalizacion_id`) y el de espigolada; los tres excluyen `anulado`, `rectificado` y los
  rectificativos (rectificar un REC ya no choca con `23505`).
- **Nacimiento (C2)**: `trg_canalizaciones_crea_albaranes` — donación → ENT + **REC propio en borrador** (línea con
  `kg_confirmados` y `caixes_entregades`); si la oferta ya tiene un REC heredado vivo, solo el ENT (**una oferta nunca
  mezcla los dos modelos**); espigolada → solo ENT; **venta y maquila → nada**. Los OPE en `borrador` (sin número) se
  anularon en la migración; los emitidos siguen el camino heredado.
- Adaptadas: `mes_albara_canalitzacio` (solo el REC heredado; si no, el mes de la asignación), `valor_linia_rec` (un REC
  propio vale lo de su canalización), `albarans_germans_rec` (el hermano de un REC propio es su ENT),
  `propuesta_conciliacion`, `conciliar_albaran` (solo ENT/OPE escriben en la canalización), `conciliacions_automatiques`,
  `v_albaranes_bandeja` (`entidad_id`/`codigo_lote` null en los REC), `operacio_detall`, `pendents_equip`,
  `programar_albarans_recollida`, `canalitzacio_assistida`; `modificar_assignacio` y `anula_canalitzacio` tocan
  también el REC propio en borrador.
- **Validar en un acto (C3)**: ver `context/04bis`. Una venta o maquila validada queda `conciliada` con
  `kg_reales = kg_conciliados` y la oferta se cierra sola (`canalizaciones_tanca_excedent`).
- **Certificados (C4)**: `cierre_base_periodo` casa cada REC propio con su canalización (**reparto 1:1**,
  `excedent_partit` false; el heredado, en proporción); `cierre_base_recepcio` y `calcular_certificat_recepcio` solo
  exigen albarán en donación. El texto del CR (`_shared/pdf/render/cr.ts`) cubre ya las compras y maquilas sin albarán.
- **Documentos propios de una venta o maquila (D4)**: `documentos_externos.objeto_tipo = 'canalizacion'`, visibles al
  equipo y a las dos partes (`canalitzacions_de_les_meves_orgs()`), carpeta del productor; `subir-documento-externo`
  acepta `canalizacion`; `borrar_una_fitxa` se los lleva a `fitxers_orfes`.

### La fecha de una recogida validada es la real (20-11-2026, `20270613100000`)

Lo encontró el E2E del circuito completo (`tests/e2e/circuit-tomaquet.e2e.ts`): la receptora recoge **antes** de la hora
prevista (lo registra hoy y el equipo lo valida hoy). `validar_recollida()` emitía el ENT y el REC con la fecha real
(`recollida_real_at`), pero la canalización se quedaba con la **prevista** en `data_hora_recollida`, que es la que usan
los cierres, los certificados, el 182, el impacto y Entrades i sortides. El albarán decía 20-11, el certificado de la
oferta 21-11, y no se podía emitir hasta el día siguiente («El periode acaba el 2026-11-21 i encara no ha acabat»); en
un cambio de año la misma donación caía en dos ejercicios.

La regla: **al validar** (paso de `recollida_validada_at` de nulo a no nulo) `data_hora_recollida := recollida_real_at`.
Un solo punto, el trigger `canalizaciones_data_real` (`trg_canalizaciones_data_real()`, sin `execute` para nadie), así
valen todos los caminos que validan (`validar_recollida`, el registro asistido, la asignación en un acto). No es un
cambio de hora que avisar: `trg_canalitzacio_avis_canvis()` se salta `recollida_canviada` en ese acto. **Sin backfill**:
lo ya validado no se toca, porque podría mover un certificado emitido (deuda 203).

### Propuesta de cambios, origen de la recogida y Realtime (19-11-2026, fase 5 de los puntos 4-6)

- `20270610100000_proposar_canvis.sql`: `oferta_respuestas.aprovacio` admite **`proposada`** (el equipo propuso cambios y
  espera a la entidad). Columnas `proposta_kg`, `proposta_modalitat`, `proposta_recollida_at`, `proposta_motiu`,
  `proposta_at`, `proposta_per` (valores efectivos completos), `proposta_original` jsonb (lo que pidió la entidad:
  `kg_solicitados`, `modalitat`, `recollida_at`, `preu_ofert`), `proposta_resposta` (acceptada·rebutjada),
  `proposta_resposta_at/_motiu/_per`. Check `oferta_respuestas_proposada_completa`. Trigger
  `respuestas_protegeix_proposta`: con sesión y sin la marca `redestina.escriu_proposta`, nadie escribe `proposta_*`
  ni pone `proposada` (`42501 proposta_protegida`). Aviso nuevo `canvis_proposats`. La cola `respostes` de
  `pendents_equip()` solo cuenta `pendent`, así que una propuesta sale de ella sola; `pendents_meus()` tiene la rama
  `resposta_proposta`; `progres_meves_ofertes()` cuenta `proposada` como «per aprovar»; `canalitzacio_assistida()`
  devuelve `proposta_*`; `manifestar_interes*` sobre una propuesta → `22023 proposta_pendent`.
- `20270610100100_recollida_origen.sql`: `canalizaciones.recollida_origen` (`entitat_receptora` · `equip` · null), escrita
  por `registrar_recollida_escriu()` (el receptor → entitat_receptora; la asistida → equip), rellenada para las ya
  registradas (incidencia; si no, ¿quien registró es miembro de la entidad?), a null con `retornar_recollida`
  (trigger `canalizaciones_origen_recollida`) y protegida como el resto de la recogida. Interna
  `albarans_recollida(p_canalizacion)` (solo `service_role`): los ENT/REC emitidos de esa recogida con su documento vigente.
- `20270610100200_realtime_comptadors.sql`: `supabase_realtime` publica además `avisos`, `convenios`, `albaranes`,
  `firmes_document`, `excedentes_canvis` y `documentos`. Realtime filtra por RLS y por `has_column_privilege`, así que
  las columnas fuera del GRANT (`documentos.envio`…) no salen; un DELETE solo manda la clave primaria.

### `excedentes.espigolada_demanada` (20-11-2026, `20270614100000`)

Quien da de alta la oferta eligió «Espigolada». No es una modalidad (no entra en `modalitats` ni en
`modalitat_receptor_compat`): es una petición de destino. Con origen `panel`/`intake`, `trg_excedentes_validacio` la
manda a `pendent_validacio` aunque `validacio_ofertes` esté apagada; el equipo la convierte con `crear_espigolada()`
(si la crea el equipo, `crear-oferta` la convierte en el acto). `producte_al_camp` la acompaña siempre.

### Quién firma el albarán por Espigoladors (25-11-2026, plan DIC 26 fase 0, `20270615100200`)

`albaranes.signant_equip jsonb` `{nom, rol, firma_ruta}` se congela en el `update` de `emitir_albaran` (lo llaman
también `validar_recollida` y `rectificar_albaran` con la misma sesión) con la cuenta del equipo que emite o valida;
`albaran_datos()` lo copia a la raíz de `documentos.datos` (las versiones `conciliat` y `signat` llevan el de la
emisión) y `trg_albaranes_inmutable` lo protege. Si emite el servidor o un job, la clave no existe y el PDF `albara1p`
conserva el pie «Atentament, Equip de Redestina»; si existe, el pie es la caja «Per Espigoladors» con la firma propia
(`perfiles.firma_ruta`, `context/09`). Lo emitido antes no se tocó (sin backfill).

### Interaccions i seguiment (plan DIC 26, proceso 1.2, `20270616100000`·`100100`, 25-11-2026)

La sección nueva del equipo lee **las mismas filas** de `notes_internes` que el hilo de la ficha: no hay tabla ni copia.

- `tipus` gana `prospeccio`; `seguiment` se conserva como valor heredado (se lee y se acepta, la interfaz no lo ofrece);
  el valor por defecto pasa a `operativa`.
- `resultat` (≤ 1.000): lo que salió del próximo paso; solo con `seguiment_fet_at` (lo escribe `tancar_seguiment`).
- **Previsión de producto** en la propia interacción: `previsio_producte` (FK `productos(nombre)`), `previsio_kg`,
  `previsio_data` — los tres o ninguno— y, opcional, `previsio_ubicacio_id` (FK `productor_ubicaciones`, `set null`) o
  `previsio_ubicacio` (texto ≤ 200). Índices por `data` y parcial por `previsio_data`. 🔴 **No crea oferta** y, como toda
  nota interna, no sale por ningún canal.
- Lectura global: interna `interaccions_base(…)` + `interaccions_filtrades(p_vista pendents|historial|previsions,
  p_filtres, p_ordre, p_limit, p_offset)` → `{total, files}` e `interaccions_facetes(p_vista, p_filtres)` (contrato en
  `context/04bis`). Solo `es_intern()`. Las primeras, `interaccions_llistat`/`interaccions_opcions` (con filtros sueltos
  `p_desde…p_cerca`), se borraron el 01-12-2026 (`20270627100500`, deuda 234).
- Prueba con rollback: `scripts/sql/prova-interaccions.sql` (54 casos).

### Tipus d'operació y espigolada sin jornada (plan DIC 26, fase 3, `20270617100000`…`100300`, 25-11-2026)

- `excedentes.tipus_operacio` **generada** (+ índice): `'espigolada'` si `espigolada_demanada` o `espigolada_id`; si no,
  `'excedent'` (ya cosechado). CHECK `excedentes_espigolada_donacio`: una espigolada es donación.
- `crear_espigolada` y `repartir_espigolada`: `revoke execute` (nadie las llama). La tabla `espigoladas` y las ramas
  `espigolada_id` quedan dormidas para lo heredado (deuda 192). `pendents_equip()` sin `espigolades_per_convertir`.
- `20270617100200`: deshace las jornadas `es_test` abiertas sin movimiento (en producción, BLE y MAG; ALB se queda porque
  tiene canalización).
- `editar_oferta` admite `espigolada_demanada` (`22023 espigolada_no_donacio`, `espigolada_sense_camp`).
- Prueba con rollback: `scripts/sql/prova-espigolada-donacio.sql` (27 casos).

### Filtros de salidas y lugares que heredan de la oferta (plan DIC 26, fase 4, `20270618100000`…`100200`, 25-11-2026)

- `sortides_base`/`entrades_sortides`/`entrades_sortides_resum` (drop + create; borradas las firmas viejas):
  `p_tipus_operacio` (`excedent|espigolada`, `22023 tipus_operacio_invalid`); `p_modalitat` = modalidad REAL
  `coalesce(canalizaciones.valorizacion, excedentes.modalitat, 'donacio')`; compatibilidad: `p_modalitat='espigolada'`
  se trata como tipo. La fila gana `tipus_operacio` (una espigolada sale como `donacio`). El resumen admite
  `p_per='tipus_operacio'` y trae `per_tipus_operacio {excedent, espigolada}`; `per_modalitat.espigolada` sigue
  llegando pero es OBSOLETA (deuda 192); `espigolades` cuenta ofertas distintas de tipo espigolada.
- **El lugar hereda de la oferta** (`trg_excedentes_lloc_des_de_oferta`, AFTER INSERT/UPDATE OF estado, ubicacion_id,
  dies_recollida, hora_recollida_*; estados publicada·pendent_validacio·parcial): copia `dies_recollida` →
  `dies_setmana` y `[{inici,fi}]` → `franges` **si el lugar los tiene vacíos**; nunca pisa ni toca un lugar de otro
  productor. Corrige lo de `20270528100000` («nada de la oferta toca la ficha»): ahora rellena huecos (proceso 3.2).
  Formatos: `dies_recollida smallint[]` y `dies_setmana int[]`, ISO 1 = dilluns … 7 = diumenge.
- **Los días limitan al receptor** (`comprova_hora_recollida`, `20270618100200`): `22023 dia_fora_dies` si
  `dies_recollida` no está vacío y el día (Madrid) no está, **solo en sesiones externas** (bloquea `manifestar_interes`;
  `assignar_directe`, `manifestar_interes_assistit` y `proposar_canvis` pasan). Orden: `hora_passada`,
  `hora_fora_disponibilitat`, `dia_fora_dies`, `hora_fora_franja`.
- Prueba con rollback: `scripts/sql/prova-llocs-i-sortides.sql` (22 casos).

### Operación registrada a posteriori (plan DIC 26, fase 5, proceso 3.7, `20270619100000`…`100300`, 25-11-2026)

- `excedentes.origen` admite `'registre'`: es la marca de «registrada a posteriori» (sin columna propia). No pasa por
  «Per validar» (`trg_excedentes_validacio`).
- Indicador de transacción `redestina.registre_posteriori`: `crear_avis()` devuelve `null` sin insertar (es la única
  que inserta en `avisos`; sin fila no hay `trg_avisos_encola_envio`, ni correo ni WhatsApp) y `registrar_recollida_escriu()`
  se salta `data_anterior`. El PDF del albarán se genera pero no se envía (`envia-albara.ts` solo con
  `recollida_origen = 'entitat_receptora'`; aquí es `equip`).
- `registrar_operacio_realitzada(...)` (firma en `context/04bis`): `siglas_oferta(text)` interna genera el `E-…` con la
  fecha de la operación si no llega; pasos `assignar_directe` → precio del mes de la operación (`redestina.ajust_preus`,
  motivo `registre_posteriori`) → `registrar_recollida_escriu(…,'coincideix',…, origen 'equip')` → `validar_recollida`
  → `registrar_desti_final` → `recalcula_estat_excedent`. La fecha real fija ejercicio y número del ENT y el REC, y el
  mes del precio.
- `sortides_base` gana la columna `registre_posteriori` (`= ex.origen = 'registre'`); `entrades_sortides` no cambia de firma.
- Prueba con rollback: `scripts/sql/prova-operacio-realitzada.sql`.

### Ofertas multiproducto (plan DIC 26, fase 6, proceso 3.3, `20270620100000`…`100600`, 25-11-2026)

Principio: **oferta, interés y canalización siguen siendo uno por producto**; solo se añaden dos identificadores de grupo.
Un solo producto funciona exactamente igual.

- `disponibilitats` (`codi` `D-AAMMDD-XXX-N` único, `productor_id` en cascada, `created_by`) + `excedentes.disponibilitat_id`
  (`on delete set null`: borrar una cabecera nunca arrastra ofertas ni albaranes).
- `sollicituds_recollida` (`disponibilitat_id` y `entidad_id` en cascada, `recollida_at`, `canal`, `estat`
  pendent·resolta·rebutjada, `resolta_at`) + `oferta_respuestas.sollicitud_id` y `canalizaciones.sollicitud_id` (`set null`).
  `estat` lo mantiene solo el trigger `oferta_respuestas_estat_sollicitud` → `recalcula_estat_sollicitud()` (pendent si
  alguna línea pendent/proposada; si no, resolta si hay alguna aprobada; si no, rebutjada), así que sigue siendo cierto
  aunque una línea cambie por las puertas antiguas.
- Las columnas de grupo solo por RPC: `trg_protegeix_grup()` → `42501 grup_protegit` salvo `service_role`, la marca
  `redestina.escriu_grup` o el vaciado.
- RLS de lectura: equipo todo; productor lo suyo; receptor por `disponibilitats_visibles_meves()` (misma regla que
  `excedentes`) y sus solicitudes; el productor ve una solicitud cuando ya hay canalización de una oferta suya
  (`sollicituds_dels_meus_productors()`). `authenticated` solo SELECT.
- Vaciado: `sollicituds_recollida`, `disponibilitats` en `v_ordre` tras `excedentes`/`espigoladas`. `borrar_ficha_completa`
  sin cambios (cascada con la ficha).
- Aviso `sollicitud_resolta` (`objecte_tipo='sollicitud_recollida'`): uno a la entidad y, si hay aprobadas, uno al
  productor; la marca `redestina.agrupa_sollicitud` suprime en `crear_avis()` los `interes_aprovat`, `interes_rebutjat` y
  `sortida_trobada` por línea.
- Fixture: `scripts/crear-multiproducte-prova.ts` (idempotente, solo `TEST-*`/`es_test`; `D-261125-OFE-1` en el clon).
- Prueba con rollback: `scripts/sql/prova-multiproducte.sql`.

## Compactación del canónico (30-11-2026)

Al comprimir §4 de `AGENTS.md` salieron de allí estos detalles, que solo vivían en el canónico:
- Fichas: `tipus_activitat[]` y `perfil_receptor` jsonb; los iconos de `productos` están en `public/icones-productes/`.
- La naturalesa efectiva se calcula en el cliente con `naturalesaEfectiva()` (solo cuenta la confirmada).
- `productores`/`entidades`: `poblacion` siempre es un municipio; si no casa, el texto va a `ubicacio`.

## Envases con retorno (feedback Dani & Sebas 3.5.A-C, 30-11-2026, `20270623100000`)

Por qué: la Fundació no sabía cuántos envases salen de cada productor ni cuándo vuelven (lo llevaba el ARA). Solo
aplica a ofertas con `retorn_envasos='Sí'` (en la práctica, donación o espigolada).

- **`excedentes.envasos_propietari`** (`ofertant` · `fundacio`). El trigger `excedentes_envasos_propietari` lo rellena:
  - con retorno y vacío, `fundacio` si `espigolada_demanada` y `ofertant` si no;
  - sin retorno, lo deja a null;
  - si cambia `espigolada_demanada` y la misma escritura no fija el propietario, lo vuelve a sugerir.
  - Al migrar se rellenaron las ofertas que ya tenían retorno. Para cambiarlo, `fixar_propietari_envasos`.
- **`canalizaciones`**:
  - `caixes_entregades` = envases recogidos (check ≥0). Nace de `oferta_respuestas.caixes_solicitades` en
    `aprova_resposta_intern`, así que el ENT y el REC salen con `num_cajas`.
  - `envasos_retorn_previst date` y `envasos_observacions` (≤400).
  - `caixes_retornades` es la suma de lo no anulado de `envasos_retorns`; vale null si no hay movimientos.
  - Las cuatro columnas las protege `canalizaciones_protegeix_envasos`. Solo pasan `redestina.escriu_envasos='on'`,
    `service_role` y el traspaso de autoría. Si no, `42501 envasos_protegits` (un externo actualiza 0 filas por RLS).
  - Hasta el 30-11 **nadie escribía `caixes_entregades`**, y el albarán salía sin cajas.
- **`envasos_retorns`**:
  - Columnas: `canalizacion_id` (FK cascade), `quantitat` >0, `data`, `nota` ≤400, `registrat_per`, anulación
    (`anulat_at`, `anulat_per` y `motiu_anulacio`, que van juntos).
  - Permite retornos parciales con su fecha.
  - Permisos: RLS de SELECT `es_intern()`; `authenticated` solo SELECT; escritura solo por RPC.
  - El trigger `envasos_retorns_recompte` mantiene `caixes_retornades`.
  - Está en `v_ordre` antes que `canalizaciones`. `equip_columnes_autoria()` recoge sus dos FK a `perfiles`.
- **Al migrar**:
  - Las 3 canalizaciones con `caixes_retornades` reciben un movimiento «migrado».
  - Las existentes toman `caixes_entregades` de su respuesta; los ENT y REC en borrador, su `num_cajas`.
- `registrar_confirmacion` (el enlace antiguo) inserta un movimiento con la diferencia en vez de sobrescribir.
- Prueba: `scripts/sql/prova-envasos.sql` (96 ok).

## Espigolades: proyectos, datos y responsable (feedback Dani & Sebas 4.1-4.2, 30-11-2026, `20270624100000`)

Por qué: la Fundació llevaba en el ARA las espigolades (jornadas con voluntarios), el proyecto o subvención al que se
imputan, la entidad social que acompaña y los participantes. Lo nuevo **cuelga de la oferta** con
`tipus_operacio='espigolada'` (`espigolada_demanada`) y vale para los dos modelos:
- el **actual** es una donación con el producto en el campo y canalizaciones normales;
- el **heredado** (`espigoladas` + registros `origen='espigolament'`, deuda 192) no se toca. En el listado, sus registros
  salen con `jornada_heretada {id, fecha, estado, num_voluntarios}`.
- No se copió `num_voluntarios` a los participantes: una jornada puede tener varios registros y se duplicarían (deuda 226).

**`projectes_subvencions`**
- Columnas: `codi` (≤40, único sin distinguir mayúsculas, índice `lower(codi)`), `nom` (≤200), `actiu`, `creat_per` y
  `actualitzat_*` (FK a `perfiles`, set null).
- Lectura `es_intern()`; escritura solo por RPC (`pot_aprovar`).
- Es catálogo: el vaciado lo **conserva**. Borrar uno en uso lo desactiva.

**`espigolada_dades`** (1:1, `excedente_id` PK y FK cascade)
- `projecte_id`, `entitat_social_id` (FK a `entidades`, set null; tiene que ser `tipo_receptor='social'`) y
  `participants_totals/nous/homes/dones`.
- Coherencia por check: todos ≥0 y ≤100.000; un desglose exige el total; nous ≤ total; homes + dones ≤ total.
- `observacions` ≤400 y `actualitzat_*`.
- Lectura `es_intern()`; está en `v_ordre`. Un proyecto inactivo se conserva en la espigolada que ya lo tenía.

**`excedentes.responsable_id`** (FK `perfiles`, set null, índice parcial)
- Trigger `excedentes_responsable` (BEFORE INSERT y UPDATE OF responsable_id, validada_per, disponibilitat_id):
  - un valor explícito tiene que ser una cuenta del equipo activa (`es_compte_equip_activa()`, interna; no usa `es_intern()`
    porque con `roles_activos` apagado es cierta para todos); si no, `22023 responsable_no_equip`;
  - vacío se rellena con `validada_per`, la sesión del equipo que escribe o el autor de la disponibilidad;
  - vaciarlo a propósito se respeta; la marca `redestina.traspas_autoria` deja pasar.
- Backfill: `validada_per` › autor de la disponibilidad › `creada_por` de la jornada › `aprovat_per` de la primera
  asignación. En el clon rellenó 159 de 257.
- `crear-oferta` lo envía (`_shared/oferta.ts`, `responsableId`) en el alta, el esborrany y la publicación cuando quien
  da de alta es del equipo (`ctx.esIntern` = rol real). El multiproducto lo deduce del `created_by` de la disponibilidad.
- `equip_columnes_autoria()` recoge sola `responsable_id`, `espigolada_dades.actualitzat_per` y las dos de
  `projectes_subvencions`: desactivar o borrar una cuenta del equipo las traspasa.
- `editar_oferta` no la admite: se cambia con `fixar_responsable_oferta`.

**Prueba**: `scripts/sql/prova-espigolades.sql` (96 ok). Fixture `prepararEspigolades()` en
`scripts/crear-datos-documentales-prueba.ts`: proyecto `TEST-ESPIGOLADES` sobre la primera espigolada viva de TEST-PROD-1,
acompañada por TEST-ENT-SOCIAL.

## Operación realizada de varios productos (feedback Dani & Sebas 3.6, 30-11-2026, `20270626100000`)

Sin tablas ni columnas nuevas. `registrar_operacio_realitzada_multiple()` (RPC en `context/04bis`) llama a
`registrar_operacio_realitzada()` una vez por línea en la misma transacción y agrupa las N ofertas resultantes en una
**`disponibilitats`** (`D-AAMMDD-XXX-N`, `excedentes.disponibilitat_id`), como el alta multiproducto, para que se vean como
grupo («Multiproducte · N»). No crea `sollicituds_recollida` (las canalizaciones nacen y se validan en el acto) y cada
canalización tiene su ENT y su REC, como en la de un producto (deuda 231). El mismo prefijo `D-AAMMDD-XXX` sirve a los dos
orígenes (deuda 232). Prueba: `scripts/sql/prova-operacio-multiple.sql` (47 ok).

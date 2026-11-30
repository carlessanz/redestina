-- Fase 3 (plan de diciembre de 2026): trazabilidad de los ENVASES RETORNABLES.
--
-- La Fundació sustituye el seguimiento de cajas del ARA. Dos casos: en una espigolada las cajas son
-- de la Fundació y la entidad receptora las devuelve; en una donación directa son del ofertante y
-- también se devuelven. Hasta hoy había columnas sueltas y casi ninguna se escribía:
-- `canalizaciones.caixes_entregades` no la rellenaba nadie (el albarán salía con `num_cajas` vacío)
-- y `caixes_retornades` solo la sobrescribía la confirmación antigua por enlace.
--
-- Qué hace cada bloque:
--   1. `excedentes.envasos_propietari` (ofertant · fundacio): de quién son los envases de una oferta
--      con retorno. Lo SUGIERE el trigger `excedentes_envasos_propietari` (espigolada → fundacio; si
--      no, ofertant; sin retorno, null) y lo fija el equipo con `fixar_propietari_envasos`.
--   2. `canalizaciones`: `caixes_entregades` (= envases que se lleva la entidad), más
--      `envasos_retorn_previst` y `envasos_observacions`. Las tres y `caixes_retornades` solo se
--      escriben con `redestina.escriu_envasos = on` (trigger `canalizaciones_protegeix_envasos`):
--      la tabla admite UPDATE directo del equipo por política.
--   3. `envasos_retorns`: un movimiento por devolución (parcial o total), anulable con motivo.
--      Solo lectura del equipo; se escribe por RPC. Su trigger recalcula `caixes_retornades` = suma
--      de los no anulados. Entra en el vaciado (`reiniciar_dades_operatives`) antes que
--      `canalizaciones`; `borrar_ficha_completa` la arrastra por la cascada de la canalización; y
--      `equip_columnes_autoria()` recoge sola sus dos FK a `perfiles` (`on delete set null`).
--   4. `aprova_resposta_intern`: la canalización nace con `caixes_entregades = caixes_solicitades`.
--   5. `registrar_recollida` / `registrar_recollida_assistida` (drop + create: tres parámetros al
--      final, con default) y `registrar_recollida_multiple` (misma firma; claves por línea) guardan
--      los envases de la recogida por la interna `desar_envasos_recollida`, que también corrige
--      `albaran_lineas.num_cajas` de los ENT/REC de esa canalización aún en borrador.
--      `fixar_envasos_canalitzacio` deja al equipo corregir lo mismo después.
--   6. `registrar_operacio_realitzada` (drop + create): `p_retorn_envasos`, `p_envasos_propietari`.
--   7. RPC del equipo: `registrar_retorn_envasos`, `anular_retorn_envasos`, `envasos_seguiment`.
--   8. `registrar_confirmacion`: en vez de sobrescribir `caixes_retornades`, inserta un movimiento
--      con la diferencia (si es positiva).
--
-- ⚠️ El número de envases al registrar la recogida NO es obligatorio en el servidor (lo exige la
--    interfaz): el registro por WhatsApp/enlace y los clientes publicados siguen funcionando.

-- ═══ 1. De quién son los envases de una oferta ════════════════════════════════════════════════
alter table public.excedentes add column if not exists envasos_propietari text;

alter table public.excedentes drop constraint if exists excedentes_envasos_propietari_check;
alter table public.excedentes add constraint excedentes_envasos_propietari_check
  check (envasos_propietari is null or envasos_propietari in ('ofertant', 'fundacio')) not valid;
alter table public.excedentes validate constraint excedentes_envasos_propietari_check;

comment on column public.excedentes.envasos_propietari is
  '20270623100000: de quien son los envases que se devuelven (ofertant · fundacio). Solo con '
  'retorn_envasos = ''Sí''. Lo sugiere el trigger excedentes_envasos_propietari; lo fija el equipo '
  'con fixar_propietari_envasos.';

create or replace function public.trg_excedentes_envasos_propietari()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  -- Sin retorno no hay propietario.
  if new.retorn_envasos is distinct from 'Sí' then
    new.envasos_propietari := null;
    return new;
  end if;
  -- Cambia el tipo de operación (espigolada ↔ donación) sin que la misma escritura fije el
  -- propietario: se vuelve a sugerir.
  if tg_op = 'UPDATE'
     and new.espigolada_demanada is distinct from old.espigolada_demanada
     and new.envasos_propietari is not distinct from old.envasos_propietari then
    new.envasos_propietari := null;
  end if;
  if new.envasos_propietari is null then
    new.envasos_propietari := case when coalesce(new.espigolada_demanada, false)
                                   then 'fundacio' else 'ofertant' end;
  end if;
  return new;
end;
$$;

revoke execute on function public.trg_excedentes_envasos_propietari() from public, anon, authenticated;

drop trigger if exists excedentes_envasos_propietari on public.excedentes;
create trigger excedentes_envasos_propietari
  before insert or update of retorn_envasos, espigolada_demanada, envasos_propietari
  on public.excedentes
  for each row execute function public.trg_excedentes_envasos_propietari();

-- Las ofertas que ya tienen retorno: la sugerencia (el trigger la calcula).
update public.excedentes
   set envasos_propietari = case when espigolada_demanada then 'fundacio' else 'ofertant' end
 where retorn_envasos = 'Sí' and envasos_propietari is null;

-- ═══ 2. Los envases de cada entrega ═══════════════════════════════════════════════════════════
alter table public.canalizaciones add column if not exists envasos_retorn_previst date;
alter table public.canalizaciones add column if not exists envasos_observacions text;

alter table public.canalizaciones drop constraint if exists canalizaciones_envasos_observacions_check;
alter table public.canalizaciones add constraint canalizaciones_envasos_observacions_check
  check (envasos_observacions is null or char_length(envasos_observacions) <= 400) not valid;
alter table public.canalizaciones validate constraint canalizaciones_envasos_observacions_check;

-- `caixes_entregades` no la escribía nadie (todo null): el check se valida sin riesgo.
alter table public.canalizaciones drop constraint if exists canalizaciones_caixes_entregades_check;
alter table public.canalizaciones add constraint canalizaciones_caixes_entregades_check
  check (caixes_entregades is null or caixes_entregades >= 0) not valid;
alter table public.canalizaciones validate constraint canalizaciones_caixes_entregades_check;

comment on column public.canalizaciones.caixes_entregades is
  '20270623100000: envases que se lleva la entidad (nace con las cajas de la asignación; se corrige '
  'al registrar la recogida). Solo con redestina.escriu_envasos.';
comment on column public.canalizaciones.caixes_retornades is
  '20270623100000: suma de los movimientos NO anulados de envasos_retorns (la recalcula su '
  'trigger). Nadie la escribe a mano.';
comment on column public.canalizaciones.envasos_retorn_previst is
  '20270623100000: fecha prevista de devolución de los envases.';
comment on column public.canalizaciones.envasos_observacions is
  '20270623100000: observaciones de los envases de esta entrega (≤400).';

create or replace function public.trg_canalizaciones_protegeix_envasos()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  -- Traspaso o borrado de una cuenta del equipo (20270514100000): solo cambia QUIEN.
  if tg_op = 'UPDATE' and coalesce(current_setting('redestina.traspas_autoria', true), '') = 'on' then
    return new;
  end if;
  if auth.uid() is null
     or coalesce(current_setting('redestina.escriu_envasos', true), '') = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    if new.caixes_entregades is not null or new.caixes_retornades is not null
       or new.envasos_retorn_previst is not null or new.envasos_observacions is not null then
      raise exception 'envasos_protegits: els envasos d''una entrega nomes s''escriuen per les seves RPC'
        using errcode = '42501';
    end if;
    return new;
  end if;
  if new.caixes_entregades         is distinct from old.caixes_entregades
     or new.caixes_retornades      is distinct from old.caixes_retornades
     or new.envasos_retorn_previst is distinct from old.envasos_retorn_previst
     or new.envasos_observacions   is distinct from old.envasos_observacions then
    raise exception 'envasos_protegits: els envasos d''una entrega nomes s''escriuen per les seves RPC'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke execute on function public.trg_canalizaciones_protegeix_envasos() from public, anon, authenticated;

drop trigger if exists canalizaciones_protegeix_envasos on public.canalizaciones;
create trigger canalizaciones_protegeix_envasos
  before insert or update of caixes_entregades, caixes_retornades, envasos_retorn_previst, envasos_observacions
  on public.canalizaciones
  for each row execute function public.trg_canalizaciones_protegeix_envasos();

-- ═══ 3. Los movimientos de retorno ════════════════════════════════════════════════════════════
create table if not exists public.envasos_retorns (
  id              uuid primary key default gen_random_uuid(),
  canalizacion_id uuid not null references public.canalizaciones(id) on delete cascade,
  quantitat       integer not null check (quantitat > 0),
  data            date not null,
  nota            text check (nota is null or char_length(nota) <= 400),
  registrat_per   uuid references public.perfiles(id) on delete set null,
  created_at      timestamptz not null default now(),
  anulat_at       timestamptz,
  anulat_per      uuid references public.perfiles(id) on delete set null,
  motiu_anulacio  text check (motiu_anulacio is null or char_length(motiu_anulacio) <= 400),
  constraint envasos_retorns_anulacio check ((anulat_at is null) = (motiu_anulacio is null))
);

create index if not exists envasos_retorns_canalizacion_idx
  on public.envasos_retorns (canalizacion_id);

comment on table public.envasos_retorns is
  '20270623100000: devoluciones de envases de una entrega (canalización). Solo lectura del equipo; '
  'se escribe por registrar_retorn_envasos / anular_retorn_envasos (y registrar_confirmacion). Una '
  'anulada no cuenta. Su trigger mantiene canalizaciones.caixes_retornades.';

alter table public.envasos_retorns enable row level security;

revoke all on public.envasos_retorns from anon, authenticated;
grant select on public.envasos_retorns to authenticated;
grant all on public.envasos_retorns to service_role;

drop policy if exists "envasos_retorns: service_role" on public.envasos_retorns;
create policy "envasos_retorns: service_role" on public.envasos_retorns
  for all to service_role using (true) with check (true);

drop policy if exists "envasos_retorns: lectura equip" on public.envasos_retorns;
create policy "envasos_retorns: lectura equip" on public.envasos_retorns
  for select to authenticated
  using ((select public.es_intern()));

-- La suma de los movimientos vivos, en la canalización. Sin ningún movimiento (ni anulado), null.
create or replace function public.recalcula_envasos_retornats(p_canalizacion uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_esc text := current_setting('redestina.escriu_envasos', true);
  v_n   integer;
begin
  select case when count(*) = 0 then null
              else coalesce(sum(r.quantitat) filter (where r.anulat_at is null), 0)::integer end
    into v_n
    from envasos_retorns r
   where r.canalizacion_id = p_canalizacion;

  perform set_config('redestina.escriu_envasos', 'on', true);
  update canalizaciones
     set caixes_retornades = v_n
   where id = p_canalizacion
     and caixes_retornades is distinct from v_n;
  perform set_config('redestina.escriu_envasos', coalesce(v_esc, ''), true);
end;
$$;

revoke execute on function public.recalcula_envasos_retornats(uuid) from public, anon, authenticated;
grant execute on function public.recalcula_envasos_retornats(uuid) to service_role;

create or replace function public.trg_envasos_retorns_recompte()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if tg_op in ('UPDATE', 'DELETE') then
    perform public.recalcula_envasos_retornats(old.canalizacion_id);
  end if;
  if tg_op in ('INSERT', 'UPDATE')
     and (tg_op = 'INSERT' or new.canalizacion_id is distinct from old.canalizacion_id) then
    perform public.recalcula_envasos_retornats(new.canalizacion_id);
  end if;
  return null;
end;
$$;

revoke execute on function public.trg_envasos_retorns_recompte() from public, anon, authenticated;

drop trigger if exists envasos_retorns_recompte on public.envasos_retorns;
create trigger envasos_retorns_recompte
  after insert or delete or update of quantitat, anulat_at, canalizacion_id
  on public.envasos_retorns
  for each row execute function public.trg_envasos_retorns_recompte();

-- Lo devuelto por la confirmación antigua (sin movimientos): un movimiento con esa cantidad, para
-- que el recálculo no lo pierda. Sin datos personales.
insert into public.envasos_retorns (canalizacion_id, quantitat, data, nota)
select c.id, c.caixes_retornades,
       (coalesce(c.recollida_real_at, c.data_hora_recollida, c.created_at) at time zone 'Europe/Madrid')::date,
       'Migrat: retorn de la confirmacio antiga per enllac (20270623100000)'
  from public.canalizaciones c
 where c.caixes_retornades > 0
   and not exists (select 1 from public.envasos_retorns r where r.canalizacion_id = c.id);

-- Las canalizaciones ya creadas: las cajas de su asignación (lo que habría hecho el punto 4), y el
-- `num_cajas` de sus ENT/REC aún en borrador.
do $$
begin
  perform set_config('redestina.escriu_envasos', 'on', true);
  update public.canalizaciones c
     set caixes_entregades = r.caixes_solicitades
    from public.oferta_respuestas r
   where r.canalizacion_id = c.id
     and c.caixes_entregades is null
     and r.caixes_solicitades >= 0;
  perform set_config('redestina.escriu_envasos', '', true);

  update public.albaran_lineas l
     set num_cajas = c.caixes_entregades
    from public.albaranes a
    join public.canalizaciones c on c.id = a.canalizacion_id
   where l.albaran_id = a.id
     and a.tipo in ('ENT', 'REC') and a.estado = 'borrador'
     and c.caixes_entregades is not null
     and l.num_cajas is null;
end;
$$;

-- ═══ 3 (bis). El vaciado: `envasos_retorns` antes que `canalizaciones` ═══════════════════════
-- Copia de la definición vigente (20270620100200_vaciado_multiproducte.sql) con un único cambio
-- en `v_ordre`.
CREATE OR REPLACE FUNCTION public.reiniciar_dades_operatives(p_executar boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  -- El ORDEN de borrado: lo que apunta antes que lo apuntado, y siempre antes de que una FK con
  -- `on delete set null` convierta el borrado en un UPDATE que dispararía triggers de control
  -- (`convenios_control`, `respuestas_control_aprovacio`…). Las tablas que caen en cascada se
  -- listan igualmente para contarlas.
  v_ordre text[] := array[
    -- firmas y regeneraciones (apuntan a documentos y evidencias)
    'firmes_document', 'regeneracions_documents',
    -- cierres y certificados (apuntan a albaranes, canalizaciones, excedentes, documentos externos)
    'cierre_donante_lineas', 'cierre_periodo_lineas', 'cierre_receptor_lineas',
    'cierres_periodo', 'cierres_donante', 'cierres_ejercicio', 'cierres_receptor',
    -- documentos (su trigger borra los enlaces de firma de documento)
    'documento_envios', 'documentos',
    -- albaranes
    'albaran_lineas', 'albaranes',
    -- convenios ANTES que sus enlaces (`enlace_id` es set null)
    'convenios',
    -- consentimientos de organización (ver abajo) van aquí, antes que enlaces y organizaciones
    'evidencias', 'enlaces_token',
    'documentos_externos',
    -- ofertas y todo lo que cuelga (respuestas ANTES que canalizaciones: `canalizacion_id` set null)
    'oferta_respuestas',
    -- 20270623100000: los retornos de envases (cuelgan de la canalización, en cascada)
    'envasos_retorns',
    'canalizaciones_preu_hist', 'canalizaciones',
    'excedente_destins', 'excedentes_canvis', 'intake_sessions', 'excedentes', 'espigoladas',
    -- 20270620100200 (fase 6, 3.3): los grupos multiproducto, después de lo que los apunta
    'sollicituds_recollida', 'disponibilitats',
    -- plan de prevención: expedientes (restrict a las fichas) antes que planes y diagnósticos
    'pla_accions', 'pla_objectius', 'pla_processos', 'pla_quantificacio', 'pla_seguiments',
    'pla_verificacions', 'pla_visites', 'expedients_prevencion', 'planes_prevencion',
    'diagnostic_accions', 'diagnostic_excedents', 'diagnostic_productes', 'diagnostics',
    -- operativa de las fichas, CRM e historiales
    'productor_ubicaciones', 'avisos', 'notes_internes', 'organizacion_contactos',
    'fitxa_estat_hist', 'importacions_entitats_files', 'importacions_entitats',
    'equip_traspassos_files', 'equip_traspassos',
    -- las fichas y sus identidades
    'membresias', 'productores', 'entidades', 'organizaciones',
    -- mensajería (los contactos de la whitelist de Meta se quedan; ver abajo)
    'wa_messages'
  ];
  v_t          text;
  v_n          bigint;
  v_taules     jsonb := '{}'::jsonb;
  v_esborrat   jsonb := '{}'::jsonb;
  v_conserva   jsonb;
  v_bloquejos  jsonb := '[]'::jsonb;
  v_reals      jsonb;
  v_orgs       jsonb;
  v_comptes    jsonb;
  v_fitxers    jsonb;
  v_storage_ok boolean := true;
  v_cua        bigint := 0;
  v_series     bigint;
  v_provis     boolean;
  v_detall     text;
  v_resultat   jsonb;
begin
  -- Solo el servidor: el EXECUTE está revocado a `authenticated`; esto es la segunda red.
  if auth.uid() is not null then
    raise exception 'Nomes el servidor reinicia les dades operatives' using errcode = '42501';
  end if;

  -- ── Inventario: cuántas filas por tabla ────────────────────────────────────────────────────
  foreach v_t in array v_ordre loop
    execute format('select count(*) from public.%I', v_t) into v_n;
    v_taules := v_taules || jsonb_build_object(v_t, v_n);
  end loop;
  select count(*) into v_n from consentiments where organizacion_id is not null;
  v_taules := v_taules || jsonb_build_object('consentiments (de organitzacio)', v_n);
  select count(*) into v_n from wa_contacts c
   where not exists (select 1 from meta_test_recipients m where m.phone = c.phone);
  v_taules := v_taules || jsonb_build_object('wa_contacts (fora de meta_test_recipients)', v_n);

  select count(*) into v_series from series_documentales where ultimo <> 0;

  v_conserva := jsonb_build_object(
    'auth.users',            (select count(*) from auth.users),
    'perfiles',              (select count(*) from perfiles),
    'usuario_roles',         (select count(*) from usuario_roles),
    'consentiments (de compte)', (select count(*) from consentiments where organizacion_id is null),
    'wa_contacts (meta_test_recipients)',
                             (select count(*) from wa_contacts c
                               where exists (select 1 from meta_test_recipients m where m.phone = c.phone)),
    'meta_test_recipients',  (select count(*) from meta_test_recipients),
    'email_test_recipients', (select count(*) from email_test_recipients),
    'series_documentales (files)', (select count(*) from series_documentales),
    'series_a_zero',         v_series);

  -- ── Organizaciones (con nombre, NIF y papeles) ──────────────────────────────────────────────
  select coalesce(jsonb_agg(x order by x->>'nom'), '[]'::jsonb) into v_orgs
    from (
      select jsonb_build_object(
               'id',        o.id,
               'nom',       coalesce(nullif(btrim(p.empresa), ''), nullif(btrim(e.nombre), ''),
                                     nullif(btrim(p.name), ''), '(sense nom)'),
               'nif',       coalesce(p.nif, e.nif),
               'papers',    to_jsonb(array_remove(array[
                              case when p.id is not null then 'productor' end,
                              case when e.id is not null then 'entitat' end], null)),
               'es_test',   coalesce(p.es_test, false) or coalesce(e.es_test, false),
               'estat_crm', coalesce(p.estat_crm, e.estat_crm),
               'importada', coalesce(p.ref_externa, e.ref_externa) is not null) as x
        from organizaciones o
        left join lateral (select * from productores pp where pp.organizacion_id = o.id
                            order by pp.created_at limit 1) p on true
        left join lateral (select * from entidades ee where ee.organizacion_id = o.id
                            order by ee.created_at limit 1) e on true
    ) s;

  -- ── Cuentas externas (sin rol de plataforma): ninguna se borra, todas se quedan sin organización
  select coalesce(jsonb_agg(jsonb_build_object(
           'email',      pf.email,
           'nom',        pf.nombre,
           'membresies', (select count(*) from membresias m where m.user_id = pf.id))
           order by pf.email), '[]'::jsonb)
    into v_comptes
    from perfiles pf
   where not exists (select 1 from usuario_roles r where r.user_id = pf.id);

  -- ── Ficheros de Storage: los dos buckets operativos enteros ─────────────────────────────────
  -- Todo lo que hay en `documentos` (PDF, adjuntos, firmas subidas, trazos) y en `fotos-ofertes`
  -- es de lo que se borra. Se excluyen la firma y el sello de la Fundació si vivieran ahí.
  -- Si `storage.objects` no se puede leer (privilegios del entorno), se cae a las rutas que la
  -- base conoce y el script completa con la API de Storage.
  begin
    select jsonb_build_object(
             'documentos',    count(*) filter (where so.bucket_id = 'documentos'),
             'fotos-ofertes', count(*) filter (where so.bucket_id = 'fotos-ofertes'),
             'font',          'storage.objects')
      into v_fitxers
      from storage.objects so
     where so.bucket_id in ('documentos', 'fotos-ofertes')
       and so.name not in (select r from parametros_documentales pd,
                                  unnest(array[pd.firma_ruta, pd.sello_ruta]) r
                            where r is not null);
  exception when insufficient_privilege or undefined_table then
    v_storage_ok := false;
    select jsonb_build_object(
             'documentos',
               (select count(*) from (
                  select ruta from documentos where ruta is not null
                  union select ruta from documentos_externos where ruta is not null
                  union select trazo_firma_ruta from evidencias where trazo_firma_ruta is not null
                  union select fitxer_ruta from firmes_document where fitxer_ruta is not null) r),
             'fotos-ofertes',
               (select count(distinct f) from excedentes, unnest(coalesce(fotos, '{}'::text[])) f
                 where f is not null and f <> ''),
             'font', 'rutes de la base (storage.objects no es pot llegir)')
      into v_fitxers;
  end;

  -- ── Bloqueos: lo que hace que NO se pueda vaciar ────────────────────────────────────────────
  select coalesce((select pd.datos_provisionales from parametros_documentales pd where pd.id = 1), false)
    into v_provis;
  if not v_provis then
    v_bloquejos := v_bloquejos || jsonb_build_object(
      'codi', 'dades_fundacio_definitives', 'n', 1,
      'detall', 'parametros_documentales.datos_provisionales = false: el que s''ha emes pot tenir valor legal');
  end if;

  select (select count(*) from documentos where modo = 'real' and tipo in ('CD', 'CT', 'CR', 'RES'))
       + (select count(*) from cierres_ejercicio where modo = 'real')
       + (select count(*) from cierres_periodo   where modo = 'real')
       + (select count(*) from cierres_receptor  where modo = 'real')
    into v_n;
  if v_n > 0 then
    v_bloquejos := v_bloquejos || jsonb_build_object(
      'codi', 'certificats_reals', 'n', v_n,
      'detall', 'certificats, resums o tancaments en modo real');
  end if;

  v_reals := jsonb_strip_nulls(jsonb_build_object(
    'ofertes',      nullif((select count(*) from excedentes x join productores p on p.id = x.productor_id
                             where not p.es_test), 0),
    'espigolades',  nullif((select count(*) from espigoladas x join productores p on p.id = x.productor_id
                             where not p.es_test), 0),
    'canalitzacions', nullif((select count(*) from canalizaciones x join entidades e on e.id = x.entidad_id
                             where not e.es_test), 0),
    'respostes',    nullif((select count(*) from oferta_respuestas x join entidades e on e.id = x.entidad_id
                             where not e.es_test), 0),
    'convenis',     nullif((select count(*) from convenios x
                              left join productores p on p.id = x.productor_id
                              left join entidades e on e.id = x.entidad_id
                             where x.numero_completo is not null
                               and not coalesce(p.es_test, e.es_test, false)), 0),
    'plans',        nullif((select count(*) from planes_prevencion x
                              left join productores p on p.id = x.productor_id
                              left join entidades e on e.id = x.entidad_id
                             where x.numero_completo is not null
                               and not coalesce(p.es_test, e.es_test, false)), 0),
    'expedients',   nullif((select count(*) from expedients_prevencion x
                              left join productores p on p.id = x.productor_id
                              left join entidades e on e.id = x.entidad_id
                             where x.numero_completo is not null
                               and not coalesce(p.es_test, e.es_test, false)), 0),
    'tancaments',   nullif((select count(*) from cierres_donante x join productores p on p.id = x.productor_id
                             where not p.es_test)
                         + (select count(*) from cierres_periodo x join productores p on p.id = x.productor_id
                             where not p.es_test)
                         + (select count(*) from cierres_receptor x join entidades e on e.id = x.entidad_id
                             where not e.es_test), 0)));
  if v_reals <> '{}'::jsonb then
    select string_agg(k || ': ' || v, ', ' order by k) into v_detall from jsonb_each_text(v_reals) as t(k, v);
    v_bloquejos := v_bloquejos || jsonb_build_object(
      'codi', 'operativa_fitxes_reals',
      'n', (select sum(v::bigint) from jsonb_each_text(v_reals) as t(k, v)),
      'detall', 'operativa o documents amb numero de fitxes que no son es_test (' || v_detall || ')');
  end if;

  v_resultat := jsonb_build_object(
    'executat',        false,
    'pot_executar',    jsonb_array_length(v_bloquejos) = 0,
    'bloquejos',       v_bloquejos,
    'taules',          v_taules,
    'conserva',        v_conserva,
    'fitxers',         v_fitxers,
    'organitzacions',  v_orgs,
    'comptes_externs_sense_organitzacio', v_comptes);

  if not coalesce(p_executar, false) then
    return v_resultat;
  end if;

  -- ═══ A partir de aquí, el vaciado ═════════════════════════════════════════════════════════
  if jsonb_array_length(v_bloquejos) > 0 then
    raise exception 'hi_ha_dades_reals: %',
      (select string_agg(b->>'codi', ', ') from jsonb_array_elements(v_bloquejos) b)
      using errcode = '22023',
            detail = v_bloquejos::text,
            hint = 'Mira l''inventari amb --dry-run: no s''ha esborrat res.';
  end if;

  -- La marca que abre los cuatro triggers de inmutabilidad, local a esta transacción.
  perform set_config('redestina.reinicio_dades', 'on', true);

  -- (1) Los ficheros, a la cola ANTES de borrar las filas (después ya no se sabría su ruta).
  --     Las fotos de las ofertas las añade además el trigger `excedentes_fotos_orfes`.
  if v_storage_ok then
    insert into fitxers_orfes (bucket, ruta, origen)
    select so.bucket_id, so.name, 'reinici_dades'
      from storage.objects so
     where so.bucket_id in ('documentos', 'fotos-ofertes')
       and so.name not in (select r from parametros_documentales pd,
                                  unnest(array[pd.firma_ruta, pd.sello_ruta]) r
                            where r is not null)
    on conflict (bucket, ruta) do nothing;
  else
    insert into fitxers_orfes (bucket, ruta, origen)
    select 'documentos', r, 'reinici_dades'
      from (select ruta as r from documentos where ruta is not null
            union select ruta from documentos_externos where ruta is not null
            union select trazo_firma_ruta from evidencias where trazo_firma_ruta is not null
            union select fitxer_ruta from firmes_document where fitxer_ruta is not null) x
    on conflict (bucket, ruta) do nothing;
  end if;

  -- (2) Las filas, en orden. Los consentimientos de organización justo antes de los enlaces
  --     (los de `consentiment_rgpd` apuntan a ellos) y de las organizaciones.
  foreach v_t in array v_ordre loop
    if v_t = 'evidencias' then
      delete from consentiments where organizacion_id is not null;
      get diagnostics v_n = row_count;
      v_esborrat := v_esborrat || jsonb_build_object('consentiments (de organitzacio)', v_n);
    end if;
    -- `where true`: PostgREST carga `pg-safeupdate`, que rechaza un DELETE sin WHERE (21000)
    -- también dentro de una función llamada por RPC.
    execute format('delete from public.%I where true', v_t);
    get diagnostics v_n = row_count;
    v_esborrat := v_esborrat || jsonb_build_object(v_t, v_n);
  end loop;

  delete from wa_contacts c
   where not exists (select 1 from meta_test_recipients m where m.phone = c.phone);
  get diagnostics v_n = row_count;
  v_esborrat := v_esborrat || jsonb_build_object('wa_contacts (fora de meta_test_recipients)', v_n);

  -- (3) Antes de reiniciar la numeración: no puede quedar NINGUNA fila de las tablas vaciadas
  --     (en especial, ninguna con número). Si algo quedara, se aborta todo.
  foreach v_t in array v_ordre loop
    execute format('select count(*) from public.%I', v_t) into v_n;
    if v_n > 0 then
      raise exception 'reinici_incomplet: queden % files a %', v_n, v_t using errcode = '23000';
    end if;
  end loop;

  -- (4) La numeración vuelve a empezar: ya no queda ninguna fila a la que pertenezca un número.
  update series_documentales set ultimo = 0 where ultimo <> 0;
  get diagnostics v_n = row_count;
  v_esborrat := v_esborrat || jsonb_build_object('series_documentales (a zero)', v_n);

  select count(*) into v_cua from fitxers_orfes;

  raise log 'reiniciar_dades_operatives: buidat (% organitzacions, % fitxers a la cua)',
    jsonb_array_length(v_orgs), v_cua;

  return v_resultat || jsonb_build_object(
    'executat',          true,
    'esborrat',          v_esborrat,
    'fitxers_a_la_cua',  v_cua);
end;
$function$
;

revoke execute on function public.reiniciar_dades_operatives(boolean) from public, anon, authenticated;
grant execute on function public.reiniciar_dades_operatives(boolean) to service_role;

-- ═══ 4. La asignación nace con los envases pedidos ═══════════════════════════════════════════
-- Copia de la definición vigente (20270622200000_dates_passades_equip.sql) con un único cambio:
-- `caixes_entregades = caixes_solicitades` al insertar la canalización.
CREATE OR REPLACE FUNCTION public.aprova_resposta_intern(p_resposta uuid, p_kg numeric, p_preu numeric, p_motiu text, p_modalitat text, p_recollida timestamp with time zone, p_preu_acceptat boolean, p_directa boolean)
 RETURNS canalizaciones
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  r        oferta_respuestas;
  ex       excedentes;
  c        canalizaciones;
  kg       numeric;
  v_mods   text[];
  v_val    text;
  v_aviso  text;
  v_quan   timestamptz;
  v_preu   numeric;
  v_acc    boolean;
  v_post   boolean := false;
  v_prev   text := current_setting('redestina.registre_posteriori', true);
  v_env    text := current_setting('redestina.escriu_envasos', true);
begin
  select * into r from oferta_respuestas where id = p_resposta for update;
  if r.id is null or r.estado <> 'acceptada' or r.aprovacio <> 'pendent' then
    raise exception 'Aquesta resposta no es pot aprovar' using errcode = '22023';
  end if;

  select * into ex from excedentes where id = r.excedente_id for update;
  kg := coalesce(p_kg, r.kg_solicitados);
  if kg is null or kg <= 0 then
    raise exception 'Cal indicar els kg a canalitzar' using errcode = '22023';
  end if;

  v_mods := coalesce(ex.modalitats, array[coalesce(ex.modalitat, 'donacio')]);
  v_val := coalesce(p_modalitat, r.modalitat,
                    case when cardinality(v_mods) = 1 then v_mods[1] end);
  if v_val is null then
    raise exception 'cal_modalitat: tria la modalitat d''aquesta entrega' using errcode = '22023';
  end if;
  if not (v_val = any(v_mods)) then
    raise exception 'Aquesta oferta no s''ofereix en modalitat %', v_val using errcode = '22023';
  end if;

  -- La hora: la del equipo manda y se comprueba (solo «no pasada»: puede salirse de la franja
  -- si lo ha hablado con las dos partes); la de la entidad ya se comprobó al pedirla.
  -- 20270622200000: con sesión del EQUIPO y la recogida (la efectiva) ya pasada, es un registro a
  -- posteriori: dentro del ejercicio y fuera de lo certificado, sin avisos y sin pedirle a la
  -- entidad que la registre. Sin sesión del equipo, como antes.
  v_quan := coalesce(p_recollida, r.recollida_at);
  if v_quan is not null and v_quan < now() - interval '1 hour' then
    if auth.uid() is not null and public.es_intern() then
      perform public.comprova_data_operativa(
        (v_quan at time zone 'Europe/Madrid')::date, ex.productor_id, array[r.entidad_id]);
      v_post := true;
    elsif p_recollida is not null then
      raise exception 'hora_passada: la recollida no pot ser en el passat' using errcode = '22023';
    end if;
  end if;

  -- El precio: solo en venta.
  if v_val = 'venda' then
    v_preu := coalesce(p_preu, r.preu_ofert);
    v_acc  := coalesce(p_preu_acceptat, false);
    if v_preu is not null and v_preu < 0 then
      raise exception 'preu_invalid: el preu no pot ser negatiu' using errcode = '22023';
    end if;
    if v_acc and v_preu is null then
      raise exception 'cal_preu_acordat: una venda necessita el preu acordat' using errcode = '22023';
    end if;
  else
    v_preu := null;
    v_acc  := false;
  end if;

  v_aviso := public.exigir_convenio('productor', ex.productor_id, v_val, 'entrega');
  if v_aviso is not null then raise notice '%', v_aviso; end if;
  v_aviso := public.exigir_convenio('entidad', r.entidad_id, v_val, 'recibe');
  if v_aviso is not null then raise notice '%', v_aviso; end if;

  if v_post then
    perform set_config('redestina.registre_posteriori', 'on', true);
  end if;

  perform set_config('redestina.escriu_assignacio', 'on', true);
  -- 20270623100000: las cajas pedidas o asignadas («Caixes») pasan a ser los envases que se lleva
  -- la entidad (`caixes_entregades`, protegida por `canalizaciones_protegeix_envasos`). Así el ENT y
  -- el REC que crea `trg_canalizaciones_crea_albaranes` ya salen con `num_cajas`.
  perform set_config('redestina.escriu_envasos', 'on', true);
  insert into canalizaciones (excedente_id, entidad_id, kg_confirmados, estado, valorizacion,
                              data_hora_recollida, preu_acordat_kg, preu_acceptat_at, preu_acceptat_per,
                              registre_demanat_at, caixes_entregades)
  values (r.excedente_id, r.entidad_id, kg, 'confirmada', v_val, v_quan,
          v_preu,
          case when v_acc then now() end,
          case when v_acc then auth.uid() end,
          -- 20270622200000: ya pasó; la registra el equipo (el job no se la pide a la entidad).
          case when v_post then now() end,
          case when r.caixes_solicitades >= 0 then r.caixes_solicitades end)
  returning * into c;
  perform set_config('redestina.escriu_envasos', coalesce(v_env, ''), true);
  perform set_config('redestina.escriu_assignacio', 'off', true);

  update oferta_respuestas
     set aprovacio          = 'aprovada',
         aprovat_at         = now(),
         aprovat_per        = auth.uid(),
         assignacio_directa = coalesce(p_directa, false),
         motiu_aprovacio    = p_motiu,
         canalizacion_id    = c.id,
         kg_aprovats        = kg,
         modalitat          = v_val,
         recollida_at       = v_quan,
         preu_ofert         = case when v_val = 'venda' then coalesce(p_preu, r.preu_ofert) end
   where id = r.id;

  perform public.recalcula_estat_excedent(ex.id);

  if v_post then
    perform set_config('redestina.registre_posteriori', coalesce(v_prev, ''), true);
  end if;

  return c;
end;
$function$
;

revoke execute on function public.aprova_resposta_intern(uuid, numeric, numeric, text, text, timestamptz, boolean, boolean) from public, anon, authenticated;
grant execute on function public.aprova_resposta_intern(uuid, numeric, numeric, text, text, timestamptz, boolean, boolean) to service_role;

-- ═══ 5. Los envases al registrar la recogida ══════════════════════════════════════════════════

-- El resumen de los envases de una canalización (lo devuelven las RPC de esta migración).
create or replace function public.envasos_resum_canalitzacio(p_canalizacion uuid)
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
           'canalizacion_id',        c.id,
           'lliurats',               c.caixes_entregades,
           'retornats',              coalesce(c.caixes_retornades, 0),
           'pendents',               case when c.caixes_entregades is null then null
                                          else greatest(c.caixes_entregades - coalesce(c.caixes_retornades, 0), 0) end,
           'estat',                  case when c.caixes_entregades is null then 'sense_recompte'
                                          when coalesce(c.caixes_retornades, 0) >= c.caixes_entregades then 'retornat'
                                          when coalesce(c.caixes_retornades, 0) > 0 then 'parcial'
                                          else 'pendent' end,
           'envasos_retorn_previst', c.envasos_retorn_previst,
           'envasos_observacions',   c.envasos_observacions)
    from canalizaciones c
   where c.id = p_canalizacion;
$$;

revoke execute on function public.envasos_resum_canalitzacio(uuid) from public, anon, authenticated;
grant execute on function public.envasos_resum_canalitzacio(uuid) to service_role;

-- Escribe los envases de una entrega. Un parámetro null no toca su columna (las observaciones en
-- blanco, `''`, la vacían). Corrige `num_cajas` de los ENT/REC de esa canalización aún en borrador
-- (lo emitido no se reescribe). Interna: la llaman las RPC de la recogida y `fixar_envasos_canalitzacio`.
create or replace function public.desar_envasos_recollida(p_canalizacion uuid, p_envasos integer,
                                                          p_previst date, p_obs text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_esc text := current_setting('redestina.escriu_envasos', true);
  c     canalizaciones%rowtype;
  v_obs text := btrim(p_obs);
  v_dia date;
begin
  if p_envasos is null and p_previst is null and p_obs is null then
    return;
  end if;
  select * into c from canalizaciones where id = p_canalizacion for update;
  if c.id is null then
    raise exception 'canalitzacio_inexistent' using errcode = '22023';
  end if;
  if c.estado = 'anulada' then
    raise exception 'canalitzacio_anulada' using errcode = '22023';
  end if;
  if p_envasos is not null and (p_envasos < 0 or p_envasos > 100000) then
    raise exception 'envasos_invalids: el nombre d''envasos ha de ser entre 0 i 100000' using errcode = '22023';
  end if;
  if p_envasos is not null and p_envasos < coalesce(c.caixes_retornades, 0) then
    raise exception 'envasos_menys_que_retornats: ja se n''han retornat %', c.caixes_retornades
      using errcode = '22023';
  end if;
  if v_obs is not null and char_length(v_obs) > 400 then
    raise exception 'observacions_envasos_llargues: com a maxim 400 caracters' using errcode = '22023';
  end if;
  v_dia := (coalesce(c.recollida_real_at, c.data_hora_recollida, c.created_at) at time zone 'Europe/Madrid')::date;
  if p_previst is not null and p_previst < v_dia then
    raise exception 'retorn_previst_anterior: el retorn previst no pot ser anterior a la recollida (%)', v_dia
      using errcode = '22023';
  end if;

  perform set_config('redestina.escriu_envasos', 'on', true);
  update canalizaciones
     set caixes_entregades      = coalesce(p_envasos, caixes_entregades),
         envasos_retorn_previst = coalesce(p_previst, envasos_retorn_previst),
         envasos_observacions   = case when p_obs is null then envasos_observacions
                                       else nullif(v_obs, '') end
   where id = c.id;
  perform set_config('redestina.escriu_envasos', coalesce(v_esc, ''), true);

  if p_envasos is not null then
    update albaran_lineas l
       set num_cajas = p_envasos
      from albaranes a
     where l.albaran_id = a.id
       and a.canalizacion_id = c.id
       and a.tipo in ('ENT', 'REC')
       and a.estado = 'borrador'
       and l.num_cajas is distinct from p_envasos;
  end if;
end;
$$;

revoke execute on function public.desar_envasos_recollida(uuid, integer, date, text) from public, anon, authenticated;
grant execute on function public.desar_envasos_recollida(uuid, integer, date, text) to service_role;

-- `registrar_recollida` (la entidad receptora): tres parámetros nuevos al final. Drop + create
-- (una sola versión: dos sobrecargas darían PGRST203 a una llamada con argumentos con nombre).
drop function if exists public.registrar_recollida(uuid, text, numeric, timestamptz, text);
drop function if exists public.registrar_recollida(uuid, text, numeric, timestamptz, text, integer, date, text);
create function public.registrar_recollida(p_canalizacion uuid, p_resultat text,
                                           p_kg_reals numeric default null,
                                           p_data timestamptz default null,
                                           p_observacions text default null,
                                           p_envasos integer default null,
                                           p_envasos_retorn_previst date default null,
                                           p_envasos_observacions text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user uuid := auth.uid();
  c      canalizaciones%rowtype;
  v_res  jsonb;
begin
  -- Permiso ANTES que existencia.
  if v_user is null then
    raise exception 'Cal una sessio' using errcode = '42501';
  end if;
  select * into c from canalizaciones where id = p_canalizacion;
  if c.id is null or c.entidad_id is null
     or c.entidad_id not in (select public.mis_entidades()) then
    raise exception 'Nomes l''entitat receptora pot registrar aquesta recollida' using errcode = '42501';
  end if;
  v_res := public.registrar_recollida_escriu(p_canalizacion, p_resultat, p_kg_reals, p_data,
                                             p_observacions, v_user, 'entitat_receptora');
  -- 20270623100000: los envases que se lleva (opcionales en el servidor; la interfaz los pide).
  perform public.desar_envasos_recollida(p_canalizacion, p_envasos, p_envasos_retorn_previst,
                                         p_envasos_observacions);
  return v_res;
end;
$$;

revoke execute on function public.registrar_recollida(uuid, text, numeric, timestamptz, text, integer, date, text) from public, anon;
grant execute on function public.registrar_recollida(uuid, text, numeric, timestamptz, text, integer, date, text) to authenticated, service_role;

-- `registrar_recollida_assistida` (el equipo registra y valida): igual, con los envases guardados
-- ANTES de validar, para que el ENT y el REC se emitan con `num_cajas`.
drop function if exists public.registrar_recollida_assistida(uuid, text, numeric, timestamptz, text, text, uuid);
drop function if exists public.registrar_recollida_assistida(uuid, text, numeric, timestamptz, text, text, uuid, integer, date, text);
create function public.registrar_recollida_assistida(p_canalizacion uuid, p_resultat text,
                                                     p_kg_reals numeric default null,
                                                     p_data timestamptz default null,
                                                     p_observacions text default null,
                                                     p_motiu text default null,
                                                     p_foto uuid default null,
                                                     p_envasos integer default null,
                                                     p_envasos_retorn_previst date default null,
                                                     p_envasos_observacions text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c     canalizaciones%rowtype;
  v_mot text := coalesce(nullif(btrim(coalesce(p_motiu, '')), ''), nullif(btrim(coalesce(p_observacions, '')), ''));
  v_val jsonb;
begin
  -- Un admin, con sesión: es una validación, y su identidad es parte de la evidencia.
  if auth.uid() is null or not public.pot_aprovar() then
    raise exception 'Nomes un admin pot registrar una recollida en nom del receptor' using errcode = '42501';
  end if;
  select * into c from canalizaciones where id = p_canalizacion;
  if c.id is null then
    raise exception 'canalitzacio_inexistent' using errcode = '22023';
  end if;
  if p_resultat is distinct from 'coincideix' and v_mot is null then
    raise exception 'cal_motiu' using errcode = '22023';
  end if;
  -- La foto, si la hay, ya está subida como documento externo de ESTA entrega: de uno de sus
  -- albaranes o (20270608100200) de la propia canalización —una venta o maquila no tiene albarán—.
  if p_foto is not null and not exists (
       select 1 from documentos_externos x
        where x.id = p_foto
          and ((x.objeto_tipo = 'albaran'
                and x.objeto_id in (select a.id from albaranes a where a.canalizacion_id = c.id))
            or (x.objeto_tipo = 'canalizacion' and x.objeto_id = c.id))) then
    raise exception 'foto_aliena' using errcode = '22023';
  end if;

  perform public.registrar_recollida_escriu(p_canalizacion, p_resultat, p_kg_reals, p_data,
                                            p_observacions, auth.uid(), 'equip');
  -- 20270623100000: los envases, antes de emitir.
  perform public.desar_envasos_recollida(p_canalizacion, p_envasos, p_envasos_retorn_previst,
                                         p_envasos_observacions);
  v_val := public.validar_recollida(p_canalizacion, null, v_mot);
  return v_val || jsonb_build_object('registrada_per', 'equip');
end;
$$;

revoke execute on function public.registrar_recollida_assistida(uuid, text, numeric, timestamptz, text, text, uuid, integer, date, text) from public, anon;
grant execute on function public.registrar_recollida_assistida(uuid, text, numeric, timestamptz, text, text, uuid, integer, date, text) to authenticated;

-- `registrar_recollida_multiple` (misma firma): por línea, las claves opcionales `envasos`,
-- `envasos_retorn_previst` y `envasos_observacions`, que pasan a la puerta de cada línea. Copia de
-- la definición vigente (20270620100600_recollida_multiproducte.sql).
CREATE OR REPLACE FUNCTION public.registrar_recollida_multiple(p_sollicitud uuid, p_linies jsonb, p_quan timestamp with time zone DEFAULT NULL::timestamp with time zone, p_motiu text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_user   uuid := auth.uid();
  s        sollicituds_recollida;
  v_equip  boolean;
  v_item   jsonb;
  v_ord    bigint;
  v_can    uuid;
  v_vistos uuid[] := '{}';
  v_resu   text;
  v_mot    text;
  v_obs    text;
  v_r      jsonb;
  v_res    jsonb := '[]'::jsonb;
  v_state  text;
  v_msg    text;
  v_env    integer;   -- 20270623100000: envases de la línea
  v_prev   date;
  v_eobs   text;
begin
  if v_user is null then
    raise exception 'Cal una sessio' using errcode = '42501';
  end if;
  select * into s from sollicituds_recollida where id = p_sollicitud;
  v_equip := public.pot_aprovar();
  if not v_equip and (s.id is null or s.entidad_id not in (select public.mis_entidades())) then
    raise exception 'Nomes l''entitat receptora pot registrar aquesta recollida' using errcode = '42501';
  end if;
  if s.id is null then
    raise exception 'sollicitud_inexistent' using errcode = '22023';
  end if;
  perform public.comprova_linies_multiple(p_linies);

  -- Validación de las líneas antes de escribir nada.
  for v_item, v_ord in select e, o from jsonb_array_elements(p_linies) with ordinality as t(e, o) loop
    v_can := public.uuid_de_linia(v_item, 'canalizacion_id');
    if v_can is null or not exists (select 1 from canalizaciones c
                                     where c.id = v_can and c.sollicitud_id = p_sollicitud) then
      raise exception 'linia_fora_sollicitud' using errcode = '22023',
        detail = jsonb_build_object('linia', v_ord, 'canalizacion_id', v_can)::text;
    end if;
    if v_can = any (v_vistos) then
      raise exception 'linia_duplicada' using errcode = '22023',
        detail = jsonb_build_object('linia', v_ord, 'canalizacion_id', v_can)::text;
    end if;
    v_vistos := v_vistos || v_can;
    if coalesce(v_item->>'resultat', '') not in
       ('coincideix', 'inferior', 'superior', 'menys', 'mes', 'no_recollit') then
      raise exception 'resultat_invalid' using errcode = '22023',
        detail = jsonb_build_object('linia', v_ord, 'canalizacion_id', v_can)::text;
    end if;
    -- 20270623100000: los envases de la línea (opcionales), con un tipo legible antes de escribir.
    begin
      v_env  := nullif(v_item->>'envasos', '')::integer;
      v_prev := nullif(v_item->>'envasos_retorn_previst', '')::date;
    exception when others then
      raise exception 'envasos_invalids' using errcode = '22023',
        detail = jsonb_build_object('linia', v_ord, 'canalizacion_id', v_can)::text;
    end;
  end loop;

  for v_item, v_ord in select e, o from jsonb_array_elements(p_linies) with ordinality as t(e, o) loop
    v_can  := (v_item->>'canalizacion_id')::uuid;
    v_resu := case v_item->>'resultat' when 'inferior' then 'menys' when 'superior' then 'mes'
                   else v_item->>'resultat' end;
    v_obs  := nullif(btrim(coalesce(v_item->>'observacions', '')), '');
    v_mot  := coalesce(nullif(btrim(coalesce(v_item->>'motiu', '')), ''),
                       nullif(btrim(coalesce(p_motiu, '')), ''));
    v_env  := nullif(v_item->>'envasos', '')::integer;
    v_prev := nullif(v_item->>'envasos_retorn_previst', '')::date;
    v_eobs := v_item->>'envasos_observacions';
    begin
      if v_resu = 'no_recollit' then
        v_mot := left('No recollit' || coalesce(': ' || coalesce(v_mot, v_obs), ''), 1000);
        if v_equip then
          perform public.anular_assignacio(v_can, v_mot);
        else
          perform public.anula_canalitzacio(v_can, v_mot);
        end if;
        v_r := jsonb_build_object('estat', 'anulada', 'motiu', v_mot);
      elsif v_equip then
        v_r := public.registrar_recollida_assistida(
                 v_can, v_resu, nullif(v_item->>'kg_reals', '')::numeric, p_quan, v_obs, v_mot,
                 public.uuid_de_linia(v_item, 'foto'), v_env, v_prev, v_eobs);
      else
        v_r := public.registrar_recollida(
                 v_can, v_resu, nullif(v_item->>'kg_reals', '')::numeric, p_quan,
                 coalesce(v_obs, v_mot), v_env, v_prev, v_eobs);
      end if;
    exception when others then
      get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
      raise exception using errcode = v_state, message = v_msg,
        detail = jsonb_build_object('linia', v_ord, 'canalizacion_id', v_can)::text;
    end;
    v_res := v_res || jsonb_build_array(jsonb_build_object(
      'canalizacion_id', v_can, 'resultat', v_resu, 'resposta', v_r));
  end loop;

  return jsonb_build_object(
    'sollicitud_id', p_sollicitud,
    'registrada_per', case when v_equip then 'equip' else 'entitat_receptora' end,
    'linies', v_res);
end;
$function$
;

revoke execute on function public.registrar_recollida_multiple(uuid, jsonb, timestamptz, text) from public, anon;
grant execute on function public.registrar_recollida_multiple(uuid, jsonb, timestamptz, text) to authenticated, service_role;

-- El equipo corrige los envases de una entrega ya registrada (o sin recuento): mismo contrato que
-- los tres parámetros de la recogida.
create or replace function public.fixar_envasos_canalitzacio(p_canalizacion uuid,
                                                             p_envasos integer default null,
                                                             p_envasos_retorn_previst date default null,
                                                             p_envasos_observacions text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is not null and not public.es_intern() then
    raise exception 'Nomes l''equip corregeix els envasos d''una entrega' using errcode = '42501';
  end if;
  if not exists (select 1 from canalizaciones where id = p_canalizacion) then
    raise exception 'canalitzacio_inexistent' using errcode = '22023';
  end if;
  perform public.desar_envasos_recollida(p_canalizacion, p_envasos, p_envasos_retorn_previst,
                                         p_envasos_observacions);
  return public.envasos_resum_canalitzacio(p_canalizacion);
end;
$$;

revoke execute on function public.fixar_envasos_canalitzacio(uuid, integer, date, text) from public, anon;
grant execute on function public.fixar_envasos_canalitzacio(uuid, integer, date, text) to authenticated, service_role;

-- ═══ 1 (bis). El equipo fija de quién son los envases de una oferta ═══════════════════════════
create or replace function public.fixar_propietari_envasos(p_excedente uuid, p_propietari text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_prop text := lower(nullif(btrim(coalesce(p_propietari, '')), ''));
  ex     excedentes%rowtype;
begin
  -- Permiso ANTES que existencia.
  if auth.uid() is not null and not public.es_intern() then
    raise exception 'Nomes l''equip fixa el propietari dels envasos' using errcode = '42501';
  end if;
  select * into ex from excedentes where id = p_excedente for update;
  if ex.id is null then
    raise exception 'oferta_inexistent' using errcode = '22023';
  end if;
  if v_prop is null or v_prop not in ('ofertant', 'fundacio') then
    raise exception 'propietari_invalid: ha de ser ofertant o fundacio' using errcode = '22023';
  end if;
  if ex.retorn_envasos is distinct from 'Sí' then
    raise exception 'sense_retorn: aquesta oferta no te retorn d''envasos' using errcode = '22023';
  end if;
  update excedentes set envasos_propietari = v_prop where id = ex.id;
  return jsonb_build_object('excedente_id', ex.id, 'envasos_propietari', v_prop);
end;
$$;

revoke execute on function public.fixar_propietari_envasos(uuid, text) from public, anon;
grant execute on function public.fixar_propietari_envasos(uuid, text) to authenticated, service_role;

-- ═══ 7. Retornos: registrar, anular y seguimiento ═════════════════════════════════════════════
create or replace function public.registrar_retorn_envasos(p_canalizacion uuid, p_quantitat integer,
                                                           p_data date, p_nota text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c      canalizaciones%rowtype;
  v_ret  text;
  v_hoy  date := (now() at time zone 'Europe/Madrid')::date;
  v_data date := coalesce(p_data, (now() at time zone 'Europe/Madrid')::date);
  v_dia  date;
  v_nota text := nullif(btrim(coalesce(p_nota, '')), '');
  v_id   uuid;
begin
  -- Permiso ANTES que existencia.
  if auth.uid() is not null and not public.es_intern() then
    raise exception 'Nomes l''equip registra un retorn d''envasos' using errcode = '42501';
  end if;
  select * into c from canalizaciones where id = p_canalizacion for update;
  if c.id is null then
    raise exception 'canalitzacio_inexistent' using errcode = '22023';
  end if;
  if c.estado = 'anulada' then
    raise exception 'canalitzacio_anulada' using errcode = '22023';
  end if;
  select e.retorn_envasos into v_ret from excedentes e where e.id = c.excedente_id;
  if v_ret is distinct from 'Sí' then
    raise exception 'sense_retorn: aquesta oferta no te retorn d''envasos' using errcode = '22023';
  end if;
  if coalesce(c.caixes_entregades, 0) <= 0 then
    raise exception 'sense_envasos: aquesta entrega no te envasos lliurats' using errcode = '22023';
  end if;
  if p_quantitat is null or p_quantitat <= 0 then
    raise exception 'quantitat_invalida: ha de ser mes que 0' using errcode = '22023';
  end if;
  if v_data > v_hoy then
    raise exception 'data_futura: el retorn no pot ser posterior a avui' using errcode = '22023';
  end if;
  v_dia := (coalesce(c.recollida_real_at, c.data_hora_recollida, c.created_at) at time zone 'Europe/Madrid')::date;
  if v_data < v_dia then
    raise exception 'data_anterior_recollida: el retorn no pot ser anterior a la recollida (%)', v_dia
      using errcode = '22023';
  end if;
  if coalesce(c.caixes_retornades, 0) + p_quantitat > c.caixes_entregades then
    raise exception 'excedeix_pendents: en queden % per retornar',
      greatest(c.caixes_entregades - coalesce(c.caixes_retornades, 0), 0) using errcode = '22023';
  end if;
  if v_nota is not null and char_length(v_nota) > 400 then
    raise exception 'nota_llarga: com a maxim 400 caracters' using errcode = '22023';
  end if;

  insert into envasos_retorns (canalizacion_id, quantitat, data, nota, registrat_per)
  values (c.id, p_quantitat, v_data, v_nota, auth.uid())
  returning id into v_id;

  return public.envasos_resum_canalitzacio(c.id) || jsonb_build_object('retorn_id', v_id);
end;
$$;

revoke execute on function public.registrar_retorn_envasos(uuid, integer, date, text) from public, anon;
grant execute on function public.registrar_retorn_envasos(uuid, integer, date, text) to authenticated, service_role;

create or replace function public.anular_retorn_envasos(p_retorn uuid, p_motiu text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  r     envasos_retorns%rowtype;
  v_mot text := nullif(btrim(coalesce(p_motiu, '')), '');
begin
  -- Permiso ANTES que existencia.
  if auth.uid() is not null and not public.es_intern() then
    raise exception 'Nomes l''equip anul.la un retorn d''envasos' using errcode = '42501';
  end if;
  select * into r from envasos_retorns where id = p_retorn for update;
  if r.id is null then
    raise exception 'retorn_inexistent' using errcode = '22023';
  end if;
  if r.anulat_at is not null then
    raise exception 'ja_anulat' using errcode = '22023';
  end if;
  if v_mot is null then
    raise exception 'cal_motiu' using errcode = '22023';
  end if;
  if char_length(v_mot) > 400 then
    raise exception 'motiu_llarg: com a maxim 400 caracters' using errcode = '22023';
  end if;

  update envasos_retorns
     set anulat_at = now(), anulat_per = auth.uid(), motiu_anulacio = v_mot
   where id = r.id;

  return public.envasos_resum_canalitzacio(r.canalizacion_id) || jsonb_build_object('retorn_id', r.id);
end;
$$;

revoke execute on function public.anular_retorn_envasos(uuid, text) from public, anon;
grant execute on function public.anular_retorn_envasos(uuid, text) to authenticated, service_role;

-- El seguimiento: una fila por entrega (canalización no anulada) de una oferta con retorno, con la
-- recogida ya hecha o su fecha pasada (o con algún movimiento) y con envases (> 0, o sin recuento).
-- Filtros (`p_filtres`, todos opcionales): `estat[]` (pendent · parcial · retornat · sense_recompte),
-- `propietari[]` (ofertant · fundacio), `entitat[]` y `ofertant[]` (uuid), `desde`/`hasta` (fecha de
-- recogida) y `cerca` (oferta, producto, entidad u ofertante). Los totales, de TODO lo filtrado.
create or replace function public.envasos_seguiment(p_filtres jsonb default '{}'::jsonb,
                                                    p_limit integer default 25,
                                                    p_offset integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_f      jsonb := coalesce(p_filtres, '{}'::jsonb);
  v_k      text;
  v_estats text[];
  v_props  text[];
  v_ents   uuid[];
  v_ofs    uuid[];
  v_desde  date;
  v_hasta  date;
  v_cerca  text;
  v_hoy    date := (now() at time zone 'Europe/Madrid')::date;
  v_res    jsonb;
begin
  -- Permiso ANTES que la validación.
  if auth.uid() is not null and not public.es_intern() then
    raise exception 'Nomes l''equip veu el seguiment d''envasos' using errcode = '42501';
  end if;
  if jsonb_typeof(v_f) <> 'object' then
    raise exception 'filtre_invalid: els filtres han de ser un objecte' using errcode = '22023';
  end if;
  for v_k in select jsonb_object_keys(v_f) loop
    if v_k not in ('estat', 'propietari', 'entitat', 'ofertant', 'desde', 'hasta', 'cerca') then
      raise exception 'filtre_desconegut: %', v_k using errcode = '22023';
    end if;
    if v_k in ('estat', 'propietari', 'entitat', 'ofertant')
       and jsonb_typeof(v_f->v_k) not in ('array', 'null') then
      raise exception 'filtre_invalid: % ha de ser una llista', v_k using errcode = '22023';
    end if;
  end loop;
  begin
    select array_agg(x) into v_estats from jsonb_array_elements_text(
      case when jsonb_typeof(v_f->'estat') = 'array' then v_f->'estat' else '[]'::jsonb end) x;
    select array_agg(x) into v_props from jsonb_array_elements_text(
      case when jsonb_typeof(v_f->'propietari') = 'array' then v_f->'propietari' else '[]'::jsonb end) x;
    select array_agg(x::uuid) into v_ents from jsonb_array_elements_text(
      case when jsonb_typeof(v_f->'entitat') = 'array' then v_f->'entitat' else '[]'::jsonb end) x;
    select array_agg(x::uuid) into v_ofs from jsonb_array_elements_text(
      case when jsonb_typeof(v_f->'ofertant') = 'array' then v_f->'ofertant' else '[]'::jsonb end) x;
    v_desde := nullif(v_f->>'desde', '')::date;
    v_hasta := nullif(v_f->>'hasta', '')::date;
  exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
    raise exception 'filtre_invalid: %', v_f::text using errcode = '22023';
  end;
  if v_estats is not null and not (v_estats <@ array['pendent', 'parcial', 'retornat', 'sense_recompte']) then
    raise exception 'estat_invalid' using errcode = '22023';
  end if;
  if v_props is not null and not (v_props <@ array['ofertant', 'fundacio']) then
    raise exception 'propietari_invalid' using errcode = '22023';
  end if;
  if v_desde is not null and v_hasta is not null and v_desde > v_hasta then
    raise exception 'rang_invertit' using errcode = '22023';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 500 then
    raise exception 'limit_invalid: entre 1 i 500' using errcode = '22023';
  end if;
  if p_offset is null or p_offset < 0 then
    raise exception 'offset_invalid' using errcode = '22023';
  end if;
  v_cerca := lower(nullif(btrim(coalesce(v_f->>'cerca', '')), ''));

  with base as (
    select c.id                                                  as canalizacion_id,
           c.excedente_id,
           e.id_excedente,
           e.producto,
           (coalesce(c.recollida_real_at, c.data_hora_recollida, c.created_at)
              at time zone 'Europe/Madrid')::date                as data_recollida,
           e.envasos_propietari                                  as propietari,
           e.productor_id                                        as ofertant_id,
           coalesce(nullif(btrim(p.empresa), ''), p.name)        as ofertant_nom,
           c.entidad_id                                          as entitat_id,
           en.nombre                                             as entitat_nom,
           c.caixes_entregades                                   as lliurats,
           coalesce(c.caixes_retornades, 0)                      as retornats,
           c.envasos_retorn_previst,
           c.envasos_observacions,
           case when c.caixes_entregades is null then 'sense_recompte'
                when coalesce(c.caixes_retornades, 0) >= c.caixes_entregades then 'retornat'
                when coalesce(c.caixes_retornades, 0) > 0 then 'parcial'
                else 'pendent' end                               as estat
      from canalizaciones c
      join excedentes e on e.id = c.excedente_id
      left join productores p on p.id = e.productor_id
      left join entidades en on en.id = c.entidad_id
     where c.estado <> 'anulada'
       and e.retorn_envasos = 'Sí'
       and coalesce(c.caixes_entregades, 1) > 0
       and (c.recollida_registrada_at is not null
            or c.recollida_validada_at is not null
            or c.estado = 'conciliada'
            or coalesce(c.recollida_real_at, c.data_hora_recollida) <= now()
            or exists (select 1 from envasos_retorns r where r.canalizacion_id = c.id))
  ), filtrat as (
    select b.*,
           case when b.lliurats is null then null else greatest(b.lliurats - b.retornats, 0) end as pendents
      from base b
     where (v_estats is null or b.estat = any (v_estats))
       and (v_props is null or b.propietari = any (v_props))
       and (v_ents is null or b.entitat_id = any (v_ents))
       and (v_ofs is null or b.ofertant_id = any (v_ofs))
       and (v_desde is null or b.data_recollida >= v_desde)
       and (v_hasta is null or b.data_recollida <= v_hasta)
       and (v_cerca is null or strpos(lower(concat_ws(' ', b.id_excedente, b.producto, b.entitat_nom,
                                                       b.ofertant_nom)), v_cerca) > 0)
  ), pagina as (
    select f.*
      from filtrat f
     order by case f.estat when 'pendent' then 0 when 'parcial' then 0
                           when 'sense_recompte' then 1 else 2 end,
              f.envasos_retorn_previst asc nulls last,
              f.data_recollida desc,
              f.canalizacion_id
     limit p_limit offset p_offset
  )
  select jsonb_build_object(
           'total',  (select count(*) from filtrat),
           'totals', (select jsonb_build_object(
                               'lliurats',  coalesce(sum(lliurats), 0),
                               'retornats', coalesce(sum(retornats), 0),
                               'pendents',  coalesce(sum(pendents), 0))
                        from filtrat),
           'files',  coalesce((
             select jsonb_agg(jsonb_build_object(
                      'canalizacion_id',        g.canalizacion_id,
                      'excedente_id',           g.excedente_id,
                      'id_excedente',           g.id_excedente,
                      'producto',               g.producto,
                      'data_recollida',         g.data_recollida,
                      'propietari',             g.propietari,
                      'ofertant_id',            g.ofertant_id,
                      'ofertant_nom',           g.ofertant_nom,
                      'entitat_id',             g.entitat_id,
                      'entitat_nom',            g.entitat_nom,
                      'lliurats',               g.lliurats,
                      'retornats',              g.retornats,
                      'pendents',               g.pendents,
                      'envasos_retorn_previst', g.envasos_retorn_previst,
                      'envasos_observacions',   g.envasos_observacions,
                      'estat',                  g.estat,
                      'endarrerit',             g.estat in ('pendent', 'parcial')
                                                and g.envasos_retorn_previst < v_hoy,
                      'retorns', coalesce((
                        select jsonb_agg(jsonb_build_object(
                                 'id', r.id, 'quantitat', r.quantitat, 'data', r.data, 'nota', r.nota,
                                 'registrat_per', pf.nombre, 'created_at', r.created_at,
                                 'anulat_at', r.anulat_at, 'motiu_anulacio', r.motiu_anulacio)
                                 order by r.data, r.created_at)
                          from envasos_retorns r
                          left join perfiles pf on pf.id = r.registrat_per
                         where r.canalizacion_id = g.canalizacion_id), '[]'::jsonb))
                    order by case g.estat when 'pendent' then 0 when 'parcial' then 0
                                          when 'sense_recompte' then 1 else 2 end,
                             g.envasos_retorn_previst asc nulls last,
                             g.data_recollida desc,
                             g.canalizacion_id)
               from pagina g), '[]'::jsonb))
    into v_res;

  return v_res;
end;
$$;

revoke execute on function public.envasos_seguiment(jsonb, integer, integer) from public, anon;
grant execute on function public.envasos_seguiment(jsonb, integer, integer) to authenticated, service_role;

-- ═══ 6. Operación realizada: retorno y propietario de los envases ════════════════════════════
-- Copia de la definición vigente (20270622200000_dates_passades_equip.sql) con dos parámetros al
-- final. Drop + create: una sola versión (PGRST203). Las `caixes` de cada destinatario llegan a
-- `caixes_entregades` por `assignar_directe` → `aprova_resposta_intern` (punto 4).
drop function if exists public.registrar_operacio_realitzada(uuid, text, numeric, date, text, jsonb, jsonb, text, uuid, boolean, text, time, numeric, text, text, text);
drop function if exists public.registrar_operacio_realitzada(uuid, text, numeric, date, text, jsonb, jsonb, text, uuid, boolean, text, time, numeric, text, text, text, boolean, text);
CREATE FUNCTION public.registrar_operacio_realitzada(p_productor uuid, p_producto text, p_kg numeric, p_data date, p_modalitat text, p_destinataris jsonb, p_destins jsonb DEFAULT '[]'::jsonb, p_variedad text DEFAULT NULL::text, p_ubicacion uuid DEFAULT NULL::uuid, p_espigolada boolean DEFAULT false, p_subcausa text DEFAULT NULL::text, p_hora time without time zone DEFAULT NULL::time without time zone, p_coste_kg numeric DEFAULT NULL::numeric, p_observacions text DEFAULT NULL::text, p_id_excedente text DEFAULT NULL::text, p_texto_oferta text DEFAULT NULL::text, p_retorn_envasos boolean DEFAULT NULL::boolean, p_envasos_propietari text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_user    uuid := auth.uid();
  v_prev    text := current_setting('redestina.registre_posteriori', true);
  v_hoy     date := (now() at time zone 'Europe/Madrid')::date;
  v_mod     text := lower(nullif(btrim(coalesce(p_modalitat, '')), ''));
  v_esp     boolean := coalesce(p_espigolada, false);
  v_obs     text := nullif(btrim(coalesce(p_observacions, '')), '');
  v_kg      numeric;
  v_quan    timestamptz;
  v_mes     date;
  pr        productores%rowtype;
  v_prod    text;
  v_fam     text;
  v_eur     numeric;
  v_ubi     uuid;
  v_dest    jsonb := p_destinataris;
  v_dsts    jsonb := coalesce(p_destins, '[]'::jsonb);
  v_item    jsonb;
  v_ent     uuid;
  v_kgi     numeric;
  v_preu    numeric;
  v_caixes  integer;
  v_codi    text;
  v_kg_dest numeric := 0;
  v_kg_dsts numeric := 0;
  v_ents    uuid[] := '{}';
  v_linies  jsonb := '[]'::jsonb;
  v_dsts2   jsonb := '[]'::jsonb;
  v_nom     text;
  v_id      text;
  v_pref    text;
  v_n       integer;
  v_ex      uuid;
  c         canalizaciones%rowtype;
  v_canals  uuid[] := '{}';
  v_c       uuid;
  v_r       jsonb;
  v_res     jsonb := '[]'::jsonb;
  v_estat   text;
  v_prop    text := lower(nullif(btrim(coalesce(p_envasos_propietari, '')), ''));
begin
  -- (0) Permiso ANTES que nada (y antes que la existencia de lo que llegue).
  if v_user is null or not public.pot_aprovar() then
    raise exception 'Nomes l''equip pot registrar una operacio ja realitzada' using errcode = '42501';
  end if;

  -- (1) Lo escalar.
  if v_mod is null or v_mod not in ('donacio', 'venda', 'maquila') then
    raise exception 'modalitat_invalida: %', coalesce(p_modalitat, '(cap)') using errcode = '22023';
  end if;
  if v_esp and v_mod <> 'donacio' then
    raise exception 'espigolada_nomes_donacio: una espigolada nomes pot ser donacio' using errcode = '22023';
  end if;
  if p_kg is null or p_kg <= 0 or p_kg > 1000000 then
    raise exception 'kg_invalids: els kg recollits han de ser mes que 0' using errcode = '22023';
  end if;
  v_kg := round(p_kg, 2);
  if p_data is null then
    raise exception 'cal_data: cal la data de l''operacio' using errcode = '22023';
  end if;
  if p_data > v_hoy then
    raise exception 'data_futura: l''operacio no pot ser posterior a avui' using errcode = '22023';
  end if;
  -- 20270622200000: el ejercicio, por la regla común (mismo código y mensaje, mismo orden).
  perform public.comprova_data_operativa(p_data, null, null);
  v_quan := (p_data + coalesce(p_hora, time '12:00')) at time zone 'Europe/Madrid';
  if v_quan > now() then
    if p_hora is not null then
      raise exception 'data_futura: l''hora de l''operacio encara no ha arribat' using errcode = '22023';
    end if;
    v_quan := now();   -- hoy sin hora: ahora
  end if;
  v_mes := date_trunc('month', p_data)::date;
  if v_obs is not null and char_length(v_obs) > 1000 then
    raise exception 'observacions_llargues: com a maxim 1000 caracters' using errcode = '22023';
  end if;
  if p_coste_kg is not null and p_coste_kg <= 0 then
    raise exception 'preu_invalid: el cost per kg ha de ser mes que 0' using errcode = '22023';
  end if;
  -- 20270623100000: el retorno de envases y de quién son (sin propietario, lo sugiere el trigger
  -- `excedentes_envasos_propietari`: espigolada → fundacio; si no, ofertant).
  if v_prop is not null and v_prop not in ('ofertant', 'fundacio') then
    raise exception 'propietari_invalid: ha de ser ofertant o fundacio' using errcode = '22023';
  end if;
  if v_prop is not null and p_retorn_envasos is distinct from true then
    raise exception 'sense_retorn: sense retorn d''envasos no hi ha propietari' using errcode = '22023';
  end if;

  -- (2) El ofertante, el producto y el lugar.
  select * into pr from productores where id = p_productor;
  if pr.id is null then
    raise exception 'productor_inexistent' using errcode = '22023';
  end if;
  v_nom := coalesce(nullif(btrim(pr.empresa), ''), pr.name, '(ofertant)');
  select p.nombre, p.familia, p.eur_kg into v_prod, v_fam, v_eur
    from productos p where p.nombre = btrim(coalesce(p_producto, ''));
  if v_prod is null then
    raise exception 'producte_desconegut: %', coalesce(p_producto, '(cap)') using errcode = '22023';
  end if;
  if p_ubicacion is not null then
    if not exists (select 1 from productor_ubicaciones u
                    where u.id = p_ubicacion and u.productor_id = p_productor) then
      raise exception 'ubicacio_aliena: el lloc no es d''aquest ofertant' using errcode = '22023';
    end if;
    v_ubi := p_ubicacion;
  else
    select u.id into v_ubi from productor_ubicaciones u
     where u.productor_id = p_productor
     order by u.es_principal desc nulls last, u.id
     limit 1;
  end if;

  -- (3) Los destinatarios.
  if v_dest is null or jsonb_typeof(v_dest) <> 'array' or jsonb_array_length(v_dest) = 0 then
    raise exception 'cal_destinatari: cal almenys una entitat destinataria' using errcode = '22023';
  end if;
  for v_item in select * from jsonb_array_elements(v_dest) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'destinatari_invalid' using errcode = '22023';
    end if;
    begin
      v_ent    := nullif(v_item->>'entidad_id', '')::uuid;
      v_kgi    := nullif(v_item->>'kg', '')::numeric;
      v_preu   := nullif(v_item->>'preu_kg', '')::numeric;
      v_caixes := nullif(v_item->>'caixes', '')::integer;
    exception when invalid_text_representation or numeric_value_out_of_range then
      raise exception 'destinatari_invalid: %', v_item::text using errcode = '22023';
    end;
    if v_ent is null then
      raise exception 'destinatari_invalid: falta entidad_id' using errcode = '22023';
    end if;
    if v_ent = any(v_ents) then
      raise exception 'entitat_repetida: cada entitat un cop' using errcode = '22023';
    end if;
    if not exists (select 1 from entidades e where e.id = v_ent) then
      raise exception 'entitat_inexistent' using errcode = '22023';
    end if;
    if v_kgi is null or v_kgi <= 0 or v_kgi > 1000000 then
      raise exception 'kg_invalids: els kg de cada entitat han de ser mes que 0' using errcode = '22023';
    end if;
    if v_caixes is not null and v_caixes < 0 then
      raise exception 'destinatari_invalid: caixes negatives' using errcode = '22023';
    end if;
    if v_mod = 'venda' then
      if v_preu is null then
        raise exception 'cal_preu_acordat: una venda necessita el preu acordat' using errcode = '22023';
      end if;
      if v_preu < 0 then
        raise exception 'preu_invalid: el preu no pot ser negatiu' using errcode = '22023';
      end if;
    else
      v_preu := null;
    end if;
    v_ents    := v_ents || v_ent;
    v_kg_dest := v_kg_dest + round(v_kgi, 2);
    v_linies  := v_linies || jsonb_build_array(jsonb_build_object(
                   'entidad_id', v_ent, 'kg', round(v_kgi, 2), 'preu', v_preu, 'caixes', v_caixes));
  end loop;

  -- (4) Los destinos finales del sobrante.
  if jsonb_typeof(v_dsts) <> 'array' then
    raise exception 'destins_invalids' using errcode = '22023';
  end if;
  for v_item in select * from jsonb_array_elements(v_dsts) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'destins_invalids' using errcode = '22023';
    end if;
    v_codi := v_item->>'desti';
    if not exists (select 1 from destins_finals f where f.codi = v_codi and f.actiu) then
      raise exception 'desti_desconegut: %', coalesce(v_codi, '(cap)') using errcode = '22023';
    end if;
    begin
      v_kgi := nullif(v_item->>'kg', '')::numeric;
    exception when invalid_text_representation or numeric_value_out_of_range then
      raise exception 'destins_invalids: %', v_item::text using errcode = '22023';
    end;
    if v_kgi is null or v_kgi <= 0 then
      raise exception 'kg_invalids: els kg de cada desti han de ser mes que 0' using errcode = '22023';
    end if;
    v_kg_dsts := v_kg_dsts + round(v_kgi, 2);
    v_dsts2 := v_dsts2 || jsonb_build_array(jsonb_build_object(
                 'desti', v_codi, 'kg', round(v_kgi, 2), 'data', p_data,
                 'receptor', v_item->>'receptor', 'notes', v_item->>'notes'));
  end loop;

  if v_kg_dest + v_kg_dsts <> v_kg then
    raise exception 'kg_no_quadren: entitats (% kg) + destins (% kg) no sumen els % kg recollits',
      v_kg_dest, v_kg_dsts, v_kg using errcode = '22023';
  end if;

  -- (5) Periodos ya certificados del donante y de las entidades.
  --     20270622200000: la regla común `comprova_data_operativa` (mismos códigos y mensajes).
  perform public.comprova_data_operativa(p_data, p_productor, v_ents);

  -- (6) Convenios: el del ofertante aquí; el de cada entidad, en `comprova_interes` (dentro de
  --     `assignar_directe`). Tras la fecha de corte, `42501 sense_conveni`.
  perform public.exigir_convenio('productor', p_productor, v_mod, 'entrega');

  -- (7) El identificador.
  if p_id_excedente is not null then
    v_id := btrim(p_id_excedente);
    if v_id !~ '^E-[0-9]{6}-[A-Z]{3}-[A-Z]{3}-[1-9][0-9]*$'
       or substr(v_id, 3, 6) <> to_char(p_data, 'YYMMDD') then
      raise exception 'id_excedent_invalid: % (ha de ser E-%-XXX-YYY-N)', v_id, to_char(p_data, 'YYMMDD')
        using errcode = '22023';
    end if;
  else
    v_pref := 'E-' || to_char(p_data, 'YYMMDD') || '-' || public.siglas_oferta(v_nom)
              || '-' || public.siglas_oferta(v_prod);
    -- El contador no conoce los id de antes de existir (se numeraban contando filas): se salta
    -- el que ya esté usado (consulta exacta por el índice único, no un conteo).
    for i in 1..5 loop
      v_n  := public.siguiente_numero(v_pref, extract(year from p_data)::int);
      v_id := v_pref || '-' || v_n;
      exit when not exists (select 1 from excedentes e where e.id_excedente = v_id);
      v_id := null;
    end loop;
    if v_id is null then
      raise exception 'id_excedent_ocupat: %', v_pref using errcode = '22023';
    end if;
  end if;

  -- ═══ Desde aquí se escribe: sin avisos y sin el límite `data_anterior` ═══
  perform set_config('redestina.registre_posteriori', 'on', true);

  -- (8) La oferta.
  insert into excedentes (
    id_excedente, productor_id, ubicacion_id, familia, producto, variedad, kg_total,
    modalitat, modalitats, subcausa_codigo, disponible_desde, disponible_hasta,
    observacions, texto_oferta, valor_eur, coste_kg, estado, origen,
    producte_al_camp, espigolada_demanada, validada_at, validada_per,
    retorn_envasos, envasos_propietari)
  values (
    v_id, p_productor, v_ubi, v_fam, v_prod, nullif(btrim(coalesce(p_variedad, '')), ''), v_kg,
    v_mod, array[v_mod], nullif(btrim(coalesce(p_subcausa, '')), ''), p_data, p_data,
    v_obs, nullif(btrim(coalesce(p_texto_oferta, '')), ''), v_kg * coalesce(v_eur, 1), p_coste_kg,
    'publicada', 'registre',
    v_esp, v_esp, now(), v_user,
    -- 20270623100000: el mismo vocabulario que el alta (`Sí`/`No`).
    case p_retorn_envasos when true then 'Sí' when false then 'No' end, v_prop)
  returning id into v_ex;

  -- (9) Una asignación aprobada por destinatario (las reglas de siempre) y el precio del mes de
  --     la operación. 20270622200000: la revaloración, por `repreu_canalitzacio_mes`.
  for v_item in select * from jsonb_array_elements(v_linies) loop
    c := public.assignar_directe(
           v_ex, (v_item->>'entidad_id')::uuid, (v_item->>'kg')::numeric, v_mod, null,
           nullif(v_item->>'caixes', '')::integer, nullif(v_item->>'preu', '')::numeric,
           v_mod = 'venda', 'Operacio registrada a posteriori');

    if c.preu_mes_albara is distinct from v_mes then
      perform public.repreu_canalitzacio_mes(c.id, v_mes);
    end if;
    v_canals := v_canals || c.id;
  end loop;

  -- (10) La recogida: registrada por el equipo con la fecha real y validada (emite y concilia).
  foreach v_c in array v_canals loop
    perform public.registrar_recollida_escriu(v_c, 'coincideix', null, v_quan, null, v_user, 'equip');
    v_r := public.validar_recollida(v_c, null, 'Operacio registrada a posteriori');
    select v_res || jsonb_build_array(jsonb_build_object(
             'canalizacion_id', cc.id, 'entidad_id', cc.entidad_id, 'kg', cc.kg_conciliados,
             'estado', cc.estado, 'conciliat', coalesce((v_r->>'conciliat')::boolean, false),
             'sense_albara', coalesce((v_r->>'sense_albara')::boolean, false),
             'albara', case when v_r->>'albara_id' is not null then jsonb_build_object(
                         'id', v_r->>'albara_id', 'numero', v_r->>'albara', 'estat', v_r->>'estat') end,
             'rec', v_r->'rec'))
      into v_res
      from canalizaciones cc where cc.id = v_c;
  end loop;

  -- (11) El sobrante, a sus destinos finales.
  if jsonb_array_length(v_dsts2) > 0 then
    perform public.registrar_desti_final(v_ex, v_dsts2);
  end if;

  perform public.recalcula_estat_excedent(v_ex);
  select e.estado into v_estat from excedentes e where e.id = v_ex;

  perform set_config('redestina.registre_posteriori', coalesce(v_prev, ''), true);

  return jsonb_build_object(
    'excedente_id', v_ex, 'id_excedente', v_id, 'estado', v_estat,
    'data', p_data, 'data_hora', v_quan, 'kg_total', v_kg,
    'kg_destinataris', v_kg_dest, 'kg_destins', v_kg_dsts,
    'canalitzacions', v_res);
end;
$function$
;

revoke execute on function public.registrar_operacio_realitzada(uuid, text, numeric, date, text, jsonb, jsonb, text, uuid, boolean, text, time, numeric, text, text, text, boolean, text) from public, anon;
grant execute on function public.registrar_operacio_realitzada(uuid, text, numeric, date, text, jsonb, jsonb, text, uuid, boolean, text, time, numeric, text, text, text, boolean, text) to authenticated, service_role;

-- ═══ 8. La confirmación antigua por enlace: un movimiento, no una sobrescritura ═══════════════
-- Copia literal de la definición vigente (20270418100100_confirmar_recollida.sql) con un único
-- cambio (bloque de `caixes_retornades`).
CREATE OR REPLACE FUNCTION public.registrar_confirmacion(p_enlace uuid, p_payload jsonb, p_evidencia jsonb DEFAULT NULL::jsonb)
 RETURNS albaranes
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  en          enlaces_token%rowtype;
  a           albaranes%rowtype;
  k           jsonb;
  v_rechazo   text;
  v_payload   jsonb;
  v_motivo    text;
  v_inc       jsonb;
  v_previa    boolean;   -- ¿otra parte de este albarán ya confirmó?
  v_recibe_ya boolean;   -- ¿la parte que RECIBE ya confirmó?
  v_espera    boolean;   -- ¿queda otra parte por confirmar?
  v_escribe   boolean;   -- ¿esta confirmación fija los kilos de las líneas?
begin
  -- Con sesión, solo el equipo, y solo sobre un enlace ASISTIDO (11-10-2026): es lo que
  -- usa `confirmar_recollida()`, que confirma en nombre de la parte con la persona al
  -- teléfono. Un enlace de correo, de panel o de WhatsApp lo registra solo el servidor.
  if auth.uid() is not null and not public.es_intern() then
    raise exception 'Nomes el servidor registra una confirmacio' using errcode = '42501';
  end if;

  select * into en from enlaces_token where id = p_enlace for update;
  if en.id is null or en.proposito <> 'confirmacion_albaran' then
    raise exception 'Enllac desconegut' using errcode = 'PT404';
  end if;
  if auth.uid() is not null and en.canal <> 'asistido' then
    raise exception 'Nomes el servidor registra una confirmacio' using errcode = '42501';
  end if;
  if en.usado_at is not null or en.estado in ('usado', 'revocado') then
    raise exception 'Aquest enllac ja s''ha fet servir' using errcode = 'PT409';
  end if;
  if en.caduca_at < now() or en.estado = 'caducado' then
    raise exception 'Aquest enllac ha caducat' using errcode = 'PT410';
  end if;

  select * into a from albaranes where id = en.objeto_id for update;
  if a.id is null or a.estado not in ('emitido', 'entregado') then
    raise exception 'Aquest albara ja no admet confirmacio' using errcode = 'PT409';
  end if;

  -- (4) Esta parte ya confirmó con otro enlace. Con `rol_parte` null (enlaces anteriores a
  --     20270304100200) no se puede saber de qué parte era, y no se bloquea.
  if en.rol_parte is not null and exists (
       select 1 from enlaces_token t
        where t.objeto_tipo = 'albaran' and t.objeto_id = a.id
          and t.proposito = 'confirmacion_albaran'
          and t.id <> en.id and t.usado_at is not null
          and t.rol_parte = en.rol_parte) then
    raise exception 'Aquesta part ja ha confirmat l''albara' using errcode = 'PT409';
  end if;

  select exists (
           select 1 from enlaces_token t
            where t.objeto_tipo = 'albaran' and t.objeto_id = a.id
              and t.proposito = 'confirmacion_albaran'
              and t.id <> en.id and t.usado_at is not null),
         exists (
           select 1 from enlaces_token t
            where t.objeto_tipo = 'albaran' and t.objeto_id = a.id
              and t.proposito = 'confirmacion_albaran'
              and t.id <> en.id and t.usado_at is not null
              and t.rol_parte = 'recibe')
    into v_previa, v_recibe_ya;

  -- (1) ¿Queda la OTRA parte? Solo en OPE, y solo con un enlace vivo de verdad. «Otra»
  --     significa otro `rol_parte`; si alguno es null (enlace antiguo) cuenta como otra.
  v_espera := a.tipo = 'OPE' and exists (
    select 1 from enlaces_token t
     where t.objeto_tipo = 'albaran' and t.objeto_id = a.id
       and t.proposito = 'confirmacion_albaran'
       and t.id <> en.id
       and t.usado_at is null and t.estado = 'activo' and t.caduca_at >= now()
       and (en.rol_parte is null or t.rol_parte is null or t.rol_parte <> en.rol_parte));

  -- (2) Los kilos: `entrega` no pisa lo que ya dijo `recibe`.
  v_escribe := not (a.tipo = 'OPE' and en.rol_parte = 'entrega' and v_recibe_ya);

  if v_escribe then
    -- Los kilos que dice haber recibido, línea a línea.
    for k in select * from jsonb_array_elements(coalesce(p_payload->'kg_confirmados', '[]'::jsonb)) loop
      update albaran_lineas
         set kg_confirmados = (k->>'kg')::numeric
       where id = (k->>'linea_id')::uuid and albaran_id = a.id;
    end loop;
  end if;

  v_rechazo := coalesce(p_payload->>'rechazo', 'cap');
  if v_rechazo <> 'cap' and coalesce(btrim(p_payload->>'motivo_rechazo'), '') = '' then
    raise exception 'Un rebuig total o parcial necessita motiu' using errcode = '22023';
  end if;

  -- (3) El rechazo más grave de las dos partes, y los dos motivos. Con una sola
  --     confirmación (`a.rechazo = 'cap'`, `a.motivo_rechazo` null) el resultado es
  --     exactamente el de antes.
  v_rechazo := case
                 when 'total'   in (a.rechazo, v_rechazo) then 'total'
                 when 'parcial' in (a.rechazo, v_rechazo) then 'parcial'
                 else 'cap'
               end;
  v_motivo := case
                when coalesce(btrim(p_payload->>'motivo_rechazo'), '') = '' then a.motivo_rechazo
                when coalesce(btrim(a.motivo_rechazo), '') = '' then p_payload->>'motivo_rechazo'
                else a.motivo_rechazo || ' · ' || (p_payload->>'motivo_rechazo')
              end;
  v_inc := case
             when v_previa and jsonb_typeof(a.incidencias) = 'array'
                  and jsonb_typeof(p_payload->'incidencias') = 'array'
               then a.incidencias || (p_payload->'incidencias')
             else coalesce(p_payload->'incidencias', a.incidencias)
           end;

  if v_espera then
    -- Falta la otra parte: el albarán sigue `entregado` y sin `confirmado_at`.
    update albaranes
       set incidencias    = v_inc,
           rechazo        = v_rechazo,
           motivo_rechazo = v_motivo
     where id = a.id
    returning * into a;
  else
    update albaranes
       set estado         = 'confirmado',
           confirmado_at  = now(),
           incidencias    = v_inc,
           rechazo        = v_rechazo,
           motivo_rechazo = v_motivo
     where id = a.id
    returning * into a;
  end if;

  -- 20270623100000: `caixes_retornades` ya no se sobrescribe: es la suma de los movimientos de
  -- `envasos_retorns` (la recalcula su trigger). Lo que la parte dice haber devuelto entra como un
  -- movimiento con la DIFERENCIA respecto a lo ya registrado, solo si es positiva.
  if a.canalizacion_id is not null and (p_payload->>'caixes_retornades') is not null then
    insert into envasos_retorns (canalizacion_id, quantitat, data, nota, registrat_per)
    select a.canalizacion_id,
           (p_payload->>'caixes_retornades')::int - coalesce(c.caixes_retornades, 0),
           (now() at time zone 'Europe/Madrid')::date,
           'Confirmacio de l''albara ' || coalesce(a.numero_completo, a.id::text),
           auth.uid()
      from canalizaciones c
     where c.id = a.canalizacion_id
       and (p_payload->>'caixes_retornades')::int - coalesce(c.caixes_retornades, 0) > 0;
  end if;

  -- Lo respondido, más lo que el servidor sabe y el navegador no puede afirmar.
  v_payload := coalesce(p_payload, '{}'::jsonb);
  if jsonb_typeof(p_evidencia->'payload') = 'object' then
    v_payload := v_payload || (p_evidencia->'payload');
  end if;

  -- La evidencia: es lo que hace que la confirmación valga algo. Una por enlace, también
  -- en el OPE: cada parte deja la suya, con sus kilos aunque no sean los de la línea.
  insert into evidencias (enlace_id, tipo, nombre, cargo, ip, user_agent, sha256_texto,
                          payload, asistido_por)
  values (en.id, 'confirmacion',
          p_evidencia->>'nombre', p_evidencia->>'cargo',
          (p_evidencia->>'ip')::inet, p_evidencia->>'user_agent',
          p_evidencia->>'sha256_texto',
          v_payload,
          -- Manda la fila del enlace sobre el cuerpo de la petición, y solo si es
          -- asistido: en `email` y en `panel` esta columna tiene que quedar NULL.
          case when en.canal = 'asistido'
               then coalesce(en.creado_por,
                             nullif(p_evidencia->>'asistido_por', '')::uuid)
               end);

  update enlaces_token set usado_at = now(), estado = 'usado' where id = en.id;

  return a;
end;
$function$
;

revoke execute on function public.registrar_confirmacion(uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.registrar_confirmacion(uuid, jsonb, jsonb) to service_role;

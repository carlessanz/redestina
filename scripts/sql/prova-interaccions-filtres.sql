-- Prueba de «Interaccions i seguiment» con facetas y orden (20270627100300_interaccions_filtres.sql).
-- SOLO CONTRA EL CLON. Transacción con ROLLBACK.
--
--   PGPASSWORD=postgres psql -h 127.0.0.1 -p 55322 -U postgres -d postgres -X \
--     -v ON_ERROR_STOP=1 -f scripts/sql/prova-interaccions-filtres.sql
--
-- Fixture: 42 notas internas `TEST-ARNES` en cinco organizaciones (una sin comarca), con tipos,
-- responsables, próximos pasos (vencidos, pendientes, hechos), previsiones y ubicaciones repartidos.
-- Casos: 1. paridad con `interaccions_llistat` (misma fila, mismo orden, mismo total) para los
-- filtros que ya existían; 2. columnas ordenables de cada vista en los dos sentidos; 3. facetas y
-- `comptes`; 4. comarca y municipio separados, null = sin valor; 5. errores en orden y 42501;
-- 6. auditoría (las funciones de hoy siguen intactas).

\set QUIET on
\set ON_ERROR_STOP on
\o /dev/null
begin;
\ir prova-llistats-comu.sql

-- ---------------------------------------------------------------------------
-- Fixture
-- ---------------------------------------------------------------------------
create temp table orgs as
select o.id, row_number() over (order by o.id) as n
  from organizaciones o
 where o.id in (select organizacion_id from productores union select organizacion_id from entidades)
 order by o.id
 limit 5;

insert into notes_internes (organizacion_id, data, canal, autor, text, tipus, responsable,
                            propera_accio, propera_data, seguiment_fet_at, seguiment_fet_per, resultat,
                            previsio_producte, previsio_kg, previsio_data, previsio_ubicacio_id, previsio_ubicacio)
select (select id from orgs where n = g % 5 + 1),
       now() - make_interval(days => g, hours => g % 7),
       (array['telefon', 'whatsapp', 'email', 'visita', 'reunio', 'altres'])[g % 6 + 1],
       (select u_equip from ctx),
       'TEST-ARNES nota ' || g || case when g % 5 = 0 then ' Àpat al camp' else '' end,
       (array['prospeccio', 'captacio', 'operativa', 'incidencia', 'documentacio', 'altres', 'seguiment'])[g % 7 + 1],
       case g % 3 when 0 then null when 1 then (select u_equip from ctx) else (select u_super from ctx) end,
       case when g % 4 = 0 then null else 'Trucar ' || g end,
       case when g % 4 = 0 then null else (now() at time zone 'Europe/Madrid')::date + (g % 21 - 10) end,
       case when g % 4 <> 0 and g % 5 = 1 then now() end,
       case when g % 4 <> 0 and g % 5 = 1 then (select u_equip from ctx) end,
       case when g % 4 <> 0 and g % 5 = 1 and g % 2 = 1 then 'Fet: ' || g end,
       case when g % 3 = 0 then (array['Bròquil', 'Carxofa', 'Coliflor'])[(g / 3) % 3 + 1] end,
       case when g % 3 = 0 then 10 * (g % 11 + 1) end,
       case when g % 3 = 0 then (now() at time zone 'Europe/Madrid')::date + (g % 13) end,
       null,
       case when g % 3 = 0 and g % 2 = 0 then 'Camp ' || (g % 4) end
  from generate_series(1, 42) g;

select pg_temp.ok((public.interaccions_filtrades('historial', '{}', null, 1, 0)->>'total')::int >= 42,
                  'fixture: 42 interaccions');

-- ---------------------------------------------------------------------------
-- 1. Paridad con `interaccions_llistat` (filtros de hoy, por vista; página completa y paginada)
-- ---------------------------------------------------------------------------
create temp table casos(f jsonb, old_sql text);
insert into casos values
  ('{}', ''),
  ('{"estat":["pendent","vencut"]}', ', p_estat => ''pendent'''),
  ('{"estat":["vencut"]}', ', p_estat => ''vencut'''),
  ('{"estat":["fet"]}', ', p_estat => ''fet'''),
  ('{"estat":["sense"]}', ', p_estat => ''sense'''),
  ('{"tipus":["captacio"]}', ', p_tipus => ''captacio'''),
  (jsonb_build_object('responsable', jsonb_build_array((select u_super from ctx))),
     format(', p_responsable => %L', (select u_super from ctx))),
  (jsonb_build_object('entitat', jsonb_build_array((select id from orgs where n = 2))),
     format(', p_org => %L', (select id from orgs where n = 2))),
  (jsonb_build_object('comarca', jsonb_build_array('Pla d''Urgell')), format(', p_zona => %L', 'Pla d''Urgell')),
  ('{"municipi":["08019"]}', ', p_zona => ''08019'''),
  ('{"producte":["Carxofa"]}', ', p_producte => ''Carxofa'''),
  (jsonb_build_object('desde', (now() - interval '20 days')::date, 'hasta', (now() - interval '5 days')::date),
     format(', p_desde => %L, p_hasta => %L', (now() - interval '20 days')::date, (now() - interval '5 days')::date)),
  (jsonb_build_object('prev_desde', (now() + interval '3 days')::date),
     format(', p_prev_desde => %L', (now() + interval '3 days')::date)),
  ('{"cerca":"APAT"}', ', p_cerca => ''APAT'''),
  ('{"tipus":["operativa"],"cerca":"nota"}', ', p_tipus => ''operativa'', p_cerca => ''nota''');

create function pg_temp.igual(p_vista text, p_f jsonb, p_old text, p_lim int, p_off int) returns boolean
language plpgsql as $$
declare v_old jsonb;
begin
  execute format('select public.interaccions_llistat(p_vista => %L%s, p_limit => %s, p_offset => %s)',
                 p_vista, p_old, p_lim, p_off) into v_old;
  return v_old = public.interaccions_filtrades(p_vista, p_f, null, p_lim, p_off);
end;
$$;
select pg_temp.ok((select bool_and(pg_temp.igual(v, c.f, c.old_sql, 1000, 0) and pg_temp.igual(v, c.f, c.old_sql, 7, 7))
                     from casos c cross join unnest(array['pendents', 'historial', 'previsions']) v),
                  'paritat amb interaccions_llistat: 15 jocs de filtres x 3 vistes, sencer i paginat (mateixa fila i ordre)');
select pg_temp.ok((select bool_and((public.interaccions_filtrades(v, c.f, null, 1, 0)->>'total')::int > 0)
                     from casos c cross join unnest(array['historial']) v),
                  'cap joc de filtres de la paritat es buit a l''historial (prova no trivial)');

-- ---------------------------------------------------------------------------
-- 2. Columnas ordenables de cada vista
-- ---------------------------------------------------------------------------
select pg_temp.ok(pg_temp.prova_ordres(
  'select public.interaccions_filtrades(''pendents'', ''{}'', %L, 1000, 0)->''files''',
  $j$[
    ["propera_data", "f->>'propera_data'", "date"],
    ["entitat",      "public.unaccent(lower(f->>'organitzacio'))", "text"],
    ["tipus",        "array_position(array['prospeccio','captacio','operativa','incidencia','documentacio','altres','seguiment'], f->>'tipus')", "int"]
  ]$j$::jsonb) is null, 'pendents: 3 columnes, dos sentits, nuls al final');
select pg_temp.ok(pg_temp.prova_ordres(
  'select public.interaccions_filtrades(''historial'', ''{}'', %L, 1000, 0)->''files''',
  $j$[
    ["data",        "f->>'data'", "timestamptz"],
    ["entitat",     "public.unaccent(lower(f->>'organitzacio'))", "text"],
    ["tipus",       "array_position(array['prospeccio','captacio','operativa','incidencia','documentacio','altres','seguiment'], f->>'tipus')", "int"],
    ["responsable", "public.unaccent(lower(f->>'responsable_nom'))", "text"]
  ]$j$::jsonb) is null, 'historial: 4 columnes, dos sentits, nuls al final');
select pg_temp.ok(pg_temp.prova_ordres(
  'select public.interaccions_filtrades(''previsions'', ''{}'', %L, 1000, 0)->''files''',
  $j$[
    ["previsio_data", "f->>'previsio_data'", "date"],
    ["entitat",       "public.unaccent(lower(f->>'organitzacio'))", "text"],
    ["producte",      "public.unaccent(lower(f->>'previsio_producte'))", "text"],
    ["kg",            "f->>'previsio_kg'", "numeric"],
    ["ubicacio",      "public.unaccent(lower(f->>'previsio_ubicacio_nom'))", "text"]
  ]$j$::jsonb) is null, 'previsions: 5 columnes, dos sentits, nuls al final');
select pg_temp.ok(public.interaccions_filtrades('historial', '{}', null, 1000, 0) = public.interaccions_filtrades('historial', '{}', 'data_desc', 1000, 0)
                  and public.interaccions_filtrades('pendents', '{}', null, 1000, 0) = public.interaccions_filtrades('pendents', '{}', 'propera_data_asc', 1000, 0)
                  and public.interaccions_filtrades('previsions', '{}', null, 1000, 0) = public.interaccions_filtrades('previsions', '{}', 'previsio_data_asc', 1000, 0),
                  'ordre per defecte de cada vista: data_desc, propera_data_asc, previsio_data_asc');

-- ---------------------------------------------------------------------------
-- 3. Facetas y contadores
-- ---------------------------------------------------------------------------
create function pg_temp.suma_ixs(p_vista text, p_f jsonb) returns text
language plpgsql as $$
declare
  v_fac jsonb := public.interaccions_facetes(p_vista, p_f);
  v_dim text;
begin
  if (select count(*) from jsonb_object_keys(v_fac)) <> 8 then
    return 'no hi ha les 7 dimensions i comptes';
  end if;
  for v_dim in select k from jsonb_object_keys(v_fac) k where k <> 'comptes' loop
    if pg_temp.suma_n(v_fac, v_dim) <> (public.interaccions_filtrades(p_vista, p_f - v_dim, null, 1, 0)->>'total')::bigint then
      return format('%s/%s', p_vista, v_dim);
    end if;
  end loop;
  if (v_fac->'comptes'->>'pendents')::int <> (public.interaccions_filtrades('pendents', p_f, null, 1, 0)->>'total')::int
     or (v_fac->'comptes'->>'historial')::int <> (public.interaccions_filtrades('historial', p_f, null, 1, 0)->>'total')::int
     or (v_fac->'comptes'->>'previsions')::int <> (public.interaccions_filtrades('previsions', p_f, null, 1, 0)->>'total')::int then
    return 'comptes';
  end if;
  return null;
end;
$$;
select pg_temp.ok((select bool_and(pg_temp.suma_ixs(v, f) is null)
                     from unnest(array['pendents', 'historial', 'previsions']) v
                    cross join unnest(array['{}', '{"estat":["pendent","vencut"]}', '{"responsable":[null]}',
                                            '{"tipus":["captacio","operativa"],"comarca":["Barcelonès",null]}',
                                            '{"producte":["Carxofa",null],"cerca":"nota"}']::jsonb[]) f),
                  'per vista i dimensio: suma de comptadors = total amb la resta de filtres; comptes = totals de les tres vistes');
select pg_temp.ok(pg_temp.suma_n(public.interaccions_facetes('historial', '{}'), 'estat')
                  = (public.interaccions_filtrades('historial', '{}', null, 1, 0)->>'total')::bigint,
                  'paritat: total de l''historial = suma de la faceta tancada estat');
select pg_temp.ok((select array_agg(o->>'valor' order by o->>'valor')
                     from jsonb_array_elements(public.interaccions_facetes('pendents', '{}')->'estat') o)
                  <@ array['pendent', 'vencut'],
                  'la faceta estat de pendents nomes te els valors reals pendent i vencut');

-- ---------------------------------------------------------------------------
-- 4. Comarca y municipio separados; null = sin valor
-- ---------------------------------------------------------------------------
select pg_temp.ok((public.interaccions_filtrades('historial', '{"comarca":[null]}', null, 1, 0)->>'total')::int
                  = (select count(*) from public.interaccions_files('historial', '{}') x where x.comarca is null)
                  and (public.interaccions_filtrades('historial', '{"responsable":[null]}', null, 1, 0)->>'total')::int
                  = (select count(*) from public.interaccions_files('historial', '{}') x where x.responsable_id is null)
                  and (public.interaccions_filtrades('historial', '{"responsable":[null]}', null, 1, 0)->>'total')::int > 0,
                  'un null dins la llista selecciona les files sense comarca / sense responsable');
select pg_temp.ok((public.interaccions_filtrades('historial', '{"comarca":["08019"]}', null, 1, 0)->>'total')::int = 0
                  and (public.interaccions_filtrades('historial', '{"municipi":["Barcelonès"]}', null, 1, 0)->>'total')::int = 0,
                  'comarca i municipi ja no es barregen');
select pg_temp.ok((select bool_and(o->>'etiqueta' is not null)
                     from jsonb_array_elements(public.interaccions_facetes('historial', '{}')->'municipi') o
                    where o->>'valor' is not null),
                  'la faceta municipi porta el nom del municipi com a etiqueta');

-- ---------------------------------------------------------------------------
-- 5. Errores, en orden
-- ---------------------------------------------------------------------------
create function pg_temp.e(p_vista text, p_f text, p_lim int default 25, p_off int default 0, p_ord text default null) returns text
language sql as $$
  select pg_temp.err(format('select public.interaccions_filtrades(%L, %L::jsonb, %L, %s, %s)::text', p_vista, p_f, p_ord, p_lim, p_off));
$$;
select pg_temp.ok(pg_temp.e('x', '[]') like 'ERR 22023 vista_invalida%', 'vista_invalida abans que els filtres');
select pg_temp.ok(pg_temp.e('historial', '[]') like 'ERR 22023 filtre_invalid%', 'no es un objecte: filtre_invalid');
select pg_temp.ok(pg_temp.e('historial', '{"zona":["x"]}') like 'ERR 22023 filtre_desconegut: zona%', 'zona ja no existeix: filtre_desconegut');
select pg_temp.ok(pg_temp.e('historial', '{"tipus":"captacio"}') like 'ERR 22023 filtre_invalid%', 'llista amb un text: filtre_invalid');
select pg_temp.ok(pg_temp.e('historial', '{"entitat":["x"],"tipus":["x"]}') like 'ERR 22023 filtre_invalid%', 'uuid mal format (abans que tipus): filtre_invalid');
select pg_temp.ok(pg_temp.e('historial', '{"prev_hasta":"x","tipus":["x"]}') like 'ERR 22023 filtre_invalid%', 'data mal formada (abans que tipus): filtre_invalid');
select pg_temp.ok(pg_temp.e('historial', '{"tipus":["x"],"estat":["x"]}') like 'ERR 22023 tipus_invalid%', 'tipus_invalid abans que estat_invalid');
select pg_temp.ok(pg_temp.e('historial', '{"estat":["x"],"desde":"2026-12-31","hasta":"2026-01-01"}') like 'ERR 22023 estat_invalid%', 'estat_invalid abans que rang_invertit');
select pg_temp.ok(pg_temp.e('historial', '{"prev_desde":"2026-12-31","prev_hasta":"2026-01-01"}', 0) like 'ERR 22023 rang_invertit%', 'rang de previsio invertit abans que limit_invalid');
select pg_temp.ok(pg_temp.e('historial', '{}', 1001, -1) like 'ERR 22023 limit_invalid%', 'limit_invalid (max 1000) abans que offset_invalid');
select pg_temp.ok(pg_temp.e('historial', '{}', 25, -1, 'x') like 'ERR 22023 offset_invalid%', 'offset_invalid abans que ordre_invalid');
select pg_temp.ok(pg_temp.e('pendents', '{}', 25, 0, 'kg_asc') like 'ERR 22023 ordre_invalid%', 'una columna d''una altra vista: ordre_invalid');
select pg_temp.ok(pg_temp.err('select public.interaccions_facetes(''x'', ''{}'')::text') like 'ERR 22023 vista_invalida%'
                  and pg_temp.err('select public.interaccions_facetes(''historial'', ''{"estat":["pendentx"]}'')::text') like 'ERR 22023 estat_invalid%',
                  'facetes: vista_invalida i els errors de filtre');
select pg_temp.ok((select bool_and(pg_temp.com(u, q) like 'ERR 42501%')
                     from unnest(array[(select u_rec from ctx), (select u_prod from ctx)]) u
                    cross join unnest(array['select public.interaccions_filtrades(''x'', ''[]'')::text',
                                            'select public.interaccions_facetes(''x'', ''[]'')::text',
                                            'select public.interaccions_files(null, ''{}'')::text',
                                            'select public.interaccions_filtres_norm(''{}'')::text']) q),
                  'externs: 42501 a les RPC (abans de validar la vista) i a les internes');
select pg_temp.ok(pg_temp.err('select public.interaccions_files(null, ''{}'')::text') like 'ERR 42501%',
                  'internes: 42501 tambe a l''equip');
select pg_temp.ok(pg_temp.com((select u_super from ctx), 'select public.interaccions_facetes(''historial'', ''{}'')::text') not like 'ERR%',
                  'el Superadmin hi te acces');

-- ---------------------------------------------------------------------------
-- 6. Auditoría
-- ---------------------------------------------------------------------------
select pg_temp.ok((select bool_and(not has_function_privilege('authenticated', f, 'EXECUTE')
                                   and not has_function_privilege('anon', f, 'EXECUTE'))
                     from unnest(array['public.interaccions_filtres_norm(jsonb)', 'public.interaccions_files(text,jsonb)']) f),
                  'internes sense EXECUTE');
select pg_temp.ok((select bool_and(has_function_privilege('authenticated', f, 'EXECUTE')
                                   and not has_function_privilege('anon', f, 'EXECUTE'))
                     from unnest(array['public.interaccions_filtrades(text,jsonb,text,integer,integer)',
                                       'public.interaccions_facetes(text,jsonb)',
                                       'public.interaccions_llistat(text,date,date,uuid,text,text,uuid,text,date,date,text,text,integer,integer)',
                                       'public.interaccions_opcions()']) f),
                  'RPC noves i les de sempre: EXECUTE per a authenticated, mai per a anon');
select pg_temp.ok((select count(*) = 1 from pg_proc where proname = 'interaccions_llistat')
                  and (select count(*) = 1 from pg_proc where proname = 'interaccions_opcions')
                  and (select count(*) = 1 from pg_proc where proname = 'interaccions_filtrades'),
                  'una sola versio de cada RPC (les publicades, intactes)');
select pg_temp.ok((select count(*) = 0 from public.auditoria_funcions_obertes()), 'auditoria_funcions_obertes() en 0 files');

\o
\echo 'prova-interaccions-filtres: tot ok (ROLLBACK)'
rollback;

-- Prueba de «Envasos pendents de retorn» con facetas y orden (20270627100100_envasos_facetes.sql).
-- SOLO CONTRA EL CLON. Todo dentro de UNA transacción con ROLLBACK.
--
--   PGPASSWORD=postgres psql -h 127.0.0.1 -p 55322 -U postgres -d postgres -X \
--     -v ON_ERROR_STOP=1 -f scripts/sql/prova-envasos-facetes.sql
--
-- Fixture: las ofertas cerradas, parciales, bloqueadas y no colocadas del clon pasan a llevar
-- retorno de envases, con entregas, retornos, previsiones y propietarios repartidos de forma
-- determinista (hashtext). Casos: 1. las 10 columnas en los dos sentidos; 2. sin orden = el de
-- hoy; 3. facetas (Σ n = total con los demás filtros; marcar no cambia la propia; lo marcado sin
-- filas sale con n = 0; `per_retornar`); 4. compatibilidad con la firma
-- publicada; 5. errores en orden y 42501; 6. auditoría.

\set QUIET on
\set ON_ERROR_STOP on
\o /dev/null
begin;
\ir prova-llistats-comu.sql

-- ---------------------------------------------------------------------------
-- Fixture (sin sesión: el trigger de protección de envases deja pasar a service_role)
-- ---------------------------------------------------------------------------
update excedentes
   set retorn_envasos = 'Sí',
       envasos_propietari = case when tipus_operacio = 'espigolada' then 'fundacio'
                                 when abs(hashtext(id::text)) % 4 = 0 then null
                                 else 'ofertant' end
 where estado in ('cerrada', 'parcial', 'bloqueada', 'no_colocada');
update canalizaciones c
   set caixes_entregades = case when abs(hashtext(c.id::text)) % 5 = 0 then null
                                else 1 + abs(hashtext(c.id::text)) % 9 end,
       envasos_retorn_previst = case when abs(hashtext(c.id::text)) % 3 = 0 then null
                                     else (now() at time zone 'Europe/Madrid')::date + (abs(hashtext(c.id::text)) % 40 - 20) end
  from excedentes e
 where e.id = c.excedente_id and e.retorn_envasos = 'Sí';
update canalizaciones c
   set caixes_retornades = case abs(hashtext(c.id::text || 'r')) % 3
                             when 0 then 0
                             when 1 then greatest(c.caixes_entregades - 1, 0)
                             else c.caixes_entregades end
 where c.caixes_entregades is not null;

select pg_temp.ok((public.envasos_seguiment('{}', 1, 0)->>'total')::int >= 50, 'fixture: com a minim 50 entregues amb envasos');

-- ---------------------------------------------------------------------------
-- 1. Las 10 columnas
-- ---------------------------------------------------------------------------
select pg_temp.ok(pg_temp.prova_ordres(
  'select public.envasos_seguiment(''{}'', 500, 0, %L)->''files''',
  $j$[
    ["producte",   "public.unaccent(lower(f->>'producto'))", "text"],
    ["ofertant",   "public.unaccent(lower(f->>'ofertant_nom'))", "text"],
    ["entitat",    "public.unaccent(lower(f->>'entitat_nom'))", "text"],
    ["data",       "f->>'data_recollida'", "date"],
    ["lliurats",   "f->>'lliurats'", "int"],
    ["retornats",  "f->>'retornats'", "int"],
    ["pendents",   "f->>'pendents'", "int"],
    ["previst",    "f->>'envasos_retorn_previst'", "date"],
    ["propietari", "array_position(array['ofertant','fundacio'], f->>'propietari')", "int"],
    ["estat",      "array_position(array['pendent','parcial','sense_recompte','retornat'], f->>'estat')", "int"]
  ]$j$::jsonb) is null, 'les 10 columnes, en els dos sentits, amb els nuls al final');

-- ---------------------------------------------------------------------------
-- 2. Sin orden = el de hoy
-- ---------------------------------------------------------------------------
select pg_temp.ok(
  (select jsonb_agg(f->'canalizacion_id' order by ord)
     from jsonb_array_elements(public.envasos_seguiment('{}', 500, 0)->'files') with ordinality t(f, ord))
  = (select jsonb_agg(to_jsonb(s.canalizacion_id)
                      order by case s.estat when 'pendent' then 0 when 'parcial' then 0
                                            when 'sense_recompte' then 1 else 2 end,
                               s.envasos_retorn_previst asc nulls last, s.data_recollida desc, s.canalizacion_id)
       from public.envasos_files('{}') s where cardinality(s.falla) = 0),
  'sense ordre: pendents i parcials primer, despres per retorn previst i data desc (com fins ara)');
select pg_temp.ok(
  (select jsonb_agg(e order by p, ord)
     from generate_series(0, (public.envasos_seguiment('{}', 1, 0)->>'total')::int / 9) p,
          lateral jsonb_array_elements(public.envasos_seguiment('{}', 9, p * 9, 'entitat_desc')->'files')
                  with ordinality t(e, ord))
  = (public.envasos_seguiment('{}', 500, 0, 'entitat_desc')->'files'),
  'pagines de 9 concatenades = llista sencera');

-- ---------------------------------------------------------------------------
-- 3. Facetas
-- ---------------------------------------------------------------------------
create function pg_temp.suma_env(p_f jsonb) returns text
language plpgsql as $$
declare
  v_fac jsonb := public.envasos_facetes(p_f);
  v_dim text;
begin
  if (select count(*) from jsonb_object_keys(v_fac)) <> 5 then
    return 'no hi ha les 5 dimensions';
  end if;
  for v_dim in select jsonb_object_keys(v_fac) loop
    if pg_temp.suma_n(v_fac, v_dim) <> (public.envasos_seguiment(p_f - v_dim, 1, 0)->>'total')::bigint then
      return v_dim;
    end if;
  end loop;
  return null;
end;
$$;
select pg_temp.ok((select bool_and(pg_temp.suma_env(f) is null)
                     from unnest(array['{}', '{"estat":["pendent","parcial"]}', '{"propietari":["ofertant"]}',
                                       '{"estat":["per_retornar"],"propietari":["fundacio"]}',
                                       '{"ofertant":[null],"producte":["Carbassa",null]}',
                                       '{"cerca":"a","desde":"2020-01-01"}']::jsonb[]) f),
                  'per cada dimensio: suma de comptadors = total amb la resta de filtres (5 jocs)');
select pg_temp.ok(
  (select jsonb_agg(o - 'seleccionat' order by o->>'valor') from jsonb_array_elements(public.envasos_facetes('{}')->'estat') o)
  = (select jsonb_agg(o - 'seleccionat' order by o->>'valor')
       from jsonb_array_elements(public.envasos_facetes('{"estat":["retornat"]}')->'estat') o),
  'marcar una opcio no canvia els comptadors de la seva faceta');
select pg_temp.ok(pg_temp.suma_n(public.envasos_facetes('{}'), 'estat') = (public.envasos_seguiment('{}', 1, 0)->>'total')::bigint,
                  'paritat: total del llistat = suma de la faceta tancada estat');
select pg_temp.ok(public.envasos_seguiment('{"estat":["per_retornar"]}', 500, 0) = public.envasos_seguiment('{"estat":["pendent","parcial"]}', 500, 0),
                  'per_retornar = pendent + parcial');
select pg_temp.ok((select bool_and((o->>'seleccionat')::boolean)
                     from jsonb_array_elements(public.envasos_facetes('{"estat":["per_retornar"]}')->'estat') o
                    where o->>'valor' in ('pendent', 'parcial')),
                  'per_retornar marca pendent i parcial a la faceta');
select pg_temp.ok((public.envasos_seguiment('{"propietari":["ofertant","fundacio"]}', 1, 0)->>'total')
                  = (public.envasos_seguiment('{}', 1, 0)->>'total'),
                  'propietari: amb retorn sempre n''hi ha (el fixa el trigger); les dues opcions = tot');
select pg_temp.ok((select (o->>'n')::int = 0 and (o->>'seleccionat')::boolean and o->>'etiqueta' is not null
                     from jsonb_array_elements(public.envasos_facetes(
                            jsonb_build_object('ofertant', jsonb_build_array(
                              (select p.id from productores p
                                where not exists (select 1 from excedentes e where e.productor_id = p.id) limit 1))))->'ofertant') o
                    where (o->>'seleccionat')::boolean),
                  'una opcio marcada sense files surt amb n = 0 i la seva etiqueta');
select pg_temp.ok((public.envasos_seguiment('{"cerca":"CARBASSA"}', 1, 0)->>'total')
                  = (public.envasos_seguiment('{"cerca":"càrbassa"}', 1, 0)->>'total'),
                  'cerca sense accents ni majuscules');

-- ---------------------------------------------------------------------------
-- 4. Compatibilidad con el frontend publicado
-- ---------------------------------------------------------------------------
select pg_temp.ok(pg_temp.err('select public.envasos_seguiment(p_filtres => ''{"estat":["pendent","parcial"]}'', p_limit => 25, p_offset => 0)::text') = 'ok',
                  'la crida publicada {p_filtres, p_limit, p_offset} resol (defaults)');
select pg_temp.ok((select count(*) = 1 from pg_proc where proname = 'envasos_seguiment'),
                  'una sola versio de envasos_seguiment (sense PGRST203)');
select pg_temp.ok((select pg_get_function_identity_arguments('public.envasos_seguiment'::regproc))
                  = 'p_filtres jsonb, p_limit integer, p_offset integer, p_ordre text',
                  'firma: p_ordre al final');

-- ---------------------------------------------------------------------------
-- 5. Errores, en orden
-- ---------------------------------------------------------------------------
create function pg_temp.e(p_f text, p_lim int default 25, p_off int default 0, p_ord text default null) returns text
language sql as $$
  select pg_temp.err(format('select public.envasos_seguiment(%L::jsonb, %s, %s, %L)::text', p_f, p_lim, p_off, p_ord));
$$;
select pg_temp.ok(pg_temp.e('[]') like 'ERR 22023 filtre_invalid%', 'no es un objecte: filtre_invalid');
select pg_temp.ok(pg_temp.e('{"color":1}') like 'ERR 22023 filtre_desconegut: color%', 'clau desconeguda: filtre_desconegut');
select pg_temp.ok(pg_temp.e('{"estat":"pendent"}') like 'ERR 22023 filtre_invalid%', 'llista amb un text: filtre_invalid');
select pg_temp.ok(pg_temp.e('{"entitat":["x"],"estat":["foo"]}') like 'ERR 22023 filtre_invalid%', 'uuid mal format (abans que estat): filtre_invalid');
select pg_temp.ok(pg_temp.e('{"desde":"2026-13-01","estat":["foo"]}') like 'ERR 22023 filtre_invalid%', 'data mal formada (abans que estat): filtre_invalid');
select pg_temp.ok(pg_temp.e('{"estat":["foo"],"propietari":["x"]}') like 'ERR 22023 estat_invalid%', 'estat_invalid abans que propietari_invalid');
select pg_temp.ok(pg_temp.e('{"estat":[null]}') like 'ERR 22023 estat_invalid%', 'estat: llista tancada sense null');
select pg_temp.ok(pg_temp.e('{"propietari":[null]}') like 'ERR 22023 propietari_invalid%', 'propietari: llista tancada sense null');
select pg_temp.ok(pg_temp.e('{"propietari":["x"],"desde":"2026-12-31","hasta":"2026-01-01"}') like 'ERR 22023 propietari_invalid%', 'propietari_invalid abans que rang_invertit');
select pg_temp.ok(pg_temp.e('{"desde":"2026-12-31","hasta":"2026-01-01"}', 0) like 'ERR 22023 rang_invertit%', 'rang_invertit abans que limit_invalid');
select pg_temp.ok(pg_temp.e('{}', 501, -1) like 'ERR 22023 limit_invalid%', 'limit_invalid (max 500) abans que offset_invalid');
select pg_temp.ok(pg_temp.e('{}', 25, -1, 'foo') like 'ERR 22023 offset_invalid%', 'offset_invalid abans que ordre_invalid');
select pg_temp.ok(pg_temp.e('{}', 25, 0, 'retorn_asc') like 'ERR 22023 ordre_invalid%', 'ordre_invalid');
select pg_temp.ok(pg_temp.err('select public.envasos_facetes(''{"color":1}'')::text') like 'ERR 22023 filtre_desconegut%', 'facetes: els mateixos errors de filtre');
select pg_temp.ok((select bool_and(pg_temp.com(u, q) like 'ERR 42501%')
                     from unnest(array[(select u_rec from ctx), (select u_prod from ctx)]) u
                    cross join unnest(array['select public.envasos_seguiment(''{"color":1}'', 0, -1, ''x'')::text',
                                            'select public.envasos_facetes(''{"color":1}'')::text',
                                            'select public.envasos_files(''{}'')::text',
                                            'select public.envasos_filtres_norm(''{}'')::text']) q),
                  'externs: 42501 a les RPC (abans de validar) i a les internes');
select pg_temp.ok(pg_temp.err('select public.envasos_files(''{}'')::text') like 'ERR 42501%'
                  and pg_temp.err('select public.envasos_filtres_norm(''{}'')::text') like 'ERR 42501%',
                  'internes: 42501 tambe a l''equip');
select pg_temp.ok(pg_temp.com((select u_super from ctx), 'select public.envasos_facetes(''{}'')::text') not like 'ERR%',
                  'el Superadmin hi te acces');

-- ---------------------------------------------------------------------------
-- 6. Auditoría
-- ---------------------------------------------------------------------------
select pg_temp.ok((select bool_and(not has_function_privilege('authenticated', f, 'EXECUTE')
                                   and not has_function_privilege('anon', f, 'EXECUTE'))
                     from unnest(array['public.envasos_filtres_norm(jsonb)', 'public.envasos_files(jsonb)']) f),
                  'internes sense EXECUTE');
select pg_temp.ok((select bool_and(has_function_privilege('authenticated', f, 'EXECUTE')
                                   and not has_function_privilege('anon', f, 'EXECUTE'))
                     from unnest(array['public.envasos_seguiment(jsonb,integer,integer,text)',
                                       'public.envasos_facetes(jsonb)']) f),
                  'RPC: EXECUTE per a authenticated, mai per a anon');
select pg_temp.ok((select count(*) = 0 from public.auditoria_funcions_obertes()), 'auditoria_funcions_obertes() en 0 files');

\o
\echo 'prova-envasos-facetes: tot ok (ROLLBACK)'
rollback;

-- Prueba del listado de espigolades con facetas y orden (20270627100200_espigolades_facetes.sql).
-- SOLO CONTRA EL CLON (sobre las espigolades que tenga). Transacción con ROLLBACK.
--
--   PGPASSWORD=postgres psql -h 127.0.0.1 -p 55322 -U postgres -d postgres -X \
--     -v ON_ERROR_STOP=1 -f scripts/sql/prova-espigolades-facetes.sql
--
-- Casos: 1. las 9 columnas en los dos sentidos; 2. sin orden = el de hoy; 3. facetas (Σ n = total
-- con los demás filtros, null = sin valor, lo marcado sin filas con n = 0); 4. `participants` y el
-- booleano `sense_participants`; 5. compatibilidad; 6. errores en orden y 42501; 7. auditoría.

\set QUIET on
\set ON_ERROR_STOP on
\o /dev/null
begin;
\ir prova-llistats-comu.sql

-- Fixture: en el clon todas las espigolades son del mismo ofertante y lugar; se reparten tres
-- ofertantes y tres lugares (con triggers apagados solo para esta escritura; ROLLBACK al final).
set local session_replication_role = replica;
with otros as (
  select p.id, row_number() over (order by p.id) as n from productores p limit 3
), esp as (
  select e.id, row_number() over (order by e.id) % 3 + 1 as n
    from excedentes e where e.tipus_operacio = 'espigolada'
)
update excedentes e
   set productor_id = o.id,
       comarca = (array['Osona', 'Baix Llobregat', null])[esp.n],
       municipi_ine = (array['08055', null, '08089'])[esp.n]
  from esp join otros o on o.n = esp.n
 where e.id = esp.id;
set local session_replication_role = origin;

create temp table f_tots as
select '{"estat":["esborrany","borrador","publicada","pendent_validacio","parcial","bloqueada","cerrada","no_colocada","cancelada"]}'::jsonb as f;

select pg_temp.ok((public.espigolades_llistat((select f from f_tots), 1, 0)->>'total')::int >= 5,
                  'el clon te com a minim 5 espigolades');

-- 1. Las 9 columnas (con todos los estados, para tener variedad).
select pg_temp.ok(pg_temp.prova_ordres(
  'select public.espigolades_llistat((select f from f_tots), 500, 0, %L)->''files''',
  $j$[
    ["data",         "f->>'data'", "date"],
    ["producte",     "public.unaccent(lower(nullif(concat_ws(' ', f->>'producto', f->>'variedad'), '')))", "text"],
    ["productor",    "public.unaccent(lower(f->>'productor_nom'))", "text"],
    ["lloc",         "public.unaccent(lower(nullif(concat_ws(' ', f->>'municipi', f->>'comarca'), '')))", "text"],
    ["kg",           "f->>'kg_total'", "numeric"],
    ["projecte",     "public.unaccent(lower(nullif(concat_ws(' · ', f->>'projecte_codi', f->>'projecte_nom'), '')))", "text"],
    ["participants", "f->>'participants_totals'", "int"],
    ["responsable",  "public.unaccent(lower(f->>'responsable_nom'))", "text"],
    ["estat",        "array_position(array['esborrany','borrador','pendent_validacio','publicada','parcial','bloqueada','no_colocada','cerrada','cancelada'], f->>'estado')", "int"]
  ]$j$::jsonb) is null, 'les 9 columnes, en els dos sentits, amb els nuls al final');

-- 2. Sin orden = el de hoy.
select pg_temp.ok(
  (select jsonb_agg(f->'excedente_id' order by ord)
     from jsonb_array_elements(public.espigolades_llistat((select f from f_tots), 500, 0)->'files') with ordinality t(f, ord))
  = (select jsonb_agg(to_jsonb(s.excedente_id) order by s.data desc, s.id_excedente, s.excedente_id)
       from public.espigolades_files((select f from f_tots)) s where cardinality(s.falla) = 0),
  'sense ordre: data desc, id_excedente (com fins ara)');
select pg_temp.ok(
  (select jsonb_agg(e order by p, ord)
     from generate_series(0, (public.espigolades_llistat((select f from f_tots), 1, 0)->>'total')::int / 4) p,
          lateral jsonb_array_elements(public.espigolades_llistat((select f from f_tots), 4, p * 4, 'kg_desc')->'files')
                  with ordinality t(e, ord))
  = (public.espigolades_llistat((select f from f_tots), 500, 0, 'kg_desc')->'files'),
  'pagines de 4 concatenades = llista sencera');

-- 3. Facetas.
create function pg_temp.suma_esp(p_f jsonb) returns text
language plpgsql as $$
declare
  v_fac jsonb := public.espigolades_facetes(p_f);
  v_dim text;
  v_t   bigint;
begin
  if (select count(*) from jsonb_object_keys(v_fac)) <> 6 then
    return 'no hi ha les 6 dimensions';
  end if;
  for v_dim in select jsonb_object_keys(v_fac) loop
    -- La faceta de estado cuenta también las esborrany y cancelada: su total, con TODOS los estados.
    v_t := (public.espigolades_llistat(case when v_dim = 'estat' then p_f || (select f from f_tots)
                                            else p_f - v_dim end, 1, 0)->>'total')::bigint;
    if pg_temp.suma_n(v_fac, v_dim) <> v_t then
      return format('%s: %s <> %s', v_dim, pg_temp.suma_n(v_fac, v_dim), v_t);
    end if;
  end loop;
  return null;
end;
$$;
select pg_temp.ok((select bool_and(pg_temp.suma_esp(f) is null)
                     from unnest(array['{}', '{"participants":["sense"]}', '{"projecte":[null]}',
                                       '{"estat":["cerrada","cancelada"],"comarca":["Baix Llobregat",null]}',
                                       '{"responsable":[null],"cerca":"a"}']::jsonb[]) f),
                  'per cada dimensio: suma de comptadors = total amb la resta de filtres (5 jocs)');
select pg_temp.ok(pg_temp.suma_n(public.espigolades_facetes('{}'), 'participants') = (public.espigolades_llistat('{}', 1, 0)->>'total')::bigint,
                  'paritat: total del llistat = suma de la faceta tancada participants');
select pg_temp.ok((public.espigolades_llistat('{"projecte":[null]}', 1, 0)->>'total')::int
                  = (select count(*) from public.espigolades_files('{}') s where cardinality(s.falla) = 0 and s.projecte_id is null)
                  and (public.espigolades_llistat('{"projecte":[null]}', 1, 0)->>'total')::int > 0,
                  'un null dins la llista selecciona les espigolades sense projecte');
select pg_temp.ok((select (o->>'n')::int = 0 and (o->>'seleccionat')::boolean and o->>'etiqueta' is not null
                     from jsonb_array_elements(public.espigolades_facetes(
                            jsonb_build_object('productor', jsonb_build_array(
                              (select p.id from productores p
                                where not exists (select 1 from excedentes e
                                                   where e.productor_id = p.id and e.tipus_operacio = 'espigolada')
                                limit 1))))->'productor') o
                    where (o->>'seleccionat')::boolean),
                  'una opcio marcada sense files surt amb n = 0 i la seva etiqueta');
select pg_temp.ok((select (o->>'kg')::numeric = (public.espigolades_llistat('{"participants":["amb"]}', 1, 0)->'totals'->>'kg_total')::numeric
                     from jsonb_array_elements(public.espigolades_facetes('{}')->'participants') o where o->>'valor' = 'amb'),
                  'kg de la faceta = kg_total del llistat filtrat');

-- 4. Participantes.
select pg_temp.ok(public.espigolades_llistat('{"sense_participants":true}', 500, 0) = public.espigolades_llistat('{"participants":["sense"]}', 500, 0)
                  and public.espigolades_llistat('{"sense_participants":false}', 500, 0) = public.espigolades_llistat('{"participants":["amb"]}', 500, 0),
                  'sense_participants true/false = participants [sense]/[amb]');
select pg_temp.ok(public.espigolades_llistat('{"participants":["sense","amb"]}', 500, 0) = public.espigolades_llistat('{}', 500, 0),
                  'participants [sense, amb] = sense filtre');
select pg_temp.ok((select bool_and((o->>'seleccionat')::boolean = (o->>'valor' = 'sense'))
                     from jsonb_array_elements(public.espigolades_facetes('{"sense_participants":true}')->'participants') o),
                  'sense_participants marca l''opcio sense a la faceta');

-- 5. Compatibilidad.
select pg_temp.ok(pg_temp.err('select public.espigolades_llistat(p_filtres => ''{"sense_participants":true}'', p_limit => 25, p_offset => 0)::text') = 'ok',
                  'la crida publicada {p_filtres, p_limit, p_offset} resol (defaults)');
select pg_temp.ok((select count(*) = 1 from pg_proc where proname = 'espigolades_llistat'),
                  'una sola versio de espigolades_llistat (sense PGRST203)');
select pg_temp.ok((select pg_get_function_identity_arguments('public.espigolades_llistat'::regproc))
                  = 'p_filtres jsonb, p_limit integer, p_offset integer, p_ordre text', 'firma: p_ordre al final');

-- 6. Errores, en orden.
create function pg_temp.e(p_f text, p_lim int default 25, p_off int default 0, p_ord text default null) returns text
language sql as $$
  select pg_temp.err(format('select public.espigolades_llistat(%L::jsonb, %s, %s, %L)::text', p_f, p_lim, p_off, p_ord));
$$;
select pg_temp.ok(pg_temp.e('"x"') like 'ERR 22023 filtre_invalid%', 'no es un objecte: filtre_invalid');
select pg_temp.ok(pg_temp.e('{"color":1}') like 'ERR 22023 filtre_desconegut: color%', 'clau desconeguda: filtre_desconegut');
select pg_temp.ok(pg_temp.e('{"sense_participants":"si"}') like 'ERR 22023 filtre_invalid%', 'sense_participants no boolea: filtre_invalid');
select pg_temp.ok(pg_temp.e('{"sense_participants":true,"participants":["amb"]}') like 'ERR 22023 filtre_invalid%', 'les dues claus de participants alhora: filtre_invalid');
select pg_temp.ok(pg_temp.e('{"projecte":["x"],"estat":["foo"]}') like 'ERR 22023 filtre_invalid%', 'uuid mal format (abans que estat): filtre_invalid');
select pg_temp.ok(pg_temp.e('{"desde":"2026-02-30","estat":["foo"]}') like 'ERR 22023 filtre_invalid%', 'data mal formada (abans que estat): filtre_invalid');
select pg_temp.ok(pg_temp.e('{"estat":["foo"],"participants":["x"]}') like 'ERR 22023 estat_invalid%', 'estat_invalid abans que participants_invalid');
select pg_temp.ok(pg_temp.e('{"participants":["x"],"desde":"2026-12-31","hasta":"2026-01-01"}') like 'ERR 22023 participants_invalid%', 'participants_invalid abans que rang_invertit');
select pg_temp.ok(pg_temp.e('{"participants":[null]}') like 'ERR 22023 participants_invalid%', 'participants: llista tancada sense null');
select pg_temp.ok(pg_temp.e('{"desde":"2026-12-31","hasta":"2026-01-01"}', 0) like 'ERR 22023 rang_invertit%', 'rang_invertit abans que limit_invalid');
select pg_temp.ok(pg_temp.e('{}', 501, -1) like 'ERR 22023 limit_invalid%', 'limit_invalid (max 500) abans que offset_invalid');
select pg_temp.ok(pg_temp.e('{}', 25, -1, 'foo') like 'ERR 22023 offset_invalid%', 'offset_invalid abans que ordre_invalid');
select pg_temp.ok(pg_temp.e('{}', 25, 0, 'municipi_asc') like 'ERR 22023 ordre_invalid%', 'ordre_invalid');
select pg_temp.ok(pg_temp.err('select public.espigolades_facetes(''{"color":1}'')::text') like 'ERR 22023 filtre_desconegut%', 'facetes: els mateixos errors de filtre');
select pg_temp.ok((select bool_and(pg_temp.com(u, q) like 'ERR 42501%')
                     from unnest(array[(select u_rec from ctx), (select u_prod from ctx)]) u
                    cross join unnest(array['select public.espigolades_llistat(''{"color":1}'', 0, -1, ''x'')::text',
                                            'select public.espigolades_facetes(''{"color":1}'')::text',
                                            'select public.espigolades_files(''{}'')::text',
                                            'select public.espigolades_filtres_norm(''{}'')::text']) q),
                  'externs: 42501 a les RPC (abans de validar) i a les internes');
select pg_temp.ok(pg_temp.err('select public.espigolades_files(''{}'')::text') like 'ERR 42501%',
                  'internes: 42501 tambe a l''equip');

-- 7. Auditoría.
select pg_temp.ok((select bool_and(not has_function_privilege('authenticated', f, 'EXECUTE')
                                   and not has_function_privilege('anon', f, 'EXECUTE'))
                     from unnest(array['public.espigolades_filtres_norm(jsonb)', 'public.espigolades_files(jsonb)']) f),
                  'internes sense EXECUTE');
select pg_temp.ok((select bool_and(has_function_privilege('authenticated', f, 'EXECUTE')
                                   and not has_function_privilege('anon', f, 'EXECUTE'))
                     from unnest(array['public.espigolades_llistat(jsonb,integer,integer,text)',
                                       'public.espigolades_facetes(jsonb)']) f),
                  'RPC: EXECUTE per a authenticated, mai per a anon');
select pg_temp.ok((select count(*) = 0 from public.auditoria_funcions_obertes()), 'auditoria_funcions_obertes() en 0 files');

\o
\echo 'prova-espigolades-facetes: tot ok (ROLLBACK)'
rollback;

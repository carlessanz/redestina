-- Prueba del orden por columna de «Entrades i sortides» (20270627100000_sortides_ordre.sql).
-- SOLO CONTRA EL CLON (sobre los datos que tenga; no escribe nada).
--
--   PGPASSWORD=postgres psql -h 127.0.0.1 -p 55322 -U postgres -d postgres -X \
--     -v ON_ERROR_STOP=1 -f scripts/sql/prova-sortides-ordre.sql
--
-- Casos: 1. las 18 columnas en los dos sentidos, nulos al final; 2. los seis valores heredados dan
-- lo mismo que su traducción y que antes (orden, total y totales); 3. paginar = cortar la lista
-- entera (desempate estable); 4. errores 22023 en orden y 42501 a externos antes de validar;
-- 5. auditoría.

\set QUIET on
\set ON_ERROR_STOP on
\o /dev/null
begin;
\ir prova-llistats-comu.sql

-- Con todos los estados (anuladas incluidas) para que `estat` tenga variedad.
create temp table f_tots as
select '{"estat":["pendent","programada","registrada","entregada","confirmada","conciliada","anulada"]}'::jsonb as f;

-- 1. Las 18 columnas.
select pg_temp.ok(pg_temp.prova_ordres(
  'select public.sortides_llistat((select f from f_tots), %L, 5000, 0)->''files''',
  $j$[
    ["data",           "f->>'data_sortida'", "date"],
    ["ofertant",       "public.unaccent(lower(f->>'productor_nom'))", "text"],
    ["producte",       "public.unaccent(lower(f->>'producto'))", "text"],
    ["varietat",       "public.unaccent(lower(f->>'variedad'))", "text"],
    ["familia",        "public.unaccent(lower(f->>'familia'))", "text"],
    ["receptor",       "public.unaccent(lower(f->>'entidad_nom'))", "text"],
    ["kg_sortida",     "f->>'kg_sortida'", "numeric"],
    ["kg_recollits",   "f->>'kg_recollits'", "numeric"],
    ["modalitat",      "array_position(array['donacio','venda','maquila'], f->>'modalitat')", "int"],
    ["tipus_operacio", "array_position(array['excedent','espigolada'], f->>'tipus_operacio')", "int"],
    ["estat",          "array_position(array['pendent','programada','registrada','entregada','confirmada','conciliada','anulada'], f->>'estat')", "int"],
    ["causa",          "public.unaccent(lower(coalesce(f->>'causa_nom', f->>'causa_codigo')))", "text"],
    ["subcausa",       "public.unaccent(lower(coalesce(f->>'subcausa_nom', f->>'subcausa_codigo')))", "text"],
    ["zona",           "public.unaccent(lower(f->>'zona'))", "text"],
    ["responsable",    "public.unaccent(lower(f->>'responsable_nom'))", "text"],
    ["projecte",       "public.unaccent(lower(nullif(concat_ws(' · ', f->>'projecte_codi', f->>'projecte_nom'), '')))", "text"],
    ["coste_kg",       "f->>'coste_kg'", "numeric"],
    ["valor_cost",     "f->>'valor_cost'", "numeric"]
  ]$j$::jsonb) is null, 'les 18 columnes, en els dos sentits, amb els nuls al final');

-- La lista blanca coincide con COLUMNES_TAULA (src/lib/sortidesAnalisi.ts).
select pg_temp.ok((select bool_and(pg_temp.err(format(
                     'select public.sortides_llistat(''{}'', %L, 1, 0)::text', c || '_desc')) = 'ok')
                     from unnest(array['data','ofertant','producte','varietat','familia','receptor','kg_sortida',
                                       'kg_recollits','modalitat','tipus_operacio','estat','causa','subcausa',
                                       'zona','responsable','projecte','coste_kg','valor_cost']) c),
                  'les 18 claus de COLUMNES_TAULA s''accepten');

-- 2. Heredados = su traducción.
select pg_temp.ok(public.sortides_llistat('{}', null, 5000, 0) = public.sortides_llistat('{}', 'data_desc', 5000, 0),
                  'sense ordre = data_desc');
select pg_temp.ok(public.sortides_llistat('{}', 'kg_desc', 5000, 0) = public.sortides_llistat('{}', 'kg_sortida_desc', 5000, 0),
                  'kg_desc = kg_sortida_desc');
select pg_temp.ok((select bool_and(public.sortides_llistat('{}', o, 5000, 0) = public.sortides_llistat('{}', o || '_asc', 5000, 0))
                     from unnest(array['ofertant', 'receptor', 'producte']) o),
                  'ofertant, receptor, producte = <col>_asc');
select pg_temp.ok(pg_temp.ordenat(public.sortides_llistat('{}', 'data_asc', 5000, 0)->'files',
                                  $$(f->>'data_sortida') || ' ' || (f->>'created_at')$$, 'text', 'asc'),
                  'data_asc desempata per created_at asc, com abans');
select pg_temp.ok((select count(distinct (r->>'total') || (r->'totals')::text) = 1
                     from unnest(array['data_desc', 'kg_sortida_asc', 'estat_desc', 'projecte_asc', 'valor_cost_desc']) o,
                          lateral (select public.sortides_llistat('{"modalitat":["donacio"]}', o, 1, 0) r) x),
                  'l''ordre no canvia ni el total ni els totals');

-- 3. Paginar = cortar.
select pg_temp.ok((select jsonb_agg(e order by p, ord)
                     from generate_series(0, ((public.sortides_llistat('{}', null, 1, 0)->>'total')::int / 7)) p,
                          lateral jsonb_array_elements(public.sortides_llistat('{}', 'familia_asc', 7, p * 7)->'files')
                                  with ordinality t(e, ord))
                  = (public.sortides_llistat('{}', 'familia_asc', 5000, 0)->'files'),
                  'pagines de 7 concatenades = llista sencera (desempat estable)');

-- 4. Errores.
select pg_temp.ok(pg_temp.err('select public.sortides_llistat(''{}'', ''pes'', 10, 0)::text') like 'ERR 22023 ordre_invalid: pes%', 'ordre desconegut: ordre_invalid');
select pg_temp.ok(pg_temp.err('select public.sortides_llistat(''{}'', ''data'', 10, 0)::text') like 'ERR 22023 ordre_invalid: data%', 'columna sense sentit: ordre_invalid');
select pg_temp.ok(pg_temp.err('select public.sortides_llistat(''{}'', ''falla_asc'', 10, 0)::text') like 'ERR 22023 ordre_invalid%', 'columna fora de la llista blanca: ordre_invalid');
select pg_temp.ok(pg_temp.err('select public.sortides_llistat(''{}'', ''DATA_ASC'', 10, 0)::text') like 'ERR 22023 ordre_invalid%', 'majuscules: ordre_invalid');
select pg_temp.ok(pg_temp.err('select public.sortides_llistat(''{"color":[]}'', ''pes'', 10, 0)::text') like 'ERR 22023 filtre_desconegut%', 'el filtre es valida abans que l''ordre');
select pg_temp.ok(pg_temp.err('select public.sortides_llistat(''{}'', ''pes'', 0, 0)::text') like 'ERR 22023 limit_invalid%', 'el limit es valida abans que l''ordre');
select pg_temp.ok((select bool_and(pg_temp.com(u, 'select public.sortides_llistat(''{"color":1}'', ''pes'', 0, 0)::text') like 'ERR 42501%')
                     from unnest(array[(select u_rec from ctx), (select u_prod from ctx)]) u),
                  'externs: 42501 abans de validar');
select pg_temp.ok(pg_temp.err('select public.sortides_llistat(p_filtres => ''{}'', p_ordre => ''zona_desc'', p_limit => 5, p_offset => 0)::text') = 'ok',
                  'crida per nom amb la firma de sempre');

-- 5. Auditoría.
select pg_temp.ok(not has_function_privilege('authenticated', 'public.ordre_llistat(text,text[])', 'EXECUTE')
                  and not has_function_privilege('anon', 'public.ordre_llistat(text,text[])', 'EXECUTE'),
                  'ordre_llistat: interna, sense EXECUTE');
select pg_temp.ok((select count(*) = 1 from pg_proc where proname = 'sortides_llistat'), 'una sola versio de sortides_llistat');
select pg_temp.ok((select count(*) = 0 from public.auditoria_funcions_obertes()), 'auditoria_funcions_obertes() en 0 files');

\o
\echo 'prova-sortides-ordre: tot ok (ROLLBACK)'
rollback;

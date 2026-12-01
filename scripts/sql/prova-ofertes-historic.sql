-- Prueba del Històric de ofertas por RPC (20270627100400_ofertes_historic.sql). SOLO CONTRA EL CLON
-- (sobre las ofertas cerradas y canceladas que tenga). Transacción con ROLLBACK.
--
--   PGPASSWORD=postgres psql -h 127.0.0.1 -p 55322 -U postgres -d postgres -X \
--     -v ON_ERROR_STOP=1 -f scripts/sql/prova-ofertes-historic.sql
--
-- Casos: 1. paridad con la consulta PostgREST de hoy de `OffersList` (misma fila `excedentes.*` +
-- `productores(name, empresa)`, mismo orden por cierre, kilos canalizados de `kgPerOferta`) con sus
-- filtros; 2. las 7 columnas en los dos sentidos y `recent`/`antiga`; 3. facetas (modalitat
-- multivalor) y `total_sense_filtres`; 4. errores en orden y 42501; 5. auditoría.

\set QUIET on
\set ON_ERROR_STOP on
\o /dev/null
begin;
\ir prova-llistats-comu.sql

select pg_temp.ok((public.ofertes_historic_llistat('{}', null, 1, 0)->>'total')::int >= 20,
                  'el clon te com a minim 20 ofertes a l''historic');

-- ---------------------------------------------------------------------------
-- 1. Paridad con la consulta de hoy
-- ---------------------------------------------------------------------------
-- Lo que devolvía PostgREST (`select('*, productores(name, empresa)')`) más los kilos de `kgPerOferta`,
-- con un `where` equivalente a los `.eq/.in/.or/gte/lt` de `OffersList`, por cierre desc.
create function pg_temp.vell(p_where text, p_asc boolean default false) returns jsonb
language plpgsql as $$
declare v jsonb;
begin
  execute format($q$
    select coalesce(jsonb_agg(to_jsonb(e) || jsonb_build_object(
             'productores', case when p.id is not null then jsonb_build_object('name', p.name, 'empresa', p.empresa) end,
             'kg_canalitzats', coalesce((select sum(c.kg_confirmados) from canalizaciones c
                                          where c.excedente_id = e.id and c.estado <> 'anulada'), 0),
             'zona', coalesce(nullif(e.comarca, ''), nullif(p.area_geografica, '')))
           order by case when %L then e.tancada_at end asc nulls last,
                    case when not %L then e.tancada_at end desc nulls last,
                    case when %L then e.created_at end asc,
                    case when not %L then e.created_at end desc, e.id), '[]'::jsonb)
      from excedentes e left join productores p on p.id = e.productor_id
     where e.estado in ('cerrada', 'cancelada') and (%s)$q$, p_asc, p_asc, p_asc, p_asc, p_where) into v;
  return v;
end;
$$;
create temp table casos(f jsonb, w text);
insert into casos values
  ('{}', 'true'),
  ('{"estat":["cerrada"]}', $$e.estado = 'cerrada'$$),
  ('{"estat":["cancelada"]}', $$e.estado = 'cancelada'$$),
  ('{"producte":["Carbassó"]}', $$e.producto = 'Carbassó'$$),
  (jsonb_build_object('productor', jsonb_build_array((select productor_id from excedentes where estado = 'cerrada' limit 1))),
     format('e.productor_id = %L', (select productor_id from excedentes where estado = 'cerrada' limit 1))),
  ('{"tipus_operacio":["espigolada"]}', $$e.tipus_operacio = 'espigolada'$$),
  ('{"modalitat":["maquila"]}', $$('maquila' = any(e.modalitats) or e.modalitat = 'maquila')$$),
  ('{"modalitat":["venda"]}', $$('venda' = any(e.modalitats) or e.modalitat = 'venda')$$),
  (jsonb_build_object('desde', (now() - interval '15 days')::date, 'hasta', (now() at time zone 'Europe/Madrid')::date),
     format($$e.tancada_at is not null and (e.tancada_at at time zone 'Europe/Madrid')::date between %L and %L$$,
            (now() - interval '15 days')::date, (now() at time zone 'Europe/Madrid')::date)),
  ('{"estat":["cerrada"],"modalitat":["donacio"],"tipus_operacio":["excedent"]}',
     $$e.estado = 'cerrada' and ('donacio' = any(e.modalitats) or e.modalitat = 'donacio') and e.tipus_operacio = 'excedent'$$);

select pg_temp.ok((select bool_and(public.ofertes_historic_llistat(c.f, null, 1000, 0)->'files' = pg_temp.vell(c.w))
                     from casos c),
                  'paritat amb la consulta de OffersList: 10 jocs de filtres (fila, ordre per tancament, kg canalitzats)');
select pg_temp.ok((select bool_and(jsonb_array_length(pg_temp.vell(c.w)) > 0) from casos c),
                  'cap joc de filtres de la paritat es buit (prova no trivial)');
select pg_temp.ok(public.ofertes_historic_llistat('{}', 'antiga', 1000, 0)->'files' = pg_temp.vell('true', true),
                  'antiga = tancament asc, alta asc (com el desplegable de hoy)');
select pg_temp.ok(public.ofertes_historic_llistat('{}', 'recent', 1000, 0) = public.ofertes_historic_llistat('{}', null, 1000, 0)
                  and public.ofertes_historic_llistat('{}', 'tancada_desc', 1000, 0) = public.ofertes_historic_llistat('{}', null, 1000, 0),
                  'per defecte = recent = tancada_desc');
select pg_temp.ok(
  (select jsonb_agg(e order by p, ord)
     from generate_series(0, (public.ofertes_historic_llistat('{}', null, 1, 0)->>'total')::int / 25) p,
          lateral jsonb_array_elements(public.ofertes_historic_llistat('{}', 'producte_asc', 25, p * 25)->'files')
                  with ordinality t(e, ord))
  = (public.ofertes_historic_llistat('{}', 'producte_asc', 1000, 0)->'files'),
  'pagines de 25 concatenades = llista sencera');
select pg_temp.ok((public.ofertes_historic_llistat('{"cerca":"CARBASSO"}', null, 1, 0)->>'total')::int
                  = (select count(*) from excedentes e where e.estado in ('cerrada', 'cancelada')
                       and public.unaccent(lower(concat_ws(' ', e.id_excedente, e.producto, e.variedad))) like '%carbasso%')
                  and (public.ofertes_historic_llistat('{"cerca":"CARBASSO"}', null, 1, 0)->>'total')::int > 0,
                  'cerca sense accents ni majuscules (referencia, producte, varietat)');
select pg_temp.ok((public.ofertes_historic_llistat(jsonb_build_object('cerca',
                     (select coalesce(nullif(p.empresa, ''), p.name) from excedentes e join productores p on p.id = e.productor_id
                       where e.estado = 'cerrada' limit 1)), null, 1, 0)->>'total')::int > 0,
                  'cerca tambe per ofertant');

-- ---------------------------------------------------------------------------
-- 2. Las 7 columnas
-- ---------------------------------------------------------------------------
select pg_temp.ok(pg_temp.prova_ordres(
  'select public.ofertes_historic_llistat(''{}'', %L, 1000, 0)->''files''',
  $j$[
    ["tancada",        "f->>'tancada_at'", "timestamptz"],
    ["disponibilitat", "f->>'disponible_hasta'", "date"],
    ["ofertant",       "public.unaccent(lower(coalesce(nullif(f->'productores'->>'empresa', ''), nullif(f->'productores'->>'name', ''))))", "text"],
    ["producte",       "public.unaccent(lower(nullif(concat_ws(' ', f->>'producto', f->>'variedad'), '')))", "text"],
    ["kg",             "f->>'kg_total'", "numeric"],
    ["progres",        "case when (f->>'kg_total')::numeric > 0 then (f->>'kg_canalitzats')::numeric / (f->>'kg_total')::numeric end", "numeric"],
    ["estat",          "array_position(array['esborrany','borrador','pendent_validacio','publicada','parcial','bloqueada','no_colocada','cerrada','cancelada'], f->>'estado')", "int"]
  ]$j$::jsonb) is null, 'les 7 columnes, en els dos sentits, amb els nuls al final');

-- ---------------------------------------------------------------------------
-- 3. Facetas
-- ---------------------------------------------------------------------------
create function pg_temp.suma_hist(p_f jsonb) returns text
language plpgsql as $$
declare
  v_fac jsonb := public.ofertes_historic_facetes(p_f);
  v_dim text;
  o     jsonb;
begin
  if (select count(*) from jsonb_object_keys(v_fac)) <> 6 then
    return 'no hi ha les 6 dimensions';
  end if;
  for v_dim in select k from jsonb_object_keys(v_fac) k where k <> 'modalitat' loop
    if pg_temp.suma_n(v_fac, v_dim) <> (public.ofertes_historic_llistat(p_f - v_dim, null, 1, 0)->>'total')::bigint then
      return v_dim;
    end if;
  end loop;
  -- Multivalor: cada opción cuenta lo que daría marcarla sola (con los demás filtros).
  for o in select * from jsonb_array_elements(v_fac->'modalitat') loop
    if (o->>'n')::bigint <> (public.ofertes_historic_llistat(
          (p_f - 'modalitat') || jsonb_build_object('modalitat', jsonb_build_array(o->'valor')), null, 1, 0)->>'total')::bigint then
      return 'modalitat/' || coalesce(o->>'valor', 'null');
    end if;
  end loop;
  return null;
end;
$$;
select pg_temp.ok((select bool_and(pg_temp.suma_hist(f) is null)
                     from unnest(array['{}', '{"estat":["cerrada"]}', '{"modalitat":["maquila","venda"]}',
                                       '{"tipus_operacio":["excedent"],"comarca":["Baix Llobregat",null]}',
                                       '{"producte":["Carbassó",null],"cerca":"e-"}']::jsonb[]) f),
                  'per cada dimensio: suma de comptadors = total amb la resta (modalitat: per opcio)');
select pg_temp.ok(pg_temp.suma_n(public.ofertes_historic_facetes('{}'), 'estat') = (public.ofertes_historic_llistat('{}', null, 1, 0)->>'total')::bigint,
                  'paritat: total del llistat = suma de la faceta tancada estat');
select pg_temp.ok(pg_temp.suma_n(public.ofertes_historic_facetes('{}'), 'modalitat') >= (public.ofertes_historic_llistat('{}', null, 1, 0)->>'total')::bigint,
                  'modalitat multivalor: la suma pot passar del total (una oferta compta a cada modalitat)');
select pg_temp.ok((public.ofertes_historic_llistat('{"estat":["cerrada"],"cerca":"zzz"}', null, 1, 0)->>'total_sense_filtres')::int
                  = (select count(*) from excedentes where estado in ('cerrada', 'cancelada'))
                  and (public.ofertes_historic_llistat('{"estat":["cerrada"],"cerca":"zzz"}', null, 1, 0)->>'total')::int = 0,
                  'total_sense_filtres = totes les tancades i cancel·lades, amb qualsevol filtre');
select pg_temp.ok((select (o->>'n')::int = 0 and (o->>'seleccionat')::boolean
                     from jsonb_array_elements(public.ofertes_historic_facetes('{"producte":["TEST-INEXISTENT"]}')->'producte') o
                    where o->>'valor' = 'TEST-INEXISTENT'),
                  'una opcio marcada sense files surt amb n = 0');

-- ---------------------------------------------------------------------------
-- 4. Errores, en orden
-- ---------------------------------------------------------------------------
create function pg_temp.e(p_f text, p_lim int default 25, p_off int default 0, p_ord text default null) returns text
language sql as $$
  select pg_temp.err(format('select public.ofertes_historic_llistat(%L::jsonb, %L, %s, %s)::text', p_f, p_ord, p_lim, p_off));
$$;
select pg_temp.ok(pg_temp.e('1') like 'ERR 22023 filtre_invalid%', 'no es un objecte: filtre_invalid');
select pg_temp.ok(pg_temp.e('{"ofertant":[]}') like 'ERR 22023 filtre_desconegut: ofertant%', 'clau desconeguda: filtre_desconegut');
select pg_temp.ok(pg_temp.e('{"estat":"cerrada"}') like 'ERR 22023 filtre_invalid%', 'llista amb un text: filtre_invalid');
select pg_temp.ok(pg_temp.e('{"productor":["x"],"estat":["x"]}') like 'ERR 22023 filtre_invalid%', 'uuid mal format (abans que estat): filtre_invalid');
select pg_temp.ok(pg_temp.e('{"hasta":"2026-11-31","estat":["x"]}') like 'ERR 22023 filtre_invalid%', 'data mal formada (abans que estat): filtre_invalid');
select pg_temp.ok(pg_temp.e('{"estat":["publicada"],"modalitat":["x"]}') like 'ERR 22023 estat_invalid%', 'estat fora de l''historic: estat_invalid (abans que modalitat)');
select pg_temp.ok(pg_temp.e('{"modalitat":["espigolada"],"tipus_operacio":["x"]}') like 'ERR 22023 modalitat_invalida%', 'modalitat_invalida abans que tipus_operacio_invalid');
select pg_temp.ok(pg_temp.e('{"tipus_operacio":["x"],"desde":"2026-12-31","hasta":"2026-01-01"}') like 'ERR 22023 tipus_operacio_invalid%', 'tipus_operacio_invalid abans que rang_invertit');
select pg_temp.ok(pg_temp.e('{"desde":"2026-12-31","hasta":"2026-01-01"}', 0) like 'ERR 22023 rang_invertit%', 'rang_invertit abans que limit_invalid');
select pg_temp.ok(pg_temp.e('{}', 1001, -1) like 'ERR 22023 limit_invalid%', 'limit_invalid (max 1000) abans que offset_invalid');
select pg_temp.ok(pg_temp.e('{}', 25, -1, 'x') like 'ERR 22023 offset_invalid%', 'offset_invalid abans que ordre_invalid');
select pg_temp.ok(pg_temp.e('{}', 25, 0, 'created_desc') like 'ERR 22023 ordre_invalid%', 'ordre_invalid');
select pg_temp.ok(pg_temp.e('{"modalitat":[null]}') = 'ok', 'modalitat: null = sense modalitat (admes)');
select pg_temp.ok(pg_temp.err('select public.ofertes_historic_facetes(''{"ofertant":[]}'')::text') like 'ERR 22023 filtre_desconegut%', 'facetes: els mateixos errors de filtre');
select pg_temp.ok((select bool_and(pg_temp.com(u, q) like 'ERR 42501%')
                     from unnest(array[(select u_rec from ctx), (select u_prod from ctx)]) u
                    cross join unnest(array['select public.ofertes_historic_llistat(''1'', ''x'', 0, -1)::text',
                                            'select public.ofertes_historic_facetes(''1'')::text',
                                            'select public.ofertes_historic_files(''{}'')::text',
                                            'select public.ofertes_historic_filtres_norm(''{}'')::text']) q),
                  'externs: 42501 a les RPC (abans de validar) i a les internes');
select pg_temp.ok(pg_temp.err('select public.ofertes_historic_files(''{}'')::text') like 'ERR 42501%',
                  'internes: 42501 tambe a l''equip');

-- ---------------------------------------------------------------------------
-- 5. Auditoría
-- ---------------------------------------------------------------------------
select pg_temp.ok((select bool_and(not has_function_privilege('authenticated', f, 'EXECUTE')
                                   and not has_function_privilege('anon', f, 'EXECUTE'))
                     from unnest(array['public.ofertes_historic_filtres_norm(jsonb)', 'public.ofertes_historic_files(jsonb)']) f),
                  'internes sense EXECUTE');
select pg_temp.ok((select bool_and(has_function_privilege('authenticated', f, 'EXECUTE')
                                   and not has_function_privilege('anon', f, 'EXECUTE'))
                     from unnest(array['public.ofertes_historic_llistat(jsonb,text,integer,integer)',
                                       'public.ofertes_historic_facetes(jsonb)']) f),
                  'RPC: EXECUTE per a authenticated, mai per a anon');
select pg_temp.ok((select count(*) = 0 from public.auditoria_funcions_obertes()), 'auditoria_funcions_obertes() en 0 files');

\o
\echo 'prova-ofertes-historic: tot ok (ROLLBACK)'
rollback;

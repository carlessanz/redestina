-- Prueba de «Entrades i sortides» ANALIZABLE (20270625100000_sortides_analisi.sql; fase 5 del plan
-- de diciembre de 2026, feedback 4.3-4.4). SOLO CONTRA EL CLON.
--
--   PGPASSWORD=postgres psql -h 127.0.0.1 -p 55322 -U postgres -d postgres -X \
--     -v ON_ERROR_STOP=1 -f scripts/sql/prova-sortides-analisi.sql
--
-- Todo va dentro de UNA transacción que acaba en ROLLBACK: no deja nada. Cada caso imprime
-- «ok · …»; el primero que no se cumple aborta con «FALLA · …».
--
-- Casos:
--   1. Fixture `E-991231-TST-SORT-*`: cuatro salidas (donación, anulada, venta, espigolada con
--      proyecto) y la columna `falla` de cada una para un juego de filtros conocido; un null en la
--      lista selecciona «sin valor»; `coste_kg` y `valor_cost` salen de la canalización.
--   2. Facetas «tipo tienda online» sobre TODA la base: para cada dimensión, la suma de sus
--      contadores = total con el resto de filtros; marcar una opción no cambia los contadores de
--      su propia faceta; combinación de dos dimensiones; lo marcado sin filas sale con n = 0.
--   3. Equivalencia con `entrades_sortides` / `entrades_sortides_resum` para los filtros que ya
--      existían (totales, orden de las filas y grupos).
--   4. `sortides_llistat`: orden (`data_asc`, `kg_desc`), paginación y totales; `sortides_resum`
--      por las agrupaciones nuevas (la suma de los grupos = el total).
--   5. Errores 22023 en orden, y externo → 42501 antes de validar.
--   6. Auditoría: internas sin EXECUTE, RPC solo para authenticated, `auditoria_funcions_obertes()`
--      en 0.

\set QUIET on
\set ON_ERROR_STOP on
\o /dev/null
begin;

-- ---------------------------------------------------------------------------
-- Ayudantes (temporales)
-- ---------------------------------------------------------------------------
create function pg_temp.com(p_user uuid, p_sql text) returns text
language plpgsql as $$
declare
  r text;
begin
  if p_user is not null then
    perform set_config('request.jwt.claims',
      json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
    execute 'set local role authenticated';
  else
    perform set_config('request.jwt.claims', '', true);
  end if;
  begin
    execute p_sql into r;
  exception when others then
    r := 'ERR ' || sqlstate || ' ' || sqlerrm;
  end;
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  return r;
end;
$$;

create function pg_temp.ok(p_cond boolean, p_msg text) returns void
language plpgsql as $$
begin
  if p_cond is distinct from true then
    raise exception 'FALLA · %', p_msg;
  end if;
  raise notice 'ok · %', p_msg;
end;
$$;

create function pg_temp.usuari(p_email text) returns uuid
language plpgsql as $$
declare v uuid;
begin
  select id into v from auth.users where email = p_email;
  if v is null then
    raise exception 'Falta la cuenta % (scripts/crear-usuarios-prueba.ts)', p_email;
  end if;
  return v;
end;
$$;

-- El error (sqlstate + mensaje) de una llamada del equipo, o 'ok'.
create function pg_temp.err(p_sql text) returns text
language plpgsql as $$
declare r text;
begin
  r := pg_temp.com((select u_equip from ctx), p_sql);
  return case when r like 'ERR %' then r else 'ok' end;
end;
$$;

-- Los contadores de una faceta, sin la marca de seleccionado, en orden estable.
create function pg_temp.comptadors(p_f jsonb, p_dim text) returns jsonb
language sql as $$
  select coalesce(jsonb_agg(o - 'seleccionat' order by o->>'valor' nulls first), '[]'::jsonb)
    from jsonb_array_elements(public.sortides_facetes(p_f)->p_dim) o
   where (o->>'n')::int > 0;
$$;

-- Para cada dimensión: Σ contadores = total con el resto de filtros (en `estat`, con todos los
-- estados, anuladas incluidas). Devuelve la primera dimensión que falla, o null.
create function pg_temp.suma_facetes(p_f jsonb) returns text
language plpgsql as $$
declare
  v_fac jsonb := public.sortides_facetes(p_f);
  v_dim text;
  v_n   bigint;
  v_t   bigint;
  v_kg  numeric;
  v_tkg numeric;
begin
  for v_dim in select jsonb_object_keys(v_fac) loop
    select coalesce(sum((o->>'n')::bigint), 0), coalesce(sum((o->>'kg')::numeric), 0)
      into v_n, v_kg from jsonb_array_elements(v_fac->v_dim) o;
    select (r->>'total')::bigint, (r->'totals'->>'kg_sortida')::numeric
      into v_t, v_tkg
      from public.sortides_llistat(
             -- La faceta de estado cuenta también las anuladas (para poder marcarlas): su total es
             -- el de TODOS los estados.
             case when v_dim = 'estat'
                  then p_f || '{"estat": ["pendent","programada","registrada","entregada","confirmada","conciliada","anulada"]}'
                  else p_f - v_dim end, null, 1, 0) r;
    if v_n <> v_t or v_kg <> v_tkg then
      return format('%s: Σn=%s total=%s Σkg=%s kg=%s', v_dim, v_n, v_t, v_kg, v_tkg);
    end if;
  end loop;
  if (select count(*) from jsonb_object_keys(v_fac)) <> 11 then
    return 'no hi ha les 11 dimensions';
  end if;
  return null;
end;
$$;

create temp table ctx as
select pg_temp.usuari('hola+superadmin@carlessanz.com')         as u_super,
       pg_temp.usuari('hola+equip@carlessanz.com')              as u_equip,
       pg_temp.usuari('hola+recowner-social@carlessanz.com')    as u_rec,
       pg_temp.usuari('hola+prodowner-hortaprova@carlessanz.com')          as u_prod,
       '75eb2254-32c9-472a-91f5-22e0e6a758cd'::uuid             as p_marta,   -- Ofertant de prova
       '3341114b-5b61-42cf-842e-0b94e103157b'::uuid             as e_social,  -- Entitat social receptora de prova
       '3949fbf9-06c2-4425-9e9b-7dbbfb15f019'::uuid             as e_doble,   -- Doble rol de prova (social)
       'cee74104-a3ef-4df4-8d86-c2499ce243a4'::uuid             as e_comerc,  -- Empresa receptora de prova (comercial)
       (now() at time zone 'Europe/Madrid')::date               as hoy;
grant select on ctx to authenticated;

-- ===========================================================================
-- 1. Fixture y columna `falla`
-- ===========================================================================
create function pg_temp.oferta(p_sufix text, p_producto text, p_modalitat text, p_espigolada boolean,
                               p_resp uuid)
returns uuid
language sql as $$
  insert into excedentes (id_excedente, productor_id, producto, kg_total, modalitat, modalitats, origen,
                          estado, disponible_hasta, espigolada_demanada, producte_al_camp, responsable_id)
  values ('E-991231-TST-SORT-' || p_sufix, (select p_marta from ctx), p_producto, 100, p_modalitat,
          array[p_modalitat], 'asistido', 'publicada', (now() at time zone 'Europe/Madrid')::date + 7,
          p_espigolada, p_espigolada, p_resp)
  returning id;
$$;

create temp table ofs as
select pg_temp.oferta('1', 'Carbassa', 'donacio', false, (select u_equip from ctx)) as of1,
       pg_temp.oferta('2', 'Nespra',   'venda',   false, null)                     as of2,
       pg_temp.oferta('3', 'Carbassa', 'donacio', true,  (select u_super from ctx)) as of3;
-- `excedentes_responsable` rellena el vacío; la 2 se queda SIN responsable a propósito.
update excedentes set responsable_id = null where id = (select of2 from ofs);

create temp table cs as
with s1 as (insert into canalizaciones (excedente_id, entidad_id, kg_confirmados, valorizacion, estado)
            values ((select of1 from ofs), (select e_social from ctx), 10, 'donacio', 'confirmada') returning id),
     s2 as (insert into canalizaciones (excedente_id, entidad_id, kg_confirmados, valorizacion, estado)
            values ((select of1 from ofs), (select e_doble from ctx), 20, 'donacio', 'anulada') returning id),
     s3 as (insert into canalizaciones (excedente_id, entidad_id, kg_confirmados, kg_reales, valorizacion,
                                        estado, preu_acordat_kg)
            values ((select of2 from ofs), (select e_comerc from ctx), 30, 25, 'venda', 'confirmada', 1.5) returning id),
     s4 as (insert into canalizaciones (excedente_id, entidad_id, kg_confirmados, valorizacion, estado)
            values ((select of3 from ofs), (select e_social from ctx), 40, 'donacio', 'confirmada') returning id)
select (select id from s1) as s1, (select id from s2) as s2, (select id from s3) as s3, (select id from s4) as s4;
update canalizaciones set coste_kg = 0.4 where id = (select s3 from cs);

-- Un proyecto y los datos de la espigolada (sin sesión: pasa la guarda).
create temp table pr as
select (public.desar_projecte_subvencio(null, 'TEST-SORT', 'Projecte de prova sortides')->>'id')::uuid as id;
select public.desar_dades_espigolada((select of3 from ofs), (select id from pr), null, null, null, null, null, null);

create temp table fx as
select s.* from public.sortides_files('{"cerca": "E-991231-TST-SORT", "estat": ["confirmada","programada","pendent","anulada","registrada","entregada","conciliada"]}') s
 where cardinality(s.falla) = 0;

select pg_temp.ok((select count(*) = 4 from fx), 'fixture: quatre sortides TST-SORT (amb l''anul.lada si es demana)');
select pg_temp.ok((select count(*) = 3 from public.sortides_files('{"cerca": "E-991231-TST-SORT"}') s
                    where cardinality(s.falla) = 0)
                  and (select s.falla = array['estat'] from public.sortides_files('{"cerca": "E-991231-TST-SORT"}') s
                        where s.canalizacion_id = (select s2 from cs)),
                  'falla: sense filtre d''estat, l''anul.lada falla nomes «estat»');
select pg_temp.ok((select fx.responsable_id = (select u_equip from ctx)
                          and fx.familia = (select familia from productos where nombre = 'Carbassa')
                     from fx where fx.canalizacion_id = (select s1 from cs)),
                  'S1: responsable i familia (productos)');
select pg_temp.ok((select coste_kg = 0.4 and preu_kg = 1.5 and kg_recollits = 25
                          and valor_cost = 10.00 and valor = 37.50 and modalitat = 'venda'
                          and responsable_id is null
                     from fx where canalizacion_id = (select s3 from cs)),
                  'S3 (venda): coste_kg 0,4 → valor_cost 10,00; preu acordat 1,5 → valor 37,50 (com sempre)');
-- `coste_kg` es el de la canalización, aunque el producto tenga otro `eur_kg`.
update productos set eur_kg = 99 where nombre = 'Carbassa';
select pg_temp.ok((select bool_and(fx.coste_kg is not distinct from c.coste_kg
                                   and fx.coste_kg is distinct from 99
                                   and fx.valor_cost is not distinct from round(fx.kg_recollits * c.coste_kg, 2))
                     from fx join canalizaciones c on c.id = fx.canalizacion_id),
                  'coste_kg i valor_cost surten de la canalitzacio, mai de productos.eur_kg');
select pg_temp.ok((select projecte_id = (select id from pr) and projecte_codi = 'TEST-SORT'
                          and tipus_operacio = 'espigolada' and responsable_id = (select u_super from ctx)
                     from fx where canalizacion_id = (select s4 from cs)),
                  'S4 (espigolada): projecte, tipus d''operacio i responsable');

-- Un juego de filtros conocido: ofertant = Marta, producte = Nespra, responsable = equip.
create temp table fl as
select s.canalizacion_id, s.falla
  from public.sortides_files(jsonb_build_object(
         'cerca', 'E-991231-TST-SORT', 'producte', jsonb_build_array('Nespra'),
         'responsable', jsonb_build_array((select u_equip from ctx)),
         'ofertant', jsonb_build_array((select p_marta from ctx)))) s;
select pg_temp.ok((select falla = array['producte'] from fl where canalizacion_id = (select s1 from cs)),
                  'falla S1 = {producte}');
select pg_temp.ok((select falla = array['producte', 'estat'] from fl where canalizacion_id = (select s2 from cs)),
                  'falla S2 = {producte, estat} (ordre fix de les dimensions)');
select pg_temp.ok((select falla = array['responsable'] from fl where canalizacion_id = (select s3 from cs)),
                  'falla S3 = {responsable} (sense responsable)');
select pg_temp.ok((select falla = array['producte', 'responsable'] from fl where canalizacion_id = (select s4 from cs)),
                  'falla S4 = {producte, responsable}');
select pg_temp.ok((select count(*) = 1 and bool_and(s.canalizacion_id = (select s3 from cs))
                     from public.sortides_files('{"cerca": "E-991231-TST-SORT", "responsable": [null]}') s
                    where cardinality(s.falla) = 0),
                  'un null a la llista selecciona les files sense valor (responsable)');
select pg_temp.ok((select (r->>'total')::int = 0
                     from public.sortides_llistat('{"cerca": "E-991231-TST-SORT", "desde": "2000-01-01", "hasta": "2000-12-31"}') r)
                  and (select s.falla = array['periode'] from public.sortides_files(
                         '{"cerca": "E-991231-TST-SORT", "hasta": "2000-12-31"}') s
                        where s.canalizacion_id = (select s1 from cs)),
                  'periode: fora del rang → falla {periode}');

-- ===========================================================================
-- 2. Facetas
-- ===========================================================================
select pg_temp.ok((select pg_temp.suma_facetes('{}') is null), 'facetes {}: Σ comptadors = total, per a cada dimensio');
create temp table una_zona as
select (select zona from public.sortides_base() where zona is not null group by zona order by count(*) desc limit 1) as z;
create temp table f2 as
select jsonb_build_object('zona', jsonb_build_array((select z from una_zona)),
                          'modalitat', jsonb_build_array('donacio')) as f;
select pg_temp.ok((select pg_temp.suma_facetes((select f from f2)) is null),
                  'facetes {zona, modalitat}: Σ comptadors = total amb la resta de filtres');
select pg_temp.ok((select pg_temp.suma_facetes(jsonb_build_object('cerca', 'E-991231-TST-SORT',
                     'estat', jsonb_build_array('confirmada', 'anulada'))) is null),
                  'facetes {cerca, estat[2]}: Σ comptadors = total amb la resta de filtres');
select pg_temp.ok((select pg_temp.comptadors('{}', 'zona')
                        = pg_temp.comptadors(jsonb_build_object('zona', jsonb_build_array((select z from una_zona))), 'zona')),
                  'marcar una comarca no canvia els comptadors de la faceta zona');
select pg_temp.ok((select pg_temp.comptadors('{"modalitat":["donacio"]}', 'modalitat')
                        = pg_temp.comptadors('{}', 'modalitat')),
                  'marcar una modalitat no canvia els comptadors de la faceta modalitat');
-- Combinación: el contador de «donacio» con la zona marcada = total de {zona, donacio}.
select pg_temp.ok((select (o->>'n')::bigint = (public.sortides_llistat((select f from f2), null, 1, 0)->>'total')::bigint
                     from jsonb_array_elements(public.sortides_facetes(
                            jsonb_build_object('zona', jsonb_build_array((select z from una_zona))))->'modalitat') o
                    where o->>'valor' = 'donacio'),
                  'combinacio: n(donacio | zona) = total {zona, donacio}');
select pg_temp.ok((select (public.sortides_llistat((select f from f2), null, 1, 0)->>'total')::bigint
                        = (public.entrades_sortides(p_zona => (select z from una_zona), p_modalitat => 'donacio')->>'total')::bigint),
                  'combinacio: {zona, donacio} = entrades_sortides(p_zona, p_modalitat)');
-- La faceta de una dimensión marcada NO aplica su filtro, pero sí el de las demás.
select pg_temp.ok((select (o->>'n')::int = 1 and (o->>'seleccionat')::boolean = false
                     from jsonb_array_elements(public.sortides_facetes(jsonb_build_object(
                            'cerca', 'E-991231-TST-SORT', 'producte', jsonb_build_array('Carbassa')))->'producte') o
                    where o->>'valor' = 'Nespra')
                  and (select (o->>'n')::int = 2 and (o->>'seleccionat')::boolean
                     from jsonb_array_elements(public.sortides_facetes(jsonb_build_object(
                            'cerca', 'E-991231-TST-SORT', 'producte', jsonb_build_array('Carbassa')))->'producte') o
                    where o->>'valor' = 'Carbassa'),
                  'faceta producte amb Carbassa marcada: Nespra 1 (no marcada), Carbassa 2 (marcada)');
select pg_temp.ok((select (o->>'n')::int = 1
                     from jsonb_array_elements(public.sortides_facetes('{"cerca": "E-991231-TST-SORT"}')->'estat') o
                    where o->>'valor' = 'anulada'),
                  'faceta estat: les anul.lades es compten (per poder marcar-les)');
-- Lo marcado sin filas sale con n = 0, marcado y con su etiqueta de catálogo.
select pg_temp.ok((select (o->>'n')::int = 0 and (o->>'seleccionat')::boolean and o->>'etiqueta' = 'Entitat social receptora de prova'
                     from jsonb_array_elements(public.sortides_facetes(jsonb_build_object(
                            'cerca', 'E-991231-TST-SORT', 'producte', jsonb_build_array('Nespra'),
                            'receptor', jsonb_build_array((select e_social from ctx))))->'receptor') o
                    where o->>'valor' = (select e_social from ctx)::text),
                  'una opcio marcada sense files: n 0, seleccionat, etiqueta del cataleg');
select pg_temp.ok((select (o->>'n')::int = 1 and o->>'valor' is null
                     from jsonb_array_elements(public.sortides_facetes('{"cerca": "E-991231-TST-SORT"}')->'responsable') o
                    where o->>'valor' is null),
                  'faceta responsable: l''opcio null (sense responsable) amb el seu comptador');
select pg_temp.ok((select o->>'etiqueta' = 'TEST-SORT · Projecte de prova sortides' and (o->>'n')::int = 1
                     from jsonb_array_elements(public.sortides_facetes('{"cerca": "E-991231-TST-SORT"}')->'projecte') o
                    where o->>'valor' = (select id from pr)::text),
                  'faceta projecte: etiqueta «codi · nom»');

-- ===========================================================================
-- 3. Equivalencia con las funciones de siempre
-- ===========================================================================
create temp table eq (n int, vell text, nou jsonb);
insert into eq values
 (1, '', '{}'),
 (2, 'p_productor => ''75eb2254-32c9-472a-91f5-22e0e6a758cd''', '{"ofertant": ["75eb2254-32c9-472a-91f5-22e0e6a758cd"]}'),
 (3, 'p_entidad => ''3341114b-5b61-42cf-842e-0b94e103157b'', p_estat => ''conciliada''',
     '{"receptor": ["3341114b-5b61-42cf-842e-0b94e103157b"], "estat": ["conciliada"]}'),
 (4, 'p_producto => ''Carbassa'', p_modalitat => ''donacio''', '{"producte": ["Carbassa"], "modalitat": ["donacio"]}'),
 (5, 'p_tipus_operacio => ''espigolada''', '{"tipus_operacio": ["espigolada"]}'),
 (6, 'p_estat => ''anulada''', '{"estat": ["anulada"]}'),
 (7, 'p_cerca => ''Tomaquet''', '{"cerca": "Tomaquet"}'),
 (8, 'p_desde => current_date - 10, p_hasta => current_date',
     jsonb_build_object('desde', current_date - 10, 'hasta', current_date)),
 (9, 'p_modalitat => ''venda''', '{"modalitat": ["venda"]}');
create function pg_temp.vell(p_args text, p_extra text) returns jsonb
language plpgsql as $$
declare v jsonb;
begin
  execute format('select public.entrades_sortides%s(%s)',
                 case when p_extra like 'p_per%' then '_resum' else '' end,
                 concat_ws(', ', nullif(p_args, ''), p_extra)) into v;
  return v;
end;
$$;
select pg_temp.ok((select bool_and(
                     (v->>'total') = (w->>'total')
                     and (v->>'kg_sortida')::numeric = (w->'totals'->>'kg_sortida')::numeric
                     and (v->>'kg_recollits')::numeric = (w->'totals'->>'kg_recollits')::numeric
                     and (select array_agg(f->>'canalizacion_id' order by o) from jsonb_array_elements(v->'files') with ordinality x(f, o))
                         is not distinct from
                         (select array_agg(f->>'canalizacion_id' order by o) from jsonb_array_elements(w->'files') with ordinality x(f, o)))
                     from (select pg_temp.vell(eq.vell, 'p_limit => 1000') as v,
                                  public.sortides_llistat(eq.nou, null, 1000, 0) as w from eq) z),
                  'sortides_llistat = entrades_sortides (total, kg, files i ordre) en 9 jocs de filtres');
select pg_temp.ok((select bool_and(
                     (select jsonb_agg(jsonb_build_object('c', g->'clau', 'e', g->'etiqueta', 's', g->'sortides',
                                                          'k', g->'kg_sortida', 'r', g->'kg_recollits') order by g->>'clau')
                        from jsonb_array_elements(v->'grups') g)
                     is not distinct from
                     (select jsonb_agg(jsonb_build_object('c', g->'clau', 'e', g->'etiqueta', 's', g->'sortides',
                                                          'k', g->'kg_sortida', 'r', g->'kg_recollits') order by g->>'clau')
                        from jsonb_array_elements(w->'grups') g))
                     from eq
                    cross join (values ('ofertant', 'ofertant'), ('receptor', 'entitat'), ('producte', 'producte'),
                                       ('modalitat', 'modalitat'), ('tipus_operacio', 'tipus_operacio'),
                                       ('mes', 'mes'), ('zona', 'comarca'), ('estat', 'estat')) p(vell, nou)
                    cross join lateral (select pg_temp.vell(eq.vell, 'p_per => ' || quote_literal(p.vell)) as v,
                                               public.sortides_resum(eq.nou, p.nou) as w) z),
                  'sortides_resum = entrades_sortides_resum (grups) en 9 jocs × 8 agrupacions');

-- ===========================================================================
-- 4. Orden, paginación y agrupaciones nuevas
-- ===========================================================================
select pg_temp.ok((select bool_and(a <= b) from (
                     select (f->>'data_sortida')::date a, lead((f->>'data_sortida')::date) over (order by o) b
                       from jsonb_array_elements(public.sortides_llistat('{}', 'data_asc', 1000, 0)->'files') with ordinality x(f, o)) y
                    where b is not null),
                  'ordre data_asc');
select pg_temp.ok((select bool_and(a >= b) from (
                     select (f->>'kg_sortida')::numeric a, lead((f->>'kg_sortida')::numeric) over (order by o) b
                       from jsonb_array_elements(public.sortides_llistat('{}', 'kg_desc', 1000, 0)->'files') with ordinality x(f, o)) y
                    where b is not null),
                  'ordre kg_desc');
select pg_temp.ok((select (select array_agg(f->>'canalizacion_id' order by o)
                             from jsonb_array_elements(public.sortides_llistat('{}', 'producte', 3, 2)->'files') with ordinality x(f, o))
                        = (select (array_agg(f->>'canalizacion_id' order by o))[3:5]
                             from jsonb_array_elements(public.sortides_llistat('{}', 'producte', 5, 0)->'files') with ordinality x(f, o))),
                  'paginacio: offset 2 limit 3 = files 3-5');
select pg_temp.ok((select not (f ? 'falla') and not (f ? 'ord')
                     from jsonb_array_elements(public.sortides_llistat('{}', null, 1, 0)->'files') f),
                  'les files no porten falla ni ord');
select pg_temp.ok((select (t->>'valor_cost')::numeric = (select coalesce(sum(valor_cost), 0) from fx where estat <> 'anulada')
                          and (t->>'kg')::numeric = 80 and (t->>'sortides')::int = 3 and (t->>'espigolades')::int = 1
                     from (select public.sortides_llistat('{"cerca": "E-991231-TST-SORT"}')->'totals' t) z),
                  'totals del fixture: 3 sortides, 80 kg, 1 espigolada, valor_cost');
select pg_temp.ok((select bool_and(
                     (r->'total'->>'sortides')::int = (select coalesce(sum((g->>'sortides')::int), 0) from jsonb_array_elements(r->'grups') g)
                     and (r->'total'->>'kg_sortida')::numeric = (select coalesce(sum((g->>'kg_sortida')::numeric), 0) from jsonb_array_elements(r->'grups') g)
                     and r->>'per' = p)
                     from unnest(array['mes', 'trimestre', 'any', 'modalitat', 'tipus_operacio', 'producte', 'familia',
                                       'causa', 'comarca', 'entitat', 'ofertant', 'responsable', 'projecte', 'estat']) p
                    cross join lateral (select public.sortides_resum('{}', p) as r) z),
                  'sortides_resum: Σ grups = total en les 14 agrupacions');
select pg_temp.ok((select g->>'clau' ~ '^\d{4}-T[1-4]$'
                     from jsonb_array_elements(public.sortides_resum('{}', 'trimestre')->'grups') g limit 1),
                  'trimestre: clau AAAA-Tn');
select pg_temp.ok((select (public.sortides_resum('{}', 'zona')->'grups') = (public.sortides_resum('{}', 'comarca')->'grups')
                          and (public.sortides_resum('{}', 'receptor')->'grups') = (public.sortides_resum('{}', 'entitat')->'grups')),
                  'sinonims zona = comarca i receptor = entitat');
select pg_temp.ok((select (r->'total'->>'sortides')::int = 0 and r->'grups' = '[]'::jsonb
                     from (select public.sortides_resum('{"cerca": "no-existeix-res-aixi"}', 'mes') r) z),
                  'resum sense files: total a zero i grups buits');

-- ===========================================================================
-- 5. Errores
-- ===========================================================================
select pg_temp.ok(pg_temp.err('select public.sortides_llistat(''[]'')::text') like 'ERR 22023 filtre_invalid%', 'filtres que no son un objecte → filtre_invalid');
select pg_temp.ok(pg_temp.err('select public.sortides_llistat(''{"color": ["verd"]}'')::text') like 'ERR 22023 filtre_desconegut: color%', 'clau desconeguda → filtre_desconegut');
select pg_temp.ok(pg_temp.err('select public.sortides_llistat(''{"zona": "Osona"}'')::text') like 'ERR 22023 filtre_invalid%', 'zona que no es llista → filtre_invalid');
select pg_temp.ok(pg_temp.err('select public.sortides_llistat(''{"producte": [3]}'')::text') like 'ERR 22023 filtre_invalid%', 'element que no es text → filtre_invalid');
select pg_temp.ok(pg_temp.err('select public.sortides_llistat(''{"ofertant": ["no-uuid"]}'')::text') like 'ERR 22023 filtre_invalid%', 'uuid mal format → filtre_invalid');
select pg_temp.ok(pg_temp.err('select public.sortides_llistat(''{"desde": "ahir"}'')::text') like 'ERR 22023 filtre_invalid%', 'data mal format → filtre_invalid');
select pg_temp.ok(pg_temp.err('select public.sortides_llistat(''{"cerca": ["x"]}'')::text') like 'ERR 22023 filtre_invalid%', 'cerca que no es text → filtre_invalid');
select pg_temp.ok(pg_temp.err('select public.sortides_llistat(''{"modalitat": ["espigolada"]}'')::text') like 'ERR 22023 modalitat_invalida%', 'modalitat espigolada (no es REAL) → modalitat_invalida');
select pg_temp.ok(pg_temp.err('select public.sortides_llistat(''{"tipus_operacio": ["x"]}'')::text') like 'ERR 22023 tipus_operacio_invalid%', 'tipus desconegut → tipus_operacio_invalid');
select pg_temp.ok(pg_temp.err('select public.sortides_llistat(''{"estat": [null]}'')::text') like 'ERR 22023 estat_invalid%', 'estat null → estat_invalid');
select pg_temp.ok(pg_temp.err('select public.sortides_llistat(''{"desde": "2026-12-01", "hasta": "2026-11-01"}'')::text') like 'ERR 22023 rang_invertit%', 'rang invertit → rang_invertit');
select pg_temp.ok(pg_temp.err('select public.sortides_llistat(''{}'', null, 0)::text') like 'ERR 22023 limit_invalid%', 'limit 0 → limit_invalid');
select pg_temp.ok(pg_temp.err('select public.sortides_llistat(''{}'', null, 5001)::text') like 'ERR 22023 limit_invalid%', 'limit 5001 → limit_invalid');
select pg_temp.ok(pg_temp.err('select public.sortides_llistat(''{}'', null, 10, -1)::text') like 'ERR 22023 offset_invalid%', 'offset -1 → offset_invalid');
select pg_temp.ok(pg_temp.err('select public.sortides_llistat(''{}'', ''pes'')::text') like 'ERR 22023 ordre_invalid%', 'ordre desconegut → ordre_invalid');
select pg_temp.ok(pg_temp.err('select public.sortides_llistat(''{"color": 1}'', ''pes'', 0)::text') like 'ERR 22023 filtre_desconegut%', 'ordre dels errors: el filtre abans que limit i ordre');
select pg_temp.ok(pg_temp.err('select public.sortides_resum(''{}'', ''setmana'')::text') like 'ERR 22023 per_invalid%', 'agrupacio desconeguda → per_invalid');
select pg_temp.ok(pg_temp.err('select public.sortides_resum(''{}'', null)::text') like 'ERR 22023 per_invalid%', 'agrupacio null → per_invalid');
select pg_temp.ok(pg_temp.err('select public.sortides_facetes(''{"color": 1}'')::text') like 'ERR 22023 filtre_desconegut%', 'facetes: filtre desconegut');
select pg_temp.ok(pg_temp.err('select public.sortides_llistat(''{"zona": [], "cerca": "  ", "desde": null}'')::text') = 'ok', 'llista buida, cerca en blanc i null = sense filtre');
-- Las de siempre conservan sus códigos.
select pg_temp.ok(pg_temp.err('select public.entrades_sortides(p_desde => ''2026-12-01'', p_hasta => ''2026-11-01'')::text') like 'ERR 22023 periode_invalid%', 'entrades_sortides: periode_invalid com sempre');
select pg_temp.ok(pg_temp.err('select public.entrades_sortides(p_modalitat => ''x'')::text') like 'ERR 22023 modalitat_invalida%', 'entrades_sortides: modalitat_invalida com sempre');
select pg_temp.ok(pg_temp.err('select public.entrades_sortides(p_estat => ''x'')::text') like 'ERR 22023 estat_invalid%', 'entrades_sortides: estat_invalid com sempre');
select pg_temp.ok(pg_temp.err('select public.entrades_sortides_resum(p_per => ''x'')::text') like 'ERR 22023 agrupacio_invalida%', 'entrades_sortides_resum: agrupacio_invalida com sempre');
-- Externos: 42501 antes de validar.
select pg_temp.ok((select bool_and(pg_temp.com(u, q) like 'ERR 42501%')
                     from unnest(array[(select u_rec from ctx), (select u_prod from ctx)]) u
                    cross join unnest(array['select public.sortides_llistat(''{"color": 1}'')::text',
                                            'select public.sortides_resum(''{}'', ''setmana'')::text',
                                            'select public.sortides_facetes(''{"color": 1}'')::text',
                                            'select public.sortides_files(''{}'')::text',
                                            'select public.sortides_filtres_norm(''{}'')::text']) q),
                  'externs (receptor i ofertant): 42501 a les tres RPC (abans de validar) i a les internes');
select pg_temp.ok(pg_temp.com((select u_super from ctx), 'select public.sortides_facetes(''{}'')::text') not like 'ERR%',
                  'el Superadmin tambe hi te acces');

-- ===========================================================================
-- 6. Auditoría
-- ===========================================================================
select pg_temp.ok((select bool_and(not has_function_privilege('authenticated', f, 'EXECUTE')
                                   and not has_function_privilege('anon', f, 'EXECUTE'))
                     from unnest(array[
                       'public.sortides_filtres_norm(jsonb)',
                       'public.sortides_files(jsonb)',
                       'public.sortides_base(date,date,uuid,uuid,text,text,text,text,text,text)']) f),
                  'internes sense EXECUTE per a authenticated/anon');
select pg_temp.ok((select bool_and(has_function_privilege('authenticated', f, 'EXECUTE')
                                   and not has_function_privilege('anon', f, 'EXECUTE'))
                     from unnest(array[
                       'public.sortides_llistat(jsonb,text,integer,integer)',
                       'public.sortides_resum(jsonb,text)',
                       'public.sortides_facetes(jsonb)']) f),
                  'RPC: EXECUTE per a authenticated, mai per a anon');
select pg_temp.ok((select count(*) = 1 from pg_proc where proname = 'sortides_llistat')
                  and (select count(*) = 1 from pg_proc where proname = 'sortides_resum')
                  and (select count(*) = 1 from pg_proc where proname = 'sortides_facetes'),
                  'una sola versio de cada RPC');
select pg_temp.ok((select count(*) = 0 from public.auditoria_funcions_obertes()),
                  'auditoria_funcions_obertes() en 0 files');

\o
\echo 'prova-sortides-analisi: tot ok (ROLLBACK)'
rollback;

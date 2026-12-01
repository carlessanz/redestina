-- Prueba de la trazabilidad de envases retornables (20270623100000_envasos_retorn.sql; fase 3 del
-- plan de diciembre de 2026). SOLO CONTRA EL CLON.
--
--   PGPASSWORD=postgres psql -h 127.0.0.1 -p 55322 -U postgres -d postgres -X \
--     -v ON_ERROR_STOP=1 -f scripts/sql/prova-envasos.sql
--
-- Todo va dentro de UNA transacción que acaba en ROLLBACK: no deja nada. Cada caso imprime
-- «ok · …»; el primero que no se cumple aborta con «FALLA · …».
--
-- Casos:
--   1. Propietario: donación con retorno → ofertant; espigolada con retorno → fundacio; sin retorno
--      → null; quitar el retorno lo borra; cambiar el tipo de operación lo vuelve a sugerir;
--      `fixar_propietari_envasos` (equipo) lo fija; sus errores (`propietari_invalid`,
--      `sense_retorn`, `oferta_inexistent`).
--   2. Asignar con «Caixes»: `caixes_entregades` y `num_cajas` del ENT y del REC en borrador.
--   3. Registrar la recogida con envases y fecha prevista: la entidad (`registrar_recollida`) y el
--      equipo (`registrar_recollida_assistida`, que emite: el ENT y el REC salen con esas cajas);
--      `fixar_envasos_canalitzacio` (`retorn_previst_anterior`, `envasos_menys_que_retornats`); y
--      `registrar_recollida_multiple` con las claves de envases por línea.
--   4. Retornos: parcial → parcial; exceso → `excedeix_pendents`; total → retornat; anular →
--      vuelve; y los demás códigos 22023.
--   5. Externos: UPDATE directo de `caixes_retornades` (0 filas), sin lectura ni escritura de
--      `envasos_retorns`, y 42501 en las RPC; el equipo, UPDATE directo → 42501 `envasos_protegits`.
--   6. `envasos_seguiment`: filtra, totaliza, pagina y rechaza filtros desconocidos.
--   7. `registrar_operacio_realitzada` con retorno: propietario sugerido y cajas del destinatario.
--   8. `registrar_confirmacion`: un movimiento con la diferencia, no una sobrescritura.
--   9. Vaciado (inventario en seco) y `borrar_ficha_completa` sin huérfanos.
--  10. Auditoría: internas sin EXECUTE, una sola versión de cada RPC, `auditoria_funcions_obertes()` en 0.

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

-- Una oferta de prueba publicada (TEST), donación de Carbassa, con o sin retorno.
create function pg_temp.oferta(p_sufix text, p_prod uuid, p_retorn text, p_espigolada boolean default false)
returns uuid
language sql as $$
  insert into excedentes (id_excedente, productor_id, producto, kg_total, modalitat, modalitats, origen,
                          estado, disponible_hasta, retorn_envasos, espigolada_demanada, producte_al_camp)
  values ('E-991231-TST-ENV-' || p_sufix, p_prod, 'Carbassa', 100, 'donacio', array['donacio'],
          'asistido', 'publicada', (now() at time zone 'Europe/Madrid')::date + 7, p_retorn,
          p_espigolada, p_espigolada)
  returning id;
$$;

create temp table ctx as
select pg_temp.usuari('hola+superadmin@carlessanz.com')         as u_super,
       pg_temp.usuari('hola+equip@carlessanz.com')              as u_equip,
       pg_temp.usuari('hola+recowner-social@carlessanz.com')    as u_rec,
       '75eb2254-32c9-472a-91f5-22e0e6a758cd'::uuid             as p_marta,   -- Ofertant de prova (con convenio)
       '3341114b-5b61-42cf-842e-0b94e103157b'::uuid             as e_social,  -- Entitat social receptora de prova (de u_rec)
       '3949fbf9-06c2-4425-9e9b-7dbbfb15f019'::uuid             as e_doble,   -- Doble rol de prova (social)
       (now() at time zone 'Europe/Madrid')::date               as hoy;
grant select on ctx to authenticated;

create temp table ofs as
select pg_temp.oferta('1', (select p_marta from ctx), 'Sí')        as of1,   -- donación con retorno
       pg_temp.oferta('2', (select p_marta from ctx), 'Sí', true)  as of2,   -- espigolada con retorno
       pg_temp.oferta('3', (select p_marta from ctx), 'No')        as of3,   -- sin retorno
       pg_temp.oferta('4', (select p_marta from ctx), 'Sí')        as of4,   -- recogida del equipo
       pg_temp.oferta('5', (select p_marta from ctx), 'Sí')        as of5,   -- confirmación antigua
       pg_temp.oferta('6', (select p_marta from ctx), 'Sí')        as of6;   -- futura / borrado
grant select on ofs to authenticated;

-- ===========================================================================
-- 1. Propietario de los envases
-- ===========================================================================
select pg_temp.ok((select envasos_propietari = 'ofertant' from excedentes where id = (select of1 from ofs)),
                  'propietari: donacio amb retorn → ofertant');
select pg_temp.ok((select envasos_propietari = 'fundacio' from excedentes where id = (select of2 from ofs)),
                  'propietari: espigolada amb retorn → fundacio');
select pg_temp.ok((select envasos_propietari is null from excedentes where id = (select of3 from ofs)),
                  'propietari: sense retorn → null');
-- Cambiar el tipo de operación sin fijar el propietario: se vuelve a sugerir.
update excedentes set espigolada_demanada = true, producte_al_camp = true where id = (select of6 from ofs);
select pg_temp.ok((select envasos_propietari = 'fundacio' from excedentes where id = (select of6 from ofs)),
                  'propietari: passar a espigolada el torna a suggerir (fundacio)');
update excedentes set espigolada_demanada = false where id = (select of6 from ofs);
select pg_temp.ok((select envasos_propietari = 'ofertant' from excedentes where id = (select of6 from ofs)),
                  'propietari: tornar a donacio el torna a suggerir (ofertant)');
-- El equipo lo fija.
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.fixar_propietari_envasos(%L, ''fundacio'')::text', (select of1 from ofs)))
                   not like 'ERR%'),
                  'fixar_propietari_envasos (equip): entra');
select pg_temp.ok((select envasos_propietari = 'fundacio' from excedentes where id = (select of1 from ofs)),
                  'fixar_propietari_envasos: la donacio queda amb envasos de la fundacio');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.fixar_propietari_envasos(%L, ''ofertant'')::text', (select of1 from ofs)))
                   not like 'ERR%'),
                  'fixar_propietari_envasos (equip): torna a ofertant');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.fixar_propietari_envasos(%L, ''veí'')::text', (select of1 from ofs)))
                   like 'ERR 22023 propietari_invalid%'),
                  'fixar_propietari_envasos: valor desconegut → 22023 propietari_invalid');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.fixar_propietari_envasos(%L, ''ofertant'')::text', (select of3 from ofs)))
                   like 'ERR 22023 sense_retorn%'),
                  'fixar_propietari_envasos: oferta sense retorn → 22023 sense_retorn');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         'select public.fixar_propietari_envasos(''00000000-0000-0000-0000-000000000000'', ''ofertant'')::text')
                   like 'ERR 22023 oferta_inexistent%'),
                  'fixar_propietari_envasos: uuid inventat → 22023 oferta_inexistent');
select pg_temp.ok((select pg_temp.com((select u_rec from ctx),
         'select public.fixar_propietari_envasos(''00000000-0000-0000-0000-000000000000'', ''ofertant'')::text')
                   like 'ERR 42501%'),
                  'fixar_propietari_envasos: un extern → 42501 (abans que l''existencia)');

-- ===========================================================================
-- 2. Asignar con «Caixes»
-- ===========================================================================
create temp table c1 as
select pg_temp.com((select u_equip from ctx),
         format('select (public.assignar_directe(%L, %L, 10, ''donacio'', null, 7)).id::text',
                (select of1 from ofs), (select e_social from ctx))) as t;
select pg_temp.ok((select t not like 'ERR%' from c1), 'assignar amb 7 caixes: entra (' || (select left(t, 160) from c1) || ')');
select pg_temp.ok((select caixes_entregades = 7 from canalizaciones where id = (select t::uuid from c1)),
                  'assignar: caixes_entregades = 7');
select pg_temp.ok((select count(*) = 2 and bool_and(l.num_cajas = 7)
                     from albaranes a join albaran_lineas l on l.albaran_id = a.id
                    where a.canalizacion_id = (select t::uuid from c1) and a.tipo in ('ENT', 'REC')),
                  'assignar: ENT i REC en esborrany amb num_cajas = 7');

-- ===========================================================================
-- 3. Registrar la recogida con envases
-- ===========================================================================
-- La entidad, con 8 envases, retorno previsto en 10 días y observaciones.
select pg_temp.ok((select pg_temp.com((select u_rec from ctx),
         format('select public.registrar_recollida(p_canalizacion => %L, p_resultat => ''coincideix'', '
                'p_envasos => 8, p_envasos_retorn_previst => %L, p_envasos_observacions => ''Caixes verdes'')::text',
                (select t from c1), (select hoy + 10 from ctx))) not like 'ERR%'),
                  'registrar_recollida (entitat) amb envasos: entra');
select pg_temp.ok((select caixes_entregades = 8 and envasos_retorn_previst = (select hoy + 10 from ctx)
                          and envasos_observacions = 'Caixes verdes'
                     from canalizaciones where id = (select t::uuid from c1)),
                  'registrar_recollida: envasos, retorn previst i observacions desats');
select pg_temp.ok((select bool_and(l.num_cajas = 8)
                     from albaranes a join albaran_lineas l on l.albaran_id = a.id
                    where a.canalizacion_id = (select t::uuid from c1) and a.tipo in ('ENT', 'REC')
                      and a.estado = 'borrador'),
                  'registrar_recollida: el num_cajas dels albarans en esborrany passa a 8');

-- El equipo registra y valida (emite) con 6 envases.
create temp table c4 as
select pg_temp.com((select u_equip from ctx),
         format('select (public.assignar_directe(%L, %L, 12, ''donacio'', null, 5)).id::text',
                (select of4 from ofs), (select e_doble from ctx))) as t;
select pg_temp.ok((select t not like 'ERR%' from c4), 'assignar (oferta 4) amb 5 caixes: entra');
create temp table v4 as
select pg_temp.com((select u_equip from ctx),
         format('select public.registrar_recollida_assistida(p_canalizacion => %L, p_resultat => ''coincideix'', '
                'p_envasos => 6, p_envasos_retorn_previst => %L)::text',
                (select t from c4), (select hoy + 5 from ctx))) as t;
select pg_temp.ok((select t not like 'ERR%' from v4),
                  'registrar_recollida_assistida (equip) amb envasos: entra (' || (select left(t, 160) from v4) || ')');
select pg_temp.ok((select caixes_entregades = 6 and estado = 'conciliada'
                     from canalizaciones where id = (select t::uuid from c4)),
                  'assistida: 6 envasos i canalitzacio conciliada');
select pg_temp.ok((select count(*) = 2 and bool_and(l.num_cajas = 6) and bool_and(a.estado <> 'borrador')
                     from albaranes a join albaran_lineas l on l.albaran_id = a.id
                    where a.canalizacion_id = (select t::uuid from c4) and a.tipo in ('ENT', 'REC')),
                  'assistida: ENT i REC emesos amb num_cajas = 6');
-- Corregir después: fecha prevista anterior a la recogida.
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.fixar_envasos_canalitzacio(%L, null, %L)::text',
                (select t from c4), (select hoy - 30 from ctx))) like 'ERR 22023 retorn_previst_anterior%'),
                  'fixar_envasos_canalitzacio: retorn previst anterior a la recollida → 22023');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.fixar_envasos_canalitzacio(%L, -1)::text', (select t from c4)))
                   like 'ERR 22023 envasos_invalids%'),
                  'fixar_envasos_canalitzacio: envasos negatius → 22023 envasos_invalids');

-- Multiproducto (nivel 1): `registrar_recollida_multiple` lee los envases de cada línea.
create temp table d3 as
select public.crear_disponibilitat(
         (select p_marta from ctx),
         jsonb_build_array(
           jsonb_build_object('id_excedente', 'E-' || to_char((select hoy from ctx), 'YYMMDD') || '-ENV-CEB-9101',
                              'producto', 'Ceba', 'kg_total', 40, 'modalitat', 'donacio', 'modalitats', jsonb_build_array('donacio'),
                              'disponible_hasta', (select hoy + 10 from ctx), 'texto_oferta', 'Prova envasos Ceba',
                              'origen', 'asistido', 'retorn_envasos', 'Sí'),
           jsonb_build_object('id_excedente', 'E-' || to_char((select hoy from ctx), 'YYMMDD') || '-ENV-POM-9102',
                              'producto', 'Poma', 'kg_total', 30, 'modalitat', 'donacio', 'modalitats', jsonb_build_array('donacio'),
                              'disponible_hasta', (select hoy + 10 from ctx), 'texto_oferta', 'Prova envasos Poma',
                              'origen', 'asistido', 'retorn_envasos', 'Sí')),
         null, (select u_equip from ctx)) as j;
create temp table g3 as
select (j->>'disponibilitat_id')::uuid as disp, (j->'ofertes'->0->>'id')::uuid as ex_ceb,
       (j->'ofertes'->1->>'id')::uuid as ex_pom from d3;
create temp table am as
select pg_temp.com((select u_equip from ctx), format(
         'select public.assignar_directe_multiple(%L, %L, %L::jsonb)::text', (select disp from g3), (select e_doble from ctx),
         jsonb_build_array(jsonb_build_object('excedente_id', (select ex_ceb from g3), 'kg', 20, 'caixes', 2),
                           jsonb_build_object('excedente_id', (select ex_pom from g3), 'kg', 10)))) as t;
select pg_temp.ok((select t not like 'ERR%' from am), 'multiproducte: assignacio directa de dues linies (' || (select left(t, 160) from am) || ')');
create temp table cm as
select (t::jsonb->>'sollicitud_id')::uuid as sol,
       (select id from canalizaciones where excedente_id = (select ex_ceb from g3)) as c_ceb,
       (select id from canalizaciones where excedente_id = (select ex_pom from g3)) as c_pom
  from am;
select pg_temp.ok((select caixes_entregades = 2 from canalizaciones where id = (select c_ceb from cm)),
                  'multiproducte: les caixes de la linia arriben a caixes_entregades');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx), format(
         'select public.registrar_recollida_multiple(%L, %L::jsonb)::text', (select sol from cm),
         jsonb_build_array(jsonb_build_object('canalizacion_id', (select c_ceb from cm), 'resultat', 'coincideix', 'envasos', 'dos'),
                           jsonb_build_object('canalizacion_id', (select c_pom from cm), 'resultat', 'coincideix'))))
                   like 'ERR 22023 envasos_invalids%'),
                  'multiproducte: envasos no numerics → 22023 envasos_invalids');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx), format(
         'select public.registrar_recollida_multiple(%L, %L::jsonb)::text', (select sol from cm),
         jsonb_build_array(jsonb_build_object('canalizacion_id', (select c_ceb from cm), 'resultat', 'coincideix',
                                              'envasos', 3, 'envasos_retorn_previst', (select hoy + 7 from ctx),
                                              'envasos_observacions', 'Caixes negres'),
                           jsonb_build_object('canalizacion_id', (select c_pom from cm), 'resultat', 'coincideix'))))
                   not like 'ERR%'),
                  'multiproducte: recollida de l''equip amb envasos per linia: entra');
select pg_temp.ok((select caixes_entregades = 3 and envasos_retorn_previst = (select hoy + 7 from ctx)
                          and envasos_observacions = 'Caixes negres' and estado = 'conciliada'
                     from canalizaciones where id = (select c_ceb from cm)),
                  'multiproducte: la ceba amb 3 envasos, retorn previst i observacions; conciliada');
select pg_temp.ok((select bool_and(l.num_cajas = 3)
                     from albaranes a join albaran_lineas l on l.albaran_id = a.id
                    where a.canalizacion_id = (select c_ceb from cm) and a.tipo in ('ENT', 'REC')),
                  'multiproducte: ENT i REC de la ceba emesos amb num_cajas = 3');
select pg_temp.ok((select caixes_entregades is null from canalizaciones where id = (select c_pom from cm)),
                  'multiproducte: la poma, sense envasos (cap clau)');

-- ===========================================================================
-- 4. Retornos
-- ===========================================================================
create temp table r1 as
select pg_temp.com((select u_equip from ctx),
         format('select public.registrar_retorn_envasos(%L, 3, %L, ''Primer retorn'')::text',
                (select t from c1), (select hoy from ctx))) as t;
select pg_temp.ok((select t not like 'ERR%' from r1), 'retorn de 3: entra (' || (select left(t, 160) from r1) || ')');
select pg_temp.ok((select (t::jsonb->>'estat') = 'parcial' and (t::jsonb->>'pendents')::int = 5 from r1),
                  'retorn de 3 de 8: parcial, 5 pendents');
select pg_temp.ok((select caixes_retornades = 3 from canalizaciones where id = (select t::uuid from c1)),
                  'retorn de 3: caixes_retornades = 3 (pel trigger)');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.registrar_retorn_envasos(%L, 6, %L)::text', (select t from c1), (select hoy from ctx)))
                   like 'ERR 22023 excedeix_pendents%'),
                  'retorn de 6 amb 5 pendents → 22023 excedeix_pendents');
create temp table r2 as
select pg_temp.com((select u_equip from ctx),
         format('select public.registrar_retorn_envasos(%L, 5, %L)::text', (select t from c1), (select hoy from ctx))) as t;
select pg_temp.ok((select (t::jsonb->>'estat') = 'retornat' and (t::jsonb->>'pendents')::int = 0 from r2),
                  'retorn de 5 mes: retornat, 0 pendents');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.fixar_envasos_canalitzacio(%L, 7)::text', (select t from c1)))
                   like 'ERR 22023 envasos_menys_que_retornats%'),
                  'fixar_envasos_canalitzacio per sota del retornat → 22023 envasos_menys_que_retornats');
-- Anular el primero: vuelve a parcial (5 de 8).
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.anular_retorn_envasos(%L, '''')::text', (select t::jsonb->>'retorn_id' from r1)))
                   like 'ERR 22023 cal_motiu%'),
                  'anular sense motiu → 22023 cal_motiu');
create temp table a1 as
select pg_temp.com((select u_equip from ctx),
         format('select public.anular_retorn_envasos(%L, ''Comptat dues vegades'')::text',
                (select t::jsonb->>'retorn_id' from r1))) as t;
select pg_temp.ok((select (t::jsonb->>'estat') = 'parcial' and (t::jsonb->>'retornats')::int = 5 from a1),
                  'anular el primer retorn: torna a parcial (5 de 8)');
select pg_temp.ok((select caixes_retornades = 5 from canalizaciones where id = (select t::uuid from c1)),
                  'anular: caixes_retornades = 5 (pel trigger)');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.anular_retorn_envasos(%L, ''Un altre cop'')::text', (select t::jsonb->>'retorn_id' from r1)))
                   like 'ERR 22023 ja_anulat%'),
                  'anular dues vegades → 22023 ja_anulat');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         'select public.anular_retorn_envasos(''00000000-0000-0000-0000-000000000000'', ''x'')::text')
                   like 'ERR 22023 retorn_inexistent%'),
                  'anular un retorn inventat → 22023 retorn_inexistent');
-- Los demás códigos.
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.registrar_retorn_envasos(%L, 0, %L)::text', (select t from c1), (select hoy from ctx)))
                   like 'ERR 22023 quantitat_invalida%'),
                  'retorn de 0 → 22023 quantitat_invalida');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.registrar_retorn_envasos(%L, 1, %L)::text', (select t from c1), (select hoy + 1 from ctx)))
                   like 'ERR 22023 data_futura%'),
                  'retorn dema → 22023 data_futura');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.registrar_retorn_envasos(%L, 1, %L)::text', (select t from c1), (select hoy - 3 from ctx)))
                   like 'ERR 22023 data_anterior_recollida%'),
                  'retorn anterior a la recollida → 22023 data_anterior_recollida');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.registrar_retorn_envasos(%L, 1, %L, %L)::text', (select t from c1), (select hoy from ctx),
                repeat('x', 401))) like 'ERR 22023 nota_llarga%'),
                  'nota de mes de 400 → 22023 nota_llarga');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.registrar_retorn_envasos(''00000000-0000-0000-0000-000000000000'', 1, %L)::text', (select hoy from ctx)))
                   like 'ERR 22023 canalitzacio_inexistent%'),
                  'canalitzacio inventada → 22023 canalitzacio_inexistent');
-- Sin retorno, sin envases y anulada.
create temp table c3 as
select pg_temp.com((select u_equip from ctx),
         format('select (public.assignar_directe(%L, %L, 10, ''donacio'', null, 4)).id::text',
                (select of3 from ofs), (select e_doble from ctx))) as t;
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.registrar_retorn_envasos(%L, 1, %L)::text', (select t from c3), (select hoy from ctx)))
                   like 'ERR 22023 sense_retorn%'),
                  'oferta sense retorn → 22023 sense_retorn');
create temp table c6 as
select pg_temp.com((select u_equip from ctx),
         format('select (public.assignar_directe(%L, %L, 10, ''donacio'', %L::timestamptz)).id::text',
                (select of6 from ofs), (select e_doble from ctx), now() + interval '3 days')) as t;
select pg_temp.ok((select t not like 'ERR%' from c6), 'assignar (oferta 6) sense caixes i data futura: entra');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.registrar_retorn_envasos(%L, 1, %L)::text', (select t from c6), (select hoy from ctx)))
                   like 'ERR 22023 sense_envasos%'),
                  'entrega sense envasos → 22023 sense_envasos');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select (public.anular_assignacio(%L, ''prova envasos'')).id::text', (select t from c3)))
                   not like 'ERR%'),
                  'anular l''assignacio de l''oferta 3');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.registrar_retorn_envasos(%L, 1, %L)::text', (select t from c3), (select hoy from ctx)))
                   like 'ERR 22023 canalitzacio_anulada%'),
                  'canalitzacio anul.lada → 22023 canalitzacio_anulada');

-- ===========================================================================
-- 5. Externos y escritura directa
-- ===========================================================================
select pg_temp.ok((select pg_temp.com((select u_rec from ctx),
         format('with u as (update public.canalizaciones set caixes_retornades = 99 where id = %L returning 1) '
                'select count(*)::text from u', (select t from c1))) = '0'),
                  'extern: UPDATE directe de caixes_retornades a la seva canalitzacio → 0 files (RLS)');
select pg_temp.ok((select caixes_retornades = 5 from canalizaciones where id = (select t::uuid from c1)),
                  'extern: caixes_retornades no ha canviat');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('update public.canalizaciones set caixes_retornades = 99 where id = %L', (select t from c1)))
                   like 'ERR 42501 envasos_protegits%'),
                  'equip: UPDATE directe de caixes_retornades → 42501 envasos_protegits');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('update public.canalizaciones set envasos_retorn_previst = %L where id = %L',
                (select hoy + 40 from ctx), (select t from c1))) like 'ERR 42501 envasos_protegits%'),
                  'equip: UPDATE directe de envasos_retorn_previst → 42501 envasos_protegits');
select pg_temp.ok((select pg_temp.com((select u_rec from ctx),
         'select count(*)::text from public.envasos_retorns') = '0'),
                  'extern: no veu cap retorn d''envasos (0 files)');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select count(*)::text from public.envasos_retorns where canalizacion_id = %L', (select t from c1))) = '2'),
                  'equip: veu els 2 moviments (un anul.lat)');
select pg_temp.ok((select pg_temp.com((select u_rec from ctx),
         format('insert into public.envasos_retorns (canalizacion_id, quantitat, data) values (%L, 1, %L)',
                (select t from c1), (select hoy from ctx))) like 'ERR 42501%'),
                  'extern: INSERT directe a envasos_retorns → 42501');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('insert into public.envasos_retorns (canalizacion_id, quantitat, data) values (%L, 1, %L)',
                (select t from c1), (select hoy from ctx))) like 'ERR 42501%'),
                  'equip: INSERT directe a envasos_retorns → 42501 (nomes per RPC)');
select pg_temp.ok((select pg_temp.com((select u_rec from ctx),
         format('select public.registrar_retorn_envasos(%L, 1, %L)::text', (select t from c1), (select hoy from ctx)))
                   like 'ERR 42501%'),
                  'extern: registrar_retorn_envasos → 42501');
select pg_temp.ok((select pg_temp.com((select u_rec from ctx),
         format('select public.anular_retorn_envasos(%L, ''x'')::text', (select t::jsonb->>'retorn_id' from r2)))
                   like 'ERR 42501%'),
                  'extern: anular_retorn_envasos → 42501');
select pg_temp.ok((select pg_temp.com((select u_rec from ctx), 'select public.envasos_seguiment()::text') like 'ERR 42501%'),
                  'extern: envasos_seguiment → 42501');
select pg_temp.ok((select pg_temp.com((select u_rec from ctx),
         format('select public.fixar_envasos_canalitzacio(%L, 9)::text', (select t from c1))) like 'ERR 42501%'),
                  'extern: fixar_envasos_canalitzacio → 42501');

-- ===========================================================================
-- 6. Seguimiento
-- ===========================================================================
create temp table s1 as
select pg_temp.com((select u_equip from ctx),
         'select public.envasos_seguiment(''{"cerca": "e-991231-tst-env"}''::jsonb)::text')::jsonb as j;
-- c1 (8 lliurats, 5 retornats) y c4 (6, 0). c3 anulada, c6 sin recogida aún.
select pg_temp.ok((select (j->>'total')::int = 2 from s1),
                  'seguiment: 2 entregues amb retorn (ni l''anul.lada ni la futura) (' || (select left(j::text, 200) from s1) || ')');
select pg_temp.ok((select (j->'totals'->>'lliurats')::int = 14 and (j->'totals'->>'retornats')::int = 5
                          and (j->'totals'->>'pendents')::int = 9 from s1),
                  'seguiment: totals 14 lliurats, 5 retornats, 9 pendents');
select pg_temp.ok((select bool_and(f->>'estat' = 'parcial') and bool_and(f->>'propietari' = 'ofertant')
                          and bool_and(jsonb_array_length(f->'retorns') = 2)
                     from s1, jsonb_array_elements(j->'files') f
                    where (f->>'canalizacion_id')::uuid = (select t::uuid from c1)),
                  'seguiment: c1 parcial, propietari ofertant, 2 moviments al detall');
select pg_temp.ok((select (pg_temp.com((select u_equip from ctx),
         'select public.envasos_seguiment(''{"cerca": "E-991231-TST-ENV", "estat": ["pendent"]}''::jsonb)::text')::jsonb
           ->>'total')::int = 1),
                  'seguiment: filtre estat pendent → 1 (c4)');
select pg_temp.ok((select (pg_temp.com((select u_equip from ctx),
         format('select public.envasos_seguiment(%L::jsonb)::text',
                jsonb_build_object('cerca', 'E-991231-TST-ENV', 'entitat', jsonb_build_array((select e_social from ctx)))))::jsonb
           ->>'total')::int = 1),
                  'seguiment: filtre entitat → 1 (c1)');
select pg_temp.ok((select (pg_temp.com((select u_equip from ctx),
         'select public.envasos_seguiment(''{"cerca": "E-991231-TST-ENV", "propietari": ["fundacio"]}''::jsonb)::text')::jsonb
           ->>'total')::int = 0),
                  'seguiment: filtre propietari fundacio → 0');
select pg_temp.ok((select (pg_temp.com((select u_equip from ctx),
         format('select public.envasos_seguiment(%L::jsonb)::text',
                jsonb_build_object('cerca', 'E-991231-TST-ENV', 'desde', (select hoy + 1 from ctx))))::jsonb
           ->>'total')::int = 0),
                  'seguiment: filtre desde dema → 0');
select pg_temp.ok((select jsonb_array_length(pg_temp.com((select u_equip from ctx),
         'select public.envasos_seguiment(''{"cerca": "E-991231-TST-ENV"}''::jsonb, 1, 0)::text')::jsonb->'files') = 1),
                  'seguiment: p_limit 1 → una fila');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         'select public.envasos_seguiment(''{"color": "verd"}''::jsonb)::text') like 'ERR 22023 filtre_desconegut%'),
                  'seguiment: clau desconeguda → 22023 filtre_desconegut');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         'select public.envasos_seguiment(''{"estat": ["perdut"]}''::jsonb)::text') like 'ERR 22023 estat_invalid%'),
                  'seguiment: estat desconegut → 22023 estat_invalid');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         'select public.envasos_seguiment(''{}''::jsonb, 0)::text') like 'ERR 22023 limit_invalid%'),
                  'seguiment: limit 0 → 22023 limit_invalid');

-- ===========================================================================
-- 7. Operación realizada con retorno
-- ===========================================================================
create temp table o7 as
select pg_temp.com((select u_equip from ctx),
         format('select public.registrar_operacio_realitzada(p_productor => %L, p_producto => ''Carbassa'', '
                'p_kg => 10, p_data => %L, p_modalitat => ''donacio'', p_destinataris => %L::jsonb, '
                'p_retorn_envasos => true)::text',
                (select p_marta from ctx), (select hoy from ctx),
                jsonb_build_array(jsonb_build_object('entidad_id', (select e_doble from ctx), 'kg', 10, 'caixes', 4)))) as t;
select pg_temp.ok((select t not like 'ERR%' from o7), 'operacio realitzada amb retorn: entra (' || (select left(t, 160) from o7) || ')');
select pg_temp.ok((select e.retorn_envasos = 'Sí' and e.envasos_propietari = 'ofertant'
                     from excedentes e where e.id = (select (t::jsonb->>'excedente_id')::uuid from o7)),
                  'operacio realitzada: retorn Sí i propietari suggerit ofertant');
select pg_temp.ok((select c.caixes_entregades = 4
                          and (select bool_and(l.num_cajas = 4) from albaranes a join albaran_lineas l on l.albaran_id = a.id
                                where a.canalizacion_id = c.id and a.tipo in ('ENT', 'REC'))
                     from canalizaciones c where c.excedente_id = (select (t::jsonb->>'excedente_id')::uuid from o7)),
                  'operacio realitzada: les caixes del destinatari arriben a caixes_entregades i al num_cajas');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.registrar_operacio_realitzada(p_productor => %L, p_producto => ''Carbassa'', '
                'p_kg => 10, p_data => %L, p_modalitat => ''donacio'', p_destinataris => %L::jsonb, '
                'p_retorn_envasos => false, p_envasos_propietari => ''fundacio'')::text',
                (select p_marta from ctx), (select hoy from ctx),
                jsonb_build_array(jsonb_build_object('entidad_id', (select e_doble from ctx), 'kg', 10))))
                   like 'ERR 22023 sense_retorn%'),
                  'operacio realitzada: propietari sense retorn → 22023 sense_retorn');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.registrar_operacio_realitzada(p_productor => %L, p_producto => ''Carbassa'', '
                'p_kg => 10, p_data => %L, p_modalitat => ''donacio'', p_destinataris => %L::jsonb, '
                'p_retorn_envasos => true, p_envasos_propietari => ''veí'')::text',
                (select p_marta from ctx), (select hoy from ctx),
                jsonb_build_array(jsonb_build_object('entidad_id', (select e_doble from ctx), 'kg', 10))))
                   like 'ERR 22023 propietari_invalid%'),
                  'operacio realitzada: propietari desconegut → 22023 propietari_invalid');

-- ===========================================================================
-- 8. Confirmación antigua por enlace
-- ===========================================================================
create temp table c5 as
select pg_temp.com((select u_equip from ctx),
         format('select (public.assignar_directe(%L, %L, 10, ''donacio'', null, 10)).id::text',
                (select of5 from ofs), (select e_social from ctx))) as t;
select pg_temp.ok((select t not like 'ERR%' from c5), 'assignar (oferta 5) amb 10 caixes: entra');
-- Un retorno de 1 ya registrado; la confirmación dice 4 en total → movimiento de 3.
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.registrar_retorn_envasos(%L, 1, %L)::text', (select t from c5), (select hoy from ctx)))
                   not like 'ERR%'),
                  'retorn previ d''1 (oferta 5): entra');
create temp table ent5 as
select a.id from albaranes a where a.canalizacion_id = (select t::uuid from c5) and a.tipo = 'ENT';
-- El modelo antiguo: el ENT emitido sin validar la recogida (el contexto que fija `validar_recollida`).
select set_config('redestina.validacio_recollida', 'on', true);
select public.emitir_albaran((select id from ent5), null, null, 'ca');
select set_config('redestina.validacio_recollida', '', true);
select public.marcar_entregado((select id from ent5));
create temp table lk5 as
select t.id from enlaces_token t
 where t.objeto_tipo = 'albaran' and t.objeto_id = (select id from ent5)
   and t.proposito = 'confirmacion_albaran' and t.estado = 'activo'
 order by t.created_at desc limit 1;
select public.registrar_confirmacion((select id from lk5),
         '{"rechazo": "cap", "caixes_retornades": 4}'::jsonb,
         jsonb_build_object('nombre', 'Prova', 'cargo', 'Prova', 'ip', '127.0.0.1', 'user_agent', 'psql'));
select pg_temp.ok((select caixes_retornades = 4 from canalizaciones where id = (select t::uuid from c5)),
                  'registrar_confirmacion: caixes_retornades = 4 (1 + 3)');
select pg_temp.ok((select count(*) = 2 and sum(quantitat) = 4
                          and count(*) filter (where quantitat = 3 and nota like 'Confirmacio de l''albara%') = 1
                     from envasos_retorns where canalizacion_id = (select t::uuid from c5)),
                  'registrar_confirmacion: un moviment amb la diferencia (3), no una sobreescriptura');

-- ===========================================================================
-- 9. Vaciado y borrado de ficha
-- ===========================================================================
create temp table inv as select public.reiniciar_dades_operatives(false) as j;
select pg_temp.ok((select (j->'taules') ? 'envasos_retorns' and (j->>'executat')::boolean = false from inv),
                  'buidatge (en sec): l''inventari compta envasos_retorns');
select pg_temp.ok((select array_position(v.o, 'envasos_retorns') < array_position(v.o, 'canalizaciones')
                     from (select regexp_split_to_array(
                                    regexp_replace(substring(prosrc from 'v_ordre text\[\] := array\[(.*?)\];'),
                                                   '--[^\n]*|[\s'']', '', 'g'), ',') as o
                             from pg_proc where proname = 'reiniciar_dades_operatives') v),
                  'buidatge: envasos_retorns va abans que canalizaciones a v_ordre');
-- Una entidad de prueba nueva con una canalización y un retorno: el borrado la arrastra.
insert into entidades (nombre, tipo_receptor, es_test) values ('TEST-ENVASOS entitat', 'social', true);
create temp table fe as select id from entidades where nombre = 'TEST-ENVASOS entitat';
create temp table cfe as
with i as (
  insert into canalizaciones (excedente_id, entidad_id, kg_confirmados, valorizacion, estado, caixes_entregades)
  values ((select of6 from ofs), (select id from fe), 5, 'donacio', 'confirmada', 3)
  returning id)
select id from i;
insert into envasos_retorns (canalizacion_id, quantitat, data) values ((select id from cfe), 2, (select hoy from ctx));
select pg_temp.ok((select caixes_retornades = 2 from canalizaciones where id = (select id from cfe)),
                  'fixture de l''esborrat: 2 retornats');
-- Una entidad que ha recibido algo NO se borra (`ofertes_rebudes`): sus retornos se quedan con la
-- historia.
select pg_temp.ok((select pg_temp.com((select u_super from ctx),
         format('select public.borrar_ficha_completa(''entidad'', %L)::text', (select id from fe)))
                   like 'ERR 22023 bloqueig_esborrat: ofertes_rebudes%'),
                  'borrar_ficha_completa amb una entrega: bloquejat (ofertes_rebudes), els retorns es queden');
-- El camino de `borrar_una_fitxa` (albaranes en borrador y después la canalización): los retornos
-- caen en cascada con la canalización, y el recálculo no choca con la fila que se borra.
delete from albaranes where canalizacion_id = (select id from cfe) and estado = 'borrador';
delete from canalizaciones where id = (select id from cfe);
select pg_temp.ok((select count(*) = 0 from envasos_retorns where canalizacion_id = (select id from cfe)),
                  'esborrar la canalitzacio arrossega els seus retorns (cascade)');
create temp table del as
select pg_temp.com((select u_super from ctx),
         format('select public.borrar_ficha_completa(''entidad'', %L)::text', (select id from fe))) as t;
select pg_temp.ok((select t not like 'ERR%' from del), 'borrar_ficha_completa de l''entitat ja sense entregues: entra');
select pg_temp.ok((select count(*) = 0 from envasos_retorns r
                    where not exists (select 1 from canalizaciones c where c.id = r.canalizacion_id)),
                  'cap retorn orfe a tota la base');

-- ===========================================================================
-- 10. Auditoría
-- ===========================================================================
select pg_temp.ok((select bool_and(not has_function_privilege('authenticated', f, 'EXECUTE')
                                   and not has_function_privilege('anon', f, 'EXECUTE'))
                     from unnest(array[
                       'public.desar_envasos_recollida(uuid,integer,date,text)',
                       'public.recalcula_envasos_retornats(uuid)',
                       'public.envasos_resum_canalitzacio(uuid)',
                       'public.trg_envasos_retorns_recompte()',
                       'public.trg_canalizaciones_protegeix_envasos()',
                       'public.trg_excedentes_envasos_propietari()',
                       'public.aprova_resposta_intern(uuid,numeric,numeric,text,text,timestamptz,boolean,boolean)',
                       'public.registrar_confirmacion(uuid,jsonb,jsonb)']) f),
                  'internes sense EXECUTE per a authenticated/anon');
select pg_temp.ok((select bool_and(has_function_privilege('authenticated', f, 'EXECUTE')
                                   and not has_function_privilege('anon', f, 'EXECUTE'))
                     from unnest(array[
                       'public.registrar_retorn_envasos(uuid,integer,date,text)',
                       'public.anular_retorn_envasos(uuid,text)',
                       'public.envasos_seguiment(jsonb,integer,integer,text)',  -- p_ordre desde 20270627100100
                       'public.fixar_propietari_envasos(uuid,text)',
                       'public.fixar_envasos_canalitzacio(uuid,integer,date,text)',
                       'public.registrar_recollida(uuid,text,numeric,timestamptz,text,integer,date,text)',
                       'public.registrar_recollida_assistida(uuid,text,numeric,timestamptz,text,text,uuid,integer,date,text)',
                       'public.registrar_recollida_multiple(uuid,jsonb,timestamptz,text)']) f),
                  'RPC: EXECUTE per a authenticated, mai per a anon');
select pg_temp.ok((select count(*) = 1 from pg_proc where proname = 'registrar_recollida' and pronamespace = 'public'::regnamespace)
                  and (select count(*) = 1 from pg_proc where proname = 'registrar_recollida_assistida' and pronamespace = 'public'::regnamespace)
                  and (select count(*) = 1 from pg_proc where proname = 'registrar_operacio_realitzada' and pronamespace = 'public'::regnamespace),
                  'una sola versio de registrar_recollida, _assistida i registrar_operacio_realitzada (sense PGRST203)');
select pg_temp.ok((select not has_table_privilege('anon', 'public.envasos_retorns', 'SELECT')
                          and has_table_privilege('authenticated', 'public.envasos_retorns', 'SELECT')
                          and not has_table_privilege('authenticated', 'public.envasos_retorns', 'INSERT')
                          and not has_table_privilege('authenticated', 'public.envasos_retorns', 'UPDATE')
                          and not has_table_privilege('authenticated', 'public.envasos_retorns', 'DELETE')),
                  'envasos_retorns: nomes SELECT per a authenticated, res per a anon');
select pg_temp.ok((select count(*) = 0 from public.auditoria_funcions_obertes()),
                  'auditoria_funcions_obertes() en 0 files');

\o
\echo 'prova-envasos: tot ok (ROLLBACK)'
rollback;

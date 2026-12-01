-- Prueba de los datos de las ESPIGOLADES (20270624100000_espigolades.sql; fase 4 del plan de
-- diciembre de 2026, feedback 4.1-4.2). SOLO CONTRA EL CLON.
--
--   PGPASSWORD=postgres psql -h 127.0.0.1 -p 55322 -U postgres -d postgres -X \
--     -v ON_ERROR_STOP=1 -f scripts/sql/prova-espigolades.sql
--
-- Todo va dentro de UNA transacción que acaba en ROLLBACK: no deja nada. Cada caso imprime
-- «ok · …»; el primero que no se cumple aborta con «FALLA · …».
--
-- Casos:
--   1. Catálogo `projectes_subvencions`: alta, edición, `codi_duplicat` (sin distinguir
--      mayúsculas), `cal_codi`, `cal_nom`, `projecte_inexistent`; borrar sin uso → esborrat; borrar
--      en uso → desactivat; escritura directa denegada; externo → 42501.
--   2. `desar_dades_espigolada`: guarda, estado completo (null vacía), `oferta_inexistent`,
--      `no_es_espigolada`, `entitat_no_social`, `projecte_inactiu` (y conservar el inactivo que ya
--      llevaba), `participants_incoherents` (nous > total, homes + dones > total, desglose sin
--      total, negativos), `observacions_llargues`; externo → 42501 y 0 filas al leer.
--   3. Responsable: lo fija el servidor (sin sesión) en el INSERT; uno que no es del equipo →
--      `responsable_no_equip`; la sesión del equipo lo rellena; validar lo rellena; la
--      disponibilidad lo rellena; vaciarlo a propósito se respeta; `fixar_responsable_oferta` y sus
--      códigos; traspaso al desactivar y al borrar una cuenta del equipo (`cal_desti` sin destino).
--   4. `espigolades_llistat`: dos salidas de una espigolada = UNA fila con dos `sortides`;
--      filtros (proyecto, responsable, sense_participants, cerca, estat); errores de filtro;
--      externo → 42501; las jornadas heredadas salen con `jornada_heretada`.
--   5. Vaciado (inventario en seco) y borrado: la entidad social que acompaña → null; un productor
--      con la oferta numerada no se borra; borrar la oferta arrastra sus datos (cascada).
--   6. Auditoría: internas sin EXECUTE, RPC solo para authenticated, tablas solo SELECT,
--      `auditoria_funcions_obertes()` en 0.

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

-- Una oferta de prueba (TEST), donación de Carbassa; espigolada o no.
create function pg_temp.oferta(p_sufix text, p_prod uuid, p_espigolada boolean,
                               p_estado text default 'publicada', p_resp uuid default null)
returns uuid
language sql as $$
  insert into excedentes (id_excedente, productor_id, producto, kg_total, modalitat, modalitats, origen,
                          estado, disponible_hasta, espigolada_demanada, producte_al_camp, responsable_id)
  values ('E-991231-TST-ESP-' || p_sufix, p_prod, 'Carbassa', 100, 'donacio', array['donacio'],
          'asistido', p_estado, (now() at time zone 'Europe/Madrid')::date + 7,
          p_espigolada, p_espigolada, p_resp)
  returning id;
$$;

create temp table ctx as
select pg_temp.usuari('hola+superadmin@carlessanz.com')         as u_super,
       pg_temp.usuari('hola+equip@carlessanz.com')              as u_equip,
       pg_temp.usuari('hola+recowner-social@carlessanz.com')    as u_rec,
       '75eb2254-32c9-472a-91f5-22e0e6a758cd'::uuid             as p_marta,   -- Ofertant de prova (con convenio)
       '3341114b-5b61-42cf-842e-0b94e103157b'::uuid             as e_social,  -- Entitat social receptora de prova
       '3949fbf9-06c2-4425-9e9b-7dbbfb15f019'::uuid             as e_doble,   -- Doble rol de prova (social)
       'cee74104-a3ef-4df4-8d86-c2499ce243a4'::uuid             as e_comerc,  -- Empresa receptora de prova (comercial)
       '11111111-2222-3333-4444-555555555555'::uuid             as u_temp,    -- cuenta del equipo temporal
       (now() at time zone 'Europe/Madrid')::date               as hoy;
grant select on ctx to authenticated;

-- Una cuenta del equipo temporal (para el traspaso y el borrado). Sin datos personales.
insert into auth.users (id, email, instance_id, aud, role)
values ((select u_temp from ctx), 'test-espigolades@example.invalid',
        '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
update perfiles set nombre = 'TEST-ESPIGOLADES equip' where id = (select u_temp from ctx);
insert into usuario_roles (user_id, rol) values ((select u_temp from ctx), 'admin');

create temp table ofs as
select pg_temp.oferta('1', (select p_marta from ctx), true)   as esp1,   -- espigolada (datos, listado)
       pg_temp.oferta('2', (select p_marta from ctx), false)  as don2,   -- donación normal
       pg_temp.oferta('3', (select p_marta from ctx), true)   as esp3;   -- espigolada (proyecto inactivo)
grant select on ofs to authenticated;

-- ===========================================================================
-- 1. Catálogo de proyectos y subvenciones
-- ===========================================================================
create temp table pr1 as
select pg_temp.com((select u_equip from ctx),
         'select public.desar_projecte_subvencio(p_codi => ''TEST-ESP-A'', p_nom => ''Projecte de prova A'')::text') as t;
select pg_temp.ok((select t not like 'ERR%' and (t::jsonb->>'nou')::boolean and (t::jsonb->>'actiu')::boolean from pr1),
                  'desar_projecte_subvencio (Dinamitzador): alta activa');
create temp table pr2 as
select pg_temp.com((select u_super from ctx),
         'select public.desar_projecte_subvencio(p_codi => ''  TEST-ESP-B '', p_nom => ''Projecte B'', p_actiu => true)::text') as t;
select pg_temp.ok((select t not like 'ERR%' and t::jsonb->>'codi' = 'TEST-ESP-B' from pr2),
                  'desar_projecte_subvencio (Superadmin): alta amb el codi retallat');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         'select public.desar_projecte_subvencio(p_codi => ''test-esp-a'', p_nom => ''Duplicat'')::text')
                   like 'ERR 22023 codi_duplicat%'),
                  'desar_projecte_subvencio: codi repetit (majuscules) → 22023 codi_duplicat');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         'select public.desar_projecte_subvencio(p_codi => ''  '', p_nom => ''Sense codi'')::text')
                   like 'ERR 22023 cal_codi%'),
                  'desar_projecte_subvencio: sense codi → 22023 cal_codi');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         'select public.desar_projecte_subvencio(p_codi => ''TEST-ESP-C'', p_nom => null)::text')
                   like 'ERR 22023 cal_nom%'),
                  'desar_projecte_subvencio: sense nom → 22023 cal_nom');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         'select public.desar_projecte_subvencio(p_id => ''00000000-0000-0000-0000-000000000000'', p_codi => ''X'', p_nom => ''X'')::text')
                   like 'ERR 22023 projecte_inexistent%'),
                  'desar_projecte_subvencio: id inventat → 22023 projecte_inexistent');
-- Edición: el nombre cambia, `p_actiu` null no toca el estado; el mismo código no es duplicado.
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.desar_projecte_subvencio(p_id => %L, p_codi => ''TEST-ESP-A'', p_nom => ''Projecte A (editat)'')::text',
                (select (t::jsonb->>'id') from pr1))) not like 'ERR%'),
                  'desar_projecte_subvencio: edicio amb el mateix codi');
select pg_temp.ok((select nom = 'Projecte A (editat)' and actiu and actualitzat_per = (select u_equip from ctx)
                     from projectes_subvencions where id = (select (t::jsonb->>'id')::uuid from pr1)),
                  'desar_projecte_subvencio: el nom canvia, actiu es queda, consta qui l''ha editat');
select pg_temp.ok((select pg_temp.com((select u_rec from ctx),
         'select public.desar_projecte_subvencio(p_codi => ''TEST-ESP-X'', p_nom => ''X'')::text')
                   like 'ERR 42501%'),
                  'desar_projecte_subvencio: extern → 42501');
select pg_temp.ok((select pg_temp.com((select u_rec from ctx),
         'select public.esborrar_projecte_subvencio(''00000000-0000-0000-0000-000000000000'')::text')
                   like 'ERR 42501%'),
                  'esborrar_projecte_subvencio: extern → 42501 (permis abans que existencia)');
select pg_temp.ok((select pg_temp.com((select u_rec from ctx),
         'select count(*)::text from public.projectes_subvencions') = '0'),
                  'projectes_subvencions: l''extern no en veu cap');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         'insert into public.projectes_subvencions (codi, nom) values (''TEST-ESP-D'', ''D'') returning id::text')
                   like 'ERR 42501%'),
                  'projectes_subvencions: l''equip no hi escriu directament (sense GRANT)');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         'select public.esborrar_projecte_subvencio(''00000000-0000-0000-0000-000000000000'')::text')
                   like 'ERR 22023 projecte_inexistent%'),
                  'esborrar_projecte_subvencio: id inventat → 22023 projecte_inexistent');

-- ===========================================================================
-- 2. Datos de una espigolada
-- ===========================================================================
create temp table d1 as
select pg_temp.com((select u_equip from ctx),
         format('select public.desar_dades_espigolada(%L, %L, %L, 20, 5, 8, 10, ''  Jornada de prova  '')::text',
                (select esp1 from ofs), (select (t::jsonb->>'id') from pr1), (select e_social from ctx))) as t;
select pg_temp.ok((select t not like 'ERR%' from d1), 'desar_dades_espigolada (equip): entra');
select pg_temp.ok((select projecte_id = (select (t::jsonb->>'id')::uuid from pr1)
                          and entitat_social_id = (select e_social from ctx)
                          and participants_totals = 20 and participants_nous = 5
                          and participants_homes = 8 and participants_dones = 10
                          and observacions = 'Jornada de prova'
                          and actualitzat_per = (select u_equip from ctx)
                     from espigolada_dades where excedente_id = (select esp1 from ofs)),
                  'desar_dades_espigolada: la fila diu el que s''ha desat (observacions retallades)');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         'select public.desar_dades_espigolada(''00000000-0000-0000-0000-000000000000'')::text')
                   like 'ERR 22023 oferta_inexistent%'),
                  'desar_dades_espigolada: oferta inventada → 22023 oferta_inexistent');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.desar_dades_espigolada(%L, p_totals => 3)::text', (select don2 from ofs)))
                   like 'ERR 22023 no_es_espigolada%'),
                  'desar_dades_espigolada: oferta que no es espigolada → 22023 no_es_espigolada');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.desar_dades_espigolada(%L, p_entitat_social => %L)::text',
                (select esp1 from ofs), (select e_comerc from ctx)))
                   like 'ERR 22023 entitat_no_social%'),
                  'desar_dades_espigolada: entitat comercial → 22023 entitat_no_social');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.desar_dades_espigolada(%L, p_entitat_social => ''00000000-0000-0000-0000-000000000000'')::text',
                (select esp1 from ofs)))
                   like 'ERR 22023 entitat_inexistent%'),
                  'desar_dades_espigolada: entitat inventada → 22023 entitat_inexistent');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.desar_dades_espigolada(%L, p_totals => 10, p_nous => 11)::text', (select esp1 from ofs)))
                   like 'ERR 22023 participants_incoherents%'),
                  'desar_dades_espigolada: nous > total → 22023 participants_incoherents');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.desar_dades_espigolada(%L, p_totals => 10, p_homes => 6, p_dones => 5)::text', (select esp1 from ofs)))
                   like 'ERR 22023 participants_incoherents%'),
                  'desar_dades_espigolada: homes + dones > total → 22023 participants_incoherents');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.desar_dades_espigolada(%L, p_homes => 2)::text', (select esp1 from ofs)))
                   like 'ERR 22023 participants_incoherents%'),
                  'desar_dades_espigolada: desglossament sense total → 22023 participants_incoherents');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.desar_dades_espigolada(%L, p_totals => -1)::text', (select esp1 from ofs)))
                   like 'ERR 22023 participants_incoherents%'),
                  'desar_dades_espigolada: negatiu → 22023 participants_incoherents');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.desar_dades_espigolada(%L, p_observacions => %L)::text',
                (select esp1 from ofs), repeat('x', 401)))
                   like 'ERR 22023 observacions_llargues%'),
                  'desar_dades_espigolada: observacions > 400 → 22023 observacions_llargues');
select pg_temp.ok((select participants_totals = 20 from espigolada_dades where excedente_id = (select esp1 from ofs)),
                  'desar_dades_espigolada: els errors no han tocat res');
-- Extern: ni escribe ni lee.
select pg_temp.ok((select pg_temp.com((select u_rec from ctx),
         format('select public.desar_dades_espigolada(%L, p_totals => 1)::text', (select esp1 from ofs)))
                   like 'ERR 42501%'),
                  'desar_dades_espigolada: extern → 42501');
select pg_temp.ok((select pg_temp.com((select u_rec from ctx),
         'select public.desar_dades_espigolada(''00000000-0000-0000-0000-000000000000'')::text')
                   like 'ERR 42501%'),
                  'desar_dades_espigolada: extern amb uuid inventat → 42501 (permis abans que existencia)');
select pg_temp.ok((select pg_temp.com((select u_rec from ctx),
         'select count(*)::text from public.espigolada_dades') = '0'),
                  'espigolada_dades: l''extern no en veu cap');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('update public.espigolada_dades set participants_totals = 99 where excedente_id = %L returning 1',
                (select esp1 from ofs))) like 'ERR 42501%'),
                  'espigolada_dades: l''equip no l''actualitza directament (sense GRANT)');

-- Proyecto inactivo: borrar en uso lo desactiva; ya no se puede poner en otra, pero la que lo
-- llevaba lo conserva al volver a guardar.
create temp table bo1 as
select pg_temp.com((select u_equip from ctx),
         format('select public.esborrar_projecte_subvencio(%L)::text', (select (t::jsonb->>'id') from pr1))) as t;
select pg_temp.ok((select t::jsonb->>'accio' = 'desactivat' and (t::jsonb->>'usos')::int = 1 from bo1),
                  'esborrar_projecte_subvencio en us → desactivat (usos 1)');
select pg_temp.ok((select not actiu from projectes_subvencions where id = (select (t::jsonb->>'id')::uuid from pr1)),
                  'esborrar_projecte_subvencio en us: el projecte queda inactiu, no esborrat');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.desar_dades_espigolada(%L, %L)::text', (select esp3 from ofs), (select (t::jsonb->>'id') from pr1)))
                   like 'ERR 22023 projecte_inactiu%'),
                  'desar_dades_espigolada: projecte inactiu en una altra espigolada → 22023 projecte_inactiu');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.desar_dades_espigolada(%L, %L, %L, 20, 5, 8, 10, ''Jornada de prova'')::text',
                (select esp1 from ofs), (select (t::jsonb->>'id') from pr1), (select e_social from ctx)))
                   not like 'ERR%'),
                  'desar_dades_espigolada: la que ja el portava el conserva');
-- Estado completo: lo que no se manda se vacía.
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.desar_dades_espigolada(%L, p_totals => 12)::text', (select esp3 from ofs)))
                   not like 'ERR%'),
                  'desar_dades_espigolada (oferta 3): nomes el total');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.desar_dades_espigolada(%L, p_projecte => %L)::text',
                (select esp3 from ofs), (select (t::jsonb->>'id') from pr2))) not like 'ERR%'),
                  'desar_dades_espigolada (oferta 3): ara nomes el projecte');
select pg_temp.ok((select participants_totals is null and projecte_id = (select (t::jsonb->>'id')::uuid from pr2)
                     from espigolada_dades where excedente_id = (select esp3 from ofs)),
                  'desar_dades_espigolada: estat complet (el total no enviat es buida)');
create temp table bo2 as
select pg_temp.com((select u_super from ctx),
         format('select public.desar_projecte_subvencio(p_codi => ''TEST-ESP-E'', p_nom => ''Sense us'')::text')) as t;
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.esborrar_projecte_subvencio(%L)::text', (select (t::jsonb->>'id') from bo2)))::jsonb->>'accio' = 'esborrat'),
                  'esborrar_projecte_subvencio sense us → esborrat');
select pg_temp.ok((select count(*) = 0 from projectes_subvencions where id = (select (t::jsonb->>'id')::uuid from bo2)),
                  'esborrar_projecte_subvencio sense us: la fila ja no hi es');

-- ===========================================================================
-- 3. Responsable de la oferta
-- ===========================================================================
-- El servidor (sin sesión) lo fija en el alta.
create temp table r1 as
select pg_temp.oferta('R1', (select p_marta from ctx), true, 'publicada', (select u_equip from ctx)) as id;
select pg_temp.ok((select responsable_id = (select u_equip from ctx) from excedentes where id = (select id from r1)),
                  'responsable: el servidor el fixa a l''alta');
-- Uno que no es del equipo, en el alta → responsable_no_equip.
do $$
begin
  perform pg_temp.oferta('R2', (select p_marta from ctx), false, 'publicada', (select u_rec from ctx));
  raise exception 'FALLA · responsable extern acceptat';
exception when sqlstate '22023' then
  if sqlerrm not like 'responsable_no_equip%' then raise; end if;
  raise notice 'ok · responsable: un compte extern a l''alta → 22023 responsable_no_equip';
end;
$$;
-- Sin sesión y sin validar: vacío.
create temp table r3 as select pg_temp.oferta('R3', (select p_marta from ctx), false, 'pendent_validacio') as id;
select pg_temp.ok((select responsable_id is null from excedentes where id = (select id from r3)),
                  'responsable: alta del servidor sense res → buit');
-- Validar lo rellena con quien valida.
select pg_temp.ok((select pg_temp.com((select u_super from ctx),
         format('select (public.validar_oferta(%L)).id::text', (select id from r3))) not like 'ERR%'),
                  'validar_oferta (Superadmin): entra');
select pg_temp.ok((select responsable_id = (select u_super from ctx) from excedentes where id = (select id from r3)),
                  'responsable: validar l''omple amb qui valida');
-- La sesión del equipo que inserta (registrar_operacio_realitzada, por ejemplo) lo rellena.
select set_config('request.jwt.claims', json_build_object('sub', (select u_equip from ctx), 'role', 'authenticated')::text, true);
create temp table r4 as select pg_temp.oferta('R4', (select p_marta from ctx), false) as id;
select set_config('request.jwt.claims', '', true);
select pg_temp.ok((select responsable_id = (select u_equip from ctx) from excedentes where id = (select id from r4)),
                  'responsable: la sessio de l''equip que dona d''alta l''omple');
-- La disponibilidad multiproducto: su autor.
insert into disponibilitats (codi, productor_id, created_by)
values ('D-991231-TST-1', (select p_marta from ctx), (select u_temp from ctx));
select set_config('redestina.escriu_grup', 'on', true);
create temp table r5 as
with i as (
  insert into excedentes (id_excedente, productor_id, producto, kg_total, modalitat, modalitats, origen,
                          estado, disponible_hasta, disponibilitat_id)
  values ('E-991231-TST-ESP-R5', (select p_marta from ctx), 'Carbassa', 10, 'donacio', array['donacio'],
          'asistido', 'publicada', (select hoy from ctx) + 7,
          (select id from disponibilitats where codi = 'D-991231-TST-1'))
  returning id)
select id from i;
select set_config('redestina.escriu_grup', 'off', true);
select pg_temp.ok((select responsable_id = (select u_temp from ctx) from excedentes where id = (select id from r5)),
                  'responsable: l''autor de la disponibilitat multiproducte');
-- Vaciarlo a propósito se respeta (no se vuelve a rellenar).
update excedentes set responsable_id = null where id = (select id from r4);
select pg_temp.ok((select responsable_id is null from excedentes where id = (select id from r4)),
                  'responsable: buidar-lo a proposit es respecta');
-- `fixar_responsable_oferta`.
create temp table fx as
select pg_temp.com((select u_equip from ctx),
         format('select public.fixar_responsable_oferta(%L, %L)::text', (select esp1 from ofs), (select u_temp from ctx))) as t;
select pg_temp.ok((select t not like 'ERR%' and t::jsonb->>'responsable_nom' = 'TEST-ESPIGOLADES equip' from fx),
                  'fixar_responsable_oferta (equip): entra i torna el nom');
select pg_temp.ok((select responsable_id = (select u_temp from ctx) from excedentes where id = (select esp1 from ofs)),
                  'fixar_responsable_oferta: la fila canvia');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.fixar_responsable_oferta(%L, %L)::text', (select esp1 from ofs), (select u_rec from ctx)))
                   like 'ERR 22023 responsable_no_equip%'),
                  'fixar_responsable_oferta: compte extern → 22023 responsable_no_equip');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.fixar_responsable_oferta(%L, null)::text', (select esp1 from ofs)))
                   like 'ERR 22023 cal_responsable%'),
                  'fixar_responsable_oferta: null → 22023 cal_responsable');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.fixar_responsable_oferta(''00000000-0000-0000-0000-000000000000'', %L)::text', (select u_equip from ctx)))
                   like 'ERR 22023 oferta_inexistent%'),
                  'fixar_responsable_oferta: oferta inventada → 22023 oferta_inexistent');
select pg_temp.ok((select pg_temp.com((select u_rec from ctx),
         format('select public.fixar_responsable_oferta(''00000000-0000-0000-0000-000000000000'', %L)::text', (select u_equip from ctx)))
                   like 'ERR 42501%'),
                  'fixar_responsable_oferta: extern → 42501 (permis abans que existencia)');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('update public.excedentes set responsable_id = %L where id = %L returning 1',
                (select u_rec from ctx), (select esp1 from ofs))) like 'ERR 22023 responsable_no_equip%'),
                  'responsable: l''UPDATE directe de l''equip tambe ha de ser del equip (trigger)');

-- Traspaso: la cuenta temporal es responsable de dos ofertas (esp1, R5) y guardó datos de una.
select pg_temp.ok((select pg_temp.com((select u_temp from ctx),
         format('select public.desar_dades_espigolada(%L, p_totals => 4)::text', (select esp3 from ofs))) not like 'ERR%'),
                  'desar_dades_espigolada (compte temporal): entra');
select pg_temp.ok((select public.equip_total_accions((select u_temp from ctx)) >= 4),
                  'equip_total_accions compta el responsable, les dades i la disponibilitat');
select pg_temp.ok((select pg_temp.com((select u_super from ctx),
         format('select public.esborrar_membre_equip(%L)::text', (select u_temp from ctx)))
                   like 'ERR 22023 cal_desti%'),
                  'esborrar_membre_equip sense desti: el responsable compta → 22023 cal_desti');
-- Desactivar con destino traspasa (y la cuenta inactiva ya no puede ser responsable).
select pg_temp.ok((select pg_temp.com((select u_super from ctx),
         format('select public.desactivar_membre_equip(%L, %L)::text', (select u_temp from ctx), (select u_equip from ctx)))
                   not like 'ERR%'),
                  'desactivar_membre_equip amb desti: entra');
select pg_temp.ok((select bool_and(responsable_id = (select u_equip from ctx)) from excedentes
                    where id in ((select esp1 from ofs), (select id from r5))),
                  'traspas en desactivar: el responsable passa al desti');
select pg_temp.ok((select actualitzat_per = (select u_equip from ctx) from espigolada_dades where excedente_id = (select esp3 from ofs)),
                  'traspas en desactivar: les dades de l''espigolada tambe');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.fixar_responsable_oferta(%L, %L)::text', (select esp1 from ofs), (select u_temp from ctx)))
                   like 'ERR 22023 responsable_no_equip%'),
                  'fixar_responsable_oferta: una compte de l''equip inactiva → 22023 responsable_no_equip');
-- Borrar: con el destino, también.
update perfiles set activo = true where id = (select u_temp from ctx);
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.fixar_responsable_oferta(%L, %L)::text', (select esp3 from ofs), (select u_temp from ctx))) not like 'ERR%'),
                  'fixar_responsable_oferta: torna a la compte temporal (reactivada)');
select pg_temp.ok((select pg_temp.com((select u_super from ctx),
         format('select public.esborrar_membre_equip(%L, %L)::text', (select u_temp from ctx), (select u_super from ctx)))
                   not like 'ERR%'),
                  'esborrar_membre_equip amb desti: entra');
select pg_temp.ok((select responsable_id = (select u_super from ctx) from excedentes where id = (select esp3 from ofs)),
                  'traspas en esborrar: el responsable passa al desti');

-- ===========================================================================
-- 4. Listado
-- ===========================================================================
-- Dos salidas de la espigolada 1.
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select (public.assignar_directe(%L, %L, 30, ''donacio'')).id::text', (select esp1 from ofs), (select e_social from ctx)))
                   not like 'ERR%'),
                  'assignar_directe (espigolada 1 → entitat social): entra');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select (public.assignar_directe(%L, %L, 20, ''donacio'')).id::text', (select esp1 from ofs), (select e_doble from ctx)))
                   not like 'ERR%'),
                  'assignar_directe (espigolada 1 → doble rol): entra');
create temp table ll as
select pg_temp.com((select u_equip from ctx),
         'select public.espigolades_llistat(''{"cerca": "E-991231-TST-ESP-1"}''::jsonb)::text')::jsonb as j;
select pg_temp.ok((select (j->>'total')::int = 1 and jsonb_array_length(j->'files') = 1 from ll),
                  'espigolades_llistat: una espigolada amb dues sortides = UNA fila');
select pg_temp.ok((select jsonb_array_length(j->'files'->0->'sortides') = 2
                          and (j->'files'->0->>'kg_canalitzats')::numeric = 50
                          and (j->'files'->0->>'kg_total')::numeric = 100
                          and j->'files'->0->>'projecte_codi' = 'TEST-ESP-A'
                          and j->'files'->0->>'entitat_social_nom' = 'Entitat social receptora de prova'
                          and (j->'files'->0->>'participants_totals')::int = 20
                          and j->'files'->0->>'responsable_id' = (select u_equip::text from ctx)
                          and (select bool_and(s->>'estat' is not null and s->>'entitat_nom' is not null)
                                 from jsonb_array_elements(j->'files'->0->'sortides') s)
                     from ll),
                  'espigolades_llistat: dues sortides (entitat i estat), kg, projecte, entitat social, participants i responsable');
select pg_temp.ok((select (j->'totals'->>'kg_canalitzats')::numeric = 50
                          and (j->'totals'->>'participants_totals')::int = 20 from ll),
                  'espigolades_llistat: els totals del filtrat');
select pg_temp.ok((select (pg_temp.com((select u_equip from ctx),
         format('select public.espigolades_llistat(%L::jsonb)::text',
                jsonb_build_object('projecte', jsonb_build_array((select (t::jsonb->>'id') from pr1)),
                                   'cerca', 'E-991231-TST-ESP')))::jsonb->>'total')::int = 1),
                  'espigolades_llistat: filtre per projecte');
select pg_temp.ok((select (pg_temp.com((select u_equip from ctx),
         format('select public.espigolades_llistat(%L::jsonb)::text',
                jsonb_build_object('responsable', jsonb_build_array((select u_super from ctx)),
                                   'cerca', 'E-991231-TST-ESP')))::jsonb->>'total')::int = 1),
                  'espigolades_llistat: filtre per responsable (la 3, traspassada al Superadmin)');
select pg_temp.ok((select (pg_temp.com((select u_equip from ctx),
         'select public.espigolades_llistat(''{"sense_participants": false, "cerca": "E-991231-TST-ESP"}''::jsonb)::text')::jsonb->>'total')::int = 2),
                  'espigolades_llistat: sense_participants false (les dues amb total)');
select pg_temp.ok((select (pg_temp.com((select u_equip from ctx),
         'select public.espigolades_llistat(''{"sense_participants": true, "cerca": "E-991231-TST-ESP"}''::jsonb)::text')::jsonb->>'total')::int = 1),
                  'espigolades_llistat: sense_participants true (la R1, sense dades)');
select pg_temp.ok((select (pg_temp.com((select u_equip from ctx),
         'select public.espigolades_llistat(''{"cerca": "E-991231-TST-ESP-2"}''::jsonb)::text')::jsonb->>'total')::int = 0),
                  'espigolades_llistat: una donacio normal no hi surt');
update excedentes set estado = 'cancelada' where id = (select id from r1);
select pg_temp.ok((select (pg_temp.com((select u_equip from ctx),
         'select public.espigolades_llistat(''{"cerca": "E-991231-TST-ESP-R1"}''::jsonb)::text')::jsonb->>'total')::int = 0
                  and (pg_temp.com((select u_equip from ctx),
         'select public.espigolades_llistat(''{"cerca": "E-991231-TST-ESP-R1", "estat": ["cancelada"]}''::jsonb)::text')::jsonb->>'total')::int = 1),
                  'espigolades_llistat: les cancel.lades, nomes si es demanen');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         'select public.espigolades_llistat(''{"color": "verd"}''::jsonb)::text') like 'ERR 22023 filtre_desconegut%'),
                  'espigolades_llistat: filtre desconegut → 22023 filtre_desconegut');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         'select public.espigolades_llistat(''{"projecte": "x"}''::jsonb)::text') like 'ERR 22023 filtre_invalid%'),
                  'espigolades_llistat: projecte que no es llista → 22023 filtre_invalid');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         'select public.espigolades_llistat(''{"projecte": ["no-uuid"]}''::jsonb)::text') like 'ERR 22023 filtre_invalid%'),
                  'espigolades_llistat: uuid mal format → 22023 filtre_invalid');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         'select public.espigolades_llistat(''{"sense_participants": "si"}''::jsonb)::text') like 'ERR 22023 filtre_invalid%'),
                  'espigolades_llistat: sense_participants no boolea → 22023 filtre_invalid');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         'select public.espigolades_llistat(''{"desde": "2026-12-01", "hasta": "2026-11-01"}''::jsonb)::text') like 'ERR 22023 rang_invertit%'),
                  'espigolades_llistat: rang invertit → 22023 rang_invertit');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         'select public.espigolades_llistat(''{"estat": ["oberta"]}''::jsonb)::text') like 'ERR 22023 estat_invalid%'),
                  'espigolades_llistat: estat desconegut → 22023 estat_invalid');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         'select public.espigolades_llistat(''{}''::jsonb, 0)::text') like 'ERR 22023 limit_invalid%'),
                  'espigolades_llistat: limit 0 → 22023 limit_invalid');
select pg_temp.ok((select pg_temp.com((select u_rec from ctx),
         'select public.espigolades_llistat(''{"color": "verd"}''::jsonb)::text') like 'ERR 42501%'),
                  'espigolades_llistat: extern → 42501 abans de validar els filtres');
-- Las jornadas heredadas (deuda 192), si las hay en esta base: salen con su jornada.
select pg_temp.ok((select not exists (select 1 from excedentes where espigolada_id is not null
                                        and estado not in ('esborrany', 'cancelada'))
                       or exists (select 1 from jsonb_array_elements(
                                    public.espigolades_llistat('{}'::jsonb, 500, 0)->'files') f
                                   where f->'jornada_heretada' <> 'null'::jsonb)),
                  'espigolades_llistat: els registres de les jornades heretades surten amb jornada_heretada');

-- ===========================================================================
-- 5. Vaciado y borrado de ficha
-- ===========================================================================
create temp table inv as select public.reiniciar_dades_operatives(false) as j;
select pg_temp.ok((select (j->'taules') ? 'espigolada_dades' and not ((j->'taules') ? 'projectes_subvencions')
                          and (j->'conserva') ? 'projectes_subvencions'
                          and (j->>'executat')::boolean = false from inv),
                  'buidatge (en sec): compta espigolada_dades i CONSERVA projectes_subvencions');
select pg_temp.ok((select array_position(v.o, 'espigolada_dades') < array_position(v.o, 'excedentes')
                          and array_position(v.o, 'espigolada_dades') < array_position(v.o, 'entidades')
                     from (select regexp_split_to_array(
                                    regexp_replace(substring(prosrc from 'v_ordre text\[\] := array\[(.*?)\];'),
                                                   '--[^\n]*|[\s'']', '', 'g'), ',') as o
                             from pg_proc where proname = 'reiniciar_dades_operatives') v),
                  'buidatge: espigolada_dades va abans que excedentes i entidades a v_ordre');
-- Una entidad social de prueba que acompaña una espigolada: borrarla deja el campo a null.
insert into entidades (nombre, tipo_receptor, es_test) values ('TEST-ESPIGOLADES entitat', 'social', true);
create temp table fe as select id from entidades where nombre = 'TEST-ESPIGOLADES entitat';
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.desar_dades_espigolada(%L, p_entitat_social => %L, p_totals => 3)::text',
                (select esp3 from ofs), (select id from fe))) not like 'ERR%'),
                  'desar_dades_espigolada amb l''entitat de prova: entra');
select pg_temp.ok((select pg_temp.com((select u_super from ctx),
         format('select public.borrar_ficha_completa(''entidad'', %L)::text', (select id from fe))) not like 'ERR%'),
                  'borrar_ficha_completa de l''entitat que acompanya: entra');
select pg_temp.ok((select entitat_social_id is null and participants_totals = 3
                     from espigolada_dades where excedente_id = (select esp3 from ofs)),
                  'borrar l''entitat: la dada queda sense entitat (set null), la resta es queda');
-- Un productor de prueba con una espigolada y sus datos: borrarlo arrastra los datos.
insert into productores (name, empresa, es_test) values ('TEST-ESPIG prod', 'TEST-ESPIG prod', true);
create temp table fp as select id from productores where name = 'TEST-ESPIG prod';
create temp table fpo as select pg_temp.oferta('P1', (select id from fp), true) as id;
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.desar_dades_espigolada(%L, p_totals => 2)::text', (select id from fpo))) not like 'ERR%'),
                  'desar_dades_espigolada (productor de prova): entra');
-- Con una oferta numerada la ficha no se borra (`ofertes`): los datos se quedan con ella.
select pg_temp.ok((select pg_temp.com((select u_super from ctx),
         format('select public.borrar_ficha_completa(''productor'', %L)::text', (select id from fp)))
                   like 'ERR 22023 bloqueig_esborrat: ofertes%'),
                  'borrar_ficha_completa del productor amb una espigolada: bloquejat (ofertes)');
-- El camino de `borrar_una_fitxa` (`delete from excedentes`): los datos caen con la oferta.
delete from excedentes where id = (select id from fpo);
select pg_temp.ok((select count(*) = 0 from espigolada_dades where excedente_id = (select id from fpo)),
                  'esborrar l''oferta arrossega les dades de l''espigolada (cascade)');
select pg_temp.ok((select count(*) = 0 from espigolada_dades d
                    where not exists (select 1 from excedentes e where e.id = d.excedente_id)),
                  'cap dada d''espigolada orfe a tota la base');

-- ===========================================================================
-- 6. Auditoría
-- ===========================================================================
select pg_temp.ok((select bool_and(not has_function_privilege('authenticated', f, 'EXECUTE')
                                   and not has_function_privilege('anon', f, 'EXECUTE'))
                     from unnest(array[
                       'public.es_compte_equip_activa(uuid)',
                       'public.trg_excedentes_responsable()',
                       'public.reiniciar_dades_operatives(boolean)']) f),
                  'internes sense EXECUTE per a authenticated/anon');
select pg_temp.ok((select bool_and(has_function_privilege('authenticated', f, 'EXECUTE')
                                   and not has_function_privilege('anon', f, 'EXECUTE'))
                     from unnest(array[
                       'public.desar_projecte_subvencio(uuid,text,text,boolean)',
                       'public.esborrar_projecte_subvencio(uuid)',
                       'public.desar_dades_espigolada(uuid,uuid,uuid,integer,integer,integer,integer,text)',
                       'public.fixar_responsable_oferta(uuid,uuid)',
                       'public.espigolades_llistat(jsonb,integer,integer,text)']) f),  -- p_ordre desde 20270627100200
                  'RPC: EXECUTE per a authenticated, mai per a anon');
select pg_temp.ok((select bool_and(not has_table_privilege('anon', t, 'SELECT')
                                   and has_table_privilege('authenticated', t, 'SELECT')
                                   and not has_table_privilege('authenticated', t, 'INSERT')
                                   and not has_table_privilege('authenticated', t, 'UPDATE')
                                   and not has_table_privilege('authenticated', t, 'DELETE'))
                     from unnest(array['public.projectes_subvencions', 'public.espigolada_dades']) t),
                  'projectes_subvencions i espigolada_dades: nomes SELECT per a authenticated, res per a anon');
select pg_temp.ok((select count(*) = 0 from public.auditoria_funcions_obertes()),
                  'auditoria_funcions_obertes() en 0 files');

\o
\echo 'prova-espigolades: tot ok (ROLLBACK)'
rollback;

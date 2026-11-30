-- Prueba de «el equipo registra a posteriori» (20270622200000_dates_passades_equip.sql; fase 2 del
-- plan de diciembre de 2026). SOLO CONTRA EL CLON.
--
--   PGPASSWORD=postgres psql -h 127.0.0.1 -p 55322 -U postgres -d postgres -X \
--     -v ON_ERROR_STOP=1 -f scripts/sql/prova-dates-passades.sql
--
-- Todo va dentro de UNA transacción que acaba en ROLLBACK: no deja nada. Cada caso imprime
-- «ok · …»; el primero que no se cumple aborta con «FALLA · …».
--
-- Casos:
--   1. El equipo asigna (`assignar_directe`) con la recogida de hace 5 días: entra, con la fecha,
--      `registre_demanat_at` puesto, CERO avisos nuevos, ENT y REC en borrador que suman a la cola
--      «albarans_esborrany» de `pendents_equip`, y el job `programar_albarans_recollida` no le pide
--      nada a la entidad. El indicador no queda encendido.
--   2. Interés asistido con fecha pasada (`comprova_hora_recollida`, rama del equipo) y aprobación
--      sin hora (`aprovar_resposta`, la efectiva es la pedida): entra, sin avisos.
--   3. `modificar_assignacio` y `fixar_hora_recollida`: el equipo mueve la fecha al pasado sin
--      avisos; `service_role` con fecha pasada sigue en `hora_passada`.
--   4. Externos como antes: la entidad pide con fecha pasada → `hora_passada`; registra una
--      recogida de hace 10 días en una canalización de hoy → `data_anterior`.
--   5. Límites del equipo: fecha del ejercicio anterior → `fora_exercici`; dentro de un CD de
--      periodo con número del ofertante → `periode_certificat`; dentro de un CR con número de la
--      entidad → `periode_certificat` (por la asignación y por el interés asistido).
--   6. El equipo registra y valida una recogida del MES ANTERIOR en una canalización de hoy: ENT y
--      REC con esa fecha y ese ejercicio, conciliada, `preu_mes_albara` = mes anterior y el coste,
--      el del precio de referencia de ese mes (se fuerza uno distinto dentro de la transacción).
--      En enero no hay mes anterior en el ejercicio: el caso se salta.
--   7. El job de vencidas: una oferta dada de alta HOY con `disponible_hasta` pasada no pasa a
--      `no_colocada`; una dada de alta hace 20 días con la misma fecha, sí.
--   8. Auditoría: las internas nuevas sin EXECUTE para `authenticated`/`anon`;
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

-- Una hora de Madrid de un día.
create function pg_temp.a_les(p_dia date, p_hora time default time '10:00') returns timestamptz
language sql immutable as $$ select (p_dia + p_hora) at time zone 'Europe/Madrid' $$;

-- Una oferta de prueba publicada (TEST), donación de Carbassa.
create function pg_temp.oferta(p_sufix text, p_prod uuid, p_disp date,
                               p_creada timestamptz default now()) returns uuid
language sql as $$
  insert into excedentes (id_excedente, productor_id, producto, kg_total, modalitat, modalitats, origen,
                          estado, disponible_hasta, created_at)
  values ('E-991231-TST-DPS-' || p_sufix, p_prod, 'Carbassa', 100, 'donacio', array['donacio'],
          'asistido', 'publicada', p_disp, p_creada)
  returning id;
$$;

create temp table ctx as
select pg_temp.usuari('hola+superadmin@carlessanz.com')         as u_super,
       pg_temp.usuari('hola+equip@carlessanz.com')              as u_equip,
       pg_temp.usuari('hola+recowner-social@carlessanz.com')    as u_rec,
       '75eb2254-32c9-472a-91f5-22e0e6a758cd'::uuid             as p_marta,   -- Ofertant de prova (con convenio)
       '3341114b-5b61-42cf-842e-0b94e103157b'::uuid             as e_social,  -- Entitat social receptora de prova (de u_rec)
       '3949fbf9-06c2-4425-9e9b-7dbbfb15f019'::uuid             as e_doble,   -- Doble rol de prova (social, sin CR)
       (now() at time zone 'Europe/Madrid')::date               as hoy,
       greatest((now() at time zone 'Europe/Madrid')::date - 5,
                date_trunc('year', (now() at time zone 'Europe/Madrid')::date)::date) as d5;
grant select on ctx to authenticated;

-- Las ofertas de los casos.
create temp table ofs as
select pg_temp.oferta('1', (select p_marta from ctx), (select hoy + 7 from ctx)) as of1,
       pg_temp.oferta('2', (select p_marta from ctx), (select hoy + 7 from ctx)) as of2,
       pg_temp.oferta('3', (select p_marta from ctx), (select hoy + 7 from ctx)) as of3,
       pg_temp.oferta('4', (select p_marta from ctx), (select hoy + 7 from ctx)) as of4,
       pg_temp.oferta('5', (select p_marta from ctx), (select hoy + 7 from ctx)) as of5,
       pg_temp.oferta('6', (select p_marta from ctx), (select hoy - 10 from ctx)) as of6,
       pg_temp.oferta('7', (select p_marta from ctx), (select hoy - 10 from ctx), now() - interval '20 days') as of7;
grant select on ofs to authenticated;

select pg_temp.ok((select count(*) = 7 and bool_and(estado = 'publicada') from excedentes
                    where id_excedente like 'E-991231-TST-DPS-%'),
                  'fixtures: set ofertes TEST publicades');

create temp table avisos0 as select count(*) as n from avisos;
create temp table cua0 as
select (pg_temp.com((select u_equip from ctx),
          'select n::text from public.pendents_equip() where cua = ''albarans_esborrany'''))::int as n;

-- ===========================================================================
-- 1. El equipo asigna con la recogida de hace 5 días
-- ===========================================================================
create temp table c1 as
select pg_temp.com((select u_equip from ctx),
         format('select (public.assignar_directe(%L, %L, 10, ''donacio'', %L::timestamptz)).id::text',
                (select of1 from ofs), (select e_doble from ctx), pg_temp.a_les((select d5 from ctx)))) as t;
select pg_temp.ok((select t not like 'ERR%' from c1),
                  'equip, data de fa 5 dies: entra (' || (select left(t, 160) from c1) || ')');
select pg_temp.ok((select c.estado = 'confirmada'
                          and c.data_hora_recollida = pg_temp.a_les((select d5 from ctx))
                          and c.registre_demanat_at is not null
                     from canalizaciones c where c.id = (select t::uuid from c1)),
                  'equip, data passada: canalitzacio confirmada amb la data i registre_demanat_at posat');
select pg_temp.ok((select count(*) = (select n from avisos0) from avisos),
                  'equip, data passada: CAP avis nou (ni interes_aprovat ni sortida_trobada)');
select pg_temp.ok((select count(*) = 2 and bool_and(a.estado = 'borrador')
                          and count(*) filter (where a.tipo = 'ENT') = 1
                          and count(*) filter (where a.tipo = 'REC') = 1
                     from albaranes a where a.canalizacion_id = (select t::uuid from c1)),
                  'equip, data passada: ENT i REC en esborrany');
select pg_temp.ok((select (pg_temp.com((select u_equip from ctx),
          'select n::text from public.pendents_equip() where cua = ''albarans_esborrany'''))::int
                          = (select n from cua0) + 2),
                  'equip, data passada: surt a l''equip «per registrar» (albarans_esborrany +2)');
select pg_temp.ok((select current_setting('redestina.registre_posteriori', true) is distinct from 'on'),
                  'l''indicador no queda encès després de la RPC');
-- El job (service_role) no le pide a la entidad que la registre.
select public.programar_albarans_recollida();
select pg_temp.ok((select count(*) = 0 from avisos a
                    where a.tipus = 'recollida_per_registrar'
                      and (a.objecte_id = (select t::uuid from c1)
                           or a.objecte_id in (select r.id from oferta_respuestas r
                                                where r.canalizacion_id = (select t::uuid from c1)))),
                  'el job programar_albarans_recollida no demana res a l''entitat');

-- ===========================================================================
-- 2. Interés asistido con fecha pasada y aprobación sin hora
-- ===========================================================================
create temp table avisos2 as select count(*) as n from avisos;
create temp table r2 as
select pg_temp.com((select u_equip from ctx),
         format('select (public.manifestar_interes_assistit(%L, %L, 8, null, null, ''donacio'', %L::timestamptz)).id::text',
                (select of2 from ofs), (select e_doble from ctx), pg_temp.a_les((select d5 from ctx)))) as t;
select pg_temp.ok((select t not like 'ERR%' from r2),
                  'interes assistit amb data passada: entra (' || (select left(t, 160) from r2) || ')');
create temp table a2 as
select pg_temp.com((select u_equip from ctx),
         format('select (public.aprovar_resposta(%L)).id::text', (select t from r2))) as t;
select pg_temp.ok((select t not like 'ERR%' from a2),
                  'aprovar_resposta sense hora (l''efectiva, passada): entra (' || (select left(t, 160) from a2) || ')');
select pg_temp.ok((select c.data_hora_recollida = pg_temp.a_les((select d5 from ctx)) and c.registre_demanat_at is not null
                     from canalizaciones c where c.id = (select t::uuid from a2)),
                  'aprovar_resposta: la data demanada (passada) i registre_demanat_at');
select pg_temp.ok((select count(*) = (select n from avisos2) from avisos),
                  'interes assistit + aprovacio amb data passada: CAP avis nou');

-- ===========================================================================
-- 3. `modificar_assignacio` y `fixar_hora_recollida`
-- ===========================================================================
create temp table avisos3 as select count(*) as n from avisos;
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select (public.modificar_assignacio(%L, null, %L::timestamptz)).id::text',
                (select t from c1), pg_temp.a_les((select d5 - 1 from ctx)))) not like 'ERR%'),
                  'modificar_assignacio de l''equip a una data passada: entra');
select pg_temp.ok((select c.data_hora_recollida = pg_temp.a_les((select d5 - 1 from ctx))
                          and c.registre_demanat_at is not null
                     from canalizaciones c where c.id = (select t::uuid from c1)),
                  'modificar_assignacio: la data nova i registre_demanat_at');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select (public.fixar_hora_recollida(%L, %L::timestamptz)).id::text',
                (select t from c1), pg_temp.a_les((select d5 - 2 from ctx)))) not like 'ERR%'),
                  'fixar_hora_recollida de l''equip a una data passada: entra');
select pg_temp.ok((select count(*) = (select n from avisos3) from avisos),
                  'modificar / fixar l''hora al passat: CAP avis (ni recollida_canviada)');
select pg_temp.ok((select pg_temp.com(null,
         format('select (public.modificar_assignacio(%L, null, %L::timestamptz)).id::text',
                (select t from c1), now() - interval '3 days')) like 'ERR 22023 hora_passada%'),
                  'modificar_assignacio sense sessio (service_role) amb data passada: hora_passada');
select pg_temp.ok((select pg_temp.com(null,
         format('select (public.fixar_hora_recollida(%L, %L::timestamptz)).id::text',
                (select t from c1), now() - interval '3 days')) like 'ERR 22023 hora_passada%'),
                  'fixar_hora_recollida sense sessio (service_role) amb data passada: hora_passada');
-- Con fecha futura, el aviso de siempre sigue saliendo.
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select (public.fixar_hora_recollida(%L, %L::timestamptz)).id::text',
                (select t from c1), now() + interval '2 days')) not like 'ERR%'),
                  'fixar_hora_recollida a una data futura: entra');
select pg_temp.ok((select count(*) > 0 from avisos a
                    where a.tipus = 'recollida_canviada'
                      and a.created_at >= (select now())),
                  'a una data futura, recollida_canviada segueix sortint');
select pg_temp.ok((select registre_demanat_at is null from canalizaciones where id = (select t::uuid from c1)),
                  'a una data futura, registre_demanat_at torna a null (el job avisara)');

-- ===========================================================================
-- 4. Externos, como antes
-- ===========================================================================
select pg_temp.ok((select pg_temp.com((select u_rec from ctx),
         format('select (public.manifestar_interes(%L, %L, 5, null, null, ''donacio'', %L::timestamptz)).id::text',
                (select of3 from ofs), (select e_social from ctx), pg_temp.a_les((select d5 from ctx))))
                   like 'ERR 22023 hora_passada%'),
                  'l''entitat demana amb data passada: 22023 hora_passada');
create temp table c4 as
select pg_temp.com((select u_equip from ctx),
         format('select (public.assignar_directe(%L, %L, 10, ''donacio'')).id::text',
                (select of3 from ofs), (select e_social from ctx))) as t;
select pg_temp.ok((select t not like 'ERR%' from c4), 'assignacio d''avui sense hora: entra');
select pg_temp.ok((select pg_temp.com((select u_rec from ctx),
         format('select public.registrar_recollida(%L, ''coincideix'', null, %L::timestamptz)::text',
                (select t from c4), now() - interval '10 days')) like 'ERR 22023 data_anterior%'),
                  'l''entitat registra una recollida de fa 10 dies: 22023 data_anterior');

-- ===========================================================================
-- 5. Límites del equipo
-- ===========================================================================
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select (public.assignar_directe(%L, %L, 10, ''donacio'', %L::timestamptz)).id::text',
                (select of4 from ofs), (select e_doble from ctx),
                pg_temp.a_les((date_trunc('year', (select hoy from ctx)) - interval '1 day')::date)))
                   like 'ERR 22023 fora_exercici%'),
                  'equip, data de l''exercici anterior: 22023 fora_exercici');

-- Un CD de periodo con número del ofertante que cubre d5 - 1.
insert into cierres_periodo (productor_id, periodo_desde, periodo_hasta, ejercicio, modo, estado,
                             certificado_numero, certificado_at, abast)
values ((select p_marta from ctx), (select d5 - 1 from ctx), (select d5 - 1 from ctx),
        extract(year from (select d5 from ctx))::int, 'prueba', 'certificat_emes', 'CDP-TEST-DPS', now(), 'periode');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select (public.assignar_directe(%L, %L, 10, ''donacio'', %L::timestamptz)).id::text',
                (select of4 from ofs), (select e_doble from ctx), pg_temp.a_les((select d5 - 1 from ctx))))
                   like 'ERR 22023 periode_certificat%'),
                  'equip, data dins d''un periode certificat de l''ofertant: 22023 periode_certificat');
delete from cierres_periodo where certificado_numero = 'CDP-TEST-DPS';

-- Un CR con número de la entidad que cubre d5 - 1.
insert into cierres_receptor (entidad_id, periodo_desde, periodo_hasta, ejercicio, modo, estado,
                              certificado_numero, certificado_at)
values ((select e_doble from ctx), (select d5 - 1 from ctx), (select d5 - 1 from ctx),
        extract(year from (select d5 from ctx))::int, 'prueba', 'certificat_emes', 'CR-TEST-DPS', now());
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select (public.assignar_directe(%L, %L, 10, ''donacio'', %L::timestamptz)).id::text',
                (select of4 from ofs), (select e_doble from ctx), pg_temp.a_les((select d5 - 1 from ctx))))
                   like 'ERR 22023 periode_certificat%'),
                  'equip, data dins del CR de l''entitat (assignacio): 22023 periode_certificat');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select (public.manifestar_interes_assistit(%L, %L, 8, null, null, ''donacio'', %L::timestamptz)).id::text',
                (select of4 from ofs), (select e_doble from ctx), pg_temp.a_les((select d5 - 1 from ctx))))
                   like 'ERR 22023 periode_certificat%'),
                  'equip, data dins del CR de l''entitat (interes assistit): 22023 periode_certificat');
delete from cierres_receptor where certificado_numero = 'CR-TEST-DPS';

-- ===========================================================================
-- 6. Recogida del mes anterior registrada y validada por el equipo
-- ===========================================================================
create temp table m6 as
select case when extract(month from (select hoy from ctx)) > 1
            then (date_trunc('month', (select hoy from ctx)) - interval '5 days')::date end as dia;
-- Un precio de referencia del mes anterior distinto del de este mes (dentro de la transacción).
insert into preus_referencia (producto, exercici, mes, eur_kg, font, motiu)
select 'Carbassa', extract(year from dia)::int, extract(month from dia)::int, 0.7777, 'manual', 'prova-dates-passades'
  from m6 where dia is not null
on conflict (producto, exercici, mes) do update set eur_kg = excluded.eur_kg;

create temp table c6 as
select pg_temp.com((select u_equip from ctx),
         format('select (public.assignar_directe(%L, %L, 12, ''donacio'')).id::text',
                (select of5 from ofs), (select e_doble from ctx))) as t;
select pg_temp.ok((select t not like 'ERR%' from c6), 'assignacio d''avui sense hora (mes anterior): entra');
create temp table v6 as
select case when (select dia from m6) is not null then
  pg_temp.com((select u_equip from ctx),
    format('select public.registrar_recollida_assistida(%L, ''coincideix'', null, %L::timestamptz)::text',
           (select t from c6), pg_temp.a_les((select dia from m6))))
  end as t;
select pg_temp.ok((select t is null or t not like 'ERR%' from v6),
                  'equip registra i valida la recollida del mes anterior: entra (' ||
                  coalesce((select left(t, 160) from v6), 'saltat al gener') || ')');
select pg_temp.ok((select (select dia from m6) is null or (
                     select c.estado = 'conciliada'
                            and (c.data_hora_recollida at time zone 'Europe/Madrid')::date = (select dia from m6)
                            and c.preu_mes_albara = date_trunc('month', (select dia from m6))::date
                            and c.coste_kg = 0.7777
                       from canalizaciones c where c.id = (select t::uuid from c6))),
                  'mes anterior: conciliada, data real, preu_mes_albara del mes real i el seu cost (0.7777)');
select pg_temp.ok((select (select dia from m6) is null or (
                     select count(*) = 2
                            and count(*) filter (where a.tipo = 'ENT') = 1
                            and count(*) filter (where a.tipo = 'REC') = 1
                            and bool_and(a.numero_completo is not null)
                            and bool_and(a.ejercicio = extract(year from (select dia from m6))::int)
                            and bool_and(((a.recogida->>'fecha_hora')::timestamptz at time zone 'Europe/Madrid')::date
                                         = (select dia from m6))
                            and bool_and(a.estado = 'conciliado')
                       from albaranes a where a.canalizacion_id = (select t::uuid from c6))),
                  'mes anterior: ENT i REC emesos amb la data real i el seu exercici, conciliats');
select pg_temp.ok((select (select dia from m6) is null or exists (
                     select 1 from canalizaciones_preu_hist h
                      where h.canalizacion_id = (select t::uuid from c6) and h.motiu = 'registre_posteriori')),
                  'mes anterior: la revaloracio queda al rastre (motiu registre_posteriori)');

-- ===========================================================================
-- 7. El job de vencidas
-- ===========================================================================
select public.marcar_excedentes_vencidos();
select pg_temp.ok((select estado = 'publicada' from excedentes where id = (select of6 from ofs)),
                  'vencides: l''oferta donada d''alta avui amb disponibilitat passada segueix publicada');
select pg_temp.ok((select estado = 'no_colocada' from excedentes where id = (select of7 from ofs)),
                  'vencides: la donada d''alta fa 20 dies amb la mateixa data passa a no_colocada');

-- ===========================================================================
-- 8. Auditoría
-- ===========================================================================
select pg_temp.ok((select not has_function_privilege('authenticated', 'public.comprova_data_operativa(date,uuid,uuid[])', 'EXECUTE')
                          and not has_function_privilege('anon', 'public.comprova_data_operativa(date,uuid,uuid[])', 'EXECUTE')
                          and not has_function_privilege('authenticated', 'public.repreu_canalitzacio_mes(uuid,date)', 'EXECUTE')
                          and not has_function_privilege('anon', 'public.repreu_canalitzacio_mes(uuid,date)', 'EXECUTE')
                          and not has_function_privilege('authenticated', 'public.comprova_hora_recollida(excedentes,timestamptz,uuid)', 'EXECUTE')
                          and to_regprocedure('public.comprova_hora_recollida(excedentes,timestamptz)') is null),
                  'internes sense EXECUTE per a authenticated/anon; comprova_hora_recollida, una sola versio');
select pg_temp.ok((select count(*) = 0 from public.auditoria_funcions_obertes()),
                  'auditoria_funcions_obertes() en 0 files');

\o
\echo 'prova-dates-passades: tot ok (ROLLBACK)'
rollback;

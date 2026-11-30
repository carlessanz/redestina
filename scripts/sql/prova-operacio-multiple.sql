-- Prueba de «Registrar operació realitzada» con VARIOS productos
-- (20270626100000_operacio_realitzada_multiple.sql; feedback 3.6, fase 6 del plan de diciembre).
-- SOLO CONTRA EL CLON.
--
--   PGPASSWORD=postgres psql -h 127.0.0.1 -p 55322 -U postgres -d postgres -X \
--     -v ON_ERROR_STOP=1 -f scripts/sql/prova-operacio-multiple.sql
--
-- Todo va dentro de UNA transacción que acaba en ROLLBACK: no deja nada (tampoco los números que
-- gasta). Cada caso imprime «ok · …»; el primero que no se cumple aborta con «FALLA · …».
--
-- La fecha de la operación (`dia`) es el último día del ejercicio en curso, anterior a hoy, que no
-- cae en ningún periodo certificado del ofertante ni de las dos entidades sociales de prueba: el clon
-- tiene CR de la entidad social que cubren días recientes (por eso `prova-operacio-realitzada.sql`
-- choca con `periode_certificat` en hoy−10).
--
-- Casos:
--   1. Tres productos (Carbassa, Porro, Col) a DOS entidades sociales: tres ofertas `cerrada`,
--      `origen='registre'`, agrupadas en UNA disponibilitat `D-<dia>-OFE-N` (creada por la sesión,
--      productor el de la operación); seis canalizaciones conciliadas con la fecha real; ENT + REC
--      por recogida con esa fecha; el sobrante de una línea a su destino; CERO avisos; la respuesta
--      lleva las tres líneas en orden; la Col con envases retornables (clave de la línea) y las otras
--      dos sin; `ofertes_disponibilitat` las devuelve al equipo.
--   2. El mismo producto con OTRA modalidad (donación + venta) se admite; el mismo producto, variedad
--      y modalidad → `producte_repetit` con `linia` y `linia_anterior`.
--   3. Una línea que falla (kg que no cuadran en la 2; entidad inexistente en la 3; P8 en la 2) →
--      NADA creado (ni ofertas, ni canalizaciones, ni albaranes, ni disponibilitat) y
--      `detail.linia` correcto.
--   4. `linies_invalides` (1 línea, 11, no array, null); `linia_invalida` (no objeto, clave
--      desconocida, kg mal formado, destinataris que no es lista).
--   5. Fechas: ejercicio anterior → `fora_exercici`; mañana → `data_futura`; periodo certificado
--      del donante → `periode_certificat` SIN detail; CR de una entidad de la línea 2 →
--      `periode_certificat` con `detail.linia = 2`; lugar ajeno → `ubicacio_aliena`.
--   6. Permisos: productora, receptora y sin sesión → 42501; uuid inventado del equipo →
--      `productor_inexistent`; un externo con uuid inventado → 42501. `anon` sin EXECUTE;
--      `auditoria_funcions_obertes()` en 0; el indicador `registre_posteriori` no queda encendido.

\set QUIET on
\set ON_ERROR_STOP on
\o /dev/null
begin;

-- ---------------------------------------------------------------------------
-- Ayudantes (temporales)
-- ---------------------------------------------------------------------------
-- Como el de las otras pruebas, pero el error lleva también el DETAIL: «ERR <code> <msg> ¦ <detail>».
create function pg_temp.com(p_user uuid, p_sql text) returns text
language plpgsql as $$
declare
  r text;
  d text;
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
    get stacked diagnostics d = pg_exception_detail;
    r := 'ERR ' || sqlstate || ' ' || sqlerrm || ' ¦ ' || coalesce(d, '');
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

-- El detail JSON de un error capturado por `pg_temp.com` (null si no hay).
create function pg_temp.det(p_r text) returns jsonb
language sql as $$
  select case when p_r like 'ERR %' and nullif(split_part(p_r, ' ¦ ', 2), '') is not null
              then split_part(p_r, ' ¦ ', 2)::jsonb end;
$$;

-- La llamada, como texto SQL (la ejecuta `pg_temp.com` con la sesión que toque).
create function pg_temp.rpc(p_prod uuid, p_data date, p_linies jsonb, p_extra text default '') returns text
language sql as $$
  select format(
    'select public.registrar_operacio_realitzada_multiple(p_productor => %L, p_data => %L, '
    'p_linies => %L::jsonb, p_modalitat => ''donacio''%s)::text',
    p_prod, p_data, p_linies, p_extra);
$$;

create temp table ctx0 as
select pg_temp.usuari('hola+superadmin@carlessanz.com')         as u_super,
       pg_temp.usuari('hola+equip@carlessanz.com')              as u_equip,
       pg_temp.usuari('hola+prodowner-masprova@carlessanz.com') as u_prod,
       pg_temp.usuari('hola+recowner-social@carlessanz.com')    as u_rec,
       '75eb2254-32c9-472a-91f5-22e0e6a758cd'::uuid             as p_marta,   -- Ofertant de prova (con convenio)
       '3341114b-5b61-42cf-842e-0b94e103157b'::uuid             as e_social,  -- Entitat social receptora de prova
       '3949fbf9-06c2-4425-9e9b-7dbbfb15f019'::uuid             as e_doble,   -- Doble rol de prova (social)
       'cee74104-a3ef-4df4-8d86-c2499ce243a4'::uuid             as e_empresa, -- Empresa receptora de prova
       (now() at time zone 'Europe/Madrid')::date               as hoy;

create temp table ctx as
select c.*,
       (select d::date
          from generate_series(c.hoy - 1, date_trunc('year', c.hoy)::date, interval '-1 day') d
         where not exists (select 1 from cierres_periodo cp
                            where cp.productor_id = c.p_marta and cp.abast = 'periode'
                              and cp.certificado_numero is not null
                              and d::date between cp.periodo_desde and cp.periodo_hasta)
           and not exists (select 1 from cierres_receptor cr
                            where cr.entidad_id in (c.e_social, c.e_doble, c.e_empresa)
                              and cr.certificado_numero is not null
                              and d::date between cr.periodo_desde and cr.periodo_hasta)
         order by d desc limit 1) as dia
  from ctx0 c;
select pg_temp.ok((select dia is not null from ctx), 'hi ha un dia de l''exercici sense periode certificat');
grant select on ctx to authenticated;

-- Sin CD anual con número del donante en el ejercicio (si lo hubiera, toda fecha choca).
select pg_temp.ok((select not exists (select 1 from cierres_donante cd join cierres_ejercicio ce on ce.id = cd.cierre_id
                                        where cd.productor_id = (select p_marta from ctx)
                                          and ce.ejercicio = extract(year from (select hoy from ctx))::int
                                          and cd.certificado_numero is not null)),
                  'l''ofertant de prova no te CD anual numerat a l''exercici');

create temp table n0 as
select (select count(*) from avisos)          as avisos,
       (select count(*) from excedentes)      as ofertes,
       (select count(*) from canalizaciones)  as canals,
       (select count(*) from albaranes)       as albarans,
       (select count(*) from disponibilitats) as disps;

-- Las tres líneas del caso 1.
create temp table l1 as
select jsonb_build_array(
         jsonb_build_object('producto', 'Carbassa', 'kg', 100, 'variedad', 'Cacauet',
           'destinataris', jsonb_build_array(
             jsonb_build_object('entidad_id', (select e_social from ctx), 'kg', 50),
             jsonb_build_object('entidad_id', (select e_doble from ctx), 'kg', 30)),
           'destins', jsonb_build_array(jsonb_build_object('desti', 'compostatge', 'kg', 20, 'notes', 'arnes'))),
         jsonb_build_object('producto', 'Porro', 'kg', 40,
           'destinataris', jsonb_build_array(
             jsonb_build_object('entidad_id', (select e_social from ctx), 'kg', 25),
             jsonb_build_object('entidad_id', (select e_doble from ctx), 'kg', 15))),
         jsonb_build_object('producto', 'Col', 'kg', 30,
           'retorn_envasos', true, 'envasos_propietari', 'fundacio',
           'destinataris', jsonb_build_array(
             jsonb_build_object('entidad_id', (select e_social from ctx), 'kg', 20, 'caixes', 4),
             jsonb_build_object('entidad_id', (select e_doble from ctx), 'kg', 10, 'caixes', 2)))) as j;

-- ===========================================================================
-- 1. Tres productos a dos entidades
-- ===========================================================================
create temp table r1 as
select pg_temp.com((select u_equip from ctx),
         pg_temp.rpc((select p_marta from ctx), (select dia from ctx), (select j from l1),
                     ', p_observacions => ''Operacio de prova (multiple)''')) as t;
select pg_temp.ok((select t not like 'ERR%' from r1), 'multiple: la RPC respon (' || (select left(t, 240) from r1) || ')');
create temp table j1 as select t::jsonb as j, (t::jsonb->>'disponibilitat_id')::uuid as disp from r1;
create temp table ex1 as
select (l->>'linia')::int as linia, l->>'producto' as producto, (l->>'excedente_id')::uuid as id
  from j1, jsonb_array_elements(j->'linies') l;

select pg_temp.ok((select (j->>'n_linies')::int = 3 and (j->>'kg_total')::numeric = 170
                          and (j->>'data')::date = (select dia from ctx)
                          and j->>'codi' ~ ('^D-' || to_char((select dia from ctx), 'YYMMDD') || '-OFE-[0-9]+$')
                          and (j->>'productor_id')::uuid = (select p_marta from ctx)
                     from j1),
                  'multiple: resposta amb 3 linies, 170 kg, la data i el codi D-<data>-OFE-N (' ||
                  (select j->>'codi' from j1) || ')');
select pg_temp.ok((select array_agg(producto order by linia) = array['Carbassa', 'Porro', 'Col']
                          and count(distinct id) = 3
                     from ex1),
                  'multiple: les linies tornen en ordre, una oferta per producte');
select pg_temp.ok((select d.productor_id = (select p_marta from ctx) and d.created_by = (select u_equip from ctx)
                     from disponibilitats d where d.id = (select disp from j1)),
                  'multiple: la disponibilitat es de l''ofertant i la crea la sessio de l''equip');
select pg_temp.ok((select count(*) = 3
                          and bool_and(e.disponibilitat_id = (select disp from j1))
                          and bool_and(e.estado = 'cerrada')
                          and bool_and(e.origen = 'registre')
                          and bool_and(e.disponible_desde = (select dia from ctx))
                          and bool_and(e.observacions = 'Operacio de prova (multiple)')
                          and bool_and(e.id_excedente like 'E-' || to_char((select dia from ctx), 'YYMMDD') || '-OFE-%')
                          and bool_and(e.responsable_id = (select u_equip from ctx))
                     from excedentes e where e.id in (select id from ex1)),
                  'multiple: tres ofertes cerrades, origen registre, agrupades, amb la data i les observacions comunes');
select pg_temp.ok((select count(*) = 3 from excedentes e where e.disponibilitat_id = (select disp from j1)),
                  'multiple: la disponibilitat agrupa exactament les tres');
select pg_temp.ok((select variedad = 'Cacauet' from excedentes where id = (select id from ex1 where linia = 1)),
                  'multiple: la varietat es de la linia');

select pg_temp.ok((select count(*) = 6
                          and bool_and(c.estado = 'conciliada')
                          and bool_and((c.data_hora_recollida at time zone 'Europe/Madrid')::date = (select dia from ctx))
                          and bool_and(c.recollida_origen = 'equip')
                          and bool_and(c.kg_conciliados = c.kg_confirmados)
                          and sum(c.kg_conciliados) = 150
                          and count(distinct c.data_hora_recollida) = 1
                     from canalizaciones c where c.excedente_id in (select id from ex1)),
                  'multiple: sis canalitzacions conciliades amb la data real (la mateixa hora), 150 kg');
select pg_temp.ok((select count(*) = 12
                          and count(*) filter (where a.tipo = 'ENT') = 6
                          and count(*) filter (where a.tipo = 'REC') = 6
                          and bool_and(a.estado = 'conciliado')
                          and bool_and(a.numero_completo is not null)
                          and bool_and(((a.recogida->>'fecha_hora')::timestamptz at time zone 'Europe/Madrid')::date
                                       = (select dia from ctx))
                     from albaranes a where a.excedente_id in (select id from ex1)),
                  'multiple: ENT + REC per recollida (12), numerats, amb la data real, conciliats');
select pg_temp.ok((select count(*) = 1 and sum(kg) = 20 and bool_and(data = (select dia from ctx))
                     from excedente_destins where excedente_id = (select id from ex1 where linia = 1)),
                  'multiple: el sobrant de la carbassa, al desti final amb la data');

-- Envases: solo la Col (clave de la línea), con el propietario de la línea y las cajas.
select pg_temp.ok((select e.retorn_envasos = 'Sí' and e.envasos_propietari = 'fundacio'
                     from excedentes e where e.id = (select id from ex1 where linia = 3)),
                  'multiple: la col, amb retorn d''envasos i propietari fundacio (de la linia)');
select pg_temp.ok((select bool_and(e.retorn_envasos is null)
                     from excedentes e where e.id in (select id from ex1 where linia < 3)),
                  'multiple: carbassa i porro, sense retorn (el comu es null)');
select pg_temp.ok((select sum(c.caixes_entregades) = 6 and count(*) = 2
                     from canalizaciones c where c.excedente_id = (select id from ex1 where linia = 3)),
                  'multiple: les caixes de cada destinatari de la col arriben a caixes_entregades');

select pg_temp.ok((select count(*) = (select avisos from n0) from avisos), 'multiple: CAP avis nou');
select pg_temp.ok((select current_setting('redestina.registre_posteriori', true) is distinct from 'on'
                          and current_setting('redestina.escriu_grup', true) is distinct from 'on'),
                  'multiple: cap indicador queda encès');

create temp table od1 as
select pg_temp.com((select u_equip from ctx),
         format('select count(*)::text from public.ofertes_disponibilitat(%L)', (select disp from j1))) as t;
select pg_temp.ok((select t = '3' from od1), 'multiple: ofertes_disponibilitat les dona a l''equip (' || (select t from od1) || ')');

-- ===========================================================================
-- 2. Mismo producto: otra modalidad sí; igual, no
-- ===========================================================================
create temp table r2 as
select pg_temp.com((select u_super from ctx),
         pg_temp.rpc((select p_marta from ctx), (select dia from ctx),
           jsonb_build_array(
             jsonb_build_object('producto', 'Ceba', 'kg', 10,
               'destinataris', jsonb_build_array(jsonb_build_object('entidad_id', (select e_social from ctx), 'kg', 10))),
             jsonb_build_object('producto', 'Ceba', 'kg', 8, 'modalitat', 'venda',
               'destinataris', jsonb_build_array(jsonb_build_object('entidad_id', (select e_empresa from ctx), 'kg', 8, 'preu_kg', 0.4)))))) as t;
select pg_temp.ok((select t not like 'ERR%' from r2), 'mateix producte amb una altra modalitat: entra (' || (select left(t, 200) from r2) || ')');
select pg_temp.ok((select array_agg(e.modalitat order by e.modalitat) = array['donacio', 'venda']
                          and bool_and(e.estado = 'cerrada')
                     from excedentes e where e.disponibilitat_id = ((select t from r2)::jsonb->>'disponibilitat_id')::uuid),
                  'mateix producte: dues ofertes (donacio i venda) agrupades');
select pg_temp.ok((select count(*) = 1 and bool_and(c.preu_acordat_kg = 0.4) and bool_and(c.estado = 'conciliada')
                     from canalizaciones c join excedentes e on e.id = c.excedente_id
                    where e.disponibilitat_id = ((select t from r2)::jsonb->>'disponibilitat_id')::uuid
                      and e.modalitat = 'venda'),
                  'mateix producte: la venda, conciliada amb el preu de la linia');

create temp table r2b as
select pg_temp.com((select u_equip from ctx),
         pg_temp.rpc((select p_marta from ctx), (select dia from ctx),
           jsonb_build_array(
             jsonb_build_object('producto', 'Bleda', 'kg', 10,
               'destinataris', jsonb_build_array(jsonb_build_object('entidad_id', (select e_social from ctx), 'kg', 10))),
             jsonb_build_object('producto', 'Enciam', 'kg', 5,
               'destinataris', jsonb_build_array(jsonb_build_object('entidad_id', (select e_social from ctx), 'kg', 5))),
             jsonb_build_object('producto', 'Bleda', 'kg', 4,
               'destinataris', jsonb_build_array(jsonb_build_object('entidad_id', (select e_doble from ctx), 'kg', 4)))))) as t;
select pg_temp.ok((select t like 'ERR 22023 producte_repetit%'
                          and (pg_temp.det(t)->>'linia')::int = 3
                          and (pg_temp.det(t)->>'linia_anterior')::int = 1
                          and pg_temp.det(t)->>'producto' = 'Bleda'
                     from r2b),
                  'mateix producte, varietat i modalitat: 22023 producte_repetit, linia 3, anterior 1 (' ||
                  (select left(t, 200) from r2b) || ')');

-- ===========================================================================
-- 3. Una línea que falla: nada creado y `detail.linia` correcto
-- ===========================================================================
create temp table n3 as
select (select count(*) from excedentes) as ofertes, (select count(*) from canalizaciones) as canals,
       (select count(*) from albaranes) as albarans, (select count(*) from disponibilitats) as disps,
       (select count(*) from excedente_destins) as destins;

create temp table r3 as
select pg_temp.com((select u_equip from ctx),
         pg_temp.rpc((select p_marta from ctx), (select dia from ctx),
           jsonb_build_array(
             jsonb_build_object('producto', 'Bleda', 'kg', 10,
               'destinataris', jsonb_build_array(jsonb_build_object('entidad_id', (select e_social from ctx), 'kg', 10))),
             jsonb_build_object('producto', 'Enciam', 'kg', 50,
               'destinataris', jsonb_build_array(jsonb_build_object('entidad_id', (select e_social from ctx), 'kg', 20)),
               'destins', jsonb_build_array(jsonb_build_object('desti', 'compostatge', 'kg', 5))),
             jsonb_build_object('producto', 'Porro', 'kg', 3,
               'destinataris', jsonb_build_array(jsonb_build_object('entidad_id', (select e_doble from ctx), 'kg', 3)))))) as t;
select pg_temp.ok((select t like 'ERR 22023 kg_no_quadren%' and (pg_temp.det(t)->>'linia')::int = 2
                          and pg_temp.det(t)->>'producto' = 'Enciam'
                     from r3),
                  'kg que no quadren a la linia 2: 22023 kg_no_quadren, detail.linia = 2 (' || (select left(t, 200) from r3) || ')');
select pg_temp.ok((select (select count(*) from excedentes) = ofertes and (select count(*) from canalizaciones) = canals
                          and (select count(*) from albaranes) = albarans and (select count(*) from disponibilitats) = disps
                          and (select count(*) from excedente_destins) = destins
                     from n3),
                  'linia 2 falla: res creat (tampoc la linia 1 ni la disponibilitat)');

create temp table r3b as
select pg_temp.com((select u_equip from ctx),
         pg_temp.rpc((select p_marta from ctx), (select dia from ctx),
           jsonb_build_array(
             jsonb_build_object('producto', 'Bleda', 'kg', 10,
               'destinataris', jsonb_build_array(jsonb_build_object('entidad_id', (select e_social from ctx), 'kg', 10))),
             jsonb_build_object('producto', 'Enciam', 'kg', 5,
               'destinataris', jsonb_build_array(jsonb_build_object('entidad_id', (select e_social from ctx), 'kg', 5))),
             jsonb_build_object('producto', 'Porro', 'kg', 3,
               'destinataris', jsonb_build_array(jsonb_build_object('entidad_id', '00000000-0000-0000-0000-000000000000', 'kg', 3)))))) as t;
select pg_temp.ok((select t like 'ERR 22023 entitat_inexistent%' and (pg_temp.det(t)->>'linia')::int = 3 from r3b),
                  'entitat inexistent a la linia 3: 22023, detail.linia = 3');
-- P8: donación a una empresa confirmada (la línea hereda la modalidad común).
create temp table r3c as
select pg_temp.com((select u_equip from ctx),
         pg_temp.rpc((select p_marta from ctx), (select dia from ctx),
           jsonb_build_array(
             jsonb_build_object('producto', 'Bleda', 'kg', 10,
               'destinataris', jsonb_build_array(jsonb_build_object('entidad_id', (select e_social from ctx), 'kg', 10))),
             jsonb_build_object('producto', 'Enciam', 'kg', 5,
               'destinataris', jsonb_build_array(jsonb_build_object('entidad_id', (select e_empresa from ctx), 'kg', 5)))))) as t;
select pg_temp.ok((select t like 'ERR 22023 Aquesta oferta no encaixa%' and (pg_temp.det(t)->>'linia')::int = 2 from r3c),
                  'P8 a la linia 2: el missatge de sempre i detail.linia = 2');
select pg_temp.ok((select (select count(*) from excedentes) = ofertes and (select count(*) from disponibilitats) = disps from n3),
                  'linies 3 i P8: res creat');

-- ===========================================================================
-- 4. Forma de las líneas
-- ===========================================================================
create temp table una as
select jsonb_build_object('producto', 'Bleda', 'kg', 1,
         'destinataris', jsonb_build_array(jsonb_build_object('entidad_id', (select e_social from ctx), 'kg', 1))) as l;
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         pg_temp.rpc((select p_marta from ctx), (select dia from ctx), jsonb_build_array((select l from una))))
                   like 'ERR 22023 linies_invalides%'),
                  'una sola linia: 22023 linies_invalides');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         pg_temp.rpc((select p_marta from ctx), (select dia from ctx),
                     (select jsonb_agg((select l from una) || jsonb_build_object('variedad', 'v' || g))
                        from generate_series(1, 11) g)))
                   like 'ERR 22023 linies_invalides%'),
                  'onze linies: 22023 linies_invalides');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         pg_temp.rpc((select p_marta from ctx), (select dia from ctx), (select l from una)))
                   like 'ERR 22023 linies_invalides%'),
                  'un objecte en lloc d''una llista: 22023 linies_invalides');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         format('select public.registrar_operacio_realitzada_multiple(p_productor => %L, p_data => %L, p_linies => null)::text',
                (select p_marta from ctx), (select dia from ctx)))
                   like 'ERR 22023 linies_invalides%'),
                  'sense linies: 22023 linies_invalides');
create temp table r4 as
select pg_temp.com((select u_equip from ctx),
         pg_temp.rpc((select p_marta from ctx), (select dia from ctx),
                     jsonb_build_array((select l from una), '"Col"'::jsonb))) as a,
       pg_temp.com((select u_equip from ctx),
         pg_temp.rpc((select p_marta from ctx), (select dia from ctx),
                     jsonb_build_array((select l from una), (select l from una) - 'producto' || '{"producto":"Col","kgs":3}'::jsonb))) as b,
       pg_temp.com((select u_equip from ctx),
         pg_temp.rpc((select p_marta from ctx), (select dia from ctx),
                     jsonb_build_array((select l from una), (select l from una) - 'producto' || '{"producto":"Col","kg":"molts"}'::jsonb))) as c,
       pg_temp.com((select u_equip from ctx),
         pg_temp.rpc((select p_marta from ctx), (select dia from ctx),
                     jsonb_build_array((select l from una), (select l from una) - 'producto' || '{"producto":"Col","destinataris":{"x":1}}'::jsonb))) as d;
select pg_temp.ok((select a like 'ERR 22023 linia_invalida%' and (pg_temp.det(a)->>'linia')::int = 2 from r4),
                  'una linia que no es objecte: 22023 linia_invalida, linia 2');
select pg_temp.ok((select b like 'ERR 22023 linia_invalida: clau desconeguda kgs%' and (pg_temp.det(b)->>'linia')::int = 2 from r4),
                  'una clau desconeguda: 22023 linia_invalida, linia 2');
select pg_temp.ok((select c like 'ERR 22023 linia_invalida: kg%' and (pg_temp.det(c)->>'linia')::int = 2 from r4),
                  'kg mal format: 22023 linia_invalida, linia 2');
select pg_temp.ok((select d like 'ERR 22023 linia_invalida: destinataris%' and (pg_temp.det(d)->>'linia')::int = 2 from r4),
                  'destinataris que no es llista: 22023 linia_invalida, linia 2');

-- ===========================================================================
-- 5. Fechas y lugar
-- ===========================================================================
create temp table dues as
select jsonb_build_array(
         jsonb_build_object('producto', 'Bleda', 'kg', 10,
           'destinataris', jsonb_build_array(jsonb_build_object('entidad_id', (select e_doble from ctx), 'kg', 10))),
         jsonb_build_object('producto', 'Enciam', 'kg', 5,
           'destinataris', jsonb_build_array(jsonb_build_object('entidad_id', (select e_social from ctx), 'kg', 5)))) as j;
create temp table r5 as
select pg_temp.com((select u_equip from ctx),
         pg_temp.rpc((select p_marta from ctx), (date_trunc('year', (select hoy from ctx)) - interval '1 day')::date,
                     (select j from dues))) as fora,
       pg_temp.com((select u_equip from ctx),
         pg_temp.rpc((select p_marta from ctx), (select hoy from ctx) + 1, (select j from dues))) as dema,
       pg_temp.com((select u_equip from ctx),
         pg_temp.rpc((select p_marta from ctx), (select dia from ctx), (select j from dues),
                     ', p_ubicacion => ''00000000-0000-0000-0000-000000000000''')) as lloc;
select pg_temp.ok((select fora like 'ERR 22023 fora_exercici%' and pg_temp.det(fora) is null from r5),
                  'exercici anterior: 22023 fora_exercici, sense detail (es de la capcalera)');
select pg_temp.ok((select dema like 'ERR 22023 data_futura%' and pg_temp.det(dema) is null from r5),
                  'dema: 22023 data_futura, sense detail');
select pg_temp.ok((select lloc like 'ERR 22023 ubicacio_aliena%' and pg_temp.det(lloc) is null from r5),
                  'lloc alie: 22023 ubicacio_aliena, sense detail');

insert into cierres_periodo (productor_id, periodo_desde, periodo_hasta, ejercicio, modo, estado,
                             certificado_numero, certificado_at, abast)
values ((select p_marta from ctx), (select dia from ctx), (select dia from ctx),
        extract(year from (select dia from ctx))::int, 'prueba', 'certificat_emes', 'CDP-TEST-MULTI', now(), 'periode');
create temp table r5b as
select pg_temp.com((select u_equip from ctx),
         pg_temp.rpc((select p_marta from ctx), (select dia from ctx), (select j from dues))) as t;
select pg_temp.ok((select t like 'ERR 22023 periode_certificat%' and pg_temp.det(t) is null from r5b),
                  'periode certificat del donant: 22023 periode_certificat, sense detail');
delete from cierres_periodo where certificado_numero = 'CDP-TEST-MULTI';

insert into cierres_receptor (entidad_id, periodo_desde, periodo_hasta, ejercicio, modo, estado,
                              certificado_numero, certificado_at)
select (select e_social from ctx), (select dia from ctx), (select dia from ctx),
       extract(year from (select dia from ctx))::int, 'prueba', 'certificat_emes', 'CR-TEST-MULTI', now();
create temp table r5c as
select pg_temp.com((select u_equip from ctx),
         pg_temp.rpc((select p_marta from ctx), (select dia from ctx), (select j from dues))) as t;
select pg_temp.ok((select t like 'ERR 22023 periode_certificat%' and (pg_temp.det(t)->>'linia')::int = 2 from r5c),
                  'CR de l''entitat de la linia 2: 22023 periode_certificat, detail.linia = 2 (' || (select left(t, 200) from r5c) || ')');
delete from cierres_receptor where certificado_numero = 'CR-TEST-MULTI';

-- ===========================================================================
-- 6. Permisos y auditoría
-- ===========================================================================
select pg_temp.ok((select pg_temp.com((select u_prod from ctx),
         pg_temp.rpc((select p_marta from ctx), (select dia from ctx), (select j from dues))) like 'ERR 42501%'),
                  'la productora: 42501');
select pg_temp.ok((select pg_temp.com((select u_rec from ctx),
         pg_temp.rpc((select p_marta from ctx), (select dia from ctx), (select j from dues))) like 'ERR 42501%'),
                  'la receptora: 42501');
select pg_temp.ok((select pg_temp.com(null,
         pg_temp.rpc((select p_marta from ctx), (select dia from ctx), (select j from dues))) like 'ERR 42501%'),
                  'sense sessio (service_role): 42501');
select pg_temp.ok((select pg_temp.com((select u_prod from ctx),
         pg_temp.rpc('00000000-0000-0000-0000-000000000000', (select dia from ctx), '[]'::jsonb)) like 'ERR 42501%'),
                  'un extern amb uuid inventat i sense linies: 42501 (permis abans que res)');
select pg_temp.ok((select pg_temp.com((select u_equip from ctx),
         pg_temp.rpc('00000000-0000-0000-0000-000000000000', (select dia from ctx), (select j from dues)))
                   like 'ERR 22023 productor_inexistent%'),
                  'l''equip amb uuid inventat: 22023 productor_inexistent');
select pg_temp.ok((select not has_function_privilege('anon',
                            'public.registrar_operacio_realitzada_multiple(uuid,date,jsonb,text,uuid,time,boolean,text,text,boolean,text)',
                            'EXECUTE')
                          and has_function_privilege('authenticated',
                            'public.registrar_operacio_realitzada_multiple(uuid,date,jsonb,text,uuid,time,boolean,text,text,boolean,text)',
                            'EXECUTE')
                          and (select count(*) = 1 from pg_proc where proname = 'registrar_operacio_realitzada_multiple'
                                                                  and pronamespace = 'public'::regnamespace)),
                  'una sola versio; anon sense EXECUTE, authenticated amb');
select pg_temp.ok((select count(*) = 0 from public.auditoria_funcions_obertes()),
                  'auditoria_funcions_obertes() en 0 files');
select pg_temp.ok((select count(*) = (select avisos from n0) from avisos),
                  'en acabar: CAP avis nou');

\o
\echo 'prova-operacio-multiple: tot ok (ROLLBACK)'
rollback;

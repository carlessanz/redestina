-- Prueba del cierre automático de las ofertas con destino completo (punto 4.5,
-- 20270622100000). SOLO CONTRA EL CLON.
--
--   PGPASSWORD=postgres psql -h 127.0.0.1 -p 55322 -U postgres -d postgres -X \
--     -v ON_ERROR_STOP=1 -f scripts/sql/prova-tancament-automatic.sql
--
-- Todo va dentro de UNA transacción que acaba en ROLLBACK: no deja nada. Crea sus propios
-- datos (una ficha de productor y una entidad social `es_test`, ofertas `E-PROVA-TA-*`) y
-- trabaja como el servidor (sin sesión): `registrar_desti_final()` trata esa llamada como del
-- equipo. Cada caso imprime «ok · …»; el primero que no se cumple aborta con «FALLA · …».
--
-- Casos:
--   1. `no_colocada` + destino externo completo, sin canalizaciones abiertas → `cerrada`.
--   2. `no_colocada` + destino completo con una canalización abierta → `bloqueada`; al
--      conciliar esa última → `cerrada`.
--   3. `no_colocada` con kilos sin destino → sigue `no_colocada` (por `registrar_desti_final`
--      y por `recalcula_estat_excedent`; nunca vuelve a `publicada`/`parcial`).
--   4. `publicada` con su única canalización conciliada al 100 % → `cerrada` al conciliar.
--   5. `parcial` con kilos pendientes: al conciliar su canalización sigue `parcial`.
--   6. `recalcula_estat_excedent()` sobre una `no_colocada` con destino completo y nada
--      abierto → `cerrada`; con algo abierto → `bloqueada`.
--   7. Permisos: las tres funciones conservan su EXECUTE y `auditoria_funcions_obertes()` = 0.

\set QUIET on
\set ON_ERROR_STOP on
\o /dev/null
begin;

create function pg_temp.ok(p_cond boolean, p_msg text) returns void
language plpgsql as $$
begin
  if p_cond is distinct from true then
    raise exception 'FALLA · %', p_msg;
  end if;
  raise notice 'ok · %', p_msg;
end;
$$;

create temp table t_ids (k text primary key, v uuid);
create function pg_temp.id(p_k text) returns uuid language sql as $$ select v from t_ids where k = p_k $$;
create function pg_temp.estat(p_k text) returns text language sql as $$
  select e.estado from excedentes e where e.id = (select v from t_ids where k = p_k) $$;

-- Una oferta con su estado de partida y, si se pide, una canalización de `p_kg_c` kg.
create function pg_temp.oferta(p_k text, p_estat text, p_kg numeric, p_kg_c numeric, p_estat_c text)
returns void language plpgsql as $$
declare v_e uuid; v_c uuid;
begin
  insert into excedentes (id_excedente, productor_id, producto, kg_total, modalitat, estado, origen,
                          disponible_hasta)
  values ('E-PROVA-TA-' || p_k, pg_temp.id('prod'), (select nombre from productos order by nombre limit 1),
          p_kg, 'donacio', 'publicada', 'asistido', current_date - 5)
  returning id into v_e;
  insert into t_ids values (p_k, v_e);
  if p_kg_c is not null then
    insert into canalizaciones (excedente_id, entidad_id, kg_confirmados, valorizacion, estado)
    values (v_e, pg_temp.id('ent'), p_kg_c, 'donacio', 'confirmada') returning id into v_c;
    insert into t_ids values (p_k || '.c', v_c);
    if p_estat_c <> 'confirmada' then
      perform pg_temp.mou_canalitzacio(p_k || '.c', p_estat_c);
    end if;
  end if;
  -- El estado de partida, puesto a mano (como lo dejan el job de vencidas o el reparto).
  update excedentes set estado = p_estat where id = v_e;
end;
$$;

-- Lleva una canalización a `p_estat` (como la conciliación: dispara el trigger de cierre).
create function pg_temp.mou_canalitzacio(p_k text, p_estat text) returns void
language plpgsql as $$
begin
  update canalizaciones
     set estado = p_estat,
         kg_conciliados = case when p_estat = 'conciliada' then kg_confirmados else kg_conciliados end,
         conciliada_at  = case when p_estat = 'conciliada' then now() else conciliada_at end
   where id = pg_temp.id(p_k);
end;
$$;

do $d$
declare v_prod uuid; v_ent uuid;
begin
  insert into productores (name, empresa, es_test) values ('TEST-TA prod', 'TEST-TA prod', true)
  returning id into v_prod;
  insert into entidades (nombre, tipo_receptor, es_test) values ('TEST-TA entitat', 'social', true)
  returning id into v_ent;
  insert into t_ids values ('prod', v_prod), ('ent', v_ent);
end $d$;

\echo '== 1. no_colocada + destino externo completo, sin abiertas =='
select pg_temp.oferta('1', 'no_colocada', 100, null, null);
select registrar_desti_final(pg_temp.id('1'), '[{"desti":"compostatge","kg":60},{"desti":"eliminacio","kg":40}]');
select pg_temp.ok(pg_temp.estat('1') = 'cerrada'
                  and (select tancada_at is not null from excedentes where id = pg_temp.id('1')),
                  '1 · no_colocada con el 100 % destinado y nada abierto → cerrada (con tancada_at)');

\echo '== 2. no_colocada + destino completo con una abierta =='
-- 60 kg canalizados (confirmada) + 40 kg de destino externo = 100 %.
select pg_temp.oferta('2', 'no_colocada', 100, 60, 'confirmada');
select registrar_desti_final(pg_temp.id('2'), '[{"desti":"alimentacio_animal","kg":40}]');
select pg_temp.ok(pg_temp.estat('2') = 'bloqueada',
                  '2a · no_colocada con el 100 % destinado y una recogida abierta → bloqueada');
select pg_temp.mou_canalitzacio('2.c', 'entregada');
select pg_temp.ok(pg_temp.estat('2') = 'bloqueada', '2b · entregada: sigue bloqueada');
select pg_temp.mou_canalitzacio('2.c', 'conciliada');
select pg_temp.ok(pg_temp.estat('2') = 'cerrada', '2c · al conciliar la última → cerrada');

\echo '== 2bis. no_colocada con destino completo y DOS abiertas: el trigger la bloquea =='
select pg_temp.oferta('2b', 'no_colocada', 100, 50, 'confirmada');
insert into canalizaciones (excedente_id, entidad_id, kg_confirmados, valorizacion, estado)
values (pg_temp.id('2b'), pg_temp.id('ent'), 50, 'donacio', 'confirmada');
insert into t_ids select '2b.c2', id from canalizaciones
 where excedente_id = pg_temp.id('2b') and id <> pg_temp.id('2b.c');
update excedentes set estado = 'no_colocada' where id = pg_temp.id('2b');
select pg_temp.mou_canalitzacio('2b.c', 'conciliada');
select pg_temp.ok(pg_temp.estat('2b') = 'bloqueada',
                  '2bis · conciliar una de dos con el 100 % asignado → bloqueada (queda otra abierta)');
select pg_temp.mou_canalitzacio('2b.c2', 'conciliada');
select pg_temp.ok(pg_temp.estat('2b') = 'cerrada', '2bis · conciliar la segunda → cerrada');

\echo '== 3. no_colocada con kilos sin destino =='
select pg_temp.oferta('3', 'no_colocada', 100, 30, 'confirmada');
select registrar_desti_final(pg_temp.id('3'), '[{"desti":"compostatge","kg":20}]');
select pg_temp.ok(pg_temp.estat('3') = 'no_colocada',
                  '3a · registrar_desti_final con 50 kg sin destino: sigue no_colocada');
select pg_temp.ok(recalcula_estat_excedent(pg_temp.id('3')) = 'no_colocada' and pg_temp.estat('3') = 'no_colocada',
                  '3b · recalcula_estat_excedent: sigue no_colocada (nunca vuelve a parcial)');
select pg_temp.mou_canalitzacio('3.c', 'conciliada');
select pg_temp.ok(pg_temp.estat('3') = 'no_colocada',
                  '3c · conciliar su canalización con kilos sin destino: sigue no_colocada');

\echo '== 4. publicada con su única canalización conciliada al 100 % =='
select pg_temp.oferta('4', 'publicada', 100, 100, 'confirmada');
select pg_temp.ok(pg_temp.estat('4') = 'publicada', '4a · estado de partida publicada');
select pg_temp.mou_canalitzacio('4.c', 'conciliada');
select pg_temp.ok(pg_temp.estat('4') = 'cerrada'
                  and (select tancada_at is not null from excedentes where id = pg_temp.id('4')),
                  '4b · al conciliar → cerrada (con tancada_at)');

\echo '== 5. parcial con kilos pendientes =='
select pg_temp.oferta('5', 'parcial', 100, 40, 'confirmada');
select pg_temp.mou_canalitzacio('5.c', 'conciliada');
select pg_temp.ok(pg_temp.estat('5') = 'parcial', '5 · conciliar con 60 kg sin destino: sigue parcial');

\echo '== 6. recalcula_estat_excedent sobre una no_colocada =='
select pg_temp.oferta('6a', 'no_colocada', 100, null, null);
insert into excedente_destins (excedente_id, desti_codi, kg, origen)
values (pg_temp.id('6a'), 'compostatge', 100, 'equip');
select pg_temp.ok(recalcula_estat_excedent(pg_temp.id('6a')) = 'cerrada' and pg_temp.estat('6a') = 'cerrada',
                  '6a · destino completo y nada abierto → cerrada');
select pg_temp.oferta('6b', 'no_colocada', 100, 100, 'confirmada');
select pg_temp.ok(recalcula_estat_excedent(pg_temp.id('6b')) = 'bloqueada' and pg_temp.estat('6b') = 'bloqueada',
                  '6b · destino completo con una abierta → bloqueada');

\echo '== 7. Permisos =='
select pg_temp.ok(not has_function_privilege('authenticated', 'public.recalcula_estat_excedent(uuid)', 'EXECUTE')
                  and not has_function_privilege('anon', 'public.recalcula_estat_excedent(uuid)', 'EXECUTE')
                  and has_function_privilege('service_role', 'public.recalcula_estat_excedent(uuid)', 'EXECUTE'),
                  '7a · recalcula_estat_excedent: solo service_role');
select pg_temp.ok(has_function_privilege('authenticated', 'public.registrar_desti_final(uuid, jsonb)', 'EXECUTE')
                  and not has_function_privilege('anon', 'public.registrar_desti_final(uuid, jsonb)', 'EXECUTE'),
                  '7b · registrar_desti_final: authenticated sí, anon no');
select pg_temp.ok(not has_function_privilege('authenticated', 'public.trg_excedentes_tanca_si_complet()', 'EXECUTE')
                  and not has_function_privilege('anon', 'public.trg_excedentes_tanca_si_complet()', 'EXECUTE'),
                  '7c · trg_excedentes_tanca_si_complet: sin EXECUTE para sesiones');
select pg_temp.ok((select count(*) = 0 from auditoria_funcions_obertes()),
                  '7d · auditoria_funcions_obertes() = 0');

\o
\echo 'prova-tancament-automatic: tot ok (rollback)'
rollback;

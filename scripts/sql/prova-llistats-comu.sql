-- Ayudantes comunes de las pruebas de los listados paginados con facetas y orden por columna
-- (sistema de filtros unificado, 20270627100000…100400). Se incluye con `\ir` desde cada
-- `prova-*.sql`, DENTRO de su transacción (todo es `pg_temp` y acaba en ROLLBACK). SOLO CONTRA EL CLON.

-- Ejecuta `p_sql` (que devuelve text) con la sesión de `p_user` (null = sin sesión, service_role).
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

create temp table ctx as
select pg_temp.usuari('hola+superadmin@carlessanz.com')            as u_super,
       pg_temp.usuari('hola+equip@carlessanz.com')                 as u_equip,
       pg_temp.usuari('hola+recowner-social@carlessanz.com')       as u_rec,
       pg_temp.usuari('hola+prodowner-hortaprova@carlessanz.com')  as u_prod;
grant select on ctx to authenticated;

-- El error (sqlstate + mensaje) de una llamada del Dinamitzador, o 'ok'.
create function pg_temp.err(p_sql text) returns text
language plpgsql as $$
declare r text;
begin
  r := pg_temp.com((select u_equip from ctx), p_sql);
  return case when r like 'ERR %' then r else 'ok' end;
end;
$$;

-- ¿`p_files` (array jsonb, en el orden devuelto) está ordenado por la clave `p_expr` (expresión SQL
-- sobre `f`, la fila jsonb), de tipo `p_tipus`, en el sentido `p_dir`, con los nulos AL FINAL?
create function pg_temp.ordenat(p_files jsonb, p_expr text, p_tipus text, p_dir text) returns boolean
language plpgsql as $$
declare v_ok boolean;
begin
  execute format($q$
    with v as (
      select (%s)::%s as k, ord from jsonb_array_elements($1) with ordinality t(f, ord)
    ), w as (
      select k, lag(k) over (order by ord) as kp,
             bool_or(k is null) over (order by ord rows between unbounded preceding and 1 preceding) as nul_abans
        from v
    )
    select coalesce(bool_and(case
             when coalesce(nul_abans, false) and k is not null then false
             when k is null or kp is null then true
             when %L = 'asc' then kp <= k
             else kp >= k end), true)
      from w$q$, p_expr, p_tipus, p_dir)
    into v_ok using p_files;
  return v_ok;
end;
$$;

-- ¿Cuántos valores distintos (no nulos) tiene la clave en `p_files`? (que la prueba no sea trivial)
create function pg_temp.distints(p_files jsonb, p_expr text, p_tipus text) returns bigint
language plpgsql as $$
declare v bigint;
begin
  execute format('select count(distinct (%s)::%s) from jsonb_array_elements($1) t(f)', p_expr, p_tipus)
    into v using p_files;
  return v;
end;
$$;

-- Σ n de una faceta.
create function pg_temp.suma_n(p_fac jsonb, p_dim text) returns bigint
language sql as $$
  select coalesce(sum((o->>'n')::bigint), 0) from jsonb_array_elements(p_fac->p_dim) o;
$$;

-- Cada columna ordenable en los dos sentidos: `p_plantilla` es la llamada (con un `%L` para el
-- orden) que devuelve el array `files`; `p_cols` = [[col, expresión sobre f, tipo], …]. Devuelve
-- null si todo está en orden, o la primera columna que falla. Avisa (NOTICE) de las columnas con
-- menos de dos valores distintos en los datos del clon (prueba trivial).
create function pg_temp.prova_ordres(p_plantilla text, p_cols jsonb) returns text
language plpgsql as $$
declare
  c     jsonb;
  d     text;
  v_fs  jsonb;
begin
  for c in select * from jsonb_array_elements(p_cols) loop
    foreach d in array array['asc', 'desc'] loop
      execute format(p_plantilla, (c->>0) || '_' || d) into v_fs;
      if not pg_temp.ordenat(v_fs, c->>1, c->>2, d) then
        return format('%s_%s', c->>0, d);
      end if;
    end loop;
    if pg_temp.distints(v_fs, c->>1, c->>2) < 2 then
      raise notice 'avis · %: menys de dos valors distints al clon (prova poc exigent)', c->>0;
    end if;
  end loop;
  return null;
end;
$$;

-- Sistema de filtros unificado (diciembre de 2026), 2 de 5: «Envasos pendents de retorn» con el
-- panel lateral de facetas y orden por columna (patrón de 20270625100000_sortides_analisi.sql).
--
--   1. `envasos_filtres_norm(p_filtres)` (interna): valida y normaliza los filtros. Único sitio que
--      conoce las claves, los tipos y los códigos `22023`.
--   2. `envasos_files(p_filtres)` (interna, `security invoker`): UNA fila por entrega con la misma
--      regla de entrada que hasta hoy (canalización no anulada, oferta con retorno, envases > 0 o
--      sin recuento, recogida ya ocurrida o con algún movimiento) y `falla text[]` con las
--      dimensiones que la fila NO cumple, en este orden fijo:
--      `periode, estat, propietari, entitat, ofertant, producte, cerca`.
--   3. `envasos_seguiment(p_filtres, p_limit, p_offset, p_ordre)`: drop + create con `p_ordre`
--      AL FINAL (default null). El frontend publicado llama `{p_filtres, p_limit, p_offset}` por
--      nombre y resuelve por defaults; no queda ninguna otra sobrecarga (PGRST203). Misma salida.
--   4. `envasos_facetes(p_filtres)` (nueva): `{<dim>: [{valor, etiqueta, n, seleccionat}]}` para
--      estat, propietari, entitat, ofertant y producte; una fila cuenta para d si `falla ⊆ {d}`.
--
-- Filtros (`p_filtres`; ausente, null o lista vacía = sin filtro). Las MISMAS claves de hoy, que
-- ahora aceptan varias opciones, más `producte`:
--   `estat[]` (cerrada: pendent · parcial · retornat · sense_recompte; `per_retornar` = pendent +
--   parcial, como alias), `propietari[]` (cerrada: ofertant · fundacio; con retorno, el trigger
--   `excedentes_envasos_propietari` siempre lo fija, así que no admite `null`),
--   `entitat[]`, `ofertant[]` (uuid; `null` = sin valor), `producte[]` (texto; `null` = sin valor),
--   `desde`/`hasta` (fecha de recogida, inclusivas) y `cerca` (oferta, producto, entidad u
--   ofertante; ahora SIN ACENTOS).
--
-- Orden (`p_ordre`): null = el de hoy (pendientes y parciales primero, luego sin recuento y al final
-- las devueltas; dentro, por retorno previsto y por fecha de recogida descendente). O bien
-- `<col>_(asc|desc)` con col ∈ producte, ofertant, entitat, data, lliurats, retornats, pendents,
-- previst, propietari, estat. Nulos siempre al final; desempate, el orden de hoy.
--
-- Errores (22023, después del 42501): `filtre_invalid` (no es objeto) → `filtre_desconegut: <clau>`
-- o `filtre_invalid` (forma) → `filtre_invalid` (uuid o fecha mal formados) → `estat_invalid` →
-- `propietari_invalid` → `rang_invertit` → `limit_invalid` → `offset_invalid` → `ordre_invalid`.
--
-- Solo lectura. Ninguna tabla nueva.

-- ═══ 1. Filtros ════════════════════════════════════════════════════════════════════════════════
create or replace function public.envasos_filtres_norm(p_filtres jsonb)
returns jsonb
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_f      jsonb := coalesce(p_filtres, '{}'::jsonb);
  v_k      text;
  v_v      jsonb;
  v_out    jsonb := '{}'::jsonb;
  v_txt    text[];
  v_uuid   uuid[];
  v_desde  date;
  v_hasta  date;
  v_cerca  text;
begin
  if jsonb_typeof(v_f) <> 'object' then
    raise exception 'filtre_invalid: els filtres han de ser un objecte' using errcode = '22023';
  end if;

  for v_k, v_v in select j.key, j.value from jsonb_each(v_f) j loop
    if v_k not in ('estat', 'propietari', 'entitat', 'ofertant', 'producte', 'desde', 'hasta', 'cerca') then
      raise exception 'filtre_desconegut: %', v_k using errcode = '22023';
    end if;
    if v_k in ('desde', 'hasta', 'cerca') then
      if jsonb_typeof(v_v) not in ('string', 'null') then
        raise exception 'filtre_invalid: % ha de ser un text', v_k using errcode = '22023';
      end if;
    else
      if jsonb_typeof(v_v) not in ('array', 'null') then
        raise exception 'filtre_invalid: % ha de ser una llista', v_k using errcode = '22023';
      end if;
      if jsonb_typeof(v_v) = 'array'
         and exists (select 1 from jsonb_array_elements(v_v) e
                      where jsonb_typeof(e) not in ('string', 'null')) then
        raise exception 'filtre_invalid: % ha de ser una llista de textos', v_k using errcode = '22023';
      end if;
    end if;
  end loop;

  -- Listas de uuid (null = sin valor), en su forma canónica y sin repetidos.
  for v_k in select unnest(array['entitat', 'ofertant']) loop
    if jsonb_typeof(v_f->v_k) = 'array' and jsonb_array_length(v_f->v_k) > 0 then
      begin
        select array_agg(distinct x::uuid) into v_uuid from jsonb_array_elements_text(v_f->v_k) x;
      exception when invalid_text_representation then
        raise exception 'filtre_invalid: % ha de ser una llista d''identificadors', v_k using errcode = '22023';
      end;
      v_out := v_out || jsonb_build_object(v_k, to_jsonb(v_uuid));
    end if;
  end loop;
  -- Fechas (antes que las listas cerradas, como hasta hoy).
  begin
    v_desde := nullif(btrim(v_f->>'desde'), '')::date;
    v_hasta := nullif(btrim(v_f->>'hasta'), '')::date;
  exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
    raise exception 'filtre_invalid: data incorrecta' using errcode = '22023';
  end;
  -- Listas de texto.
  for v_k in select unnest(array['estat', 'propietari', 'producte']) loop
    if jsonb_typeof(v_f->v_k) = 'array' and jsonb_array_length(v_f->v_k) > 0 then
      select array_agg(distinct x) into v_txt from jsonb_array_elements_text(v_f->v_k) x;
      if v_k = 'estat' then
        -- `per_retornar` (el filtro de la pantalla de hoy) = pendent + parcial.
        if array_position(v_txt, 'per_retornar') is not null then
          select array_agg(distinct x) into v_txt
            from unnest(array_remove(v_txt, 'per_retornar') || array['pendent', 'parcial']) x;
        end if;
        if array_position(v_txt, null) is not null
           or not (v_txt <@ array['pendent', 'parcial', 'retornat', 'sense_recompte']) then
          raise exception 'estat_invalid: %', array_to_string(v_txt, ',', 'null') using errcode = '22023';
        end if;
      end if;
      if v_k = 'propietari'
         and (array_position(v_txt, null) is not null or not (v_txt <@ array['ofertant', 'fundacio'])) then
        raise exception 'propietari_invalid: %', array_to_string(v_txt, ',', 'null') using errcode = '22023';
      end if;
      v_out := v_out || jsonb_build_object(v_k, to_jsonb(v_txt));
    end if;
  end loop;

  if v_desde is not null and v_hasta is not null and v_desde > v_hasta then
    raise exception 'rang_invertit: la data inicial es posterior a la final' using errcode = '22023';
  end if;
  if v_desde is not null then v_out := v_out || jsonb_build_object('desde', v_desde); end if;
  if v_hasta is not null then v_out := v_out || jsonb_build_object('hasta', v_hasta); end if;
  v_cerca := nullif(btrim(coalesce(v_f->>'cerca', '')), '');
  if v_cerca is not null then
    v_out := v_out || jsonb_build_object('cerca', v_cerca);
  end if;
  return v_out;
end;
$$;

revoke execute on function public.envasos_filtres_norm(jsonb) from public, anon, authenticated;
grant execute on function public.envasos_filtres_norm(jsonb) to service_role;

-- ═══ 2. La fila, con `falla` ═══════════════════════════════════════════════════════════════════
create or replace function public.envasos_files(p_filtres jsonb default '{}'::jsonb)
returns table (
  canalizacion_id        uuid,
  excedente_id           uuid,
  id_excedente           text,
  producto               text,
  data_recollida         date,
  propietari             text,
  ofertant_id            uuid,
  ofertant_nom           text,
  entitat_id             uuid,
  entitat_nom            text,
  lliurats               integer,
  retornats              integer,
  pendents               integer,
  envasos_retorn_previst date,
  envasos_observacions   text,
  estat                  text,
  endarrerit             boolean,
  falla                  text[]
)
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_f      jsonb := public.envasos_filtres_norm(p_filtres);
  v_desde  date := (v_f->>'desde')::date;
  v_hasta  date := (v_f->>'hasta')::date;
  v_cerca  text := v_f->>'cerca';
  v_hoy    date := (now() at time zone 'Europe/Madrid')::date;
  v_estats text[];
  v_props  text[];
  v_prods  text[];
  v_ents   uuid[];
  v_ofs    uuid[];
begin
  select array_agg(x)       into v_estats from jsonb_array_elements_text(coalesce(v_f->'estat', '[]')) x;
  select array_agg(x)       into v_props  from jsonb_array_elements_text(coalesce(v_f->'propietari', '[]')) x;
  select array_agg(x)       into v_prods  from jsonb_array_elements_text(coalesce(v_f->'producte', '[]')) x;
  select array_agg(x::uuid) into v_ents   from jsonb_array_elements_text(coalesce(v_f->'entitat', '[]')) x;
  select array_agg(x::uuid) into v_ofs    from jsonb_array_elements_text(coalesce(v_f->'ofertant', '[]')) x;
  if v_cerca is not null then
    v_cerca := public.unaccent(lower(v_cerca));
  end if;

  return query
  with base as (
    -- La regla de entrada de `envasos_seguiment` (20270623100000), sin tocar.
    select c.id                                                  as b_canal,
           c.excedente_id                                        as b_exc,
           e.id_excedente                                        as b_id_exc,
           e.producto                                            as b_prod,
           (coalesce(c.recollida_real_at, c.data_hora_recollida, c.created_at)
              at time zone 'Europe/Madrid')::date                as b_data,
           e.envasos_propietari                                  as b_prop,
           e.productor_id                                        as b_of,
           coalesce(nullif(btrim(p.empresa), ''), p.name)        as b_of_nom,
           c.entidad_id                                          as b_ent,
           en.nombre                                             as b_ent_nom,
           c.caixes_entregades                                   as b_lliurats,
           coalesce(c.caixes_retornades, 0)                      as b_retornats,
           c.envasos_retorn_previst                              as b_previst,
           c.envasos_observacions                                as b_obs,
           case when c.caixes_entregades is null then 'sense_recompte'
                when coalesce(c.caixes_retornades, 0) >= c.caixes_entregades then 'retornat'
                when coalesce(c.caixes_retornades, 0) > 0 then 'parcial'
                else 'pendent' end                               as b_estat
      from canalizaciones c
      join excedentes e on e.id = c.excedente_id
      left join productores p on p.id = e.productor_id
      left join entidades en on en.id = c.entidad_id
     where c.estado <> 'anulada'
       and e.retorn_envasos = 'Sí'
       and coalesce(c.caixes_entregades, 1) > 0
       and (c.recollida_registrada_at is not null
            or c.recollida_validada_at is not null
            or c.estado = 'conciliada'
            or coalesce(c.recollida_real_at, c.data_hora_recollida) <= now()
            or exists (select 1 from envasos_retorns r where r.canalizacion_id = c.id))
  )
  select b.b_canal, b.b_exc, b.b_id_exc, b.b_prod, b.b_data, b.b_prop, b.b_of, b.b_of_nom,
         b.b_ent, b.b_ent_nom, b.b_lliurats, b.b_retornats,
         case when b.b_lliurats is null then null else greatest(b.b_lliurats - b.b_retornats, 0) end,
         b.b_previst, b.b_obs, b.b_estat,
         (b.b_estat in ('pendent', 'parcial') and b.b_previst < v_hoy),
         array_remove(array[
           case when (v_desde is not null and b.b_data < v_desde)
                  or (v_hasta is not null and b.b_data > v_hasta)                 then 'periode' end,
           case when v_estats is not null and array_position(v_estats, b.b_estat) is null then 'estat' end,
           case when v_props  is not null and array_position(v_props, b.b_prop) is null   then 'propietari' end,
           case when v_ents   is not null and array_position(v_ents, b.b_ent) is null     then 'entitat' end,
           case when v_ofs    is not null and array_position(v_ofs, b.b_of) is null       then 'ofertant' end,
           case when v_prods  is not null and array_position(v_prods, b.b_prod) is null   then 'producte' end,
           case when v_cerca is not null
                 and strpos(public.unaccent(lower(concat_ws(' ', b.b_id_exc, b.b_prod, b.b_ent_nom,
                                                            b.b_of_nom))), v_cerca) = 0  then 'cerca' end
         ], null)
    from base b;
end;
$$;

revoke execute on function public.envasos_files(jsonb) from public, anon, authenticated;
grant execute on function public.envasos_files(jsonb) to service_role;

-- ═══ 3. `envasos_seguiment`: drop + create con `p_ordre` al final ══════════════════════════════
drop function if exists public.envasos_seguiment(jsonb, integer, integer);
-- Idempotente: si se vuelve a ejecutar, también la versión nueva.
drop function if exists public.envasos_seguiment(jsonb, integer, integer, text);

create function public.envasos_seguiment(p_filtres jsonb default '{}'::jsonb,
                                         p_limit integer default 25,
                                         p_offset integer default 0,
                                         p_ordre text default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_f   jsonb;
  v_o   text[];
  v_col text;
  v_dir text;
  v_res jsonb;
begin
  -- Permiso ANTES que la validación.
  if auth.uid() is not null and not public.es_intern() then
    raise exception 'Nomes l''equip veu el seguiment d''envasos' using errcode = '42501';
  end if;
  v_f := public.envasos_filtres_norm(p_filtres);
  if p_limit is null or p_limit < 1 or p_limit > 500 then
    raise exception 'limit_invalid: entre 1 i 500' using errcode = '22023';
  end if;
  if p_offset is null or p_offset < 0 then
    raise exception 'offset_invalid' using errcode = '22023';
  end if;
  v_o := public.ordre_llistat(p_ordre, array['producte', 'ofertant', 'entitat', 'data', 'lliurats',
                                             'retornats', 'pendents', 'previst', 'propietari', 'estat']);
  v_col := v_o[1];
  v_dir := v_o[2];

  with filtrat as materialized (
    select s.* from public.envasos_files(v_f) s where cardinality(s.falla) = 0
  ), k as (
    select f.*,
           case v_col
             when 'producte' then public.unaccent(lower(f.producto))
             when 'ofertant' then public.unaccent(lower(f.ofertant_nom))
             when 'entitat'  then public.unaccent(lower(f.entitat_nom))
           end as k_text,
           case v_col
             when 'lliurats'   then f.lliurats
             when 'retornats'  then f.retornats
             when 'pendents'   then f.pendents
             when 'propietari' then array_position(array['ofertant', 'fundacio'], f.propietari)
             when 'estat'      then array_position(array['pendent', 'parcial', 'sense_recompte', 'retornat'], f.estat)
           end::numeric as k_num,
           case v_col
             when 'data'    then f.data_recollida
             when 'previst' then f.envasos_retorn_previst
           end as k_data,
           -- El orden de hoy, que es también el desempate.
           case f.estat when 'pendent' then 0 when 'parcial' then 0
                        when 'sense_recompte' then 1 else 2 end as k_grup
      from filtrat f
  ), pagina as (
    select k.*,
           row_number() over (
             order by
               case when v_dir = 'asc'  then k.k_data end asc  nulls last,
               case when v_dir = 'desc' then k.k_data end desc nulls last,
               case when v_dir = 'asc'  then k.k_num  end asc  nulls last,
               case when v_dir = 'desc' then k.k_num  end desc nulls last,
               case when v_dir = 'asc'  then k.k_text end asc  nulls last,
               case when v_dir = 'desc' then k.k_text end desc nulls last,
               k.k_grup, k.envasos_retorn_previst asc nulls last, k.data_recollida desc,
               k.canalizacion_id) as ord
      from k
  )
  select jsonb_build_object(
           'total',  (select count(*) from filtrat),
           'totals', (select jsonb_build_object(
                               'lliurats',  coalesce(sum(filtrat.lliurats), 0),
                               'retornats', coalesce(sum(filtrat.retornats), 0),
                               'pendents',  coalesce(sum(filtrat.pendents), 0))
                        from filtrat),
           'files',  coalesce((
             select jsonb_agg(jsonb_build_object(
                      'canalizacion_id',        g.canalizacion_id,
                      'excedente_id',           g.excedente_id,
                      'id_excedente',           g.id_excedente,
                      'producto',               g.producto,
                      'data_recollida',         g.data_recollida,
                      'propietari',             g.propietari,
                      'ofertant_id',            g.ofertant_id,
                      'ofertant_nom',           g.ofertant_nom,
                      'entitat_id',             g.entitat_id,
                      'entitat_nom',            g.entitat_nom,
                      'lliurats',               g.lliurats,
                      'retornats',              g.retornats,
                      'pendents',               g.pendents,
                      'envasos_retorn_previst', g.envasos_retorn_previst,
                      'envasos_observacions',   g.envasos_observacions,
                      'estat',                  g.estat,
                      'endarrerit',             g.endarrerit,
                      'retorns', coalesce((
                        select jsonb_agg(jsonb_build_object(
                                 'id', r.id, 'quantitat', r.quantitat, 'data', r.data, 'nota', r.nota,
                                 'registrat_per', pf.nombre, 'created_at', r.created_at,
                                 'anulat_at', r.anulat_at, 'motiu_anulacio', r.motiu_anulacio)
                                 order by r.data, r.created_at)
                          from envasos_retorns r
                          left join perfiles pf on pf.id = r.registrat_per
                         where r.canalizacion_id = g.canalizacion_id), '[]'::jsonb))
                    order by g.ord)
               from (select * from pagina where pagina.ord > p_offset
                      order by pagina.ord limit p_limit) g), '[]'::jsonb))
    into v_res;

  return v_res;
end;
$$;

revoke execute on function public.envasos_seguiment(jsonb, integer, integer, text) from public, anon;
grant execute on function public.envasos_seguiment(jsonb, integer, integer, text) to authenticated, service_role;

comment on function public.envasos_seguiment(jsonb, integer, integer, text) is
  'Envases pendientes de retorno (20270623100000; facetas y orden 20270627100100): página filtrada, total y totales. Solo equipo.';

-- ═══ 4. Facetas ═══════════════════════════════════════════════════════════════════════════════
create or replace function public.envasos_facetes(p_filtres jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_f   jsonb;
  v_res jsonb;
begin
  if auth.uid() is not null and not public.es_intern() then
    raise exception 'Nomes l''equip veu el seguiment d''envasos' using errcode = '42501';
  end if;
  v_f := public.envasos_filtres_norm(p_filtres);

  with b as materialized (
    select s.* from public.envasos_files(v_f) s where cardinality(s.falla) <= 1
  ), dims(dim) as (
    values ('estat'), ('propietari'), ('entitat'), ('ofertant'), ('producte')
  ), v as (
    select x.dim, x.valor, x.etiqueta
      from b
     cross join lateral (values
       ('estat',      b.estat,             b.estat),
       ('propietari', b.propietari,        b.propietari),
       ('entitat',    b.entitat_id::text,  b.entitat_nom),
       ('ofertant',   b.ofertant_id::text, b.ofertant_nom),
       ('producte',   b.producto,          b.producto)
     ) as x(dim, valor, etiqueta)
     where cardinality(b.falla) = 0 or b.falla[1] = x.dim
  ), g as (
    select v.dim, v.valor, max(v.etiqueta) as etiqueta, count(*) as n
      from v
     group by v.dim, v.valor
  ), sel as (
    select j.key as dim, e.valor
      from jsonb_each(v_f) j
     cross join lateral jsonb_array_elements_text(
             case when jsonb_typeof(j.value) = 'array' then j.value else '[]'::jsonb end) as e(valor)
  ), opcions as (
    select coalesce(g.dim, sel.dim) as dim,
           coalesce(g.valor, sel.valor) as valor,
           g.etiqueta,
           coalesce(g.n, 0) as n,
           (sel.dim is not null) as seleccionat
      from g
      full join sel on sel.dim = g.dim and sel.valor is not distinct from g.valor
  ), amb_etiqueta as (
    select o.dim, o.valor, o.n, o.seleccionat,
           coalesce(o.etiqueta,
             case when o.valor is not null then
               case o.dim
                 when 'entitat'  then (select en.nombre from entidades en where en.id::text = o.valor)
                 when 'ofertant' then (select coalesce(nullif(btrim(p.empresa), ''), p.name)
                                         from productores p where p.id::text = o.valor)
                 else o.valor
               end
             end) as etiqueta
      from opcions o
  )
  select jsonb_object_agg(d.dim, coalesce((
           select jsonb_agg(jsonb_build_object('valor', a.valor, 'etiqueta', a.etiqueta, 'n', a.n,
                                               'seleccionat', a.seleccionat)
                            order by public.unaccent(lower(a.etiqueta)) nulls last, a.valor nulls last)
             from amb_etiqueta a
            where a.dim = d.dim), '[]'::jsonb))
    into v_res
    from dims d;
  return v_res;
end;
$$;

revoke execute on function public.envasos_facetes(jsonb) from public, anon;
grant execute on function public.envasos_facetes(jsonb) to authenticated, service_role;

comment on function public.envasos_facetes(jsonb) is
  'Envases pendientes de retorno (20270627100100): contadores por opción de estat, propietari, entitat, ofertant y producte, cada dimensión con los demás filtros. Solo equipo.';

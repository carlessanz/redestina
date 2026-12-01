-- Sistema de filtros unificado (diciembre de 2026), 3 de 5: el listado de espigolades con panel de
-- facetas y orden por columna (patrón de 20270625100000_sortides_analisi.sql).
--
--   1. `espigolades_filtres_norm(p_filtres)` (interna): valida y normaliza.
--   2. `espigolades_files(p_filtres)` (interna, `security invoker`): UNA fila por oferta de tipo
--      espigolada con las mismas columnas que devolvía `espigolades_llistat` (20270624100000) y
--      `falla text[]` con las dimensiones que NO cumple, en este orden fijo:
--      `periode, projecte, responsable, productor, comarca, estat, participants, cerca`.
--      Sin filtro de `estat`, las `esborrany` y `cancelada` fallan `estat` (como hasta hoy quedaban
--      fuera): no salen en el listado, pero la faceta `estat` las cuenta para poder marcarlas.
--   3. `espigolades_llistat(p_filtres, p_limit, p_offset, p_ordre)`: drop + create con `p_ordre`
--      AL FINAL (default null). El publicado llama `{p_filtres, p_limit, p_offset}` por nombre.
--   4. `espigolades_facetes(p_filtres)` (nueva): `{<dim>: [{valor, etiqueta, n, kg, seleccionat}]}`
--      para projecte, responsable, productor, comarca, estat y participants (`kg` = Σ kg_total).
--
-- Filtros (`p_filtres`). Las MISMAS claves de hoy, aceptando varias opciones:
--   `desde`/`hasta` (sobre `data`), `projecte[]`, `responsable[]`, `productor[]` (uuid; `null` =
--   sin valor), `comarca[]` (texto; `null` = sin comarca), `estat[]` (cerrada: los nueve estados de
--   la oferta), `cerca` (sin acentos), `sense_participants` (boolean, como hoy) y la dimensión
--   cerrada nueva `participants[]` (`sense` · `amb`). `sense_participants: true` ≡
--   `participants: ["sense"]`; `false` ≡ `["amb"]`; las dos a la vez → `filtre_invalid`.
--
-- Orden (`p_ordre`): null = el de hoy (`data desc, id_excedente, excedente_id`, que es también el
-- desempate); o `<col>_(asc|desc)` con col ∈ data, producte, productor, lloc, kg, projecte,
-- participants, responsable, estat. `lloc` = municipio y comarca; `kg` = kg_total; `estat` por su
-- posición en el proceso. Nulos siempre al final.
--
-- Errores (22023, después del 42501): `filtre_invalid` (no es objeto) → `filtre_desconegut` o
-- `filtre_invalid` (forma; `sense_participants` no booleano; las dos claves de participantes) →
-- `filtre_invalid` (uuid o fecha mal formados) → `estat_invalid` → `participants_invalid` →
-- `rang_invertit` → `limit_invalid` → `offset_invalid` → `ordre_invalid`.
--
-- Solo lectura. Ninguna tabla nueva.

-- ═══ 1. Filtros ════════════════════════════════════════════════════════════════════════════════
create or replace function public.espigolades_filtres_norm(p_filtres jsonb)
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
    if v_k not in ('desde', 'hasta', 'projecte', 'responsable', 'productor', 'comarca', 'estat',
                   'cerca', 'sense_participants', 'participants') then
      raise exception 'filtre_desconegut: %', v_k using errcode = '22023';
    end if;
    if v_k in ('desde', 'hasta', 'cerca') then
      if jsonb_typeof(v_v) not in ('string', 'null') then
        raise exception 'filtre_invalid: % ha de ser un text', v_k using errcode = '22023';
      end if;
    elsif v_k = 'sense_participants' then
      if jsonb_typeof(v_v) not in ('boolean', 'null') then
        raise exception 'filtre_invalid: sense_participants ha de ser true o false' using errcode = '22023';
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
  if jsonb_typeof(v_f->'sense_participants') = 'boolean'
     and jsonb_typeof(v_f->'participants') = 'array' and jsonb_array_length(v_f->'participants') > 0 then
    raise exception 'filtre_invalid: participants i sense_participants alhora' using errcode = '22023';
  end if;

  for v_k in select unnest(array['projecte', 'responsable', 'productor']) loop
    if jsonb_typeof(v_f->v_k) = 'array' and jsonb_array_length(v_f->v_k) > 0 then
      begin
        select array_agg(distinct x::uuid) into v_uuid from jsonb_array_elements_text(v_f->v_k) x;
      exception when invalid_text_representation then
        raise exception 'filtre_invalid: % ha de ser una llista d''identificadors', v_k using errcode = '22023';
      end;
      v_out := v_out || jsonb_build_object(v_k, to_jsonb(v_uuid));
    end if;
  end loop;
  begin
    v_desde := nullif(btrim(v_f->>'desde'), '')::date;
    v_hasta := nullif(btrim(v_f->>'hasta'), '')::date;
  exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
    raise exception 'filtre_invalid: data incorrecta' using errcode = '22023';
  end;

  for v_k in select unnest(array['comarca', 'estat', 'participants']) loop
    if jsonb_typeof(v_f->v_k) = 'array' and jsonb_array_length(v_f->v_k) > 0 then
      select array_agg(distinct x) into v_txt from jsonb_array_elements_text(v_f->v_k) x;
      if v_k = 'estat'
         and (array_position(v_txt, null) is not null
              or not (v_txt <@ array['esborrany', 'borrador', 'publicada', 'pendent_validacio', 'parcial',
                                     'bloqueada', 'cerrada', 'no_colocada', 'cancelada'])) then
        raise exception 'estat_invalid: %', array_to_string(v_txt, ',', 'null') using errcode = '22023';
      end if;
      if v_k = 'participants'
         and (array_position(v_txt, null) is not null or not (v_txt <@ array['sense', 'amb'])) then
        raise exception 'participants_invalid: %', array_to_string(v_txt, ',', 'null') using errcode = '22023';
      end if;
      v_out := v_out || jsonb_build_object(v_k, to_jsonb(v_txt));
    end if;
  end loop;
  -- El booleano de hoy, traducido a la dimensión cerrada.
  if jsonb_typeof(v_f->'sense_participants') = 'boolean' then
    v_out := v_out || jsonb_build_object('participants',
               case when (v_f->>'sense_participants')::boolean then '["sense"]'::jsonb else '["amb"]'::jsonb end);
  end if;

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

revoke execute on function public.espigolades_filtres_norm(jsonb) from public, anon, authenticated;
grant execute on function public.espigolades_filtres_norm(jsonb) to service_role;

-- ═══ 2. La fila, con `falla` ═══════════════════════════════════════════════════════════════════
create or replace function public.espigolades_files(p_filtres jsonb default '{}'::jsonb)
returns table (
  excedente_id           uuid,
  id_excedente           text,
  estado                 text,
  origen                 text,
  data                   date,
  productor_id           uuid,
  productor_nom          text,
  producto               text,
  variedad               text,
  municipi_ine           text,
  municipi               text,
  comarca                text,
  kg_total               numeric,
  kg_canalitzats         numeric,
  kg_conciliats          numeric,
  projecte_id            uuid,
  projecte_codi          text,
  projecte_nom           text,
  projecte_actiu         boolean,
  entitat_social_id      uuid,
  entitat_social_nom     text,
  participants_totals    integer,
  participants_nous      integer,
  participants_homes     integer,
  participants_dones     integer,
  observacions           text,
  dades_actualitzades_at timestamptz,
  responsable_id         uuid,
  responsable_nom        text,
  jornada_heretada       jsonb,
  sortides               jsonb,
  falla                  text[]
)
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_f      jsonb := public.espigolades_filtres_norm(p_filtres);
  v_desde  date := (v_f->>'desde')::date;
  v_hasta  date := (v_f->>'hasta')::date;
  v_cerca  text := v_f->>'cerca';
  v_projs  uuid[];
  v_resps  uuid[];
  v_prods  uuid[];
  v_coms   text[];
  v_estats text[];
  v_parts  text[];
begin
  select array_agg(x::uuid) into v_projs  from jsonb_array_elements_text(coalesce(v_f->'projecte', '[]')) x;
  select array_agg(x::uuid) into v_resps  from jsonb_array_elements_text(coalesce(v_f->'responsable', '[]')) x;
  select array_agg(x::uuid) into v_prods  from jsonb_array_elements_text(coalesce(v_f->'productor', '[]')) x;
  select array_agg(x)       into v_coms   from jsonb_array_elements_text(coalesce(v_f->'comarca', '[]')) x;
  select array_agg(x)       into v_estats from jsonb_array_elements_text(coalesce(v_f->'estat', '[]')) x;
  select array_agg(x)       into v_parts  from jsonb_array_elements_text(coalesce(v_f->'participants', '[]')) x;
  if v_cerca is not null then
    v_cerca := public.unaccent(lower(v_cerca));
  end if;

  return query
  with sortides as (
    select s.*
      from public.sortides_base(p_tipus_operacio => 'espigolada') s
  ), per_oferta as (
    select s.excedente_id                                                 as po_exc,
           min(s.data_sortida)                                            as po_primera,
           coalesce(sum(s.kg_sortida), 0)                                 as po_kg_canal,
           coalesce(sum(s.kg_recollits) filter (where s.estat = 'conciliada'), 0) as po_kg_conc,
           jsonb_agg(jsonb_build_object(
             'canalizacion_id', s.canalizacion_id,
             'entitat_id',      s.entidad_id,
             'entitat_nom',     s.entidad_nom,
             'data',            s.data_sortida,
             'kg',              s.kg_sortida,
             'kg_recollits',    s.kg_recollits,
             'modalitat',       s.modalitat,
             'estat',           s.estat,
             'albara_ent',      s.albara_ent,
             'albara_rec',      s.albara_rec)
             order by s.data_sortida, s.entidad_nom, s.canalizacion_id)     as po_sortides
      from sortides s
     group by s.excedente_id
  ), base as (
    -- La fila de `espigolades_llistat` (20270624100000), sin tocar.
    select e.id                                                           as b_exc,
           e.id_excedente                                                 as b_id_exc,
           e.estado                                                       as b_estado,
           e.origen                                                       as b_origen,
           coalesce(po.po_primera, es.fecha, e.disponible_desde,
                    (e.created_at at time zone 'Europe/Madrid')::date)    as b_data,
           e.productor_id                                                 as b_prod,
           coalesce(nullif(btrim(p.empresa), ''), p.name)                 as b_prod_nom,
           e.producto                                                     as b_producto,
           e.variedad                                                     as b_variedad,
           coalesce(e.municipi_ine, p.municipio_ine)                      as b_ine,
           m.nom                                                          as b_municipi,
           coalesce(nullif(e.comarca, ''), nullif(p.area_geografica, '')) as b_comarca,
           e.kg_total                                                     as b_kg_total,
           coalesce(po.po_kg_canal, 0)                                    as b_kg_canal,
           coalesce(po.po_kg_conc, 0)                                     as b_kg_conc,
           d.projecte_id                                                  as b_proj,
           pr.codi                                                        as b_proj_codi,
           pr.nom                                                         as b_proj_nom,
           pr.actiu                                                       as b_proj_actiu,
           d.entitat_social_id                                            as b_ent,
           en.nombre                                                      as b_ent_nom,
           d.participants_totals                                          as b_pt,
           d.participants_nous                                            as b_pn,
           d.participants_homes                                           as b_ph,
           d.participants_dones                                           as b_pd,
           d.observacions                                                 as b_obs,
           d.actualitzat_at                                               as b_act,
           e.responsable_id                                               as b_resp,
           coalesce(nullif(btrim(rp.nombre), ''), rp.email)               as b_resp_nom,
           case when es.id is not null then
             jsonb_build_object('id', es.id, 'fecha', es.fecha, 'estado', es.estado,
                                'num_voluntarios', es.num_voluntarios) end as b_jornada,
           coalesce(po.po_sortides, '[]'::jsonb)                          as b_sortides
      from excedentes e
      left join productores p             on p.id = e.productor_id
      left join municipios m              on m.codi_ine = coalesce(e.municipi_ine, p.municipio_ine)
      left join espigoladas es            on es.id = e.espigolada_id
      left join espigolada_dades d        on d.excedente_id = e.id
      left join projectes_subvencions pr  on pr.id = d.projecte_id
      left join entidades en              on en.id = d.entitat_social_id
      left join perfiles rp               on rp.id = e.responsable_id
      left join per_oferta po             on po.po_exc = e.id
     where e.tipus_operacio = 'espigolada'
  )
  select b.b_exc, b.b_id_exc, b.b_estado, b.b_origen, b.b_data, b.b_prod, b.b_prod_nom,
         b.b_producto, b.b_variedad, b.b_ine, b.b_municipi, b.b_comarca, b.b_kg_total,
         b.b_kg_canal, b.b_kg_conc, b.b_proj, b.b_proj_codi, b.b_proj_nom, b.b_proj_actiu,
         b.b_ent, b.b_ent_nom, b.b_pt, b.b_pn, b.b_ph, b.b_pd, b.b_obs, b.b_act,
         b.b_resp, b.b_resp_nom, b.b_jornada, b.b_sortides,
         array_remove(array[
           case when (v_desde is not null and b.b_data < v_desde)
                  or (v_hasta is not null and b.b_data > v_hasta)                  then 'periode' end,
           case when v_projs is not null and array_position(v_projs, b.b_proj) is null     then 'projecte' end,
           case when v_resps is not null and array_position(v_resps, b.b_resp) is null     then 'responsable' end,
           case when v_prods is not null and array_position(v_prods, b.b_prod) is null     then 'productor' end,
           case when v_coms  is not null and array_position(v_coms, b.b_comarca) is null   then 'comarca' end,
           -- Sin filtro de estado, las esborrany y cancelada no entran (como siempre).
           case when (v_estats is null and b.b_estado in ('esborrany', 'cancelada'))
                  or (v_estats is not null and array_position(v_estats, b.b_estado) is null) then 'estat' end,
           case when v_parts is not null
                 and array_position(v_parts, case when b.b_pt is null then 'sense' else 'amb' end) is null
                                                                                    then 'participants' end,
           case when v_cerca is not null
                 and strpos(public.unaccent(lower(concat_ws(' ', b.b_id_exc, b.b_producto, b.b_variedad,
                        b.b_prod_nom, b.b_municipi, b.b_proj_codi, b.b_proj_nom,
                        b.b_ent_nom, b.b_resp_nom))), v_cerca) = 0                then 'cerca' end
         ], null)
    from base b;
end;
$$;

revoke execute on function public.espigolades_files(jsonb) from public, anon, authenticated;
grant execute on function public.espigolades_files(jsonb) to service_role;

-- ═══ 3. `espigolades_llistat`: drop + create con `p_ordre` al final ════════════════════════════
drop function if exists public.espigolades_llistat(jsonb, integer, integer);
-- Idempotente: si se vuelve a ejecutar, también la versión nueva.
drop function if exists public.espigolades_llistat(jsonb, integer, integer, text);

create function public.espigolades_llistat(p_filtres jsonb default '{}'::jsonb,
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
    raise exception 'Nomes l''equip veu el llistat d''espigolades' using errcode = '42501';
  end if;
  v_f := public.espigolades_filtres_norm(p_filtres);
  if p_limit is null or p_limit < 1 or p_limit > 500 then
    raise exception 'limit_invalid: entre 1 i 500' using errcode = '22023';
  end if;
  if p_offset is null or p_offset < 0 then
    raise exception 'offset_invalid' using errcode = '22023';
  end if;
  v_o := public.ordre_llistat(p_ordre, array['data', 'producte', 'productor', 'lloc', 'kg', 'projecte',
                                             'participants', 'responsable', 'estat']);
  v_col := v_o[1];
  v_dir := v_o[2];

  with filtrat as materialized (
    select s.* from public.espigolades_files(v_f) s where cardinality(s.falla) = 0
  ), k as (
    select f.*,
           case v_col
             when 'producte'    then public.unaccent(lower(nullif(concat_ws(' ', f.producto, f.variedad), '')))
             when 'productor'   then public.unaccent(lower(f.productor_nom))
             when 'lloc'        then public.unaccent(lower(nullif(concat_ws(' ', f.municipi, f.comarca), '')))
             when 'projecte'    then public.unaccent(lower(nullif(concat_ws(' · ', f.projecte_codi, f.projecte_nom), '')))
             when 'responsable' then public.unaccent(lower(f.responsable_nom))
           end as k_text,
           case v_col
             when 'kg'           then f.kg_total
             when 'participants' then f.participants_totals
             when 'estat'        then array_position(array['esborrany', 'borrador', 'pendent_validacio', 'publicada',
                                                           'parcial', 'bloqueada', 'no_colocada', 'cerrada',
                                                           'cancelada'], f.estado)
           end::numeric as k_num,
           case when v_col = 'data' then f.data end as k_data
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
               k.data desc, k.id_excedente, k.excedente_id) as ord
      from k
  )
  select jsonb_build_object(
           'total',  (select count(*) from filtrat),
           'totals', (select jsonb_build_object(
                               'espigolades',         count(*),
                               'kg_total',            coalesce(sum(filtrat.kg_total), 0),
                               'kg_canalitzats',      coalesce(sum(filtrat.kg_canalitzats), 0),
                               'kg_conciliats',       coalesce(sum(filtrat.kg_conciliats), 0),
                               'participants_totals', coalesce(sum(filtrat.participants_totals), 0),
                               'participants_nous',   coalesce(sum(filtrat.participants_nous), 0),
                               'participants_homes',  coalesce(sum(filtrat.participants_homes), 0),
                               'participants_dones',  coalesce(sum(filtrat.participants_dones), 0),
                               'sense_participants',  count(*) filter (where filtrat.participants_totals is null))
                        from filtrat),
           'files',  coalesce((
             select jsonb_agg(to_jsonb(g) - 'falla' - 'ord' - 'k_text' - 'k_num' - 'k_data' order by g.ord)
               from (select * from pagina where pagina.ord > p_offset
                      order by pagina.ord limit p_limit) g), '[]'::jsonb))
    into v_res;

  return v_res;
end;
$$;

revoke execute on function public.espigolades_llistat(jsonb, integer, integer, text) from public, anon;
grant execute on function public.espigolades_llistat(jsonb, integer, integer, text) to authenticated, service_role;

comment on function public.espigolades_llistat(jsonb, integer, integer, text) is
  'Espigolades (20270624100000; facetas y orden 20270627100200): página filtrada con sus salidas, total y totales. Solo equipo.';

-- ═══ 4. Facetas ═══════════════════════════════════════════════════════════════════════════════
create or replace function public.espigolades_facetes(p_filtres jsonb default '{}'::jsonb)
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
    raise exception 'Nomes l''equip veu el llistat d''espigolades' using errcode = '42501';
  end if;
  v_f := public.espigolades_filtres_norm(p_filtres);

  with b as materialized (
    select s.excedente_id, s.estado, s.productor_id, s.productor_nom, s.comarca, s.kg_total,
           s.projecte_id, s.projecte_codi, s.projecte_nom, s.responsable_id, s.responsable_nom,
           s.participants_totals, s.falla
      from public.espigolades_files(v_f) s where cardinality(s.falla) <= 1
  ), dims(dim) as (
    values ('projecte'), ('responsable'), ('productor'), ('comarca'), ('estat'), ('participants')
  ), v as (
    select x.dim, x.valor, x.etiqueta, b.kg_total
      from b
     cross join lateral (values
       ('projecte',     b.projecte_id::text,    nullif(concat_ws(' · ', b.projecte_codi, b.projecte_nom), '')),
       ('responsable',  b.responsable_id::text, b.responsable_nom),
       ('productor',    b.productor_id::text,   b.productor_nom),
       ('comarca',      b.comarca,              b.comarca),
       ('estat',        b.estado,               b.estado),
       ('participants', case when b.participants_totals is null then 'sense' else 'amb' end,
                        case when b.participants_totals is null then 'sense' else 'amb' end)
     ) as x(dim, valor, etiqueta)
     where cardinality(b.falla) = 0 or b.falla[1] = x.dim
  ), g as (
    select v.dim, v.valor, max(v.etiqueta) as etiqueta, count(*) as n,
           coalesce(sum(v.kg_total), 0) as kg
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
           coalesce(g.kg, 0) as kg,
           (sel.dim is not null) as seleccionat
      from g
      full join sel on sel.dim = g.dim and sel.valor is not distinct from g.valor
  ), amb_etiqueta as (
    select o.dim, o.valor, o.n, o.kg, o.seleccionat,
           coalesce(o.etiqueta,
             case when o.valor is not null then
               case o.dim
                 when 'projecte'    then (select concat_ws(' · ', ps.codi, ps.nom)
                                            from projectes_subvencions ps where ps.id::text = o.valor)
                 when 'responsable' then (select coalesce(nullif(btrim(rp.nombre), ''), rp.email)
                                            from perfiles rp where rp.id::text = o.valor)
                 when 'productor'   then (select coalesce(nullif(btrim(p.empresa), ''), p.name)
                                            from productores p where p.id::text = o.valor)
                 else o.valor
               end
             end) as etiqueta
      from opcions o
  )
  select jsonb_object_agg(d.dim, coalesce((
           select jsonb_agg(jsonb_build_object('valor', a.valor, 'etiqueta', a.etiqueta, 'n', a.n,
                                               'kg', a.kg, 'seleccionat', a.seleccionat)
                            order by public.unaccent(lower(a.etiqueta)) nulls last, a.valor nulls last)
             from amb_etiqueta a
            where a.dim = d.dim), '[]'::jsonb))
    into v_res
    from dims d;
  return v_res;
end;
$$;

revoke execute on function public.espigolades_facetes(jsonb) from public, anon;
grant execute on function public.espigolades_facetes(jsonb) to authenticated, service_role;

comment on function public.espigolades_facetes(jsonb) is
  'Espigolades (20270627100200): contadores por opción de projecte, responsable, productor, comarca, estat y participants, cada dimensión con los demás filtros. Solo equipo.';

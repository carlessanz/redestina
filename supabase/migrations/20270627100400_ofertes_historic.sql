-- Sistema de filtros unificado (diciembre de 2026), 5 de 5: el HISTÒRIC de ofertas del equipo
-- (cerradas y canceladas) pasa a una RPC con facetas y orden por columna.
--
-- Hasta hoy `OffersList` hacía tres consultas PostgREST directas a `excedentes`: la página (con
-- `.in('estado')`, `.eq` por filtro, `.or` para modalidad y texto, `gte/lt` sobre `tancada_at`),
-- los kilos canalizados de esa página y las opciones de los desplegables con un tope de 1.000
-- filas (`TOPE_OPCIONS_HISTORIC`): con más ofertas cerradas, los desplegables mentían. Ahora:
--
--   1. `ofertes_historic_filtres_norm(p_filtres)` (interna): valida y normaliza.
--   2. `ofertes_historic_files(p_filtres)` (interna, `security invoker`): una fila tipada por oferta
--      `cerrada`/`cancelada` con lo que hace falta para filtrar, contar y ordenar, y `falla text[]`
--      (orden fijo: `periode, estat, producte, productor, modalitat, tipus_operacio, comarca, cerca`).
--   3. `ofertes_historic_llistat(p_filtres, p_ordre, p_limit, p_offset)` → `{total,
--      total_sense_filtres, totals, files}`. Cada fila es la de `select('*, productores(name,
--      empresa)')` de hoy (TODAS las columnas de `excedentes`, que el equipo ya lee enteras) más
--      `kg_canalitzats` (Σ `kg_confirmados` de las canalizaciones no anuladas, lo que calculaba
--      `kgPerOferta`) y `zona` (comarca efectiva: la de la oferta o, si no, la del productor).
--   4. `ofertes_historic_facetes(p_filtres)` → `{<dim>: [{valor, etiqueta, n, kg, seleccionat}]}`
--      para estat, producte, productor, modalitat, tipus_operacio y comarca (`kg` = Σ kg_total).
--      `modalitat` es MULTIVALOR: una oferta cuenta en cada una de sus modalidades.
--
-- Filtros (`p_filtres`; ausente, null o lista vacía = sin filtro):
--   `estat[]` (cerrada: cerrada · cancelada), `producte[]` (texto; `null` = sin producto),
--   `productor[]` (uuid; `null` = sin productor), `modalitat[]` (cerrada: donacio · venda ·
--   maquila; `null` = sin modalidad; una oferta pasa si tiene ALGUNA de las marcadas, con la regla
--   de `modalitatsOferta`: la lista `modalitats` o, si está vacía, la `modalitat` de siempre),
--   `tipus_operacio[]` (cerrada: excedent · espigolada), `comarca[]` (texto, comarca efectiva;
--   `null` = sin comarca), `desde`/`hasta` (DÍA de `tancada_at` en Europe/Madrid, inclusivos; una
--   cancelada no tiene `tancada_at` y con un rango puesto no sale, como hoy) y `cerca` (sin
--   acentos: referencia, producto, variedad y —nuevo— ofertante).
--
-- Orden (`p_ordre`): null = `tancada_desc`; `recent`/`antiga` (los del desplegable de hoy) =
-- `tancada_desc`/`tancada_asc`; o `<col>_(asc|desc)` con col ∈ tancada, disponibilitat, ofertant,
-- producte, kg (kg_total), progres (kg_canalitzats / kg_total; sin kg_total, null) y estat (por
-- posición en el proceso). `tancada` desempata por `created_at` en el mismo sentido (como hoy).
-- Nulos siempre al final; desempate fijo: `tancada_at desc nulls last, created_at desc, id`.
--
-- Errores (22023, después del 42501): `filtre_invalid` (no es objeto) → `filtre_desconegut: <clau>`
-- o `filtre_invalid` (forma) → `filtre_invalid` (uuid o fecha) → `estat_invalid` →
-- `modalitat_invalida` → `tipus_operacio_invalid` → `rang_invertit` → `limit_invalid` (1-1000) →
-- `offset_invalid` → `ordre_invalid`.
--
-- Solo equipo (`es_intern()`), solo lectura. El frontend publicado no la usa (sigue con PostgREST).

-- ═══ 1. Filtros ════════════════════════════════════════════════════════════════════════════════
create or replace function public.ofertes_historic_filtres_norm(p_filtres jsonb)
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
    if v_k not in ('estat', 'producte', 'productor', 'modalitat', 'tipus_operacio', 'comarca',
                   'desde', 'hasta', 'cerca') then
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

  if jsonb_typeof(v_f->'productor') = 'array' and jsonb_array_length(v_f->'productor') > 0 then
    begin
      select array_agg(distinct x::uuid) into v_uuid from jsonb_array_elements_text(v_f->'productor') x;
    exception when invalid_text_representation then
      raise exception 'filtre_invalid: productor ha de ser una llista d''identificadors' using errcode = '22023';
    end;
    v_out := v_out || jsonb_build_object('productor', to_jsonb(v_uuid));
  end if;
  begin
    v_desde := nullif(btrim(v_f->>'desde'), '')::date;
    v_hasta := nullif(btrim(v_f->>'hasta'), '')::date;
  exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
    raise exception 'filtre_invalid: data incorrecta' using errcode = '22023';
  end;

  for v_k in select unnest(array['estat', 'modalitat', 'tipus_operacio', 'producte', 'comarca']) loop
    if jsonb_typeof(v_f->v_k) = 'array' and jsonb_array_length(v_f->v_k) > 0 then
      select array_agg(distinct x) into v_txt from jsonb_array_elements_text(v_f->v_k) x;
      if v_k = 'estat'
         and (array_position(v_txt, null) is not null or not (v_txt <@ array['cerrada', 'cancelada'])) then
        raise exception 'estat_invalid: %', array_to_string(v_txt, ',', 'null') using errcode = '22023';
      end if;
      if v_k = 'modalitat'
         and not (array_remove(v_txt, null) <@ array['donacio', 'venda', 'maquila']) then
        raise exception 'modalitat_invalida: %', array_to_string(v_txt, ',', 'null') using errcode = '22023';
      end if;
      if v_k = 'tipus_operacio'
         and (array_position(v_txt, null) is not null or not (v_txt <@ array['excedent', 'espigolada'])) then
        raise exception 'tipus_operacio_invalid: %', array_to_string(v_txt, ',', 'null') using errcode = '22023';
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

revoke execute on function public.ofertes_historic_filtres_norm(jsonb) from public, anon, authenticated;
grant execute on function public.ofertes_historic_filtres_norm(jsonb) to service_role;

-- ═══ 2. La fila tipada, con `falla` ════════════════════════════════════════════════════════════
create or replace function public.ofertes_historic_files(p_filtres jsonb default '{}'::jsonb)
returns table (
  excedente_id     uuid,
  id_excedente     text,
  estado           text,
  producto         text,
  variedad         text,
  productor_id     uuid,
  productor_nom    text,
  modalitats       text[],
  tipus_operacio   text,
  zona             text,
  disponible_hasta date,
  tancada_at       timestamptz,
  created_at       timestamptz,
  kg_total         numeric,
  kg_canalitzats   numeric,
  falla            text[]
)
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_f      jsonb := public.ofertes_historic_filtres_norm(p_filtres);
  v_desde  date := (v_f->>'desde')::date;
  v_hasta  date := (v_f->>'hasta')::date;
  v_cerca  text := v_f->>'cerca';
  v_estats text[];
  v_prods  text[];
  v_ofs    uuid[];
  v_mods   text[];
  v_tipus  text[];
  v_coms   text[];
begin
  select array_agg(x)       into v_estats from jsonb_array_elements_text(coalesce(v_f->'estat', '[]')) x;
  select array_agg(x)       into v_prods  from jsonb_array_elements_text(coalesce(v_f->'producte', '[]')) x;
  select array_agg(x::uuid) into v_ofs    from jsonb_array_elements_text(coalesce(v_f->'productor', '[]')) x;
  select array_agg(x)       into v_mods   from jsonb_array_elements_text(coalesce(v_f->'modalitat', '[]')) x;
  select array_agg(x)       into v_tipus  from jsonb_array_elements_text(coalesce(v_f->'tipus_operacio', '[]')) x;
  select array_agg(x)       into v_coms   from jsonb_array_elements_text(coalesce(v_f->'comarca', '[]')) x;
  if v_cerca is not null then
    v_cerca := public.unaccent(lower(v_cerca));
  end if;

  return query
  with kg as (
    select c.excedente_id as kg_exc, sum(c.kg_confirmados) as kg_canal
      from canalizaciones c
      join excedentes e2 on e2.id = c.excedente_id
     where e2.estado in ('cerrada', 'cancelada')
       and c.estado <> 'anulada'
     group by c.excedente_id
  ), b as (
    select e.id                                                     as b_id,
           e.id_excedente                                           as b_ref,
           e.estado                                                 as b_estado,
           e.producto                                               as b_prod,
           e.variedad                                               as b_var,
           e.productor_id                                           as b_of,
           coalesce(nullif(p.empresa, ''), nullif(p.name, ''))      as b_of_nom,
           -- `modalitatsOferta()` del frontend: la lista o, si está vacía, la de siempre; «totes» = las tres.
           (select coalesce(array_agg(m order by array_position(array['donacio', 'venda', 'maquila'], m)), '{}')
              from unnest(array['donacio', 'venda', 'maquila']) m
             where m = any (case when cardinality(e.modalitats) > 0 then e.modalitats else array[e.modalitat] end)
                or 'totes' = any (case when cardinality(e.modalitats) > 0 then e.modalitats else array[e.modalitat] end)
           )                                                        as b_mods,
           e.tipus_operacio                                         as b_tipus,
           coalesce(nullif(e.comarca, ''), nullif(p.area_geografica, '')) as b_zona,
           e.disponible_hasta                                       as b_disp,
           e.tancada_at                                             as b_tancada,
           e.created_at                                             as b_created,
           e.kg_total                                               as b_kg,
           coalesce(kg.kg_canal, 0)                                 as b_kg_canal
      from excedentes e
      left join productores p on p.id = e.productor_id
      left join kg on kg.kg_exc = e.id
     where e.estado in ('cerrada', 'cancelada')
  )
  select b.b_id, b.b_ref, b.b_estado, b.b_prod, b.b_var, b.b_of, b.b_of_nom, b.b_mods, b.b_tipus,
         b.b_zona, b.b_disp, b.b_tancada, b.b_created, b.b_kg, b.b_kg_canal,
         array_remove(array[
           case when (v_desde is not null or v_hasta is not null)
                 and (b.b_tancada is null
                      or (v_desde is not null and (b.b_tancada at time zone 'Europe/Madrid')::date < v_desde)
                      or (v_hasta is not null and (b.b_tancada at time zone 'Europe/Madrid')::date > v_hasta))
                                                                                    then 'periode' end,
           case when v_estats is not null and array_position(v_estats, b.b_estado) is null  then 'estat' end,
           case when v_prods  is not null and array_position(v_prods, b.b_prod) is null     then 'producte' end,
           case when v_ofs    is not null and array_position(v_ofs, b.b_of) is null         then 'productor' end,
           case when v_mods   is not null
                 and not (b.b_mods && v_mods)
                 and not (cardinality(b.b_mods) = 0 and array_position(v_mods, null) is not null)
                                                                                    then 'modalitat' end,
           case when v_tipus  is not null and array_position(v_tipus, b.b_tipus) is null    then 'tipus_operacio' end,
           case when v_coms   is not null and array_position(v_coms, b.b_zona) is null      then 'comarca' end,
           case when v_cerca is not null
                 and strpos(public.unaccent(lower(concat_ws(' ', b.b_ref, b.b_prod, b.b_var, b.b_of_nom))),
                            v_cerca) = 0                                            then 'cerca' end
         ], null)
    from b;
end;
$$;

revoke execute on function public.ofertes_historic_files(jsonb) from public, anon, authenticated;
grant execute on function public.ofertes_historic_files(jsonb) to service_role;

-- ═══ 3. La página ══════════════════════════════════════════════════════════════════════════════
create or replace function public.ofertes_historic_llistat(
  p_filtres jsonb   default '{}'::jsonb,
  p_ordre   text    default null,
  p_limit   integer default 25,
  p_offset  integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_f     jsonb;
  v_ordre text;
  v_o     text[];
  v_col   text;
  v_dir   text;
  v_res   jsonb;
begin
  if auth.uid() is not null and not public.es_intern() then
    raise exception 'Nomes l''equip consulta l''historic d''ofertes' using errcode = '42501';
  end if;
  v_f := public.ofertes_historic_filtres_norm(p_filtres);
  if p_limit is null or p_limit < 1 or p_limit > 1000 then
    raise exception 'limit_invalid: entre 1 i 1000' using errcode = '22023';
  end if;
  if p_offset is null or p_offset < 0 then
    raise exception 'offset_invalid: ha de ser 0 o mes' using errcode = '22023';
  end if;
  v_ordre := case coalesce(p_ordre, 'tancada_desc')
               when 'recent' then 'tancada_desc'
               when 'antiga' then 'tancada_asc'
               else coalesce(p_ordre, 'tancada_desc')
             end;
  v_o := public.ordre_llistat(v_ordre, array['tancada', 'disponibilitat', 'ofertant', 'producte', 'kg',
                                             'progres', 'estat']);
  v_col := v_o[1];
  v_dir := v_o[2];

  with tot as materialized (
    select s.* from public.ofertes_historic_files(v_f) s
  ), b as (
    select tot.* from tot where cardinality(tot.falla) = 0
  ), k as (
    select b.*,
           case v_col
             when 'ofertant' then public.unaccent(lower(b.productor_nom))
             when 'producte' then public.unaccent(lower(nullif(concat_ws(' ', b.producto, b.variedad), '')))
           end as k_text,
           case v_col
             when 'kg'      then b.kg_total
             when 'progres' then case when b.kg_total > 0 then b.kg_canalitzats / b.kg_total end
             when 'estat'   then array_position(array['esborrany', 'borrador', 'pendent_validacio', 'publicada',
                                                      'parcial', 'bloqueada', 'no_colocada', 'cerrada',
                                                      'cancelada'], b.estado)
           end::numeric as k_num,
           case when v_col = 'disponibilitat' then b.disponible_hasta end as k_data,
           case when v_col = 'tancada' then b.tancada_at end as k_ts,
           case when v_col = 'tancada' then b.created_at end as k_ts2
      from b
  ), pagina as (
    select k.excedente_id, k.kg_canalitzats, k.zona,
           row_number() over (
             order by
               case when v_dir = 'asc'  then k.k_data end asc  nulls last,
               case when v_dir = 'desc' then k.k_data end desc nulls last,
               case when v_dir = 'asc'  then k.k_ts   end asc  nulls last,
               case when v_dir = 'desc' then k.k_ts   end desc nulls last,
               case when v_dir = 'asc'  then k.k_ts2  end asc  nulls last,
               case when v_dir = 'desc' then k.k_ts2  end desc nulls last,
               case when v_dir = 'asc'  then k.k_num  end asc  nulls last,
               case when v_dir = 'desc' then k.k_num  end desc nulls last,
               case when v_dir = 'asc'  then k.k_text end asc  nulls last,
               case when v_dir = 'desc' then k.k_text end desc nulls last,
               k.tancada_at desc nulls last, k.created_at desc, k.excedente_id) as ord
      from k
  ), trossos as (
    select pagina.* from pagina where pagina.ord > p_offset order by pagina.ord limit p_limit
  )
  select jsonb_build_object(
           'total',               (select count(*) from b),
           'total_sense_filtres', (select count(*) from tot),
           'totals', (select jsonb_build_object(
                               'ofertes',        count(*),
                               'kg_total',       coalesce(sum(b.kg_total), 0),
                               'kg_canalitzats', coalesce(sum(b.kg_canalitzats), 0))
                        from b),
           'files', coalesce((
             select jsonb_agg(
                      to_jsonb(e)
                      || jsonb_build_object(
                           'productores', case when p.id is not null then
                                            jsonb_build_object('name', p.name, 'empresa', p.empresa) end,
                           'kg_canalitzats', t.kg_canalitzats,
                           'zona', t.zona)
                      order by t.ord)
               from trossos t
               join excedentes e on e.id = t.excedente_id
               left join productores p on p.id = e.productor_id), '[]'::jsonb))
    into v_res;
  return v_res;
end;
$$;

revoke execute on function public.ofertes_historic_llistat(jsonb, text, integer, integer) from public, anon;
grant execute on function public.ofertes_historic_llistat(jsonb, text, integer, integer) to authenticated, service_role;

comment on function public.ofertes_historic_llistat(jsonb, text, integer, integer) is
  'Històric de ofertas del equipo (20270627100400): página filtrada (fila = excedente + productores + kg_canalitzats + zona), total, total sin filtros y totales. Solo equipo.';

-- ═══ 4. Facetas ═══════════════════════════════════════════════════════════════════════════════
create or replace function public.ofertes_historic_facetes(p_filtres jsonb default '{}'::jsonb)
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
    raise exception 'Nomes l''equip consulta l''historic d''ofertes' using errcode = '42501';
  end if;
  v_f := public.ofertes_historic_filtres_norm(p_filtres);

  with b as materialized (
    select s.* from public.ofertes_historic_files(v_f) s where cardinality(s.falla) <= 1
  ), dims(dim) as (
    values ('estat'), ('producte'), ('productor'), ('modalitat'), ('tipus_operacio'), ('comarca')
  ), v as (
    select x.dim, x.valor, x.etiqueta, b.kg_total
      from b
     cross join lateral (
       values ('estat',          b.estado,             b.estado),
              ('producte',       b.producto,           b.producto),
              ('productor',      b.productor_id::text, b.productor_nom),
              ('tipus_operacio', b.tipus_operacio,     b.tipus_operacio),
              ('comarca',        b.zona,               b.zona)
       union all
       -- Multivalor: una fila por modalidad (o una sin valor si no tiene ninguna).
       select 'modalitat', m, m
         from unnest(case when cardinality(b.modalitats) > 0 then b.modalitats else array[null::text] end) m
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
                 when 'productor' then (select coalesce(nullif(p.empresa, ''), nullif(p.name, ''))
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

revoke execute on function public.ofertes_historic_facetes(jsonb) from public, anon;
grant execute on function public.ofertes_historic_facetes(jsonb) to authenticated, service_role;

comment on function public.ofertes_historic_facetes(jsonb) is
  'Històric de ofertas (20270627100400): contadores por opción de estat, producte, productor, modalitat (multivalor), tipus_operacio y comarca, cada dimensión con los demás filtros. Solo equipo.';

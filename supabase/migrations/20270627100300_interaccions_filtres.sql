-- Sistema de filtros unificado (diciembre de 2026), 4 de 5: «Interaccions i seguiment» con panel de
-- facetas, contadores de las tres vistas en una llamada y orden por columna.
--
-- RPC NUEVAS. `interaccions_llistat` e `interaccions_opcions` (20270616100100) NO se tocan: las usa
-- el frontend publicado, y cambiarles la firma con drop + create haría que la llamada
-- `{p_vista, p_limit, p_offset}` resolviera a dos funciones (PGRST203). Se retirarán cuando el
-- frontend nuevo esté publicado (deuda propuesta en el informe).
--
--   1. `interaccions_filtres_norm(p_filtres)` (interna): valida y normaliza.
--   2. `interaccions_files(p_vista, p_filtres)` (interna, `security invoker`): la fila de SIEMPRE
--      (sale de `interaccions_base()` sin argumentos: ninguna lógica de fila duplicada) más
--      `en_pendents`, `en_previsions` y `falla text[]` (dimensiones que NO cumple, orden fijo:
--      `periode, previsio, entitat, comarca, municipi, tipus, responsable, producte, estat, cerca`).
--      `p_vista` null = todas las filas; si no, solo las de esa vista.
--   3. `interaccions_filtrades(p_vista, p_filtres, p_ordre, p_limit, p_offset)` → `{total, files}`
--      con la MISMA forma de fila que `interaccions_llistat`.
--   4. `interaccions_facetes(p_vista, p_filtres)` → `{<dim>: [{valor, etiqueta, n, seleccionat}],
--      comptes: {pendents, historial, previsions}}`: las facetas de la vista y, con TODOS los
--      filtros aplicados, cuántas filas tiene cada vista (hoy el frontend hace tres llamadas).
--
-- Filtros (`p_filtres`; ausente, null o lista vacía = sin filtro):
--   rangos `desde`/`hasta` (día de la interacción en Madrid) y `prev_desde`/`prev_hasta`
--   (`previsio_data`); `cerca` (sin acentos: texto, próximo paso, resultado, organización,
--   producto previsto y ubicación); listas `entitat[]` (uuid de la ORGANIZACIÓN), `responsable[]`
--   (uuid; `null` = sin responsable), `comarca[]` y `municipi[]` (código INE) —antes mezcladas en
--   `p_zona`— y `producte[]` (producto previsto), con `null` = sin valor; cerradas `tipus[]`
--   (prospeccio · captacio · operativa · incidencia · documentacio · altres · seguiment) y
--   `estat[]` con los valores REALES de `estat_seguiment` (sense · pendent · vencut · fet): el
--   «pendent» de la pantalla de hoy (pendiente vencido o no) es `["pendent","vencut"]`.
--
-- Orden (`p_ordre`), por vista; null = el de hoy:
--   · pendents:   propera_data (defecto asc) · entitat · tipus
--   · historial:  data (defecto desc) · entitat · tipus · responsable
--   · previsions: previsio_data (defecto asc) · entitat · producte · kg · ubicacio
--   `<col>_(asc|desc)`; una columna de otra vista → `ordre_invalid`. `tipus` ordena por la lista de
--   arriba (no por el texto). Nulos al final; desempate, el de hoy (`<fecha de la vista> asc nulls
--   last, data desc, created_at desc, id`).
--
-- Errores (22023, después del 42501): `vista_invalida` → `filtre_invalid` (no es objeto) →
-- `filtre_desconegut: <clau>` o `filtre_invalid` (forma) → `filtre_invalid` (uuid o fecha) →
-- `tipus_invalid` → `estat_invalid` → `rang_invertit` → `limit_invalid` (1-1000) →
-- `offset_invalid` → `ordre_invalid`.
--
-- 🔴 Las notas internas son solo del equipo y nunca salen por ningún canal: las tres RPC son
--    `es_intern()` con la guarda ANTES que cualquier validación. Solo lectura.

-- ═══ 1. Filtros ════════════════════════════════════════════════════════════════════════════════
create or replace function public.interaccions_filtres_norm(p_filtres jsonb)
returns jsonb
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_f     jsonb := coalesce(p_filtres, '{}'::jsonb);
  v_k     text;
  v_v     jsonb;
  v_out   jsonb := '{}'::jsonb;
  v_txt   text[];
  v_uuid  uuid[];
  v_d     date;
  v_cerca text;
begin
  if jsonb_typeof(v_f) <> 'object' then
    raise exception 'filtre_invalid: els filtres han de ser un objecte' using errcode = '22023';
  end if;

  for v_k, v_v in select j.key, j.value from jsonb_each(v_f) j loop
    if v_k not in ('desde', 'hasta', 'prev_desde', 'prev_hasta', 'cerca', 'entitat', 'comarca',
                   'municipi', 'tipus', 'responsable', 'producte', 'estat') then
      raise exception 'filtre_desconegut: %', v_k using errcode = '22023';
    end if;
    if v_k in ('desde', 'hasta', 'prev_desde', 'prev_hasta', 'cerca') then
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

  for v_k in select unnest(array['entitat', 'responsable']) loop
    if jsonb_typeof(v_f->v_k) = 'array' and jsonb_array_length(v_f->v_k) > 0 then
      begin
        select array_agg(distinct x::uuid) into v_uuid from jsonb_array_elements_text(v_f->v_k) x;
      exception when invalid_text_representation then
        raise exception 'filtre_invalid: % ha de ser una llista d''identificadors', v_k using errcode = '22023';
      end;
      v_out := v_out || jsonb_build_object(v_k, to_jsonb(v_uuid));
    end if;
  end loop;
  for v_k in select unnest(array['desde', 'hasta', 'prev_desde', 'prev_hasta']) loop
    begin
      v_d := nullif(btrim(v_f->>v_k), '')::date;
    exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
      raise exception 'filtre_invalid: data incorrecta (%)', v_k using errcode = '22023';
    end;
    if v_d is not null then
      v_out := v_out || jsonb_build_object(v_k, v_d);
    end if;
  end loop;

  for v_k in select unnest(array['comarca', 'municipi', 'producte', 'tipus', 'estat']) loop
    if jsonb_typeof(v_f->v_k) = 'array' and jsonb_array_length(v_f->v_k) > 0 then
      select array_agg(distinct x) into v_txt from jsonb_array_elements_text(v_f->v_k) x;
      if v_k = 'tipus'
         and (array_position(v_txt, null) is not null
              or not (v_txt <@ array['prospeccio', 'captacio', 'operativa', 'incidencia', 'documentacio',
                                     'altres', 'seguiment'])) then
        raise exception 'tipus_invalid: %', array_to_string(v_txt, ',', 'null') using errcode = '22023';
      end if;
      if v_k = 'estat'
         and (array_position(v_txt, null) is not null
              or not (v_txt <@ array['sense', 'pendent', 'vencut', 'fet'])) then
        raise exception 'estat_invalid: %', array_to_string(v_txt, ',', 'null') using errcode = '22023';
      end if;
      v_out := v_out || jsonb_build_object(v_k, to_jsonb(v_txt));
    end if;
  end loop;

  if (v_out->>'desde')::date > (v_out->>'hasta')::date
     or (v_out->>'prev_desde')::date > (v_out->>'prev_hasta')::date then
    raise exception 'rang_invertit: la data inicial es posterior a la final' using errcode = '22023';
  end if;
  v_cerca := nullif(btrim(coalesce(v_f->>'cerca', '')), '');
  if v_cerca is not null then
    v_out := v_out || jsonb_build_object('cerca', v_cerca);
  end if;
  return v_out;
end;
$$;

revoke execute on function public.interaccions_filtres_norm(jsonb) from public, anon, authenticated;
grant execute on function public.interaccions_filtres_norm(jsonb) to service_role;

-- ═══ 2. La fila, con la pertenencia a cada vista y `falla` ═════════════════════════════════════
create or replace function public.interaccions_files(p_vista text default null,
                                                     p_filtres jsonb default '{}'::jsonb)
returns table (
  id                    uuid,
  organizacion_id       uuid,
  organitzacio          text,
  municipi              text,
  municipi_ine          text,
  comarca               text,
  data                  timestamptz,
  tipus                 text,
  canal                 text,
  text                  text,
  autor_id              uuid,
  autor_nom             text,
  responsable_id        uuid,
  responsable_nom       text,
  propera_accio         text,
  propera_data          date,
  estat_seguiment       text,
  seguiment_fet_at      timestamptz,
  fet_per_nom           text,
  resultat              text,
  previsio_producte     text,
  previsio_kg           numeric,
  previsio_data         date,
  previsio_ubicacio_id  uuid,
  previsio_ubicacio_nom text,
  created_at            timestamptz,
  en_pendents           boolean,
  en_previsions         boolean,
  falla                 text[]
)
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_f      jsonb := public.interaccions_filtres_norm(p_filtres);
  v_desde  date := (v_f->>'desde')::date;
  v_hasta  date := (v_f->>'hasta')::date;
  v_pdesde date := (v_f->>'prev_desde')::date;
  v_phasta date := (v_f->>'prev_hasta')::date;
  v_cerca  text := v_f->>'cerca';
  v_ents   uuid[];
  v_resps  uuid[];
  v_coms   text[];
  v_munis  text[];
  v_prods  text[];
  v_tipus  text[];
  v_estats text[];
begin
  select array_agg(x::uuid) into v_ents   from jsonb_array_elements_text(coalesce(v_f->'entitat', '[]')) x;
  select array_agg(x::uuid) into v_resps  from jsonb_array_elements_text(coalesce(v_f->'responsable', '[]')) x;
  select array_agg(x)       into v_coms   from jsonb_array_elements_text(coalesce(v_f->'comarca', '[]')) x;
  select array_agg(x)       into v_munis  from jsonb_array_elements_text(coalesce(v_f->'municipi', '[]')) x;
  select array_agg(x)       into v_prods  from jsonb_array_elements_text(coalesce(v_f->'producte', '[]')) x;
  select array_agg(x)       into v_tipus  from jsonb_array_elements_text(coalesce(v_f->'tipus', '[]')) x;
  select array_agg(x)       into v_estats from jsonb_array_elements_text(coalesce(v_f->'estat', '[]')) x;
  if v_cerca is not null then
    v_cerca := public.unaccent(lower(v_cerca));
  end if;

  return query
  with b as (
    select x.*,
           (x.propera_accio is not null and x.seguiment_fet_at is null) as x_pend,
           (x.previsio_producte is not null)                            as x_prev,
           (x.data at time zone 'Europe/Madrid')::date                  as x_dia
      from public.interaccions_base() x
  )
  select b.id, b.organizacion_id, b.organitzacio, b.municipi, b.municipi_ine, b.comarca, b.data,
         b.tipus, b.canal, b.text, b.autor_id, b.autor_nom, b.responsable_id, b.responsable_nom,
         b.propera_accio, b.propera_data, b.estat_seguiment, b.seguiment_fet_at, b.fet_per_nom,
         b.resultat, b.previsio_producte, b.previsio_kg, b.previsio_data, b.previsio_ubicacio_id,
         b.previsio_ubicacio_nom, b.created_at, b.x_pend, b.x_prev,
         array_remove(array[
           case when (v_desde is not null and b.x_dia < v_desde)
                  or (v_hasta is not null and b.x_dia > v_hasta)                         then 'periode' end,
           case when (v_pdesde is not null and (b.previsio_data is null or b.previsio_data < v_pdesde))
                  or (v_phasta is not null and (b.previsio_data is null or b.previsio_data > v_phasta)) then 'previsio' end,
           case when v_ents   is not null and array_position(v_ents, b.organizacion_id) is null  then 'entitat' end,
           case when v_coms   is not null and array_position(v_coms, b.comarca) is null          then 'comarca' end,
           case when v_munis  is not null and array_position(v_munis, b.municipi_ine) is null    then 'municipi' end,
           case when v_tipus  is not null and array_position(v_tipus, b.tipus) is null           then 'tipus' end,
           case when v_resps  is not null and array_position(v_resps, b.responsable_id) is null  then 'responsable' end,
           case when v_prods  is not null and array_position(v_prods, b.previsio_producte) is null then 'producte' end,
           case when v_estats is not null and array_position(v_estats, b.estat_seguiment) is null then 'estat' end,
           case when v_cerca is not null
                 and strpos(public.unaccent(lower(concat_ws(' ', b.text, b.propera_accio, b.resultat,
                        b.organitzacio, b.previsio_producte, b.previsio_ubicacio_nom))), v_cerca) = 0 then 'cerca' end
         ], null)
    from b
   where p_vista is null
      or (p_vista = 'pendents' and b.x_pend)
      or (p_vista = 'previsions' and b.x_prev)
      or p_vista = 'historial';
end;
$$;

revoke execute on function public.interaccions_files(text, jsonb) from public, anon, authenticated;
grant execute on function public.interaccions_files(text, jsonb) to service_role;

-- ═══ 3. La página de una vista ═════════════════════════════════════════════════════════════════
create or replace function public.interaccions_filtrades(
  p_vista   text,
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
    raise exception 'Nomes l''equip consulta les interaccions' using errcode = '42501';
  end if;
  if p_vista is null or p_vista not in ('pendents', 'historial', 'previsions') then
    raise exception 'vista_invalida: %', p_vista using errcode = '22023';
  end if;
  v_f := public.interaccions_filtres_norm(p_filtres);
  if p_limit is null or p_limit < 1 or p_limit > 1000 then
    raise exception 'limit_invalid: entre 1 i 1000' using errcode = '22023';
  end if;
  if p_offset is null or p_offset < 0 then
    raise exception 'offset_invalid: ha de ser 0 o mes' using errcode = '22023';
  end if;
  v_ordre := coalesce(p_ordre, case p_vista when 'pendents' then 'propera_data_asc'
                                            when 'previsions' then 'previsio_data_asc'
                                            else 'data_desc' end);
  v_o := public.ordre_llistat(v_ordre, case p_vista
           when 'pendents'   then array['propera_data', 'entitat', 'tipus']
           when 'historial'  then array['data', 'entitat', 'tipus', 'responsable']
           else                   array['previsio_data', 'entitat', 'producte', 'kg', 'ubicacio']
         end);
  v_col := v_o[1];
  v_dir := v_o[2];

  with b as materialized (
    select x.* from public.interaccions_files(p_vista, v_f) x where cardinality(x.falla) = 0
  ), k as (
    select b.*,
           case v_col
             when 'entitat'     then public.unaccent(lower(b.organitzacio))
             when 'responsable' then public.unaccent(lower(b.responsable_nom))
             when 'producte'    then public.unaccent(lower(b.previsio_producte))
             when 'ubicacio'    then public.unaccent(lower(b.previsio_ubicacio_nom))
           end as k_text,
           case v_col
             when 'kg'    then b.previsio_kg
             when 'tipus' then array_position(array['prospeccio', 'captacio', 'operativa', 'incidencia',
                                                    'documentacio', 'altres', 'seguiment'], b.tipus)
           end::numeric as k_num,
           case v_col
             when 'propera_data'  then b.propera_data
             when 'previsio_data' then b.previsio_data
           end as k_data,
           case when v_col = 'data' then b.data end as k_ts,
           -- El desempate de hoy: la fecha propia de la vista, ascendente.
           case p_vista when 'pendents' then b.propera_data
                        when 'previsions' then b.previsio_data end as k_vista
      from b
  ), pagina as (
    select k.*,
           row_number() over (
             order by
               case when v_dir = 'asc'  then k.k_data end asc  nulls last,
               case when v_dir = 'desc' then k.k_data end desc nulls last,
               case when v_dir = 'asc'  then k.k_ts   end asc  nulls last,
               case when v_dir = 'desc' then k.k_ts   end desc nulls last,
               case when v_dir = 'asc'  then k.k_num  end asc  nulls last,
               case when v_dir = 'desc' then k.k_num  end desc nulls last,
               case when v_dir = 'asc'  then k.k_text end asc  nulls last,
               case when v_dir = 'desc' then k.k_text end desc nulls last,
               k.k_vista asc nulls last, k.data desc, k.created_at desc, k.id) as ord
      from k
  )
  select jsonb_build_object(
           'total', (select count(*) from b),
           'files', coalesce((
             select jsonb_agg(to_jsonb(x) - 'falla' - 'ord' - 'en_pendents' - 'en_previsions'
                                          - 'k_text' - 'k_num' - 'k_data' - 'k_ts' - 'k_vista'
                              order by x.ord)
               from (select * from pagina where pagina.ord > p_offset
                      order by pagina.ord limit p_limit) x), '[]'::jsonb))
    into v_res;
  return v_res;
end;
$$;

revoke execute on function public.interaccions_filtrades(text, jsonb, text, integer, integer) from public, anon;
grant execute on function public.interaccions_filtrades(text, jsonb, text, integer, integer) to authenticated, service_role;

comment on function public.interaccions_filtrades(text, jsonb, text, integer, integer) is
  '«Interaccions i seguiment» con filtros multiselección y orden por columna (20270627100300): página de pendents·historial·previsions y total. Solo equipo.';

-- ═══ 4. Facetas y contadores de las tres vistas ════════════════════════════════════════════════
create or replace function public.interaccions_facetes(p_vista text, p_filtres jsonb default '{}'::jsonb)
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
    raise exception 'Nomes l''equip consulta les interaccions' using errcode = '42501';
  end if;
  if p_vista is null or p_vista not in ('pendents', 'historial', 'previsions') then
    raise exception 'vista_invalida: %', p_vista using errcode = '22023';
  end if;
  v_f := public.interaccions_filtres_norm(p_filtres);

  with tot as materialized (
    -- Todas las filas (sin vista): sirven para los contadores y, filtradas, para las facetas.
    select x.organizacion_id, x.organitzacio, x.comarca, x.municipi_ine, x.municipi, x.tipus,
           x.responsable_id, x.responsable_nom, x.previsio_producte, x.estat_seguiment,
           x.en_pendents, x.en_previsions, x.falla
      from public.interaccions_files(null, v_f) x
     where cardinality(x.falla) <= 1
  ), b as (
    select tot.* from tot
     where p_vista = 'historial'
        or (p_vista = 'pendents' and tot.en_pendents)
        or (p_vista = 'previsions' and tot.en_previsions)
  ), dims(dim) as (
    values ('entitat'), ('comarca'), ('municipi'), ('tipus'), ('responsable'), ('producte'), ('estat')
  ), v as (
    select x.dim, x.valor, x.etiqueta
      from b
     cross join lateral (values
       ('entitat',     b.organizacion_id::text, b.organitzacio),
       ('comarca',     b.comarca,               b.comarca),
       ('municipi',    b.municipi_ine,          b.municipi),
       ('tipus',       b.tipus,                 b.tipus),
       ('responsable', b.responsable_id::text,  b.responsable_nom),
       ('producte',    b.previsio_producte,     b.previsio_producte),
       ('estat',       b.estat_seguiment,       b.estat_seguiment)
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
                 when 'entitat'     then (select coalesce(nullif(btrim(p.empresa), ''), nullif(btrim(e.nombre), ''),
                                                          nullif(btrim(p.name), ''))
                                            from organizaciones org
                                            left join productores p on p.organizacion_id = org.id
                                            left join entidades e on e.organizacion_id = org.id
                                           where org.id::text = o.valor
                                           limit 1)
                 when 'municipi'    then (select mu.nom from municipios mu where mu.codi_ine = o.valor)
                 when 'responsable' then (select coalesce(nullif(btrim(rp.nombre), ''), rp.email)
                                            from perfiles rp where rp.id::text = o.valor)
                 else o.valor
               end
             end) as etiqueta
      from opcions o
  )
  select coalesce(jsonb_object_agg(d.dim, coalesce((
           select jsonb_agg(jsonb_build_object('valor', a.valor, 'etiqueta', a.etiqueta, 'n', a.n,
                                               'seleccionat', a.seleccionat)
                            order by public.unaccent(lower(a.etiqueta)) nulls last, a.valor nulls last)
             from amb_etiqueta a
            where a.dim = d.dim), '[]'::jsonb)), '{}'::jsonb)
         || jsonb_build_object('comptes', (
              select jsonb_build_object(
                       'pendents',   count(*) filter (where tot.en_pendents),
                       'historial',  count(*),
                       'previsions', count(*) filter (where tot.en_previsions))
                from tot where cardinality(tot.falla) = 0))
    into v_res
    from dims d;
  return v_res;
end;
$$;

revoke execute on function public.interaccions_facetes(text, jsonb) from public, anon;
grant execute on function public.interaccions_facetes(text, jsonb) to authenticated, service_role;

comment on function public.interaccions_facetes(text, jsonb) is
  '«Interaccions i seguiment» (20270627100300): contadores por opción de la vista (entitat, comarca, municipi, tipus, responsable, producte, estat) y comptes de las tres vistas con todos los filtros. Solo equipo.';

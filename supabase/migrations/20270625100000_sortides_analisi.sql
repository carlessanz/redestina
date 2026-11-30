-- Fase 5 del plan de diciembre de 2026 (feedback Dani & Sebas 4.3-4.4, reunión del 30-11):
-- «Entrades i sortides» ANALIZABLE, como sustituto de las tablas dinámicas del ARA.
--
-- La pantalla pasa a tener un panel lateral de filtros «tipo tienda online» (multiselección
-- combinable, con un contador por opción), columnas elegibles y un Excel con solo lo filtrado.
-- Para que los filtros, los contadores y los totales no se desincronicen, TODO sale de una sola
-- fuente:
--
--   1. `sortides_filtres_norm(p_filtres jsonb)` (interna): valida y normaliza los filtros. Es el
--      único sitio que conoce las claves, los tipos y los códigos de error `22023`.
--   2. `sortides_files(p_filtres jsonb)` (interna): UNA fila por salida (canalización) con las
--      columnas de siempre de `sortides_base` más las nuevas (responsable, causa y subcausa,
--      familia, proyecto, envases, coste por kilo y su valor) y una columna `falla text[]` con las
--      DIMENSIONES de filtro que la fila no cumple (vacía = pasa todos los filtros). La lógica de
--      cada filtro vive aquí y solo aquí.
--   3. `sortides_base(<9 filtros>, p_tipus_operacio)` pasa a ser un ENVOLTORIO de
--      `sortides_files` con la misma firma, las mismas validaciones (y códigos) y la MISMA salida.
--      Así `entrades_sortides`, `entrades_sortides_resum` y `espigolades_llistat`, que la leen, no
--      cambian ni de firma ni de resultado (comparado en el clon con `except` en las dos
--      direcciones para 24 juegos de filtros y las 8 agrupaciones).
--   4. RPC nuevas del equipo (`es_intern()`; guarda ANTES que la validación):
--      · `sortides_llistat(p_filtres, p_ordre, p_limit, p_offset)` → `{total, totals, files[]}`;
--      · `sortides_resum(p_filtres, p_per)` → `{per, total, grups[]}`;
--      · `sortides_facetes(p_filtres)` → `{<dimensión>: [{valor, etiqueta, n, kg, seleccionat}]}`,
--        cada dimensión contada con TODOS los filtros salvo el suyo (marcar «Osona» no pone a 0 las
--        otras comarcas): una fila cuenta para la dimensión d si `falla ⊆ {d}`.
--
-- Filtros (`p_filtres`, objeto; claves ausentes, null o lista vacía = sin filtro):
--   `desde`, `hasta` (fecha ISO, inclusivas, sobre `data_sortida`), `cerca` (texto, sin acentos)
--   y las listas `ofertant[]`, `receptor[]`, `responsable[]`, `projecte[]` (uuid), `producte[]`,
--   `familia[]`, `zona[]` (comarca), `causa[]` (código), `modalitat[]` (REAL:
--   donacio·venda·maquila), `tipus_operacio[]` (excedent·espigolada), `estat[]` (de la recogida:
--   pendent·programada·registrada·entregada·confirmada·conciliada·anulada). Un `null` DENTRO de
--   una lista selecciona las filas sin valor (p. ej. `{"responsable":[null]}` = sin responsable).
--   Como hasta ahora, sin filtro de estado las salidas anuladas no entran.
--
-- Coste y valor: `coste_kg` es el de la canalización (precio del mes del albarán, D2), NUNCA
-- `productos.eur_kg`; `valor_cost` = kg recogidos × `coste_kg`. `preu_kg`/`valor` se quedan como
-- estaban (en venta, el precio acordado), porque el frontend publicado los usa.
--
-- ⚠️ Compatible hacia atrás: ninguna función existente cambia de firma ni de salida; todo lo nuevo
-- es interno o del equipo. Solo lectura: ninguna tabla nueva, ningún dato.

-- ═══ 1. Filtros: validación y normalización ═════════════════════════════════════════════════════
create or replace function public.sortides_filtres_norm(p_filtres jsonb)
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

  -- 1) Claves conocidas y forma (lista / texto) de cada una.
  for v_k, v_v in select j.key, j.value from jsonb_each(v_f) j loop
    if v_k not in ('desde', 'hasta', 'cerca', 'ofertant', 'receptor', 'producte', 'familia', 'zona',
                   'modalitat', 'tipus_operacio', 'estat', 'causa', 'responsable', 'projecte') then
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

  -- 2) Listas: sin repetidos; las de uuid, en su forma canónica. Lista vacía = sin filtro.
  for v_k in select unnest(array['ofertant', 'receptor', 'responsable', 'projecte']) loop
    if jsonb_typeof(v_f->v_k) = 'array' and jsonb_array_length(v_f->v_k) > 0 then
      begin
        select array_agg(distinct x::uuid) into v_uuid from jsonb_array_elements_text(v_f->v_k) x;
      exception when invalid_text_representation then
        raise exception 'filtre_invalid: % ha de ser una llista d''identificadors', v_k using errcode = '22023';
      end;
      v_out := v_out || jsonb_build_object(v_k, to_jsonb(v_uuid));
    end if;
  end loop;
  for v_k in select unnest(array['producte', 'familia', 'zona', 'causa', 'modalitat', 'tipus_operacio', 'estat']) loop
    if jsonb_typeof(v_f->v_k) = 'array' and jsonb_array_length(v_f->v_k) > 0 then
      select array_agg(distinct x) into v_txt from jsonb_array_elements_text(v_f->v_k) x;
      -- Las listas cerradas no admiten valores fuera de catálogo (ni null: nunca faltan).
      if v_k = 'modalitat'
         and (array_position(v_txt, null) is not null
              or not (v_txt <@ array['donacio', 'venda', 'maquila'])) then
        raise exception 'modalitat_invalida: %', array_to_string(v_txt, ',', 'null') using errcode = '22023';
      end if;
      if v_k = 'tipus_operacio'
         and (array_position(v_txt, null) is not null
              or not (v_txt <@ array['excedent', 'espigolada'])) then
        raise exception 'tipus_operacio_invalid: %', array_to_string(v_txt, ',', 'null') using errcode = '22023';
      end if;
      if v_k = 'estat'
         and (array_position(v_txt, null) is not null
              or not (v_txt <@ array['pendent', 'programada', 'registrada', 'entregada', 'confirmada',
                                     'conciliada', 'anulada'])) then
        raise exception 'estat_invalid: %', array_to_string(v_txt, ',', 'null') using errcode = '22023';
      end if;
      v_out := v_out || jsonb_build_object(v_k, to_jsonb(v_txt));
    end if;
  end loop;

  -- 3) Periodo y búsqueda.
  begin
    v_desde := nullif(btrim(v_f->>'desde'), '')::date;
    v_hasta := nullif(btrim(v_f->>'hasta'), '')::date;
  exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
    raise exception 'filtre_invalid: data incorrecta' using errcode = '22023';
  end;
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

revoke execute on function public.sortides_filtres_norm(jsonb) from public, anon, authenticated;
grant execute on function public.sortides_filtres_norm(jsonb) to service_role;

-- ═══ 2. La fila: una por salida, con la columna `falla` ═════════════════════════════════════════
-- `security invoker`: la llaman funciones `security definer` del equipo (y `service_role`).
create or replace function public.sortides_files(p_filtres jsonb default '{}'::jsonb)
returns table (
  canalizacion_id     uuid,
  excedente_id        uuid,
  id_excedente        text,
  espigolada_id       uuid,
  created_at          timestamptz,
  data_sortida        date,
  productor_id        uuid,
  productor_nom       text,
  productor_org       uuid,
  entidad_id          uuid,
  entidad_nom         text,
  entidad_org         uuid,
  producto            text,
  variedad            text,
  kg_sortida          numeric,
  kg_recollits        numeric,
  modalitat           text,
  estat               text,
  causa_codigo        text,
  municipi            text,
  municipi_ine        text,
  zona                text,
  caixes_entregades   integer,
  caixes_retornades   integer,
  preu_kg             numeric,
  valor               numeric,
  albara_ent          jsonb,
  albara_rec          jsonb,
  tipus_operacio      text,
  registre_posteriori boolean,
  -- Nuevas (20270625100000).
  causa_nom           text,
  subcausa_codigo     text,
  subcausa_nom        text,
  familia             text,
  responsable_id      uuid,
  responsable_nom     text,
  projecte_id         uuid,
  projecte_codi       text,
  projecte_nom        text,
  envasos_propietari  text,
  retorn_envasos      text,
  coste_kg            numeric,
  valor_cost          numeric,
  falla               text[]
)
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_f      jsonb := public.sortides_filtres_norm(p_filtres);
  v_desde  date := (v_f->>'desde')::date;
  v_hasta  date := (v_f->>'hasta')::date;
  v_cerca  text := v_f->>'cerca';
  v_ofs    uuid[];
  v_recs   uuid[];
  v_resps  uuid[];
  v_projs  uuid[];
  v_prods  text[];
  v_fams   text[];
  v_zones  text[];
  v_causes text[];
  v_mods   text[];
  v_tipus  text[];
  v_estats text[];
begin
  select array_agg(x::uuid) into v_ofs    from jsonb_array_elements_text(coalesce(v_f->'ofertant', '[]')) x;
  select array_agg(x::uuid) into v_recs   from jsonb_array_elements_text(coalesce(v_f->'receptor', '[]')) x;
  select array_agg(x::uuid) into v_resps  from jsonb_array_elements_text(coalesce(v_f->'responsable', '[]')) x;
  select array_agg(x::uuid) into v_projs  from jsonb_array_elements_text(coalesce(v_f->'projecte', '[]')) x;
  select array_agg(x) into v_prods  from jsonb_array_elements_text(coalesce(v_f->'producte', '[]')) x;
  select array_agg(x) into v_fams   from jsonb_array_elements_text(coalesce(v_f->'familia', '[]')) x;
  select array_agg(x) into v_zones  from jsonb_array_elements_text(coalesce(v_f->'zona', '[]')) x;
  select array_agg(x) into v_causes from jsonb_array_elements_text(coalesce(v_f->'causa', '[]')) x;
  select array_agg(x) into v_mods   from jsonb_array_elements_text(coalesce(v_f->'modalitat', '[]')) x;
  select array_agg(x) into v_tipus  from jsonb_array_elements_text(coalesce(v_f->'tipus_operacio', '[]')) x;
  select array_agg(x) into v_estats from jsonb_array_elements_text(coalesce(v_f->'estat', '[]')) x;
  if v_cerca is not null then
    v_cerca := public.unaccent(lower(v_cerca));
  end if;

  return query
  with f as (
    select c.id                                                    as f_canalizacion,
           c.excedente_id                                          as f_excedente,
           ex.id_excedente                                         as f_id_excedente,
           ex.espigolada_id                                        as f_espigolada,
           c.created_at                                            as f_created,
           ((coalesce(c.recollida_real_at, c.data_hora_recollida, c.conciliada_at, c.created_at)
              at time zone 'Europe/Madrid'))::date                as f_data,
           p.id                                                    as f_productor,
           coalesce(nullif(p.empresa, ''), p.name)                 as f_productor_nom,
           p.organizacion_id                                       as f_productor_org,
           c.entidad_id                                            as f_entidad,
           en.nombre                                               as f_entidad_nom,
           en.organizacion_id                                      as f_entidad_org,
           ex.producto                                             as f_producto,
           ex.variedad                                             as f_variedad,
           c.kg_confirmados                                        as f_kg_sortida,
           coalesce(c.kg_conciliados, c.kg_reales)                 as f_kg_recollits,
           -- La modalidad REAL; la espigolada es el tipo de operación (20270618100000).
           coalesce(c.valorizacion, ex.modalitat, 'donacio')       as f_modalitat,
           case
             when c.estado = 'anulada' then 'anulada'
             else public.estat_recollida_canalitzacio(c.estado, c.recollida_registrada_at,
                                                      c.recollida_validada_at, c.data_hora_recollida,
                                                      alb.estado)
           end                                                     as f_estat,
           ex.causa_codigo                                         as f_causa,
           coalesce(ex.municipi_ine, p.municipio_ine)              as f_ine,
           coalesce(nullif(ex.comarca, ''), nullif(p.area_geografica, '')) as f_zona,
           c.caixes_entregades                                     as f_caixes_ent,
           c.caixes_retornades                                     as f_caixes_ret,
           case when c.valorizacion = 'venda' then coalesce(c.preu_acordat_kg, c.coste_kg)
                else c.coste_kg end                                as f_preu,
           case when alb.id is not null then
             jsonb_build_object('id', alb.id, 'tipo', alb.tipo, 'numero', alb.numero_completo,
                                'estado', alb.estado) end          as f_ent,
           case when rec.id is not null then
             jsonb_build_object('id', rec.id, 'tipo', rec.tipo, 'numero', rec.numero_completo,
                                'estado', rec.estado) end          as f_rec,
           coalesce(ex.tipus_operacio, 'excedent')                 as f_tipus,
           coalesce(ex.origen = 'registre', false)                 as f_registre,
           ca.nombre                                               as f_causa_nom,
           ex.subcausa_codigo                                      as f_subcausa,
           sc.nombre                                               as f_subcausa_nom,
           coalesce(nullif(pr.familia, ''), nullif(ex.familia, '')) as f_familia,
           ex.responsable_id                                       as f_resp,
           coalesce(nullif(btrim(rp.nombre), ''), rp.email)        as f_resp_nom,
           d.projecte_id                                           as f_projecte,
           ps.codi                                                 as f_projecte_codi,
           ps.nom                                                  as f_projecte_nom,
           ex.envasos_propietari                                   as f_env_prop,
           ex.retorn_envasos                                       as f_env_retorn,
           c.coste_kg                                              as f_coste
      from canalizaciones c
      left join excedentes  ex on ex.id = c.excedente_id
      left join espigoladas es on es.id = ex.espigolada_id
      left join productores p  on p.id = coalesce(ex.productor_id, es.productor_id)
      left join entidades   en on en.id = c.entidad_id
      left join productos   pr on pr.nombre = ex.producto
      left join causas      ca on ca.codigo = ex.causa_codigo
      left join subcausas   sc on sc.codigo = ex.subcausa_codigo
      left join perfiles    rp on rp.id = ex.responsable_id
      left join espigolada_dades d on d.excedente_id = ex.id
      left join projectes_subvencions ps on ps.id = d.projecte_id
      left join lateral (
        select a.id, a.tipo, a.numero_completo, a.estado
          from albaranes a
         where a.canalizacion_id = c.id and a.tipo in ('ENT', 'OPE')
           and a.estado not in ('anulado', 'rectificado')
         order by a.created_at desc
         limit 1
      ) alb on true
      -- La entrada: el REC de ESTA recogida; si no lo hay, el heredado de la oferta o el de la
      -- jornada de espigolada (rama dormida, deuda 192), solo para una donación. Es la misma regla
      -- que en `sortides_base` hasta 20270624100000, partida en tres ramas que usan cada una su
      -- índice (`albaranes_canalizacion_idx`, `_excedente_idx`, `_espigolada_idx`) en vez de un
      -- `or` que obligaba a recorrer `albaranes` por cada salida.
      left join lateral (
        select r.id, r.tipo, r.numero_completo, r.estado
          from (
            select a.id, a.tipo, a.numero_completo, a.estado, false as heretat, a.created_at
              from albaranes a
             where a.canalizacion_id = c.id
               and a.tipo = 'REC' and a.estado not in ('anulado', 'rectificado')
            union all
            select a.id, a.tipo, a.numero_completo, a.estado, true, a.created_at
              from albaranes a
             where coalesce(c.valorizacion, ex.modalitat, 'donacio') = 'donacio'
               and a.excedente_id = c.excedente_id and a.canalizacion_id is null
               and a.tipo = 'REC' and a.estado not in ('anulado', 'rectificado')
            union all
            select a.id, a.tipo, a.numero_completo, a.estado, true, a.created_at
              from albaranes a
             where coalesce(c.valorizacion, ex.modalitat, 'donacio') = 'donacio'
               and ex.espigolada_id is not null
               and a.espigolada_id = ex.espigolada_id and a.canalizacion_id is null
               and a.tipo = 'REC' and a.estado not in ('anulado', 'rectificado')
          ) r
         order by r.heretat, r.created_at desc
         limit 1
      ) rec on true
  )
  select f.f_canalizacion, f.f_excedente, f.f_id_excedente, f.f_espigolada, f.f_created, f.f_data,
         f.f_productor, f.f_productor_nom, f.f_productor_org,
         f.f_entidad, f.f_entidad_nom, f.f_entidad_org,
         f.f_producto, f.f_variedad, f.f_kg_sortida, f.f_kg_recollits,
         f.f_modalitat, f.f_estat, f.f_causa,
         m.nom, f.f_ine, f.f_zona,
         f.f_caixes_ent, f.f_caixes_ret,
         f.f_preu,
         case when f.f_kg_recollits is not null and f.f_preu is not null
              then round(f.f_kg_recollits * f.f_preu, 2) end,
         f.f_ent, f.f_rec,
         f.f_tipus,
         f.f_registre,
         f.f_causa_nom, f.f_subcausa, f.f_subcausa_nom, f.f_familia,
         f.f_resp, f.f_resp_nom,
         f.f_projecte, f.f_projecte_codi, f.f_projecte_nom,
         f.f_env_prop, f.f_env_retorn,
         f.f_coste,
         case when f.f_kg_recollits is not null and f.f_coste is not null
              then round(f.f_kg_recollits * f.f_coste, 2) end,
         -- Las dimensiones que la fila NO cumple, en orden fijo. `array_position` compara con
         -- IS NOT DISTINCT FROM: un null en la lista del filtro selecciona las filas sin valor.
         array_remove(array[
           case when (v_desde is not null and f.f_data < v_desde)
                  or (v_hasta is not null and f.f_data > v_hasta)            then 'periode' end,
           case when v_ofs    is not null and array_position(v_ofs, f.f_productor) is null    then 'ofertant' end,
           case when v_recs   is not null and array_position(v_recs, f.f_entidad) is null     then 'receptor' end,
           case when v_prods  is not null and array_position(v_prods, f.f_producto) is null   then 'producte' end,
           case when v_fams   is not null and array_position(v_fams, f.f_familia) is null     then 'familia' end,
           case when v_zones  is not null and array_position(v_zones, f.f_zona) is null       then 'zona' end,
           case when v_mods   is not null and array_position(v_mods, f.f_modalitat) is null   then 'modalitat' end,
           case when v_tipus  is not null and array_position(v_tipus, f.f_tipus) is null      then 'tipus_operacio' end,
           -- Sin filtro de estado, las anuladas no entran (como siempre).
           case when (v_estats is null and f.f_estat = 'anulada')
                  or (v_estats is not null and array_position(v_estats, f.f_estat) is null)  then 'estat' end,
           case when v_causes is not null and array_position(v_causes, f.f_causa) is null     then 'causa' end,
           case when v_resps  is not null and array_position(v_resps, f.f_resp) is null       then 'responsable' end,
           case when v_projs  is not null and array_position(v_projs, f.f_projecte) is null   then 'projecte' end,
           case when v_cerca is not null
                 and strpos(public.unaccent(lower(concat_ws(' ',
                       f.f_productor_nom, f.f_entidad_nom, f.f_producto, f.f_variedad, f.f_id_excedente,
                       f.f_ent->>'numero', f.f_rec->>'numero'))), v_cerca) = 0     then 'cerca' end
         ], null)
    from f
    left join municipios m on m.codi_ine = f.f_ine;
end;
$$;

revoke execute on function public.sortides_files(jsonb) from public, anon, authenticated;
grant execute on function public.sortides_files(jsonb) to service_role;

-- ═══ 3. `sortides_base`: ahora envoltorio, misma firma, mismas validaciones, misma salida ════════
create or replace function public.sortides_base(
  p_desde date default null, p_hasta date default null, p_productor uuid default null,
  p_entidad uuid default null, p_producto text default null, p_zona text default null,
  p_modalitat text default null, p_estat text default null, p_cerca text default null,
  p_tipus_operacio text default null)
returns table (
  canalizacion_id uuid, excedente_id uuid, id_excedente text, espigolada_id uuid,
  created_at timestamptz, data_sortida date, productor_id uuid, productor_nom text,
  productor_org uuid, entidad_id uuid, entidad_nom text, entidad_org uuid, producto text,
  variedad text, kg_sortida numeric, kg_recollits numeric, modalitat text, estat text,
  causa_codigo text, municipi text, municipi_ine text, zona text, caixes_entregades integer,
  caixes_retornades integer, preu_kg numeric, valor numeric, albara_ent jsonb, albara_rec jsonb,
  tipus_operacio text, registre_posteriori boolean)
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_mod    text := p_modalitat;
  -- Compatibilidad: la pseudo-modalidad `espigolada` del frontend publicado.
  v_compat boolean := false;
  v_f      jsonb;
begin
  -- Las validaciones (y sus códigos) de siempre, antes de traducir a `p_filtres`.
  if p_desde is not null and p_hasta is not null and p_desde > p_hasta then
    raise exception 'periode_invalid: la data inicial es posterior a la final' using errcode = '22023';
  end if;
  if v_mod = 'espigolada' then
    v_compat := true;
    v_mod := null;
  end if;
  if v_mod is not null and v_mod not in ('donacio', 'venda', 'maquila') then
    raise exception 'modalitat_invalida: %', p_modalitat using errcode = '22023';
  end if;
  if p_tipus_operacio is not null and p_tipus_operacio not in ('excedent', 'espigolada') then
    raise exception 'tipus_operacio_invalid: %', p_tipus_operacio using errcode = '22023';
  end if;
  if p_estat is not null and p_estat not in
     ('pendent', 'programada', 'registrada', 'entregada', 'confirmada', 'conciliada', 'anulada') then
    raise exception 'estat_invalid: %', p_estat using errcode = '22023';
  end if;

  v_f := jsonb_strip_nulls(jsonb_build_object(
    'desde',          p_desde,
    'hasta',          p_hasta,
    'ofertant',       case when p_productor is not null then jsonb_build_array(p_productor) end,
    'receptor',       case when p_entidad is not null then jsonb_build_array(p_entidad) end,
    'producte',       case when p_producto is not null then jsonb_build_array(p_producto) end,
    'zona',           case when p_zona is not null then jsonb_build_array(p_zona) end,
    'modalitat',      case when v_mod is not null then jsonb_build_array(v_mod) end,
    'estat',          case when p_estat is not null then jsonb_build_array(p_estat) end,
    'tipus_operacio', case when p_tipus_operacio is not null then jsonb_build_array(p_tipus_operacio) end,
    'cerca',          p_cerca));

  return query
  select s.canalizacion_id, s.excedente_id, s.id_excedente, s.espigolada_id, s.created_at,
         s.data_sortida, s.productor_id, s.productor_nom, s.productor_org, s.entidad_id,
         s.entidad_nom, s.entidad_org, s.producto, s.variedad, s.kg_sortida, s.kg_recollits,
         s.modalitat, s.estat, s.causa_codigo, s.municipi, s.municipi_ine, s.zona,
         s.caixes_entregades, s.caixes_retornades, s.preu_kg, s.valor, s.albara_ent, s.albara_rec,
         s.tipus_operacio, s.registre_posteriori
    from public.sortides_files(v_f) s
   where cardinality(s.falla) = 0
     and (not v_compat or s.tipus_operacio = 'espigolada');
end;
$$;

revoke execute on function public.sortides_base(date, date, uuid, uuid, text, text, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.sortides_base(date, date, uuid, uuid, text, text, text, text, text, text)
  to service_role;

-- ═══ 4. RPC del equipo: listado paginado con totales ═════════════════════════════════════════════
create or replace function public.sortides_llistat(
  p_filtres jsonb default '{}'::jsonb,
  p_ordre   text  default null,
  p_limit   integer default 50,
  p_offset  integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_f     jsonb;
  v_ordre text := coalesce(p_ordre, 'data_desc');
  v_res   jsonb;
begin
  -- Permiso ANTES que la validación.
  if auth.uid() is not null and not public.es_intern() then
    raise exception 'Nomes l''equip consulta les entrades i sortides' using errcode = '42501';
  end if;
  v_f := public.sortides_filtres_norm(p_filtres);
  if p_limit is null or p_limit < 1 or p_limit > 5000 then
    raise exception 'limit_invalid: entre 1 i 5000' using errcode = '22023';
  end if;
  if p_offset is null or p_offset < 0 then
    raise exception 'offset_invalid: ha de ser 0 o mes' using errcode = '22023';
  end if;
  if v_ordre not in ('data_desc', 'data_asc', 'kg_desc', 'ofertant', 'receptor', 'producte') then
    raise exception 'ordre_invalid: %', p_ordre using errcode = '22023';
  end if;

  with b as materialized (
    select s.* from public.sortides_files(v_f) s where cardinality(s.falla) = 0
  ), pagina as (
    select b.*,
           row_number() over (
             order by
               case when v_ordre = 'data_asc' then b.data_sortida end asc,
               case when v_ordre = 'data_asc' then b.created_at end asc,
               case when v_ordre = 'kg_desc'  then b.kg_sortida end desc nulls last,
               case when v_ordre = 'ofertant' then public.unaccent(lower(b.productor_nom)) end asc nulls last,
               case when v_ordre = 'receptor' then public.unaccent(lower(b.entidad_nom)) end asc nulls last,
               case when v_ordre = 'producte' then public.unaccent(lower(b.producto)) end asc nulls last,
               b.data_sortida desc, b.created_at desc, b.canalizacion_id) as ord
      from b
  )
  select jsonb_build_object(
           'total',  (select count(*) from b),
           'totals', (select jsonb_build_object(
                               'sortides',          count(*),
                               'kg',                coalesce(sum(b.kg_sortida), 0),
                               'kg_sortida',        coalesce(sum(b.kg_sortida), 0),
                               'kg_recollits',      coalesce(sum(b.kg_recollits), 0),
                               'valor',             coalesce(sum(b.valor), 0),
                               'valor_cost',        coalesce(sum(b.valor_cost), 0),
                               'ofertants',         count(distinct b.productor_id),
                               'receptors',         count(distinct b.entidad_id),
                               'ofertes',           count(distinct b.excedente_id),
                               'espigolades',       count(distinct b.excedente_id)
                                                      filter (where b.tipus_operacio = 'espigolada'),
                               'caixes_entregades', coalesce(sum(b.caixes_entregades), 0),
                               'caixes_retornades', coalesce(sum(b.caixes_retornades), 0))
                        from b),
           'files',  coalesce((
             select jsonb_agg(to_jsonb(x) - 'falla' - 'ord' order by x.ord)
               from (select * from pagina where pagina.ord > p_offset
                      order by pagina.ord limit p_limit) x), '[]'::jsonb))
    into v_res;
  return v_res;
end;
$$;

revoke execute on function public.sortides_llistat(jsonb, text, integer, integer) from public, anon;
grant execute on function public.sortides_llistat(jsonb, text, integer, integer) to authenticated, service_role;

-- ═══ 5. RPC del equipo: resumen agrupado ═════════════════════════════════════════════════════════
create or replace function public.sortides_resum(
  p_filtres jsonb default '{}'::jsonb,
  p_per     text  default 'mes')
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_f   jsonb;
  v_per text := p_per;
  v_res jsonb;
begin
  if auth.uid() is not null and not public.es_intern() then
    raise exception 'Nomes l''equip consulta les entrades i sortides' using errcode = '42501';
  end if;
  v_f := public.sortides_filtres_norm(p_filtres);
  -- Sinónimos con las claves de los filtros (`zona` = comarca, `receptor` = entitat).
  v_per := case v_per when 'zona' then 'comarca' when 'receptor' then 'entitat' else v_per end;
  if v_per is null or v_per not in ('mes', 'trimestre', 'any', 'modalitat', 'tipus_operacio',
                                    'producte', 'familia', 'causa', 'comarca', 'entitat',
                                    'ofertant', 'responsable', 'projecte', 'estat') then
    raise exception 'per_invalid: %', p_per using errcode = '22023';
  end if;

  with b as (
    select s.*,
           case v_per
             when 'mes'            then to_char(s.data_sortida, 'YYYY-MM')
             when 'trimestre'      then to_char(s.data_sortida, 'YYYY') || '-T' || to_char(s.data_sortida, 'Q')
             when 'any'            then to_char(s.data_sortida, 'YYYY')
             when 'modalitat'      then s.modalitat
             when 'tipus_operacio' then s.tipus_operacio
             when 'producte'       then s.producto
             when 'familia'        then s.familia
             when 'causa'          then s.causa_codigo
             when 'comarca'        then s.zona
             when 'entitat'        then s.entidad_id::text
             when 'ofertant'       then s.productor_id::text
             when 'responsable'    then s.responsable_id::text
             when 'projecte'       then s.projecte_id::text
             when 'estat'          then s.estat
           end as k,
           case v_per
             when 'mes'            then to_char(s.data_sortida, 'YYYY-MM')
             when 'trimestre'      then to_char(s.data_sortida, 'YYYY') || '-T' || to_char(s.data_sortida, 'Q')
             when 'any'            then to_char(s.data_sortida, 'YYYY')
             when 'modalitat'      then s.modalitat
             when 'tipus_operacio' then s.tipus_operacio
             when 'producte'       then s.producto
             when 'familia'        then s.familia
             when 'causa'          then s.causa_nom
             when 'comarca'        then s.zona
             when 'entitat'        then s.entidad_nom
             when 'ofertant'       then s.productor_nom
             when 'responsable'    then s.responsable_nom
             when 'projecte'       then nullif(concat_ws(' · ', s.projecte_codi, s.projecte_nom), '')
             when 'estat'          then s.estat
           end as et
      from public.sortides_files(v_f) s
     where cardinality(s.falla) = 0
  ), g as (
    select grouping(b.k) = 1 as es_total,
           b.k,
           max(b.et) as et,
           coalesce(sum(b.kg_sortida), 0) as kg_s,
           jsonb_build_object(
             'sortides',          count(*),
             'kg',                coalesce(sum(b.kg_sortida), 0),
             'kg_sortida',        coalesce(sum(b.kg_sortida), 0),
             'kg_recollits',      coalesce(sum(b.kg_recollits), 0),
             'valor',             coalesce(sum(b.valor), 0),
             'valor_cost',        coalesce(sum(b.valor_cost), 0),
             'ofertants',         count(distinct b.productor_id),
             'receptors',         count(distinct b.entidad_id),
             'ofertes',           count(distinct b.excedente_id),
             'espigolades',       count(distinct b.excedente_id) filter (where b.tipus_operacio = 'espigolada'),
             'caixes_entregades', coalesce(sum(b.caixes_entregades), 0),
             'caixes_retornades', coalesce(sum(b.caixes_retornades), 0),
             'per_modalitat', jsonb_build_object(
               'donacio', jsonb_build_object(
                 'sortides',     count(*) filter (where b.modalitat = 'donacio'),
                 'kg_sortida',   coalesce(sum(b.kg_sortida)   filter (where b.modalitat = 'donacio'), 0),
                 'kg_recollits', coalesce(sum(b.kg_recollits) filter (where b.modalitat = 'donacio'), 0)),
               'venda', jsonb_build_object(
                 'sortides',     count(*) filter (where b.modalitat = 'venda'),
                 'kg_sortida',   coalesce(sum(b.kg_sortida)   filter (where b.modalitat = 'venda'), 0),
                 'kg_recollits', coalesce(sum(b.kg_recollits) filter (where b.modalitat = 'venda'), 0)),
               'maquila', jsonb_build_object(
                 'sortides',     count(*) filter (where b.modalitat = 'maquila'),
                 'kg_sortida',   coalesce(sum(b.kg_sortida)   filter (where b.modalitat = 'maquila'), 0),
                 'kg_recollits', coalesce(sum(b.kg_recollits) filter (where b.modalitat = 'maquila'), 0))),
             'per_tipus_operacio', jsonb_build_object(
               'excedent', jsonb_build_object(
                 'sortides',     count(*) filter (where b.tipus_operacio = 'excedent'),
                 'kg_sortida',   coalesce(sum(b.kg_sortida)   filter (where b.tipus_operacio = 'excedent'), 0),
                 'kg_recollits', coalesce(sum(b.kg_recollits) filter (where b.tipus_operacio = 'excedent'), 0)),
               'espigolada', jsonb_build_object(
                 'sortides',     count(*) filter (where b.tipus_operacio = 'espigolada'),
                 'kg_sortida',   coalesce(sum(b.kg_sortida)   filter (where b.tipus_operacio = 'espigolada'), 0),
                 'kg_recollits', coalesce(sum(b.kg_recollits) filter (where b.tipus_operacio = 'espigolada'), 0)))
           ) as xifres
      from b
     group by grouping sets ((b.k), ())
  )
  select jsonb_build_object(
           'per',   v_per,
           -- Sin filas, el grupo total no existe: se devuelve con ceros por la misma vía.
           'total', coalesce((select g.xifres from g where g.es_total), '{}'::jsonb),
           'grups', coalesce((
             select jsonb_agg(jsonb_build_object('clau', g.k, 'etiqueta', g.et) || g.xifres
                              order by case when v_per in ('mes', 'trimestre', 'any') then g.k end asc nulls last,
                                       g.kg_s desc, public.unaccent(lower(g.et)) nulls last, g.k)
               from g where not g.es_total), '[]'::jsonb))
    into v_res;
  return v_res;
end;
$$;

revoke execute on function public.sortides_resum(jsonb, text) from public, anon;
grant execute on function public.sortides_resum(jsonb, text) to authenticated, service_role;

-- ═══ 6. RPC del equipo: facetas con contadores «tipo tienda online» ══════════════════════════════
-- Para cada dimensión d, cuenta las filas cuya `falla` ⊆ {d}: cumplen todos los filtros salvo,
-- quizá, el de d. Las opciones marcadas salen siempre (aunque se queden con n = 0) para poder
-- desmarcarlas. Orden estable: por etiqueta (sin acentos), nulls al final; el frontend reordena
-- las listas cerradas (modalitat, tipus_operacio, estat) con su propio orden.
create or replace function public.sortides_facetes(p_filtres jsonb default '{}'::jsonb)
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
    raise exception 'Nomes l''equip consulta les entrades i sortides' using errcode = '42501';
  end if;
  v_f := public.sortides_filtres_norm(p_filtres);

  with b as materialized (
    -- Solo las filas que pueden contar en alguna dimensión (como mucho, una falla).
    select s.* from public.sortides_files(v_f) s where cardinality(s.falla) <= 1
  ), dims(dim, ordre) as (
    values ('ofertant', 1), ('receptor', 2), ('producte', 3), ('familia', 4), ('zona', 5),
           ('modalitat', 6), ('tipus_operacio', 7), ('estat', 8), ('causa', 9),
           ('responsable', 10), ('projecte', 11)
  ), v as (
    select x.dim, x.valor, x.etiqueta, b.kg_sortida
      from b
     cross join lateral (values
       ('ofertant',       b.productor_id::text,   b.productor_nom),
       ('receptor',       b.entidad_id::text,     b.entidad_nom),
       ('producte',       b.producto,             b.producto),
       ('familia',        b.familia,              b.familia),
       ('zona',           b.zona,                 b.zona),
       ('modalitat',      b.modalitat,            b.modalitat),
       ('tipus_operacio', b.tipus_operacio,       b.tipus_operacio),
       ('estat',          b.estat,                b.estat),
       ('causa',          b.causa_codigo,         b.causa_nom),
       ('responsable',    b.responsable_id::text, b.responsable_nom),
       ('projecte',       b.projecte_id::text,    nullif(concat_ws(' · ', b.projecte_codi, b.projecte_nom), ''))
     ) as x(dim, valor, etiqueta)
     where cardinality(b.falla) = 0 or b.falla[1] = x.dim
  ), g as (
    select v.dim, v.valor, max(v.etiqueta) as etiqueta, count(*) as n,
           coalesce(sum(v.kg_sortida), 0) as kg
      from v
     group by v.dim, v.valor
  ), sel as (
    -- Lo marcado en el filtro (ya normalizado: uuid canónicos, sin repetidos).
    -- El `case` evita leer como lista `desde`, `hasta` o `cerca` (el `where` no garantiza el orden).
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
    -- Una opción marcada que se ha quedado sin filas: su etiqueta, de los catálogos.
    select o.dim, o.valor, o.n, o.kg, o.seleccionat,
           coalesce(o.etiqueta,
             case when o.etiqueta is null and o.n = 0 and o.valor is not null then
               case o.dim
                 when 'ofertant'    then (select coalesce(nullif(p.empresa, ''), p.name)
                                            from productores p where p.id::text = o.valor)
                 when 'receptor'    then (select en.nombre from entidades en where en.id::text = o.valor)
                 when 'causa'       then (select ca.nombre from causas ca where ca.codigo = o.valor)
                 when 'responsable' then (select coalesce(nullif(btrim(rp.nombre), ''), rp.email)
                                            from perfiles rp where rp.id::text = o.valor)
                 when 'projecte'    then (select concat_ws(' · ', ps.codi, ps.nom)
                                            from projectes_subvencions ps where ps.id::text = o.valor)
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

revoke execute on function public.sortides_facetes(jsonb) from public, anon;
grant execute on function public.sortides_facetes(jsonb) to authenticated, service_role;

-- Sistema de filtros unificado (diciembre de 2026), 1 de 5: ORDEN POR COLUMNA en «Entrades i
-- sortides» (`sortides_llistat`), en el servidor porque la tabla está paginada.
--
-- Qué cambia:
--   1. `ordre_llistat(p_ordre, p_columnes)` (interna, sin EXECUTE para sesiones): el ÚNICO sitio
--      que parte un `p_ordre` de la forma `<col>_(asc|desc)` y lo contrasta con la lista blanca de
--      columnas de cada listado. Devuelve `{col, dir}` (text[2]) o null si `p_ordre` es null.
--      Inválido → `22023 ordre_invalid: <valor>`. La usan también las RPC de envases, espigolades,
--      interacciones e histórico de ofertas (20270627100100…100400).
--   2. `sortides_llistat`: `create or replace` con la MISMA firma `(p_filtres jsonb, p_ordre text,
--      p_limit integer, p_offset integer)` y la misma salida. `p_ordre` admite:
--        · los seis valores de hoy, que se traducen: `data_desc` (por defecto) · `data_asc` ·
--          `kg_desc` → `kg_sortida_desc` · `ofertant` → `ofertant_asc` · `receptor` →
--          `receptor_asc` · `producte` → `producte_asc`;
--        · `<col>_asc` / `<col>_desc` para las 18 columnas de la tabla (`COLUMNES_TAULA` de
--          `src/lib/sortidesAnalisi.ts`): data, ofertant, producte, varietat, familia, receptor,
--          kg_sortida, kg_recollits, modalitat, tipus_operacio, estat, causa, subcausa, zona,
--          responsable, projecte, coste_kg, valor_cost.
--
-- Sin SQL dinámico: tres claves tipadas (`k_text` sin acentos ni mayúsculas, `k_num`, `k_data`,
-- más `k_ts` para el desempate de la fecha) elegidas con `case`, y `order by` con un `case` por
-- sentido. Los nulos van SIEMPRE al final, en los dos sentidos. Las listas cerradas (modalitat,
-- tipus d'operació, estat) ordenan por su posición en el proceso, no por el texto. Desempate fijo,
-- el de hoy: `data_sortida desc, created_at desc, canalizacion_id`.
--
-- ⚠️ Compatible con el frontend publicado: misma firma, mismos valores de `p_ordre` con el mismo
-- resultado (`data_asc` sigue desempatando por `created_at asc`), mismos códigos de error en el
-- mismo orden (`ordre_invalid` el último). Solo lectura.

-- ═══ 1. Interna: partir y validar `p_ordre` ════════════════════════════════════════════════════
create or replace function public.ordre_llistat(p_ordre text, p_columnes text[])
returns text[]
language plpgsql
immutable
set search_path = public, pg_temp
as $$
declare
  v_m text[];
begin
  if p_ordre is null then
    return null;
  end if;
  v_m := regexp_match(p_ordre, '^([a-z_]+)_(asc|desc)$');
  if v_m is null or not (v_m[1] = any (p_columnes)) then
    raise exception 'ordre_invalid: %', p_ordre using errcode = '22023';
  end if;
  return v_m;
end;
$$;

revoke execute on function public.ordre_llistat(text, text[]) from public, anon, authenticated;
grant execute on function public.ordre_llistat(text, text[]) to service_role;

comment on function public.ordre_llistat(text, text[]) is
  'Interna (20270627100000): parte `<col>_(asc|desc)` y lo contrasta con la lista blanca del listado; 22023 ordre_invalid.';

-- ═══ 2. `sortides_llistat`: misma firma, orden por cualquier columna ═══════════════════════════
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
  v_o     text[];
  v_col   text;
  v_dir   text;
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
  -- Los valores heredados del frontend publicado.
  v_ordre := case v_ordre
               when 'kg_desc'  then 'kg_sortida_desc'
               when 'ofertant' then 'ofertant_asc'
               when 'receptor' then 'receptor_asc'
               when 'producte' then 'producte_asc'
               else v_ordre
             end;
  begin
    v_o := public.ordre_llistat(v_ordre, array[
      'data', 'ofertant', 'producte', 'varietat', 'familia', 'receptor', 'kg_sortida', 'kg_recollits',
      'modalitat', 'tipus_operacio', 'estat', 'causa', 'subcausa', 'zona', 'responsable', 'projecte',
      'coste_kg', 'valor_cost']);
  exception when invalid_parameter_value then
    -- El mensaje, con el valor que llegó (no con el traducido).
    raise exception 'ordre_invalid: %', p_ordre using errcode = '22023';
  end;
  v_col := v_o[1];
  v_dir := v_o[2];

  with b as materialized (
    select s.* from public.sortides_files(v_f) s where cardinality(s.falla) = 0
  ), k as (
    select b.*,
           case v_col
             when 'ofertant'    then public.unaccent(lower(b.productor_nom))
             when 'producte'    then public.unaccent(lower(b.producto))
             when 'varietat'    then public.unaccent(lower(b.variedad))
             when 'familia'     then public.unaccent(lower(b.familia))
             when 'receptor'    then public.unaccent(lower(b.entidad_nom))
             when 'causa'       then public.unaccent(lower(coalesce(b.causa_nom, b.causa_codigo)))
             when 'subcausa'    then public.unaccent(lower(coalesce(b.subcausa_nom, b.subcausa_codigo)))
             when 'zona'        then public.unaccent(lower(b.zona))
             when 'responsable' then public.unaccent(lower(b.responsable_nom))
             when 'projecte'    then public.unaccent(lower(nullif(concat_ws(' · ', b.projecte_codi, b.projecte_nom), '')))
           end as k_text,
           case v_col
             when 'kg_sortida'     then b.kg_sortida
             when 'kg_recollits'   then b.kg_recollits
             when 'coste_kg'       then b.coste_kg
             when 'valor_cost'     then b.valor_cost
             when 'modalitat'      then array_position(array['donacio', 'venda', 'maquila'], b.modalitat)
             when 'tipus_operacio' then array_position(array['excedent', 'espigolada'], b.tipus_operacio)
             when 'estat'          then array_position(array['pendent', 'programada', 'registrada', 'entregada',
                                                             'confirmada', 'conciliada', 'anulada'], b.estat)
           end::numeric as k_num,
           case when v_col = 'data' then b.data_sortida end as k_data,
           case when v_col = 'data' then b.created_at end   as k_ts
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
               k.data_sortida desc, k.created_at desc, k.canalizacion_id) as ord
      from k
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
             select jsonb_agg(to_jsonb(x) - 'falla' - 'ord' - 'k_text' - 'k_num' - 'k_data' - 'k_ts'
                              order by x.ord)
               from (select * from pagina where pagina.ord > p_offset
                      order by pagina.ord limit p_limit) x), '[]'::jsonb))
    into v_res;
  return v_res;
end;
$$;

revoke execute on function public.sortides_llistat(jsonb, text, integer, integer) from public, anon;
grant execute on function public.sortides_llistat(jsonb, text, integer, integer) to authenticated, service_role;

comment on function public.sortides_llistat(jsonb, text, integer, integer) is
  '«Entrades i sortides» (20270625100000; orden por columna 20270627100000): página filtrada, total y totales. p_ordre: data_desc·data_asc·kg_desc·ofertant·receptor·producte o <col>_(asc|desc). Solo equipo.';

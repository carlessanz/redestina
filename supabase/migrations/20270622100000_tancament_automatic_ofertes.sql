-- Fase 1 del plan, punto 4.5: CIERRE AUTOMÁTICO DE LAS OFERTAS CON DESTINO COMPLETO.
--
-- LA REGLA (la de siempre, `20270416100000`): una oferta pasa a `cerrada` (el Històric) cuando
-- el 100 % de sus kilos tiene destino —canalizaciones no anuladas + `excedente_destins`,
-- eliminación incluida, lo que cuenta `desti_excedent()`— y no queda ninguna canalización
-- abierta (`confirmada`/`entregada`). Con todo destinado y alguna recogida pendiente, `bloqueada`.
-- Si falta algo, sigue activa.
--
-- LOS TRES HUECOS QUE CIERRA:
--   1. Una oferta `no_colocada` (la pone el job `marcar_excedentes_vencidos()`) con
--      canalizaciones abiertas no cambiaba al completar su destino: `registrar_desti_final()`
--      solo pasaba a `bloqueada` las `publicada`/`parcial`, y `recalcula_estat_excedent()` no
--      miraba las `no_colocada`. Ahora, las dos: destino completo sin abiertas → `cerrada`
--      (ya lo hacía `registrar_desti_final()`); con abiertas → `bloqueada`; con kilos sin
--      destino → SE QUEDA `no_colocada`. Nunca vuelve a `publicada`/`parcial`: el job de
--      vencidas la volvería a marcar, y el aviso al productor ya salió (`desti_reclamat_at`).
--   2. El trigger de cierre al conciliar (`trg_excedentes_tanca_si_complet()`) no miraba las
--      `publicada`: una oferta con su única canalización conciliada al 100 % se quedaba
--      publicada. Ahora sí (inocuo: con kilos sin destino, no hace nada). Y una `no_colocada`
--      con destino completo y otra recogida aún abierta pasa a `bloqueada`.
--   3. Puesta al día, una vez, de las ofertas que ya cumplen la regla (apartado 4).
--
-- Mismas firmas, mismo `security definer set search_path = public, pg_temp` y mismos
-- permisos que las vigentes (`20270416100000` y `20270606100000`): se repiten abajo por
-- claridad, y `create or replace` no los toca.

-- ---------------------------------------------------------------------------
-- 1. `recalcula_estat_excedent()`: también las `no_colocada` (copia de 20270606100000)
-- ---------------------------------------------------------------------------
create or replace function public.recalcula_estat_excedent(p_excedente uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ex        excedentes;
  d         record;
  v_obertes int;
  v_estat   text;
begin
  select * into ex from excedentes where id = p_excedente for update;
  if ex.id is null then
    return null;
  end if;
  -- Solo los estados del ciclo vivo y, desde 20270622100000, la `no_colocada` (que solo puede
  -- AVANZAR hacia `bloqueada`/`cerrada`). Un borrador, una oferta por validar, cerrada o
  -- cancelada no se tocan: su estado lo deciden otras puertas.
  if ex.estado not in ('publicada', 'parcial', 'bloqueada', 'no_colocada') then
    return ex.estado;
  end if;

  select * into d from public.desti_excedent(ex.id);       -- sin las anuladas
  select count(*) into v_obertes from canalizaciones c
   where c.excedente_id = ex.id and c.estado in ('confirmada', 'entregada');

  if ex.estado = 'no_colocada' then
    -- 20270622100000: con kilos sin destino se queda como está; nunca vuelve a
    -- publicada/parcial (el job de vencidas la volvería a marcar).
    v_estat := case
      when d.kg_total > 0 and d.kg_sense_desti = 0 and v_obertes = 0 then 'cerrada'
      when d.kg_total > 0 and d.kg_sense_desti = 0 then 'bloqueada'
      else 'no_colocada'
    end;
  else
    v_estat := case
      -- Todo con destino y nada en curso: cerrada (la regla de `registrar_desti_final()` y de
      -- `trg_excedentes_tanca_si_complet()`).
      when d.kg_total > 0 and d.kg_sense_desti = 0 and v_obertes = 0 then 'cerrada'
      -- Todo con destino pero falta alguna recogida: bloqueada.
      when d.kg_total > 0 and d.kg_sense_desti = 0 then 'bloqueada'
      -- Algo canalizado o con destino externo: parcial.
      when d.kg_redestina + d.kg_externs > 0 then 'parcial'
      else 'publicada'
    end;
  end if;

  if v_estat is distinct from ex.estado then
    update excedentes
       set estado = v_estat,
           tancada_at = case when v_estat = 'cerrada' then now() else tancada_at end
     where id = ex.id;
  end if;
  return v_estat;
end;
$$;
revoke execute on function public.recalcula_estat_excedent(uuid) from public, anon, authenticated;
grant  execute on function public.recalcula_estat_excedent(uuid) to service_role;

comment on function public.recalcula_estat_excedent(uuid) is
  'Interna (20270606100000; no_colocada desde 20270622100000): única fuente del estado publicada/parcial/bloqueada/cerrada de una oferta, contando solo canalizaciones vivas (no anuladas) y destinos externos. Una no_colocada solo avanza a bloqueada/cerrada.';

-- ---------------------------------------------------------------------------
-- 2. `registrar_desti_final()`: la `no_colocada` con recogidas abiertas → bloqueada
-- ---------------------------------------------------------------------------
-- Copia de la vigente (20270416100000). Solo cambia la rama `elsif`: también `no_colocada`.
create or replace function public.registrar_desti_final(p_excedente uuid, p_destins jsonb)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public, pg_temp
as $$
declare
  ex       excedentes;
  v_intern boolean := (auth.uid() is null) or public.es_intern();
  v_item   jsonb;
  v_codi   text;
  v_kg     numeric;
  v_data   date;
  d        record;
  v_obertes int;
  v_estat  text;
begin
  select * into ex from excedentes where id = p_excedente for update;
  -- `coalesce(... , false)`: con `productor_id` nulo (o sin fila), un `in` daría NULL.
  if not v_intern and not coalesce(ex.productor_id in (select public.mis_productores()), false) then
    raise exception 'Aquesta oferta no és teva' using errcode = '42501';
  end if;
  if ex.id is null then
    raise exception 'oferta_inexistent' using errcode = '22023';
  end if;
  if ex.estado not in ('publicada', 'parcial', 'bloqueada', 'no_colocada') then
    raise exception 'estat_no_admet_desti' using errcode = '22023';
  end if;
  if p_destins is null or jsonb_typeof(p_destins) <> 'array' then
    raise exception 'destins_invalids' using errcode = '22023';
  end if;

  delete from excedente_destins where excedente_id = p_excedente;

  for v_item in select * from jsonb_array_elements(p_destins) loop
    v_codi := v_item->>'desti';
    v_kg   := nullif(v_item->>'kg', '')::numeric;
    v_data := nullif(v_item->>'data', '')::date;
    if not exists (select 1 from destins_finals f where f.codi = v_codi and f.actiu) then
      raise exception 'desti_desconegut' using errcode = '22023';
    end if;
    if v_kg is null or v_kg <= 0 then
      raise exception 'kg_invalids' using errcode = '22023';
    end if;
    if v_data is not null and v_data > (now() at time zone 'Europe/Madrid')::date then
      raise exception 'data_futura' using errcode = '22023';
    end if;
    insert into excedente_destins (excedente_id, desti_codi, kg, receptor, data, notes, registrat_per, origen)
    values (p_excedente, v_codi, v_kg,
            nullif(btrim(left(v_item->>'receptor', 200)), ''),
            v_data,
            nullif(btrim(left(v_item->>'notes', 400)), ''),
            auth.uid(),
            case when v_intern then 'equip' else 'productor' end);
  end loop;

  select * into d from public.desti_excedent(p_excedente);
  if d.kg_redestina + d.kg_externs > d.kg_total then
    raise exception 'massa_kg' using errcode = '22023';
  end if;

  -- ¿Queda alguna canalización en curso? Mientras haya una, la oferta no se cierra: falta la
  -- recogida (y la cierra el trigger de conciliación de abajo).
  select count(*) into v_obertes from canalizaciones c
   where c.excedente_id = p_excedente and c.estado in ('confirmada', 'entregada');

  v_estat := ex.estado;
  if d.kg_sense_desti = 0 then
    if v_obertes = 0 then
      v_estat := 'cerrada';
    -- 20270622100000: también la `no_colocada` (vencida) con recogidas abiertas.
    elsif ex.estado in ('publicada', 'parcial', 'no_colocada') then
      v_estat := 'bloqueada';
    end if;
  end if;

  if v_estat <> ex.estado then
    update excedentes
       set estado = v_estat,
           tancada_at = case when v_estat = 'cerrada' then now() else tancada_at end
     where id = p_excedente;
  end if;

  return jsonb_build_object(
    'estado', v_estat, 'kg_total', d.kg_total, 'kg_redestina', d.kg_redestina,
    'kg_externs', d.kg_externs, 'kg_sense_desti', d.kg_sense_desti);
end;
$$;

revoke execute on function public.registrar_desti_final(uuid, jsonb) from public, anon;
grant execute on function public.registrar_desti_final(uuid, jsonb) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. `trg_excedentes_tanca_si_complet()`: también `publicada`; `no_colocada` → bloqueada
-- ---------------------------------------------------------------------------
-- Copia de la vigente (20270416100000). El trigger `canalizaciones_tanca_excedent` no se
-- recrea: sigue apuntando a esta función.
create or replace function public.trg_excedentes_tanca_si_complet()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ex        excedentes;
  d         record;
  v_obertes int;
begin
  if new.estado is distinct from 'conciliada' or old.estado = 'conciliada' then
    return new;
  end if;
  select * into ex from excedentes where id = new.excedente_id for update;
  -- 20270622100000: también `publicada` (su única canalización, conciliada al 100 %).
  if ex.id is null or ex.estado not in ('publicada', 'parcial', 'bloqueada', 'no_colocada') then
    return new;
  end if;
  select * into d from public.desti_excedent(ex.id);
  select count(*) into v_obertes from canalizaciones c
   where c.excedente_id = ex.id and c.id <> new.id and c.estado in ('confirmada', 'entregada');
  if d.kg_sense_desti = 0 and v_obertes = 0 then
    update excedentes set estado = 'cerrada', tancada_at = now() where id = ex.id;
  elsif d.kg_sense_desti = 0 and ex.estado = 'no_colocada' then
    -- 20270622100000: destino completo, pero queda otra recogida abierta.
    update excedentes set estado = 'bloqueada' where id = ex.id;
  end if;
  return new;
end;
$$;

revoke execute on function public.trg_excedentes_tanca_si_complet() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 4. Puesta al día de lo que ya cumple la regla (una vez; idempotente)
-- ---------------------------------------------------------------------------
-- Las mismas transiciones, solo HACIA DELANTE (a `cerrada` o a `bloqueada`; nunca a
-- publicada/parcial). Una segunda pasada no encuentra nada: lo cerrado ya no entra en el
-- `where` y lo bloqueado tampoco.
-- En el clon del 30-11-2026: 3 a `cerrada` (E-E2E-D2-*, publicadas con su canalización
-- conciliada al 100 %) y 0 a `bloqueada`.

-- 4a. Destino completo y nada abierto → cerrada (fecha: la última conciliación, si la hay).
update public.excedentes e
   set estado = 'cerrada',
       tancada_at = coalesce(
         e.tancada_at,
         (select max(c.conciliada_at) from public.canalizaciones c
           where c.excedente_id = e.id and c.estado = 'conciliada'),
         now())
 where e.estado in ('publicada', 'parcial', 'bloqueada', 'no_colocada')
   and coalesce(e.kg_total, 0) > 0
   and not exists (select 1 from public.canalizaciones c
                    where c.excedente_id = e.id and c.estado in ('confirmada', 'entregada'))
   and (select dx.kg_sense_desti from public.desti_excedent(e.id) dx) = 0;

-- 4b. Destino completo con alguna recogida abierta → bloqueada.
update public.excedentes e
   set estado = 'bloqueada'
 where e.estado in ('publicada', 'parcial', 'no_colocada')
   and coalesce(e.kg_total, 0) > 0
   and exists (select 1 from public.canalizaciones c
                where c.excedente_id = e.id and c.estado in ('confirmada', 'entregada'))
   and (select dx.kg_sense_desti from public.desti_excedent(e.id) dx) = 0;

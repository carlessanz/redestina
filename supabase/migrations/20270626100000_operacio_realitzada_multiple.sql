-- «Registrar operació realitzada» con VARIOS productos (feedback Dani & Sebas 3.6; fase 6 del plan
-- de diciembre de 2026).
--
-- Hoy `registrar_operacio_realitzada(…)` (3.7, 20270619100200; firma vigente de
-- 20270623100000_envasos_retorn.sql) registra en un acto UNA operación ya hecha de UN producto:
-- oferta `origen='registre'` → asignación → recogida validada con la fecha real → destinos; solo el
-- ejercicio en curso y fuera de periodo certificado; sin avisos. La Fundació quiere registrar de una
-- vez una operación de VARIOS productos (una productora que dio calabaza, puerro y col a dos
-- entidades el mismo día).
--
-- 🔴 Ninguna regla se duplica: cada línea pasa por `registrar_operacio_realitzada()` tal cual, en
-- la misma transacción. Si UNA falla no queda nada (todo o nada) y el error se relanza con SU
-- SQLSTATE y SU mensaje, con `detail` = `{"linia": n, "producto": "…"}` (JSON en texto), el patrón
-- de las `*_multiple` de 20270620100500. Las N ofertas resultantes se agrupan en una
-- DISPONIBILIDAD (`disponibilitats`, `D-AAMMDD-XXX-N`, `excedentes.disponibilitat_id`), igual que
-- el alta multiproducto (`crear_disponibilitat`, 20270620100300), para que se vean como grupo
-- («Multiproducte · N»). No hay solicitud (`sollicituds_recollida`): las canalizaciones nacen y se
-- validan en el acto, como en la de un producto.
--
-- Qué es COMÚN a toda la operación (parámetro) y qué es de CADA producto (clave de la línea):
--   · Solo comunes: `p_productor`, `p_data`, `p_hora`, `p_ubicacion`. Una operación es un ofertante,
--     un día, un lugar y una hora; lo que varíe de eso es otra operación.
--   · Comunes que la línea puede SOBRESCRIBIR (clave presente en la línea, aunque sea `null`, manda):
--     `p_modalitat` → `modalitat`, `p_espigolada` → `espigolada`, `p_subcausa` → `subcausa`,
--     `p_observacions` → `observacions`, `p_retorn_envasos` → `retorn_envasos`,
--     `p_envasos_propietari` → `envasos_propietari`. Lo normal es que coincidan (una donación de
--     tres productos por el mismo exceso); la línea los cambia cuando no (una parte vendida, un
--     producto con cajas retornables y otro a granel).
--   · Solo de la línea: `producto` y `kg` (obligatorios), `destinataris`
--     `[{entidad_id, kg, preu_kg?, caixes?}]` (≥1), `destins` `[{desti, kg, receptor?, notes?}]`,
--     `variedad`, `coste_kg`, `id_excedente`, `texto_oferta`. Los kg y los destinatarios son por
--     producto: lo que cada entidad se llevó de cada uno.
--   · Una clave desconocida → `22023 linia_invalida` (un error de escritura del cliente no se
--     ignora en silencio).
--
-- `producte_repetit`: dos líneas con el mismo producto, la misma variedad y la misma modalidad
-- efectiva se rechazan. El mismo producto a varias entidades va en UNA línea (sus `destinataris`),
-- así que repetirlo así es una doble entrada. Sí se admite el mismo producto con OTRA variedad o
-- con OTRA modalidad (una parte donada y otra vendida): son dos ofertas distintas, como lo serían
-- registradas una a una.
--
-- Errores, en este orden:
--   1. `42501` sin sesión o sin `pot_aprovar()` (permiso ANTES que nada; `service_role` también,
--      como la de un producto: `validar_recollida` exige saber quién valida).
--   2. `22023 linies_invalides` (no es un array, menos de 2 o más de 10 líneas).
--   3. Por línea, sin escribir nada (`detail` `{linia, producto}`): `linia_invalida` (no es un
--      objeto, clave desconocida, un número o un booleano mal formado), `producte_repetit`
--      (`detail` añade `linia_anterior`).
--   4. Comunes (sin `detail`): `cal_data`, `data_futura`, `fora_exercici`, `productor_inexistent`,
--      `periode_certificat` (del donante), `ubicacio_aliena`. Son los mismos códigos y mensajes de
--      la de un producto, que los volvería a dar en la línea 1; se adelantan para que el diálogo no
--      marque una línea por un dato de la cabecera.
--   5. Los de cada línea, de `registrar_operacio_realitzada()` (y de lo que ella llama: P8,
--      `entitat_inactiva`, convenio `42501 sense_conveni`, `periode_certificat` de una entidad,
--      `kg_no_quadren`, `propietari_invalid`, `sense_retorn`…, y `23505` si un `id_excedente` ya
--      existe) con su código y mensaje intactos y `detail` `{linia, producto}`.

create or replace function public.registrar_operacio_realitzada_multiple(
  p_productor          uuid,
  p_data               date,
  p_linies             jsonb,
  p_modalitat          text    default null,
  p_ubicacion          uuid    default null,
  p_hora               time    default null,
  p_espigolada         boolean default false,
  p_subcausa           text    default null,
  p_observacions       text    default null,
  p_retorn_envasos     boolean default null,
  p_envasos_propietari text    default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_user     uuid := auth.uid();
  v_hoy      date := (now() at time zone 'Europe/Madrid')::date;
  -- Claves que admite una línea (las demás → `linia_invalida`).
  v_claus    text[] := array[
    'producto', 'kg', 'destinataris', 'destins', 'variedad', 'coste_kg', 'id_excedente',
    'texto_oferta', 'modalitat', 'espigolada', 'subcausa', 'observacions', 'retorn_envasos',
    'envasos_propietari'];
  v_n        integer;
  v_item     jsonb;
  v_ord      bigint;
  v_k        text;
  v_prod     text;
  v_mod      text;
  v_clau     text;
  v_vistes   jsonb := '{}'::jsonb;   -- clau (producto|variedad|modalitat) → nº de línea
  v_kg       numeric;
  v_cost     numeric;
  v_esp      boolean;
  v_ret      boolean;
  v_nom      text;
  v_pref     text;
  v_codi     text;
  v_disp     uuid;
  v_r        jsonb;
  v_res      jsonb := '[]'::jsonb;
  v_exs      uuid[] := '{}';
  v_kg_tot   numeric := 0;
  v_state    text;
  v_msg      text;
  v_hint     text;
begin
  -- (1) Permiso ANTES que nada (y antes que la existencia de lo que llegue).
  if v_user is null or not public.pot_aprovar() then
    raise exception 'Nomes l''equip pot registrar una operacio ja realitzada' using errcode = '42501';
  end if;

  -- (2) Las líneas: un array de 2 a 10.
  if p_linies is null or jsonb_typeof(p_linies) <> 'array'
     or jsonb_array_length(p_linies) < 2 or jsonb_array_length(p_linies) > 10 then
    raise exception 'linies_invalides: una operacio de diversos productes porta de 2 a 10 linies'
      using errcode = '22023';
  end if;
  v_n := jsonb_array_length(p_linies);

  -- (3) Forma de cada línea, sin escribir nada.
  for v_item, v_ord in select e, o from jsonb_array_elements(p_linies) with ordinality as t(e, o) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'linia_invalida: la linia % no es un objecte', v_ord using errcode = '22023',
        detail = jsonb_build_object('linia', v_ord, 'producto', null)::text;
    end if;
    v_prod := nullif(btrim(coalesce(v_item->>'producto', '')), '');
    for v_k in select jsonb_object_keys(v_item) loop
      if not (v_k = any (v_claus)) then
        raise exception 'linia_invalida: clau desconeguda %', v_k using errcode = '22023',
          detail = jsonb_build_object('linia', v_ord, 'producto', v_prod)::text;
      end if;
    end loop;
    -- Números y booleanos: mal formados → `linia_invalida` (no un 22P02 suelto).
    v_clau := null;
    begin
      v_clau := 'kg';             v_kg   := nullif(v_item->>'kg', '')::numeric;
      v_clau := 'coste_kg';       v_cost := nullif(v_item->>'coste_kg', '')::numeric;
      v_clau := 'espigolada';     v_esp  := nullif(v_item->>'espigolada', '')::boolean;
      v_clau := 'retorn_envasos'; v_ret  := nullif(v_item->>'retorn_envasos', '')::boolean;
    exception when invalid_text_representation or numeric_value_out_of_range then
      raise exception 'linia_invalida: % mal format', v_clau using errcode = '22023',
        detail = jsonb_build_object('linia', v_ord, 'producto', v_prod)::text;
    end;
    if (v_item ? 'destinataris') and jsonb_typeof(v_item->'destinataris') not in ('array', 'null') then
      raise exception 'linia_invalida: destinataris ha de ser una llista' using errcode = '22023',
        detail = jsonb_build_object('linia', v_ord, 'producto', v_prod)::text;
    end if;
    if (v_item ? 'destins') and jsonb_typeof(v_item->'destins') not in ('array', 'null') then
      raise exception 'linia_invalida: destins ha de ser una llista' using errcode = '22023',
        detail = jsonb_build_object('linia', v_ord, 'producto', v_prod)::text;
    end if;

    -- El mismo producto, variedad y modalidad efectiva dos veces: doble entrada.
    v_mod := lower(nullif(btrim(coalesce(
               case when v_item ? 'modalitat' then v_item->>'modalitat' else p_modalitat end, '')), ''));
    if v_prod is not null then
      v_clau := v_prod || '|' || lower(btrim(coalesce(v_item->>'variedad', ''))) || '|' || coalesce(v_mod, '');
      if v_vistes ? v_clau then
        raise exception 'producte_repetit: % surt mes d''un cop (posa totes les entitats a la mateixa linia)', v_prod
          using errcode = '22023',
          detail = jsonb_build_object('linia', v_ord, 'producto', v_prod,
                                      'linia_anterior', (v_vistes->>v_clau)::int)::text;
      end if;
      v_vistes := v_vistes || jsonb_build_object(v_clau, v_ord);
    end if;
  end loop;

  -- (4) Lo común, con los códigos y mensajes de la de un producto (que lo volvería a comprobar).
  if p_data is null then
    raise exception 'cal_data: cal la data de l''operacio' using errcode = '22023';
  end if;
  if p_data > v_hoy then
    raise exception 'data_futura: l''operacio no pot ser posterior a avui' using errcode = '22023';
  end if;
  if p_hora is not null and ((p_data + p_hora) at time zone 'Europe/Madrid') > now() then
    raise exception 'data_futura: l''hora de l''operacio encara no ha arribat' using errcode = '22023';
  end if;
  perform public.comprova_data_operativa(p_data, null, null);
  select coalesce(nullif(btrim(pr.empresa), ''), pr.name, '(ofertant)') into v_nom
    from productores pr where pr.id = p_productor;
  if not found then
    raise exception 'productor_inexistent' using errcode = '22023';
  end if;
  perform public.comprova_data_operativa(p_data, p_productor, null);
  if p_ubicacion is not null
     and not exists (select 1 from productor_ubicaciones u
                      where u.id = p_ubicacion and u.productor_id = p_productor) then
    raise exception 'ubicacio_aliena: el lloc no es d''aquest ofertant' using errcode = '22023';
  end if;

  -- (5) Cada línea, por la puerta de un producto. La clave presente en la línea manda sobre el
  --     parámetro común (aunque sea null).
  for v_item, v_ord in select e, o from jsonb_array_elements(p_linies) with ordinality as t(e, o) loop
    v_prod := nullif(btrim(coalesce(v_item->>'producto', '')), '');
    begin
      v_r := public.registrar_operacio_realitzada(
        p_productor          => p_productor,
        p_producto           => v_item->>'producto',
        p_kg                 => nullif(v_item->>'kg', '')::numeric,
        p_data               => p_data,
        p_modalitat          => case when v_item ? 'modalitat' then v_item->>'modalitat' else p_modalitat end,
        p_destinataris       => case when jsonb_typeof(v_item->'destinataris') = 'array'
                                     then v_item->'destinataris' end,
        p_destins            => coalesce(case when jsonb_typeof(v_item->'destins') = 'array'
                                              then v_item->'destins' end, '[]'::jsonb),
        p_variedad           => v_item->>'variedad',
        p_ubicacion          => p_ubicacion,
        p_espigolada         => coalesce(case when v_item ? 'espigolada'
                                              then nullif(v_item->>'espigolada', '')::boolean
                                              else p_espigolada end, false),
        p_subcausa           => case when v_item ? 'subcausa' then v_item->>'subcausa' else p_subcausa end,
        p_hora               => p_hora,
        p_coste_kg           => nullif(v_item->>'coste_kg', '')::numeric,
        p_observacions       => case when v_item ? 'observacions' then v_item->>'observacions'
                                     else p_observacions end,
        p_id_excedente       => v_item->>'id_excedente',
        p_texto_oferta       => v_item->>'texto_oferta',
        p_retorn_envasos     => case when v_item ? 'retorn_envasos'
                                     then nullif(v_item->>'retorn_envasos', '')::boolean
                                     else p_retorn_envasos end,
        p_envasos_propietari => case when v_item ? 'envasos_propietari' then v_item->>'envasos_propietari'
                                     else p_envasos_propietari end);
    exception when others then
      get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text, v_hint = pg_exception_hint;
      raise exception using errcode = v_state, message = v_msg, hint = coalesce(v_hint, ''),
        detail = jsonb_build_object('linia', v_ord, 'producto', v_prod)::text;
    end;

    v_exs    := v_exs || (v_r->>'excedente_id')::uuid;
    v_kg_tot := v_kg_tot + (v_r->>'kg_total')::numeric;
    v_res    := v_res || jsonb_build_array(
                  jsonb_build_object('linia', v_ord, 'producto', v_prod) || v_r);
  end loop;

  -- (6) La cabecera que las agrupa: `D-AAMMDD-XXX-N` con la fecha de la OPERACIÓN (como su `E-…`)
  --     y el correlativo de `siguiente_numero` (el mismo contador que el alta multiproducto, así que
  --     no chocan). Por si un código ya existiera (series reiniciadas), se salta el usado.
  v_pref := 'D-' || to_char(p_data, 'YYMMDD') || '-' || public.siglas_oferta(v_nom);
  for i in 1..5 loop
    v_codi := v_pref || '-' || public.siguiente_numero(v_pref, extract(year from p_data)::int);
    exit when not exists (select 1 from disponibilitats d where d.codi = v_codi);
    v_codi := null;
  end loop;
  if v_codi is null then
    raise exception 'disponibilitat_ocupada: %', v_pref using errcode = '22023';
  end if;

  insert into disponibilitats (codi, productor_id, created_by)
  values (v_codi, p_productor, v_user)
  returning id into v_disp;

  -- La columna de grupo solo la escribe una RPC del grupo (`trg_protegeix_grup`).
  perform set_config('redestina.escriu_grup', 'on', true);
  update excedentes set disponibilitat_id = v_disp where id = any (v_exs);
  perform set_config('redestina.escriu_grup', 'off', true);

  return jsonb_build_object(
    'disponibilitat_id', v_disp, 'codi', v_codi, 'productor_id', p_productor,
    'data', p_data, 'data_hora', v_res->0->'data_hora',
    'n_linies', v_n, 'kg_total', v_kg_tot, 'linies', v_res);
end;
$$;

revoke execute on function public.registrar_operacio_realitzada_multiple(
  uuid, date, jsonb, text, uuid, time, boolean, text, text, boolean, text) from public, anon;
grant execute on function public.registrar_operacio_realitzada_multiple(
  uuid, date, jsonb, text, uuid, time, boolean, text, text, boolean, text) to authenticated, service_role;

comment on function public.registrar_operacio_realitzada_multiple(
  uuid, date, jsonb, text, uuid, time, boolean, text, text, boolean, text) is
  'Fase 6 de diciembre (3.6, 20270626100000): registra en un acto una operación ya hecha de 2 a 10 '
  'productos (pot_aprovar, con sesión). Cada línea pasa por registrar_operacio_realitzada() (todo o '
  'nada; el error de una línea lleva detail {linia, producto}) y las ofertas se agrupan en una '
  'disponibilitat D-AAMMDD-XXX-N. Devuelve {disponibilitat_id, codi, productor_id, data, data_hora, '
  'n_linies, kg_total, linies[]}.';

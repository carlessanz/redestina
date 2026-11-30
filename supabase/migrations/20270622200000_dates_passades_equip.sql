-- Fase 2 (plan de diciembre de 2026): el EQUIPO puede registrar a posteriori.
--
-- Los técnicos registran días después operaciones que ya pasaron. Lo acordado: toda recogida sigue
-- colgando de una oferta y de su asignación; solo deja de bloquearse la FECHA PASADA, y solo para
-- una sesión del equipo (`auth.uid() is not null and es_intern()`), con dos límites —los mismos que
-- ya tenía `registrar_operacio_realitzada` (20270619100200)—:
--   · ejercicio en curso (`22023 fora_exercici`);
--   · nunca dentro de un periodo ya certificado del ofertante (CD de periodo o anual con número) ni
--     de la entidad (CR con número) (`22023 periode_certificat`).
-- Las entidades y los productores (externos) y `service_role` (WhatsApp, jobs): EXACTAMENTE como hoy.
--
-- Qué hace cada bloque:
--   1. `comprova_data_operativa(p_data, p_productor, p_entitats)` (interna, nueva): la regla de los
--      dos límites, extraída de `registrar_operacio_realitzada`.
--   2. `repreu_canalitzacio_mes(p_canalizacion, p_mes)` (interna, nueva): revalora una canalización
--      con el precio del MES REAL (D2: el mes del albarán). Extraída del paso (9) de
--      `registrar_operacio_realitzada`. No toca una anulada, conciliada ni certificada.
--   3. `registrar_operacio_realitzada`: misma firma; usa las dos anteriores (nada duplicado).
--   4. `comprova_hora_recollida` pasa a recibir la entidad (`p_entidad uuid default null`: drop +
--      create, una sola versión) y, para el equipo, deja de aplicar `hora_passada` y
--      `hora_fora_disponibilitat` (como ya pasaba con `dia_fora_dies`): si la fecha es pasada,
--      `comprova_data_operativa`. `hora_fora_franja`, igual para todos. `comprova_interes` le pasa
--      la entidad.
--   5. `aprova_resposta_intern` (el núcleo de `assignar_directe`, `assignar_directe_multiple`,
--      `aprovar_resposta`, `resoldre_sollicitud` y `respondre_proposta`): con sesión del equipo y la
--      recogida (la efectiva: la del equipo o, si no da ninguna, la que pidió la entidad) ya pasada,
--      se admite con `comprova_data_operativa` y se escribe con `redestina.registre_posteriori = on`
--      (ningún aviso: `crear_avis` no inserta) y `registre_demanat_at = now()` (el job
--      `programar_albarans_recollida` no le pide a la entidad que la registre). Sigue saliendo al
--      equipo como «per registrar» (`pendents_equip`: `canal_equip` mira `data_hora_recollida <=
--      now()`, no `registre_demanat_at`).
--   6. `avisa_sollicitud_resolta`: el mismo criterio para el aviso único de una solicitud
--      multiproducto (si el equipo la resuelve con la recogida ya pasada y aprueba alguna línea).
--   7. `modificar_assignacio` y `fixar_hora_recollida`: la misma rama cuando el equipo da una fecha
--      NUEVA ya pasada (admitida con `comprova_data_operativa`; avisos `recollida_canviada` y
--      `kg_assignats_canviats` silenciados con el indicador; `registre_demanat_at = now()`). Cambiar
--      solo los kg de una asignación con la fecha ya pasada sigue avisando, como antes.
--   8. `registrar_recollida_escriu`: la referencia de `data_anterior` pasa a ser
--      `least(created_at, data_hora_recollida) - 1 día` (una asignación hecha hoy con fecha de hace
--      cinco días admite registrar esa fecha); por debajo, el equipo (origen `equip`) pasa por
--      `comprova_data_operativa` y el externo sigue con `data_anterior`. Además, si el equipo
--      registra una recogida de OTRO MES que el de la valoración, la canalización se revalora con el
--      mes real (`repreu_canalitzacio_mes`) antes de validar: el ENT/REC y su precio, del mismo mes.
--   9. `marcar_excedentes_vencidos`: la fecha que vence es `greatest(disponible_hasta, día de alta)`;
--      una oferta dada de alta hoy con la disponibilidad ya pasada tiene el margen normal.
--
-- El indicador `redestina.registre_posteriori` se guarda y se restaura (`set_config(…, true)`, local a
-- la transacción) alrededor de cada escritura; ninguna sesión de PostgREST puede fijarlo.

-- ---------------------------------------------------------------------------
-- 1. `comprova_data_operativa`: ejercicio en curso y fuera de periodo certificado
-- ---------------------------------------------------------------------------
create or replace function public.comprova_data_operativa(p_data date, p_productor uuid, p_entitats uuid[])
returns void
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_hoy date := (now() at time zone 'Europe/Madrid')::date;
  v_nom text;
begin
  if p_data is null then
    return;
  end if;
  if extract(year from p_data) <> extract(year from v_hoy) then
    raise exception 'fora_exercici: nomes es poden registrar operacions de l''exercici %',
      extract(year from v_hoy)::int using errcode = '22023';
  end if;

  -- Periodos ya certificados: del donante (CD de periodo o anual con número) y de las entidades
  -- (CR con número). Cuentan los dos modos: mientras los datos de la Fundació sean provisionales
  -- todo se certifica en `prueba`, y un certificado emitido no recoge lo que se añada después.
  if p_productor is not null
     and (exists (select 1 from cierres_periodo cp
                   where cp.productor_id = p_productor and cp.abast = 'periode'
                     and cp.certificado_numero is not null
                     and p_data between cp.periodo_desde and cp.periodo_hasta)
          or exists (select 1 from cierres_donante cd
                       join cierres_ejercicio ce on ce.id = cd.cierre_id
                      where cd.productor_id = p_productor
                        and ce.ejercicio = extract(year from p_data)::int
                        and cd.certificado_numero is not null)) then
    select coalesce(nullif(btrim(pr.empresa), ''), pr.name) into v_nom
      from productores pr where pr.id = p_productor;
    raise exception 'periode_certificat: % ja te un certificat emes que cobreix el %',
      coalesce(v_nom, '(ofertant)'), p_data using errcode = '22023';
  end if;
  if coalesce(cardinality(p_entitats), 0) > 0
     and exists (select 1 from cierres_receptor cr
                  where cr.entidad_id = any(p_entitats)
                    and cr.certificado_numero is not null
                    and p_data between cr.periodo_desde and cr.periodo_hasta) then
    raise exception 'periode_certificat: una entitat destinataria ja te el certificat de recepcio que cobreix el %',
      p_data using errcode = '22023';
  end if;
end;
$$;

revoke execute on function public.comprova_data_operativa(date, uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.comprova_data_operativa(date, uuid, uuid[]) to service_role;

comment on function public.comprova_data_operativa(date, uuid, uuid[]) is
  'Interna (20270622200000). Una fecha pasada que registra el equipo: 22023 fora_exercici (fuera del '
  'ejercicio en curso) o periode_certificat (CD de periodo/anual con número del ofertante o CR con '
  'número de alguna entidad). Productor o entidades null: esa parte no se mira.';

-- ---------------------------------------------------------------------------
-- 2. `repreu_canalitzacio_mes`: el precio del mes real
-- ---------------------------------------------------------------------------
create or replace function public.repreu_canalitzacio_mes(p_canalizacion uuid, p_mes date)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  c       canalizaciones%rowtype;
  v       record;
  v_mes   date := date_trunc('month', p_mes)::date;
  v_aj    text := current_setting('redestina.ajust_preus', true);
  v_mot   text := current_setting('redestina.motiu_preu', true);
begin
  if v_mes is null then
    return;
  end if;
  select * into c from canalizaciones where id = p_canalizacion for update;
  -- Lo conciliado y lo certificado no se mueve (`canalizaciones_protegeix_preu` lo rechazaría
  -- igualmente fuera de este ajuste): su precio solo cambia validando el mes en Productes › Preus.
  if c.id is null or c.excedente_id is null or c.estado in ('anulada', 'conciliada')
     or c.preu_certificat is not null then
    return;
  end if;

  perform set_config('redestina.ajust_preus', 'on', true);
  perform set_config('redestina.motiu_preu', 'registre_posteriori', true);
  if c.preu_font = 'fixat' then
    -- Un coste fijado a mano para esta canalización se respeta; solo cambia el mes del albarán.
    update canalizaciones set preu_mes_albara = v_mes where id = c.id;
  else
    select * into v from public.valoracio_canalitzacio(c.excedente_id, v_mes);
    update canalizaciones
       set preu_mes_albara  = v_mes,
           coste_kg         = v.coste_kg,
           preu_font        = v.font,
           preu_mes_font    = v.mes_font,
           preu_font_dies   = v.dies,
           preu_provisional = coalesce(v.provisional, true)
     where id = c.id;
  end if;
  perform set_config('redestina.motiu_preu', coalesce(v_mot, ''), true);
  perform set_config('redestina.ajust_preus', coalesce(v_aj, ''), true);
end;
$$;

revoke execute on function public.repreu_canalitzacio_mes(uuid, date) from public, anon, authenticated;
grant execute on function public.repreu_canalitzacio_mes(uuid, date) to service_role;

comment on function public.repreu_canalitzacio_mes(uuid, date) is
  'Interna (20270622200000). Revalora una canalización con el precio del mes indicado (D2: el mes del '
  'albarán = el de la recogida real): preu_mes_albara + valoracio_canalitzacio. No toca anuladas, '
  'conciliadas ni certificadas; con coste fijado (preu_font = fixat) solo mueve el mes.';

-- ---------------------------------------------------------------------------
-- 3. `registrar_operacio_realitzada`: usa las dos internas (misma firma)
-- ---------------------------------------------------------------------------
-- Copia de la vigente (20270619100200) con tres cambios marcados «20270622200000».
create or replace function public.registrar_operacio_realitzada(
  p_productor uuid, p_producto text, p_kg numeric, p_data date, p_modalitat text,
  p_destinataris jsonb, p_destins jsonb default '[]'::jsonb, p_variedad text default null,
  p_ubicacion uuid default null, p_espigolada boolean default false, p_subcausa text default null,
  p_hora time default null, p_coste_kg numeric default null, p_observacions text default null,
  p_id_excedente text default null, p_texto_oferta text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_user    uuid := auth.uid();
  v_prev    text := current_setting('redestina.registre_posteriori', true);
  v_hoy     date := (now() at time zone 'Europe/Madrid')::date;
  v_mod     text := lower(nullif(btrim(coalesce(p_modalitat, '')), ''));
  v_esp     boolean := coalesce(p_espigolada, false);
  v_obs     text := nullif(btrim(coalesce(p_observacions, '')), '');
  v_kg      numeric;
  v_quan    timestamptz;
  v_mes     date;
  pr        productores%rowtype;
  v_prod    text;
  v_fam     text;
  v_eur     numeric;
  v_ubi     uuid;
  v_dest    jsonb := p_destinataris;
  v_dsts    jsonb := coalesce(p_destins, '[]'::jsonb);
  v_item    jsonb;
  v_ent     uuid;
  v_kgi     numeric;
  v_preu    numeric;
  v_caixes  integer;
  v_codi    text;
  v_kg_dest numeric := 0;
  v_kg_dsts numeric := 0;
  v_ents    uuid[] := '{}';
  v_linies  jsonb := '[]'::jsonb;
  v_dsts2   jsonb := '[]'::jsonb;
  v_nom     text;
  v_id      text;
  v_pref    text;
  v_n       integer;
  v_ex      uuid;
  c         canalizaciones%rowtype;
  v_canals  uuid[] := '{}';
  v_c       uuid;
  v_r       jsonb;
  v_res     jsonb := '[]'::jsonb;
  v_estat   text;
begin
  -- (0) Permiso ANTES que nada (y antes que la existencia de lo que llegue).
  if v_user is null or not public.pot_aprovar() then
    raise exception 'Nomes l''equip pot registrar una operacio ja realitzada' using errcode = '42501';
  end if;

  -- (1) Lo escalar.
  if v_mod is null or v_mod not in ('donacio', 'venda', 'maquila') then
    raise exception 'modalitat_invalida: %', coalesce(p_modalitat, '(cap)') using errcode = '22023';
  end if;
  if v_esp and v_mod <> 'donacio' then
    raise exception 'espigolada_nomes_donacio: una espigolada nomes pot ser donacio' using errcode = '22023';
  end if;
  if p_kg is null or p_kg <= 0 or p_kg > 1000000 then
    raise exception 'kg_invalids: els kg recollits han de ser mes que 0' using errcode = '22023';
  end if;
  v_kg := round(p_kg, 2);
  if p_data is null then
    raise exception 'cal_data: cal la data de l''operacio' using errcode = '22023';
  end if;
  if p_data > v_hoy then
    raise exception 'data_futura: l''operacio no pot ser posterior a avui' using errcode = '22023';
  end if;
  -- 20270622200000: el ejercicio, por la regla común (mismo código y mensaje, mismo orden).
  perform public.comprova_data_operativa(p_data, null, null);
  v_quan := (p_data + coalesce(p_hora, time '12:00')) at time zone 'Europe/Madrid';
  if v_quan > now() then
    if p_hora is not null then
      raise exception 'data_futura: l''hora de l''operacio encara no ha arribat' using errcode = '22023';
    end if;
    v_quan := now();   -- hoy sin hora: ahora
  end if;
  v_mes := date_trunc('month', p_data)::date;
  if v_obs is not null and char_length(v_obs) > 1000 then
    raise exception 'observacions_llargues: com a maxim 1000 caracters' using errcode = '22023';
  end if;
  if p_coste_kg is not null and p_coste_kg <= 0 then
    raise exception 'preu_invalid: el cost per kg ha de ser mes que 0' using errcode = '22023';
  end if;

  -- (2) El ofertante, el producto y el lugar.
  select * into pr from productores where id = p_productor;
  if pr.id is null then
    raise exception 'productor_inexistent' using errcode = '22023';
  end if;
  v_nom := coalesce(nullif(btrim(pr.empresa), ''), pr.name, '(ofertant)');
  select p.nombre, p.familia, p.eur_kg into v_prod, v_fam, v_eur
    from productos p where p.nombre = btrim(coalesce(p_producto, ''));
  if v_prod is null then
    raise exception 'producte_desconegut: %', coalesce(p_producto, '(cap)') using errcode = '22023';
  end if;
  if p_ubicacion is not null then
    if not exists (select 1 from productor_ubicaciones u
                    where u.id = p_ubicacion and u.productor_id = p_productor) then
      raise exception 'ubicacio_aliena: el lloc no es d''aquest ofertant' using errcode = '22023';
    end if;
    v_ubi := p_ubicacion;
  else
    select u.id into v_ubi from productor_ubicaciones u
     where u.productor_id = p_productor
     order by u.es_principal desc nulls last, u.id
     limit 1;
  end if;

  -- (3) Los destinatarios.
  if v_dest is null or jsonb_typeof(v_dest) <> 'array' or jsonb_array_length(v_dest) = 0 then
    raise exception 'cal_destinatari: cal almenys una entitat destinataria' using errcode = '22023';
  end if;
  for v_item in select * from jsonb_array_elements(v_dest) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'destinatari_invalid' using errcode = '22023';
    end if;
    begin
      v_ent    := nullif(v_item->>'entidad_id', '')::uuid;
      v_kgi    := nullif(v_item->>'kg', '')::numeric;
      v_preu   := nullif(v_item->>'preu_kg', '')::numeric;
      v_caixes := nullif(v_item->>'caixes', '')::integer;
    exception when invalid_text_representation or numeric_value_out_of_range then
      raise exception 'destinatari_invalid: %', v_item::text using errcode = '22023';
    end;
    if v_ent is null then
      raise exception 'destinatari_invalid: falta entidad_id' using errcode = '22023';
    end if;
    if v_ent = any(v_ents) then
      raise exception 'entitat_repetida: cada entitat un cop' using errcode = '22023';
    end if;
    if not exists (select 1 from entidades e where e.id = v_ent) then
      raise exception 'entitat_inexistent' using errcode = '22023';
    end if;
    if v_kgi is null or v_kgi <= 0 or v_kgi > 1000000 then
      raise exception 'kg_invalids: els kg de cada entitat han de ser mes que 0' using errcode = '22023';
    end if;
    if v_caixes is not null and v_caixes < 0 then
      raise exception 'destinatari_invalid: caixes negatives' using errcode = '22023';
    end if;
    if v_mod = 'venda' then
      if v_preu is null then
        raise exception 'cal_preu_acordat: una venda necessita el preu acordat' using errcode = '22023';
      end if;
      if v_preu < 0 then
        raise exception 'preu_invalid: el preu no pot ser negatiu' using errcode = '22023';
      end if;
    else
      v_preu := null;
    end if;
    v_ents    := v_ents || v_ent;
    v_kg_dest := v_kg_dest + round(v_kgi, 2);
    v_linies  := v_linies || jsonb_build_array(jsonb_build_object(
                   'entidad_id', v_ent, 'kg', round(v_kgi, 2), 'preu', v_preu, 'caixes', v_caixes));
  end loop;

  -- (4) Los destinos finales del sobrante.
  if jsonb_typeof(v_dsts) <> 'array' then
    raise exception 'destins_invalids' using errcode = '22023';
  end if;
  for v_item in select * from jsonb_array_elements(v_dsts) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'destins_invalids' using errcode = '22023';
    end if;
    v_codi := v_item->>'desti';
    if not exists (select 1 from destins_finals f where f.codi = v_codi and f.actiu) then
      raise exception 'desti_desconegut: %', coalesce(v_codi, '(cap)') using errcode = '22023';
    end if;
    begin
      v_kgi := nullif(v_item->>'kg', '')::numeric;
    exception when invalid_text_representation or numeric_value_out_of_range then
      raise exception 'destins_invalids: %', v_item::text using errcode = '22023';
    end;
    if v_kgi is null or v_kgi <= 0 then
      raise exception 'kg_invalids: els kg de cada desti han de ser mes que 0' using errcode = '22023';
    end if;
    v_kg_dsts := v_kg_dsts + round(v_kgi, 2);
    v_dsts2 := v_dsts2 || jsonb_build_array(jsonb_build_object(
                 'desti', v_codi, 'kg', round(v_kgi, 2), 'data', p_data,
                 'receptor', v_item->>'receptor', 'notes', v_item->>'notes'));
  end loop;

  if v_kg_dest + v_kg_dsts <> v_kg then
    raise exception 'kg_no_quadren: entitats (% kg) + destins (% kg) no sumen els % kg recollits',
      v_kg_dest, v_kg_dsts, v_kg using errcode = '22023';
  end if;

  -- (5) Periodos ya certificados del donante y de las entidades.
  --     20270622200000: la regla común `comprova_data_operativa` (mismos códigos y mensajes).
  perform public.comprova_data_operativa(p_data, p_productor, v_ents);

  -- (6) Convenios: el del ofertante aquí; el de cada entidad, en `comprova_interes` (dentro de
  --     `assignar_directe`). Tras la fecha de corte, `42501 sense_conveni`.
  perform public.exigir_convenio('productor', p_productor, v_mod, 'entrega');

  -- (7) El identificador.
  if p_id_excedente is not null then
    v_id := btrim(p_id_excedente);
    if v_id !~ '^E-[0-9]{6}-[A-Z]{3}-[A-Z]{3}-[1-9][0-9]*$'
       or substr(v_id, 3, 6) <> to_char(p_data, 'YYMMDD') then
      raise exception 'id_excedent_invalid: % (ha de ser E-%-XXX-YYY-N)', v_id, to_char(p_data, 'YYMMDD')
        using errcode = '22023';
    end if;
  else
    v_pref := 'E-' || to_char(p_data, 'YYMMDD') || '-' || public.siglas_oferta(v_nom)
              || '-' || public.siglas_oferta(v_prod);
    -- El contador no conoce los id de antes de existir (se numeraban contando filas): se salta
    -- el que ya esté usado (consulta exacta por el índice único, no un conteo).
    for i in 1..5 loop
      v_n  := public.siguiente_numero(v_pref, extract(year from p_data)::int);
      v_id := v_pref || '-' || v_n;
      exit when not exists (select 1 from excedentes e where e.id_excedente = v_id);
      v_id := null;
    end loop;
    if v_id is null then
      raise exception 'id_excedent_ocupat: %', v_pref using errcode = '22023';
    end if;
  end if;

  -- ═══ Desde aquí se escribe: sin avisos y sin el límite `data_anterior` ═══
  perform set_config('redestina.registre_posteriori', 'on', true);

  -- (8) La oferta.
  insert into excedentes (
    id_excedente, productor_id, ubicacion_id, familia, producto, variedad, kg_total,
    modalitat, modalitats, subcausa_codigo, disponible_desde, disponible_hasta,
    observacions, texto_oferta, valor_eur, coste_kg, estado, origen,
    producte_al_camp, espigolada_demanada, validada_at, validada_per)
  values (
    v_id, p_productor, v_ubi, v_fam, v_prod, nullif(btrim(coalesce(p_variedad, '')), ''), v_kg,
    v_mod, array[v_mod], nullif(btrim(coalesce(p_subcausa, '')), ''), p_data, p_data,
    v_obs, nullif(btrim(coalesce(p_texto_oferta, '')), ''), v_kg * coalesce(v_eur, 1), p_coste_kg,
    'publicada', 'registre',
    v_esp, v_esp, now(), v_user)
  returning id into v_ex;

  -- (9) Una asignación aprobada por destinatario (las reglas de siempre) y el precio del mes de
  --     la operación. 20270622200000: la revaloración, por `repreu_canalitzacio_mes`.
  for v_item in select * from jsonb_array_elements(v_linies) loop
    c := public.assignar_directe(
           v_ex, (v_item->>'entidad_id')::uuid, (v_item->>'kg')::numeric, v_mod, null,
           nullif(v_item->>'caixes', '')::integer, nullif(v_item->>'preu', '')::numeric,
           v_mod = 'venda', 'Operacio registrada a posteriori');

    if c.preu_mes_albara is distinct from v_mes then
      perform public.repreu_canalitzacio_mes(c.id, v_mes);
    end if;
    v_canals := v_canals || c.id;
  end loop;

  -- (10) La recogida: registrada por el equipo con la fecha real y validada (emite y concilia).
  foreach v_c in array v_canals loop
    perform public.registrar_recollida_escriu(v_c, 'coincideix', null, v_quan, null, v_user, 'equip');
    v_r := public.validar_recollida(v_c, null, 'Operacio registrada a posteriori');
    select v_res || jsonb_build_array(jsonb_build_object(
             'canalizacion_id', cc.id, 'entidad_id', cc.entidad_id, 'kg', cc.kg_conciliados,
             'estado', cc.estado, 'conciliat', coalesce((v_r->>'conciliat')::boolean, false),
             'sense_albara', coalesce((v_r->>'sense_albara')::boolean, false),
             'albara', case when v_r->>'albara_id' is not null then jsonb_build_object(
                         'id', v_r->>'albara_id', 'numero', v_r->>'albara', 'estat', v_r->>'estat') end,
             'rec', v_r->'rec'))
      into v_res
      from canalizaciones cc where cc.id = v_c;
  end loop;

  -- (11) El sobrante, a sus destinos finales.
  if jsonb_array_length(v_dsts2) > 0 then
    perform public.registrar_desti_final(v_ex, v_dsts2);
  end if;

  perform public.recalcula_estat_excedent(v_ex);
  select e.estado into v_estat from excedentes e where e.id = v_ex;

  perform set_config('redestina.registre_posteriori', coalesce(v_prev, ''), true);

  return jsonb_build_object(
    'excedente_id', v_ex, 'id_excedente', v_id, 'estado', v_estat,
    'data', p_data, 'data_hora', v_quan, 'kg_total', v_kg,
    'kg_destinataris', v_kg_dest, 'kg_destins', v_kg_dsts,
    'canalitzacions', v_res);
end;
$function$;

revoke execute on function public.registrar_operacio_realitzada(
  uuid, text, numeric, date, text, jsonb, jsonb, text, uuid, boolean, text, time, numeric, text, text, text)
  from public, anon;
grant execute on function public.registrar_operacio_realitzada(
  uuid, text, numeric, date, text, jsonb, jsonb, text, uuid, boolean, text, time, numeric, text, text, text)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4. `comprova_hora_recollida` (con la entidad) y `comprova_interes`
-- ---------------------------------------------------------------------------
-- Cambia el número de argumentos: drop + create (una sola versión; las llamadas con dos argumentos
-- siguen valiendo por el `default`). Es interna: la llama `comprova_interes`, que a su vez solo
-- llaman RPC `security definer`; deja de tener EXECUTE para `authenticated` (lo tenía sin usarlo).
drop function if exists public.comprova_hora_recollida(excedentes, timestamptz);

create or replace function public.comprova_hora_recollida(
  ex excedentes, p_quan timestamptz, p_entidad uuid default null)
returns void
language plpgsql
stable
set search_path = public, pg_temp
as $$
declare
  v_local timestamp := p_quan at time zone 'Europe/Madrid';
  v_noms  text[] := array['dilluns', 'dimarts', 'dimecres', 'dijous', 'divendres', 'dissabte', 'diumenge'];
  v_equip boolean := auth.uid() is not null and public.es_intern();
begin
  if p_quan is null then return; end if;
  if v_equip then
    -- 20270622200000: el equipo registra a posteriori. Ni `hora_passada` ni
    -- `hora_fora_disponibilitat`; una fecha pasada, dentro del ejercicio y fuera de lo certificado.
    if p_quan < now() - interval '1 hour' then
      perform public.comprova_data_operativa(
        v_local::date, ex.productor_id,
        case when p_entidad is null then null else array[p_entidad] end);
    end if;
  else
    if p_quan < now() - interval '1 hour' then
      raise exception 'hora_passada: la recollida no pot ser en el passat' using errcode = '22023';
    end if;
    if ex.disponible_hasta is not null and v_local::date > ex.disponible_hasta then
      raise exception 'hora_fora_disponibilitat: l''oferta es disponible fins al %', ex.disponible_hasta
        using errcode = '22023';
    end if;
    -- 20270618100200: los días de recogida de la oferta, solo para el receptor.
    if cardinality(ex.dies_recollida) > 0
       and auth.uid() is not null
       and not (extract(isodow from v_local)::smallint = any (ex.dies_recollida)) then
      raise exception 'dia_fora_dies: l''oferta nomes es recull els dies %',
        (select string_agg(v_noms[d], ', ' order by d)
           from (select distinct d::int as d from unnest(ex.dies_recollida) d where d between 1 and 7) x)
        using errcode = '22023';
    end if;
  end if;
  if ex.hora_recollida_inici is not null and ex.hora_recollida_fi is not null
     and (v_local::time < ex.hora_recollida_inici or v_local::time > ex.hora_recollida_fi) then
    raise exception 'hora_fora_franja: la franja de recollida es de % a %',
      to_char(ex.hora_recollida_inici, 'HH24:MI'), to_char(ex.hora_recollida_fi, 'HH24:MI')
      using errcode = '22023';
  end if;
end;
$$;

revoke execute on function public.comprova_hora_recollida(excedentes, timestamptz, uuid) from public, anon, authenticated;
grant execute on function public.comprova_hora_recollida(excedentes, timestamptz, uuid) to service_role;

comment on function public.comprova_hora_recollida(excedentes, timestamptz, uuid) is
  'Interna. La hora de recogida pedida: externo y service_role, 22023 hora_passada / '
  'hora_fora_disponibilitat / dia_fora_dies (solo con sesión) / hora_fora_franja; equipo '
  '(20270622200000), solo hora_fora_franja y, si es pasada, comprova_data_operativa '
  '(fora_exercici / periode_certificat).';

-- Copia de la vigente (20270607100000) con un único cambio: pasa la entidad.
create or replace function public.comprova_interes(
  p_excedente uuid, p_entidad uuid, p_kg numeric, p_preu numeric, p_modalitat text,
  p_recollida timestamptz)
returns text
language plpgsql
stable
set search_path = public, pg_temp
as $function$
declare
  ex     excedentes;
  v_mods text[];
  v_cand text[];
  v_mod  text;
begin
  if exists (select 1 from entidades where id = p_entidad and not activo) then
    raise exception 'entitat_inactiva: aquesta entitat no esta activa' using errcode = '22023';
  end if;

  select * into ex from excedentes where id = p_excedente;
  if ex.id is null or ex.estado not in ('publicada', 'parcial') then
    raise exception 'Aquesta oferta ja no esta disponible' using errcode = '22023';
  end if;

  v_mods := coalesce(ex.modalitats, array[ex.modalitat]);
  select coalesce(array_agg(c.modalitat), '{}') into v_cand
    from entidades e
    join organizaciones o on o.id = e.organizacion_id
    join modalitat_receptor_compat c on c.tipo_receptor = e.tipo_receptor
   where e.id = p_entidad and c.modalitat = any(v_mods)
     and (o.naturalesa_origen is distinct from 'confirmada'
          or exists (select 1 from modalitat_naturalesa_compat n
                      where n.naturalesa = o.naturalesa and n.modalitat = c.modalitat));

  if cardinality(v_cand) = 0 then
    raise exception 'Aquesta oferta no encaixa amb el tipus de receptor' using errcode = '22023';
  end if;
  if p_modalitat is not null then
    if not (p_modalitat = any(v_cand)) then
      raise exception 'Aquesta oferta no encaixa amb el tipus de receptor' using errcode = '22023';
    end if;
    v_mod := p_modalitat;
  elsif cardinality(v_cand) = 1 then
    v_mod := v_cand[1];
  else
    raise exception 'cal_modalitat: tria com vols rebre-la' using errcode = '22023';
  end if;

  perform public.exigir_convenio('entidad', p_entidad, v_mod, 'recibe');

  if p_kg is null or p_kg <= 0 then
    raise exception 'Cal indicar quants kg' using errcode = '22023';
  end if;
  if ex.kg_total is not null and p_kg > ex.kg_total then
    raise exception 'kg_maxim: com a maxim % kg', ex.kg_total using errcode = '22023';
  end if;
  -- 20270607100000 (deuda 180): el precio mínimo solo es de la VENTA. La maquila no lleva precio.
  if v_mod = 'venda' and ex.preu_minim is not null
     and (p_preu is null or p_preu < ex.preu_minim) then
    raise exception 'El preu ha de ser com a minim % EUR/kg', ex.preu_minim using errcode = '22023';
  end if;

  -- 20270622200000: con la entidad (el periodo certificado de su CR, si el equipo da fecha pasada).
  perform public.comprova_hora_recollida(ex, p_recollida, p_entidad);
  return v_mod;
end;
$function$;

revoke execute on function public.comprova_interes(uuid, uuid, numeric, numeric, text, timestamptz)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 5. `aprova_resposta_intern`: la fecha pasada del equipo
-- ---------------------------------------------------------------------------
-- Copia de la vigente (20270607100000) con el bloque de la hora y la escritura cambiados.
create or replace function public.aprova_resposta_intern(
  p_resposta uuid, p_kg numeric, p_preu numeric, p_motiu text, p_modalitat text,
  p_recollida timestamptz, p_preu_acceptat boolean, p_directa boolean)
returns canalizaciones
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  r        oferta_respuestas;
  ex       excedentes;
  c        canalizaciones;
  kg       numeric;
  v_mods   text[];
  v_val    text;
  v_aviso  text;
  v_quan   timestamptz;
  v_preu   numeric;
  v_acc    boolean;
  v_post   boolean := false;
  v_prev   text := current_setting('redestina.registre_posteriori', true);
begin
  select * into r from oferta_respuestas where id = p_resposta for update;
  if r.id is null or r.estado <> 'acceptada' or r.aprovacio <> 'pendent' then
    raise exception 'Aquesta resposta no es pot aprovar' using errcode = '22023';
  end if;

  select * into ex from excedentes where id = r.excedente_id for update;
  kg := coalesce(p_kg, r.kg_solicitados);
  if kg is null or kg <= 0 then
    raise exception 'Cal indicar els kg a canalitzar' using errcode = '22023';
  end if;

  v_mods := coalesce(ex.modalitats, array[coalesce(ex.modalitat, 'donacio')]);
  v_val := coalesce(p_modalitat, r.modalitat,
                    case when cardinality(v_mods) = 1 then v_mods[1] end);
  if v_val is null then
    raise exception 'cal_modalitat: tria la modalitat d''aquesta entrega' using errcode = '22023';
  end if;
  if not (v_val = any(v_mods)) then
    raise exception 'Aquesta oferta no s''ofereix en modalitat %', v_val using errcode = '22023';
  end if;

  -- La hora: la del equipo manda y se comprueba (solo «no pasada»: puede salirse de la franja
  -- si lo ha hablado con las dos partes); la de la entidad ya se comprobó al pedirla.
  -- 20270622200000: con sesión del EQUIPO y la recogida (la efectiva) ya pasada, es un registro a
  -- posteriori: dentro del ejercicio y fuera de lo certificado, sin avisos y sin pedirle a la
  -- entidad que la registre. Sin sesión del equipo, como antes.
  v_quan := coalesce(p_recollida, r.recollida_at);
  if v_quan is not null and v_quan < now() - interval '1 hour' then
    if auth.uid() is not null and public.es_intern() then
      perform public.comprova_data_operativa(
        (v_quan at time zone 'Europe/Madrid')::date, ex.productor_id, array[r.entidad_id]);
      v_post := true;
    elsif p_recollida is not null then
      raise exception 'hora_passada: la recollida no pot ser en el passat' using errcode = '22023';
    end if;
  end if;

  -- El precio: solo en venta.
  if v_val = 'venda' then
    v_preu := coalesce(p_preu, r.preu_ofert);
    v_acc  := coalesce(p_preu_acceptat, false);
    if v_preu is not null and v_preu < 0 then
      raise exception 'preu_invalid: el preu no pot ser negatiu' using errcode = '22023';
    end if;
    if v_acc and v_preu is null then
      raise exception 'cal_preu_acordat: una venda necessita el preu acordat' using errcode = '22023';
    end if;
  else
    v_preu := null;
    v_acc  := false;
  end if;

  v_aviso := public.exigir_convenio('productor', ex.productor_id, v_val, 'entrega');
  if v_aviso is not null then raise notice '%', v_aviso; end if;
  v_aviso := public.exigir_convenio('entidad', r.entidad_id, v_val, 'recibe');
  if v_aviso is not null then raise notice '%', v_aviso; end if;

  if v_post then
    perform set_config('redestina.registre_posteriori', 'on', true);
  end if;

  perform set_config('redestina.escriu_assignacio', 'on', true);
  insert into canalizaciones (excedente_id, entidad_id, kg_confirmados, estado, valorizacion,
                              data_hora_recollida, preu_acordat_kg, preu_acceptat_at, preu_acceptat_per,
                              registre_demanat_at)
  values (r.excedente_id, r.entidad_id, kg, 'confirmada', v_val, v_quan,
          v_preu,
          case when v_acc then now() end,
          case when v_acc then auth.uid() end,
          -- 20270622200000: ya pasó; la registra el equipo (el job no se la pide a la entidad).
          case when v_post then now() end)
  returning * into c;
  perform set_config('redestina.escriu_assignacio', 'off', true);

  update oferta_respuestas
     set aprovacio          = 'aprovada',
         aprovat_at         = now(),
         aprovat_per        = auth.uid(),
         assignacio_directa = coalesce(p_directa, false),
         motiu_aprovacio    = p_motiu,
         canalizacion_id    = c.id,
         kg_aprovats        = kg,
         modalitat          = v_val,
         recollida_at       = v_quan,
         preu_ofert         = case when v_val = 'venda' then coalesce(p_preu, r.preu_ofert) end
   where id = r.id;

  perform public.recalcula_estat_excedent(ex.id);

  if v_post then
    perform set_config('redestina.registre_posteriori', coalesce(v_prev, ''), true);
  end if;

  return c;
end;
$function$;

revoke execute on function public.aprova_resposta_intern(
  uuid, numeric, numeric, text, text, timestamptz, boolean, boolean) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. `avisa_sollicitud_resolta`: el mismo criterio para el aviso único
-- ---------------------------------------------------------------------------
-- Copia de la vigente (20270620100400) con un único cambio, marcado.
create or replace function public.avisa_sollicitud_resolta(p_sollicitud uuid, p_respostes uuid[])
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  s        sollicituds_recollida;
  d        disponibilitats;
  v_prod   text;
  v_mun    text;
  v_ent    text;
  v_linies jsonb;
  v_lprod  jsonb;
  v_napr   int;
  v_nreb   int;
  v_quan   timestamptz;
  v_n      int := 0;
begin
  select * into s from sollicituds_recollida where id = p_sollicitud;
  if s.id is null or cardinality(coalesce(p_respostes, '{}')) = 0 then return 0; end if;
  select * into d from disponibilitats where id = s.disponibilitat_id;
  select coalesce(nullif(p.empresa, ''), p.name), p.poblacion into v_prod, v_mun
    from productores p where p.id = d.productor_id;
  select e.nombre into v_ent from entidades e where e.id = s.entidad_id;

  select coalesce(jsonb_agg(jsonb_build_object(
           'resposta_id', r.id, 'excedente_id', e.id, 'producte', e.producto,
           'kg_sol', r.kg_solicitados, 'kg_apr', r.kg_aprovats, 'modalitat', r.modalitat,
           'estat', r.aprovacio,
           'motiu', case when r.aprovacio = 'rebutjada' then r.motiu_aprovacio end)
           order by e.producto, e.id), '[]'::jsonb),
         count(*) filter (where r.aprovacio = 'aprovada'),
         count(*) filter (where r.aprovacio = 'rebutjada'),
         max(r.recollida_at) filter (where r.aprovacio = 'aprovada'),
         coalesce(jsonb_agg(jsonb_build_object(
           'excedente_id', e.id, 'ref', e.id_excedente, 'producte', e.producto,
           'kg', r.kg_aprovats, 'modalitat', r.modalitat)
           order by e.producto, e.id) filter (where r.aprovacio = 'aprovada'), '[]'::jsonb),
         -- El municipio del lugar de la primera oferta (como `trg_respostes_avis`), o el de la ficha.
         coalesce(min(u.municipio), v_mun)
    into v_linies, v_napr, v_nreb, v_quan, v_lprod, v_mun
    from oferta_respuestas r
    join excedentes e on e.id = r.excedente_id
    left join productor_ubicaciones u on u.id = e.ubicacion_id
   where r.id = any (p_respostes);

  v_quan := coalesce(v_quan, s.recollida_at);

  -- 20270622200000: el equipo aprueba con la recogida ya pasada = registro a posteriori (como en
  -- `aprova_resposta_intern`): no se cuenta a nadie.
  if v_napr > 0 and v_quan is not null and v_quan < now() - interval '1 hour'
     and auth.uid() is not null and public.es_intern() then
    return 0;
  end if;

  if public.crear_avis('entidad', s.entidad_id, 'sollicitud_resolta', 'sollicitud_recollida', s.id,
       jsonb_build_object(
         'sollicitud_id', s.id, 'disponibilitat_id', d.id, 'codi', d.codi,
         'productor', v_prod, 'municipi', v_mun, 'recollida_at', v_quan,
         'n_aprovades', v_napr, 'n_rebutjades', v_nreb, 'linies', v_linies)) is not null then
    v_n := v_n + 1;
  end if;
  if v_napr > 0 and public.crear_avis('productor', d.productor_id, 'sollicitud_resolta',
       'sollicitud_recollida', s.id,
       jsonb_build_object(
         'sollicitud_id', s.id, 'disponibilitat_id', d.id, 'codi', d.codi,
         'entitat', v_ent, 'recollida_at', v_quan, 'n_aprovades', v_napr,
         'linies', v_lprod)) is not null then
    v_n := v_n + 1;
  end if;
  return v_n;
end;
$function$;

revoke execute on function public.avisa_sollicitud_resolta(uuid, uuid[]) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 7. `modificar_assignacio` y `fixar_hora_recollida`: la misma rama del equipo
-- ---------------------------------------------------------------------------
-- Copia de la vigente (20270608100100) con la hora y la escritura cambiadas.
create or replace function public.modificar_assignacio(
  p_canalizacion uuid, p_kg numeric default null, p_recollida timestamptz default null)
returns canalizaciones
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  c      canalizaciones;
  ex     excedentes;
  v_kg   numeric;
  v_quan timestamptz;
  a      record;
  l      jsonb;
  v_n    int;
  v_post boolean := false;
  v_prev text := current_setting('redestina.registre_posteriori', true);
begin
  if auth.uid() is not null and not public.pot_aprovar() then
    raise exception 'Nomes admin o super_admin poden modificar una assignacio' using errcode = '42501';
  end if;
  if p_kg is null and p_recollida is null then
    raise exception 'cal_canvi: no hi ha res a canviar' using errcode = '22023';
  end if;

  select * into c from canalizaciones where id = p_canalizacion for update;
  if c.id is null then
    raise exception 'canalitzacio_inexistent' using errcode = '22023';
  end if;
  if c.estado = 'anulada' then
    raise exception 'canalitzacio_anulada' using errcode = '22023';
  end if;
  if c.recollida_registrada_at is not null or c.recollida_validada_at is not null
     or c.estado = 'conciliada' then
    raise exception 'ja_registrada: la recollida ja esta registrada; no es pot modificar' using errcode = '22023';
  end if;
  -- Cualquier albarán vivo de la canalización (ENT/OPE y su REC propio) que ya no sea borrador.
  if exists (select 1 from albaranes al
              where al.canalizacion_id = c.id
                and al.estado not in ('borrador', 'anulado', 'rectificado')) then
    raise exception 'albara_emes: l''albara ja s''ha emes; anul.la l''assignacio' using errcode = '22023';
  end if;

  select * into ex from excedentes where id = c.excedente_id;
  if p_kg is not null then
    if p_kg <= 0 then
      raise exception 'Cal indicar els kg a canalitzar' using errcode = '22023';
    end if;
    if ex.kg_total is not null and p_kg > ex.kg_total then
      raise exception 'kg_maxim: com a maxim % kg', ex.kg_total using errcode = '22023';
    end if;
  end if;

  -- La regla del equipo: solo «no pasada». 20270622200000: con sesión del equipo, una fecha nueva
  -- ya pasada es un registro a posteriori (ejercicio en curso, fuera de lo certificado, sin
  -- avisos). Sin sesión (service_role), como antes. Cambiar solo los kg no entra aquí: avisa igual.
  if p_recollida is not null and p_recollida < now() - interval '1 hour' then
    if auth.uid() is not null and public.es_intern() then
      perform public.comprova_data_operativa(
        (p_recollida at time zone 'Europe/Madrid')::date, ex.productor_id, array[c.entidad_id]);
      v_post := true;
    else
      raise exception 'hora_passada: la recollida no pot ser en el passat' using errcode = '22023';
    end if;
  end if;

  v_kg   := coalesce(p_kg, c.kg_confirmados);
  v_quan := coalesce(p_recollida, c.data_hora_recollida);
  if v_kg is not distinct from c.kg_confirmados
     and v_quan is not distinct from c.data_hora_recollida then
    raise exception 'cal_canvi: no hi ha res a canviar' using errcode = '22023';
  end if;

  if v_post then
    perform set_config('redestina.registre_posteriori', 'on', true);
  end if;

  update canalizaciones
     set kg_confirmados      = v_kg,
         data_hora_recollida = v_quan,
         registre_demanat_at = case when v_post then coalesce(registre_demanat_at, now())
                                    when v_quan is distinct from c.data_hora_recollida
                                    then null else registre_demanat_at end
   where id = c.id
  returning * into c;

  -- Las líneas de sus albaranes en borrador: el ENT/OPE y, desde 20270608100100, su REC propio.
  -- (El REC HEREDADO —uno por oferta, sin `canalizacion_id`— lleva los kilos de toda la oferta y
  -- no se toca.)
  if p_kg is not null then
    for a in select al.id from albaranes al
              where al.canalizacion_id = c.id and al.tipo in ('ENT', 'OPE', 'REC')
                and al.estado = 'borrador' loop
      select count(*) into v_n from albaran_lineas where albaran_id = a.id;
      if v_n = 1 then
        update albaran_lineas set kg_previstos = v_kg where albaran_id = a.id;
      elsif v_n > 1 then
        for l in select * from jsonb_array_elements(public.repartir_kg_linies(a.id, v_kg)) loop
          update albaran_lineas set kg_previstos = (l->>'kg')::numeric
           where id = (l->>'linea_id')::uuid;
        end loop;
      end if;
    end loop;
  end if;

  update oferta_respuestas
     set kg_aprovats = v_kg, recollida_at = v_quan
   where canalizacion_id = c.id;

  perform public.recalcula_estat_excedent(c.excedente_id);

  if v_post then
    perform set_config('redestina.registre_posteriori', coalesce(v_prev, ''), true);
  end if;
  return c;
end;
$function$;

revoke execute on function public.modificar_assignacio(uuid, numeric, timestamptz) from public, anon;
grant execute on function public.modificar_assignacio(uuid, numeric, timestamptz) to authenticated, service_role;

-- Copia de la vigente (20270430100200) con la hora y la escritura cambiadas.
create or replace function public.fixar_hora_recollida(p_canalizacion uuid, p_quan timestamptz)
returns canalizaciones
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  c      canalizaciones%rowtype;
  ex     excedentes%rowtype;
  v_post boolean := false;
  v_prev text := current_setting('redestina.registre_posteriori', true);
begin
  if auth.uid() is not null and not public.es_intern() then
    raise exception 'Nomes l''equip pot fixar l''hora d''una recollida' using errcode = '42501';
  end if;
  if p_quan is null then
    raise exception 'cal_hora' using errcode = '22023';
  end if;
  select * into c from canalizaciones where id = p_canalizacion for update;
  if c.id is null then
    raise exception 'canalitzacio_inexistent' using errcode = '22023';
  end if;
  if c.estado = 'anulada' then
    raise exception 'canalitzacio_anulada' using errcode = '22023';
  end if;
  if c.recollida_registrada_at is not null or c.recollida_validada_at is not null then
    raise exception 'ja_registrada' using errcode = '22023';
  end if;
  if p_quan < now() - interval '1 hour' then
    -- 20270622200000: el equipo, con sesión, registra a posteriori; sin sesión, como antes.
    if auth.uid() is not null and public.es_intern() then
      select * into ex from excedentes where id = c.excedente_id;
      perform public.comprova_data_operativa(
        (p_quan at time zone 'Europe/Madrid')::date, ex.productor_id, array[c.entidad_id]);
      v_post := true;
    else
      raise exception 'hora_passada: la recollida no pot ser en el passat' using errcode = '22023';
    end if;
  end if;

  if v_post then
    perform set_config('redestina.registre_posteriori', 'on', true);
  end if;
  update canalizaciones
     set data_hora_recollida = p_quan,
         registre_demanat_at = case when v_post then now() end
   where id = c.id
  returning * into c;
  if v_post then
    perform set_config('redestina.registre_posteriori', coalesce(v_prev, ''), true);
  end if;
  return c;
end;
$function$;

revoke execute on function public.fixar_hora_recollida(uuid, timestamptz) from public, anon;
grant execute on function public.fixar_hora_recollida(uuid, timestamptz) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 8. `registrar_recollida_escriu`: la referencia de `data_anterior` y el mes real
-- ---------------------------------------------------------------------------
-- Copia de la vigente (20270619100100) con dos cambios, marcados.
create or replace function public.registrar_recollida_escriu(
  p_canalizacion uuid, p_resultat text, p_kg_reals numeric, p_data timestamptz,
  p_observacions text, p_per uuid, p_origen text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  v_esc     text := current_setting('redestina.escriu_recollida', true);
  c         canalizaciones%rowtype;
  s         albaranes%rowtype;
  v_assig   numeric;
  v_kg      numeric;
  v_obs     text := nullif(btrim(coalesce(p_observacions, '')), '');
  v_data    timestamptz;
  v_inc     jsonb;
  v_equip   boolean := auth.uid() is not null and public.es_intern() and p_origen = 'equip';
  v_prod    uuid;
  v_mes     date;
begin
  if p_origen not in ('entitat_receptora', 'equip') then
    raise exception 'origen_desconegut' using errcode = '22023';
  end if;
  select * into c from canalizaciones where id = p_canalizacion for update;
  if c.id is null then
    raise exception 'canalitzacio_inexistent' using errcode = '22023';
  end if;
  if c.estado = 'anulada' then
    raise exception 'canalitzacio_anulada' using errcode = '22023';
  end if;
  if c.recollida_registrada_at is not null or c.recollida_validada_at is not null then
    raise exception 'ja_registrada' using errcode = '22023';
  end if;

  -- (1) Lo declarado. «Coincideix» son exactamente los kilos asignados.
  if p_resultat is null or p_resultat not in ('coincideix', 'menys', 'mes') then
    raise exception 'resultat_invalid' using errcode = '22023';
  end if;
  v_assig := c.kg_confirmados;
  if p_resultat = 'coincideix' then
    v_kg := coalesce(p_kg_reals, v_assig);
    if v_assig is null or v_kg is distinct from v_assig then
      raise exception 'kg_no_coincideixen' using errcode = '22023';
    end if;
  else
    v_kg := p_kg_reals;
    if v_kg is null or v_kg < 0 or v_kg > 1000000 then
      raise exception 'kg_invalids' using errcode = '22023';
    end if;
    if v_kg = 0 then
      raise exception 'kg_zero' using errcode = '22023';
    end if;
    if v_assig is not null and p_resultat = 'menys' and v_kg >= v_assig then
      raise exception 'kg_no_menys' using errcode = '22023';
    end if;
    if v_assig is not null and p_resultat = 'mes' and v_kg <= v_assig then
      raise exception 'kg_no_mes' using errcode = '22023';
    end if;
    if v_obs is null then
      raise exception 'falta_motiu_diferencia' using errcode = '22023';
    end if;
  end if;
  v_kg := round(v_kg, 2);
  if v_obs is not null and char_length(v_obs) > 1000 then
    raise exception 'motiu_llarg' using errcode = '22023';
  end if;

  v_data := coalesce(p_data, now());
  if v_data > now() + interval '5 minutes' then
    raise exception 'data_futura' using errcode = '22023';
  end if;
  -- 20270619100100: un registro a posteriori (la canalización nace hoy) no tiene este límite.
  -- 20270622200000: la referencia es la más antigua entre el alta de la canalización y la recogida
  -- prevista (una asignación de hoy con fecha de hace días admite esa fecha). Por debajo, el equipo
  -- (con sesión, origen `equip`) registra a posteriori dentro del ejercicio y fuera de lo
  -- certificado; el externo y `service_role`, `data_anterior` como antes.
  if v_data < least(c.created_at, coalesce(c.data_hora_recollida, c.created_at)) - interval '1 day'
     and coalesce(current_setting('redestina.registre_posteriori', true), '') <> 'on' then
    if v_equip then
      select e.productor_id into v_prod from excedentes e where e.id = c.excedente_id;
      perform public.comprova_data_operativa(
        (v_data at time zone 'Europe/Madrid')::date, v_prod, array[c.entidad_id]);
    else
      raise exception 'data_anterior' using errcode = '22023';
    end if;
  end if;

  -- (2) La salida, y que nadie la haya confirmado ya por otro camino. 20270608100100 (D): una
  --     venta o una maquila no tiene albarán de Redestina; sin salida viva se registra igual. La
  --     donación la sigue necesitando.
  select * into s from albaranes
   where canalizacion_id = c.id and tipo in ('ENT', 'OPE')
     and estado not in ('anulado', 'rectificado')
   order by created_at desc limit 1
   for update;
  if s.id is null and coalesce(c.valorizacion, '') not in ('venda', 'maquila') then
    raise exception 'sense_albara' using errcode = '22023';
  end if;
  if s.id is not null
     and (s.estado in ('confirmado', 'conciliado')
          or exists (select 1 from enlaces_token t
                      where t.objeto_tipo = 'albaran' and t.objeto_id = s.id
                        and t.proposito = 'confirmacion_albaran'
                        and t.usado_at is not null and t.rol_parte = 'recibe')) then
    raise exception 'ja_registrada' using errcode = '22023';
  end if;
  if s.id is null and c.estado = 'conciliada' then
    raise exception 'ja_registrada' using errcode = '22023';
  end if;

  v_inc := case when p_resultat <> 'coincideix' then jsonb_build_object(
    'descripcion', v_obs, 'tipus', 'diferencia_kg', 'resultat', p_resultat,
    'kg_assignats', v_assig, 'kg_reals', v_kg, 'origen', p_origen,
    'registrada_at', now(), 'registrada_per', p_per) end;

  -- (3) Solo guardar.
  perform set_config('redestina.escriu_recollida', 'on', true);

  if s.id is not null then
    update enlaces_token set estado = 'revocado'
     where objeto_tipo = 'albaran' and objeto_id = s.id
       and proposito = 'confirmacion_albaran' and estado = 'activo'
       and (rol_parte = 'recibe' or rol_parte is null
            or (s.tipo = 'OPE' and rol_parte = 'entrega'));
  end if;

  update canalizaciones
     set kg_declarats             = v_kg,
         resultat_recollida       = p_resultat,
         observacions_recollida   = v_obs,
         recollida_real_at        = v_data,
         recollida_registrada_at  = now(),
         recollida_registrada_per = p_per,
         -- 20270610100100: quién la registró (nivel 2 = la entidad; nivel 1 = el equipo).
         recollida_origen         = p_origen,
         incidencia_recollida     = v_inc,
         recollida_retornada_at   = null,
         motiu_retorn             = null
   where id = c.id;

  perform set_config('redestina.escriu_recollida', coalesce(v_esc, ''), true);

  -- 20270622200000: el equipo registra una recogida de OTRO MES que el de la valoración (D2: el
  -- precio es el del mes del albarán, y el albarán lleva la fecha real). Solo el modelo de un REC
  -- por recogida: el REC heredado (uno por oferta o por jornada) sigue con su mes.
  v_mes := date_trunc('month', (v_data at time zone 'Europe/Madrid'))::date;
  if v_equip and c.estado <> 'conciliada' and c.preu_certificat is null
     and c.preu_mes_albara is distinct from v_mes
     and not exists (select 1 from albaranes a
                       join excedentes e on e.id = c.excedente_id
                      where a.tipo = 'REC' and a.estado <> 'anulado'
                        and ((a.excedente_id = e.id and a.canalizacion_id is null)
                             or (e.espigolada_id is not null and a.espigolada_id = e.espigolada_id))) then
    perform public.repreu_canalitzacio_mes(c.id, v_mes);
  end if;

  return jsonb_build_object(
    'estat', 'pendent_validacio',
    'kg_declarats', v_kg,
    'kg_assignats', v_assig,
    'resultat', p_resultat);
end;
$function$;

revoke execute on function public.registrar_recollida_escriu(uuid, text, numeric, timestamptz, text, uuid, text)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 9. `marcar_excedentes_vencidos`: el margen cuenta desde el alta si es posterior
-- ---------------------------------------------------------------------------
-- Copia de la vigente (20270416100100) con la fecha de vencimiento cambiada en sus dos ramas.
create or replace function public.marcar_excedentes_vencidos()
returns integer
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
  sense_validar integer;
  sense_sortida integer := 0;
  reclamats     integer := 0;
  r             record;
begin
  -- 20270622200000: vence el más tardío entre `disponible_hasta` y el día del alta (Madrid). Una
  -- oferta registrada hoy con la disponibilidad ya pasada tiene el mismo margen que las demás.
  update excedentes e
     set estado = 'cancelada',
         motivo_no_colocada = coalesce(e.motivo_no_colocada, 'no validada a temps')
   where e.estado = 'pendent_validacio'
     and e.disponible_hasta is not null
     and greatest(e.disponible_hasta, (e.created_at at time zone 'Europe/Madrid')::date) < current_date - 1;
  get diagnostics sense_validar = row_count;

  for r in
    select e.id, e.estado, e.productor_id, e.producto, e.id_excedente, dx.kg_sense_desti
      from excedentes e
      cross join lateral public.desti_excedent(e.id) dx
     where e.estado in ('borrador', 'publicada', 'parcial', 'bloqueada')
       and e.disponible_hasta is not null
       and greatest(e.disponible_hasta, (e.created_at at time zone 'Europe/Madrid')::date) < current_date - 1
       and e.desti_reclamat_at is null
       and dx.kg_sense_desti > 0
  loop
    if r.estado in ('borrador', 'publicada') then
      update excedentes
         set estado = 'no_colocada',
             motivo_no_colocada = coalesce(motivo_no_colocada, 'vencida sense destí registrat'),
             desti_reclamat_at = now()
       where id = r.id;
      sense_sortida := sense_sortida + 1;
    else
      update excedentes set desti_reclamat_at = now() where id = r.id;
      reclamats := reclamats + 1;
    end if;
    perform public.crear_avis('productor', r.productor_id, 'oferta_sense_desti', 'excedente', r.id,
      jsonb_build_object('producte', r.producto, 'ref', r.id_excedente, 'kg', r.kg_sense_desti));
  end loop;

  raise notice 'marcar_excedentes_vencidos: % sense sortida, % amb destí reclamat, % cancel·lades sense validar',
    sense_sortida, reclamats, sense_validar;
  return sense_sortida + reclamats + sense_validar;
end;
$function$;

revoke execute on function public.marcar_excedentes_vencidos() from public, anon, authenticated;

-- Fase 4 del plan de diciembre de 2026 (feedback 4.1-4.2, reunión del 30-11): las ESPIGOLADES sin
-- el ARA.
--
-- Una espigolada es una oferta de donación con el producto en el campo (`excedentes.tipus_operacio
-- = 'espigolada'`, generada de `espigolada_demanada` o del `espigolada_id` heredado). La Fundació
-- quiere agruparlas, imputarlas a un proyecto o subvención, saber qué entidad social acompaña la
-- jornada, cuántos participantes hubo (se completa DESPUÉS de la actividad, desde su ficha) y quién
-- del equipo es el responsable. Todo lo nuevo cuelga de la OFERTA; la tabla `espigoladas` (jornadas
-- del modelo anterior, deuda 192) no se toca: sus registros siguen siendo ofertas de tipo
-- espigolada y salen en el listado con su jornada como dato heredado.
--
-- Qué hace cada bloque:
--   1. `projectes_subvencions`: catálogo (codi único sin distinguir mayúsculas, nom, actiu). Lectura
--      del equipo; se escribe por `desar_projecte_subvencio` y `esborrar_projecte_subvencio`
--      (`pot_aprovar()`; en uso → se desactiva en vez de borrarse). El vaciado lo CONSERVA.
--   2. `espigolada_dades`: 1:1 con la oferta (proyecto, entidad social que acompaña, participantes,
--      observaciones). Lectura del equipo; se escribe por `desar_dades_espigolada` (estado completo:
--      un parámetro null VACÍA su campo). Entra en el vaciado; el borrado de una ficha la arrastra
--      por la cascada de la oferta (productor) o deja la entidad a null (entidad social).
--   3. `excedentes.responsable_id` (FK `perfiles`, `on delete set null`): el miembro del equipo
--      responsable de la oferta. Trigger `excedentes_responsable`: valida que sea una cuenta del
--      equipo activa y, si llega vacío, lo rellena (validada_per → la sesión del equipo → el autor
--      de la disponibilidad multiproducto). El servidor (`crear-oferta`) lo puede fijar en el
--      INSERT/UPDATE. Backfill de lo existente. RPC `fixar_responsable_oferta`. Al ser una FK a
--      `perfiles` con SET NULL, `equip_columnes_autoria()` la recoge sola: entra en el traspaso de
--      acciones al desactivar o borrar una cuenta del equipo (y cuenta para `cal_desti`).
--   4. El vaciado (`reiniciar_dades_operatives`): `espigolada_dades` en `v_ordre` y el catálogo en
--      `conserva`.
--   5. Lectura del equipo `espigolades_llistat(p_filtres, p_limit, p_offset)`: una fila por oferta
--      espigolada con sus salidas (`sortides_base`, la misma fila que «Entrades i sortides»).
--
-- ⚠️ Compatible hacia atrás: nada cambia de firma; `excedentes` gana una columna nullable.

-- ═══ 0. Ayudante: ¿es una cuenta del equipo activa? ═══════════════════════════════════════════
-- Explícito (no `es_intern()`): con `roles_activos` apagado `es_intern()` es cierto para todos,
-- y el responsable tiene que ser de verdad del equipo.
create or replace function public.es_compte_equip_activa(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select p_user is not null
     and exists (select 1
                   from usuario_roles r
                   join perfiles p on p.id = r.user_id
                  where r.user_id = p_user
                    and p.activo
                    and r.rol in ('super_admin', 'admin'));
$$;

revoke execute on function public.es_compte_equip_activa(uuid) from public, anon, authenticated;
grant execute on function public.es_compte_equip_activa(uuid) to service_role;

-- ═══ 1. Catálogo de proyectos y subvenciones ══════════════════════════════════════════════════
create table if not exists public.projectes_subvencions (
  id              uuid primary key default gen_random_uuid(),
  codi            text not null,
  nom             text not null,
  actiu           boolean not null default true,
  created_at      timestamptz not null default now(),
  creat_per       uuid references public.perfiles(id) on delete set null,
  actualitzat_at  timestamptz,
  actualitzat_per uuid references public.perfiles(id) on delete set null,
  constraint projectes_subvencions_codi_check check (btrim(codi) <> '' and char_length(codi) <= 40),
  constraint projectes_subvencions_nom_check  check (btrim(nom) <> '' and char_length(nom) <= 200)
);

create unique index if not exists projectes_subvencions_codi_uidx
  on public.projectes_subvencions (lower(codi));

comment on table public.projectes_subvencions is
  '20270624100000: proyectos y subvenciones a los que se imputa una espigolada. Catálogo: el vaciado '
  'lo conserva. Lectura del equipo; se escribe por desar_projecte_subvencio / '
  'esborrar_projecte_subvencio (pot_aprovar). En uso no se borra: se desactiva.';

alter table public.projectes_subvencions enable row level security;

revoke all on public.projectes_subvencions from anon, authenticated;
grant select on public.projectes_subvencions to authenticated;
grant all on public.projectes_subvencions to service_role;

drop policy if exists "projectes_subvencions: service_role" on public.projectes_subvencions;
create policy "projectes_subvencions: service_role" on public.projectes_subvencions
  for all to service_role using (true) with check (true);

drop policy if exists "projectes_subvencions: lectura equip" on public.projectes_subvencions;
create policy "projectes_subvencions: lectura equip" on public.projectes_subvencions
  for select to authenticated
  using ((select public.es_intern()));

-- ═══ 2. Los datos de una espigolada (1:1 con la oferta) ═══════════════════════════════════════
create table if not exists public.espigolada_dades (
  excedente_id        uuid primary key references public.excedentes(id) on delete cascade,
  projecte_id         uuid references public.projectes_subvencions(id),
  entitat_social_id   uuid references public.entidades(id) on delete set null,
  participants_totals integer,
  participants_nous   integer,
  participants_homes  integer,
  participants_dones  integer,
  observacions        text,
  actualitzat_at      timestamptz not null default now(),
  actualitzat_per     uuid references public.perfiles(id) on delete set null,
  constraint espigolada_dades_participants_check check (
    coalesce(participants_totals, 0) >= 0 and coalesce(participants_nous, 0) >= 0
    and coalesce(participants_homes, 0) >= 0 and coalesce(participants_dones, 0) >= 0
    and coalesce(participants_totals, 0) <= 100000),
  -- Coherencia: con desglose hace falta el total; los nuevos y la suma de hombres y mujeres, como
  -- mucho el total (puede haber quien no se declare).
  constraint espigolada_dades_coherencia_check check (
    (participants_totals is not null
     or (participants_nous is null and participants_homes is null and participants_dones is null))
    and coalesce(participants_nous, 0) <= coalesce(participants_totals, 0)
    and coalesce(participants_homes, 0) + coalesce(participants_dones, 0) <= coalesce(participants_totals, 0)),
  constraint espigolada_dades_observacions_check check (
    observacions is null or char_length(observacions) <= 400)
);

create index if not exists espigolada_dades_projecte_idx
  on public.espigolada_dades (projecte_id) where projecte_id is not null;
create index if not exists espigolada_dades_entitat_idx
  on public.espigolada_dades (entitat_social_id) where entitat_social_id is not null;

comment on table public.espigolada_dades is
  '20270624100000: datos de una oferta espigolada (tipus_operacio = espigolada): proyecto o '
  'subvención, entidad social que acompaña, participantes (después de la actividad) y '
  'observaciones. Solo equipo; se escribe por desar_dades_espigolada.';

alter table public.espigolada_dades enable row level security;

revoke all on public.espigolada_dades from anon, authenticated;
grant select on public.espigolada_dades to authenticated;
grant all on public.espigolada_dades to service_role;

drop policy if exists "espigolada_dades: service_role" on public.espigolada_dades;
create policy "espigolada_dades: service_role" on public.espigolada_dades
  for all to service_role using (true) with check (true);

drop policy if exists "espigolada_dades: lectura equip" on public.espigolada_dades;
create policy "espigolada_dades: lectura equip" on public.espigolada_dades
  for select to authenticated
  using ((select public.es_intern()));

-- ═══ 3. El responsable de la oferta ═══════════════════════════════════════════════════════════
alter table public.excedentes
  add column if not exists responsable_id uuid references public.perfiles(id) on delete set null;

create index if not exists excedentes_responsable_idx
  on public.excedentes (responsable_id) where responsable_id is not null;

comment on column public.excedentes.responsable_id is
  '20270624100000: miembro del equipo responsable de la oferta (cuenta del equipo activa). Si '
  'llega vacío lo rellena el trigger excedentes_responsable (validada_per → la sesión del equipo → '
  'el autor de la disponibilidad); el servidor lo puede fijar en el alta; el equipo lo cambia con '
  'fixar_responsable_oferta. Entra en el traspaso de acciones (equip_columnes_autoria). No es la '
  'columna de texto `responsable` (heredada, sin uso).';

-- Backfill ANTES del trigger: el primero que sea cuenta del equipo activa de quien validó la
-- oferta, quien creó su disponibilidad, quien creó la jornada heredada y quien aprobó su primera
-- asignación. Sin datos personales nuevos: solo enlaza cuentas que ya constan en la fila.
update public.excedentes e
   set responsable_id = c.cand
  from (
    select x.id,
           coalesce(
             case when public.es_compte_equip_activa(x.validada_per) then x.validada_per end,
             (select d.created_by from public.disponibilitats d
               where d.id = x.disponibilitat_id and public.es_compte_equip_activa(d.created_by)),
             (select es.creada_por from public.espigoladas es
               where es.id = x.espigolada_id and public.es_compte_equip_activa(es.creada_por)),
             (select r.aprovat_per from public.oferta_respuestas r
               where r.excedente_id = x.id and r.aprovat_per is not null
                 and public.es_compte_equip_activa(r.aprovat_per)
               order by r.aprovat_at nulls last, r.created_at
               limit 1)) as cand
      from public.excedentes x
     where x.responsable_id is null
  ) c
 where c.id = e.id
   and c.cand is not null;

create or replace function public.trg_excedentes_responsable()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_cand uuid;
begin
  -- Traspaso o borrado de una cuenta del equipo (20270514100000): el destino ya está validado.
  if tg_op = 'UPDATE' and coalesce(current_setting('redestina.traspas_autoria', true), '') = 'on' then
    return new;
  end if;

  if new.responsable_id is not null then
    if (tg_op = 'INSERT' or new.responsable_id is distinct from old.responsable_id)
       and not public.es_compte_equip_activa(new.responsable_id) then
      raise exception 'responsable_no_equip: el responsable ha de ser una compte de l''equip activa'
        using errcode = '22023';
    end if;
    return new;
  end if;

  -- Vaciado a propósito (tenía uno): se respeta.
  if tg_op = 'UPDATE' and old.responsable_id is not null then
    return new;
  end if;

  -- Vacío: quien validó, la sesión del equipo que escribe o el autor de la disponibilidad.
  if public.es_compte_equip_activa(new.validada_per) then
    v_cand := new.validada_per;
  elsif auth.uid() is not null and public.es_compte_equip_activa(auth.uid()) then
    v_cand := auth.uid();
  elsif new.disponibilitat_id is not null then
    select d.created_by into v_cand from disponibilitats d where d.id = new.disponibilitat_id;
    if not public.es_compte_equip_activa(v_cand) then
      v_cand := null;
    end if;
  end if;
  new.responsable_id := v_cand;
  return new;
end;
$$;

revoke execute on function public.trg_excedentes_responsable() from public, anon, authenticated;

drop trigger if exists excedentes_responsable on public.excedentes;
create trigger excedentes_responsable
  before insert or update of responsable_id, validada_per, disponibilitat_id
  on public.excedentes
  for each row execute function public.trg_excedentes_responsable();

-- El equipo fija (o cambia) el responsable de una oferta.
create or replace function public.fixar_responsable_oferta(p_excedente uuid, p_responsable uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ex excedentes%rowtype;
begin
  -- Permiso ANTES que existencia.
  if auth.uid() is not null and not public.es_intern() then
    raise exception 'Nomes l''equip fixa el responsable d''una oferta' using errcode = '42501';
  end if;
  select * into ex from excedentes where id = p_excedente for update;
  if ex.id is null then
    raise exception 'oferta_inexistent' using errcode = '22023';
  end if;
  if p_responsable is null then
    raise exception 'cal_responsable' using errcode = '22023';
  end if;
  if not public.es_compte_equip_activa(p_responsable) then
    raise exception 'responsable_no_equip: el responsable ha de ser una compte de l''equip activa'
      using errcode = '22023';
  end if;
  update excedentes set responsable_id = p_responsable where id = ex.id;
  return jsonb_build_object(
    'excedente_id',    ex.id,
    'responsable_id',  p_responsable,
    'responsable_nom', (select coalesce(nullif(btrim(pf.nombre), ''), pf.email)
                          from perfiles pf where pf.id = p_responsable));
end;
$$;

revoke execute on function public.fixar_responsable_oferta(uuid, uuid) from public, anon;
grant execute on function public.fixar_responsable_oferta(uuid, uuid) to authenticated, service_role;

-- ═══ 1 (bis). Alta, edición y baja de un proyecto ═════════════════════════════════════════════
-- Sin `p_id`: alta (`p_actiu` null = activo). Con `p_id`: edición (`p_actiu` null = no lo toca).
-- Todos los parámetros con default: PostgREST los pasa por nombre.
create or replace function public.desar_projecte_subvencio(p_id uuid default null,
                                                          p_codi text default null,
                                                          p_nom text default null,
                                                          p_actiu boolean default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_codi text := nullif(btrim(coalesce(p_codi, '')), '');
  v_nom  text := nullif(btrim(coalesce(p_nom, '')), '');
  v_row  projectes_subvencions%rowtype;
begin
  -- Permiso ANTES que existencia.
  if auth.uid() is not null and not public.pot_aprovar() then
    raise exception 'Nomes l''equip desa un projecte o subvencio' using errcode = '42501';
  end if;
  if p_id is not null and not exists (select 1 from projectes_subvencions where id = p_id) then
    raise exception 'projecte_inexistent' using errcode = '22023';
  end if;
  if v_codi is null then
    raise exception 'cal_codi' using errcode = '22023';
  end if;
  if v_nom is null then
    raise exception 'cal_nom' using errcode = '22023';
  end if;
  if char_length(v_codi) > 40 then
    raise exception 'codi_llarg: com a maxim 40 caracters' using errcode = '22023';
  end if;
  if char_length(v_nom) > 200 then
    raise exception 'nom_llarg: com a maxim 200 caracters' using errcode = '22023';
  end if;
  if exists (select 1 from projectes_subvencions
              where lower(codi) = lower(v_codi) and id is distinct from p_id) then
    raise exception 'codi_duplicat: ja hi ha un projecte amb el codi %', v_codi using errcode = '22023';
  end if;

  if p_id is null then
    insert into projectes_subvencions (codi, nom, actiu, creat_per)
    values (v_codi, v_nom, coalesce(p_actiu, true), auth.uid())
    returning * into v_row;
  else
    update projectes_subvencions
       set codi = v_codi, nom = v_nom, actiu = coalesce(p_actiu, actiu),
           actualitzat_at = now(), actualitzat_per = auth.uid()
     where id = p_id
    returning * into v_row;
  end if;

  return jsonb_build_object('id', v_row.id, 'codi', v_row.codi, 'nom', v_row.nom,
                            'actiu', v_row.actiu, 'nou', p_id is null);
end;
$$;

revoke execute on function public.desar_projecte_subvencio(uuid, text, text, boolean) from public, anon;
grant execute on function public.desar_projecte_subvencio(uuid, text, text, boolean) to authenticated, service_role;

-- En uso (alguna espigolada lo lleva) → se desactiva; si no, se borra. El jsonb lo dice.
create or replace function public.esborrar_projecte_subvencio(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_row  projectes_subvencions%rowtype;
  v_usos bigint;
begin
  -- Permiso ANTES que existencia.
  if auth.uid() is not null and not public.pot_aprovar() then
    raise exception 'Nomes l''equip esborra un projecte o subvencio' using errcode = '42501';
  end if;
  select * into v_row from projectes_subvencions where id = p_id for update;
  if v_row.id is null then
    raise exception 'projecte_inexistent' using errcode = '22023';
  end if;
  select count(*) into v_usos from espigolada_dades where projecte_id = v_row.id;
  if v_usos > 0 then
    update projectes_subvencions
       set actiu = false, actualitzat_at = now(), actualitzat_per = auth.uid()
     where id = v_row.id and actiu;
    return jsonb_build_object('id', v_row.id, 'accio', 'desactivat', 'usos', v_usos);
  end if;
  delete from projectes_subvencions where id = v_row.id;
  return jsonb_build_object('id', v_row.id, 'accio', 'esborrat', 'usos', 0);
end;
$$;

revoke execute on function public.esborrar_projecte_subvencio(uuid) from public, anon;
grant execute on function public.esborrar_projecte_subvencio(uuid) to authenticated, service_role;

-- ═══ 2 (bis). Guardar los datos de una espigolada ═════════════════════════════════════════════
-- ESTADO COMPLETO: cada llamada deja la fila como dicen los parámetros (un null VACÍA su campo),
-- igual que `desar_excedents_diagnostic`: la ficha manda siempre el formulario entero. El proyecto
-- inactivo solo se rechaza si se CAMBIA a él (una espigolada que ya lo llevaba lo conserva).
create or replace function public.desar_dades_espigolada(p_excedente uuid,
                                                        p_projecte uuid default null,
                                                        p_entitat_social uuid default null,
                                                        p_totals integer default null,
                                                        p_nous integer default null,
                                                        p_homes integer default null,
                                                        p_dones integer default null,
                                                        p_observacions text default null)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  ex      excedentes%rowtype;
  v_act   espigolada_dades%rowtype;
  v_pactiu boolean;
  v_tipus text;
  v_obs   text := nullif(btrim(coalesce(p_observacions, '')), '');
begin
  -- Permiso ANTES que existencia.
  if auth.uid() is not null and not public.es_intern() then
    raise exception 'Nomes l''equip desa les dades d''una espigolada' using errcode = '42501';
  end if;
  select * into ex from excedentes where id = p_excedente for update;
  if ex.id is null then
    raise exception 'oferta_inexistent' using errcode = '22023';
  end if;
  if ex.tipus_operacio is distinct from 'espigolada' then
    raise exception 'no_es_espigolada: aquesta oferta no es una espigolada' using errcode = '22023';
  end if;
  select * into v_act from espigolada_dades where excedente_id = ex.id;

  if p_projecte is not null then
    select pr.actiu into v_pactiu from projectes_subvencions pr where pr.id = p_projecte;
    if v_pactiu is null then
      raise exception 'projecte_inexistent' using errcode = '22023';
    end if;
    if not v_pactiu and p_projecte is distinct from v_act.projecte_id then
      raise exception 'projecte_inactiu: aquest projecte o subvencio esta desactivat' using errcode = '22023';
    end if;
  end if;

  if p_entitat_social is not null then
    select en.tipo_receptor into v_tipus from entidades en where en.id = p_entitat_social;
    if not found then
      raise exception 'entitat_inexistent' using errcode = '22023';
    end if;
    if v_tipus is distinct from 'social' then
      raise exception 'entitat_no_social: l''entitat que acompanya ha de ser una entitat social'
        using errcode = '22023';
    end if;
  end if;

  if coalesce(p_totals, 0) < 0 or coalesce(p_nous, 0) < 0 or coalesce(p_homes, 0) < 0
     or coalesce(p_dones, 0) < 0 or coalesce(p_totals, 0) > 100000
     or (p_totals is null and (p_nous is not null or p_homes is not null or p_dones is not null))
     or coalesce(p_nous, 0) > coalesce(p_totals, 0)
     or coalesce(p_homes, 0) + coalesce(p_dones, 0) > coalesce(p_totals, 0) then
    raise exception 'participants_incoherents: els nous i la suma d''homes i dones no poden passar del total'
      using errcode = '22023';
  end if;

  if v_obs is not null and char_length(v_obs) > 400 then
    raise exception 'observacions_llargues: com a maxim 400 caracters' using errcode = '22023';
  end if;

  insert into espigolada_dades as d (excedente_id, projecte_id, entitat_social_id, participants_totals,
                                     participants_nous, participants_homes, participants_dones,
                                     observacions, actualitzat_at, actualitzat_per)
  values (ex.id, p_projecte, p_entitat_social, p_totals, p_nous, p_homes, p_dones, v_obs,
          now(), auth.uid())
  on conflict (excedente_id) do update
     set projecte_id         = excluded.projecte_id,
         entitat_social_id   = excluded.entitat_social_id,
         participants_totals = excluded.participants_totals,
         participants_nous   = excluded.participants_nous,
         participants_homes  = excluded.participants_homes,
         participants_dones  = excluded.participants_dones,
         observacions        = excluded.observacions,
         actualitzat_at      = excluded.actualitzat_at,
         actualitzat_per     = excluded.actualitzat_per
  returning * into v_act;

  return jsonb_build_object(
    'excedente_id',        v_act.excedente_id,
    'projecte_id',         v_act.projecte_id,
    'entitat_social_id',   v_act.entitat_social_id,
    'participants_totals', v_act.participants_totals,
    'participants_nous',   v_act.participants_nous,
    'participants_homes',  v_act.participants_homes,
    'participants_dones',  v_act.participants_dones,
    'observacions',        v_act.observacions,
    'actualitzat_at',      v_act.actualitzat_at);
end;
$$;

revoke execute on function public.desar_dades_espigolada(uuid, uuid, uuid, integer, integer, integer, integer, text) from public, anon;
grant execute on function public.desar_dades_espigolada(uuid, uuid, uuid, integer, integer, integer, integer, text) to authenticated, service_role;

-- ═══ 4. El vaciado: `espigolada_dades` antes que `excedentes`; el catálogo se conserva ════════
-- Copia de la definición vigente (20270623100000_envasos_retorn.sql, sacada con
-- pg_get_functiondef) con dos cambios: `espigolada_dades` en `v_ordre` y `projectes_subvencions`
-- en `conserva`.
CREATE OR REPLACE FUNCTION public.reiniciar_dades_operatives(p_executar boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  -- El ORDEN de borrado: lo que apunta antes que lo apuntado, y siempre antes de que una FK con
  -- `on delete set null` convierta el borrado en un UPDATE que dispararía triggers de control
  -- (`convenios_control`, `respuestas_control_aprovacio`…). Las tablas que caen en cascada se
  -- listan igualmente para contarlas.
  v_ordre text[] := array[
    -- firmas y regeneraciones (apuntan a documentos y evidencias)
    'firmes_document', 'regeneracions_documents',
    -- cierres y certificados (apuntan a albaranes, canalizaciones, excedentes, documentos externos)
    'cierre_donante_lineas', 'cierre_periodo_lineas', 'cierre_receptor_lineas',
    'cierres_periodo', 'cierres_donante', 'cierres_ejercicio', 'cierres_receptor',
    -- documentos (su trigger borra los enlaces de firma de documento)
    'documento_envios', 'documentos',
    -- albaranes
    'albaran_lineas', 'albaranes',
    -- convenios ANTES que sus enlaces (`enlace_id` es set null)
    'convenios',
    -- consentimientos de organización (ver abajo) van aquí, antes que enlaces y organizaciones
    'evidencias', 'enlaces_token',
    'documentos_externos',
    -- ofertas y todo lo que cuelga (respuestas ANTES que canalizaciones: `canalizacion_id` set null)
    'oferta_respuestas',
    -- 20270623100000: los retornos de envases (cuelgan de la canalización, en cascada)
    'envasos_retorns',
    'canalizaciones_preu_hist', 'canalizaciones',
    -- 20270624100000: los datos de las espigolades (cuelgan de la oferta, en cascada)
    'espigolada_dades',
    'excedente_destins', 'excedentes_canvis', 'intake_sessions', 'excedentes', 'espigoladas',
    -- 20270620100200 (fase 6, 3.3): los grupos multiproducto, después de lo que los apunta
    'sollicituds_recollida', 'disponibilitats',
    -- plan de prevención: expedientes (restrict a las fichas) antes que planes y diagnósticos
    'pla_accions', 'pla_objectius', 'pla_processos', 'pla_quantificacio', 'pla_seguiments',
    'pla_verificacions', 'pla_visites', 'expedients_prevencion', 'planes_prevencion',
    'diagnostic_accions', 'diagnostic_excedents', 'diagnostic_productes', 'diagnostics',
    -- operativa de las fichas, CRM e historiales
    'productor_ubicaciones', 'avisos', 'notes_internes', 'organizacion_contactos',
    'fitxa_estat_hist', 'importacions_entitats_files', 'importacions_entitats',
    'equip_traspassos_files', 'equip_traspassos',
    -- las fichas y sus identidades
    'membresias', 'productores', 'entidades', 'organizaciones',
    -- mensajería (los contactos de la whitelist de Meta se quedan; ver abajo)
    'wa_messages'
  ];
  v_t          text;
  v_n          bigint;
  v_taules     jsonb := '{}'::jsonb;
  v_esborrat   jsonb := '{}'::jsonb;
  v_conserva   jsonb;
  v_bloquejos  jsonb := '[]'::jsonb;
  v_reals      jsonb;
  v_orgs       jsonb;
  v_comptes    jsonb;
  v_fitxers    jsonb;
  v_storage_ok boolean := true;
  v_cua        bigint := 0;
  v_series     bigint;
  v_provis     boolean;
  v_detall     text;
  v_resultat   jsonb;
begin
  -- Solo el servidor: el EXECUTE está revocado a `authenticated`; esto es la segunda red.
  if auth.uid() is not null then
    raise exception 'Nomes el servidor reinicia les dades operatives' using errcode = '42501';
  end if;

  -- ── Inventario: cuántas filas por tabla ────────────────────────────────────────────────────
  foreach v_t in array v_ordre loop
    execute format('select count(*) from public.%I', v_t) into v_n;
    v_taules := v_taules || jsonb_build_object(v_t, v_n);
  end loop;
  select count(*) into v_n from consentiments where organizacion_id is not null;
  v_taules := v_taules || jsonb_build_object('consentiments (de organitzacio)', v_n);
  select count(*) into v_n from wa_contacts c
   where not exists (select 1 from meta_test_recipients m where m.phone = c.phone);
  v_taules := v_taules || jsonb_build_object('wa_contacts (fora de meta_test_recipients)', v_n);

  select count(*) into v_series from series_documentales where ultimo <> 0;

  v_conserva := jsonb_build_object(
    'auth.users',            (select count(*) from auth.users),
    'perfiles',              (select count(*) from perfiles),
    'usuario_roles',         (select count(*) from usuario_roles),
    'consentiments (de compte)', (select count(*) from consentiments where organizacion_id is null),
    'wa_contacts (meta_test_recipients)',
                             (select count(*) from wa_contacts c
                               where exists (select 1 from meta_test_recipients m where m.phone = c.phone)),
    'meta_test_recipients',  (select count(*) from meta_test_recipients),
    'email_test_recipients', (select count(*) from email_test_recipients),
    'series_documentales (files)', (select count(*) from series_documentales),
    -- 20270624100000: el catálogo de proyectos y subvenciones es catálogo: se conserva.
    'projectes_subvencions', (select count(*) from projectes_subvencions),
    'series_a_zero',         v_series);

  -- ── Organizaciones (con nombre, NIF y papeles) ──────────────────────────────────────────────
  select coalesce(jsonb_agg(x order by x->>'nom'), '[]'::jsonb) into v_orgs
    from (
      select jsonb_build_object(
               'id',        o.id,
               'nom',       coalesce(nullif(btrim(p.empresa), ''), nullif(btrim(e.nombre), ''),
                                     nullif(btrim(p.name), ''), '(sense nom)'),
               'nif',       coalesce(p.nif, e.nif),
               'papers',    to_jsonb(array_remove(array[
                              case when p.id is not null then 'productor' end,
                              case when e.id is not null then 'entitat' end], null)),
               'es_test',   coalesce(p.es_test, false) or coalesce(e.es_test, false),
               'estat_crm', coalesce(p.estat_crm, e.estat_crm),
               'importada', coalesce(p.ref_externa, e.ref_externa) is not null) as x
        from organizaciones o
        left join lateral (select * from productores pp where pp.organizacion_id = o.id
                            order by pp.created_at limit 1) p on true
        left join lateral (select * from entidades ee where ee.organizacion_id = o.id
                            order by ee.created_at limit 1) e on true
    ) s;

  -- ── Cuentas externas (sin rol de plataforma): ninguna se borra, todas se quedan sin organización
  select coalesce(jsonb_agg(jsonb_build_object(
           'email',      pf.email,
           'nom',        pf.nombre,
           'membresies', (select count(*) from membresias m where m.user_id = pf.id))
           order by pf.email), '[]'::jsonb)
    into v_comptes
    from perfiles pf
   where not exists (select 1 from usuario_roles r where r.user_id = pf.id);

  -- ── Ficheros de Storage: los dos buckets operativos enteros ─────────────────────────────────
  -- Todo lo que hay en `documentos` (PDF, adjuntos, firmas subidas, trazos) y en `fotos-ofertes`
  -- es de lo que se borra. Se excluyen la firma y el sello de la Fundació si vivieran ahí.
  -- Si `storage.objects` no se puede leer (privilegios del entorno), se cae a las rutas que la
  -- base conoce y el script completa con la API de Storage.
  begin
    select jsonb_build_object(
             'documentos',    count(*) filter (where so.bucket_id = 'documentos'),
             'fotos-ofertes', count(*) filter (where so.bucket_id = 'fotos-ofertes'),
             'font',          'storage.objects')
      into v_fitxers
      from storage.objects so
     where so.bucket_id in ('documentos', 'fotos-ofertes')
       and so.name not in (select r from parametros_documentales pd,
                                  unnest(array[pd.firma_ruta, pd.sello_ruta]) r
                            where r is not null);
  exception when insufficient_privilege or undefined_table then
    v_storage_ok := false;
    select jsonb_build_object(
             'documentos',
               (select count(*) from (
                  select ruta from documentos where ruta is not null
                  union select ruta from documentos_externos where ruta is not null
                  union select trazo_firma_ruta from evidencias where trazo_firma_ruta is not null
                  union select fitxer_ruta from firmes_document where fitxer_ruta is not null) r),
             'fotos-ofertes',
               (select count(distinct f) from excedentes, unnest(coalesce(fotos, '{}'::text[])) f
                 where f is not null and f <> ''),
             'font', 'rutes de la base (storage.objects no es pot llegir)')
      into v_fitxers;
  end;

  -- ── Bloqueos: lo que hace que NO se pueda vaciar ────────────────────────────────────────────
  select coalesce((select pd.datos_provisionales from parametros_documentales pd where pd.id = 1), false)
    into v_provis;
  if not v_provis then
    v_bloquejos := v_bloquejos || jsonb_build_object(
      'codi', 'dades_fundacio_definitives', 'n', 1,
      'detall', 'parametros_documentales.datos_provisionales = false: el que s''ha emes pot tenir valor legal');
  end if;

  select (select count(*) from documentos where modo = 'real' and tipo in ('CD', 'CT', 'CR', 'RES'))
       + (select count(*) from cierres_ejercicio where modo = 'real')
       + (select count(*) from cierres_periodo   where modo = 'real')
       + (select count(*) from cierres_receptor  where modo = 'real')
    into v_n;
  if v_n > 0 then
    v_bloquejos := v_bloquejos || jsonb_build_object(
      'codi', 'certificats_reals', 'n', v_n,
      'detall', 'certificats, resums o tancaments en modo real');
  end if;

  v_reals := jsonb_strip_nulls(jsonb_build_object(
    'ofertes',      nullif((select count(*) from excedentes x join productores p on p.id = x.productor_id
                             where not p.es_test), 0),
    'espigolades',  nullif((select count(*) from espigoladas x join productores p on p.id = x.productor_id
                             where not p.es_test), 0),
    'canalitzacions', nullif((select count(*) from canalizaciones x join entidades e on e.id = x.entidad_id
                             where not e.es_test), 0),
    'respostes',    nullif((select count(*) from oferta_respuestas x join entidades e on e.id = x.entidad_id
                             where not e.es_test), 0),
    'convenis',     nullif((select count(*) from convenios x
                              left join productores p on p.id = x.productor_id
                              left join entidades e on e.id = x.entidad_id
                             where x.numero_completo is not null
                               and not coalesce(p.es_test, e.es_test, false)), 0),
    'plans',        nullif((select count(*) from planes_prevencion x
                              left join productores p on p.id = x.productor_id
                              left join entidades e on e.id = x.entidad_id
                             where x.numero_completo is not null
                               and not coalesce(p.es_test, e.es_test, false)), 0),
    'expedients',   nullif((select count(*) from expedients_prevencion x
                              left join productores p on p.id = x.productor_id
                              left join entidades e on e.id = x.entidad_id
                             where x.numero_completo is not null
                               and not coalesce(p.es_test, e.es_test, false)), 0),
    'tancaments',   nullif((select count(*) from cierres_donante x join productores p on p.id = x.productor_id
                             where not p.es_test)
                         + (select count(*) from cierres_periodo x join productores p on p.id = x.productor_id
                             where not p.es_test)
                         + (select count(*) from cierres_receptor x join entidades e on e.id = x.entidad_id
                             where not e.es_test), 0)));
  if v_reals <> '{}'::jsonb then
    select string_agg(k || ': ' || v, ', ' order by k) into v_detall from jsonb_each_text(v_reals) as t(k, v);
    v_bloquejos := v_bloquejos || jsonb_build_object(
      'codi', 'operativa_fitxes_reals',
      'n', (select sum(v::bigint) from jsonb_each_text(v_reals) as t(k, v)),
      'detall', 'operativa o documents amb numero de fitxes que no son es_test (' || v_detall || ')');
  end if;

  v_resultat := jsonb_build_object(
    'executat',        false,
    'pot_executar',    jsonb_array_length(v_bloquejos) = 0,
    'bloquejos',       v_bloquejos,
    'taules',          v_taules,
    'conserva',        v_conserva,
    'fitxers',         v_fitxers,
    'organitzacions',  v_orgs,
    'comptes_externs_sense_organitzacio', v_comptes);

  if not coalesce(p_executar, false) then
    return v_resultat;
  end if;

  -- ═══ A partir de aquí, el vaciado ═════════════════════════════════════════════════════════
  if jsonb_array_length(v_bloquejos) > 0 then
    raise exception 'hi_ha_dades_reals: %',
      (select string_agg(b->>'codi', ', ') from jsonb_array_elements(v_bloquejos) b)
      using errcode = '22023',
            detail = v_bloquejos::text,
            hint = 'Mira l''inventari amb --dry-run: no s''ha esborrat res.';
  end if;

  -- La marca que abre los cuatro triggers de inmutabilidad, local a esta transacción.
  perform set_config('redestina.reinicio_dades', 'on', true);

  -- (1) Los ficheros, a la cola ANTES de borrar las filas (después ya no se sabría su ruta).
  --     Las fotos de las ofertas las añade además el trigger `excedentes_fotos_orfes`.
  if v_storage_ok then
    insert into fitxers_orfes (bucket, ruta, origen)
    select so.bucket_id, so.name, 'reinici_dades'
      from storage.objects so
     where so.bucket_id in ('documentos', 'fotos-ofertes')
       and so.name not in (select r from parametros_documentales pd,
                                  unnest(array[pd.firma_ruta, pd.sello_ruta]) r
                            where r is not null)
    on conflict (bucket, ruta) do nothing;
  else
    insert into fitxers_orfes (bucket, ruta, origen)
    select 'documentos', r, 'reinici_dades'
      from (select ruta as r from documentos where ruta is not null
            union select ruta from documentos_externos where ruta is not null
            union select trazo_firma_ruta from evidencias where trazo_firma_ruta is not null
            union select fitxer_ruta from firmes_document where fitxer_ruta is not null) x
    on conflict (bucket, ruta) do nothing;
  end if;

  -- (2) Las filas, en orden. Los consentimientos de organización justo antes de los enlaces
  --     (los de `consentiment_rgpd` apuntan a ellos) y de las organizaciones.
  foreach v_t in array v_ordre loop
    if v_t = 'evidencias' then
      delete from consentiments where organizacion_id is not null;
      get diagnostics v_n = row_count;
      v_esborrat := v_esborrat || jsonb_build_object('consentiments (de organitzacio)', v_n);
    end if;
    -- `where true`: PostgREST carga `pg-safeupdate`, que rechaza un DELETE sin WHERE (21000)
    -- también dentro de una función llamada por RPC.
    execute format('delete from public.%I where true', v_t);
    get diagnostics v_n = row_count;
    v_esborrat := v_esborrat || jsonb_build_object(v_t, v_n);
  end loop;

  delete from wa_contacts c
   where not exists (select 1 from meta_test_recipients m where m.phone = c.phone);
  get diagnostics v_n = row_count;
  v_esborrat := v_esborrat || jsonb_build_object('wa_contacts (fora de meta_test_recipients)', v_n);

  -- (3) Antes de reiniciar la numeración: no puede quedar NINGUNA fila de las tablas vaciadas
  --     (en especial, ninguna con número). Si algo quedara, se aborta todo.
  foreach v_t in array v_ordre loop
    execute format('select count(*) from public.%I', v_t) into v_n;
    if v_n > 0 then
      raise exception 'reinici_incomplet: queden % files a %', v_n, v_t using errcode = '23000';
    end if;
  end loop;

  -- (4) La numeración vuelve a empezar: ya no queda ninguna fila a la que pertenezca un número.
  update series_documentales set ultimo = 0 where ultimo <> 0;
  get diagnostics v_n = row_count;
  v_esborrat := v_esborrat || jsonb_build_object('series_documentales (a zero)', v_n);

  select count(*) into v_cua from fitxers_orfes;

  raise log 'reiniciar_dades_operatives: buidat (% organitzacions, % fitxers a la cua)',
    jsonb_array_length(v_orgs), v_cua;

  return v_resultat || jsonb_build_object(
    'executat',          true,
    'esborrat',          v_esborrat,
    'fitxers_a_la_cua',  v_cua);
end;
$function$
;

revoke execute on function public.reiniciar_dades_operatives(boolean) from public, anon, authenticated;
grant execute on function public.reiniciar_dades_operatives(boolean) to service_role;

-- ═══ 5. El listado de espigolades (equipo) ════════════════════════════════════════════════════
-- Una fila por oferta de tipo espigolada (las del modelo actual y los registros de las jornadas
-- heredadas) con sus salidas, que salen de `sortides_base` —la misma fila que «Entrades i
-- sortides», con su estado de recogida (`estat_recollida_canalitzacio`)—; las anuladas no cuentan.
--
-- `data` = la primera salida no anulada; si no hay, la fecha de la jornada heredada, el
-- `disponible_desde` o el alta (Madrid). Por defecto quedan fuera las ofertas `esborrany` y
-- `cancelada` (se pueden pedir con `estat[]`).
--
-- Filtros (`p_filtres`, todos opcionales): `desde`/`hasta` (sobre `data`), `projecte[]`,
-- `responsable[]`, `productor[]` (uuid), `comarca[]` (texto), `estat[]` (estado de la oferta),
-- `cerca` (oferta, producto, productor, municipio, proyecto, entidad social, responsable) y
-- `sense_participants` (true: sin total de participantes; false: con él). Los totales, de TODO
-- lo filtrado.
create or replace function public.espigolades_llistat(p_filtres jsonb default '{}'::jsonb,
                                                     p_limit integer default 25,
                                                     p_offset integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_f      jsonb := coalesce(p_filtres, '{}'::jsonb);
  v_k      text;
  v_projs  uuid[];
  v_resps  uuid[];
  v_prods  uuid[];
  v_coms   text[];
  v_estats text[];
  v_desde  date;
  v_hasta  date;
  v_sense  boolean;
  v_cerca  text;
  v_res    jsonb;
begin
  -- Permiso ANTES que la validación.
  if auth.uid() is not null and not public.es_intern() then
    raise exception 'Nomes l''equip veu el llistat d''espigolades' using errcode = '42501';
  end if;
  if jsonb_typeof(v_f) <> 'object' then
    raise exception 'filtre_invalid: els filtres han de ser un objecte' using errcode = '22023';
  end if;
  for v_k in select jsonb_object_keys(v_f) loop
    if v_k not in ('desde', 'hasta', 'projecte', 'responsable', 'productor', 'comarca', 'estat',
                   'cerca', 'sense_participants') then
      raise exception 'filtre_desconegut: %', v_k using errcode = '22023';
    end if;
    if v_k in ('projecte', 'responsable', 'productor', 'comarca', 'estat')
       and jsonb_typeof(v_f->v_k) not in ('array', 'null') then
      raise exception 'filtre_invalid: % ha de ser una llista', v_k using errcode = '22023';
    end if;
    if v_k = 'sense_participants' and jsonb_typeof(v_f->v_k) not in ('boolean', 'null') then
      raise exception 'filtre_invalid: sense_participants ha de ser true o false' using errcode = '22023';
    end if;
  end loop;
  begin
    select array_agg(x::uuid) into v_projs from jsonb_array_elements_text(
      case when jsonb_typeof(v_f->'projecte') = 'array' then v_f->'projecte' else '[]'::jsonb end) x;
    select array_agg(x::uuid) into v_resps from jsonb_array_elements_text(
      case when jsonb_typeof(v_f->'responsable') = 'array' then v_f->'responsable' else '[]'::jsonb end) x;
    select array_agg(x::uuid) into v_prods from jsonb_array_elements_text(
      case when jsonb_typeof(v_f->'productor') = 'array' then v_f->'productor' else '[]'::jsonb end) x;
    select array_agg(x) into v_coms from jsonb_array_elements_text(
      case when jsonb_typeof(v_f->'comarca') = 'array' then v_f->'comarca' else '[]'::jsonb end) x;
    select array_agg(x) into v_estats from jsonb_array_elements_text(
      case when jsonb_typeof(v_f->'estat') = 'array' then v_f->'estat' else '[]'::jsonb end) x;
    v_desde := nullif(v_f->>'desde', '')::date;
    v_hasta := nullif(v_f->>'hasta', '')::date;
  exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow then
    raise exception 'filtre_invalid: %', v_f::text using errcode = '22023';
  end;
  v_sense := case when jsonb_typeof(v_f->'sense_participants') = 'boolean'
                  then (v_f->>'sense_participants')::boolean end;
  if v_estats is not null and not (v_estats <@ array['esborrany', 'borrador', 'publicada',
       'pendent_validacio', 'parcial', 'bloqueada', 'cerrada', 'no_colocada', 'cancelada']) then
    raise exception 'estat_invalid' using errcode = '22023';
  end if;
  if v_desde is not null and v_hasta is not null and v_desde > v_hasta then
    raise exception 'rang_invertit' using errcode = '22023';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 500 then
    raise exception 'limit_invalid: entre 1 i 500' using errcode = '22023';
  end if;
  if p_offset is null or p_offset < 0 then
    raise exception 'offset_invalid' using errcode = '22023';
  end if;
  v_cerca := nullif(btrim(coalesce(v_f->>'cerca', '')), '');
  if v_cerca is not null then
    v_cerca := public.unaccent(lower(v_cerca));
  end if;

  with sortides as (
    select s.*
      from public.sortides_base(p_tipus_operacio => 'espigolada') s
  ), per_oferta as (
    select s.excedente_id,
           min(s.data_sortida)                                            as primera,
           coalesce(sum(s.kg_sortida), 0)                                 as kg_canalitzats,
           coalesce(sum(s.kg_recollits) filter (where s.estat = 'conciliada'), 0) as kg_conciliats,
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
             order by s.data_sortida, s.entidad_nom, s.canalizacion_id)     as sortides
      from sortides s
     group by s.excedente_id
  ), base as (
    select e.id                                                           as excedente_id,
           e.id_excedente,
           e.estado,
           e.origen,
           coalesce(po.primera, es.fecha, e.disponible_desde,
                    (e.created_at at time zone 'Europe/Madrid')::date)    as data,
           e.productor_id,
           coalesce(nullif(btrim(p.empresa), ''), p.name)                 as productor_nom,
           e.producto,
           e.variedad,
           coalesce(e.municipi_ine, p.municipio_ine)                      as municipi_ine,
           m.nom                                                          as municipi,
           coalesce(nullif(e.comarca, ''), nullif(p.area_geografica, '')) as comarca,
           e.kg_total,
           coalesce(po.kg_canalitzats, 0)                                 as kg_canalitzats,
           coalesce(po.kg_conciliats, 0)                                  as kg_conciliats,
           d.projecte_id,
           pr.codi                                                        as projecte_codi,
           pr.nom                                                         as projecte_nom,
           pr.actiu                                                       as projecte_actiu,
           d.entitat_social_id,
           en.nombre                                                      as entitat_social_nom,
           d.participants_totals,
           d.participants_nous,
           d.participants_homes,
           d.participants_dones,
           d.observacions,
           d.actualitzat_at                                               as dades_actualitzades_at,
           e.responsable_id,
           coalesce(nullif(btrim(rp.nombre), ''), rp.email)               as responsable_nom,
           case when es.id is not null then
             jsonb_build_object('id', es.id, 'fecha', es.fecha, 'estado', es.estado,
                                'num_voluntarios', es.num_voluntarios) end as jornada_heretada,
           coalesce(po.sortides, '[]'::jsonb)                             as sortides
      from excedentes e
      left join productores p             on p.id = e.productor_id
      left join municipios m              on m.codi_ine = coalesce(e.municipi_ine, p.municipio_ine)
      left join espigoladas es            on es.id = e.espigolada_id
      left join espigolada_dades d        on d.excedente_id = e.id
      left join projectes_subvencions pr  on pr.id = d.projecte_id
      left join entidades en              on en.id = d.entitat_social_id
      left join perfiles rp               on rp.id = e.responsable_id
      left join per_oferta po             on po.excedente_id = e.id
     where e.tipus_operacio = 'espigolada'
       and (case when v_estats is null then e.estado not in ('esborrany', 'cancelada')
                 else e.estado = any (v_estats) end)
  ), filtrat as (
    select b.*
      from base b
     where (v_desde is null or b.data >= v_desde)
       and (v_hasta is null or b.data <= v_hasta)
       and (v_projs is null or b.projecte_id = any (v_projs))
       and (v_resps is null or b.responsable_id = any (v_resps))
       and (v_prods is null or b.productor_id = any (v_prods))
       and (v_coms is null or b.comarca = any (v_coms))
       and (v_sense is null or (b.participants_totals is null) = v_sense)
       and (v_cerca is null
            or strpos(public.unaccent(lower(concat_ws(' ', b.id_excedente, b.producto, b.variedad,
                        b.productor_nom, b.municipi, b.projecte_codi, b.projecte_nom,
                        b.entitat_social_nom, b.responsable_nom))), v_cerca) > 0)
  ), pagina as (
    select f.*
      from filtrat f
     order by f.data desc, f.id_excedente, f.excedente_id
     limit p_limit offset p_offset
  )
  select jsonb_build_object(
           'total',  (select count(*) from filtrat),
           'totals', (select jsonb_build_object(
                               'espigolades',         count(*),
                               'kg_total',            coalesce(sum(kg_total), 0),
                               'kg_canalitzats',      coalesce(sum(kg_canalitzats), 0),
                               'kg_conciliats',       coalesce(sum(kg_conciliats), 0),
                               'participants_totals', coalesce(sum(participants_totals), 0),
                               'participants_nous',   coalesce(sum(participants_nous), 0),
                               'participants_homes',  coalesce(sum(participants_homes), 0),
                               'participants_dones',  coalesce(sum(participants_dones), 0),
                               'sense_participants',  count(*) filter (where participants_totals is null))
                        from filtrat),
           'files',  coalesce((
             select jsonb_agg(jsonb_build_object(
                      'excedente_id',           g.excedente_id,
                      'id_excedente',           g.id_excedente,
                      'estado',                 g.estado,
                      'origen',                 g.origen,
                      'data',                   g.data,
                      'productor_id',           g.productor_id,
                      'productor_nom',          g.productor_nom,
                      'producto',               g.producto,
                      'variedad',               g.variedad,
                      'municipi_ine',           g.municipi_ine,
                      'municipi',               g.municipi,
                      'comarca',                g.comarca,
                      'kg_total',               g.kg_total,
                      'kg_canalitzats',         g.kg_canalitzats,
                      'kg_conciliats',          g.kg_conciliats,
                      'projecte_id',            g.projecte_id,
                      'projecte_codi',          g.projecte_codi,
                      'projecte_nom',           g.projecte_nom,
                      'projecte_actiu',         g.projecte_actiu,
                      'entitat_social_id',      g.entitat_social_id,
                      'entitat_social_nom',     g.entitat_social_nom,
                      'participants_totals',    g.participants_totals,
                      'participants_nous',      g.participants_nous,
                      'participants_homes',     g.participants_homes,
                      'participants_dones',     g.participants_dones,
                      'observacions',           g.observacions,
                      'dades_actualitzades_at', g.dades_actualitzades_at,
                      'responsable_id',         g.responsable_id,
                      'responsable_nom',        g.responsable_nom,
                      'jornada_heretada',       g.jornada_heretada,
                      'sortides',               g.sortides)
                    order by g.data desc, g.id_excedente, g.excedente_id)
               from pagina g), '[]'::jsonb))
    into v_res;

  return v_res;
end;
$$;

revoke execute on function public.espigolades_llistat(jsonb, integer, integer) from public, anon;
grant execute on function public.espigolades_llistat(jsonb, integer, integer) to authenticated, service_role;

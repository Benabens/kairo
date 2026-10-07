-- =============================================================================
-- 080 — Copilote : lots et remplissages.
--
-- Un REMPLISSAGE (copilot_run) = le copilote à l'œuvre sur UN formulaire pour UNE
-- candidature, de l'ouverture de l'onglet à la confirmation ou à l'abandon. Un LOT
-- (copilot_batch) = plusieurs remplissages lancés ensemble (un groupe d'onglets).
-- L'état vit ICI, pas dans le navigateur : Chrome fermé ou batterie vide, le lot se
-- reprend. Les réponses, elles, restent dans application.dossier (une seule source).
--
-- Suppose : tenancy (030-036) appliquée. Additive, sauf une contrainte RELÂCHÉE :
-- application_event.source accepte 'copilot' en plus de manual / runner / email. L'annexe
-- (docs/COPILOT-SPEC-SQL.md) la plaçait en 085 ; or copilot_mark_submitted ci-dessous écrit
-- cette source dès S1, où 085 n'est pas appliquée : sans elle, marquer un envoi échouait.
-- Le code en prod n'écrit que les trois anciennes valeurs : rien ne casse.
-- Retour arrière : drop function copilot_mark_submitted, copilot_run_guard ;
--                  drop table copilot_run, copilot_batch ; remettre la contrainte à 3
--                  valeurs (après avoir requalifié les lignes 'copilot' en 'runner').
-- =============================================================================
alter table public.application_event drop constraint if exists application_event_source_check;
alter table public.application_event add constraint application_event_source_check
  check (source in ('manual','runner','email','copilot'));

create table if not exists public.copilot_batch (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  label      text check (label is null or char_length(label) <= 80),
  created_at timestamptz not null default now(),
  closed_at  timestamptz
);
create index if not exists copilot_batch_user_idx on public.copilot_batch (user_id, created_at desc);

create table if not exists public.copilot_run (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  batch_id       uuid references public.copilot_batch(id) on delete set null,
  application_id uuid not null references public.application(id) on delete cascade,
  position       int  not null default 0,
  state          text not null default 'queued' check (state in (
                   'queued',       -- créé, onglet pas encore ouvert
                   'opening',      -- onglet ouvert, formulaire pas encore reconnu
                   'reading',      -- relevé du formulaire (ou de l'étape) en cours
                   'resolving',    -- le cerveau prépare les réponses de cette étape
                   'filling',      -- écriture dans la page
                   'review',       -- rempli : à la personne de relire et d'envoyer
                   'unconfirmed',  -- elle a cliqué sur Envoyer, confirmation pas (encore) vue
                   'submitted',    -- confirmation vue : terminal
                   'blocked',      -- en attente d'elle (connexion…) ou impossible : voir blocked_reason
                   'interrupted',  -- onglet ou Chrome fermé en route : reprenable
                   'abandoned')),  -- fermé par elle : terminal
  blocked_reason text check (blocked_reason in (
                   'login_required','posting_closed','no_form','needs_permission','unsupported','error')),
  provider       text check (provider in ('greenhouse','lever','ashby','workday','smartrecruiters','generic')),
  -- Adresse RÉELLE du formulaire, découverte à l'arrivée (une annonce LinkedIn mène ailleurs).
  form_url       text check (form_url is null or (form_url ~ '^https://' and char_length(form_url) <= 2048)),
  step_index     int  not null default 0 check (step_index >= 0),
  step_count     int  check (step_count is null or step_count between 1 and 30),
  -- Dernier relevé : STRUCTURE seulement (libellés, natures, options, requis) — jamais une valeur.
  survey         jsonb check (survey is null or octet_length(survey::text) <= 524288),
  -- {fields, filled, to_check, unknown} : ce que le lot affiche sans relire le dossier.
  counts         jsonb check (counts is null or octet_length(counts::text) <= 2048),
  -- {install, version, input: 'dom'|'cdp'} : quelle extension tient ce remplissage.
  client         jsonb check (client is null or octet_length(client::text) <= 2048),
  heartbeat_at   timestamptz,
  submit_clicked_at timestamptz,
  submitted_at   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check ((state = 'blocked') = (blocked_reason is not null))
);
create index if not exists copilot_run_user_idx  on public.copilot_run (user_id, created_at desc);
create index if not exists copilot_run_batch_idx on public.copilot_run (batch_id, position);
-- Un seul remplissage vivant par candidature (deux onglets sur la même offre : le second est refusé).
create unique index if not exists copilot_run_one_live on public.copilot_run (application_id)
  where state not in ('submitted','abandoned');

comment on table public.copilot_run is
  'Remplissage d''un formulaire par le copilote, pour une candidature. Aucune réponse ici : elles sont dans application.dossier.';

alter table public.copilot_batch enable row level security;
alter table public.copilot_run   enable row level security;
drop policy if exists copilot_batch_own on public.copilot_batch;
drop policy if exists copilot_run_own   on public.copilot_run;
create policy copilot_batch_own on public.copilot_batch for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy copilot_run_own on public.copilot_run for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.copilot_batch, public.copilot_run from public, anon;
grant select, insert, update, delete on public.copilot_batch, public.copilot_run to authenticated;
grant all on public.copilot_batch, public.copilot_run to service_role;

-- ---------------------------------------------------------------------------
-- Garde. SECURITY INVOKER : la candidature et le lot sont lus sous la RLS de
-- l'appelant — s'il ne les voit pas, ils n'existent pas pour lui.
-- ---------------------------------------------------------------------------
create or replace function public.copilot_run_guard() returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  new.updated_at := now();
  if tg_op = 'INSERT' then
    if v_uid is not null then
      new.user_id := v_uid;
      new.state := 'queued';
      new.blocked_reason := null;
      new.submit_clicked_at := null;
      new.submitted_at := null;
    end if;
    if not exists (select 1 from public.application a
                    where a.id = new.application_id and a.user_id = new.user_id) then
      raise exception using errcode = '42501', message = 'Candidature introuvable.';
    end if;
    if new.batch_id is not null and not exists (
         select 1 from public.copilot_batch b
          where b.id = new.batch_id and b.user_id = new.user_id) then
      raise exception using errcode = '42501', message = 'Lot introuvable.';
    end if;
    return new;
  end if;
  if new.user_id is distinct from old.user_id
     or new.application_id is distinct from old.application_id then
    raise exception using errcode = 'P0001',
      message = 'Un remplissage ne change ni de compte ni de candidature.';
  end if;
  if old.state in ('submitted','abandoned') and new.state is distinct from old.state then
    raise exception using errcode = 'P0001', message = 'Ce remplissage est terminé.';
  end if;
  -- « Envoyée » ne s'écrit que par copilot_mark_submitted (candidature, parcours et
  -- remplissage changent ensemble, ou pas du tout).
  if new.state = 'submitted' and old.state <> 'submitted'
     and coalesce(current_setting('kairo.copilot_submit', true), '') <> '1' then
    raise exception using errcode = 'P0001',
      message = 'Passe par copilot_mark_submitted pour marquer une candidature envoyée.';
  end if;
  return new;
end $$;
revoke all on function public.copilot_run_guard() from public, anon;

drop trigger if exists copilot_run_guard on public.copilot_run;
create trigger copilot_run_guard before insert or update on public.copilot_run
  for each row execute function public.copilot_run_guard();

-- ---------------------------------------------------------------------------
-- La personne a envoyé, la confirmation est vue : remplissage, candidature, parcours
-- et journal changent dans la même transaction. Rejouable sans effet.
-- SECURITY INVOKER : tout passe par la RLS de l'appelant.
-- ---------------------------------------------------------------------------
create or replace function public.copilot_mark_submitted(p_run uuid, p_note text default null)
returns public.copilot_run
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_run public.copilot_run;
  v_now timestamptz := now();
begin
  select * into v_run from public.copilot_run where id = p_run for update;
  if not found then
    raise exception using errcode = '42501', message = 'Remplissage introuvable.';
  end if;
  if v_run.state = 'submitted' then
    return v_run;
  end if;
  if v_run.state not in ('review','unconfirmed') then
    raise exception using errcode = 'P0001',
      message = 'Ce remplissage n''en est pas à l''envoi.';
  end if;
  perform set_config('kairo.copilot_submit', '1', true);
  update public.copilot_run
     set state = 'submitted', submitted_at = v_now,
         submit_clicked_at = coalesce(submit_clicked_at, v_now)
   where id = p_run
   returning * into v_run;
  perform set_config('kairo.copilot_submit', '', true);
  update public.application
     set status = 'applied', applied_at = (v_now at time zone 'UTC')::date,
         apply_status = 'submitted', submitted_at = v_now, apply_error = null,
         current_step = 'sent', next_action = 'Relancer dans 10 jours',
         next_due_at = v_now + interval '10 days', updated_at = v_now
   where id = v_run.application_id;
  insert into public.application_event (application_id, step, occurred_at, source, note)
  values (v_run.application_id, 'sent', v_now, 'copilot',
          left(coalesce(p_note, 'Envoyée par toi, formulaire rempli avec le copilote'), 300));
  insert into public.activity (application_id, type, content)
  values (v_run.application_id, 'status_change', 'Candidature envoyée (copilote)');
  return v_run;
end $$;
revoke all on function public.copilot_mark_submitted(uuid, text) from public, anon;
grant execute on function public.copilot_mark_submitted(uuid, text) to authenticated, service_role;

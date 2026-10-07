-- =============================================================================
-- 051 — File des travaux « Candidater » du cloud (lancement public, chantier 3).
--
-- Un utilisateur demande, depuis la fiche, un travail sur SA candidature ; l'exécuteur
-- (Railway, service_role) le prend, ouvre UN navigateur pour ce travail, écrit le
-- résultat. Trois natures :
--   plan    : préparer le dossier (formulaire Greenhouse + profil en base) ;
--   dry_run : essai à blanc — remplit, capture, relève la page, n'envoie rien ;
--   send    : envoi réel, demandé par l'utilisateur pour CE dossier validé.
--
-- Ce que la base garantit, quel que soit le client :
--   * un utilisateur ne crée un travail que sur une candidature qu'il VOIT (la RLS de
--     `application` décide : propriétaire seul aujourd'hui, user_id après le chantier 1) ;
--   * il ne choisit ni le statut, ni le résultat, ni l'empreinte : le déclencheur les
--     pose (un « essai réussi » ne se fabrique pas) ; il n'a aucun droit de mise à jour ;
--   * `send` exige un dossier VALIDÉ et un essai à blanc RÉUSSI sur la même empreinte ;
--   * un seul travail en cours par candidature ; plafond anti-abus par jour ;
--   * un envoi interrompu n'est JAMAIS rejoué : il passe « à toi de finir ».
-- Les quotas par plan (plans.py) sont vérifiés par l'exécuteur avant d'ouvrir le
-- navigateur : une seule source pour les chiffres.
--
-- Additif. Retour arrière : supabase/rollback/051_apply_job_down.sql.
-- =============================================================================

create table if not exists public.apply_job (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null default auth.uid() references auth.users(id) on delete cascade,
  -- Supprimer une candidature ne supprime PAS ses travaux : ils comptent dans les plafonds
  -- et les quotas du compte (sinon supprimer et recréer remettrait les compteurs à zéro).
  application_id uuid references public.application(id) on delete set null,
  kind           text not null check (kind in ('plan','dry_run','send')),
  status         text not null default 'queued'
                 check (status in ('queued','running','done','failed','needs_human','cancelled')),
  -- Empreinte du dossier au moment de la demande : l'exécuteur refuse un dossier qui a
  -- changé depuis (dossier_hash ne couvre aucune réponse sensible).
  dossier_hash   text,
  attempts       int not null default 0,
  -- Message pour l'utilisateur, écrit par l'exécuteur : jamais une exception brute,
  -- jamais une réponse sensible.
  message        text,
  -- Résumé chiffré de l'essai (champs remplis, écarts, anti-robot) : aucune valeur saisie.
  result         jsonb,
  -- Chemins dans le compartiment `apply-captures` (<user_id>/<application_id>/…).
  captures       jsonb not null default '[]'::jsonb,
  worker         text,
  heartbeat_at   timestamptz,
  created_at     timestamptz not null default now(),
  started_at     timestamptz,
  finished_at    timestamptz
);

create index if not exists apply_job_pick_idx on public.apply_job (status, created_at);
create index if not exists apply_job_user_idx on public.apply_job (user_id, created_at desc);
create index if not exists apply_job_application_idx
  on public.apply_job (application_id, created_at desc);
-- Un seul travail en attente ou en cours par candidature.
create unique index if not exists apply_job_one_active
  on public.apply_job (application_id) where status in ('queued','running');

comment on table public.apply_job is
  'File des travaux Candidater du cloud (plan / dry_run / send). Écrite par le déclencheur et l''exécuteur ; lue par son utilisateur.';

alter table public.apply_job enable row level security;

drop policy if exists apply_job_self_select on public.apply_job;
drop policy if exists apply_job_self_insert on public.apply_job;
create policy apply_job_self_select on public.apply_job for select to authenticated
  using (user_id = (select auth.uid()));
create policy apply_job_self_insert on public.apply_job for insert to authenticated
  with check (user_id = (select auth.uid()));

revoke all on public.apply_job from public, anon, authenticated;
grant select, insert on public.apply_job to authenticated;
grant all on public.apply_job to service_role;

-- Plafond anti-abus (tous plans) : demandes par utilisateur sur 24 h glissantes.
create or replace function public.apply_job_daily_cap() returns int
language sql immutable as $$ select 40 $$;

-- ---------------------------------------------------------------------------
-- Déclencheur d'insertion. SECURITY INVOKER : `application` est lue sous la RLS
-- de l'appelant — s'il ne voit pas la candidature, elle n'existe pas pour lui.
-- ---------------------------------------------------------------------------
create or replace function public.apply_job_guard() returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid  uuid := (select auth.uid());
  v_app  record;
  v_last record;
begin
  -- L'exécuteur et les scripts (service_role, pas de `sub`) écrivent sans ce contrôle.
  if v_uid is null then
    return new;
  end if;

  new.user_id      := v_uid;
  new.status       := 'queued';
  new.attempts     := 0;
  new.message      := null;
  new.result       := null;
  new.captures     := '[]'::jsonb;
  new.worker       := null;
  new.heartbeat_at := null;
  -- Horloge réelle : deux demandes d'une même transaction gardent leur ordre.
  new.created_at   := clock_timestamp();
  new.started_at   := null;
  new.finished_at  := null;

  -- Un seul contrôle de plafond à la fois par compte (deux demandes simultanées ne passent
  -- pas toutes les deux sous la limite).
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 51));

  select id, apply_status, dossier_hash
    into v_app
    from public.application
   where id = new.application_id;
  if not found then
    raise exception using errcode = '42501', message = 'Candidature introuvable.';
  end if;

  if (select count(*) from public.apply_job
       where user_id = v_uid and created_at > now() - interval '24 hours')
     >= public.apply_job_daily_cap() then
    raise exception using errcode = 'P0001',
      message = 'Trop de demandes aujourd''hui : réessaie demain.';
  end if;

  if new.kind = 'plan' then
    if v_app.apply_status in ('submitting','submitted') then
      raise exception using errcode = 'P0001',
        message = 'Cette candidature est déjà envoyée.';
    end if;
    new.dossier_hash := null;
  elsif new.kind = 'dry_run' then
    if v_app.dossier_hash is null
       or v_app.apply_status is null
       or v_app.apply_status not in ('drafted','ready','approved','needs_human','failed') then
      raise exception using errcode = 'P0001',
        message = 'Prépare d''abord le dossier de cette candidature.';
    end if;
    new.dossier_hash := v_app.dossier_hash;
  else  -- send
    if v_app.apply_status is distinct from 'approved' or v_app.dossier_hash is null then
      raise exception using errcode = 'P0001',
        message = 'Relis et valide le dossier avant de l''envoyer.';
    end if;
    select status, dossier_hash, result into v_last
      from public.apply_job
     where application_id = new.application_id and kind = 'dry_run'
     order by created_at desc
     limit 1;
    if not found
       or v_last.status <> 'done'
       or v_last.dossier_hash is distinct from v_app.dossier_hash
       or coalesce((v_last.result ->> 'ok')::boolean, false) is not true then
      raise exception using errcode = 'P0001',
        message = 'Lance d''abord un essai à blanc sans écart sur ce dossier.';
    end if;
    new.dossier_hash := v_app.dossier_hash;
  end if;
  return new;
end;
$$;

drop trigger if exists apply_job_guard on public.apply_job;
create trigger apply_job_guard before insert on public.apply_job
  for each row execute function public.apply_job_guard();

-- ---------------------------------------------------------------------------
-- Annuler une demande pas encore prise. SECURITY DEFINER : l'utilisateur n'a aucun
-- droit de mise à jour sur la table ; la fonction ne sait faire QUE cela.
-- ---------------------------------------------------------------------------
create or replace function public.apply_job_cancel(p_job uuid) returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.apply_job
     set status = 'cancelled', finished_at = now()
   where id = p_job
     and user_id = (select auth.uid())
     and status = 'queued';
  return found;
end;
$$;

-- ---------------------------------------------------------------------------
-- Exécuteur (service_role seulement) : prendre un travail, battre, reprendre.
-- ---------------------------------------------------------------------------
create or replace function public.apply_job_claim(
  p_worker text,
  p_stale interval default interval '10 minutes'
) returns setof public.apply_job
language plpgsql
security definer
set search_path = public
as $$
declare
  v_job public.apply_job%rowtype;
begin
  -- Travaux abandonnés par un exécuteur mort. Un ENVOI n'est jamais rejoué : on ne sait
  -- pas s'il est parti. Les autres repartent, trois tentatives au plus.
  update public.apply_job
     set status = 'needs_human', finished_at = now(),
         message = 'L''envoi a été interrompu. Vérifie auprès de l''entreprise s''il est arrivé avant de recommencer.'
   where status = 'running' and kind = 'send'
     and coalesce(heartbeat_at, started_at) < now() - p_stale;
  update public.apply_job
     set status = case when attempts >= 3 then 'failed' else 'queued' end,
         finished_at = case when attempts >= 3 then now() else null end,
         message = case when attempts >= 3
                        then 'L''essai n''a pas abouti après trois tentatives.' else null end,
         worker = null
   where status = 'running' and kind <> 'send'
     and coalesce(heartbeat_at, started_at) < now() - p_stale;

  select * into v_job
    from public.apply_job
   where status = 'queued'
   order by created_at
   limit 1
   for update skip locked;
  if not found then
    return;
  end if;
  update public.apply_job
     set status = 'running', attempts = attempts + 1, worker = p_worker,
         started_at = now(), heartbeat_at = now(), finished_at = null
   where id = v_job.id
   returning * into v_job;
  return next v_job;
end;
$$;

create or replace function public.apply_job_heartbeat(p_job uuid, p_worker text) returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.apply_job set heartbeat_at = now()
   where id = p_job and worker = p_worker and status = 'running';
  return found;
end;
$$;

-- `anon` reçoit EXECUTE par les privilèges par défaut de Supabase : le retirer nommément.
revoke all on function public.apply_job_daily_cap() from public, anon;
grant execute on function public.apply_job_daily_cap() to authenticated, service_role;
revoke all on function public.apply_job_guard() from public, anon;
revoke all on function public.apply_job_cancel(uuid) from public, anon;
revoke all on function public.apply_job_claim(text, interval) from public, anon, authenticated;
revoke all on function public.apply_job_heartbeat(uuid, text) from public, anon, authenticated;
grant execute on function public.apply_job_cancel(uuid) to authenticated, service_role;
grant execute on function public.apply_job_claim(text, interval) to service_role;
grant execute on function public.apply_job_heartbeat(uuid, text) to service_role;

-- 241_admin_backoffice.sql — l'administration du propriétaire (chantier admin-backoffice, 05/12/2026).
-- ADDITIVE et réversible (retour arrière en bas de ce commentaire). Aucune donnée existante n'est
-- modifiée ; seules des fonctions sont redéfinies, à corps égal plus la suspension d'accès.
--
-- Ce que la page /admin lit et fait passe par des RPC `security definer` qui commencent toutes par
-- `kairo_private.admin_guard()` : propriétaire (`kairo_is_owner()`, identifiant constant de la 030)
-- ou refus 42501. Les trois tables nouvelles sont dans `public` pour être dans la sauvegarde
-- (scripts/backup : public et reseau seulement ; la RLS lit `account_block` à chaque requête, une
-- base restaurée sans elle fermerait tout), RLS active SANS politique et aucun droit pour anon ni
-- authenticated : la Data API ne les ouvre à personne. Vercel n'a jamais la service-role : les RPC
-- gardées sont la seule porte. Glossaire : CONTEXT.md § Exploitation.
--
--  1. `public.admin_audit_log` — journal des actions du propriétaire sur un compte (mois
--     offerts, accès suspendu / rendu, vue lecture seule, travail rejoué). Jamais modifié ni effacé
--     (déclencheur) ; pas de clé étrangère vers auth.users : la trace survit à la suppression d'un
--     compte, réduite à un identifiant (aucune adresse n'y est écrite).
--  2. `public.account_block` — accès suspendu. `kairo_has_access()` (140) et
--     `mail_has_access()` (176) passent par `kairo_account_has_access(p_user)` : propriétaire, OU
--     non suspendu ET (paywall éteint OU abonnement en cours). Le propriétaire n'est jamais
--     suspendu (contrainte). Côté Python : `kairo_blocked_accounts()` (service_role), lu par
--     scoring/routing.py — ni IA, ni e-mail du jour, ni notation pour un compte suspendu.
--  3. `public.mcp_usage_daily` — appels MCP (HTTP) par compte et par jour, comptés par un
--     déclencheur sur `rate_limit_counter` (portée `mcp_call`, une ligne par appel compté) :
--     `rate_limit_hit` est inchangée.
--  4. Vue lecture seule (« voir comme ») : `kairo_pre_request()` (187) reconnaît l'en-tête
--     `x-kairo-view-as: <uuid>` SEULEMENT sur un jeton `authenticated` du propriétaire sans
--     `client_id` (jamais un jeton MCP). Pour la transaction : les claims deviennent ceux du compte
--     visé (`auth.uid()` = lui, RLS et paywall compris) ET `transaction_read_only = on` — Postgres
--     refuse alors toute écriture, `security definer` comprises (code 25006). Compte visé inconnu,
--     propriétaire ou identifiant mal formé : refus 42501. L'en-tête n'est posé que par le serveur
--     de l'app (cookie httpOnly) ; le middleware refuse en plus toute requête non GET pendant la vue.
--  5. RPC d'administration (toutes `authenticated`, gardées) : admin_overview, admin_accounts,
--     admin_account, admin_jobs_health, admin_job_replay, admin_account_block,
--     admin_account_unblock, admin_view_as_start, admin_view_as_stop, admin_audit_record,
--     admin_audit_recent.
--  6. Catalogue d'export (227) : `account_block` et `mcp_usage_daily` y sont décidées (non
--     exportées, avec raison) ; le catalogue ne nomme plus que des tables qui existent
--     (`to_regclass`), pour rester juste avant ET après la 234 (retrait du copilote, non appliquée),
--     qui porte les mêmes deux lignes. Le journal n'y figure pas : pas de colonne de compte.
--
-- Retour arrière : supabase/rollback/241_admin_backoffice_down.sql (testé : 241 → retour → 241).

-- ------------------------------------------------------------------------------------------------
-- 0. Garde commune
-- ------------------------------------------------------------------------------------------------
create schema if not exists kairo_private;

create or replace function kairo_private.admin_guard()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  -- Pendant une vue lecture seule, `auth.uid()` est le compte visé : la garde refuse aussi. Un jeton
  -- MCP du propriétaire (`client_id`) n'administre rien : seule la session de l'app.
  if not coalesce(public.kairo_is_owner(), false)
     or nullif(coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'client_id', ''), '') is not null then
    raise exception using errcode = '42501', message = 'Accès réservé.';
  end if;
end;
$$;
revoke all on function kairo_private.admin_guard() from public;

-- ------------------------------------------------------------------------------------------------
-- 1. Journal d'administration
-- ------------------------------------------------------------------------------------------------
create table if not exists public.admin_audit_log (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  actor       uuid not null,
  action      text not null check (action in (
                'gift_months', 'block', 'unblock', 'view_as_start', 'view_as_stop', 'job_replay', 'account_delete')),
  target_user uuid,
  detail      jsonb not null default '{}'::jsonb
              check (jsonb_typeof(detail) = 'object' and pg_column_size(detail) <= 2048)
);
create index if not exists admin_audit_log_at_idx on public.admin_audit_log (at desc);
create index if not exists admin_audit_log_target_idx on public.admin_audit_log (target_user, at desc);
alter table public.admin_audit_log enable row level security;  -- aucune politique : personne
revoke all on table public.admin_audit_log from public, anon, authenticated;
comment on table public.admin_audit_log is
  'Journal des actions du propriétaire sur un compte (241). Ajout seulement ; identifiant de compte sans clé étrangère, aucune adresse.';

create or replace function public.admin_audit_frozen()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  raise exception using errcode = '42501', message = 'Le journal d''administration ne se modifie pas.';
end;
$$;
revoke all on function public.admin_audit_frozen() from public, anon, authenticated;
drop trigger if exists admin_audit_log_frozen on public.admin_audit_log;
create trigger admin_audit_log_frozen before update or delete on public.admin_audit_log
  for each row execute function public.admin_audit_frozen();
-- Ni la Data API ni un worker ne lisent, n'écrivent ou ne vident le journal : seules les RPC gardées.
-- TRUNCATE reste au seul propriétaire de la table (postgres : sauvegarde, restauration qui vide la
-- cible), qui passerait outre un déclencheur de toute façon.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'revoke all on table public.admin_audit_log from service_role';
  end if;
end;
$$;

create or replace function kairo_private.admin_log(p_action text, p_user uuid, p_detail jsonb default '{}'::jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.admin_audit_log (actor, action, target_user, detail)
  values (auth.uid(), p_action, p_user, coalesce(p_detail, '{}'::jsonb));
$$;
revoke all on function kairo_private.admin_log(text, uuid, jsonb) from public;

-- ------------------------------------------------------------------------------------------------
-- 2. Accès suspendu
-- ------------------------------------------------------------------------------------------------
create table if not exists public.account_block (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  blocked_at timestamptz not null default now(),
  reason     text check (reason is null or char_length(reason) <= 200),
  constraint account_block_never_owner check (user_id <> public.kairo_owner_id())
);
alter table public.account_block enable row level security;
revoke all on table public.account_block from public, anon, authenticated;
comment on table public.account_block is
  'Comptes dont le propriétaire a suspendu l''accès (241) : ni app, ni IA, ni e-mail ; rien n''est effacé.';

-- La règle d'accès pour un compte donné (worker, middleware, RLS) — même règle que la 140, plus la
-- suspension. Ordre : le propriétaire d'abord (jamais suspendu), puis la suspension, puis le paywall.
create or replace function public.kairo_account_has_access(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user is not null and (
    p_user = public.kairo_owner_id()
    or (
      not exists (select 1 from public.account_block b where b.user_id = p_user)
      and (not public.kairo_paywall_on() or public.kairo_subscribed(p_user))
    )
  )
$$;
revoke all on function public.kairo_account_has_access(uuid) from public, anon, authenticated;
grant execute on function public.kairo_account_has_access(uuid) to service_role;

-- 140 : « Ce compte a-t-il accès à Kairo ? » — la question de la RLS (`paywall`), du middleware
-- et des routes. Sans session (service_role, workers) : la règle d'avant, inchangée (vrai si le
-- paywall est éteint) — c'est le cas `auth.uid() is null` que la 140 laissait passer.
create or replace function public.kairo_has_access()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when auth.uid() is null then not public.kairo_paywall_on() or public.kairo_is_owner()
    else public.kairo_account_has_access(auth.uid())
  end
$$;
revoke all on function public.kairo_has_access() from public, anon;
grant execute on function public.kairo_has_access() to authenticated, service_role;

-- 176 : la même règle pour le worker du Courrier (pas de session).
create or replace function public.mail_has_access(p_user uuid) returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select public.kairo_account_has_access(p_user)
$$;

-- Pour la page d'abonnement : « mon accès est-il suspendu ? » (jamais la raison, jamais un autre compte).
create or replace function public.kairo_access_blocked()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
     and exists (select 1 from public.account_block b where b.user_id = auth.uid())
$$;
revoke all on function public.kairo_access_blocked() from public, anon;
grant execute on function public.kairo_access_blocked() to authenticated;

-- Pour les workers (scoring/routing.py) : les comptes suspendus, d'un coup.
create or replace function public.kairo_blocked_accounts()
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select b.user_id from public.account_block b
$$;
revoke all on function public.kairo_blocked_accounts() from public, anon, authenticated;
grant execute on function public.kairo_blocked_accounts() to service_role;

-- ------------------------------------------------------------------------------------------------
-- 3. Appels MCP par jour
-- ------------------------------------------------------------------------------------------------
create table if not exists public.mcp_usage_daily (
  user_id uuid not null references auth.users (id) on delete cascade,
  day     date not null,
  calls   integer not null default 0 check (calls >= 0),
  primary key (user_id, day)
);
alter table public.mcp_usage_daily enable row level security;
revoke all on table public.mcp_usage_daily from public, anon, authenticated;
comment on table public.mcp_usage_daily is
  'Appels du serveur MCP (HTTP) par compte et par jour UTC (241), comptés depuis rate_limit_counter.';

-- Chaque passage de `rate_limit_hit('mcp_call')` écrit la ligne du compteur (insertion, ou mise à
-- jour de `hits`) : un appel = une écriture = un de plus ici.
create or replace function public.mcp_usage_count()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.mcp_usage_daily as d (user_id, day, calls)
  values (new.user_id, (now() at time zone 'utc')::date, 1)
  on conflict (user_id, day) do update set calls = d.calls + 1;
  return null;
end;
$$;
revoke all on function public.mcp_usage_count() from public, anon, authenticated;
drop trigger if exists rate_limit_counter_mcp_usage on public.rate_limit_counter;
create trigger rate_limit_counter_mcp_usage
  after insert or update of hits on public.rate_limit_counter
  for each row when (new.scope = 'mcp_call')
  execute function public.mcp_usage_count();

-- ------------------------------------------------------------------------------------------------
-- 4. Vue lecture seule
-- ------------------------------------------------------------------------------------------------
-- Les claims du compte visé, ou NULL (pas d'en-tête). Lit le jeton et les en-têtes de la requête
-- PostgREST en cours, jamais un paramètre : rien à forger depuis un appel. N'est atteinte que par
-- `kairo_pre_request` pour un jeton du propriétaire.
create or replace function kairo_private.view_as_claims()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  claims jsonb;
  raw    text;
  target uuid;
  u      record;
begin
  claims := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  if claims is null
     or (claims ->> 'sub') is distinct from public.kairo_owner_id()::text
     or nullif(coalesce(claims ->> 'client_id', ''), '') is not null then
    return null;
  end if;
  begin
    raw := nullif(current_setting('request.headers', true), '')::json ->> 'x-kairo-view-as';
  exception when others then
    return null;
  end;
  if raw is null then
    return null;
  end if;
  if raw !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    raise exception using errcode = '42501', message = 'Vue lecture seule : compte illisible.';
  end if;
  target := raw::uuid;
  if target = public.kairo_owner_id() then
    raise exception using errcode = '42501', message = 'Vue lecture seule : pas sur le compte propriétaire.';
  end if;
  select au.id, au.email, au.raw_app_meta_data, au.raw_user_meta_data
    into u from auth.users au where au.id = target;
  if not found then
    raise exception using errcode = '42501', message = 'Vue lecture seule : compte introuvable.';
  end if;
  -- Une vue ouverte depuis l'administration (journal, `admin_view_as_start`) il y a moins de 30
  -- minutes et pas refermée : un jeton du propriétaire, seul, n'ouvre aucun compte.
  if not exists (
    select 1 from public.admin_audit_log l
     where l.target_user = target and l.action = 'view_as_start'
       and l.actor = public.kairo_owner_id()
       and l.at > now() - interval '30 minutes'
       and not exists (
         select 1 from public.admin_audit_log s
          where s.target_user = target and s.action = 'view_as_stop' and s.at >= l.at)
  ) then
    raise exception using errcode = '42501', message = 'Vue lecture seule : aucune vue ouverte sur ce compte.';
  end if;
  return claims || jsonb_build_object(
    'sub', u.id::text,
    'email', coalesce(u.email, ''),
    'app_metadata', coalesce(u.raw_app_meta_data, '{}'::jsonb),
    'user_metadata', coalesce(u.raw_user_meta_data, '{}'::jsonb),
    'kairo_view_as', true
  );
end;
$$;
revoke all on function kairo_private.view_as_claims() from public;
grant execute on function kairo_private.view_as_claims() to authenticated;

-- 187 + 213, inchangé pour le MCP ; ajout : la vue lecture seule. IF IMBRIQUÉS (leçon de la 187) :
-- seul un jeton `authenticated` du propriétaire atteint une ligne qui nomme `kairo_private`
-- (anon et service_role n'ont pas USAGE sur ce schéma).
create or replace function public.kairo_pre_request()
returns void
language plpgsql
set search_path = ''
as $$
declare
  who    text := current_user;
  claims jsonb;
  viewed jsonb;
begin
  if who = 'kairo_mcp' then
    if kairo_private.mcp_proof_ok() then
      -- Pour cette transaction seulement : la requête lit et écrit sous la RLS du compte
      -- (`auth.uid()` = `sub` du jeton, inchangé), politique RESTRICTIVE `paywall` comprise.
      perform pg_catalog.set_config('role', 'authenticated', true);
      return;
    end if;
    raise exception using
      errcode = '42501',
      message = 'Jeton réservé au serveur MCP de Kairo.',
      hint = 'Ce jeton OAuth ne sert que par https://mcp.kairocareer.app/mcp.';
  end if;
  if who = 'authenticated' then
    claims := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
    if nullif(coalesce(claims ->> 'client_id', ''), '') is not null then
      if not kairo_private.mcp_proof_ok() then
        -- Jeton OAuth resté `authenticated` (hook pas branché, ou renouvellement qu'il n'a pas vu).
        raise exception using
          errcode = '42501',
          message = 'Jeton réservé au serveur MCP de Kairo.',
          hint = 'Ce jeton OAuth ne sert que par https://mcp.kairocareer.app/mcp.';
      end if;
      return;
    end if;
    -- Vue lecture seule (241) : jeton du propriétaire + en-tête posé par le serveur de l'app.
    if (claims ->> 'sub') = public.kairo_owner_id()::text then
      if strpos(coalesce(current_setting('request.headers', true), ''), 'x-kairo-view-as') > 0 then
        viewed := kairo_private.view_as_claims();
        if viewed is not null then
          perform pg_catalog.set_config('request.jwt.claims', viewed::text, true);
          perform pg_catalog.set_config('request.jwt.claim.sub', viewed ->> 'sub', true);
          perform pg_catalog.set_config('request.jwt.claim.email', viewed ->> 'email', true);
          -- Après la première requête de la transaction, Postgres refuse de revenir en écriture.
          perform pg_catalog.set_config('transaction_read_only', 'on', true);
        end if;
      end if;
    end if;
  end if;
end;
$$;
grant execute on function public.kairo_pre_request() to anon, authenticated, kairo_mcp;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    execute 'grant execute on function public.kairo_pre_request() to service_role';
  end if;
end $$;
comment on function public.kairo_pre_request() is
  'PostgREST db-pre-request : rôle kairo_mcp → authenticated seulement avec la preuve du serveur MCP (187) ; vue lecture seule du propriétaire par x-kairo-view-as, claims du compte visé et transaction en lecture seule (241).';

-- ------------------------------------------------------------------------------------------------
-- 5. RPC d'administration
-- ------------------------------------------------------------------------------------------------
-- Comptes affichés : tous sauf les comptes internes (la sentinelle, 210). Le propriétaire est
-- listé (marqué), jamais compté dans les totaux.

-- Un travail bloqué : en file depuis plus d'une heure après son heure prévue, ou en cours au-delà
-- du délai du worker (llm_worker.py STALE_RUNNING_MIN : 20 min en sdk, 7 h en claude-cli).
create or replace function kairo_private.job_stuck(p_status text, p_backend text, p_run_after timestamptz, p_started_at timestamptz)
returns boolean
language sql
stable
set search_path = ''
as $$
  select case
    when p_status in ('queued', 'waiting') then p_run_after < now() - interval '1 hour'
    when p_status = 'running' then p_started_at is not null and p_started_at <
      now() - case when p_backend = 'claude-cli' then interval '7 hours' else interval '20 minutes' end
    else false
  end
$$;
revoke all on function kairo_private.job_stuck(text, text, timestamptz, timestamptz) from public;

create or replace function public.admin_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  month_start timestamptz := date_trunc('month', now() at time zone 'utc') at time zone 'utc';
  out jsonb;
begin
  perform kairo_private.admin_guard();
  with accounts as (
    select u.id, u.created_at
      from auth.users u
     where u.id <> public.kairo_owner_id()
       and not exists (select 1 from public.kairo_internal_account i where i.user_id = u.id)
  )
  select jsonb_build_object(
    'accounts', (select count(*) from accounts),
    'accounts_this_month', (select count(*) from accounts a where a.created_at >= month_start),
    'onboarded', (select count(*) from accounts a join public.profile p on p.user_id = a.id
                   where p.onboarded_at is not null),
    'subscribed', (select count(*) from accounts a where public.kairo_subscribed(a.id)),
    'blocked', (select count(*) from accounts a join public.account_block b on b.user_id = a.id),
    'ai_cost_month_usd', (select coalesce(sum(l.cost_usd), 0) from public.llm_usage l
                           where l.created_at >= month_start),
    'jobs_failed_14d', (select count(*) from public.llm_job j
                         where j.status = 'failed' and coalesce(j.finished_at, j.created_at) > now() - interval '14 days'),
    'jobs_stuck', (select count(*) from public.llm_job j
                    where kairo_private.job_stuck(j.status, j.backend, j.run_after, j.started_at)),
    'month_start', month_start
  ) into out;
  return out;
end;
$$;

-- Une ligne par compte (propriétaire compris, comptes internes exclus). Tout est agrégé en base :
-- un seul aller-retour pour la liste.
create or replace function public.admin_accounts()
returns table (
  user_id              uuid,
  email                text,
  is_owner             boolean,
  created_at           timestamptz,
  last_sign_in_at      timestamptz,
  last_seen_at         timestamptz,
  onboarded_at         timestamptz,
  source               text,
  medium               text,
  campaign             text,
  ref                  text,
  plan                 text,
  status               text,
  subscribed           boolean,
  cancel_at_period_end boolean,
  current_period_end   timestamptz,
  trial_end            timestamptz,
  stripe_customer_id   text,
  blocked_at           timestamptz,
  scored_offers        bigint,
  applications         bigint,
  mcp_calls_30d        bigint,
  ai_cost_month_usd    numeric,
  ai_cost_total_usd    numeric,
  jobs_failed_14d      bigint,
  jobs_stuck           bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  month_start timestamptz := date_trunc('month', now() at time zone 'utc') at time zone 'utc';
begin
  perform kairo_private.admin_guard();
  return query
  with accounts as (
    select u.id, u.email, u.created_at, u.last_sign_in_at
      from auth.users u
     where not exists (select 1 from public.kairo_internal_account i where i.user_id = u.id)
  ),
  seen as (
    select s.user_id, max(greatest(s.updated_at, s.refreshed_at::timestamptz, s.created_at)) as at
      from auth.sessions s group by s.user_id
  ),
  scored as (
    select o.user_id, count(*) as n from public.opportunity_user o
     where o.score is not null group by o.user_id
  ),
  apps as (select a.user_id, count(*) as n from public.application a group by a.user_id),
  mcp as (
    select m.user_id, sum(m.calls)::bigint as n from public.mcp_usage_daily m
     where m.day > (now() at time zone 'utc')::date - 30 group by m.user_id
  ),
  cost as (
    select l.user_id,
           sum(l.cost_usd) filter (where l.created_at >= month_start) as month,
           sum(l.cost_usd) as total
      from public.llm_usage l group by l.user_id
  ),
  jobs as (
    select j.user_id,
           count(*) filter (where j.status = 'failed'
                              and coalesce(j.finished_at, j.created_at) > now() - interval '14 days') as failed,
           count(*) filter (where kairo_private.job_stuck(j.status, j.backend, j.run_after, j.started_at)) as stuck
      from public.llm_job j
     where j.status <> 'done'
     group by j.user_id
  )
  select a.id, a.email::text, a.id = public.kairo_owner_id(), a.created_at, a.last_sign_in_at,
         seen.at, p.onboarded_at,
         sa.source, sa.medium, sa.campaign, sa.ref,
         s.plan, coalesce(s.status, 'none'), public.kairo_subscribed(a.id),
         coalesce(s.cancel_at_period_end, false), s.current_period_end, s.trial_end,
         s.stripe_customer_id,
         b.blocked_at,
         coalesce(scored.n, 0), coalesce(apps.n, 0), coalesce(mcp.n, 0),
         coalesce(cost.month, 0), coalesce(cost.total, 0),
         coalesce(jobs.failed, 0), coalesce(jobs.stuck, 0)
    from accounts a
    left join seen on seen.user_id = a.id
    left join public.profile p on p.user_id = a.id
    left join public.signup_attribution sa on sa.user_id = a.id
    left join public.subscription s on s.user_id = a.id
    left join public.account_block b on b.user_id = a.id
    left join scored on scored.user_id = a.id
    left join apps on apps.user_id = a.id
    left join mcp on mcp.user_id = a.id
    left join cost on cost.user_id = a.id
    left join jobs on jobs.user_id = a.id
   order by a.created_at desc;
end;
$$;

-- La fiche d'un compte : sa ligne de la liste, ses travaux récents, son coût par mois et par
-- nature de travail, ses appels MCP des 30 derniers jours, et le journal à son sujet.
create or replace function public.admin_account(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  month_start timestamptz := date_trunc('month', now() at time zone 'utc') at time zone 'utc';
  row_json jsonb;
begin
  perform kairo_private.admin_guard();
  select to_jsonb(a) into row_json from public.admin_accounts() a where a.user_id = p_user;
  if row_json is null then
    return null;
  end if;
  return jsonb_build_object(
    'account', row_json,
    'block_reason', (select b.reason from public.account_block b where b.user_id = p_user),
    'stripe_subscription_id', (select s.stripe_subscription_id from public.subscription s where s.user_id = p_user),
    'jobs', coalesce((
      select jsonb_agg(j order by j.created_at desc) from (
        select x.id, x.kind, x.backend, x.status, x.attempts, left(x.last_error, 300) as last_error,
               x.created_at, x.started_at, x.finished_at, x.run_after,
               kairo_private.job_stuck(x.status, x.backend, x.run_after, x.started_at) as stuck
          from public.llm_job x
         where x.user_id = p_user
         order by x.created_at desc
         limit 30
      ) j), '[]'::jsonb),
    'cost_by_month', coalesce((
      select jsonb_agg(m order by m.month desc) from (
        select date_trunc('month', l.created_at at time zone 'utc')::date as month,
               sum(l.cost_usd) as usd, sum(l.calls)::bigint as calls,
               sum(l.input_tokens + l.cache_read_tokens + l.cache_write_tokens)::bigint as input_tokens,
               sum(l.output_tokens)::bigint as output_tokens
          from public.llm_usage l
         where l.user_id = p_user and l.created_at >= month_start - interval '5 months'
         group by 1
      ) m), '[]'::jsonb),
    'cost_by_kind_month', coalesce((
      select jsonb_agg(k order by k.usd desc) from (
        select coalesce(l.kind, 'autre') as kind, sum(l.cost_usd) as usd, sum(l.calls)::bigint as calls
          from public.llm_usage l
         where l.user_id = p_user and l.created_at >= month_start
         group by 1
      ) k), '[]'::jsonb),
    'mcp_daily', coalesce((
      select jsonb_agg(jsonb_build_object('day', m.day, 'calls', m.calls) order by m.day desc)
        from public.mcp_usage_daily m
       where m.user_id = p_user and m.day > (now() at time zone 'utc')::date - 30), '[]'::jsonb),
    'audit', coalesce((
      select jsonb_agg(jsonb_build_object('at', l.at, 'action', l.action, 'detail', l.detail) order by l.at desc)
        from (select * from public.admin_audit_log x
               where x.target_user = p_user order by x.at desc limit 30) l), '[]'::jsonb)
  );
end;
$$;

-- Les travaux en échec (14 jours) et bloqués, tous comptes, du plus récent au plus ancien.
create or replace function public.admin_jobs_health()
returns table (
  id          uuid,
  user_id     uuid,
  email       text,
  kind        text,
  backend     text,
  status      text,
  attempts    integer,
  last_error  text,
  created_at  timestamptz,
  started_at  timestamptz,
  finished_at timestamptz,
  run_after   timestamptz,
  stuck       boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform kairo_private.admin_guard();
  return query
  select j.id, j.user_id, u.email::text, j.kind, j.backend, j.status, j.attempts, left(j.last_error, 300),
         j.created_at, j.started_at, j.finished_at, j.run_after,
         kairo_private.job_stuck(j.status, j.backend, j.run_after, j.started_at)
    from public.llm_job j
    join auth.users u on u.id = j.user_id
   where (j.status = 'failed' and coalesce(j.finished_at, j.created_at) > now() - interval '14 days')
      or kairo_private.job_stuck(j.status, j.backend, j.run_after, j.started_at)
   order by coalesce(j.finished_at, j.started_at, j.created_at) desc
   limit 200;
end;
$$;

-- Rejouer un travail : en échec, en attente ou bloqué → remis en file, à neuf (essais remis à zéro).
-- Jamais pour un compte sans accès (le worker le refuserait) ; le déclencheur de la 230 réveille le
-- worker. `already_open` : un autre travail de même nature est déjà en file pour ce compte.
create or replace function public.admin_job_replay(p_job uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  j public.llm_job;
begin
  perform kairo_private.admin_guard();
  select * into j from public.llm_job x where x.id = p_job for update;
  if not found then
    return 'not_found';
  end if;
  if j.status = 'done'
     or (j.status = 'running' and not kairo_private.job_stuck(j.status, j.backend, j.run_after, j.started_at)) then
    return 'not_replayable';
  end if;
  if not public.kairo_account_has_access(j.user_id) then
    return 'no_access';
  end if;
  begin
    update public.llm_job x
       set status = 'queued', attempts = 0, last_error = null, run_after = now(),
           started_at = null, finished_at = null, worker = null, updated_at = now()
     where x.id = p_job;
  exception when unique_violation then
    return 'already_open';
  end;
  perform kairo_private.admin_log('job_replay', j.user_id, jsonb_build_object(
    'job_id', j.id, 'kind', j.kind, 'previous_status', j.status, 'previous_attempts', j.attempts));
  return 'requeued';
end;
$$;

create or replace function public.admin_account_block(p_user uuid, p_reason text default null)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  perform kairo_private.admin_guard();
  if p_user is null or p_user = public.kairo_owner_id() then
    return 'not_allowed';
  end if;
  if not exists (select 1 from auth.users u where u.id = p_user) then
    return 'not_found';
  end if;
  if reason is not null and char_length(reason) > 200 then
    reason := left(reason, 200);
  end if;
  insert into public.account_block as b (user_id, reason)
  values (p_user, reason)
  on conflict (user_id) do update set reason = excluded.reason;
  perform kairo_private.admin_log('block', p_user, jsonb_build_object('with_reason', reason is not null));
  return 'blocked';
end;
$$;

create or replace function public.admin_account_unblock(p_user uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform kairo_private.admin_guard();
  delete from public.account_block b where b.user_id = p_user;
  if not found then
    return 'not_blocked';
  end if;
  perform kairo_private.admin_log('unblock', p_user, '{}'::jsonb);
  return 'unblocked';
end;
$$;

-- Ouvre la vue lecture seule : vérifie le compte et le journalise ; rend son adresse (bandeau).
-- La vue elle-même vit dans un cookie httpOnly du serveur ; `kairo_pre_request` refait toutes les
-- vérifications à chaque requête.
create or replace function public.admin_view_as_start(p_user uuid)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  addr text;
begin
  perform kairo_private.admin_guard();
  if p_user is null or p_user = public.kairo_owner_id() then
    raise exception using errcode = '22023', message = 'Vue lecture seule : pas sur le compte propriétaire.';
  end if;
  select u.email into addr from auth.users u where u.id = p_user;
  if not found then
    raise exception using errcode = 'P0002', message = 'Compte introuvable.';
  end if;
  perform kairo_private.admin_log('view_as_start', p_user, '{}'::jsonb);
  return coalesce(addr, '');
end;
$$;

create or replace function public.admin_view_as_stop(p_user uuid)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  perform kairo_private.admin_guard();
  if p_user is not null and exists (select 1 from auth.users u where u.id = p_user) then
    perform kairo_private.admin_log('view_as_stop', p_user, '{}'::jsonb);
  end if;
end;
$$;

-- Ce que l'app fait chez Stripe pour un compte (mois offerts) : journalisé après l'appel réussi.
-- Liste fermée d'actions et de clés : le détail ne porte jamais d'adresse ni de texte libre.
create or replace function public.admin_audit_record(p_action text, p_user uuid, p_detail jsonb default '{}'::jsonb)
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  detail jsonb := coalesce(p_detail, '{}'::jsonb);
  -- Les actions faites hors de la base, et les clés que chacune peut noter.
  allowed text[] := case p_action
    when 'gift_months' then array['months', 'mode', 'until']        -- Stripe
    when 'account_delete' then array['result', 'step']              -- procédure de compte-legal (240)
  end;
begin
  perform kairo_private.admin_guard();
  if allowed is null then
    raise exception using errcode = '22023', message = 'Action inconnue.';
  end if;
  -- La suppression s'inscrit AVANT d'effacer le compte (et à l'arrêt, s'il s'arrête) : il existe encore.
  if not exists (select 1 from auth.users u where u.id = p_user) then
    raise exception using errcode = 'P0002', message = 'Compte introuvable.';
  end if;
  if p_user = public.kairo_owner_id() then
    raise exception using errcode = '22023', message = 'Pas sur ton propre compte.';
  end if;
  -- Des valeurs connues, jamais de texte libre.
  if jsonb_typeof(detail) <> 'object'
     or exists (select 1 from jsonb_object_keys(detail) k where k <> all (allowed))
     or (detail ? 'months' and (jsonb_typeof(detail -> 'months') <> 'number'
                                or (detail ->> 'months')::numeric not in (1, 2, 3, 6, 12)))
     or (detail ? 'mode' and detail ->> 'mode' not in ('extend', 'trial'))
     or (detail ? 'until' and coalesce(detail ->> 'until', '') !~ '^\d{4}-\d{2}-\d{2}T[0-9:.]+Z$')
     or (detail ? 'result' and detail ->> 'result' not in ('started', 'failed'))
     or (detail ? 'step' and detail ->> 'step' not in ('begin', 'subscription', 'customer', 'files', 'data')) then
    raise exception using errcode = '22023', message = 'Détail refusé.';
  end if;
  perform kairo_private.admin_log(p_action, p_user, detail);
end;
$$;

create or replace function public.admin_audit_recent(p_limit integer default 20)
returns table (at timestamptz, action text, target_user uuid, email text, detail jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
begin
  perform kairo_private.admin_guard();
  return query
  select l.at, l.action, l.target_user, u.email::text, l.detail
    from public.admin_audit_log l
    left join auth.users u on u.id = l.target_user
   order by l.at desc
   limit least(greatest(coalesce(p_limit, 20), 1), 100);
end;
$$;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.admin_overview()',
    'public.admin_accounts()',
    'public.admin_account(uuid)',
    'public.admin_jobs_health()',
    'public.admin_job_replay(uuid)',
    'public.admin_account_block(uuid, text)',
    'public.admin_account_unblock(uuid)',
    'public.admin_view_as_start(uuid)',
    'public.admin_view_as_stop(uuid)',
    'public.admin_audit_record(text, uuid, jsonb)',
    'public.admin_audit_recent(integer)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- ------------------------------------------------------------------------------------------------
-- 6. Catalogue d'export (227) : les deux tables de l'exploitation qui portent un compte
--    (suspension, appels MCP), décidées ; seules les tables qui existent (la 234, non appliquée,
--    retire celles du copilote et porte les mêmes lignes).
-- ------------------------------------------------------------------------------------------------
create or replace function public.kairo_account_export_catalog()
returns table (
  schema_name    text,
  table_name     text,
  section        text,
  account_column text,
  exported       boolean,
  keep_columns   text[],
  drop_columns   text[],
  page_rows      integer,
  reason         text
)
language sql
stable
set search_path = ''
as $$
  select v.s, v.t,
         coalesce(v.section, case when v.s = 'public' then v.t else v.s || '.' || v.t end),
         a.col, v.exported, v.keep,
         -- Colonne de compte toujours retirée (une liste blanche ne la contient pas).
         case when v.keep is null then coalesce(v.drop, '{}') || a.col end,
         coalesce(v.page_rows, 1000), v.reason
  from (values
    -- Candidatures, suivi
    ('public', 'application', null, true, null, null, null, 'Tes candidatures : statut, pièces préparées, notes, prochaine action.'),
    ('public', 'application_event', null, true, null, null, null, 'Les étapes datées de tes candidatures.'),
    ('public', 'application_official_form', null, true, null, null, null, 'Le formulaire officiel retenu pour une candidature.'),
    ('public', 'activity', null, true, null, null, null, 'Le fil des actions sur tes candidatures.'),
    ('public', 'todo', null, true, null, null, null, 'Ta liste À faire.'),
    ('public', 'echeance', null, true, null, null, null, 'Tes échéances (tests, entretiens, rendus).'),
    ('public', 'pipeline_pref', null, true, null, null, null, 'Tes réglages du tableau de suivi.'),
    ('public', 'levier', null, true, null, null, null, 'Tes leviers (actions pour décrocher un poste).'),
    -- Profil, réglages, abonnement
    ('public', 'profile', null, true, null, null, null, 'Ton profil de recherche.'),
    ('public', 'mcp_preference', null, true, null, null, null, 'Ton réglage de confirmation des écritures par Claude (MCP).'),
    ('public', 'signup_attribution', null, true, null, null, null, 'Le lien par lequel tu es arrivé sur Kairo.'),
    ('public', 'subscription', null, true,
       array['plan', 'status', 'current_period_end', 'trial_end', 'cancel_at_period_end', 'cancel_at'], null, null,
       'Ton abonnement : formule, statut et dates (sans les identifiants Stripe).'),
    -- Offres
    ('public', 'opportunity', 'offers_added', true,
       array['id', 'space', 'kind', 'title', 'company', 'location', 'remote', 'url', 'description',
             'salary_min', 'salary_max', 'currency', 'source', 'posted_at', 'deadline', 'scraped_at',
             'starts_at', 'ends_at', 'requirements', 'apply_limit', 'apply_limit_quote', 'expired_at',
             'expired_reason', 'reapply_wait', 'reapply_quote', 'form_questions'], null, null,
       'Les offres que tu as ajoutées toi-même (leurs champs lisibles, sans les colonnes internes du catalogue).'),
    ('public', 'opportunity_merge_log', 'offers_merged', true, null, null, null,
       'Tes offres ajoutées à la main puis fusionnées avec la même annonce du catalogue (copie de ta version).'),
    ('public', 'opportunity_user', 'offer_notes', true, null, null, null,
       'La lecture de chaque offre pour ton compte : note, raison, éligibilité, alertes.'),
    ('public', 'source_request', null, true, null, null, null, 'Les pages carrières que tu as demandé d''ajouter.'),
    -- Entreprises
    ('public', 'company_follow', null, true, null, null, null, 'Les entreprises que tu suis.'),
    ('public', 'company_process', null, true, null, null, null, 'Les entreprises où tu es en process.'),
    ('public', 'company_target', null, true, null, null, null, 'Tes entreprises cibles.'),
    ('public', 'company_reapply', null, true, null, null, null, 'Les délais de recandidature que tu as fixés.'),
    ('public', 'company_apply_rule', null, true, null, null, null, 'Tes règles de candidature par entreprise.'),
    -- Copilote de candidature
    ('public', 'apply_profile', null, true, null, null, null, 'Ton profil candidat et tes réponses du copilote.'),
    ('public', 'copilot_answer', null, true, null, null, null, 'Les réponses retenues par le copilote.'),
    ('public', 'attestation_choice', null, true, null, null, null, 'Tes choix pour les attestations des formulaires.'),
    ('public', 'attestation_wording', null, true, null, null, null, 'Les formulations d''attestation que tu as confirmées.'),
    ('public', 'copilot_batch', null, true, null, null, null, 'Tes séries de formulaires préparés par le copilote.'),
    ('public', 'copilot_run', null, true, null, null, null, 'Chaque passage du copilote sur un formulaire.'),
    ('public', 'copilot_dossier', null, true, null, null, null, 'Les dossiers préparés par le copilote, par mois.'),
    -- Mon CV
    ('public', 'cv_line', null, true, null, null, null, 'Les lignes de ton CV et leurs propositions.'),
    ('public', 'cv_answer', null, true, null, null, null, 'Tes réponses aux questions de Mon CV.'),
    ('public', 'cv_adaptation', null, true, null, null, null, 'Tes CV adaptés à une offre, avis du jury compris.'),
    ('public', 'cv_base_revision', null, true, null, null, null, 'L''historique des changements de ton CV de base.'),
    ('public', 'cv_interview', null, true, null, null, null, 'Les questions d''entretien tirées de ton CV, par candidature.'),
    ('public', 'cv_line_chat', null, true, null, null, null, 'Les fiches de discussion de tes lignes de CV.'),
    ('public', 'cv_line_message', null, true, null, null, null, 'Les messages de discussion de tes lignes de CV.'),
    -- Entretiens et entraînement
    ('public', 'interview', null, true, null, null, null, 'Tes entretiens.'),
    ('public', 'interview_exercise', null, true, null, null, null, 'Les exercices de tes entretiens et de tes espaces.'),
    ('public', 'interview_answer', null, true, null, null, null, 'Tes réponses enregistrées aux exercices.'),
    ('public', 'interview_attempt', null, true, null, null, null, 'Tes essais chronométrés.'),
    ('public', 'interview_review', null, true, null, null, null, 'Tes révisions d''exercices.'),
    ('public', 'interview_tag', null, true, null, null, null, 'Les étiquettes de tes exercices.'),
    ('public', 'interview_resource', null, true, null, null, null, 'Les ressources liées à tes entretiens.'),
    ('public', 'interview_file', null, true, null, null, null, 'Les captures de tes entretiens (fichiers dans « files »).'),
    ('public', 'training_review', null, true, null, null, null, 'Ta répétition espacée : chaque réponse notée et sa prochaine date.'),
    ('public', 'subject_course', null, true, null, null, null, 'Tes cours : ce que tu as écrit sur chaque sujet de tes entretiens.'),
    ('public', 'subject_course_entry', null, true, null, null, null, 'Les ajouts datés à tes cours.'),
    ('public', 'subject_cv_line', null, true, null, null, null, 'Les lignes de ton CV que tu as reliées à un sujet.'),
    ('public', 'practice_variant', null, true, null, null, null, 'Les variantes d''exercices générées pour toi.'),
    ('public', 'prep_entry', null, true, null, null, null, 'Tes ajouts privés de préparation par entreprise.'),
    ('public', 'prep_plan', null, true, null, null, null, 'Tes plans de préparation.'),
    ('public', 'prep_plan_item', null, true, null, null, null, 'Les lignes de tes plans de préparation.'),
    ('public', 'prep_session', null, true, null, null, null, 'Tes séances de préparation faites.'),
    ('public', 'prep_attempt', null, true, null, null, null, 'Tes essais sur les exercices de préparation.'),
    ('public', 'prep_practice', null, true, null, null, null, 'Tes tests sur les exercices de préparation.'),
    -- Veille compétences (Leviers)
    ('public', 'skill_post', null, true, null, null, null, 'Ta veille compétences : fiches, cibles, captures.'),
    ('public', 'skill_post_image_inbox', null, true, null, null, 1,
       'Les captures de veille envoyées par Claude et pas encore rangées (image en hexadécimal, une par page).'),
    -- Courrier
    ('public', 'mail_message', null, true, null, null, null, 'La lecture de tes courriels de candidature (Courrier).'),
    -- Liste blanche : la table porte le jeton scellé (177), une colonne ajoutée plus tard ne sort pas d'office.
    ('public', 'mail_gmail', null, true,
       array['address', 'connected_at', 'backfill_since', 'backfill_until', 'backfill_done_at', 'backfill_read',
             'backfill_found', 'error', 'reconnect', 'updated_at', 'incident_started_at', 'incident_notified_at'],
       null, null,
       'Ta connexion Gmail : adresse et état (sans le jeton d''accès).'),
    ('public', 'mail_inbound', null, true, null, array['token', 'confirm_code'], null,
       'Ton adresse de transfert du Courrier : état et compteurs (sans son jeton secret).'),
    -- Recherche en labo
    ('public', 'lab_contact', null, true, null, null, null, 'Tes contacts de laboratoire.'),
    ('public', 'lab_paper', null, true, null, null, null, 'Les publications de tes contacts de laboratoire.'),
    ('public', 'lab_draft', null, true, null, null, null, 'Tes brouillons de message aux laboratoires.'),
    -- Réseau
    ('reseau', 'person', null, true, null, array['search_tsv'], null, 'Les personnes de ton réseau.'),
    ('reseau', 'organization', null, true, null, null, null, 'Les organisations de ton réseau.'),
    ('reseau', 'organization_alias', null, true, null, null, null, 'Les autres noms de ces organisations.'),
    ('reseau', 'person_organization', null, true, null, null, null, 'Qui travaille ou a étudié où.'),
    ('reseau', 'person_link', null, true, null, null, null, 'Les liens entre personnes.'),
    ('reseau', 'person_group', null, true, null, null, null, 'Tes groupes de personnes.'),
    ('reseau', 'person_group_member', null, true, null, null, null, 'Qui est dans quel groupe.'),
    ('reseau', 'interaction', null, true, null, array['search_tsv'], null, 'Tes échanges avec ton réseau.'),
    ('reseau', 'fact', null, true, null, array['search_tsv'], null, 'Ce que tu as noté sur les personnes.'),
    ('reseau', 'reminder', null, true, null, null, null, 'Tes rappels de relance.'),
    ('reseau', 'carnet_entry', null, true, null, null, null, 'Ton carnet de contacts importé (LinkedIn…).'),
    ('reseau', 'self_tie', null, true, null, null, null, 'Tes propres liens : écoles, entreprises, villes.'),
    -- Écartés : secrets
    ('public', 'apply_profile_secret', null, false, null, null, null,
       'Tes réponses sensibles, chiffrées par le serveur : elles ne sortent jamais en clair. Sur demande écrite.'),
    ('public', 'copilot_pairing', null, false, null, null, null,
       'Empreintes d''appairage de l''extension : un secret de connexion, sans valeur hors de Kairo.'),
    ('public', 'mail_gmail_revoke', null, false, null, null, null,
       'Jeton Gmail en attente de révocation chez Google : un secret.'),
    -- Journaux des calculs faits pour toi (droit d'accès) : sans les colonnes du serveur qui les traite
    ('public', 'llm_job', null, true, null, array['worker'], null,
       'Les calculs d''IA demandés pour ton compte : ce qui a été envoyé, ce qui est revenu.'),
    ('public', 'llm_usage', null, true, null, null, null, 'Chaque appel d''IA fait pour ton compte : date, modèle, volume, coût.'),
    ('public', 'apply_job', null, true, null, array['worker', 'heartbeat_at'], null,
       'Les envois préparés par le copilote dans le cloud et leur résultat.'),
    ('public', 'copilot_task', null, true, null, array['worker', 'heartbeat_at'], null,
       'Les tâches du copilote faites pour toi et leur résultat.'),
    ('public', 'copilot_field_outcome', null, true, null, null, null,
       'Ce que le copilote a observé champ par champ (rempli, vérifié, corrigé par toi).'),
    ('public', 'mcp_task', null, true, null, null, null, 'Les tâches longues demandées par Claude (MCP) et leur issue.'),
    ('public', 'mail_gmail_ever', null, true, null, null, null, 'La date de ta première connexion Gmail.'),
    -- Écartés : réglages et files purement techniques
    ('public', 'llm_quota', null, false, null, null, null, 'Plafond interne de dépense d''IA du compte (réglage d''exploitation).'),
    ('public', 'mail_inbound_queue', null, false, null, null, null,
       'File technique des courriels transférés avant leur lecture ; la lecture est dans le Courrier.'),
    ('public', 'mail_source', null, false, null, null, null, 'Curseur technique de synchronisation du Courrier.'),
    ('public', 'mcp_undo', null, false, null, null, null,
       'Copies de 7 jours pour annuler une écriture de Claude ; l''état actuel est dans les sections.'),
    ('public', 'rate_limit_counter', null, false, null, null, null, 'Compteur interne des limites d''usage.'),
    ('public', 'kairo_internal_account', null, false, null, null, null,
       'Marqueur interne d''exploitation (compte de test ou de service).'),
    -- Exploitation : l'administration du propriétaire (241)
    ('public', 'account_block', null, false, null, null, null,
       'Suspension d''accès décidée par l''exploitant ; elle est dite à l''écran quand elle s''applique.'),
    ('public', 'mcp_usage_daily', null, false, null, null, null,
       'Compteur interne des appels de Claude (MCP) par jour, pour l''exploitation.')
  ) as v(s, t, section, exported, keep, drop, page_rows, reason)
  cross join lateral (
    select case when v.t = 'opportunity' then 'added_by' when v.s = 'reseau' then 'owner_id' else 'user_id' end as col
  ) a
  -- 241 : juste avant comme après la 234 (tables du copilote retirées).
  where to_regclass(pg_catalog.quote_ident(v.s) || '.' || pg_catalog.quote_ident(v.t)) is not null
$$;

revoke all on function public.kairo_account_export_catalog() from public, anon, authenticated;

notify pgrst, 'reload schema';

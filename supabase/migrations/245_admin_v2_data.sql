-- 245_admin_v2_data.sql — admin v2, couche données (chantier admin-donnees, 11/12/2026).
-- STRICTEMENT ADDITIVE : colonnes nullables ou à défaut constant, deux tables, des fonctions. Aucune
-- donnée existante n'est modifiée ; `admin_overview()` (241) garde sa signature et TOUTES ses clés, elle
-- en gagne. Retour arrière : supabase/rollback/245_admin_v2_data_down.sql (testé : 245 → retour → 245).
-- Recherche et définitions : docs/plans/admin-v2-recherche.md § (c) Manquant 1, 2, 3, 6 et § (d).
--
--  1. `subscription` : montant d'une période avant remise (`amount_cents`), rythme (`interval`), remise
--     en cours (`percent_off` | `amount_off_cents`, `discount_end`), abonnement offert par l'admin
--     (`gift`), `started_at`, `ended_at`. Posés par le webhook (`billing_apply_v3`) et une fois par le
--     rattrapage (`admin_backfill_subscription`, scripts/admin/backfill-subscription.mts). Le MRR, le
--     churn et les renouvellements se calculent alors en base, sans relire Stripe.
--  2. `subscription_mrr_event` : un mouvement du MRR par compte (nouveau, hausse, baisse, départ,
--     réactivation — ChartMogul), écrit quand la part mensuelle d'un compte change : par le webhook, ou
--     par l'instantané du jour (une remise qui finit n'envoie pas toujours d'événement). `account_id`
--     sans clé étrangère, comme `account_deletion` (240) : l'historique des départs survit au compte,
--     sans donnée personnelle (un identifiant et des montants) ; ni exporté ni effacé avec lui.
--  3. `admin_daily` : instantané quotidien (une ligne par jour UTC), écrit par `kairo-digest`
--     (`admin_daily_snapshot()`, service_role, idempotent par jour). Variations J-1 / J-30, courbe 90 j.
--  4. `llm_job.error_kind` : catégorie fermée de l'échec, posée par le worker (llm_worker.py).
--  5. `admin_overview()` : la vue d'ensemble en un seul jsonb (vue du matin, argent, IA, santé,
--     inscriptions, parcours). Owner-only (`kairo_private.admin_guard()`, 241) : abonné, visiteur et jeton
--     MCP du propriétaire refusés en 42501.
-- Tables : RLS active SANS politique, aucun droit pour anon / authenticated (lues par les RPC gardées).
-- Même règle de part mensuelle qu'en TypeScript (app/src/lib/admin/admin-core.ts, `monthlyShareCents`).

-- ------------------------------------------------------------------------------------------------
-- 1. Colonnes
-- ------------------------------------------------------------------------------------------------
alter table public.subscription
  add column if not exists amount_cents     integer check (amount_cents >= 0),
  add column if not exists "interval"       text check ("interval" in ('day', 'week', 'month', 'year')),
  add column if not exists percent_off      numeric(5, 2) check (percent_off between 0 and 100),
  add column if not exists amount_off_cents integer check (amount_off_cents >= 0),
  add column if not exists discount_end     timestamptz,
  add column if not exists gift             boolean not null default false,
  add column if not exists started_at       timestamptz,
  add column if not exists ended_at         timestamptz;

comment on column public.subscription.amount_cents is
  'Prix d''une période avant remise, en centimes (somme des articles), recopié par le webhook (245).';
comment on column public.subscription."interval" is 'Rythme de facturation Stripe (month, year…), 245.';
comment on column public.subscription.gift is
  'Abonnement offert par « Offrir des mois » à un compte sans abonnement (metadata gift=admin), 245.';

alter table public.llm_job
  add column if not exists error_kind text
    constraint llm_job_error_kind_check
    check (error_kind in ('network', 'quota', 'cap', 'unreadable', 'access', 'interrupted', 'unknown'));

comment on column public.llm_job.error_kind is
  'Catégorie de la dernière erreur (245) : network, quota, cap (plafond), unreadable (contenu illisible), access (accès / routage), interrupted, unknown. Posée par le worker ; l''écran traduit la catégorie.';

-- ------------------------------------------------------------------------------------------------
-- 2. Tables
-- ------------------------------------------------------------------------------------------------
create table if not exists public.subscription_mrr_event (
  id         bigint generated always as identity primary key,
  account_id uuid not null,
  at         timestamptz not null default now(),
  mrr_before integer not null check (mrr_before >= 0),
  mrr_after  integer not null check (mrr_after >= 0),
  movement   text not null check (movement in ('new', 'expansion', 'contraction', 'churn', 'reactivation')),
  source     text not null check (source in ('webhook', 'snapshot', 'backfill')),
  event_id   text
);
create index if not exists subscription_mrr_event_at_idx on public.subscription_mrr_event (at);
create index if not exists subscription_mrr_event_account_idx on public.subscription_mrr_event (account_id, at desc, id desc);
alter table public.subscription_mrr_event enable row level security;
revoke all on table public.subscription_mrr_event from public, anon, authenticated;
comment on table public.subscription_mrr_event is
  'Mouvements du MRR par compte (245) : part mensuelle avant / après, en centimes. Écrite par billing_apply_v3 et admin_daily_snapshot ; lue par admin_overview. Sans clé étrangère : survit au compte.';

create table if not exists public.admin_daily (
  day                   date primary key,
  accounts              integer not null default 0,
  signups_yesterday     integer not null default 0,
  paying                integer not null default 0,
  gifted                integer not null default 0,
  payment_failed        integer not null default 0,
  mrr_cents             integer not null default 0,
  ai_cost_yesterday_usd numeric(10, 4) not null default 0,
  jobs_failed_14d       integer not null default 0,
  jobs_stuck            integer not null default 0,
  egress_ratio          numeric(6, 4),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
alter table public.admin_daily enable row level security;
revoke all on table public.admin_daily from public, anon, authenticated;
comment on table public.admin_daily is
  'Instantané quotidien de l''exploitation (245), une ligne par jour UTC, écrite par kairo-digest (admin_daily_snapshot). « yesterday » = le jour civil UTC précédent. Comptes internes et propriétaire exclus.';

-- ------------------------------------------------------------------------------------------------
-- 3. Règles (fonctions privées, mêmes règles qu'en TypeScript)
-- ------------------------------------------------------------------------------------------------
-- Part mensuelle d'un abonnement qui paie (active, past_due), remise en cours déduite, en centimes :
-- 79 € par an comptent 658. Offert, essai, résilié, impayé ou sans montant : zéro. = monthlyShareCents.
create or replace function kairo_private.subscription_share_cents(
  p_status text, p_amount integer, p_interval text, p_percent_off numeric, p_amount_off integer,
  p_discount_end timestamptz, p_gift boolean, p_at timestamptz
) returns integer
language sql
immutable
set search_path = ''
as $$
  select case
    when coalesce(p_gift, false) or coalesce(p_status, '') not in ('active', 'past_due') or p_amount is null then 0
    else round(greatest(0,
      p_amount::numeric / x.months
      - case
          when (p_percent_off is not null or p_amount_off is not null)
               and (p_discount_end is null or p_discount_end > p_at) then
            case when p_percent_off is not null then (p_amount::numeric / x.months) * least(1, p_percent_off / 100)
                 else p_amount_off::numeric / x.months end
          else 0
        end))::integer
  end
  from (select case p_interval when 'year' then 12::numeric when 'week' then 12::numeric / 52
                               when 'day' then 12::numeric / 365 else 1::numeric end as months) x
$$;
revoke all on function kairo_private.subscription_share_cents(text, integer, text, numeric, integer, timestamptz, boolean, timestamptz) from public;

-- Mouvement (ChartMogul) quand la part passe de `before` à `after` ; = mrrMovement.
create or replace function kairo_private.mrr_movement(p_before integer, p_after integer, p_had_paid boolean)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_before = p_after then 'neutral'
    when p_before = 0 then case when p_had_paid then 'reactivation' else 'new' end
    when p_after = 0 then 'churn'
    when p_after > p_before then 'expansion'
    else 'contraction'
  end
$$;
revoke all on function kairo_private.mrr_movement(integer, integer, boolean) from public;

-- Un compte compté dans les chiffres de l'exploitation : ni le propriétaire, ni un compte interne.
create or replace function kairo_private.admin_counted(p_user uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select p_user is not null
     and p_user is distinct from public.kairo_owner_id()
     and not exists (select 1 from public.kairo_internal_account i where i.user_id = p_user)
$$;
revoke all on function kairo_private.admin_counted(uuid) from public;

-- L'argent par compte compté, à l'instant `p_at` : part mensuelle, offert, paiement refusé.
-- « Offert » = subscriptionState() « gifted » : essai (mois offerts), ou actif offert / remise de 100 %.
create or replace function kairo_private.admin_money(p_at timestamptz)
returns table (
  user_id uuid, status text, share_cents integer, gifted boolean, payment_failed boolean,
  "interval" text, current_period_end timestamptz, cancel_at_period_end boolean,
  started_at timestamptz, ended_at timestamptz, gift boolean, gift_ends_at timestamptz
)
language sql
stable
set search_path = ''
as $$
  select s.user_id, s.status,
         kairo_private.subscription_share_cents(s.status, s.amount_cents, s."interval", s.percent_off,
                                                s.amount_off_cents, s.discount_end, s.gift, p_at),
         s.status = 'trialing'
           or (s.status = 'active' and not s.cancel_at_period_end
               and (s.gift or (coalesce(s.percent_off, 0) >= 100 and (s.discount_end is null or s.discount_end > p_at)))),
         s.status in ('past_due', 'unpaid', 'incomplete'),
         s."interval", s.current_period_end, s.cancel_at_period_end, s.started_at, s.ended_at, s.gift,
         -- Fin de la gratuité : fin d'essai, sinon fin de la remise, sinon fin de la période offerte.
         case when s.status = 'trialing' then s.current_period_end
              else coalesce(s.discount_end, s.current_period_end) end
    from public.subscription s
   where kairo_private.admin_counted(s.user_id)
$$;
revoke all on function kairo_private.admin_money(timestamptz) from public;

-- Écrit le mouvement du MRR d'un compte si sa part actuelle diffère de la dernière écrite (zéro sans
-- ligne). Le « avant » est la dernière part écrite : les mouvements s'enchaînent sans trou. Un verrou par
-- compte (webhook et instantané peuvent se croiser). Rend le mouvement, `neutral` sans changement.
create or replace function kairo_private.mrr_track(p_user uuid, p_source text, p_event text, p_at timestamptz)
returns text
language plpgsql
set search_path = ''
as $$
declare
  v_share integer;
  v_last integer;
  v_move text;
begin
  if not kairo_private.admin_counted(p_user) then return null; end if;
  perform pg_advisory_xact_lock(hashtextextended('kairo_mrr:' || p_user::text, 0));
  select kairo_private.subscription_share_cents(s.status, s.amount_cents, s."interval", s.percent_off,
                                                s.amount_off_cents, s.discount_end, s.gift, p_at)
    into v_share from public.subscription s where s.user_id = p_user;
  select e.mrr_after into v_last from public.subscription_mrr_event e
   where e.account_id = p_user order by e.at desc, e.id desc limit 1;
  v_share := coalesce(v_share, 0);
  v_last := coalesce(v_last, 0);
  v_move := kairo_private.mrr_movement(v_last, v_share,
              exists (select 1 from public.subscription_mrr_event e where e.account_id = p_user and e.mrr_after > 0));
  if v_move = 'neutral' then return v_move; end if;
  insert into public.subscription_mrr_event (account_id, at, mrr_before, mrr_after, movement, source, event_id)
  values (p_user, p_at, v_last, v_share, v_move, p_source, p_event);
  return v_move;
end;
$$;
revoke all on function kairo_private.mrr_track(uuid, text, text, timestamptz) from public;

-- « Fin du mois, à ce rythme » : dépense + moyenne des 7 derniers jours × jours restants (UTC) ;
-- = spendProjection. Le plafond réel est une variable du worker (KAIRO_SPEND_CAP_USD) : l'appelant le passe.
create or replace function kairo_private.spend_projection(p_spent numeric, p_last7 numeric, p_at timestamptz, p_cap numeric)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select jsonb_build_object(
    'spent_usd', p_spent,
    'last_7_days_usd', p_last7,
    'days_left', d.days_left,
    'projected_usd', p_spent + p_last7 / 7 * d.days_left,
    'cap_usd', p_cap,
    'alert', p_spent + p_last7 / 7 * d.days_left >= p_cap)
  from (select (extract(day from date_trunc('month', p_at at time zone 'utc') + interval '1 month' - interval '1 day')
                - extract(day from p_at at time zone 'utc'))::integer as days_left) d
$$;
revoke all on function kairo_private.spend_projection(numeric, numeric, timestamptz, numeric) from public;

-- Les montants reçus (jsonb du webhook ou du rattrapage) posés sur la ligne. Les clés de remise ne
-- s'appliquent que présentes : absentes, la remise n'est pas connue et la ligne garde la sienne.
create or replace function kairo_private.subscription_set_amounts(p_user uuid, p_amounts jsonb)
returns void
language sql
set search_path = ''
as $$
  update public.subscription s set
    amount_cents = (p_amounts ->> 'amount_cents')::integer,
    "interval" = p_amounts ->> 'interval',
    gift = coalesce((p_amounts ->> 'gift')::boolean, false),
    started_at = (p_amounts ->> 'started_at')::timestamptz,
    ended_at = (p_amounts ->> 'ended_at')::timestamptz,
    percent_off = case when p_amounts ? 'percent_off' then (p_amounts ->> 'percent_off')::numeric else s.percent_off end,
    amount_off_cents = case when p_amounts ? 'amount_off_cents' then (p_amounts ->> 'amount_off_cents')::integer else s.amount_off_cents end,
    discount_end = case when p_amounts ? 'discount_end' then (p_amounts ->> 'discount_end')::timestamptz else s.discount_end end
  where s.user_id = p_user
$$;
revoke all on function kairo_private.subscription_set_amounts(uuid, jsonb) from public;

-- ------------------------------------------------------------------------------------------------
-- 4. Webhook : billing_apply_v3 = billing_apply_v2 (208) + montants + mouvement du MRR
-- ------------------------------------------------------------------------------------------------
-- L'app appelle la v3 et retombe sur la v2 tant que la 245 n'est pas appliquée (PGRST202).
create or replace function public.billing_apply_v3(
  p_secret text, p_event_id text, p_event_type text, p_user_id uuid,
  p_customer text, p_subscription text, p_plan text, p_status text,
  p_period_end timestamptz, p_trial_end timestamptz, p_limits jsonb,
  p_cancel_at_period_end boolean, p_cancel_at timestamptz, p_amounts jsonb
) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_secret is null or not exists (select 1 from public.billing_secret where value = p_secret) then
    raise exception 'billing: jeton invalide';
  end if;
  insert into public.billing_event (id, type) values (p_event_id, p_event_type) on conflict (id) do nothing;
  if not found then return false; end if;
  if p_user_id is null then return true; end if;
  insert into public.subscription as s
    (user_id, stripe_customer_id, stripe_subscription_id, plan, status, current_period_end, trial_end, limits,
     cancel_at_period_end, cancel_at, updated_at)
  values
    (p_user_id, p_customer, p_subscription, coalesce(p_plan, 'free'), coalesce(p_status, 'none'), p_period_end,
     p_trial_end, p_limits, coalesce(p_cancel_at_period_end, false), p_cancel_at, now())
  on conflict (user_id) do update set
    stripe_customer_id = coalesce(excluded.stripe_customer_id, s.stripe_customer_id),
    stripe_subscription_id = coalesce(excluded.stripe_subscription_id, s.stripe_subscription_id),
    plan = coalesce(p_plan, s.plan), status = coalesce(p_status, s.status),
    current_period_end = coalesce(excluded.current_period_end, s.current_period_end),
    trial_end = coalesce(excluded.trial_end, s.trial_end), limits = coalesce(excluded.limits, s.limits),
    cancel_at_period_end = coalesce(p_cancel_at_period_end, s.cancel_at_period_end),
    cancel_at = case when p_cancel_at_period_end is null then s.cancel_at else p_cancel_at end,
    updated_at = now();
  -- Comptabilité de l'admin : une erreur ici (montant mal formé…) n'empêche JAMAIS d'appliquer
  -- l'abonnement payé ci-dessus ; elle est dite au journal, l'instantané du jour rattrape le mouvement.
  begin
    if p_amounts is not null then
      perform kairo_private.subscription_set_amounts(p_user_id, p_amounts);
    end if;
    perform kairo_private.mrr_track(p_user_id, 'webhook', p_event_id, now());
  exception when others then
    raise warning 'billing_apply_v3 : montants ou mouvement non écrits (%) pour %', sqlstate, p_event_id;
  end;
  return true;
end;
$$;
revoke all on function public.billing_apply_v3(text, text, text, uuid, text, text, text, text, timestamptz, timestamptz, jsonb, boolean, timestamptz, jsonb) from public;
grant execute on function public.billing_apply_v3(text, text, text, uuid, text, text, text, text, timestamptz, timestamptz, jsonb, boolean, timestamptz, jsonb) to anon, authenticated, service_role;

-- ------------------------------------------------------------------------------------------------
-- 5. Rattrapage (une fois, service_role) : scripts/admin/backfill-subscription.mts
-- ------------------------------------------------------------------------------------------------
-- Pose les montants lus chez Stripe sur la ligne du compte, si elle porte CET abonnement ; puis, si le
-- compte n'a encore aucun mouvement, un « nouveau » daté du début de l'abonnement (sa part actuelle).
-- Rend 'updated', 'mismatch' (autre abonnement sur la ligne) ou 'missing' (pas de ligne).
create or replace function public.admin_backfill_subscription(p_user uuid, p_subscription text, p_amounts jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sub text;
  v_share integer;
begin
  select s.stripe_subscription_id into v_sub from public.subscription s where s.user_id = p_user for update;
  if not found then return 'missing'; end if;
  if v_sub is distinct from p_subscription then return 'mismatch'; end if;
  perform kairo_private.subscription_set_amounts(p_user, p_amounts);
  if kairo_private.admin_counted(p_user)
     and not exists (select 1 from public.subscription_mrr_event e where e.account_id = p_user) then
    select m.share_cents into v_share from kairo_private.admin_money(now()) m where m.user_id = p_user;
    if coalesce(v_share, 0) > 0 then
      insert into public.subscription_mrr_event (account_id, at, mrr_before, mrr_after, movement, source)
      select p_user, coalesce(s.started_at, now()), 0, v_share, 'new', 'backfill'
        from public.subscription s where s.user_id = p_user;
    end if;
  end if;
  return 'updated';
end;
$$;
revoke all on function public.admin_backfill_subscription(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.admin_backfill_subscription(uuid, text, jsonb) to service_role;

-- ------------------------------------------------------------------------------------------------
-- 6. Instantané quotidien (kairo-digest, service_role)
-- ------------------------------------------------------------------------------------------------
-- Rattrape d'abord les mouvements que rien n'a signalés (remise finie, essai fini), puis écrit la ligne
-- du jour UTC (`on conflict (day) do update` : relancer la passe ne double rien). Rend la ligne.
create or replace function public.admin_daily_snapshot()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_day date := (now() at time zone 'utc')::date;
  v_from timestamptz := (v_day - 1)::timestamp at time zone 'utc';
  v_to timestamptz := v_day::timestamp at time zone 'utc';
  v_user uuid;
  v_row public.admin_daily;
begin
  -- Chaque abonnement, plus les comptes supprimés dont la dernière part écrite paie encore (leur ligne
  -- `subscription` est partie en cascade, le webhook « deleted » n'a rien pu écrire) : départ.
  for v_user in
    select s.user_id from public.subscription s
    union
    select l.account_id
      from (select distinct on (e.account_id) e.account_id, e.mrr_after
              from public.subscription_mrr_event e order by e.account_id, e.at desc, e.id desc) l
     where l.mrr_after > 0
       and not exists (select 1 from public.subscription s where s.user_id = l.account_id)
  loop
    perform kairo_private.mrr_track(v_user, 'snapshot', null, now());
  end loop;
  insert into public.admin_daily as d
    (day, accounts, signups_yesterday, paying, gifted, payment_failed, mrr_cents, ai_cost_yesterday_usd,
     jobs_failed_14d, jobs_stuck, egress_ratio, updated_at)
  select v_day,
    (select count(*) from auth.users u where kairo_private.admin_counted(u.id)),
    (select count(*) from auth.users u where kairo_private.admin_counted(u.id) and u.created_at >= v_from and u.created_at < v_to),
    (select count(*) from kairo_private.admin_money(now()) m where m.share_cents > 0),
    (select count(*) from kairo_private.admin_money(now()) m where m.gifted),
    (select count(*) from kairo_private.admin_money(now()) m where m.payment_failed),
    (select coalesce(sum(m.share_cents), 0) from kairo_private.admin_money(now()) m),
    (select coalesce(sum(l.cost_usd), 0) from public.llm_usage l where l.created_at >= v_from and l.created_at < v_to),
    (select count(*) from public.llm_job j
      where j.status = 'failed' and coalesce(j.finished_at, j.created_at) > now() - interval '14 days'),
    (select count(*) from public.llm_job j where kairo_private.job_stuck(j.status, j.backend, j.run_after, j.started_at)),
    (select max((v.value ->> 'ratio')::numeric)
       from public.kairo_config c, jsonb_each(coalesce(c.quota_guard -> 'last', '{}'::jsonb)) v
      where jsonb_typeof(v.value) = 'object'),
    now()
  on conflict (day) do update set
    accounts = excluded.accounts, signups_yesterday = excluded.signups_yesterday, paying = excluded.paying,
    gifted = excluded.gifted, payment_failed = excluded.payment_failed, mrr_cents = excluded.mrr_cents,
    ai_cost_yesterday_usd = excluded.ai_cost_yesterday_usd, jobs_failed_14d = excluded.jobs_failed_14d,
    jobs_stuck = excluded.jobs_stuck, egress_ratio = excluded.egress_ratio, updated_at = now()
  returning * into v_row;
  return to_jsonb(v_row);
end;
$$;
revoke all on function public.admin_daily_snapshot() from public, anon, authenticated;
grant execute on function public.admin_daily_snapshot() to service_role;

-- ------------------------------------------------------------------------------------------------
-- 7. admin_overview() : clés de la 241 + vue du matin, argent, IA, santé, inscriptions, parcours
-- ------------------------------------------------------------------------------------------------
create or replace function public.admin_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  month_start timestamptz := date_trunc('month', now() at time zone 'utc') at time zone 'utc';
  v_today date := (now() at time zone 'utc')::date;
  v1 jsonb;
  money jsonb;
  v_mrr integer;
  v_paying integer;
  y public.admin_daily;
  m30 public.admin_daily;
  v_spent numeric;
  v_last7 numeric;
begin
  perform kairo_private.admin_guard();
  -- Les clés de la 241, inchangées (la page v1 les lit).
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
  ) into v1;

  -- Argent : une lecture de `subscription` (admin_money), des mouvements du mois.
  with m as (select * from kairo_private.admin_money(now())),
  counted as (
    select * from m where not m.gift and m.status not in ('incomplete', 'incomplete_expired')
  ),
  moves as (
    select e.* from public.subscription_mrr_event e where e.at >= month_start
  )
  select jsonb_build_object(
    'mrr_cents', (select coalesce(sum(share_cents), 0) from m),
    'paying', (select count(*) from m where share_cents > 0),
    'gifted', (select count(*) from m where gifted),
    -- Offerts dont la gratuité finit sous 7 jours (fin d'essai, fin de remise de 100 %).
    'gifts_ending_7d', (select count(*) from m
                         where gifted and gift_ends_at >= now() and gift_ends_at < now() + interval '7 days'),
    -- MRR du 1er (dernière part écrite avant le mois, par compte) : dénominateur du churn de revenu.
    'mrr_at_month_start_cents', (select coalesce(sum(l.mrr_after), 0)
                                   from (select distinct on (e.account_id) e.mrr_after
                                           from public.subscription_mrr_event e
                                          where e.at < month_start and kairo_private.admin_counted(e.account_id)
                                          order by e.account_id, e.at desc, e.id desc) l),
    'payment_failed', (select count(*) from m where payment_failed),
    'renewals_30d', (select count(*) from m where "interval" = 'year' and status = 'active' and not cancel_at_period_end
                      and current_period_end >= now() and current_period_end < now() + interval '30 days'),
    'churn', (select jsonb_build_object(
                'ended', count(*) filter (where ended_at is not null and ended_at >= month_start),
                'at_start', count(*),
                'rate', case when count(*) > 0
                             then round(count(*) filter (where ended_at is not null and ended_at >= month_start)::numeric / count(*), 4) end)
                from counted
               where started_at < month_start and (ended_at is null or ended_at >= month_start)),
    'movements', coalesce((select jsonb_agg(jsonb_build_object('movement', g.movement, 'accounts', g.accounts, 'delta_cents', g.delta)
                                            order by g.movement)
                             from (select movement, count(distinct account_id) as accounts, sum(mrr_after - mrr_before) as delta
                                     from moves group by movement) g), '[]'::jsonb),
    'movement_rows', coalesce((select jsonb_agg(jsonb_build_object('account_id', r.account_id, 'at', r.at, 'movement', r.movement,
                                                                   'mrr_before', r.mrr_before, 'mrr_after', r.mrr_after) order by r.at desc)
                                 from (select * from moves order by at desc, id desc limit 50) r), '[]'::jsonb),
    'revenue_lost_cents', (select coalesce(sum(mrr_before - mrr_after), 0) from moves where movement in ('churn', 'contraction')),
    'mrr_90d', coalesce((select jsonb_agg(jsonb_build_object('day', d.day, 'mrr_cents', d.mrr_cents) order by d.day)
                           from public.admin_daily d where d.day >= v_today - 90), '[]'::jsonb)
  ) into money;
  v_mrr := (money ->> 'mrr_cents')::integer;
  v_paying := (money ->> 'paying')::integer;

  -- Vue du matin : l'instantané d'hier (jour UTC précédent) et celui d'il y a 30 jours (au plus 35).
  select * into y from public.admin_daily d where d.day = v_today - 1;
  select * into m30 from public.admin_daily d where d.day <= v_today - 30 and d.day >= v_today - 35 order by d.day desc limit 1;

  select coalesce(sum(l.cost_usd), 0) into v_spent from public.llm_usage l where l.created_at >= month_start;
  select coalesce(sum(l.cost_usd), 0) into v_last7 from public.llm_usage l where l.created_at >= now() - interval '7 days';

  return v1 || jsonb_build_object(
    'morning', jsonb_build_object(
      'yesterday', case when y.day is null then null else to_jsonb(y) end,
      'month_ago', case when m30.day is null then null else to_jsonb(m30) end,
      'since_yesterday', case when y.day is null then null
                              else jsonb_build_object('paying', v_paying - y.paying, 'mrr_cents', v_mrr - y.mrr_cents) end,
      'since_month_ago', case when m30.day is null then null
                              else jsonb_build_object('paying', v_paying - m30.paying, 'mrr_cents', v_mrr - m30.mrr_cents) end),
    'money', money,
    'ai', jsonb_build_object(
      'spent_month_usd', v_spent,
      'last_7_days_usd', v_last7,
      -- Plafond par défaut du worker (50 $) : l'app recalcule avec KAIRO_SPEND_CAP_USD (spendProjection).
      'projection', kairo_private.spend_projection(v_spent, v_last7, now(), 50),
      -- Coût du mois face au revenu : les 10 comptes qui coûtent le plus (ratio nul = ne paie pas).
      -- 1.1206 $/€ = USD_PER_EUR de app/src/lib/admin/admin-core.ts.
      'cost_ratio_top', coalesce((
        select jsonb_agg(jsonb_build_object(
                 'user_id', t.user_id, 'email', t.email, 'cost_usd', t.cost, 'revenue_cents', t.revenue,
                 'ratio', t.ratio, 'margin_cents', t.revenue - t.cost_eur_cents) order by t.cost desc)
          from (
            select c.user_id, u.email, c.cost, coalesce(mm.share_cents, 0) as revenue,
                   round(c.cost * 100 / 1.1206)::integer as cost_eur_cents,
                   case when coalesce(mm.share_cents, 0) > 0
                        then round(round(c.cost * 100 / 1.1206) / mm.share_cents, 4) end as ratio
              from (select l.user_id, sum(l.cost_usd) as cost from public.llm_usage l
                     where l.created_at >= month_start group by l.user_id) c
              join auth.users u on u.id = c.user_id
              left join kairo_private.admin_money(now()) mm on mm.user_id = c.user_id
             where kairo_private.admin_counted(c.user_id) and c.cost > 0
             order by c.cost desc
             limit 10) t), '[]'::jsonb)),
    'health', jsonb_build_object(
      'jobs_failed_by_kind', coalesce((
        select jsonb_object_agg(k.kind, k.n) from (
          select coalesce(j.error_kind, 'unknown') as kind, count(*) as n from public.llm_job j
           where j.status = 'failed' and coalesce(j.finished_at, j.created_at) > now() - interval '14 days'
           group by 1) k), '{}'::jsonb),
      'last_scan', (select jsonb_build_object('started_at', r.started_at, 'finished_at', r.finished_at,
                                              'new_count', r.new_count, 'errors', jsonb_array_length(r.errors))
                      from public.scrape_run r order by r.started_at desc limit 1),
      'sentinel', (select jsonb_build_object('started_at', r.started_at, 'finished_at', r.finished_at, 'ok', r.ok,
                                             'failed', coalesce((select jsonb_agg(st ->> 'id') from jsonb_array_elements(r.steps) st
                                                                  where st ->> 'status' = 'fail'), '[]'::jsonb))
                     from public.sentinel_run r order by r.started_at desc limit 1),
      'quota', (select jsonb_build_object('sober_mode', c.sober_mode, 'at', c.quota_guard -> 'at',
                                          'cycle', c.quota_guard -> 'cycle', 'last', c.quota_guard -> 'last')
                  from public.kairo_config c limit 1)),
    'signups', (select jsonb_build_object('totals', s -> 'totals', 'by_source', s -> 'by_source')
                  from (select public.launch_stats(v_today - 30) as s) x),
    'funnel', public.kairo_funnel()
  );
end;
$$;

notify pgrst, 'reload schema';

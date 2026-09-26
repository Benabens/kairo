-- Paiement Stripe + quotas (27/09/2026, docs/PRICING-DECISIONS.md). Additif.
-- subscription   : plan (free | pro) et état Stripe d'un utilisateur ; `limits` = metadata du
--                  produit kairo_pro reçues par webhook (sinon constantes de plans.py / plans.ts).
-- billing_event  : idempotence des webhooks (id d'événement Stripe).
-- billing_secret : jeton partagé entre le webhook (Vercel, BILLING_RPC_SECRET) et la RPC
--                  billing_apply — service_role seulement, jamais lisible par un utilisateur.
-- llm_usage.items : nombre d'éléments traités (offres notées, annonces relues, dossiers) pour
--                  les quotas par plan (10 / 100 offres par jour…).
-- Le propriétaire n'est jamais facturé ni soumis aux quotas (routing.py, backend claude-cli).

alter table public.llm_usage add column if not exists items int not null default 0;

create table if not exists public.subscription (
  user_id                uuid primary key references auth.users(id) on delete cascade,
  stripe_customer_id     text unique,
  stripe_subscription_id text unique,
  plan                   text not null default 'free' check (plan in ('free','pro')),
  status                 text not null default 'none',
  current_period_end     timestamptz,
  trial_end              timestamptz,
  limits                 jsonb,
  updated_at             timestamptz not null default now()
);

create table if not exists public.billing_event (
  id         text primary key,          -- evt_… Stripe
  type       text not null,
  created_at timestamptz not null default now()
);

create table if not exists public.billing_secret (
  value      text primary key,
  created_at timestamptz not null default now()
);
revoke all on public.billing_secret from public, anon, authenticated;

alter table public.subscription  enable row level security;
alter table public.billing_event enable row level security;
alter table public.billing_secret enable row level security;
drop policy if exists subscription_owner on public.subscription;
create policy subscription_owner on public.subscription for select to authenticated
  using (public.kairo_is_owner());

-- Appliquée par le webhook (signature Stripe vérifiée côté Vercel) : jeton partagé exigé,
-- idempotente (un événement Stripe n'est appliqué qu'une fois → renvoie false ensuite).
create or replace function public.billing_apply(
  p_secret text,
  p_event_id text,
  p_event_type text,
  p_user_id uuid,
  p_customer text,
  p_subscription text,
  p_plan text,
  p_status text,
  p_period_end timestamptz,
  p_trial_end timestamptz,
  p_limits jsonb
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_secret is null or not exists (select 1 from public.billing_secret where value = p_secret) then
    raise exception 'billing: jeton invalide';
  end if;
  insert into public.billing_event (id, type) values (p_event_id, p_event_type)
    on conflict (id) do nothing;
  if not found then
    return false;  -- déjà appliqué
  end if;
  if p_user_id is null then
    return true;   -- événement sans utilisateur rattaché : journalisé seulement
  end if;
  insert into public.subscription as s
    (user_id, stripe_customer_id, stripe_subscription_id, plan, status, current_period_end, trial_end, limits, updated_at)
  values
    (p_user_id, p_customer, p_subscription, coalesce(p_plan, 'free'), coalesce(p_status, 'none'), p_period_end, p_trial_end, p_limits, now())
  on conflict (user_id) do update set
    stripe_customer_id     = coalesce(excluded.stripe_customer_id, s.stripe_customer_id),
    stripe_subscription_id = coalesce(excluded.stripe_subscription_id, s.stripe_subscription_id),
    plan                   = coalesce(p_plan, s.plan),
    status                 = coalesce(p_status, s.status),
    current_period_end     = coalesce(excluded.current_period_end, s.current_period_end),
    trial_end              = coalesce(excluded.trial_end, s.trial_end),
    limits                 = coalesce(excluded.limits, s.limits),
    updated_at             = now();
  return true;
end
$$;
revoke all on function public.billing_apply(text,text,text,uuid,text,text,text,text,timestamptz,timestamptz,jsonb) from public;
grant execute on function public.billing_apply(text,text,text,uuid,text,text,text,text,timestamptz,timestamptz,jsonb) to anon, authenticated, service_role;

-- Résolution utilisateur → id pour le webhook (client_reference_id = user_id ; repli par email).
create or replace function public.billing_user_id(p_secret text, p_email text)
returns uuid
language sql
security definer
set search_path = public
as $$
  select case when exists (select 1 from public.billing_secret where value = p_secret)
              then (select id from auth.users where lower(email) = lower(p_email) limit 1)
              else null end;
$$;
revoke all on function public.billing_user_id(text,text) from public;
grant execute on function public.billing_user_id(text,text) to anon, authenticated, service_role;

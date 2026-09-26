-- Routage LLM par utilisateur (26/09/2026) : file de jobs, usage et plafonds.
-- Additif. RLS = propriétaire seul (kairo_is_owner, migration 014) tant que le
-- multi-utilisateur n'est pas ouvert ; le scraper (service_role) contourne la RLS.
--
-- llm_job   : un travail LLM à exécuter par un worker — backend décidé par
--             l'utilisateur (claude-cli = abonnement de Ben, sdk = crédits API).
--             Vercel n'appelle jamais un LLM : il enfile ici.
-- llm_usage : tokens / coût des jobs FACTURÉS (sdk) — la CLI n'écrit rien.
-- llm_quota : plafond mensuel par utilisateur (défaut : KAIRO_DEFAULT_MONTHLY_QUOTA_USD).
-- kairo_users : vue email → id (auth.users) pour le scraper (service_role).

create table if not exists public.llm_job (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  kind         text not null check (kind in ('score','rescore','deadlines','requirements','apply_plan')),
  payload      jsonb not null default '{}'::jsonb,
  backend      text not null check (backend in ('claude-cli','sdk')),
  status       text not null default 'queued'
               check (status in ('queued','waiting','running','done','failed')),
  attempts     int  not null default 0,
  last_error   text,
  run_after    timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  started_at   timestamptz,
  finished_at  timestamptz
);
create index if not exists llm_job_pick_idx on public.llm_job (backend, status, run_after);

create table if not exists public.llm_usage (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  job_id        uuid references public.llm_job(id) on delete set null,
  kind          text,
  backend       text not null,
  model         text not null,
  input_tokens  int  not null default 0,
  output_tokens int  not null default 0,
  cost_usd      numeric(10,6) not null default 0,
  created_at    timestamptz not null default now()
);
create index if not exists llm_usage_user_month_idx on public.llm_usage (user_id, created_at);

create table if not exists public.llm_quota (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  monthly_usd numeric(10,2) not null,
  updated_at  timestamptz not null default now()
);

create or replace view public.kairo_users with (security_invoker = false) as
  select id, lower(email) as email from auth.users;
revoke all on public.kairo_users from public, anon, authenticated;
grant select on public.kairo_users to service_role;

alter table public.llm_job   enable row level security;
alter table public.llm_usage enable row level security;
alter table public.llm_quota enable row level security;

drop policy if exists llm_job_owner   on public.llm_job;
drop policy if exists llm_usage_owner on public.llm_usage;
drop policy if exists llm_quota_owner on public.llm_quota;
create policy llm_job_owner   on public.llm_job   for all to authenticated
  using (public.kairo_is_owner()) with check (public.kairo_is_owner());
create policy llm_usage_owner on public.llm_usage for select to authenticated
  using (public.kairo_is_owner());
create policy llm_quota_owner on public.llm_quota for select to authenticated
  using (public.kairo_is_owner());

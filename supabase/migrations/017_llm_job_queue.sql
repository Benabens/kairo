-- ⚠ NON APPLIQUÉE — écrite comme « 016 » sur la branche llm-backend le 26/09 ; entre-temps la session « kairo »
-- a appliqué en prod SA migration 016_llm_jobs (llm_job clé user_id, llm_quota, vue kairo_users).
-- Renommée 017 pour ne pas entrer en collision ; À RÉCONCILIER avec le schéma en prod avant toute application.
-- Chantier LLM (26/09/2026, point 7) : file de jobs LLM et comptage d'usage.
--
-- Décision de Ben (PROMPT-LLM-ROUTING.md) : le PROPRIÉTAIRE passe toujours par
-- son abonnement Claude Code (backend `claude-cli`, sur son Mac) ; un utilisateur
-- EXTERNE passe toujours par les crédits API (`sdk`). Vercel ne fait JAMAIS
-- d'appel LLM : il ENFILE (llm_job_enqueue) ; les workers consomment :
--   · claude-cli → scraper/llm_worker.py sur le Mac (LaunchAgent, nightly_update.sh) ;
--   · sdk        → step GitHub Actions, désactivé sans ANTHROPIC_API_KEY.
--
-- Purement ADDITIF : deux tables, deux fonctions, aucune donnée existante
-- touchée. La RLS reste celle de la 014 (propriétaire seul) tant que le
-- multi-utilisateur n'est pas ouvert — plan de migration dans docs/LLM-ROUTING.md.

-- ----------------------------------------------------------------------------
-- Routage : l'unique lieu SQL de la décision (miroir de scoring/routing.py et
-- app/src/lib/llm-routing.ts). Même adresse que kairo_is_owner() (014).
-- ----------------------------------------------------------------------------
create or replace function public.llm_backend_for(p_email text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when lower(coalesce(p_email, '')) = 'abensur.benjamin@gmail.com' then 'claude-cli'
    else 'sdk'
  end
$$;
revoke all on function public.llm_backend_for(text) from public;
grant execute on function public.llm_backend_for(text) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- File de jobs
-- ----------------------------------------------------------------------------
create table if not exists public.llm_job (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid,                                 -- auth.users.id quand enfilé depuis l'app ; null = scraper
  user_email   text not null,                        -- clé du routage (backend) et du quota
  kind         text not null check (kind in ('rescore','requirements','deadlines')),
  payload      jsonb not null default '{}'::jsonb,   -- options du job (reason, confirm_mass, space…)
  backend      text not null check (backend in ('claude-cli','sdk')),
  status       text not null default 'queued' check (status in ('queued','running','done','failed')),
  attempts     int  not null default 0,
  run_after    timestamptz not null default now(),   -- répit après un échec (le job ATTEND, jamais de bascule)
  started_at   timestamptz,
  finished_at  timestamptz,
  worker       text,                                 -- hôte:pid du consommateur
  error        text,
  batch        jsonb,                                -- registre Message Batches (id du lot, custom_ids) : reprise
  progress     jsonb,                                -- {planned, scored, remaining, …} posé par le worker
  usage        jsonb,                                -- cumul {calls, input_tokens, output_tokens, cost_usd, model}
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

comment on table public.llm_job is
  'File des jobs LLM (rescore / requirements / deadlines) par utilisateur ; un seul job ouvert par (user_email, kind).';
comment on column public.llm_job.backend is
  'claude-cli (abonnement du propriétaire, worker sur son Mac) ou sdk (crédits API, worker CI) — llm_backend_for().';

-- Idempotence : UN SEUL job ouvert (queued | running) par utilisateur et par type.
create unique index if not exists llm_job_one_open_per_user_kind
  on public.llm_job (user_email, kind)
  where status in ('queued','running');
create index if not exists llm_job_claim_idx
  on public.llm_job (backend, status, run_after);
create index if not exists llm_job_recent_idx
  on public.llm_job (user_email, created_at desc);

drop trigger if exists llm_job_touch on public.llm_job;
create trigger llm_job_touch before update on public.llm_job
  for each row execute function public.touch_updated_at();

-- ----------------------------------------------------------------------------
-- Usage par utilisateur (jobs sdk surtout : tokens, coût estimé, modèle)
-- ----------------------------------------------------------------------------
create table if not exists public.llm_usage (
  id                 uuid primary key default gen_random_uuid(),
  job_id             uuid references public.llm_job(id) on delete set null,
  user_email         text not null,
  backend            text not null,
  model              text not null,
  calls              int not null default 0,
  input_tokens       bigint not null default 0,
  output_tokens      bigint not null default 0,
  cache_read_tokens  bigint not null default 0,
  cache_write_tokens bigint not null default 0,
  cost_usd           numeric(12,6) not null default 0,   -- estimé (sdk) ou nominal (claude-cli, non facturé)
  billed             boolean not null default false,     -- vrai seulement pour sdk
  note               text,
  created_at         timestamptz not null default now()
);
create index if not exists llm_usage_user_idx on public.llm_usage (user_email, created_at desc);
create index if not exists llm_usage_job_idx on public.llm_usage (job_id);

-- ----------------------------------------------------------------------------
-- RLS : propriétaire seul (014), service_role (workers, scraper) contourne.
-- ----------------------------------------------------------------------------
alter table public.llm_job   enable row level security;
alter table public.llm_usage enable row level security;
drop policy if exists llm_job_authenticated_all on public.llm_job;
create policy llm_job_authenticated_all on public.llm_job
  for all to authenticated using (public.kairo_is_owner()) with check (public.kairo_is_owner());
drop policy if exists llm_usage_authenticated_all on public.llm_usage;
create policy llm_usage_authenticated_all on public.llm_usage
  for all to authenticated using (public.kairo_is_owner()) with check (public.kairo_is_owner());
grant select, insert, update, delete on public.llm_job, public.llm_usage to authenticated, service_role;
revoke all on public.llm_job, public.llm_usage from anon;

-- ----------------------------------------------------------------------------
-- Enfiler depuis l'app (Vercel n'appelle jamais de LLM) — idempotent, atomique.
-- security invoker : la RLS s'applique (propriétaire seul aujourd'hui).
-- ----------------------------------------------------------------------------
create or replace function public.llm_job_enqueue(p_kind text, p_payload jsonb default '{}'::jsonb)
returns public.llm_job
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_job public.llm_job;
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
begin
  if v_email = '' then
    raise exception 'llm_job_enqueue : session sans adresse email';
  end if;
  if p_kind not in ('rescore','requirements','deadlines') then
    raise exception 'llm_job_enqueue : type de job inconnu %', p_kind;
  end if;
  -- Estimation affichée dans Réglages avant que le worker ne démarre : un
  -- changement de profil rend stale TOUTES les offres notées (hors écartées).
  if p_kind = 'rescore' and not (v_payload ? 'estimated') then
    select v_payload || jsonb_build_object(
      'estimated', (select count(*) from public.opportunity
                    where score is not null and rule_action is distinct from 'drop'))
      into v_payload;
  end if;
  select * into v_job from public.llm_job
   where user_email = v_email and kind = p_kind and status in ('queued','running')
   order by created_at limit 1;
  if found then
    return v_job;  -- déjà un job ouvert : rien de nouveau
  end if;
  insert into public.llm_job (user_id, user_email, kind, payload, backend)
  values (auth.uid(), v_email, p_kind, v_payload, public.llm_backend_for(v_email))
  on conflict (user_email, kind) where status in ('queued','running') do nothing
  returning * into v_job;
  if v_job.id is null then
    -- Course perdue contre un autre enfileur : renvoyer le job ouvert existant.
    select * into v_job from public.llm_job
     where user_email = v_email and kind = p_kind and status in ('queued','running')
     order by created_at limit 1;
  end if;
  return v_job;
end
$$;
revoke all on function public.llm_job_enqueue(text, jsonb) from public, anon;
grant execute on function public.llm_job_enqueue(text, jsonb) to authenticated, service_role;

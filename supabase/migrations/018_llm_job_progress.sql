-- Chantier backend LLM (27/09/2026, point 7 — réconcilié sur la 016 de la session « kairo »).
-- Strictement ADDITIF : rien n'est renommé ni supprimé, aucune donnée existante touchée.
--
-- llm_job : la file de la 016 (clé user_id, statuts queued|waiting|running|done|failed,
-- last_error) reçoit ce qu'il faut pour que Réglages affiche « N offres à renoter · état ·
-- backend · tokens » et pour que le backend sdk reprenne un lot Message Batches :
--   progress   {planned, scored, remaining, passes} posé par le worker après chaque passe ;
--   usage      cumul {calls, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens,
--              cost_usd, model, backend} — tous backends (claude-cli : coût nominal, jamais
--              facturé ; llm_usage, elle, reste réservée aux jobs FACTURÉS, comme en 016/017) ;
--   batch      registre Message Batches {batch_id, custom_ids, created_at} → reprise si le
--              process meurt (scoring/batches.py, scoring/jobs.py) ;
--   worker     hôte:pid du consommateur ; updated_at + trigger touch_updated_at.
-- Un seul job OUVERT par (user_id, kind) : index unique partiel — l'idempotence de
-- l'enfilement ne dépend plus d'une lecture préalable (course entre l'app et la CI).
-- llm_usage : calls et tokens de cache (comptés par scoring/llm.py) — colonnes additives.
-- RPC llm_job_enqueue(kind, payload) : l'app (Vercel) enfile SANS jamais appeler un LLM,
-- idempotent et atomique ; security invoker → la RLS 014 (propriétaire seul) s'applique.
-- llm_backend_for(email) : la règle de routage en SQL (miroir de scoring/routing.py et
-- app/src/lib/llm-routing.ts), même adresse que kairo_is_owner() (014).

alter table public.llm_job add column if not exists progress   jsonb;
alter table public.llm_job add column if not exists usage      jsonb;
alter table public.llm_job add column if not exists batch      jsonb;
alter table public.llm_job add column if not exists worker     text;
alter table public.llm_job add column if not exists updated_at timestamptz not null default now();

comment on column public.llm_job.progress is
  'Avancement posé par llm_worker.py après chaque passe : {planned, scored, remaining, passes}.';
comment on column public.llm_job.usage is
  'Cumul des compteurs du job (tous backends) : {calls, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd, model, backend}.';
comment on column public.llm_job.batch is
  'Registre Message Batches (backend sdk) : {batch_id, custom_ids, created_at} — reprise après interruption.';

create unique index if not exists llm_job_one_open_per_user_kind
  on public.llm_job (user_id, kind)
  where status in ('queued','waiting','running');
create index if not exists llm_job_recent_idx
  on public.llm_job (user_id, created_at desc);

drop trigger if exists llm_job_touch on public.llm_job;
create trigger llm_job_touch before update on public.llm_job
  for each row execute function public.touch_updated_at();

alter table public.llm_usage add column if not exists calls              int    not null default 0;
alter table public.llm_usage add column if not exists cache_read_tokens  bigint not null default 0;
alter table public.llm_usage add column if not exists cache_write_tokens bigint not null default 0;

-- ----------------------------------------------------------------------------
-- Routage en SQL — même règle que scoring/routing.py (propriétaire → claude-cli).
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
revoke all on function public.llm_backend_for(text) from public, anon;
grant execute on function public.llm_backend_for(text) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- Enfiler depuis l'app — idempotent (job ouvert existant renvoyé tel quel), atomique.
-- ----------------------------------------------------------------------------
create or replace function public.llm_job_enqueue(p_kind text, p_payload jsonb default '{}'::jsonb)
returns public.llm_job
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  v_job public.llm_job;
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
begin
  if v_uid is null or v_email = '' then
    raise exception 'llm_job_enqueue : session sans utilisateur';
  end if;
  if p_kind not in ('score','rescore','deadlines','requirements','apply_plan') then
    raise exception 'llm_job_enqueue : type de job inconnu %', p_kind;
  end if;
  -- Estimation affichée dans Réglages avant que le worker ne démarre : un changement
  -- de profil rend stale TOUTES les offres notées (hors écartées par les règles).
  if p_kind = 'rescore' and not (v_payload ? 'estimated') then
    select v_payload || jsonb_build_object(
      'estimated', (select count(*) from public.opportunity
                    where score is not null and rule_action is distinct from 'drop'))
      into v_payload;
  end if;
  select * into v_job from public.llm_job
   where user_id = v_uid and kind = p_kind and status in ('queued','waiting','running')
   order by created_at limit 1;
  if found then
    return v_job;  -- déjà un job ouvert : rien de nouveau, payload conservé
  end if;
  insert into public.llm_job (user_id, kind, payload, backend)
  values (v_uid, p_kind, v_payload, public.llm_backend_for(v_email))
  on conflict (user_id, kind) where status in ('queued','waiting','running') do nothing
  returning * into v_job;
  if v_job.id is null then
    -- Course perdue contre un autre enfileur : renvoyer le job ouvert existant.
    select * into v_job from public.llm_job
     where user_id = v_uid and kind = p_kind and status in ('queued','waiting','running')
     order by created_at limit 1;
  end if;
  return v_job;
end
$$;
revoke all on function public.llm_job_enqueue(text, jsonb) from public, anon;
grant execute on function public.llm_job_enqueue(text, jsonb) to authenticated, service_role;

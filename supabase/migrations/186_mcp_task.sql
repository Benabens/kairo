-- 186 — Tâches du serveur MCP (`mcp_task`) : magasin durable de l'extension Tasks 2026
-- (`io.modelcontextprotocol/tasks`), module B de MCP v2 (mcp/docs/ecriture.md).
--
-- Un client MCP moderne peut recevoir une TÂCHE au lieu d'un résultat pour `preparer_candidature`
-- (préparer le brouillon d'un dossier : `apply_job` `plan`, ou `llm_job` `apply_plan` pour le
-- propriétaire). La personne doit d'abord CONFIRMER (aucune dépense de quota, aucune écriture
-- visible avant), et la spec interdit de rendre une tâche qui ne serait pas encore durable. Cette
-- table porte donc la tâche pendant la question ; une fois le « oui » reçu, elle pointe vers le
-- travail (`job_table`, `job_id`), qui fait foi pour la suite. Aucun état en mémoire côté serveur :
-- plusieurs instances, redémarrages — la tâche se relit ici, sous la RLS du compte.
--
-- Contenu : le nom de l'outil, ses arguments VALIDÉS (des identifiants : jamais une réponse
-- sensible, jamais un document), la question posée (« Préparer le dossier de … ? ») et, pour une
-- tâche close sans travail, le résultat de l'outil (refus) ou l'erreur métier. Rien n'est envoyé,
-- rien ne part vers un modèle.
--
-- Sans cette migration, le serveur MCP exécute `preparer_candidature` en synchrone (confirmation
-- par élicitation, puis travail en file) : aucun code en prod ne DÉPEND d'elle.
--
-- Écrite et testée sur la base de répétition (mcp/sql/186_mcp_task.test.sql) ; à appliquer par
-- Cowork seulement. Additive.
-- Retour arrière : drop table if exists public.mcp_task cascade;
--                  drop function if exists public.mcp_task_guard();

create table if not exists public.mcp_task (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  tool             text not null check (tool ~ '^[a-z][a-z0-9_]{0,63}$'),
  args             jsonb not null default '{}'::jsonb
                   check (jsonb_typeof(args) = 'object' and octet_length(args::text) <= 4096),
  state            text not null default 'input_required'
                   check (state in ('input_required', 'started', 'declined', 'errored', 'cancelled')),
  -- Clé de la question en attente (unique sur la vie de la tâche, spec Tasks) et la question.
  input_key        text check (input_key ~ '^[a-z][a-z0-9_]{0,63}$'),
  input_request    jsonb check (input_request is null or octet_length(input_request::text) <= 16384),
  job_table        text check (job_table in ('apply_job', 'llm_job')),
  job_id           uuid,
  outcome          jsonb check (outcome is null or octet_length(outcome::text) <= 16384),
  status_message   text check (status_message is null or char_length(status_message) <= 500),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  -- Au-delà, la question n'est plus valable : la tâche se ferme sans rien lancer.
  input_expires_at timestamptz not null default now() + interval '24 hours',
  constraint mcp_task_started_has_job check (state <> 'started' or (job_table is not null and job_id is not null))
);

create index if not exists mcp_task_user_idx on public.mcp_task (user_id, created_at desc);

comment on table public.mcp_task is
  'Tâches de l''extension MCP Tasks (migration 186) : question de confirmation en attente, puis lien vers le travail (apply_job / llm_job). Lue et écrite par le serveur MCP sous la RLS du compte.';

-- ---------------------------------------------------------------------------
-- Garde (SECURITY INVOKER : les travaux sont lus sous la RLS de l'appelant).
-- Insertion : la base pose le compte, l'état initial et les dates. Mise à jour : seules les
-- transitions du cycle de vie passent, rien d'autre ne se réécrit, et un travail rattaché
-- doit être un travail DU COMPTE (s'il ne le voit pas, il n'existe pas pour lui).
-- ---------------------------------------------------------------------------
create or replace function public.mcp_task_guard() returns trigger
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if tg_op = 'INSERT' then
    if v_uid is not null then
      new.user_id := v_uid;
    end if;
    new.state      := 'input_required';
    new.job_table  := null;
    new.job_id     := null;
    new.outcome    := null;
    new.created_at := now();
    new.updated_at := now();
    if new.input_expires_at > now() + interval '24 hours' then
      new.input_expires_at := now() + interval '24 hours';
    end if;
    return new;
  end if;

  if new.id is distinct from old.id or new.user_id is distinct from old.user_id
     or new.tool is distinct from old.tool or new.args is distinct from old.args
     or new.created_at is distinct from old.created_at
     or new.input_key is distinct from old.input_key or new.input_request is distinct from old.input_request
     or new.input_expires_at is distinct from old.input_expires_at then
    raise exception using errcode = 'P0001', message = 'mcp_task : seule l''étape de la tâche peut changer.';
  end if;
  if new.state is distinct from old.state and not (
       (old.state = 'input_required' and new.state in ('started', 'declined', 'errored', 'cancelled'))
    or (old.state = 'started' and new.state = 'cancelled')
  ) then
    raise exception using errcode = 'P0001', message = 'mcp_task : transition refusée.';
  end if;
  if (new.job_id is distinct from old.job_id or new.job_table is distinct from old.job_table) then
    if old.state <> 'input_required' or new.state <> 'started' then
      raise exception using errcode = 'P0001', message = 'mcp_task : le travail se rattache une seule fois, au lancement.';
    end if;
    if v_uid is not null and not (
         (new.job_table = 'apply_job' and exists (select 1 from public.apply_job j where j.id = new.job_id))
      or (new.job_table = 'llm_job' and exists (select 1 from public.llm_job j where j.id = new.job_id))
    ) then
      raise exception using errcode = '42501', message = 'mcp_task : travail introuvable pour ce compte.';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists mcp_task_guard on public.mcp_task;
create trigger mcp_task_guard before insert or update on public.mcp_task
  for each row execute function public.mcp_task_guard();

-- ---------------------------------------------------------------------------
-- Accès : chaque compte ses lignes ; paywall comme toute table d'un compte (140, 170).
-- ---------------------------------------------------------------------------
alter table public.mcp_task enable row level security;

drop policy if exists mcp_task_own on public.mcp_task;
create policy mcp_task_own on public.mcp_task for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists paywall on public.mcp_task;
create policy paywall on public.mcp_task as restrictive for all to authenticated
  using ((select public.kairo_has_access())) with check ((select public.kairo_has_access()));

revoke all on public.mcp_task from public, anon, authenticated;
grant select, insert, update, delete on public.mcp_task to authenticated;
grant all on public.mcp_task to service_role;

-- =============================================================================
-- 081 — Copilote : file du cerveau.
--
-- L'extension ne décide d'aucune réponse et Vercel n'appelle aucun modèle : elle
-- dépose une TÂCHE (le relevé d'une étape), un worker la prend et écrit les champs
-- dans application.dossier. Même règle de routage que llm_job (docs/LLM-ROUTING.md) :
-- propriétaire → claude-cli sur son Mac, tout autre compte → sdk. Le backend est posé
-- par la base, jamais par le client.
--
-- Pourquoi pas llm_job : son index unique (user_id, kind) interdit deux travaux
-- ouverts du même type — un lot de 9 onglets en ouvre 9 — et son worker passe toutes
-- les 30 minutes ; ici la personne attend devant l'onglet.
--
-- Suppose : 080. Additive. Retour arrière : drop des 3 fonctions puis de la table.
-- =============================================================================
create table if not exists public.copilot_task (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  run_id       uuid not null references public.copilot_run(id) on delete cascade,
  -- resolve : relevé d'une étape → champs du dossier (règles, mémoire, puis modèle pour le reste)
  -- draft   : rédiger UNE réponse ouverte à partir de la banque de réponses et du parcours
  kind         text not null check (kind in ('resolve','draft')),
  backend      text not null check (backend in ('claude-cli','sdk')),
  status       text not null default 'queued'
               check (status in ('queued','running','done','failed','waiting')),
  -- Entrée : structure du relevé et clés visées. JAMAIS une réponse, jamais un sensible.
  input        jsonb not null check (jsonb_typeof(input) = 'object'
                                     and octet_length(input::text) <= 262144),
  -- Sortie : résumé chiffré ({resolved, from_memory, from_llm, unknown, cost_usd}).
  -- Les réponses vont dans application.dossier, nulle part ailleurs.
  result       jsonb,
  attempts     int not null default 0,
  message      text,
  worker       text,
  heartbeat_at timestamptz,
  created_at   timestamptz not null default now(),
  started_at   timestamptz,
  finished_at  timestamptz
);
create index if not exists copilot_task_pick_idx on public.copilot_task (backend, status, created_at);
create index if not exists copilot_task_user_idx on public.copilot_task (user_id, created_at desc);
create index if not exists copilot_task_run_idx  on public.copilot_task (run_id, created_at desc);
-- Une seule résolution ouverte par remplissage (l'étape suivante attend la fin de la précédente).
create unique index if not exists copilot_task_one_resolve on public.copilot_task (run_id)
  where kind = 'resolve' and status in ('queued','running','waiting');

alter table public.copilot_task enable row level security;
drop policy if exists copilot_task_self_select on public.copilot_task;
create policy copilot_task_self_select on public.copilot_task for select to authenticated
  using (user_id = (select auth.uid()));
revoke all on public.copilot_task from public, anon, authenticated;
grant select on public.copilot_task to authenticated;   -- écrire : copilot_task_enqueue seulement
grant all on public.copilot_task to service_role;

-- Plafond anti-abus (tous plans) : tâches par compte sur 24 h glissantes. Le quota du
-- plan (dossiers / mois, plans.py) est vérifié par le worker AVANT tout appel payant.
create or replace function public.copilot_task_daily_cap() returns int
language sql immutable as $$ select 300 $$;

-- Garde de routage, quel que soit le rôle qui écrit (même garde que llm_job, 032).
create or replace function public.copilot_task_backend_guard() returns trigger
language plpgsql
set search_path = public
as $$
begin
  if new.backend = 'claude-cli' and new.user_id is distinct from public.kairo_owner_id() then
    raise exception 'copilot_task : le backend claude-cli est réservé au propriétaire';
  end if;
  if new.backend = 'sdk' and new.user_id = public.kairo_owner_id() then
    raise exception 'copilot_task : le propriétaire ne passe jamais par un backend facturé';
  end if;
  return new;
end $$;
revoke all on function public.copilot_task_backend_guard() from public, anon;
drop trigger if exists copilot_task_backend_guard on public.copilot_task;
create trigger copilot_task_backend_guard before insert or update of backend, user_id
  on public.copilot_task for each row execute function public.copilot_task_backend_guard();

-- Dépôt d'une tâche par l'extension. SECURITY DEFINER : pose le compte et le backend
-- lui-même ; le remplissage doit appartenir à l'appelant.
create or replace function public.copilot_task_enqueue(p_run uuid, p_kind text, p_input jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := (select auth.uid());
  v_id  uuid;
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'Session requise.';
  end if;
  if not exists (select 1 from public.copilot_run r
                  where r.id = p_run and r.user_id = v_uid
                    and r.state not in ('submitted','abandoned')) then
    raise exception using errcode = '42501', message = 'Remplissage introuvable.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 81));
  if (select count(*) from public.copilot_task
       where user_id = v_uid and created_at > now() - interval '24 hours')
     >= public.copilot_task_daily_cap() then
    raise exception using errcode = 'P0001',
      message = 'Trop de demandes aujourd''hui : réessaie demain.';
  end if;
  insert into public.copilot_task (user_id, run_id, kind, backend, input)
  values (v_uid, p_run, p_kind,
          case when v_uid = public.kairo_owner_id() then 'claude-cli' else 'sdk' end,
          p_input)
  returning id into v_id;
  return v_id;
end $$;
revoke all on function public.copilot_task_enqueue(uuid, text, jsonb) from public, anon;
grant execute on function public.copilot_task_enqueue(uuid, text, jsonb) to authenticated;

-- Prise ATOMIQUE d'une tâche par un worker (service_role) : deux workers ne prennent
-- jamais la même. Une tâche « running » sans signe de vie depuis 2 min est reprise
-- (3 tentatives), puis abandonnée.
create or replace function public.copilot_task_claim(p_backend text, p_worker text)
returns setof public.copilot_task
language plpgsql
security invoker
set search_path = public
as $$
begin
  update public.copilot_task
     set status = 'failed', finished_at = now(),
         message = 'Abandonnée après 3 tentatives.'
   where backend = p_backend and status = 'running' and attempts >= 3
     and heartbeat_at < now() - interval '2 minutes';
  return query
  update public.copilot_task t
     set status = 'running', worker = p_worker, attempts = t.attempts + 1,
         started_at = coalesce(t.started_at, now()), heartbeat_at = now()
   where t.id = (
     select c.id from public.copilot_task c
      where c.backend = p_backend
        and (c.status = 'queued'
             or (c.status = 'running' and c.heartbeat_at < now() - interval '2 minutes'))
      order by c.created_at
      limit 1
      for update skip locked)
  returning t.*;
end $$;
revoke all on function public.copilot_task_claim(text, text) from public, anon, authenticated;
grant execute on function public.copilot_task_claim(text, text) to service_role;

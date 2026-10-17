-- =============================================================================
-- 130 — « À faire » d'Aujourd'hui, par compte (refonte du 17/10/2026, choix de Ben :
--       « une todo list simple, écrire une ligne, la cocher, rien de fancy »).
--
-- Deux sortes de lignes, jamais mêlées (contrainte `todo_kind_check`) :
--
--   une tâche écrite par la personne : `text` (1 à 280 caractères), `done_at` quand elle
--     est cochée (null tant qu'elle est ouverte) ;
--   une tâche AUTO vue : `auto_key` (« relance:<candidature>:<échéance> »…), `done_at`
--     obligatoire. Les tâches auto (relance due, dossier prêt, réponse à traiter, date limite
--     demain) sont DÉDUITES par l'app de l'état réel et ne sont jamais stockées ; seule la clé
--     d'une tâche que la personne a cochée l'est, pour qu'elle ne revienne pas. Une autre
--     échéance = une autre clé : la tâche revient. Aucun texte d'offre ni de candidature ici.
--
-- Lu et écrit par la personne seule, sous son jeton. Aucun worker n'y touche. Garde-fou
-- d'abus : 1 000 lignes par compte au plus (`todo_cap`).
--
-- Suppose : tenancy (030-036). ADDITIVE : rien d'existant n'est touché. Rejouable.
-- Sans elle, l'app tourne : la liste vit dans le navigateur (localStorage) et passe en base
-- d'elle-même quand la table apparaît (app/src/components/today/use-todos.ts).
-- Retour arrière : supabase/rollback/130_todo_down.sql.
-- =============================================================================

create table if not exists public.todo (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  text       text
             constraint todo_text_check check (text is null or char_length(btrim(text)) between 1 and 280),
  auto_key   text
             constraint todo_auto_key_check check (auto_key is null or auto_key ~ '^[a-z_]+:[A-Za-z0-9:_.-]{1,160}$'),
  done_at    timestamptz,
  created_at timestamptz not null default now(),
  constraint todo_kind_check check ((text is null) <> (auto_key is null)),
  constraint todo_seen_check check (auto_key is null or done_at is not null),
  -- Une clé vue une seule fois par compte (les tâches écrites ont une clé nulle : distinctes).
  constraint todo_user_auto_key unique (user_id, auto_key)
);

create index if not exists todo_user_created on public.todo (user_id, created_at);

comment on table public.todo is
  'À faire d''Aujourd''hui : tâches écrites par la personne et clés des tâches auto qu''elle a cochées.';

-- 1 000 lignes par compte : au-delà, l'écriture est refusée (l'app le dit, rien n'est perdu).
create or replace function public.todo_cap() returns trigger
language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.todo where user_id = new.user_id) >= 1000 then
    raise exception 'todo_cap: 1000 lignes au plus par compte' using errcode = 'check_violation';
  end if;
  return new;
end $$;

drop trigger if exists todo_cap on public.todo;
create trigger todo_cap before insert on public.todo for each row execute function public.todo_cap();

alter table public.todo enable row level security;
drop policy if exists todo_own on public.todo;
create policy todo_own on public.todo for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.todo from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.todo to authenticated;
revoke all on function public.todo_cap() from public, anon, authenticated;

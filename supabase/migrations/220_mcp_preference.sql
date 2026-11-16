-- 220 — Réglage « écritures sans confirmation » du serveur MCP (`mcp_preference`), par compte.
-- Brief A du 16/11 (mcp/docs/confirmation.md § 6).
--
-- `confirm_writes = true` (défaut, et absence de ligne) : chaque écriture du MCP est confirmée par
-- la personne (élicitation, sinon argument `confirme` + aperçu). `false` : les écritures ANNULABLES
-- (celles qui rendent un jeton `annuler`, 7 jours) s'exécutent directement ; les autres gardent
-- leur confirmation.
--
-- Règle dure : une IA ne coupe jamais ses propres garde-fous. Le réglage se LIT sous un jeton OAuth
-- MCP (le serveur en a besoin) mais ne s'ÉCRIT que depuis une session de l'app : insert / update
-- refusés quand le jeton porte `client_id` (tout jeton émis par le serveur OAuth pour un client MCP
-- le porte, et le hook 187 le recopie dans les claims). Pas de delete : l'app repasse à `true`.
--
-- Aucun code en prod ne DÉPEND de cette table : sans elle, le serveur MCP lit une erreur et garde
-- la confirmation (erreur de lecture = confirmer).
--
-- Écrite et testée sur la base de répétition (scraper/tests/test_mcp_preference_db.py) ; à
-- appliquer par Cowork seulement. Additive.
-- Retour arrière : supabase/rollback/220_mcp_preference_down.sql

create table if not exists public.mcp_preference (
  user_id         uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  confirm_writes  boolean not null default true,
  updated_at      timestamptz not null default now()
);

comment on table public.mcp_preference is
  'Réglages du serveur MCP par compte (220). confirm_writes = false : écritures annulables sans confirmation. Écrit depuis l''app seulement (jamais sous un jeton OAuth à client_id).';

-- ---------------------------------------------------------------------------
-- Garde (SECURITY INVOKER) : la base pose le compte et la date ; le compte d'une ligne ne change pas.
-- ---------------------------------------------------------------------------
create or replace function public.mcp_preference_guard() returns trigger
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
  elsif new.user_id is distinct from old.user_id then
    raise exception using errcode = 'P0001', message = 'mcp_preference : le compte d''une ligne ne change pas.';
  end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists mcp_preference_guard on public.mcp_preference;
create trigger mcp_preference_guard before insert or update on public.mcp_preference
  for each row execute function public.mcp_preference_guard();

-- ---------------------------------------------------------------------------
-- Accès : chacun lit sa ligne ; il ne l'écrit que hors jeton OAuth MCP ; paywall (140, 170).
-- ---------------------------------------------------------------------------
alter table public.mcp_preference enable row level security;

drop policy if exists mcp_preference_select on public.mcp_preference;
create policy mcp_preference_select on public.mcp_preference for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists mcp_preference_insert on public.mcp_preference;
create policy mcp_preference_insert on public.mcp_preference for insert to authenticated
  with check (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'client_id') is null);

drop policy if exists mcp_preference_update on public.mcp_preference;
create policy mcp_preference_update on public.mcp_preference for update to authenticated
  using (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'client_id') is null)
  with check (user_id = (select auth.uid()) and ((select auth.jwt()) ->> 'client_id') is null);

drop policy if exists paywall on public.mcp_preference;
create policy paywall on public.mcp_preference as restrictive for all to authenticated
  using ((select public.kairo_has_access())) with check ((select public.kairo_has_access()));

revoke all on public.mcp_preference from public, anon, authenticated;
grant select, insert, update on public.mcp_preference to authenticated;
grant all on public.mcp_preference to service_role;

-- =============================================================================
-- 126 — « En process » par entreprise, par compte (test réel du 17/10/2026, point #38).
--
-- Kairo a préparé QRT et Squarepoint alors que Ben y était déjà en process (OA en cours,
-- candidatures faites hors Kairo). La personne dit elle-même, depuis la fiche d'une offre
-- ou le Pipeline, qu'elle est en process dans une entreprise : depuis quand, et une note.
-- L'Inbox le montre sur les offres de cette entreprise ; le copilote refuse d'y préparer une
-- nouvelle candidature sans sa confirmation explicite (app/src/lib/copilot-server.ts).
--
-- Une entreprise se reconnaît par son nom normalisé (`reseau.organization_match_key`, la
-- clé du Réseau) et par les alias EXPLICITES que le compte a posés dans son Réseau (une
-- organisation et ses alias, migration 024) — jamais par ressemblance (règle du dépôt).
--
--   company_process         une ligne par (compte, entreprise) ; `match_key` posée par la
--                           base, jamais par l'app ;
--   company_process_set     crée ou met à jour la ligne de l'entreprise (date, note) ;
--   company_process_list    les lignes du compte, chacune avec les clés qui la désignent
--                           (son nom + les alias de son organisation du Réseau).
--
-- Rien n'est détecté automatiquement (la lecture de Gmail est une proposition, pas codée).
-- Lu et écrit par la personne seule, sous son jeton. Aucun worker n'y touche.
--
-- Suppose : tenancy (030-036), Réseau (024). ADDITIVE : rien d'existant n'est touché.
-- Rejouable. Sans elle, l'app tourne : aucune entreprise en process, le bouton répond
-- « indisponible » (app/src/lib/company-process-store.ts).
-- Retour arrière : supabase/rollback/126_company_process_down.sql.
-- =============================================================================

create table if not exists public.company_process (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  company    text not null
             constraint company_process_company_check
             check (btrim(company) <> '' and char_length(company) <= 200),
  match_key  text not null,
  status     text not null default 'in_process'
             constraint company_process_status_check check (status in ('in_process')),
  since      date not null default current_date
             constraint company_process_since_check check (since <= current_date + 1),
  note       text
             constraint company_process_note_check check (note is null or char_length(note) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint company_process_one_per_company unique (user_id, match_key)
);

comment on table public.company_process is
  'Entreprises où le compte est déjà en process (saisies à la main) : l''Inbox le montre, le copilote demande confirmation.';

-- La clé de rapprochement est celle du Réseau, posée ici : l'app ne la fournit jamais.
create or replace function public.company_process_normalize() returns trigger
language plpgsql
set search_path = pg_catalog, public, reseau, extensions
as $$
begin
  new.company := btrim(regexp_replace(new.company, '\s+', ' ', 'g'));
  new.match_key := reseau.organization_match_key(new.company);
  if new.match_key = '' then
    raise exception 'company_process_company_check : nom d''entreprise vide' using errcode = '23514';
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists company_process_normalize on public.company_process;
create trigger company_process_normalize before insert or update on public.company_process
  for each row execute function public.company_process_normalize();

alter table public.company_process enable row level security;
drop policy if exists company_process_own on public.company_process;
create policy company_process_own on public.company_process for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.company_process from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.company_process to authenticated;

-- -----------------------------------------------------------------------------
-- Poser (ou mettre à jour) l'entreprise : la même écrite autrement est la même ligne.
-- -----------------------------------------------------------------------------
create or replace function public.company_process_set(
  p_company text,
  p_since   date default null,
  p_note    text default null
)
returns setof public.company_process
language sql volatile security invoker
set search_path = pg_catalog, public, reseau, extensions
as $$
  insert into public.company_process (company, since, note)
  values (p_company, coalesce(p_since, current_date), nullif(btrim(p_note), ''))
  on conflict (user_id, match_key) do update
     set company = excluded.company, since = excluded.since, note = excluded.note
  returning *
$$;

-- -----------------------------------------------------------------------------
-- Les entreprises du compte, chacune avec les clés qui la désignent : son nom, et les
-- alias de l'organisation du Réseau que ce nom désigne (alias explicites seulement).
-- -----------------------------------------------------------------------------
create or replace function public.company_process_list()
returns table (id uuid, company text, status text, since date, note text, keys text[])
language sql stable security invoker
set search_path = pg_catalog, public, reseau, extensions
as $$
  select p.id, p.company, p.status, p.since, p.note,
         array(
           select distinct k from (
             select p.match_key as k
             union
             select other.match_key
             from reseau.organization_alias named
             join reseau.organization_alias other
               on other.organization_id = named.organization_id
              and other.owner_id = named.owner_id
             where named.owner_id = (select auth.uid())
               and named.match_key = p.match_key
           ) ks
           order by k
         ) as keys
  from public.company_process p
  where p.user_id = (select auth.uid())
  order by p.since desc, p.company
$$;

revoke all on function public.company_process_set(text, date, text) from public, anon;
revoke all on function public.company_process_list() from public, anon;
grant execute on function public.company_process_set(text, date, text) to authenticated;
grant execute on function public.company_process_list() to authenticated;

notify pgrst, 'reload schema';

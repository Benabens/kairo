-- =============================================================================
-- 150 — Historique par entreprise : le délai de recandidature noté par la personne, et les
--       entreprises que son Réseau réunit sous plusieurs noms (idée de Ben, 16 et 20/10/2026).
--
-- « Déjà postulé chez cette boîte ? » : sur chaque offre, Kairo dit ce que le compte a déjà
-- envoyé dans l'entreprise, jusqu'où c'est allé, et quand il peut retenter. L'historique se
-- calcule à partir de ce qui existe (candidatures, étapes, notes — app/src/lib/company-history.ts) ;
-- deux choses manquaient :
--
--   company_reapply          le délai que LA PERSONNE note sur une entreprise (« 6 mois entre
--                            deux candidatures », « aucun ») : une ligne par (compte,
--                            entreprise) ; il passe devant celui d'une annonce (151) — ce que la
--                            personne a tapé n'est jamais remplacé ;
--   company_reapply_set      crée ou met à jour la ligne de l'entreprise ;
--   company_reapply_list     les lignes du compte, chacune avec les clés qui la désignent ;
--   company_alias_groups     les organisations du Réseau du compte qui portent PLUSIEURS noms :
--                            l'app réunit sous une même entreprise les candidatures dont le nom
--                            est l'un d'eux.
--
-- Une entreprise se reconnaît par son nom normalisé (`reseau.organization_match_key`, la clé
-- du Réseau) et par les alias EXPLICITES que le compte a posés dans son Réseau (migration 024)
-- — jamais par ressemblance (règle du dépôt). Même modèle que « en process » (126).
--
-- AUCUN effet sur la note ni le classement. Lu et écrit par la personne seule, sous son jeton.
-- Suppose : tenancy (030-036), Réseau (024). ADDITIVE : rien d'existant n'est touché.
-- Rejouable. Sans elle, l'app tourne : aucun délai noté, les noms ne sont réunis que par
-- égalité, et « Noter un délai » répond « indisponible » (app/src/lib/company-history-db.ts).
-- Retour arrière : supabase/rollback/150_company_reapply_down.sql.
-- =============================================================================

create table if not exists public.company_reapply (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  company    text not null
             constraint company_reapply_company_check
             check (btrim(company) <> '' and char_length(company) <= 200),
  match_key  text not null,
  -- 0 : l'entreprise n'impose aucun délai (la personne le sait).
  months     int not null
             constraint company_reapply_months_check check (months between 0 and 36),
  note       text
             constraint company_reapply_note_check check (note is null or char_length(note) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint company_reapply_one_per_company unique (user_id, match_key)
);

comment on table public.company_reapply is
  'Délai de recandidature noté par la personne sur une entreprise : passe devant celui d''une annonce (opportunity.reapply_wait).';

-- La clé de rapprochement est celle du Réseau, posée ici : l'app ne la fournit jamais.
create or replace function public.company_reapply_normalize() returns trigger
language plpgsql
set search_path = pg_catalog, public, reseau, extensions
as $$
begin
  new.company := btrim(regexp_replace(new.company, '\s+', ' ', 'g'));
  new.match_key := reseau.organization_match_key(new.company);
  if new.match_key = '' then
    raise exception 'company_reapply_company_check : nom d''entreprise vide' using errcode = '23514';
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists company_reapply_normalize on public.company_reapply;
create trigger company_reapply_normalize before insert or update on public.company_reapply
  for each row execute function public.company_reapply_normalize();

alter table public.company_reapply enable row level security;
drop policy if exists company_reapply_own on public.company_reapply;
create policy company_reapply_own on public.company_reapply for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.company_reapply from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.company_reapply to authenticated;

-- -----------------------------------------------------------------------------
-- Poser (ou mettre à jour) le délai d'une entreprise : la même écrite autrement est la même ligne.
-- -----------------------------------------------------------------------------
create or replace function public.company_reapply_set(
  p_company text,
  p_months  int,
  p_note    text default null
)
returns setof public.company_reapply
language sql volatile security invoker
set search_path = pg_catalog, public, reseau, extensions
as $$
  insert into public.company_reapply (company, months, note)
  values (p_company, p_months, nullif(btrim(p_note), ''))
  on conflict (user_id, match_key) do update
     set company = excluded.company, months = excluded.months, note = excluded.note
  returning *
$$;

-- -----------------------------------------------------------------------------
-- Les délais du compte, chacun avec les clés qui désignent l'entreprise : son nom, et les
-- alias de l'organisation du Réseau que ce nom désigne (alias explicites seulement).
-- -----------------------------------------------------------------------------
create or replace function public.company_reapply_list()
returns table (id uuid, company text, months int, note text, keys text[])
language sql stable security invoker
set search_path = pg_catalog, public, reseau, extensions
as $$
  select r.id, r.company, r.months, r.note,
         array(
           select distinct k from (
             select r.match_key as k
             union
             select other.match_key
             from reseau.organization_alias named
             join reseau.organization_alias other
               on other.organization_id = named.organization_id
              and other.owner_id = named.owner_id
             where named.owner_id = (select auth.uid())
               and named.match_key = r.match_key
           ) ks
           order by k
         ) as keys
  from public.company_reapply r
  where r.user_id = (select auth.uid())
  order by r.company
$$;

-- -----------------------------------------------------------------------------
-- Les organisations du Réseau du compte qui portent plusieurs noms (son nom + ses alias
-- explicites) : seules celles-là réunissent des noms différents. Une seule requête au
-- chargement ; le Réseau d'un autre compte n'y entre jamais.
-- -----------------------------------------------------------------------------
create or replace function public.company_alias_groups()
returns table (organization_id uuid, keys text[])
language sql stable security invoker
set search_path = pg_catalog, public, reseau
as $$
  select a.organization_id, array_agg(distinct a.match_key order by a.match_key) as keys
  from reseau.organization_alias a
  where a.owner_id = (select auth.uid())
  group by a.organization_id
  having count(distinct a.match_key) > 1
$$;

revoke all on function public.company_reapply_set(text, int, text) from public, anon;
revoke all on function public.company_reapply_list() from public, anon;
revoke all on function public.company_alias_groups() from public, anon;
grant execute on function public.company_reapply_set(text, int, text) to authenticated;
grant execute on function public.company_reapply_list() to authenticated;
grant execute on function public.company_alias_groups() to authenticated;

notify pgrst, 'reload schema';

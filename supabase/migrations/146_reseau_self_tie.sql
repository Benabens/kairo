-- =============================================================================
-- 146 — Réseau : « ton parcours », le point de départ des chemins (20/10/2026,
--       docs/CHEMINS.md).
--
-- Ce que le compte dit de lui-même au Réseau, et rien d'autre : ses écoles, ses
-- employeurs, ses clubs (une organisation du Réseau + le lien), les groupes dont il fait
-- partie (un groupe qu'il a créé), ses villes. Sert aux affinités (« EPFL, comme toi »,
-- « de ton groupe EEIF ») ; jamais déduit, jamais rempli par un modèle. `profil` = repris
-- en un clic de son profil candidat (Réglages), `saisie` = tapé ici.
--
--   reseau.self_tie   une ligne = une organisation, OU un groupe, OU une ville.
--
-- Pourquoi pas le profil candidat : celui du propriétaire vit sur son Mac (jamais lu par
-- Vercel), et une appartenance n'existe que si la personne la pose elle-même.
--
-- Suppose : Réseau (013, 021, 024). ADDITIVE : une table nouvelle. Rejouable.
-- Sans elle, l'app tourne : la page Chemins n'affiche pas « ton parcours » (aucune affinité).
-- Retour arrière : supabase/rollback/146_reseau_self_tie_down.sql.
-- =============================================================================

create table if not exists reseau.self_tie (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  organization_id uuid references reseau.organization (id) on delete cascade,
  relation        text,
  group_id        uuid references reseau.person_group (id) on delete cascade,
  city            text,
  city_key        text,
  source_kind     text not null default 'saisie',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  constraint self_tie_one_thing check (num_nonnulls(organization_id, group_id, city) = 1),
  constraint self_tie_relation_check check (
    (organization_id is null and relation is null)
    or (organization_id is not null and relation is not null and relation in ('current', 'past', 'intern'))
  ),
  constraint self_tie_city_check check (city is null or (btrim(city) <> '' and char_length(city) <= 80)),
  constraint self_tie_source_check check (source_kind in ('saisie', 'profil'))
);

comment on table reseau.self_tie is
  'Ton parcours (146) : tes organisations, tes groupes, tes villes — posés par toi seul. Sert aux affinités des Chemins.';

create unique index if not exists self_tie_org_idx   on reseau.self_tie (owner_id, organization_id) where organization_id is not null;
create unique index if not exists self_tie_group_idx on reseau.self_tie (owner_id, group_id) where group_id is not null;
create unique index if not exists self_tie_city_idx  on reseau.self_tie (owner_id, city_key) where city is not null;
create index if not exists self_tie_group_fk_idx on reseau.self_tie (group_id) where group_id is not null;
create index if not exists self_tie_org_fk_idx   on reseau.self_tie (organization_id) where organization_id is not null;

-- L'organisation et le groupe sont ceux du compte ; la clé de la ville est posée par la base.
create or replace function reseau.self_tie_guard() returns trigger
language plpgsql
set search_path = pg_catalog, reseau, extensions
as $$
begin
  if new.organization_id is not null
     and not exists (select 1 from reseau.organization o where o.id = new.organization_id and o.owner_id = new.owner_id) then
    raise exception 'self_tie : organisation inconnue' using errcode = '23503';
  end if;
  if new.group_id is not null
     and not exists (select 1 from reseau.person_group g where g.id = new.group_id and g.owner_id = new.owner_id) then
    raise exception 'self_tie : groupe inconnu' using errcode = '23503';
  end if;
  new.city := nullif(btrim(regexp_replace(coalesce(new.city, ''), '\s+', ' ', 'g')), '');
  new.city_key := case when new.city is null then null else reseau.organization_match_key(new.city) end;
  if new.city is not null and new.city_key = '' then
    raise exception 'self_tie_city_check : ville vide' using errcode = '23514';
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists self_tie_guard on reseau.self_tie;
create trigger self_tie_guard before insert or update on reseau.self_tie
  for each row execute function reseau.self_tie_guard();

alter table reseau.self_tie enable row level security;
drop policy if exists self_tie_owner_all on reseau.self_tie;
create policy self_tie_owner_all on reseau.self_tie for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

revoke all on reseau.self_tie from public, anon;
grant select, insert, update, delete on reseau.self_tie to authenticated, service_role;

notify pgrst, 'reload schema';

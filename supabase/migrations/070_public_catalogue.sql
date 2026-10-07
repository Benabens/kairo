-- 070 — Catalogue public : poser `opportunity.owner_only` d'après la source.
--
-- Lancement public (docs/prompts/LAUNCH-PUBLIC.md, chantier 5 ; docs/TENANCY.md § 3).
-- Le chantier 1 a créé la colonne `owner_only` (030) et la politique de lecture qui
-- l'applique (033) : c'est l'unique endroit où se décide la visibilité d'une offre.
-- Cette migration décide QUELLES offres portent le drapeau, et le tient à jour.
--
-- Les offres reprises de LinkedIn et d'Indeed (JobSpy) ne peuvent pas être
-- redistribuées à des tiers : leurs conditions d'utilisation l'interdisent. Ben les
-- garde pour son usage ; les autres comptes ne voient que les sources ouvertes.
--
-- Liste BLANCHE, pas liste noire : une source nouvelle est fermée aux autres comptes
-- tant qu'elle n'a pas été examinée puis ajoutée ici (docs/CATALOGUE-PUBLIC.md).
--   ats:*     pages carrières des employeurs (API publiques Greenhouse, Lever, Ashby…)
--   custom:*  sources maison : Devpost, MLH, confs.tech, programmes surveillés
-- Tout le reste (linkedin, indeed, glassdoor, google, jsearch:*, vide) : propriétaire seul.
--
-- Le drapeau est posé EN BASE, par un déclencheur : l'ingestion (service_role) ne peut
-- pas l'oublier, et aucun worker n'a de règle à recopier — il lit `owner_only`.
--
-- PRÉREQUIS : migration 030 (colonnes `owner_only`, `added_by`). Sans elle, échec net.
-- Sans effet pour le propriétaire, qui lit tout.

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'opportunity' and column_name = 'owner_only'
  ) then
    raise exception '070 : la colonne opportunity.owner_only manque — appliquer d''abord la migration 030';
  end if;
end $$;

create or replace function public.kairo_source_is_public(p_source text)
returns boolean
language sql
immutable
parallel safe
set search_path = ''
as $$
  select coalesce(p_source like 'ats:%' or p_source like 'custom:%', false)
$$;

revoke all on function public.kairo_source_is_public(text) from public, anon;
grant execute on function public.kairo_source_is_public(text) to authenticated, service_role;

comment on function public.kairo_source_is_public(text) is
  'Vrai si une offre de cette source peut être montrée à un compte non propriétaire (liste blanche).';

-- Offres du catalogue seulement (`added_by is null`) : une offre privée, ajoutée à la
-- main par un compte, n'est de toute façon visible que de lui.
--   source fermée      : le drapeau est TOUJOURS posé, à l'insertion comme à toute mise à
--                        jour — aucune écriture, même en service_role, ne l'ouvre
--   source ouverte     : un drapeau posé à la main reste posé
--   la source change   : le drapeau suit la nouvelle source (une offre retrouvée sur une
--                        page carrière s'ouvre ; l'inverse la referme)
create or replace function public.kairo_opportunity_owner_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.added_by is not null then
    return new;
  end if;
  if tg_op = 'UPDATE' and (new.source is distinct from old.source or old.added_by is not null) then
    new.owner_only := not public.kairo_source_is_public(new.source);
  else
    new.owner_only := new.owner_only or not public.kairo_source_is_public(new.source);
  end if;
  return new;
end $$;

revoke all on function public.kairo_opportunity_owner_only() from public, anon, authenticated;

-- Nommé pour passer APRÈS `opportunity_private` (030, ordre alphabétique), qui rattache
-- à son auteur une insertion faite par un compte.
drop trigger if exists opportunity_source_visibility on public.opportunity;
create trigger opportunity_source_visibility
  before insert or update on public.opportunity
  for each row execute function public.kairo_opportunity_owner_only();

-- Rattrapage du catalogue existant (≈ 17 300 lignes fermées sur 21 400 le 06/10/2026).
-- Ne touche que les lignes dont le drapeau change : rejouable sans effet.
update public.opportunity
   set owner_only = not public.kairo_source_is_public(source)
 where added_by is null
   and owner_only is distinct from (not public.kairo_source_is_public(source));

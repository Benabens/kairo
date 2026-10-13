-- =============================================================================
-- 106 — Source réservée au propriétaire : un drapeau par source du registre
--
-- Suite des sources directes (docs/SOURCES.md, docs/CATALOGUE-PUBLIC.md). Certaines pages
-- carrières interdisent la reprise de leur contenu sans autorisation (Société Générale,
-- G-Research, D. E. Shaw : conditions lues le 13/10/2026). Elles peuvent être lues pour le
-- propriétaire seul, comme les reprises LinkedIn / Indeed, mais jamais montrées aux autres
-- comptes. Leur source reste `ats:<fournisseur>:<board>` (c'est une page carrière : même
-- empreinte, même clé d'annonce, même dédoublonnage) ; c'est le REGISTRE qui la dit réservée.
--
--   source_registry.owner_only      le drapeau, posé par la synchronisation du fichier
--                                   (`owner_only: true` dans scraper/registry.yaml)
--   kairo_source_is_public(source)  la liste blanche de la 070, MOINS les sources réservées
--   déclencheurs sur le registre    réserver une source ferme aussitôt les offres qu'elle a
--                                   déjà ; la rouvrir les rouvre SANS ce qui a été lu pendant
--                                   la réserve ; une ligne réservée ne se renomme pas et ne se
--                                   supprime pas (il faut d'abord la rouvrir)
--
-- Le drapeau des offres reste posé EN BASE par le déclencheur de la 070 / 072, qui interroge
-- `kairo_source_is_public` : une offre d'une source réservée est fermée à l'insertion comme à
-- toute mise à jour, aucune écriture, même en service_role, ne l'ouvre.
--
-- Une source réservée ne paraît pas non plus dans le registre lu par les autres comptes
-- (« Entreprises suivies »).
--
-- PRÉREQUIS : 070 (liste blanche), 072, 091, 095 (registre). Aucune colonne, table ni droit
-- n'est retiré, mais ce n'est pas un simple ajout : elle REMPLACE `kairo_source_is_public`
-- (070 : `immutable`, droits de l'appelant → `stable`, `security definer` ; aucun index,
-- colonne calculée, vue ni politique ne s'en sert, seulement les déclencheurs de 072 et 091) et
-- resserre la politique de lecture du registre (095). Sans ligne réservée au registre (c'est
-- l'état à l'application : aucune), rien ne change pour personne.
-- Retour arrière : supabase/rollback/106_reserved_sources_down.sql — à jouer AVANT celui de
-- la 095 (la règle lit le registre).
-- =============================================================================

do $$
begin
  if to_regclass('public.source_registry') is null then
    raise exception '106 : la table source_registry manque — appliquer d''abord la migration 095';
  end if;
  if to_regprocedure('public.kairo_source_is_public(text)') is null then
    raise exception '106 : appliquer d''abord la migration 070 (kairo_source_is_public)';
  end if;
end $$;

alter table public.source_registry
  add column if not exists owner_only boolean not null default false;

comment on column public.source_registry.owner_only is
  'Source réservée au propriétaire : ses offres ne sont jamais montrées à un autre compte (106).';

-- Les comptes ne lisent le registre que colonne par colonne (095) : `owner_only` n'est pas
-- dans leur liste, et la politique leur cache la ligne entière. Une seule instruction : la
-- politique n'est jamais absente.
alter policy source_registry_read on public.source_registry
  using (not owner_only or (select public.kairo_is_owner()));

-- -----------------------------------------------------------------------------
-- La liste blanche, moins les sources réservées
-- -----------------------------------------------------------------------------
-- `stable` (elle lit le registre) et `security definer` : la réponse ne dépend pas de qui
-- la demande — un compte ne voit pas la ligne réservée du registre, la règle si. Un compte
-- connecté peut donc apprendre qu'une source dont il devine la clé est réservée ; rien d'autre.
create or replace function public.kairo_source_is_public(p_source text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_source like 'ats:%' or p_source like 'custom:%', false)
     and not exists (
       select 1
       from public.source_registry r
       where r.owner_only
         and p_source = 'ats:' || r.provider || ':' || r.slug
     )
$$;

revoke all on function public.kairo_source_is_public(text) from public, anon;
grant execute on function public.kairo_source_is_public(text) to authenticated, service_role;

comment on function public.kairo_source_is_public(text) is
  'Vrai si une offre de cette source peut être montrée à un compte non propriétaire (liste blanche, moins les sources réservées du registre).';

-- -----------------------------------------------------------------------------
-- Réserver une source ferme ses offres ; la rouvrir est un acte explicite
-- -----------------------------------------------------------------------------
-- Seul un VRAI changement du drapeau agit : la synchronisation du registre réécrit ses
-- lignes sans que rien ne change — une offre d'une source ouverte fermée à la main (070)
-- doit le rester.
create or replace function public.kairo_registry_visibility()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_source       text := 'ats:' || new.provider || ':' || new.slug;
  v_was_reserved boolean := tg_op = 'UPDATE' and old.owner_only;
begin
  if new.owner_only and not v_was_reserved then
    update public.opportunity o
       set owner_only = true
     where o.added_by is null and o.source = v_source and not o.owner_only;
  elsif v_was_reserved and not new.owner_only then
    -- La source redevient une page carrière ouverte. Ce qui a été lu pendant la réserve ne
    -- suit pas : le déclencheur de la 072 retire texte et exigences de l'offre qui s'ouvre,
    -- les faits dérivés (et leurs citations) sont retirés ici. Tout revient au scan suivant.
    update public.opportunity o
       set owner_only = false, signals = null
     where o.added_by is null and o.source = v_source and o.owner_only;
  end if;
  return null;
end $$;

revoke all on function public.kairo_registry_visibility() from public, anon, authenticated;

drop trigger if exists source_registry_visibility on public.source_registry;
create trigger source_registry_visibility
  after insert or update of owner_only on public.source_registry
  for each row execute function public.kairo_registry_visibility();

-- La réserve tient à la clé de la source. Renommer ou supprimer la ligne d'une source
-- réservée ferait disparaître la réserve sans rien dire : ses offres, toujours `ats:*`,
-- s'ouvriraient à la première écriture. Il faut d'abord la rouvrir, explicitement.
create or replace function public.kairo_registry_keep_reserved()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.owner_only and (
       tg_op = 'DELETE'
       or new.provider is distinct from old.provider
       or new.slug is distinct from old.slug
     ) then
    raise exception '106 : % est réservée au propriétaire — la rouvrir (owner_only = false) avant de la renommer ou de la supprimer du registre',
      'ats:' || old.provider || ':' || old.slug;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

revoke all on function public.kairo_registry_keep_reserved() from public, anon, authenticated;

drop trigger if exists source_registry_keep_reserved on public.source_registry;
create trigger source_registry_keep_reserved
  before delete or update of provider, slug on public.source_registry
  for each row execute function public.kairo_registry_keep_reserved();

notify pgrst, 'reload schema';

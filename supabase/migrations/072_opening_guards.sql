-- =============================================================================
-- 072 — Garde-fous d'ouverture des inscriptions (audit du 09/10/2026)
--
-- Quatre trous relevés par l'audit d'ouverture (docs/OPENING-CHECKLIST.md), tous sans effet
-- tant que Ben est le seul compte, tous réels dès qu'un tiers s'inscrit :
--
--   1. Catalogue : une offre qui passe d'une source fermée (LinkedIn, Indeed…) à une source
--      ouverte devient visible de tous. Le scraper retire alors sa description — mais pas
--      ses `requirements`, dont les `quote` sont des phrases recopiées mot pour mot de
--      l'annonce fermée. La base les retire elle-même à l'ouverture : aucun script ne peut
--      l'oublier.
--   2. Coût de l'IA : le profil d'un compte et ses offres privées entrent dans les prompts
--      que Kairo paie. Rien ne bornait leur taille ni leur nombre côté base (le formulaire
--      borne, mais un compte écrit aussi sans lui). Bornes = celles du formulaire.
--   3. Copilote (080 → 087) : ses tables et fonctions sont écrites pour un compte
--      quelconque, alors qu'il reste réservé au propriétaire jusqu'au jalon S4. Un verrou
--      à l'insertion, levé au jalon S4 par le fichier de retour arrière.
--   4. Hygiène : `search_path` figé sur deux fonctions, droits superflus retirés.
--
-- ADDITIVE pour le code en service (app, scraper, workers du Mac, copilote de Ben) : rien de
-- ce que fait le propriétaire n'est refusé. Rejouable. Les sections 3 et 4 ne touchent un
-- objet que s'il existe (les migrations 080 → 087 sont en prod mais pas encore sur main).
-- UNE écriture de données : section 1, les exigences des offres ouvertes sont vidées
-- (15 lignes en prod le 09/10/2026) — donnée dérivée, la passe `requirements.py` du
-- propriétaire les recalcule.
--
-- Retour arrière : supabase/rollback/072_opening_guards_down.sql.
-- =============================================================================

do $$
begin
  if to_regprocedure('public.kairo_opportunity_owner_only()') is null then
    raise exception '072 : appliquer d''abord la migration 070 (catalogue public)';
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 1. Catalogue : ce qui a été tiré d'une source fermée ne suit pas l'offre qui s'ouvre
-- -----------------------------------------------------------------------------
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
  -- L'offre S'OUVRE (fermée → visible de tous) : le texte venu de la source fermée reste
  -- derrière. Les exigences (citations mot pour mot) repartent de zéro ; la description
  -- aussi, sauf si cette même écriture en apporte une nouvelle (celle de la source ouverte).
  if tg_op = 'UPDATE' and old.owner_only and not new.owner_only and old.added_by is null then
    new.requirements := null;
    new.requirements_checked_at := null;
    if new.description is not distinct from old.description then
      new.description := null;
    end if;
  end if;
  return new;
end $$;

revoke all on function public.kairo_opportunity_owner_only() from public, anon, authenticated;

-- Rattrapage : on ne sait plus dire, pour une offre déjà ouverte, si ses exigences ont été
-- lues quand elle était fermée. Elles sont donc toutes remises à zéro, une fois.
update public.opportunity
   set requirements = null, requirements_checked_at = null
 where added_by is null and not owner_only
   and (requirements is not null or requirements_checked_at is not null);

-- -----------------------------------------------------------------------------
-- 2. Ce qu'un compte fait entrer dans un prompt payé par Kairo est borné
-- -----------------------------------------------------------------------------
-- Profil de recherche : les bornes du formulaire d'accueil (app/src/lib/onboarding.ts).
-- Le propriétaire en est exempté : son profil vient de ses fichiers, dépasse ces bornes
-- depuis toujours, et sa notation passe par son abonnement (jamais facturée à l'appel).
create or replace function public.kairo_profile_bounds()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.user_id is not distinct from public.kairo_owner_id() then
    return new;
  end if;
  if char_length(coalesce(new.headline, '')) > 600 then
    raise exception using errcode = '23514',
      message = 'Ta recherche est trop longue : 600 caractères au plus.';
  end if;
  if coalesce(cardinality(new.keywords), 0) > 40
     or coalesce(cardinality(new.exclude_keywords), 0) > 40
     or coalesce(cardinality(new.locations), 0) > 40 then
    raise exception using errcode = '23514',
      message = 'Trop d''étiquettes : 40 au plus par liste (mots-clés, exclusions, lieux).';
  end if;
  if exists (
       select 1
         from unnest(coalesce(new.keywords, '{}') || coalesce(new.exclude_keywords, '{}')
                     || coalesce(new.locations, '{}')) as t(tag)
        where char_length(t.tag) > 60) then
    raise exception using errcode = '23514',
      message = 'Étiquette trop longue : 60 caractères au plus.';
  end if;
  return new;
end $$;

revoke all on function public.kairo_profile_bounds() from public, anon, authenticated;

drop trigger if exists profile_bounds on public.profile;
create trigger profile_bounds
  before insert or update on public.profile
  for each row execute function public.kairo_profile_bounds();

-- Offres privées (« Ajouter » du kanban) : taille des champs, et nombre par compte. Sans
-- plafond, un compte en insère des centaines de milliers par l'API ; le worker de notation,
-- partagé, les chargerait toutes à chaque passe et ne servirait plus personne.
create or replace function public.kairo_private_offer_cap()
returns integer
language sql
immutable
set search_path = ''
as $$ select 500 $$;

revoke all on function public.kairo_private_offer_cap() from public, anon;
grant execute on function public.kairo_private_offer_cap() to authenticated, service_role;

create or replace function public.kairo_private_offer_bounds()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.added_by is null then
    return new;  -- catalogue : écrit par l'ingestion, jamais par un compte
  end if;
  if char_length(new.title) > 300
     or char_length(coalesce(new.company, '')) > 200
     or char_length(coalesce(new.location, '')) > 200
     or char_length(coalesce(new.url, '')) > 2000
     or char_length(coalesce(new.description, '')) > 20000 then
    raise exception using errcode = '23514',
      message = 'Offre trop longue : titre 300, société et lieu 200, lien 2 000, description 20 000 caractères au plus.';
  end if;
  if tg_op = 'INSERT' then
    -- Un verrou par compte : deux insertions simultanées ne passent pas toutes deux sous le plafond.
    perform pg_advisory_xact_lock(hashtextextended(new.added_by::text, 72));
    if (select count(*) from public.opportunity o where o.added_by = new.added_by)
       >= public.kairo_private_offer_cap() then
      raise exception using errcode = 'P0001',
        message = 'Tu as atteint la limite d''offres ajoutées à la main. Supprime-en pour en ajouter.';
    end if;
  end if;
  return new;
end $$;

revoke all on function public.kairo_private_offer_bounds() from public, anon, authenticated;

-- Nommé pour passer APRÈS `opportunity_private` (030), qui pose `added_by`.
drop trigger if exists opportunity_private_bounds on public.opportunity;
create trigger opportunity_private_bounds
  before insert or update on public.opportunity
  for each row execute function public.kairo_private_offer_bounds();

-- -----------------------------------------------------------------------------
-- 3. Copilote : réservé au propriétaire jusqu'au jalon S4
-- -----------------------------------------------------------------------------
-- Un seul verrou, posé sur chaque table où un compte écrit (directement ou par une fonction
-- `security definer` : le trigger voit le compte de la session dans les deux cas). Une
-- écriture sans session (worker en service_role) passe. Lever le verrou au jalon S4 :
-- supprimer ces triggers (fichier de retour arrière, section 3).
create or replace function public.kairo_copilot_owner_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.uid()) is not null and not (select public.kairo_is_owner()) then
    raise exception using errcode = '42501',
      message = 'Le copilote n''est pas encore ouvert à ce compte.';
  end if;
  return new;
end $$;

revoke all on function public.kairo_copilot_owner_only() from public, anon, authenticated;

do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'copilot_run', 'copilot_batch', 'copilot_task', 'copilot_pairing',
    'copilot_field_outcome', 'attestation_choice', 'attestation_wording'
  ] loop
    if to_regclass('public.' || v_table) is null then
      continue;  -- 080 → 087 pas encore appliquées sur cette base
    end if;
    execute format('drop trigger if exists %I on public.%I', v_table || '_owner_only', v_table);
    execute format(
      'create trigger %I before insert on public.%I '
      'for each row execute function public.kairo_copilot_owner_only()',
      v_table || '_owner_only', v_table);
    -- Droits par défaut de Supabase sur une table neuve : rien de tout cela ne sert à un compte.
    execute format('revoke truncate, references, trigger on public.%I from anon, authenticated', v_table);
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- 4. Hygiène
-- -----------------------------------------------------------------------------
alter function public.touch_updated_at() set search_path = '';

do $$
begin
  if to_regprocedure('public.apply_job_daily_cap()') is not null then
    alter function public.apply_job_daily_cap() set search_path = '';
  end if;
  if to_regprocedure('public.copilot_task_daily_cap()') is not null then
    alter function public.copilot_task_daily_cap() set search_path = '';
    revoke all on function public.copilot_task_daily_cap() from public, anon;
    grant execute on function public.copilot_task_daily_cap() to authenticated, service_role;
  end if;
end $$;

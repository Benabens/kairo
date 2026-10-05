-- =============================================================================
-- 035 — Plusieurs comptes, étape C1 : fin de la transition (06/10/2026).
--       Contrat : docs/TENANCY.md § 8.
--
-- NON ADDITIVE. À appliquer SEULEMENT quand tout le code qui tourne est celui du
-- chantier « plusieurs comptes » : app en prod (vérifier le commit déployé), scraper
-- de la CI, et checkout du Mac (LaunchAgents kairo-nightly et kairo-llm-worker).
-- Un code d'avant écrirait sa note dans `opportunity` : elle ne serait plus recopiée.
-- À appliquer AVANT d'ouvrir les inscriptions : tant qu'elle n'est pas passée, deux
-- comptes ne peuvent pas suivre la même offre.
--
--   miroir opportunity → opportunity_user   retiré ;
--   ligne sans compte → Ben                  retiré : une écriture sans user_id échoue ;
--   service_role sans en-tête → Ben          retiré : pas d'en-tête, pas de compte ;
--   application                              une par (compte, offre), plus une par offre ;
--   opportunity.url                          unique dans le catalogue seulement.
--
-- Ré-exécutable. Retour arrière : supabase/rollback/035_tenancy_cleanup_down.sql.
-- =============================================================================

drop trigger if exists opportunity_mirror_legacy_personal on public.opportunity;
drop function if exists public.kairo_mirror_legacy_personal();

drop trigger if exists application_fill_user on public.application;
drop trigger if exists profile_fill_user on public.profile;
drop function if exists public.kairo_fill_user_id();

create or replace function public.kairo_uid()
returns uuid
language sql
stable
set search_path = ''
as $$
  select coalesce(
    auth.uid(),
    case when (auth.jwt() ->> 'role') = 'service_role' then
      nullif(nullif(current_setting('request.headers', true), '')::json ->> 'x-kairo-user', '')::uuid
    end)
$$;

-- Une candidature par (compte, offre) : l'index unique existe depuis la 030.
alter table public.application drop constraint if exists application_opportunity_id_key;

-- L'URL n'est unique que dans le catalogue : deux comptes peuvent ajouter la même
-- annonce à la main, et l'ingestion ne bute plus sur l'offre privée d'un compte.
create unique index if not exists opportunity_catalog_url_key on public.opportunity (url) where added_by is null;
alter table public.opportunity drop constraint if exists opportunity_url_key;

notify pgrst, 'reload schema';

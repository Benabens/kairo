-- Retour arrière de la 095 : registre des sources, entreprises suivies, demandes d'ajout.
-- Le collecteur retombe sur scraper/registry.yaml (il ne dépend pas de la table).
-- PERD : les sources ajoutées par les comptes, leurs suivis et leurs demandes.
drop trigger if exists source_request_cap on public.source_request;
drop function if exists public.kairo_source_request_cap();
drop table if exists public.source_request;
drop table if exists public.company_follow;
drop table if exists public.source_registry;
notify pgrst, 'reload schema';

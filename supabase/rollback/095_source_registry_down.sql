-- Retour arrière de la 095 : registre des sources, entreprises suivies, demandes d'ajout.
-- Le collecteur retombe sur scraper/registry.yaml (il ne dépend pas de la table).
-- PERD : les sources ajoutées par les comptes, leurs suivis et leurs demandes.
-- La 106 fait lire le registre par `kairo_source_is_public`, donc par chaque écriture du
-- catalogue : jouer d'abord son retour arrière, sinon l'ingestion s'arrête.
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'source_registry' and column_name = 'owner_only'
  ) then
    raise exception '095 (retour arrière) : jouer d''abord supabase/rollback/106_reserved_sources_down.sql';
  end if;
end $$;
drop trigger if exists source_request_cap on public.source_request;
drop function if exists public.kairo_source_request_cap();
drop table if exists public.source_request;
drop table if exists public.company_follow;
drop table if exists public.source_registry;
notify pgrst, 'reload schema';

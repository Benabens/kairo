-- =============================================================================
-- RETOUR ARRIÈRE de la migration 024 (à n'exécuter qu'en cas de problème après
-- application, avec psql depuis ce dossier : psql "$DB_URL" -f 024_reseau_schema_down.sql).
--
-- Remet le schéma et les RPC sous leur ancien nom en rejouant les migrations
-- historiques (toutes idempotentes : create or replace / if not exists / drop +
-- create des politiques) puis supprime les RPC reseau_*. Aucune donnée touchée.
-- Côté app : repromouvoir le déploiement Vercel précédent (vercel rollback), et
-- remettre `db_schema` sur l'ancien nom.
-- Répété sur base neuve : scraper/tests/test_migration_024_db.py (test de retour arrière).
-- =============================================================================
\set ON_ERROR_STOP on
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'reseau')
     and not exists (select 1 from pg_namespace where nspname = 'trame') then
    execute 'alter schema reseau rename to trame';
  end if;
end
$$;
\ir ../migrations/013_trame_schema.sql
\ir ../migrations/020_trame_perf_indexes.sql
\ir ../migrations/021_trame_groups.sql
\ir ../migrations/023_reseau_relations.sql
drop function if exists public.reseau_contacts_for_opportunity(uuid);
drop function if exists public.reseau_contacts_for_opportunity_v2(uuid);
drop function if exists public.reseau_organizations();
drop function if exists public.reseau_link_company(text, uuid);
drop function if exists public.reseau_unlink_company(text);
drop function if exists public.reseau_network_opportunities();

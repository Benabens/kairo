-- RETOUR ARRIÈRE de la migration 027 : retire la copie du dossier précédent.
-- ⚠ Détruit les copies existantes (le planificateur retombe sur apply/backups/).
--   psql "$DB_URL" -f 027_dossier_previous_down.sql
\set ON_ERROR_STOP on
alter table public.application drop column if exists dossier_previous;

-- RETOUR ARRIÈRE de la migration 051 : retire la file des travaux Candidater du cloud.
-- ⚠ Détruit l'historique des essais et des envois du cloud (pas les candidatures).
--   psql "$DB_URL" -f 051_apply_job_down.sql
\set ON_ERROR_STOP on
drop function if exists public.apply_job_heartbeat(uuid, text);
drop function if exists public.apply_job_claim(text, interval);
drop function if exists public.apply_job_cancel(uuid);
drop table if exists public.apply_job;
drop function if exists public.apply_job_guard();
drop function if exists public.apply_job_daily_cap();

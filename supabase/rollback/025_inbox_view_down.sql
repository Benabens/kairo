-- =============================================================================
-- RETOUR ARRIÈRE de la migration 025 (vue de l'Inbox calculée en base).
-- Deux fonctions de lecture seulement : les retirer ne touche aucune donnée.
-- L'app ne casse pas : sans ces RPC, `lib/data.ts` retombe sur le calcul côté
-- serveur à partir des lignes lues par requêtes ordinaires (plus lent, même écran).
--   psql "$DB_URL" -f 025_inbox_view_down.sql
-- =============================================================================
\set ON_ERROR_STOP on
drop function if exists public.inbox_view(text, date, timestamptz, text, text, text[], text[], text[], text, boolean, uuid[], text[], integer, integer);
drop function if exists public.inbox_counts(timestamptz);
notify pgrst, 'reload schema';

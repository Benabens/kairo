-- Retour arrière de la 110 : rejouer supabase/migrations/097_reconcile_private_offers.sql
-- (elle recrée la fonction d'avant). La colonne `opportunity_merge_log.private_reading` est
-- GARDÉE : c'est la seule copie des notes des offres privées retirées.
-- Pour la supprimer aussi, après l'avoir exportée :
--   alter table public.opportunity_merge_log drop column private_reading;
-- Puis, la fonction de la 097 rétablie :
--   drop function if exists public.kairo_reading_is_noted(int, text, int, text, text);
select 'rejouer 097_reconcile_private_offers.sql, puis retirer kairo_reading_is_noted' as retour_arriere;

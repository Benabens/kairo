-- Retour arrière de la 089 : le copilote redevient réservé au propriétaire.
-- À exécuter par Cowork, jamais par une session. Sans perte pour le propriétaire.
--
-- 1. Reposer le verrou : rejouer la section 3 de supabase/migrations/072_opening_guards.sql
--    (fonction `kairo_copilot_owner_only()` + un trigger par table). Les remplissages déjà
--    ouverts par d'autres comptes restent lisibles par eux, mais plus rien ne s'y ajoute.
-- 2. Le registre du quota : le garder (il ne gêne rien) ou le supprimer ci-dessous — les
--    compteurs du mois repartent alors de zéro à la prochaine ouverture.
drop table if exists public.copilot_dossier;
-- 3. La règle de cadence et l'index : sans effet une fois le verrou reposé ; à retirer si l'on veut.
delete from public.rate_limit_rule where scope = 'copilot_batch';
drop index if exists public.copilot_run_live_idx;

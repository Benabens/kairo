-- Retour arrière de la migration 091 (faits du catalogue, doublons). Rejouable.
--
-- Rien n'est perdu : `signals`, `cluster_key` et `duplicate_of` sont des données dérivées
-- du texte des annonces, recalculées par `rerank.py`. Aucune offre n'avait été supprimée.
-- À exécuter APRÈS le retour arrière de la 092 (la vue my_opportunity lit ces colonnes).

drop function if exists public.kairo_catalogue_facts_set(jsonb);

drop trigger if exists opportunity_facts_reset on public.opportunity;
drop function if exists public.kairo_opportunity_facts_reset();

drop index if exists public.opportunity_facts_todo_idx;
drop index if exists public.opportunity_duplicate_of_idx;
drop index if exists public.opportunity_cluster_key_idx;

alter table public.opportunity drop column if exists duplicate_of;
alter table public.opportunity drop column if exists cluster_key;
alter table public.opportunity drop column if exists signals;

notify pgrst, 'reload schema';

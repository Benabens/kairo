-- Retour arrière de la 097 : la fonction de réconciliation. Le journal des offres reliées
-- (`opportunity_merge_log`) est GARDÉ : c'est la seule copie des offres privées retirées.
-- Pour le supprimer aussi, après l'avoir exporté : drop table public.opportunity_merge_log;
drop function if exists public.kairo_reconcile_private_offers(uuid, boolean);
notify pgrst, 'reload schema';

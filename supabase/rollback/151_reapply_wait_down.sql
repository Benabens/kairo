-- Retour arrière de la 151 : le délai de recandidature des annonces. Le code marche sans ces
-- colonnes (aucun délai connu : l'historique n'en dit rien, le copilote ne demande rien).
drop trigger if exists opportunity_reapply_guard on public.opportunity;
drop function if exists public.opportunity_reapply_guard();
alter table public.opportunity drop constraint if exists opportunity_reapply_check;
alter table public.opportunity drop column if exists reapply_quote;
alter table public.opportunity drop column if exists reapply_wait;
notify pgrst, 'reload schema';

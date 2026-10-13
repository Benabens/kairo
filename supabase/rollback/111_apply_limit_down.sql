-- Retour arrière de la 111 : le plafond de candidatures des annonces. Le code marche sans ces
-- colonnes (aucun plafond connu : la file n'en dit rien, le serveur ne refuse rien).
drop trigger if exists opportunity_apply_limit_guard on public.opportunity;
drop function if exists public.opportunity_apply_limit_guard();
drop index if exists public.opportunity_apply_limit_idx;
alter table public.opportunity drop constraint if exists opportunity_apply_limit_check;
alter table public.opportunity drop column if exists apply_limit_quote;
alter table public.opportunity drop column if exists apply_limit;
notify pgrst, 'reload schema';

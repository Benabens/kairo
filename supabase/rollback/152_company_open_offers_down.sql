-- Retour arrière de la 152 : la liste « Repostuler » d'Aujourd'hui ne s'affiche plus.
drop function if exists public.company_open_offers(text[], text, date, int, int);
drop index if exists public.opportunity_company_key_idx;
drop function if exists public.company_key(text);
notify pgrst, 'reload schema';

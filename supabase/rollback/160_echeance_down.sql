-- Retour arrière de la 160 (échéances). Les échéances écrites dans Kairo, lues dans un bilan
-- ou dans un e-mail sont perdues ; l'app retombe sur l'agenda d'avant (étapes datées de la
-- timeline) et la page Échéances dit qu'elle n'est pas disponible. La timeline n'est pas touchée.
drop trigger if exists echeance_cap on public.echeance;
drop trigger if exists echeance_application_owner on public.echeance;
drop table if exists public.echeance;
drop function if exists public.echeance_cap();
drop function if exists public.echeance_application_owner();
notify pgrst, 'reload schema';

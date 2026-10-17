-- Retour arrière de la 121 (un remplissage se ferme avec sa candidature). Les remplissages déjà
-- fermés par elle restent fermés (« abandoned ») ; seuls les suivants ne se ferment plus seuls :
-- « À reprendre » peut de nouveau lister une candidature posée envoyée à la main.
drop trigger if exists copilot_run_close_with_application on public.application;
drop function if exists public.copilot_run_close_with_application();

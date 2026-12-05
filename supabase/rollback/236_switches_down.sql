-- Retour arrière de la 236 (interrupteurs). Les lecteurs (app, scraper, worker, MCP) tolèrent
-- l'absence de la fonction : tout est considéré allumé. `kairo_config.signup_open` n'est pas touché.
drop function if exists public.kairo_switch_set(text, boolean, text);
drop function if exists public.kairo_switch_details();
drop function if exists public.kairo_switches();
drop table if exists public.kairo_switch;

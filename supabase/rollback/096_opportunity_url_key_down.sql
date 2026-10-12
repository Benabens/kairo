-- Retour arrière de la 096 : clé d'annonce. À jouer APRÈS celui de la 097, et seulement
-- quand le code qui appelle `kairo_find_offer_by_url` (ajout à la main) n'est plus en service.
drop function if exists public.kairo_find_offer_by_url(text);
drop index if exists public.opportunity_url_key_idx;
alter table public.opportunity drop column if exists url_key;
drop function if exists public.kairo_url_key(text);
notify pgrst, 'reload schema';

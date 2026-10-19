-- Retour arrière de la 147 (le carnet). Perdu : tout le carnet importé (LinkedIn, Google,
-- vCard) et les décisions « Ignorer » ; les Chemins se calculent sans carnet.
drop function if exists public.reseau_carnet_at(text[]);
drop function if exists public.reseau_carnet_summary();
drop function if exists public.reseau_carnet_import(text, uuid, jsonb);
drop table if exists reseau.carnet_entry;
drop function if exists reseau.carnet_entry_normalize();
drop function if exists reseau.carnet_entry_key(text, text, text, text);
drop function if exists reseau.linkedin_profile_key(text);
notify pgrst, 'reload schema';

-- Retour arrière de 232 : plus de drapeau ni d'état du relevé ; quota_guard.py le dit dans son
-- journal et continue d'alerter (sans dédoublonnage par cycle), sober.py lit l'environnement seul.
drop function if exists public.kairo_sober_mode();
alter table public.kairo_config
  drop column if exists quota_guard,
  drop column if exists sober_since,
  drop column if exists sober_mode;

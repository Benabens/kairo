-- Retour arrière de la 093 : la fonction disparaît, rien d'autre n'a été touché.
-- La page d'administration dit alors « pas encore disponible » (elle ne casse pas).
drop function if exists public.apply_platform_stats(int);

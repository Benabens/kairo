-- Retour arrière de la 031 : retire la vue, le miroir et la table des lectures personnelles.
-- PERTE : les lectures des comptes autres que Ben (les siennes sont encore dans `opportunity`
-- tant que la 036 n'est pas passée — sinon annuler la 036 d'abord). Annuler 033 et 032 avant.
drop view if exists public.my_opportunity;
drop trigger if exists opportunity_mirror_legacy_personal on public.opportunity;
drop function if exists public.kairo_mirror_legacy_personal();
drop table if exists public.opportunity_user;
notify pgrst, 'reload schema';

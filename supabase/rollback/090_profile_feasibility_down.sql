-- Retour arrière de la migration 090 (mobilité et langues du profil). Rejouable.
--
-- PERTE : ce que les comptes ont déclaré (pays, langues) est supprimé avec les colonnes.
-- À n'exécuter qu'après le retour arrière de la 092 et du code qui les lit (le scraper
-- sélectionne ces colonnes : sans elles, `rerank.py` et les passes de notation échouent).

drop trigger if exists profile_feasibility_bounds on public.profile;
drop function if exists public.kairo_profile_feasibility_bounds();

alter table public.profile drop column if exists work_countries;
alter table public.profile drop column if exists visa_countries;
alter table public.profile drop column if exists languages;

notify pgrst, 'reload schema';

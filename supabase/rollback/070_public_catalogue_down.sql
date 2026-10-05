-- Rouvre tout le catalogue aux autres comptes : à ne jouer qu'inscriptions FERMÉES.
drop trigger if exists opportunity_source_visibility on public.opportunity;
drop function if exists public.kairo_opportunity_owner_only();
update public.opportunity set owner_only = false where owner_only;
drop function if exists public.kairo_source_is_public(text);

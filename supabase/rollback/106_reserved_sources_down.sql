-- Retour arrière de la 106 : plus de source réservée au propriétaire par le registre.
-- À jouer AVANT le retour arrière de la 095 (la règle de la 106 lit `source_registry`).
--
-- Fermé par défaut : les offres des sources qui étaient réservées GARDENT leur drapeau
-- (aucun recalcul du catalogue — il rouvrirait aussi les offres fermées à la main). Mais ces
-- sources redeviennent de simples `ats:*` : toute NOUVELLE offre y entrerait ouverte.
-- Éteindre d'abord ces sources au registre (`enabled: false`) ; pour rouvrir leurs offres,
-- le faire explicitement, source par source :
--     update public.opportunity set owner_only = false where source = 'ats:<fournisseur>:<board>';
drop trigger if exists source_registry_visibility on public.source_registry;
drop function if exists public.kairo_registry_visibility();
drop trigger if exists source_registry_keep_reserved on public.source_registry;
drop function if exists public.kairo_registry_keep_reserved();

-- La liste blanche de la 070, telle quelle.
create or replace function public.kairo_source_is_public(p_source text)
returns boolean
language sql
immutable
parallel safe
security invoker
set search_path = ''
as $$
  select coalesce(p_source like 'ats:%' or p_source like 'custom:%', false)
$$;

revoke all on function public.kairo_source_is_public(text) from public, anon;
grant execute on function public.kairo_source_is_public(text) to authenticated, service_role;

alter policy source_registry_read on public.source_registry using (true);

alter table public.source_registry drop column if exists owner_only;

notify pgrst, 'reload schema';

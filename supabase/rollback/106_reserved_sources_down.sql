-- Retour arrière de la 106 : plus de source réservée au propriétaire par le registre.
-- ATTENTION : les offres des sources qui étaient réservées redeviennent visibles de tous les
-- comptes (elles sont `ats:*`). Éteindre d'abord ces sources au registre et retirer leurs
-- offres si elles ne doivent pas s'ouvrir.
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

drop policy if exists source_registry_read on public.source_registry;
create policy source_registry_read on public.source_registry
  for select to authenticated using (true);

update public.opportunity
   set owner_only = not public.kairo_source_is_public(source)
 where added_by is null
   and owner_only is distinct from (not public.kairo_source_is_public(source));

alter table public.source_registry drop column if exists owner_only;

notify pgrst, 'reload schema';

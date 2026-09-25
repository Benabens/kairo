-- Chantier « Continuer avec Google » (26/09/2026) : défense en profondeur.
--
-- Jusqu'ici, la RLS accordait TOUT à n'importe quel rôle `authenticated`
-- (policies *_authenticated_all, qual = true) : le seul rempart contre un
-- inconnu était le trigger d'inscription `kairo_signup_allowlist` (003/005).
-- Avec un fournisseur OAuth, un compte Google inconnu tenterait de se créer
-- via Supabase directement (sans passer par l'app). Le trigger le bloque —
-- mais s'il était un jour désactivé, ce compte lirait toute la base.
--
-- Désormais la ligne de défense est DOUBLE : les policies exigent en plus que
-- l'adresse du JWT soit celle du propriétaire. Additif, non destructif : mêmes
-- policies, condition renforcée. Le scraper (service_role) contourne la RLS,
-- inchangé. Garder l'adresse alignée avec ALLOWED_EMAIL et le trigger.

create or replace function public.kairo_is_owner()
returns boolean
language sql
stable
set search_path = ''
as $$
  select lower(coalesce(auth.jwt() ->> 'email', '')) = 'abensur.benjamin@gmail.com'
$$;

revoke all on function public.kairo_is_owner() from public;
grant execute on function public.kairo_is_owner() to authenticated, anon, service_role;

do $$
declare t text;
begin
  foreach t in array array['profile','opportunity','application','activity','scrape_run'] loop
    execute format('drop policy if exists %I on public.%I', t || '_authenticated_all', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using (public.kairo_is_owner()) with check (public.kairo_is_owner())',
      t || '_authenticated_all', t);
  end loop;
end $$;

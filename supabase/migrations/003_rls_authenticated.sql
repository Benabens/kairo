-- Chantier 1 (étape 4) : l'app est désormais authentifiée (magic link Supabase).
-- On referme l'accès anon transitoire ouvert par la 002 : seul le rôle
-- `authenticated` lit et écrit (policies *_authenticated_all de la 001, déjà en
-- place). Le scraper, lui, écrit via service_role (bypass RLS) — inchangé.

do $$
declare t text;
begin
  foreach t in array array['profile','opportunity','application','activity','scrape_run'] loop
    execute format('drop policy if exists %I on %I', t || '_anon_select', t);
  end loop;
end $$;

drop policy if exists application_anon_insert on application;
drop policy if exists application_anon_update on application;
drop policy if exists application_anon_delete on application;
drop policy if exists activity_anon_insert on activity;
drop policy if exists profile_anon_update on profile;

-- Verrou d'inscription : sans lui, n'importe qui possédant la clé anon (publique
-- par nature) pourrait s'auto-inscrire via l'API auth (signInWithOtp) et obtenir
-- le rôle authenticated. Ce trigger n'autorise que l'adresse du propriétaire —
-- garder la valeur alignée avec ALLOWED_EMAIL (app/.env.local et Vercel).
create or replace function public.enforce_signup_allowlist()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if lower(new.email) <> 'abensur.benjamin@gmail.com' then
    raise exception 'inscription refusée : adresse non autorisée';
  end if;
  return new;
end
$$;

drop trigger if exists kairo_signup_allowlist on auth.users;
create trigger kairo_signup_allowlist
  before insert on auth.users
  for each row execute function public.enforce_signup_allowlist();

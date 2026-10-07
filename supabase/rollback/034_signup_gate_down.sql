-- Retour arrière de la 034 : le verrou d'inscription redevient celui de la 005 (propriétaire
-- seulement, sans drapeau). Les comptes déjà créés restent : les supprimer est une autre décision.
create or replace function public.enforce_signup_allowlist()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email is null or lower(new.email) <> 'abensur.benjamin@gmail.com' then
    raise exception 'inscription refusée : adresse non autorisée';
  end if;
  return new;
end
$$;

drop table if exists public.kairo_config;

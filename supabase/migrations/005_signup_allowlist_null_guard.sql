-- Durcissement du verrou signup (revue étape 4) : un email NULL passait la
-- comparaison (NULL <> 'x' → NULL, jamais vrai). Refus explicite désormais.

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

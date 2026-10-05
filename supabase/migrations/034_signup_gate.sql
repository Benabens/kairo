-- =============================================================================
-- 034 — Plusieurs comptes, étape A5 : l'inscription s'ouvre par un drapeau
--       (06/10/2026). Contrat : docs/TENANCY.md § 7.
--
-- Rien ne change tant que le drapeau est faux (défaut) : seul le compte de Ben peut
-- exister, comme depuis la 003. Le trigger `kairo_signup_allowlist` n'est PAS retiré :
-- il lit désormais `kairo_config.signup_open`. Ouvrir (chantier 5, feu vert de Ben) :
--     update public.kairo_config set signup_open = true;
-- puis KAIRO_SIGNUP_OPEN=1 côté app. Refermer : l'inverse — les comptes déjà créés
-- restent, plus aucun ne se crée.
-- Ré-exécutable. Retour arrière : supabase/rollback/034_signup_gate_down.sql.
-- =============================================================================

create table if not exists public.kairo_config (
  id          boolean primary key default true check (id),  -- une seule ligne
  signup_open boolean not null default false,
  updated_at  timestamptz not null default now()
);
insert into public.kairo_config default values on conflict (id) do nothing;

comment on table public.kairo_config is
  'Réglages globaux de Kairo (une ligne). service_role seulement.';
comment on column public.kairo_config.signup_open is
  'Vrai = n''importe qui peut créer un compte. Faux = le propriétaire seulement.';

alter table public.kairo_config enable row level security;
revoke all on public.kairo_config from public, anon, authenticated;

drop trigger if exists kairo_config_touch on public.kairo_config;
create trigger kairo_config_touch before update on public.kairo_config
  for each row execute function public.touch_updated_at();

create or replace function public.enforce_signup_allowlist()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email is null then
    raise exception 'inscription refusée : adresse manquante';
  end if;
  if lower(new.email) = 'abensur.benjamin@gmail.com' then
    return new;
  end if;
  if coalesce((select signup_open from public.kairo_config limit 1), false) then
    return new;
  end if;
  raise exception 'inscription refusée : les inscriptions ne sont pas ouvertes';
end
$$;
revoke all on function public.enforce_signup_allowlist() from public, anon, authenticated;

drop trigger if exists kairo_signup_allowlist on auth.users;
create trigger kairo_signup_allowlist
  before insert on auth.users
  for each row execute function public.enforce_signup_allowlist();

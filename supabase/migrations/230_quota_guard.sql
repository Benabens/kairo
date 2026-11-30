-- 230 — Garde-fou de quota Supabase : drapeau « mode sobre » + état du relevé (30/11/2026,
-- chantier egress, docs/egress.md § Garde-fou). Numéro 230 : 228 est pris par la PR #209 et 229
-- laissé aux briefs A/B du même chantier ; à renuméroter à la fusion si besoin.
--
-- Le relevé quotidien (`scraper/quota_guard.py`, étape finale de `cron.py digest`) lit l'usage du
-- projet par l'API de gestion Supabase, projette la fin du cycle (du 13 au 13) et prévient Ben à
-- 60 % puis 80 % du quota gratuit, une fois par seuil et par cycle. À 80 %, il allume
-- `sober_mode` : les workers et l'app le lisent (`scraper/sober.py`, `kairo_sober_mode()`) pour
-- espacer leurs lectures. Il l'éteint de lui-même au premier relevé d'un nouveau cycle sous 80 %.
-- `quota_guard` garde l'état du relevé (cycle, seuils déjà prévenus, dernier relevé chiffré) :
-- des nombres seulement, jamais une clé ni une adresse.
--
-- Additive (trois colonnes, une fonction). Retour arrière : supabase/rollback/230_quota_guard_down.sql.

alter table public.kairo_config
  add column if not exists sober_mode boolean not null default false,
  add column if not exists sober_since timestamptz,
  add column if not exists quota_guard jsonb not null default '{}'::jsonb;

comment on column public.kairo_config.sober_mode is
  'Vrai = mode sobre (quota Supabase à 80 % ou plus, réalisé ou projeté) : workers et app espacent leurs lectures. Posé par quota_guard.py ; forçable par KAIRO_SOBER_MODE. docs/egress.md § Garde-fou.';
comment on column public.kairo_config.sober_since is
  'Depuis quand le mode sobre est allumé (null = éteint).';
comment on column public.kairo_config.quota_guard is
  'État du relevé quotidien de l''usage Supabase (quota_guard.py) : cycle, seuils prévenus, dernier relevé. Nombres seulement.';

-- Lecture du drapeau sous n'importe quel rôle (l'app sous anon / authenticated, les workers sous
-- service_role) sans ouvrir la table : un booléen, rien d'autre.
create or replace function public.kairo_sober_mode()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select coalesce((select c.sober_mode from public.kairo_config c limit 1), false)
$$;

revoke all on function public.kairo_sober_mode() from public;
grant execute on function public.kairo_sober_mode() to anon, authenticated, service_role;

comment on function public.kairo_sober_mode() is
  'Mode sobre allumé ? (kairo_config.sober_mode). Lisible par tous les rôles ; docs/egress.md § Garde-fou.';

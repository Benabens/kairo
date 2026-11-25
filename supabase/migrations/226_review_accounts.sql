-- =============================================================================
-- 226 — Comptes de relecture des annuaires (ChatGPT d'abord, Claude « Verified » ensuite), 24/11/2026.
--   OpenAI exige des identifiants de relecteur qui marchent SANS code e-mail, SMS ni lien magique
--   (developers.openai.com/plugins, lu le 24/11). Kairo n'a pas de mot de passe : la page
--   `/login/relecture` (non liée, noindex) accepte un mot de passe, mais SEULEMENT pour un compte de
--   relecture. docs/plans/openai-apps.md, mcp/docs/annuaire-chatgpt.md.
--
--   Liste blanche = `auth.users.raw_app_meta_data.kairo_review_until` (date ISO de fin). Posée par
--   l'API Auth Admin (clé service_role : `scripts/review-account/setup.sh`), jamais modifiable par le
--   compte lui-même (app_metadata), rendue par Supabase avec la session : la page la lit sans requête
--   de plus, et ferme aussitôt la session d'un compte qui n'en porte pas (ou plus). Pas de table par
--   compte : rien à ajouter au catalogue de l'export (223). Le mot de passe est haché par Supabase Auth,
--   jamais en clair en base ni dans le dépôt.
--
--   review_account_setup(user, days)   (service_role) accès offert sans Stripe jusqu'à la fin de la
--                                      relecture, budget d'IA plafonné à 2 $/mois, aucun e-mail du jour,
--                                      écritures MCP confirmées (`mcp_preference.confirm_writes`).
--                                      Refuse un compte sans le drapeau, ou le propriétaire.
--   review_account_revoke(user)        (service_role) coupe l'accès offert (le script retire le drapeau).
--   review_login_throttle(keys)        (anon, authenticated) garde-fou de débit de la page : 10 essais
--                                      par clé (empreinte de l'IP, de l'adresse) en 15 min, 300 par heure
--                                      en tout ; ne garde que des empreintes, un jour.
--
-- Suppose : 017 (`subscription`), 016 (`llm_quota`), 030 (`kairo_owner_id`), 220 (`mcp_preference`).
-- ADDITIVE et rejouable ; l'app marche sans elle (la page de relecture répond « indisponible »).
-- Retour arrière : supabase/rollback/226_review_accounts_down.sql.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Débit de la page de relecture.
-- -----------------------------------------------------------------------------
create table if not exists public.review_login_attempt (
  id       bigint generated always as identity primary key,
  key_hash text not null check (key_hash ~ '^[0-9a-f]{64}$'),
  at       timestamptz not null default now()
);
create index if not exists review_login_attempt_key_at on public.review_login_attempt (key_hash, at desc);
create index if not exists review_login_attempt_at on public.review_login_attempt (at);

comment on table public.review_login_attempt is
  'Essais de /login/relecture (226) : empreintes SHA-256 seulement (IP, adresse), gardées un jour. Fermée à tous.';

alter table public.review_login_attempt enable row level security;
revoke all on public.review_login_attempt from public, anon, authenticated, service_role;

create or replace function public.review_login_throttle(p_keys text[])
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_keys is null or cardinality(p_keys) not between 1 and 4
     or exists (select 1 from unnest(p_keys) k where k is null or k !~ '^[0-9a-f]{64}$') then
    raise exception using errcode = '22023', message = 'Clés de débit invalides.';
  end if;
  delete from public.review_login_attempt where at < now() - interval '1 day';
  -- Plafond global d'abord : un appel direct à l'API avec des clés au hasard ne remplit pas la table.
  if (select count(*) from public.review_login_attempt where at > now() - interval '1 hour') >= 300 then
    return false;
  end if;
  if exists (
    select 1 from unnest(p_keys) k
    where (select count(*) from public.review_login_attempt a
           where a.key_hash = k and a.at > now() - interval '15 minutes') >= 10
  ) then
    return false;
  end if;
  insert into public.review_login_attempt (key_hash) select distinct k from unnest(p_keys) k;
  return true;
end;
$$;

revoke all on function public.review_login_throttle(text[]) from public;
grant execute on function public.review_login_throttle(text[]) to anon, authenticated;

comment on function public.review_login_throttle(text[]) is
  'Page /login/relecture : vrai = essai admis (et compté). 10 par clé en 15 min, 300 par heure en tout (226).';

-- -----------------------------------------------------------------------------
-- Mise en place et retrait d'un compte de relecture (Cowork, clé service_role).
-- -----------------------------------------------------------------------------
create or replace function public.review_account_setup(p_user uuid, p_days integer)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_until timestamptz;
begin
  if p_user is null or p_days is null or p_days not between 1 and 90 then
    raise exception using errcode = '22023', message = 'Paramètres de relecture invalides (1 à 90 jours).';
  end if;
  if p_user = public.kairo_owner_id() then
    raise exception using errcode = '22023', message = 'Le compte du propriétaire n''est jamais un compte de relecture.';
  end if;
  select nullif(u.raw_app_meta_data ->> 'kairo_review_until', '')::timestamptz into v_until
    from auth.users u where u.id = p_user;
  if v_until is null or v_until <= now() then
    raise exception using errcode = '22023',
      message = 'Compte sans drapeau de relecture valide (app_metadata.kairo_review_until) : poser le drapeau par l''API Admin d''abord.';
  end if;

  -- Accès offert jusqu'à la fin de la relecture, sans Stripe : aucun webhook ne touche cette ligne.
  -- Un abonnement Stripe réel n'est jamais écrasé.
  insert into public.subscription (user_id, plan, status, current_period_end)
  values (p_user, 'pro', 'active', now() + make_interval(days => p_days))
  on conflict (user_id) do update set
    plan = 'pro', status = 'active', current_period_end = excluded.current_period_end, updated_at = now()
  where public.subscription.stripe_subscription_id is null;

  -- IA : un petit plafond (le relecteur peut lancer le jury ou préparer une candidature), jamais relevé au-delà.
  insert into public.llm_quota (user_id, monthly_usd) values (p_user, 2)
  on conflict (user_id) do update set monthly_usd = least(public.llm_quota.monthly_usd, 2), updated_at = now();

  -- Le relecteur voit les aperçus : chaque écriture MCP est confirmée.
  insert into public.mcp_preference (user_id, confirm_writes) values (p_user, true)
  on conflict (user_id) do update set confirm_writes = true, updated_at = now();

  -- Aucun e-mail du jour vers une boîte de relecture.
  insert into public.profile (user_id, alert_email) values (p_user, false)
  on conflict (user_id) do update set alert_email = false;
end;
$$;

revoke all on function public.review_account_setup(uuid, integer) from public, anon, authenticated;
grant execute on function public.review_account_setup(uuid, integer) to service_role;

comment on function public.review_account_setup(uuid, integer) is
  'Cowork : accès offert sans Stripe, IA plafonnée, écritures MCP confirmées, aucun e-mail, pour un compte portant app_metadata.kairo_review_until (226).';

create or replace function public.review_account_revoke(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_user is null then
    raise exception using errcode = '22023', message = 'Compte de relecture absent.';
  end if;
  update public.subscription
     set status = 'canceled', current_period_end = now(), updated_at = now()
   where user_id = p_user and stripe_subscription_id is null;
end;
$$;

revoke all on function public.review_account_revoke(uuid) from public, anon, authenticated;
grant execute on function public.review_account_revoke(uuid) to service_role;

comment on function public.review_account_revoke(uuid) is
  'Cowork : coupe l''accès offert d''un compte de relecture (jamais un abonnement Stripe). 226.';

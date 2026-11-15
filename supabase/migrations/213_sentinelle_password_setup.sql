-- 213 — Mise en service idempotente des comptes mot de passe de la sentinelle.
-- L'API Auth Admin crée/confirme les comptes ; cette RPC fermée à service_role applique ensuite
-- l'équivalent de scripts/sentinelle/setup.sql. Additive, jamais appelée par le service sentinelle.

create or replace function public.sentinel_setup_password_accounts(
  p_secret text,
  p_libre uuid,
  p_abonne uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if p_secret is null or length(p_secret) < 32 or p_libre is null or p_abonne is null or p_libre = p_abonne then
    raise exception using errcode = '22023', message = 'Paramètres de sentinelle invalides.';
  end if;
  if not exists (select 1 from auth.users where id = p_libre)
     or not exists (select 1 from auth.users where id = p_abonne) then
    raise exception using errcode = '22023', message = 'Compte Auth de sentinelle absent.';
  end if;

  delete from public.sentinel_secret where value <> p_secret;
  insert into public.sentinel_secret (value) values (p_secret) on conflict do nothing;

  insert into public.kairo_internal_account (user_id, label)
  values (p_libre, 'sentinelle-libre'), (p_abonne, 'sentinelle-abonne')
  on conflict (user_id) do update set label = excluded.label;

  insert into public.llm_quota (user_id, monthly_usd)
  values (p_libre, 0), (p_abonne, 0)
  on conflict (user_id) do update set monthly_usd = 0, updated_at = now();

  insert into public.subscription (user_id, plan, status, current_period_end)
  values (p_abonne, 'pro', 'active', null)
  on conflict (user_id) do update set
    plan = 'pro', status = 'active', current_period_end = null, updated_at = now()
  where public.subscription.stripe_subscription_id is null;

  insert into public.profile (user_id, headline, onboarded_at, alert_email)
  values (p_abonne, 'Compte de test de la sentinelle (pas une personne)', now(), false)
  on conflict (user_id) do update set
    onboarded_at = coalesce(public.profile.onboarded_at, excluded.onboarded_at),
    alert_email = false;
end;
$$;

revoke all on function public.sentinel_setup_password_accounts(text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.sentinel_setup_password_accounts(text, uuid, uuid) to service_role;

comment on function public.sentinel_setup_password_accounts(text, uuid, uuid) is
  'Cowork uniquement : initialise/rafraîchit les deux comptes internes de la sentinelle via service_role.';

-- Conserve la résiliation programmée reçue de Stripe. Additif, non appliqué par cette PR.
alter table public.subscription
  add column if not exists cancel_at_period_end boolean not null default false,
  add column if not exists cancel_at timestamptz;

drop function if exists public.billing_apply(text,text,text,uuid,text,text,text,text,timestamptz,timestamptz,jsonb);
create or replace function public.billing_apply(
  p_secret text, p_event_id text, p_event_type text, p_user_id uuid,
  p_customer text, p_subscription text, p_plan text, p_status text,
  p_period_end timestamptz, p_trial_end timestamptz, p_limits jsonb,
  p_cancel_at_period_end boolean, p_cancel_at timestamptz
) returns boolean language plpgsql security definer set search_path = public as $$
begin
  if p_secret is null or not exists (select 1 from public.billing_secret where value = p_secret) then
    raise exception 'billing: jeton invalide';
  end if;
  insert into public.billing_event (id, type) values (p_event_id, p_event_type) on conflict (id) do nothing;
  if not found then return false; end if;
  if p_user_id is null then return true; end if;
  insert into public.subscription as s
    (user_id,stripe_customer_id,stripe_subscription_id,plan,status,current_period_end,trial_end,limits,cancel_at_period_end,cancel_at,updated_at)
  values
    (p_user_id,p_customer,p_subscription,coalesce(p_plan,'free'),coalesce(p_status,'none'),p_period_end,p_trial_end,p_limits,coalesce(p_cancel_at_period_end,false),p_cancel_at,now())
  on conflict (user_id) do update set
    stripe_customer_id=coalesce(excluded.stripe_customer_id,s.stripe_customer_id),
    stripe_subscription_id=coalesce(excluded.stripe_subscription_id,s.stripe_subscription_id),
    plan=coalesce(p_plan,s.plan), status=coalesce(p_status,s.status),
    current_period_end=coalesce(excluded.current_period_end,s.current_period_end),
    trial_end=coalesce(excluded.trial_end,s.trial_end), limits=coalesce(excluded.limits,s.limits),
    cancel_at_period_end=coalesce(p_cancel_at_period_end,s.cancel_at_period_end),
    cancel_at=case when p_cancel_at_period_end is null then s.cancel_at else p_cancel_at end,
    updated_at=now();
  return true;
end $$;
revoke all on function public.billing_apply(text,text,text,uuid,text,text,text,text,timestamptz,timestamptz,jsonb,boolean,timestamptz) from public;
grant execute on function public.billing_apply(text,text,text,uuid,text,text,text,text,timestamptz,timestamptz,jsonb,boolean,timestamptz) to anon, authenticated, service_role;

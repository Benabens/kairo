-- Retour arrière de 245 (admin v2, couche données). `admin_overview()` reprend son corps de la 241 ;
-- `billing_apply_v2` (208) n'a jamais changé : l'app y retombe seule (PGRST202). Les mouvements du
-- MRR, les instantanés et les colonnes ajoutées sont effacés avec leurs tables et colonnes ; le worker
-- et le webhook continuent sans elles (replis du code).

drop function if exists public.admin_daily_snapshot();
drop function if exists public.admin_backfill_subscription(uuid, text, jsonb);
drop function if exists public.billing_apply_v3(text, text, text, uuid, text, text, text, text, timestamptz, timestamptz, jsonb, boolean, timestamptz, jsonb);
drop function if exists kairo_private.subscription_set_amounts(uuid, jsonb);
drop function if exists kairo_private.spend_projection(numeric, numeric, timestamptz, numeric);
drop function if exists kairo_private.mrr_track(uuid, text, text, timestamptz);
drop function if exists kairo_private.admin_money(timestamptz);
drop function if exists kairo_private.admin_counted(uuid);
drop function if exists kairo_private.mrr_movement(integer, integer, boolean);
drop function if exists kairo_private.subscription_share_cents(text, integer, text, numeric, integer, timestamptz, boolean, timestamptz);

drop table if exists public.admin_daily;
drop table if exists public.subscription_mrr_event;

alter table public.llm_job drop column if exists error_kind;
alter table public.subscription
  drop column if exists amount_cents,
  drop column if exists "interval",
  drop column if exists percent_off,
  drop column if exists amount_off_cents,
  drop column if exists discount_end,
  drop column if exists gift,
  drop column if exists started_at,
  drop column if exists ended_at;

-- admin_overview() de la 241, à l'identique.
create or replace function public.admin_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  month_start timestamptz := date_trunc('month', now() at time zone 'utc') at time zone 'utc';
  out jsonb;
begin
  perform kairo_private.admin_guard();
  with accounts as (
    select u.id, u.created_at
      from auth.users u
     where u.id <> public.kairo_owner_id()
       and not exists (select 1 from public.kairo_internal_account i where i.user_id = u.id)
  )
  select jsonb_build_object(
    'accounts', (select count(*) from accounts),
    'accounts_this_month', (select count(*) from accounts a where a.created_at >= month_start),
    'onboarded', (select count(*) from accounts a join public.profile p on p.user_id = a.id
                   where p.onboarded_at is not null),
    'subscribed', (select count(*) from accounts a where public.kairo_subscribed(a.id)),
    'blocked', (select count(*) from accounts a join public.account_block b on b.user_id = a.id),
    'ai_cost_month_usd', (select coalesce(sum(l.cost_usd), 0) from public.llm_usage l
                           where l.created_at >= month_start),
    'jobs_failed_14d', (select count(*) from public.llm_job j
                         where j.status = 'failed' and coalesce(j.finished_at, j.created_at) > now() - interval '14 days'),
    'jobs_stuck', (select count(*) from public.llm_job j
                    where kairo_private.job_stuck(j.status, j.backend, j.run_after, j.started_at)),
    'month_start', month_start
  ) into out;
  return out;
end;
$$;


notify pgrst, 'reload schema';

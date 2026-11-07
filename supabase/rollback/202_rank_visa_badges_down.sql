drop function if exists public.inbox_standing(uuid[], date);
alter function public.inbox_standing_201(uuid[], date) rename to inbox_standing;

drop function if exists public.kairo_offer_platform(text, text);
alter function public.kairo_offer_platform_201(text, text) rename to kairo_offer_platform;

create or replace function public.kairo_account_required(p_platform text)
returns boolean language sql immutable set search_path = pg_catalog as $$
  select coalesce(p_platform = any (array['workday', 'oracle', 'eightfold', 'icims', 'taleo']), false)
$$;

alter table public.profile drop column if exists worldwide;

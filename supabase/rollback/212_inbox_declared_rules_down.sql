do $$ declare d text; begin
  select replace(pg_get_functiondef('public.inbox_view(text,date,timestamptz,text,text,text[],text[],text[],text,boolean,uuid[],text[],integer,integer)'::regprocedure),
    'public.inbox_standing(', 'public.inbox_standing_209(') into d; execute d;
  select replace(pg_get_functiondef('public.inbox_queue(date,integer,text,text,text,text,integer,boolean,text[])'::regprocedure),
    'public.inbox_standing(', 'public.inbox_standing_209(') into d; execute d;
end $$;
drop function public.inbox_standing(uuid[],date);
alter function public.inbox_standing_209(uuid[],date) rename to inbox_standing;
drop function public.kairo_offer_platform(text,text);
alter function public.kairo_offer_platform_209(text,text) rename to kairo_offer_platform;
drop function public.company_apply_rule_set(text,text,date,text);
drop function public.company_apply_rule_find(text);
drop function public.company_apply_rule_remove(text);
drop table public.company_apply_rule;
alter table public.opportunity drop column form_flags, drop column form_questions;
drop function public.company_apply_rule_normalize();
create or replace function public.kairo_account_required(p_platform text) returns boolean
language sql immutable set search_path = pg_catalog as $$
  select coalesce(p_platform = any (array['amazon', 'workday', 'oracle', 'eightfold', 'icims', 'taleo']), false)
$$;

drop function if exists public.billing_apply_v2(text,text,text,uuid,text,text,text,text,timestamptz,timestamptz,jsonb,boolean,timestamptz);
alter table public.subscription drop column if exists cancel_at, drop column if exists cancel_at_period_end;

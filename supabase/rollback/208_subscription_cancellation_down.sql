drop function if exists public.billing_apply(text,text,text,uuid,text,text,text,text,timestamptz,timestamptz,jsonb,boolean,timestamptz);
alter table public.subscription drop column if exists cancel_at, drop column if exists cancel_at_period_end;
-- Restaurer ensuite public.billing_apply à partir de la migration 017 avant remise en service du webhook.

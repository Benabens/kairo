-- 210 — Règles de candidature déclarées par la personne et faits du formulaire.
-- Additive ; jamais appliquée par cette branche. Retour : rollback/210_inbox_declared_rules_down.sql.

create table public.company_apply_rule (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  company text not null check (btrim(company) <> '' and char_length(company) <= 160),
  match_key text not null,
  kind text not null check (kind in ('interdit', 'limite_atteinte', 'attendre_jusqu_au')),
  until date,
  note text check (note is null or char_length(note) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, match_key),
  check ((kind = 'attendre_jusqu_au') = (until is not null))
);

create function public.company_apply_rule_normalize() returns trigger
language plpgsql set search_path = pg_catalog, public, reseau as $$
begin
  new.company := btrim(new.company);
  new.match_key := reseau.organization_match_key(new.company);
  new.updated_at := now();
  return new;
end $$;
create trigger company_apply_rule_normalize before insert or update on public.company_apply_rule
for each row execute function public.company_apply_rule_normalize();

alter table public.company_apply_rule enable row level security;
create policy company_apply_rule_own on public.company_apply_rule for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy paywall on public.company_apply_rule as restrictive for all to authenticated
  using ((select public.kairo_has_access())) with check ((select public.kairo_has_access()));
revoke all on public.company_apply_rule from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.company_apply_rule to authenticated;
grant all on public.company_apply_rule to service_role;

create function public.company_apply_rule_set(p_company text, p_kind text, p_until date, p_note text)
returns public.company_apply_rule language plpgsql security definer set search_path = '' as $$
declare v public.company_apply_rule;
begin
  perform public.kairo_paywall_guard('company_apply_rule_set');
  insert into public.company_apply_rule (user_id, company, match_key, kind, until, note)
  values ((select auth.uid()), p_company, '', p_kind, p_until, nullif(pg_catalog.btrim(p_note), ''))
  on conflict (user_id, match_key) do update set company = excluded.company, kind = excluded.kind,
    until = excluded.until, note = excluded.note
  returning * into v;
  return v;
end $$;

create function public.company_apply_rule_find(p_company text)
returns setof public.company_apply_rule language sql stable security invoker
set search_path = pg_catalog, public, reseau as $$
  with grp as materialized (select * from public.kairo_company_groups()),
  wanted as (
    select coalesce(g.group_key, k.key) gk from (select reseau.organization_match_key(p_company) key) k
    left join grp g on g.match_key = k.key
  )
  select r.* from public.company_apply_rule r
  left join grp g on g.match_key = r.match_key
  where r.user_id = (select auth.uid()) and coalesce(g.group_key, r.match_key) = (select gk from wanted)
  limit 1
$$;

create function public.company_apply_rule_remove(p_company text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_key text; v_group text; v_deleted int;
begin
  perform public.kairo_paywall_guard('company_apply_rule_remove');
  v_key := reseau.organization_match_key(p_company);
  select coalesce(g.group_key, v_key) into v_group from public.kairo_company_groups() g where g.match_key = v_key;
  v_group := coalesce(v_group, v_key);
  delete from public.company_apply_rule r
   where r.user_id = (select auth.uid())
     and coalesce((select g.group_key from public.kairo_company_groups() g where g.match_key = r.match_key), r.match_key) = v_group;
  get diagnostics v_deleted = row_count;
  return v_deleted > 0;
end $$;

alter table public.opportunity add column form_questions text[];
alter table public.opportunity add column form_flags text[] not null default '{}';
comment on column public.opportunity.form_questions is 'Libellés publics du formulaire, relevés mot pour mot ; jamais les réponses.';
comment on column public.opportunity.form_flags is 'Faits déterministes du formulaire public, ex. video_required.';
grant select (form_questions, form_flags) on public.opportunity to authenticated, service_role;
grant update (form_questions, form_flags) on public.opportunity to service_role;

alter function public.kairo_offer_platform(text,text) rename to kairo_offer_platform_209;
create function public.kairo_offer_platform(p_source text, p_url text) returns text
language sql immutable set search_path = pg_catalog, public as $$
  select coalesce(public.kairo_offer_platform_209(p_source, p_url),
    case when lower(coalesce(substring(btrim(coalesce(p_url, '')) from '^[Hh][Tt][Tt][Pp][Ss]?://(?:[^/\\?#]*@)?([^/\\:?#@]+)'), ''))
      ~ '(^|\.)jobs\.apple\.com$' then 'apple' end)
$$;

create or replace function public.kairo_account_required(p_platform text) returns boolean
language sql immutable set search_path = pg_catalog as $$
  select coalesce(p_platform = any (array['amazon', 'apple', 'workday', 'oracle', 'eightfold', 'icims', 'taleo']), false)
$$;

alter function public.inbox_standing(uuid[], date) rename to inbox_standing_209;
create function public.inbox_standing(p_ids uuid[], p_today date) returns jsonb
language sql stable security invoker set search_path = pg_catalog, public, reseau as $$
with base as materialized (select public.inbox_standing_209(p_ids, p_today) value),
grp as materialized (select * from public.kairo_company_groups()),
offers as (
  select o.id, o.form_flags, coalesce(g.group_key, reseau.organization_match_key(o.company)) gk
  from public.opportunity o left join grp g on g.match_key = reseau.organization_match_key(o.company)
  where o.id = any(p_ids)
), mine as (
  select distinct on (coalesce(g.group_key, r.match_key)) coalesce(g.group_key, r.match_key) gk, r.*
  from public.company_apply_rule r left join grp g on g.match_key = r.match_key
  where r.user_id = (select public.kairo_uid())
  order by coalesce(g.group_key, r.match_key), r.updated_at desc
)
select coalesce(jsonb_object_agg(o.id,
  coalesce(b.value -> o.id::text, '{}'::jsonb)
  || jsonb_build_object('badges', coalesce(b.value -> o.id::text -> 'badges', '{}'::jsonb)
       || jsonb_build_object('videoRequired',
            coalesce((b.value -> o.id::text -> 'badges' ->> 'videoRequired')::boolean, false)
            or 'video_required' = any(o.form_flags)))
  || case when m.id is null or (m.kind = 'attendre_jusqu_au' and m.until <= p_today) then '{}'::jsonb else
       jsonb_build_object('flag', jsonb_build_object(
         'kind', case m.kind when 'interdit' then 'forbidden' when 'limite_atteinte' then 'limit' else 'wait' end,
         'count', null, 'max', null, 'until', m.until, 'months', null,
         'quote', coalesce(m.note, case m.kind when 'interdit' then 'Entreprise interdite par toi' when 'limite_atteinte' then 'Limite atteinte selon toi' else 'Attendre selon toi' end),
         'url', null, 'source', 'person')) end
), '{}'::jsonb)
from offers o cross join base b left join mine m on m.gk = o.gk
$$;

revoke all on function public.company_apply_rule_set(text,text,date,text) from public, anon, service_role;
grant execute on function public.company_apply_rule_set(text,text,date,text) to authenticated;
revoke all on function public.company_apply_rule_find(text) from public, anon, service_role;
grant execute on function public.company_apply_rule_find(text) to authenticated;
revoke all on function public.company_apply_rule_remove(text) from public, anon, service_role;
grant execute on function public.company_apply_rule_remove(text) to authenticated;
revoke all on function public.inbox_standing(uuid[],date) from public, anon;
grant execute on function public.inbox_standing(uuid[],date) to authenticated, service_role;
revoke all on function public.kairo_offer_platform(text,text) from public, anon;
grant execute on function public.kairo_offer_platform(text,text) to authenticated, service_role;

do $$ declare d text; begin
  select replace(pg_get_functiondef('public.inbox_view(text,date,timestamptz,text,text,text[],text[],text[],text,boolean,uuid[],text[],integer,integer)'::regprocedure),
    'public.inbox_standing_209(', 'public.inbox_standing(') into d; execute d;
  select replace(pg_get_functiondef('public.inbox_queue(date,integer,text,text,text,text,integer,boolean,text[])'::regprocedure),
    'public.inbox_standing_209(', 'public.inbox_standing(') into d; execute d;
end $$;

-- 219 — Chemin structurellement court pour la pagination usuelle de l'Inbox.
--
-- Avec le regroupement par palier, l'ordre des groupes est fixe. Il est donc inutile de
-- numéroter tout le résultat une première fois, de regrouper ces numéros, puis de numéroter
-- une seconde fois. Les groupes repliés sont également invisibles : les retirer avant le tri
-- est équivalent et réduit fortement le jeu de travail (notamment weak/dropped/unscored).

-- Conserver exactement la définition 218 pour un rollback autonome, sans recopier une
-- migration historique qui ne doit plus être modifiée.
do $migration$
declare definition text;
begin
  select pg_get_functiondef(
    'public.inbox_page(text,date,timestamptz,text,text,text[],text[],text[],text,boolean,uuid[],text[],integer,integer)'::regprocedure
  ) into definition;
  definition := replace(definition, 'FUNCTION public.inbox_page(', 'FUNCTION public.inbox_page_218_rollback(');
  execute definition;
end
$migration$;
revoke all on function public.inbox_page_218_rollback(text,date,timestamptz,text,text,text[],text[],text[],text,boolean,uuid[],text[],integer,integer) from public,anon,authenticated,service_role;

-- Le chemin usuel ne lit plus au heap les dizaines de milliers de notes du compte.
-- `score` précède l'offre car les groupes repliés permettent de borner les notes visibles.
create index if not exists opportunity_user_inbox_score_cover_idx
  on public.opportunity_user (user_id, score desc nulls last, opportunity_id)
  include (score_reason);

create or replace function public.inbox_page(
  p_space text, p_today date, p_last_visit timestamptz,
  p_sort text default 'score', p_group text default 'tier',
  p_tiers text[] default array['top', 'great', 'good', 'fair', 'weak'],
  p_kinds text[] default null, p_sources text[] default null,
  p_due text default 'all', p_only_new boolean default false,
  p_only_ids uuid[] default null, p_collapsed text[] default '{}',
  p_offset integer default 0, p_limit integer default 120
)
returns jsonb
language sql stable security invoker
set search_path = pg_catalog, public
set work_mem = '16MB'
as $$
with
mine as materialized (
  select distinct coalesce(o.duplicate_of, o.id) as posting_id
  from public.application a join public.opportunity o on o.id = a.opportunity_id
  where a.user_id = (select public.kairo_uid())
),
account_rows as materialized (
  select ou.opportunity_id, ou.score, ou.score_reason
  from public.opportunity_user ou
  where ou.user_id = (select public.kairo_uid())
    and (
      p_group <> 'tier'
      or not 'tier:unscored' = any(p_collapsed)
      or (
        case when ou.score is null then 'unscored' when ou.score <= 0 then 'dropped' when ou.score >= 90 then 'top'
          when ou.score >= 80 then 'great' when ou.score >= 70 then 'good' when ou.score >= 60 then 'fair' else 'weak' end = any(p_tiers)
        and not ('tier:' || case when ou.score is null then 'unscored' when ou.score <= 0 then 'dropped' when ou.score >= 90 then 'top'
          when ou.score >= 80 then 'great' when ou.score >= 70 then 'good' when ou.score >= 60 then 'fair' else 'weak' end) = any(p_collapsed)
      )
    )
),
base as not materialized (
  select o.id, ar.score, o.scraped_at, o.company,
    case when o.kind in ('internship','job','scholarship','hackathon','excellence_program','api_credits','conference','research_program','lab_request')
      then o.kind else case p_space when 'job' then 'job' when 'program' then 'excellence_program' else 'internship' end end as ui_kind,
    case when starts_with(o.source, 'ats:') then 'ats:' || split_part(o.source, ':', 2) else o.source end as source_key,
    (ar.score is not null and ar.score_reason is not null and starts_with(ar.score_reason, '[heuristique]')) as provisional,
    case when ar.score is null then 'unscored' when ar.score <= 0 then 'dropped' when ar.score >= 90 then 'top'
      when ar.score >= 80 then 'great' when ar.score >= 70 then 'good' when ar.score >= 60 then 'fair' else 'weak' end as tier,
    (o.scraped_at > p_last_visit) as fresh,
    case when o.deadline is not null then o.deadline - p_today
      when o.starts_at is not null then case when o.starts_at - p_today >= 0 then o.starts_at - p_today
        when coalesce(o.ends_at,o.starts_at) - p_today >= 0 then 0 else coalesce(o.ends_at,o.starts_at) - p_today end end as due_days,
    floor(extract(epoch from ((p_today::timestamp at time zone 'UTC') - o.scraped_at))/86400)::int as age_days,
    case when p_group <> 'location' then null when o.remote then 'Remote'
      else coalesce(nullif(regexp_replace(split_part(o.location, ',', 1), '^[\s ﻿]+|[\s ﻿]+$', '', 'g'), ''), 'Non précisé') end as city
  from public.opportunity o left join account_rows ar on ar.opportunity_id = o.id
  where o.space = p_space and o.expired_at is null
    and coalesce(o.duplicate_of,o.id) not in (select posting_id from mine)
),
filtered as materialized (
  select b.* from base b
  where b.tier = any(p_tiers)
    and (p_group <> 'tier' or not ('tier:' || b.tier) = any(p_collapsed))
    and (p_kinds is null or b.ui_kind = any(p_kinds))
    and (p_sources is null or b.source_key = any(p_sources))
    and (p_only_ids is null or b.id = any(p_only_ids))
    and (not p_only_new or b.fresh)
    and case p_due when 'known' then b.due_days is not null when 'none' then b.due_days is null
      when '7d' then b.due_days is not null and b.due_days between 0 and 7
      when '30d' then b.due_days is not null and b.due_days between 0 and 30 else true end
),
ranked as materialized (
  select f.*,
    row_number() over (order by
      case when p_sort='due' then case when f.due_days is null then 1 when f.due_days<0 then 2 else 0 end end,
      case when p_sort='due' then case when f.due_days is null then 0 when f.due_days<0 then -f.due_days else f.due_days end end,
      case when p_sort='fresh' then f.scraped_at end desc nulls last,
      (f.score is null), f.score desc, f.provisional, f.scraped_at desc, f.id) as rn,
    case p_group when 'tier' then 'tier:'||f.tier
      when 'due' then 'due:'||case when f.due_days is null then 'none' when f.due_days<0 then 'past' when f.due_days<=7 then 'week' when f.due_days<=30 then 'month' else 'later' end
      when 'age' then 'age:'||case when f.age_days<=0 then 'today' when f.age_days<7 then 'week' when f.age_days<30 then 'month' else 'older' end
      when 'company' then 'co:'||lower(f.company collate "und-x-icu")
      when 'location' then 'loc:'||lower(f.city collate "und-x-icu") else 'all' end as gkey
  from filtered f
),
grouped as materialized (
  select g.gkey, g.first_rn,
    row_number() over (order by coalesce(array_position(array[
      'tier:top','tier:great','tier:good','tier:fair','tier:weak','tier:dropped','tier:unscored',
      'due:week','due:month','due:later','due:none','due:past','age:today','age:week','age:month','age:older'],g.gkey),0),g.first_rn) as ord
  from (select gkey,min(rn) first_rn from ranked where p_group <> 'tier' group by gkey) g
),
sequence as materialized (
  select f.id, row_number() over (order by
      array_position(array['top','great','good','fair','weak','dropped','unscored'], f.tier),
      case when p_sort='due' then case when f.due_days is null then 1 when f.due_days<0 then 2 else 0 end end,
      case when p_sort='due' then case when f.due_days is null then 0 when f.due_days<0 then -f.due_days else f.due_days end end,
      case when p_sort='fresh' then f.scraped_at end desc nulls last,
      (f.score is null), f.score desc, f.provisional, f.scraped_at desc, f.id) as idx
  from filtered f where p_group = 'tier'
  union all
  select r.id, row_number() over (order by g.ord,r.rn) as idx
  from ranked r join grouped g using (gkey)
  where p_group <> 'tier' and not r.gkey = any(p_collapsed)
),
page as materialized (
  select id,idx from sequence where idx > p_offset and idx <= p_offset + p_limit
)
select jsonb_build_object(
  'offset', p_offset,
  'standing', public.inbox_standing(array(select id from page order by idx),p_today),
  'rows', (select coalesce(jsonb_agg(jsonb_build_object(
    'id',o.id,'space',o.space,'kind',o.kind,'title',o.title,'company',o.company,'location',o.location,
    'remote',o.remote,'url',o.url,'salary_min',o.salary_min,'salary_max',o.salary_max,'currency',o.currency,
    'source',o.source,'posted_at',o.posted_at,'deadline',o.deadline,'starts_at',o.starts_at,'ends_at',o.ends_at,
    'score',ar.score,'score_reason',ar.score_reason,'scraped_at',o.scraped_at) order by p.idx),'[]'::jsonb)
    from page p join public.opportunity o on o.id=p.id left join account_rows ar on ar.opportunity_id=o.id)
)
$$;

revoke all on function public.inbox_page(text,date,timestamptz,text,text,text[],text[],text[],text,boolean,uuid[],text[],integer,integer) from public,anon;
grant execute on function public.inbox_page(text,date,timestamptz,text,text,text[],text[],text[],text,boolean,uuid[],text[],integer,integer) to authenticated,service_role;
notify pgrst, 'reload schema';

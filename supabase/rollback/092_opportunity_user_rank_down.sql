-- Retour arrière de la migration 092 (note d'intérêt et note corrigée). Rejouable.
--
-- 1. D'ABORD remettre le code d'avant en service (il n'écrit que `score`).
-- 2. Les notes d'intérêt reviennent dans `score` / `score_reason` : rien n'est perdu, la
--    correction de faisabilité est retirée. Les doublons cachés (note 0, sans note
--    d'intérêt) redeviennent « non notés ».
-- 3. La vue reprend sa forme de la 031 ; les colonnes ajoutées sont retirées.

update public.opportunity_user
   set score = base_score,
       score_reason = base_reason
 where rank_version is not null
   and (base_score is not null or 'doublon' = any (rank_flags));

drop view if exists public.my_opportunity;
create view public.my_opportunity
with (security_invoker = true) as
select
  o.id, o.space, o.kind, o.title, o.company, o.location, o.remote, o.url, o.description,
  o.salary_min, o.salary_max, o.currency, o.source, o.posted_at, o.deadline, o.starts_at, o.ends_at,
  o.scraped_at, o.dedupe_hash, o.deadline_llm_checked_at, o.requirements, o.requirements_checked_at,
  o.added_by, o.owner_only,
  ou.score, ou.score_reason, ou.score_version, ou.rule_action,
  coalesce(ou.rule_flags, '{}'::text[]) as rule_flags,
  ou.fit_verdict, ou.fit_gaps, ou.skill_gaps, ou.fit_checked_at, ou.alerted_at
from public.opportunity o
left join public.opportunity_user ou
  on ou.opportunity_id = o.id
 and ou.user_id = (select public.kairo_uid())
where o.added_by = (select public.kairo_uid())
   or (o.added_by is null
       and (not o.owner_only or (select public.kairo_uid()) = (select public.kairo_owner_id())));

revoke all on public.my_opportunity from anon, authenticated;
grant select on public.my_opportunity to authenticated, service_role;
comment on view public.my_opportunity is
  'Le catalogue visible du compte connecté + sa lecture personnelle (note, éligibilité). Lecture seule.';

drop index if exists public.opportunity_user_rank_idx;
alter table public.opportunity_user drop constraint if exists opportunity_user_base_score_check;
alter table public.opportunity_user drop column if exists rank_flags;
alter table public.opportunity_user drop column if exists rank_version;
alter table public.opportunity_user drop column if exists base_reason;
alter table public.opportunity_user drop column if exists base_score;

notify pgrst, 'reload schema';

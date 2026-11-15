-- Audit backend du 15/11 : advisors, index FK chauds et invariant du pipeline.
-- Additif ; aucune donnée existante n'est modifiée.

alter function public.kairo_pre_request() set search_path = '';
alter function reseau.person_search_tsv_update() set search_path = '';
alter function reseau.fact_search_tsv_update() set search_path = '';
alter function reseau.interaction_search_tsv_update() set search_path = '';
alter function reseau.set_updated_at() set search_path = '';
alter function reseau.organization_match_key(text) set search_path = '';
alter function reseau.organization_alias_normalize() set search_path = '';
alter function reseau.organization_canonical_alias() set search_path = '';
alter function reseau.search_people(text) set search_path = '';

revoke execute on function public.billing_apply(
  text,text,text,uuid,text,text,text,text,timestamptz,timestamptz,jsonb
) from anon, authenticated;

create index if not exists application_opportunity_fk_idx
  on public.application (opportunity_id);
create index if not exists mail_message_process_fk_idx
  on public.mail_message (process_id) where process_id is not null;
create index if not exists mail_message_found_offer_fk_idx
  on public.mail_message (found_offer) where found_offer is not null;
create index if not exists mail_message_created_opportunity_fk_idx
  on public.mail_message (created_opportunity) where created_opportunity is not null;
create index if not exists llm_usage_job_fk_idx
  on public.llm_usage (job_id) where job_id is not null;

alter table public.opportunity drop constraint if exists opportunity_expired_check;
alter table public.opportunity add constraint opportunity_expired_check check (
  (expired_at is null) = (expired_reason is null)
  and (expired_reason is null or expired_reason in (
    'absent_from_board','api_gone','http_gone','error_redirect','not_found_page',
    'copy_of_expired','aggregator_age','deadline_passed'))
  and (expired_evidence is null or char_length(expired_evidence) <= 300)
);

create function public.kairo_offer_expire_deadlines(p_today date, p_dry boolean default false)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  select count(*)::integer into v_count from public.opportunity o
   where o.expired_at is null and o.deadline < p_today;
  if not p_dry then
    update public.opportunity o
       set expired_at = p_today::timestamp at time zone 'UTC', expired_reason = 'deadline_passed'
     where o.expired_at is null and o.deadline < p_today;
  end if;
  return v_count;
end $$;
revoke all on function public.kairo_offer_expire_deadlines(date,boolean) from public, anon, authenticated;
grant execute on function public.kairo_offer_expire_deadlines(date,boolean) to service_role;

create or replace function public.application_saved_step_guard() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.status = 'saved' and new.current_step is distinct from 'wishlist' then
    new.current_step := 'wishlist';
  end if;
  return new;
end $$;
revoke all on function public.application_saved_step_guard() from public, anon, authenticated;
drop trigger if exists application_saved_step_guard on public.application;
create trigger application_saved_step_guard before insert or update of status, current_step
on public.application for each row execute function public.application_saved_step_guard();

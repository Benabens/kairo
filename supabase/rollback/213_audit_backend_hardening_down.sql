drop trigger if exists application_saved_step_guard on public.application;
drop function if exists public.application_saved_step_guard();
drop function if exists public.kairo_offer_expire_deadlines(date,boolean);
drop index if exists public.application_opportunity_fk_idx;
drop index if exists public.mail_message_process_fk_idx;
drop index if exists public.mail_message_found_offer_fk_idx;
drop index if exists public.mail_message_created_opportunity_fk_idx;
drop index if exists public.llm_usage_job_fk_idx;
alter table public.opportunity drop constraint if exists opportunity_expired_check;
alter table public.opportunity add constraint opportunity_expired_check check (
  (expired_at is null) = (expired_reason is null)
  and (expired_reason is null or expired_reason in (
    'absent_from_board','api_gone','http_gone','error_redirect','not_found_page',
    'copy_of_expired','aggregator_age'))
  and (expired_evidence is null or char_length(expired_evidence) <= 300)
);
grant execute on function public.billing_apply(
  text,text,text,uuid,text,text,text,text,timestamptz,timestamptz,jsonb
) to anon, authenticated;
alter function public.kairo_pre_request() reset search_path;
alter function reseau.person_search_tsv_update() reset search_path;
alter function reseau.fact_search_tsv_update() reset search_path;
alter function reseau.interaction_search_tsv_update() reset search_path;
alter function reseau.set_updated_at() reset search_path;
alter function reseau.organization_match_key(text) reset search_path;
alter function reseau.organization_alias_normalize() reset search_path;
alter function reseau.organization_canonical_alias() reset search_path;
alter function reseau.search_people(text) reset search_path;

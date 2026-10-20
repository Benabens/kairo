-- Retour arrière de la 140 (paywall). Plus aucun verrou d'abonnement côté base : tout compte
-- retrouve ce que lui donnent les politiques d'avant. Préférer d'abord
-- `update public.kairo_config set paywall = false;` (même effet, sans rien retirer).
do $$
declare
  t text;
begin
  foreach t in array array[
    'public.activity', 'public.application', 'public.application_event',
    'public.application_official_form', 'public.apply_job', 'public.apply_profile',
    'public.apply_profile_secret', 'public.attestation_choice', 'public.attestation_wording',
    'public.billing_event', 'public.company_follow', 'public.company_process',
    'public.copilot_answer', 'public.copilot_batch', 'public.copilot_dossier',
    'public.copilot_field_outcome', 'public.copilot_pairing', 'public.copilot_run',
    'public.copilot_task', 'public.llm_job', 'public.llm_quota', 'public.llm_usage',
    'public.opportunity', 'public.opportunity_user', 'public.pipeline_pref', 'public.profile',
    'public.scrape_run', 'public.source_registry', 'public.source_request', 'public.todo',
    'reseau.fact', 'reseau.interaction', 'reseau.organization', 'reseau.organization_alias',
    'reseau.person', 'reseau.person_group', 'reseau.person_group_member', 'reseau.person_link',
    'reseau.person_organization', 'reseau.reminder'
  ] loop
    execute format('drop policy if exists paywall on %s', t);
  end loop;
end
$$;
drop policy if exists paywall on storage.objects;
drop policy if exists paywall_insert on storage.objects;
drop policy if exists paywall_update on storage.objects;
drop trigger if exists paywall_guard on public.llm_job;
drop trigger if exists paywall_guard on public.copilot_task;
drop trigger if exists paywall_guard on public.copilot_pairing;
drop function if exists public.kairo_paywall_guard();
drop function if exists public.kairo_has_access();
drop function if exists public.kairo_paywall_on();
drop function if exists public.kairo_subscribed(uuid);
alter table public.kairo_config drop column if exists paywall;

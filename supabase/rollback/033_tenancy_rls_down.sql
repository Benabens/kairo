-- Retour arrière de la 033 : politiques « propriétaire seulement » (014 / 016 / 017 / 022,
-- forme InitPlan de la 026). Les autres comptes ne voient plus rien — pas même leurs lignes.
do $$
declare t text;
begin
  foreach t in array array['profile','opportunity','application','activity'] loop
    execute format('drop policy if exists %I on public.%I', t || '_own', t);
    execute format('drop policy if exists %I on public.%I', t || '_authenticated_all', t);
    execute format(
      'create policy %I on public.%I for all to authenticated using ((select public.kairo_is_owner())) with check ((select public.kairo_is_owner()))',
      t || '_authenticated_all', t);
  end loop;
  drop policy if exists application_visible_offer on public.application;
  drop policy if exists opportunity_read on public.opportunity;
  drop policy if exists opportunity_private_insert on public.opportunity;
  drop policy if exists opportunity_private_update on public.opportunity;
  drop policy if exists opportunity_private_delete on public.opportunity;

  drop policy if exists application_event_own on public.application_event;
  drop policy if exists application_event_owner on public.application_event;
  create policy application_event_owner on public.application_event for all to authenticated
    using ((select public.kairo_is_owner())) with check ((select public.kairo_is_owner()));

  drop policy if exists llm_job_own_read on public.llm_job;
  drop policy if exists llm_job_owner on public.llm_job;
  create policy llm_job_owner on public.llm_job for all to authenticated
    using ((select public.kairo_is_owner())) with check ((select public.kairo_is_owner()));

  drop policy if exists llm_usage_own_read on public.llm_usage;
  drop policy if exists llm_usage_owner on public.llm_usage;
  create policy llm_usage_owner on public.llm_usage for select to authenticated using ((select public.kairo_is_owner()));
  drop policy if exists llm_quota_own_read on public.llm_quota;
  drop policy if exists llm_quota_owner on public.llm_quota;
  create policy llm_quota_owner on public.llm_quota for select to authenticated using ((select public.kairo_is_owner()));
  drop policy if exists subscription_own_read on public.subscription;
  drop policy if exists subscription_owner on public.subscription;
  create policy subscription_owner on public.subscription for select to authenticated using ((select public.kairo_is_owner()));
end $$;
grant insert, update, delete on public.llm_job to authenticated;
notify pgrst, 'reload schema';

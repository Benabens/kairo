-- RETOUR ARRIÈRE de la migration 026 : les mêmes politiques, condition rappelée par ligne (forme de la 014).
--   psql "$DB_URL" -f 026_rls_owner_initplan_down.sql
\set ON_ERROR_STOP on
alter policy profile_authenticated_all     on public.profile           using (public.kairo_is_owner()) with check (public.kairo_is_owner());
alter policy opportunity_authenticated_all on public.opportunity       using (public.kairo_is_owner()) with check (public.kairo_is_owner());
alter policy application_authenticated_all on public.application       using (public.kairo_is_owner()) with check (public.kairo_is_owner());
alter policy activity_authenticated_all    on public.activity          using (public.kairo_is_owner()) with check (public.kairo_is_owner());
alter policy scrape_run_authenticated_all  on public.scrape_run        using (public.kairo_is_owner()) with check (public.kairo_is_owner());
alter policy application_event_owner       on public.application_event using (public.kairo_is_owner()) with check (public.kairo_is_owner());
alter policy llm_job_owner                 on public.llm_job           using (public.kairo_is_owner()) with check (public.kairo_is_owner());
alter policy llm_quota_owner               on public.llm_quota         using (public.kairo_is_owner());
alter policy llm_usage_owner               on public.llm_usage         using (public.kairo_is_owner());
alter policy subscription_owner            on public.subscription      using (public.kairo_is_owner());

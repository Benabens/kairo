-- =============================================================================
-- 026 — Politiques « propriétaire » évaluées UNE fois par requête (01/10/2026).
--
-- Même règle, même résultat : seul le propriétaire (kairo_is_owner(), migration
-- 014) lit et écrit. Ce qui change est le COÛT : écrite `using (kairo_is_owner())`,
-- la condition est rappelée pour chaque ligne lue (la fonction porte un
-- `set search_path`, Postgres ne peut pas l'intégrer au plan) ; écrite
-- `using ((select kairo_is_owner()))`, elle devient un InitPlan, calculé une fois.
-- C'est déjà la forme des politiques du schéma reseau (`(select auth.uid())`).
--
-- Mesuré sur une copie locale du catalogue (20 144 offres), rôle authenticated,
-- claims du propriétaire : voir docs/perf-2026-10.md.
--
-- `alter policy` : la politique est modifiée en place — à aucun instant la table
-- n'est sans politique. Aucune donnée, table, fonction ni droit touché.
-- Retour arrière : supabase/rollback/026_rls_owner_initplan_down.sql.
-- =============================================================================

alter policy profile_authenticated_all     on public.profile
  using ((select public.kairo_is_owner())) with check ((select public.kairo_is_owner()));
alter policy opportunity_authenticated_all on public.opportunity
  using ((select public.kairo_is_owner())) with check ((select public.kairo_is_owner()));
alter policy application_authenticated_all on public.application
  using ((select public.kairo_is_owner())) with check ((select public.kairo_is_owner()));
alter policy activity_authenticated_all    on public.activity
  using ((select public.kairo_is_owner())) with check ((select public.kairo_is_owner()));
alter policy scrape_run_authenticated_all  on public.scrape_run
  using ((select public.kairo_is_owner())) with check ((select public.kairo_is_owner()));
alter policy application_event_owner       on public.application_event
  using ((select public.kairo_is_owner())) with check ((select public.kairo_is_owner()));
alter policy llm_job_owner                 on public.llm_job
  using ((select public.kairo_is_owner())) with check ((select public.kairo_is_owner()));
-- Lecture seule (pas de `with check`) :
alter policy llm_quota_owner               on public.llm_quota    using ((select public.kairo_is_owner()));
alter policy llm_usage_owner               on public.llm_usage    using ((select public.kairo_is_owner()));
alter policy subscription_owner            on public.subscription using ((select public.kairo_is_owner()));

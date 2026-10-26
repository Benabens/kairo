-- 170 — Paywall : le verrou de la 140 sur les tables nées après elle (intégration du 20/10/2026).
--
-- La 140 pose la politique RESTRICTIVE `paywall` sur une liste FIXE de tables, et sa règle dit
-- qu'une table ajoutée plus tard doit la porter aussi (scraper/tests/test_paywall_db.py). Les
-- chantiers fusionnés le même jour ont ajouté des tables par compte : Entretiens (142),
-- Préparation (143), Chemins (145-148), Historique (150-152), Courrier (155-156), Échéances (160),
-- Mon CV (165). Même politique, même fonction `kairo_has_access()`, rien d'autre.
--
-- Sans effet tant que `kairo_config.paywall` est faux. Une table absente (migration pas encore
-- appliquée) est sautée : rejouer la 170 après elle la couvre. Les jobs de ces chantiers passent
-- par `llm_job`, déjà gardé par le déclencheur `paywall_guard` de la 140.
-- Retour arrière : supabase/rollback/170_paywall_new_tables_down.sql. Additive.

do $$
declare
  t text;
begin
  foreach t in array array[
    'public.company_reapply', 'public.cv_answer', 'public.cv_interview', 'public.cv_line',
    'public.echeance', 'public.interview', 'public.interview_answer', 'public.interview_attempt',
    'public.interview_exercise', 'public.interview_file', 'public.interview_resource',
    'public.mail_inbound', 'public.mail_message', 'public.mail_source', 'public.practice_variant',
    'public.prep_attempt', 'public.prep_plan', 'public.prep_plan_item', 'public.prep_practice',
    'public.prep_session', 'reseau.carnet_entry', 'reseau.self_tie'
  ] loop
    if to_regclass(t) is null then
      continue;
    end if;
    execute format('drop policy if exists paywall on %s', t);
    execute format(
      'create policy paywall on %s as restrictive for all to authenticated '
      'using ((select public.kairo_has_access())) with check ((select public.kairo_has_access()))',
      t);
  end loop;
end
$$;

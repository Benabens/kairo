-- Retour arrière de la 170 : le verrou d'abonnement quitte les tables nées après la 140. Préférer
-- d'abord `update public.kairo_config set paywall = false;` (même effet, sans rien retirer).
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
    if to_regclass(t) is not null then
      execute format('drop policy if exists paywall on %s', t);
    end if;
  end loop;
end
$$;

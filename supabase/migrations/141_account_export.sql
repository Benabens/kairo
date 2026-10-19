-- 141 — Export des données du compte (RGPD, droits d'accès et de portabilité), ouvert à tout
-- compte connecté, abonné ou non : quand le paywall (140) ferme l'app, c'est le seul chemin
-- par lequel un compte relit encore ce qu'il y a mis. Un fichier JSON, ses lignes à lui
-- seulement (`auth.uid()`, jamais un paramètre), trois fois par jour au plus (règle
-- `account_export` de la 071).
--
-- Dedans : compte (adresse, date de création), abonnement (plan, statut, fin de période),
-- profil de recherche, candidatures et leur historique, À faire, réglages du tableau,
-- entreprises suivies ou « en process », profil candidat et réponses retenues du copilote,
-- règles d'attestation, offres ajoutées à la main, notes de ses offres, tout le Réseau.
-- Les fichiers déposés (CV, relevé) ne sont pas dans ce JSON : la route de l'app y ajoute un
-- lien de téléchargement signé pour chacun (app/src/app/api/account/export/route.ts).
-- Dehors : secrets chiffrés (`apply_profile_secret`), empreintes d'appairage, journaux
-- techniques (jobs, usage, événements Stripe) et identifiants Stripe — rien de cela n'est
-- une donnée que la personne a fournie ou peut relire utilement.
-- Retour arrière : supabase/rollback/141_account_export_down.sql. Additive.

create or replace function public.kairo_account_export()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'Session requise.';
  end if;
  if not (select r.allowed from public.rate_limit_hit('account_export') r) then
    raise exception using errcode = '54000',
      message = 'Trois exports par jour au plus : réessaie demain.';
  end if;
  return jsonb_build_object(
    'format', 'kairo-export-1',
    'exported_at', now(),
    'account', (select jsonb_build_object('id', u.id, 'email', u.email, 'created_at', u.created_at)
                  from auth.users u where u.id = v_uid),
    'subscription', (select jsonb_build_object('status', s.status, 'current_period_end', s.current_period_end)
                       from public.subscription s where s.user_id = v_uid),
    'profile', (select coalesce(jsonb_agg(to_jsonb(t) - 'user_id'), '[]'::jsonb)
                  from public.profile t where t.user_id = v_uid),
    'application', (select coalesce(jsonb_agg(to_jsonb(t) - 'user_id' order by t.created_at), '[]'::jsonb)
                      from public.application t where t.user_id = v_uid),
    'application_event', (select coalesce(jsonb_agg(to_jsonb(t) - 'user_id' order by t.occurred_at), '[]'::jsonb)
                            from public.application_event t where t.user_id = v_uid),
    'application_official_form', (select coalesce(jsonb_agg(to_jsonb(t) - 'user_id'), '[]'::jsonb)
                                    from public.application_official_form t where t.user_id = v_uid),
    'todo', (select coalesce(jsonb_agg(to_jsonb(t) - 'user_id' order by t.created_at), '[]'::jsonb)
               from public.todo t where t.user_id = v_uid),
    'pipeline_pref', (select coalesce(jsonb_agg(to_jsonb(t) - 'user_id'), '[]'::jsonb)
                        from public.pipeline_pref t where t.user_id = v_uid),
    'company_follow', (select coalesce(jsonb_agg(to_jsonb(t) - 'user_id'), '[]'::jsonb)
                         from public.company_follow t where t.user_id = v_uid),
    'company_process', (select coalesce(jsonb_agg(to_jsonb(t) - 'user_id'), '[]'::jsonb)
                          from public.company_process t where t.user_id = v_uid),
    'apply_profile', (select coalesce(jsonb_agg(to_jsonb(t) - 'user_id'), '[]'::jsonb)
                        from public.apply_profile t where t.user_id = v_uid),
    'copilot_answer', (select coalesce(jsonb_agg(to_jsonb(t) - 'user_id'), '[]'::jsonb)
                         from public.copilot_answer t where t.user_id = v_uid),
    'attestation_choice', (select coalesce(jsonb_agg(to_jsonb(t) - 'user_id'), '[]'::jsonb)
                             from public.attestation_choice t where t.user_id = v_uid),
    'attestation_wording', (select coalesce(jsonb_agg(to_jsonb(t) - 'user_id'), '[]'::jsonb)
                              from public.attestation_wording t where t.user_id = v_uid),
    'offers_added', (select coalesce(jsonb_agg(to_jsonb(t) - 'added_by' order by t.scraped_at), '[]'::jsonb)
                       from public.opportunity t where t.added_by = v_uid),
    'offer_notes', (select coalesce(jsonb_agg(to_jsonb(t) - 'user_id'), '[]'::jsonb)
                      from public.opportunity_user t where t.user_id = v_uid),
    'reseau', jsonb_build_object(
      'person', (select coalesce(jsonb_agg((to_jsonb(t) - 'owner_id') - 'search_tsv'), '[]'::jsonb)
                   from reseau.person t where t.owner_id = v_uid),
      'organization', (select coalesce(jsonb_agg(to_jsonb(t) - 'owner_id'), '[]'::jsonb)
                         from reseau.organization t where t.owner_id = v_uid),
      'organization_alias', (select coalesce(jsonb_agg(to_jsonb(t) - 'owner_id'), '[]'::jsonb)
                               from reseau.organization_alias t where t.owner_id = v_uid),
      'person_organization', (select coalesce(jsonb_agg(to_jsonb(t) - 'owner_id'), '[]'::jsonb)
                                from reseau.person_organization t where t.owner_id = v_uid),
      'person_link', (select coalesce(jsonb_agg(to_jsonb(t) - 'owner_id'), '[]'::jsonb)
                        from reseau.person_link t where t.owner_id = v_uid),
      'person_group', (select coalesce(jsonb_agg(to_jsonb(t) - 'owner_id'), '[]'::jsonb)
                         from reseau.person_group t where t.owner_id = v_uid),
      'person_group_member', (select coalesce(jsonb_agg(to_jsonb(t) - 'owner_id'), '[]'::jsonb)
                                from reseau.person_group_member t where t.owner_id = v_uid),
      'interaction', (select coalesce(jsonb_agg((to_jsonb(t) - 'owner_id') - 'search_tsv'), '[]'::jsonb)
                        from reseau.interaction t where t.owner_id = v_uid),
      'fact', (select coalesce(jsonb_agg((to_jsonb(t) - 'owner_id') - 'search_tsv'), '[]'::jsonb)
                 from reseau.fact t where t.owner_id = v_uid),
      'reminder', (select coalesce(jsonb_agg(to_jsonb(t) - 'owner_id'), '[]'::jsonb)
                     from reseau.reminder t where t.owner_id = v_uid)
    )
  );
end
$$;
revoke all on function public.kairo_account_export() from public, anon;
grant execute on function public.kairo_account_export() to authenticated;

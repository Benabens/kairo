-- 234 — Retrait du copilote de candidature (décision de Ben du 02/12/2026, chantier
-- retrait-copilote, docs/retrait-copilote/INVENTAIRE.md). Claude ou ChatGPT remplissent les
-- candidatures par le connecteur MCP ; l'extension, ses routes et son worker sont retirés du code.
--
-- ⚠️ DESTRUCTIVE : supprime les tables du copilote ET LEURS DONNÉES. À appliquer seulement
-- APRÈS le 13/12/2026 (base en 402 jusque-là) ET avec la confirmation écrite de Ben qu'il
-- accepte de perdre ces données (docs/CHANTIERS.md). Avant : sauvegarde des tables
-- (pg_dump --table, commande dans docs/retrait-copilote/INVENTAIRE.md) — la restauration de
-- cette sauvegarde + supabase/rollback/234_retrait_copilote_down.sql est le retour arrière.
--
-- Suppose : 080-089, 093, 116, 121, 141/223/227 (catalogue d'export), 176 (mail_found_undo),
-- 191 (launch_stats), 230 (job_notify). Le code déployé n'en dépend pas : l'app ne lit plus
-- aucune de ces tables ; le MCP saute une table absente (`carteTouchee`, `missingTable`).
--
-- Gardé : `application_official_form` (112, l'adresse où candidater), la politique de stockage
-- du relevé de notes (113, documents du compte), `application_event.source = 'copilot'`
-- (étapes déjà posées : la timeline les dit encore « avec le copilote »), `apply_job`.
--
-- 1. Les fonctions qui LISENT ces tables sont réécrites sans elles (même signature, mêmes droits).
-- 2. Le déclencheur du copilote sur `application` (121) part avant sa fonction ; les sessions
--    Supabase des extensions encore appairées (087) sont FERMÉES : sans la table ni l'écran de
--    Réglages, plus personne ne pourrait les voir ni les révoquer (le retour arrière ne les rend pas).
-- 3. Vue, tables (leurs déclencheurs, politiques et droits partent avec elles), fonctions.
-- 4. La règle d'abus `copilot_batch` (089) n'a plus d'action à limiter.

begin;

-- ---------------------------------------------------------------------------------------
-- 1. Fonctions réécrites sans les tables du copilote
-- ---------------------------------------------------------------------------------------
-- Réussite par plateforme (093, Réglages › Avancé) : le cloud seul.
CREATE OR REPLACE FUNCTION public.apply_platform_stats(p_days integer DEFAULT 30)
 RETURNS TABLE(channel text, step text, platform text, outcome text, reason text, n bigint, prepared bigint)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_since timestamptz := now() - make_interval(days => greatest(1, least(coalesce(p_days, 30), 365)));
begin
  if not public.kairo_is_owner() then
    raise exception using errcode = '42501', message = 'Réservé au propriétaire.';
  end if;

  return query
  with family as (
    -- La plateforme d'après l'offre : sa source, l'hôte de son annonce, la famille de sa source.
    select a.id as application_id,
           case
             when o.source like 'ats:%' then nullif(split_part(o.source, ':', 2), '')
             when o.url ~* '^https://([a-z0-9-]+\.)*greenhouse\.io(/|$)' then 'greenhouse'
             when o.url ~* '^https://jobs\.(eu\.)?lever\.co/' then 'lever'
             else nullif(split_part(o.source, ':', 1), '')
           end as offer_platform
      from public.application a
      left join public.opportunity o on o.id = a.opportunity_id
  ),
  jobs as (
    select 'cloud'::text as channel,
           j.kind as step,
           coalesce(f.offer_platform, 'unknown') as platform,
           case
             when j.status in ('failed', 'needs_human') then 'blocked'
             when j.status = 'cancelled' then 'abandoned'
             when j.status in ('queued', 'running') then 'pending'
             when j.kind = 'send' then 'sent'
             -- Un essai à blanc terminé mais pas concluant n'est pas une candidature prête.
             when j.kind = 'dry_run' and coalesce((j.result ->> 'ok')::boolean, false) is not true then 'blocked'
             else 'ready'
           end as outcome,
           case
             when j.status in ('failed', 'needs_human') then coalesce(nullif(left(j.result ->> 'reason', 40), ''), j.status)
             when j.status = 'done' and j.kind = 'dry_run' and coalesce((j.result ->> 'ok')::boolean, false) is not true
               then coalesce(nullif(left(j.result ->> 'reason', 40), ''), 'dry_run_failed')
             when j.status = 'queued' then 'queued'
           end as reason,
           (j.status = 'done' and (j.kind <> 'dry_run' or coalesce((j.result ->> 'ok')::boolean, false))) as prepared
      from public.apply_job j
      left join family f on f.application_id = j.application_id
     where j.created_at >= v_since
  )
  select x.channel, x.step, x.platform, x.outcome, x.reason,
         count(*)::bigint as n,
         count(*) filter (where x.prepared)::bigint as prepared
    from jobs x
   group by x.channel, x.step, x.platform, x.outcome, x.reason
   order by x.channel, x.platform, x.step, x.outcome, x.reason;
end;
$function$;

-- Lancement (191) : « actif à J7 » sans les passages du copilote.
CREATE OR REPLACE FUNCTION public.launch_stats(p_since date DEFAULT '2026-10-11'::date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_since timestamptz := (coalesce(p_since, date '2026-10-11')::timestamp at time zone 'Europe/Zurich');
  v_out jsonb;
begin
  if not public.kairo_is_owner() then
    raise exception using errcode = '42501', message = 'Réservé au propriétaire.';
  end if;

  with acc as (
    select u.id, u.created_at, u.last_sign_in_at,
           (u.created_at at time zone 'Europe/Zurich')::date as day
      from auth.users u
     where u.created_at >= v_since
       and u.id is distinct from public.kairo_owner_id()
       and not exists (select 1 from public.kairo_internal_account i where i.user_id = u.id)
  ),
  enriched as (
    select a.id, a.day, a.created_at,
           coalesce(sa.source, 'direct') as source,
           coalesce(sa.campaign, '') as campaign,
           exists (select 1 from public.profile p where p.user_id = a.id and p.onboarded_at is not null) as onboarded,
           exists (select 1 from public.application x
                    where x.user_id = a.id and x.created_at < a.created_at + interval '24 hours') as activated,
           (a.created_at <= now() - interval '7 days') as eligible_j7,
           (   coalesce(a.last_sign_in_at >= a.created_at + interval '7 days', false)
            or exists (select 1 from public.application x
                        where x.user_id = a.id and greatest(x.created_at, x.updated_at) >= a.created_at + interval '7 days')
           ) as active_j7
      from acc a
      left join public.signup_attribution sa on sa.user_id = a.id
  )
  select jsonb_build_object(
    'since', coalesce(p_since, date '2026-10-11'),
    'totals', (select jsonb_build_object(
        'signups',     count(*),
        'onboarded',   count(*) filter (where onboarded),
        'activated',   count(*) filter (where activated),
        'eligible_j7', count(*) filter (where eligible_j7),
        'active_j7',   count(*) filter (where eligible_j7 and active_j7)) from enriched),
    'by_day', coalesce((select jsonb_agg(d order by d->>'day') from (
        select jsonb_build_object('day', day, 'signups', count(*),
                                  'onboarded', count(*) filter (where onboarded),
                                  'activated', count(*) filter (where activated)) as d
          from enriched group by day) q), '[]'::jsonb),
    'by_source', coalesce((select jsonb_agg(s order by (s->>'signups')::int desc, s->>'source') from (
        select jsonb_build_object('source', source, 'campaign', campaign, 'signups', count(*),
                                  'activated', count(*) filter (where activated),
                                  'eligible_j7', count(*) filter (where eligible_j7),
                                  'active_j7', count(*) filter (where eligible_j7 and active_j7)) as s
          from enriched group by source, campaign) q), '[]'::jsonb)
  ) into v_out;

  return v_out;
end;
$function$;

-- Annuler une candidature trouvée par le Courrier (176) : sans le test du copilote.
CREATE OR REPLACE FUNCTION public.mail_found_undo(p_id uuid)
 RETURNS mail_message
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_msg public.mail_message;
  v_app public.application;
  v_untouched boolean;
begin
  perform public.mail_found_guard();
  select * into v_msg from public.mail_message m
   where m.id = p_id and m.user_id = (select auth.uid()) for update;
  if not found then
    raise exception using errcode = '42501', message = 'Message introuvable.';
  end if;
  if v_msg.created_application is null then
    return public.mail_undo(p_id);
  end if;
  if v_msg.fate <> 'applied' then
    raise exception using errcode = 'P0001', message = 'Rien à annuler : ce message n''a pas d''effet posé.';
  end if;
  select * into v_app from public.application a
   where a.id = v_msg.created_application and a.user_id = v_msg.user_id for update;
  v_untouched := found
    and v_app.updated_at = (v_msg.before->>'after')::timestamptz
    and not exists (select 1 from public.application_event e
                     where e.application_id = v_app.id and e.id is distinct from v_msg.event_id)
    and not exists (select 1 from public.activity t where t.application_id = v_app.id)
    and not exists (select 1 from public.mail_message o
                     where o.application_id = v_app.id and o.id <> v_msg.id and o.fate = 'applied')
    -- Rien de ce qui se rattache à une candidature ailleurs dans Kairo : préparation d'entretien
    -- (165), entretien noté (142), formulaire officiel (112), envoi (050),
    -- échéance qui n'est pas celle de ce message (160).
    and not exists (select 1 from public.cv_interview x where x.application_id = v_app.id)
    and not exists (select 1 from public.interview x where x.application_id = v_app.id)
    and not exists (select 1 from public.application_official_form x where x.application_id = v_app.id)
    and not exists (select 1 from public.apply_job x where x.application_id = v_app.id)
    and not exists (select 1 from public.echeance x
                     where x.application_id = v_app.id
                       and x.source_key is distinct from 'email:' || v_msg.message_key
                       and x.source_key is distinct from 'event:' || coalesce(v_msg.event_id::text, '-'));
  if not v_untouched then
    v_msg := public.mail_undo(p_id);
    update public.mail_message m set created_application = null, created_opportunity = null
     where m.id = p_id
    returning * into v_msg;
    return v_msg;
  end if;

  if to_regclass('public.echeance') is not null then
    execute 'delete from public.echeance where user_id = $1 and source_key in ($2, $3)'
      using v_msg.user_id, 'email:' || v_msg.message_key, 'event:' || coalesce(v_msg.event_id::text, '-');
  end if;
  if v_msg.process_id is not null then
    delete from public.company_process p
     where p.id = v_msg.process_id and p.user_id = v_msg.user_id and p.updated_at = p.created_at;
  end if;
  update public.mail_message m set fate = 'undone', application_id = null, candidates = '{}',
         event_id = null, process_id = null, before = null, created_application = null,
         created_opportunity = null, updated_at = now()
   where m.id = p_id;
  delete from public.application a where a.id = v_app.id;
  if v_msg.created_opportunity is not null then
    delete from public.opportunity o
     where o.id = v_msg.created_opportunity and o.added_by = v_msg.user_id
       and not exists (select 1 from public.application a where a.opportunity_id = o.id);
  end if;
  select * into v_msg from public.mail_message m where m.id = p_id;
  return v_msg;
end $function$;

-- Export des données du compte (141, 223, 227) : plus les tables retirées.
CREATE OR REPLACE FUNCTION public.kairo_account_export_catalog()
 RETURNS TABLE(schema_name text, table_name text, section text, account_column text, exported boolean, keep_columns text[], drop_columns text[], page_rows integer, reason text)
 LANGUAGE sql
 STABLE  -- comme la 241 : lit le catalogue (to_regclass)
 SET search_path TO ''
AS $function$
  select v.s, v.t,
         coalesce(v.section, case when v.s = 'public' then v.t else v.s || '.' || v.t end),
         a.col, v.exported, v.keep,
         -- Colonne de compte toujours retirée (une liste blanche ne la contient pas).
         case when v.keep is null then coalesce(v.drop, '{}') || a.col end,
         coalesce(v.page_rows, 1000), v.reason
  from (values
    -- Candidatures, suivi
    ('public', 'application', null, true, null, null, null, 'Tes candidatures : statut, pièces préparées, notes, prochaine action.'),
    ('public', 'application_event', null, true, null, null, null, 'Les étapes datées de tes candidatures.'),
    ('public', 'application_official_form', null, true, null, null, null, 'Le formulaire officiel retenu pour une candidature.'),
    ('public', 'activity', null, true, null, null, null, 'Le fil des actions sur tes candidatures.'),
    ('public', 'todo', null, true, null, null, null, 'Ta liste À faire.'),
    ('public', 'echeance', null, true, null, null, null, 'Tes échéances (tests, entretiens, rendus).'),
    ('public', 'pipeline_pref', null, true, null, null, null, 'Tes réglages du tableau de suivi.'),
    ('public', 'levier', null, true, null, null, null, 'Tes leviers (actions pour décrocher un poste).'),
    -- Profil, réglages, abonnement
    ('public', 'profile', null, true, null, null, null, 'Ton profil de recherche.'),
    ('public', 'mcp_preference', null, true, null, null, null, 'Ton réglage de confirmation des écritures par Claude (MCP).'),
    ('public', 'signup_attribution', null, true, null, null, null, 'Le lien par lequel tu es arrivé sur Kairo.'),
    ('public', 'subscription', null, true,
       array['plan', 'status', 'current_period_end', 'trial_end', 'cancel_at_period_end', 'cancel_at'], null, null,
       'Ton abonnement : formule, statut et dates (sans les identifiants Stripe).'),
    -- Offres
    ('public', 'opportunity', 'offers_added', true,
       array['id', 'space', 'kind', 'title', 'company', 'location', 'remote', 'url', 'description',
             'salary_min', 'salary_max', 'currency', 'source', 'posted_at', 'deadline', 'scraped_at',
             'starts_at', 'ends_at', 'requirements', 'apply_limit', 'apply_limit_quote', 'expired_at',
             'expired_reason', 'reapply_wait', 'reapply_quote', 'form_questions'], null, null,
       'Les offres que tu as ajoutées toi-même (leurs champs lisibles, sans les colonnes internes du catalogue).'),
    ('public', 'opportunity_merge_log', 'offers_merged', true, null, null, null,
       'Tes offres ajoutées à la main puis fusionnées avec la même annonce du catalogue (copie de ta version).'),
    ('public', 'opportunity_user', 'offer_notes', true, null, null, null,
       'La lecture de chaque offre pour ton compte : note, raison, éligibilité, alertes.'),
    ('public', 'source_request', null, true, null, null, null, 'Les pages carrières que tu as demandé d''ajouter.'),
    -- Entreprises
    ('public', 'company_follow', null, true, null, null, null, 'Les entreprises que tu suis.'),
    ('public', 'company_process', null, true, null, null, null, 'Les entreprises où tu es en process.'),
    ('public', 'company_target', null, true, null, null, null, 'Tes entreprises cibles.'),
    ('public', 'company_reapply', null, true, null, null, null, 'Les délais de recandidature que tu as fixés.'),
    ('public', 'company_apply_rule', null, true, null, null, null, 'Tes règles de candidature par entreprise.'),
    -- Profil candidat
    ('public', 'apply_profile', null, true, null, null, null, 'Ton profil candidat (les faits de tes dossiers de candidature).'),
    -- Mon CV
    ('public', 'cv_line', null, true, null, null, null, 'Les lignes de ton CV et leurs propositions.'),
    ('public', 'cv_answer', null, true, null, null, null, 'Tes réponses aux questions de Mon CV.'),
    ('public', 'cv_adaptation', null, true, null, null, null, 'Tes CV adaptés à une offre, avis du jury compris.'),
    ('public', 'cv_base_revision', null, true, null, null, null, 'L''historique des changements de ton CV de base.'),
    ('public', 'cv_interview', null, true, null, null, null, 'Les questions d''entretien tirées de ton CV, par candidature.'),
    ('public', 'cv_line_chat', null, true, null, null, null, 'Les fiches de discussion de tes lignes de CV.'),
    ('public', 'cv_line_message', null, true, null, null, null, 'Les messages de discussion de tes lignes de CV.'),
    -- Entretiens et entraînement
    ('public', 'interview', null, true, null, null, null, 'Tes entretiens.'),
    ('public', 'interview_exercise', null, true, null, null, null, 'Les exercices de tes entretiens et de tes espaces.'),
    ('public', 'interview_answer', null, true, null, null, null, 'Tes réponses enregistrées aux exercices.'),
    ('public', 'interview_attempt', null, true, null, null, null, 'Tes essais chronométrés.'),
    ('public', 'interview_review', null, true, null, null, null, 'Tes révisions d''exercices.'),
    ('public', 'interview_tag', null, true, null, null, null, 'Les étiquettes de tes exercices.'),
    ('public', 'interview_resource', null, true, null, null, null, 'Les ressources liées à tes entretiens.'),
    ('public', 'interview_file', null, true, null, null, null, 'Les captures de tes entretiens (fichiers dans « files »).'),
    ('public', 'training_review', null, true, null, null, null, 'Ta répétition espacée : chaque réponse notée et sa prochaine date.'),
    ('public', 'subject_course', null, true, null, null, null, 'Tes cours : ce que tu as écrit sur chaque sujet de tes entretiens.'),
    ('public', 'subject_course_entry', null, true, null, null, null, 'Les ajouts datés à tes cours.'),
    ('public', 'subject_cv_line', null, true, null, null, null, 'Les lignes de ton CV que tu as reliées à un sujet.'),
    ('public', 'practice_variant', null, true, null, null, null, 'Les variantes d''exercices générées pour toi.'),
    ('public', 'prep_entry', null, true, null, null, null, 'Tes ajouts privés de préparation par entreprise.'),
    ('public', 'prep_plan', null, true, null, null, null, 'Tes plans de préparation.'),
    ('public', 'prep_plan_item', null, true, null, null, null, 'Les lignes de tes plans de préparation.'),
    ('public', 'prep_session', null, true, null, null, null, 'Tes séances de préparation faites.'),
    ('public', 'prep_attempt', null, true, null, null, null, 'Tes essais sur les exercices de préparation.'),
    ('public', 'prep_practice', null, true, null, null, null, 'Tes tests sur les exercices de préparation.'),
    -- Veille compétences (Leviers)
    ('public', 'skill_post', null, true, null, null, null, 'Ta veille compétences : fiches, cibles, captures.'),
    ('public', 'skill_post_image_inbox', null, true, null, null, 1,
       'Les captures de veille envoyées par Claude et pas encore rangées (image en hexadécimal, une par page).'),
    -- Courrier
    ('public', 'mail_message', null, true, null, null, null, 'La lecture de tes courriels de candidature (Courrier).'),
    -- Liste blanche : la table porte le jeton scellé (177), une colonne ajoutée plus tard ne sort pas d'office.
    ('public', 'mail_gmail', null, true,
       array['address', 'connected_at', 'backfill_since', 'backfill_until', 'backfill_done_at', 'backfill_read',
             'backfill_found', 'error', 'reconnect', 'updated_at', 'incident_started_at', 'incident_notified_at'],
       null, null,
       'Ta connexion Gmail : adresse et état (sans le jeton d''accès).'),
    ('public', 'mail_inbound', null, true, null, array['token', 'confirm_code'], null,
       'Ton adresse de transfert du Courrier : état et compteurs (sans son jeton secret).'),
    -- Recherche en labo
    ('public', 'lab_contact', null, true, null, null, null, 'Tes contacts de laboratoire.'),
    ('public', 'lab_paper', null, true, null, null, null, 'Les publications de tes contacts de laboratoire.'),
    ('public', 'lab_draft', null, true, null, null, null, 'Tes brouillons de message aux laboratoires.'),
    -- Réseau
    ('reseau', 'person', null, true, null, array['search_tsv'], null, 'Les personnes de ton réseau.'),
    ('reseau', 'organization', null, true, null, null, null, 'Les organisations de ton réseau.'),
    ('reseau', 'organization_alias', null, true, null, null, null, 'Les autres noms de ces organisations.'),
    ('reseau', 'person_organization', null, true, null, null, null, 'Qui travaille ou a étudié où.'),
    ('reseau', 'person_link', null, true, null, null, null, 'Les liens entre personnes.'),
    ('reseau', 'person_group', null, true, null, null, null, 'Tes groupes de personnes.'),
    ('reseau', 'person_group_member', null, true, null, null, null, 'Qui est dans quel groupe.'),
    ('reseau', 'interaction', null, true, null, array['search_tsv'], null, 'Tes échanges avec ton réseau.'),
    ('reseau', 'fact', null, true, null, array['search_tsv'], null, 'Ce que tu as noté sur les personnes.'),
    ('reseau', 'reminder', null, true, null, null, null, 'Tes rappels de relance.'),
    ('reseau', 'carnet_entry', null, true, null, null, null, 'Ton carnet de contacts importé (LinkedIn…).'),
    ('reseau', 'self_tie', null, true, null, null, null, 'Tes propres liens : écoles, entreprises, villes.'),
    -- Écartés : secrets
    ('public', 'apply_profile_secret', null, false, null, null, null,
       'Tes réponses sensibles, chiffrées par le serveur : elles ne sortent jamais en clair. Sur demande écrite.'),
    ('public', 'mail_gmail_revoke', null, false, null, null, null,
       'Jeton Gmail en attente de révocation chez Google : un secret.'),
    -- Journaux des calculs faits pour toi (droit d'accès) : sans les colonnes du serveur qui les traite
    ('public', 'llm_job', null, true, null, array['worker'], null,
       'Les calculs d''IA demandés pour ton compte : ce qui a été envoyé, ce qui est revenu.'),
    ('public', 'llm_usage', null, true, null, null, null, 'Chaque appel d''IA fait pour ton compte : date, modèle, volume, coût.'),
    ('public', 'apply_job', null, true, null, array['worker', 'heartbeat_at'], null,
       'Les dossiers préparés et essayés dans le cloud, et leur résultat.'),
    ('public', 'mcp_task', null, true, null, null, null, 'Les tâches longues demandées par Claude (MCP) et leur issue.'),
    ('public', 'mail_gmail_ever', null, true, null, null, null, 'La date de ta première connexion Gmail.'),
    -- Écartés : réglages et files purement techniques
    ('public', 'llm_quota', null, false, null, null, null, 'Plafond interne de dépense d''IA du compte (réglage d''exploitation).'),
    ('public', 'mail_inbound_queue', null, false, null, null, null,
       'File technique des courriels transférés avant leur lecture ; la lecture est dans le Courrier.'),
    ('public', 'mail_source', null, false, null, null, null, 'Curseur technique de synchronisation du Courrier.'),
    ('public', 'mcp_undo', null, false, null, null, null,
       'Copies de 7 jours pour annuler une écriture de Claude ; l''état actuel est dans les sections.'),
    ('public', 'rate_limit_counter', null, false, null, null, null, 'Compteur interne des limites d''usage.'),
    ('public', 'kairo_internal_account', null, false, null, null, null,
       'Marqueur interne d''exploitation (compte de test ou de service).'),
    -- Exploitation : l'administration du propriétaire (241, lignes portées ici pour que la 234 appliquée après la 241 les garde)
    ('public', 'account_block', null, false, null, null, null,
       'Suspension d''accès décidée par l''exploitant ; elle est dite à l''écran quand elle s''applique.'),
    ('public', 'mcp_usage_daily', null, false, null, null, null,
       'Compteur interne des appels de Claude (MCP) par jour, pour l''exploitation.')
  ) as v(s, t, section, exported, keep, drop, page_rows, reason)
  cross join lateral (
    select case when v.t = 'opportunity' then 'added_by' when v.s = 'reseau' then 'owner_id' else 'user_id' end as col
  ) a
  -- Seulement les tables présentes : juste avant comme après la 241 (account_block, mcp_usage_daily).
  where to_regclass(pg_catalog.quote_ident(v.s) || '.' || pg_catalog.quote_ident(v.t)) is not null
$function$;

-- ---------------------------------------------------------------------------------------
-- 2. Déclencheur du copilote sur les candidatures (121), sessions des extensions
-- ---------------------------------------------------------------------------------------
drop trigger if exists copilot_run_close_with_application on public.application;

-- Sessions des extensions appairées (ce que faisait `copilot_pairing_revoke`, pour toutes).
delete from auth.sessions s
 using public.copilot_pairing p
 where p.session_id is not null
   and s.id = p.session_id
   and s.user_id = p.user_id;

-- ---------------------------------------------------------------------------------------
-- 3. Vue, tables et fonctions du copilote
-- ---------------------------------------------------------------------------------------
drop view if exists public.copilot_first_try;

-- Elles rendent une ligne de leur table (type) : avant les tables.
drop function if exists public.copilot_mark_submitted(uuid, text);
drop function if exists public.copilot_task_claim(text, text);

drop table if exists
  public.copilot_field_outcome,
  public.copilot_task,
  public.copilot_answer,
  public.copilot_dossier,
  public.copilot_run,
  public.copilot_batch,
  public.copilot_pairing,
  public.attestation_choice,
  public.attestation_wording;

drop function if exists public.copilot_run_close_with_application();
drop function if exists public.copilot_run_guard();
drop function if exists public.copilot_task_daily_cap();
drop function if exists public.copilot_task_backend_guard();
drop function if exists public.copilot_task_enqueue(uuid, text, jsonb);
drop function if exists public.copilot_answer_cap();
drop function if exists public.copilot_pairing_start(text, text);
drop function if exists public.copilot_pairing_redeem(text, text);
drop function if exists public.copilot_pairing_bind(uuid, uuid);
drop function if exists public.copilot_pairing_revoke(uuid);
drop function if exists public.copilot_pairing_close();
drop function if exists public.copilot_session_revoked();
drop function if exists public.attestation_owner_defaults();

-- ---------------------------------------------------------------------------------------
-- 4. Règle d'abus sans objet
-- ---------------------------------------------------------------------------------------
delete from public.rate_limit_rule where scope = 'copilot_batch';

commit;

-- Retour arrière de 249 (transcription d'un entretien, réponses de référence).
-- EFFACE les transcriptions, leurs moments et les réponses de référence (les exercices et les
-- réponses de la personne restent : ils vivent dans les tables de la 142). L'app et le MCP
-- retombent seuls sur la fiche d'avant. Les jobs `interview_reference` passés restent au
-- journal : le type reste permis dans `llm_job_kind_check` (l'enlever refuserait ces lignes).
update public.llm_job set status = 'failed', last_error = 'retour arrière 249', finished_at = now()
 where kind = 'interview_reference' and status in ('queued', 'waiting', 'running');
drop function if exists public.interview_reference_work(uuid, integer);
drop function if exists public.interview_reference_request(uuid[], boolean);
drop function if exists public.interview_reference_enqueue(uuid);
drop table if exists public.interview_reference;
drop table if exists public.interview_moment;
drop table if exists public.interview_transcript;
delete from public.rate_limit_rule where scope = 'interview_reference';

-- Le catalogue d'export reprend le corps de la 241.
create or replace function public.kairo_account_export_catalog()
returns table (
  schema_name    text,
  table_name     text,
  section        text,
  account_column text,
  exported       boolean,
  keep_columns   text[],
  drop_columns   text[],
  page_rows      integer,
  reason         text
)
language sql
stable
set search_path = ''
as $$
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
    -- Copilote de candidature
    ('public', 'apply_profile', null, true, null, null, null, 'Ton profil candidat (les faits de tes dossiers de candidature).'),
    ('public', 'copilot_answer', null, true, null, null, null, 'Les réponses retenues par le copilote.'),
    ('public', 'attestation_choice', null, true, null, null, null, 'Tes choix pour les attestations des formulaires.'),
    ('public', 'attestation_wording', null, true, null, null, null, 'Les formulations d''attestation que tu as confirmées.'),
    ('public', 'copilot_batch', null, true, null, null, null, 'Tes séries de formulaires préparés par le copilote.'),
    ('public', 'copilot_run', null, true, null, null, null, 'Chaque passage du copilote sur un formulaire.'),
    ('public', 'copilot_dossier', null, true, null, null, null, 'Les dossiers préparés par le copilote, par mois.'),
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
    ('public', 'copilot_pairing', null, false, null, null, null,
       'Empreintes d''appairage de l''extension : un secret de connexion, sans valeur hors de Kairo.'),
    ('public', 'mail_gmail_revoke', null, false, null, null, null,
       'Jeton Gmail en attente de révocation chez Google : un secret.'),
    -- Journaux des calculs faits pour toi (droit d'accès) : sans les colonnes du serveur qui les traite
    ('public', 'llm_job', null, true, null, array['worker'], null,
       'Les calculs d''IA demandés pour ton compte : ce qui a été envoyé, ce qui est revenu.'),
    ('public', 'llm_usage', null, true, null, null, null, 'Chaque appel d''IA fait pour ton compte : date, modèle, volume, coût.'),
    ('public', 'apply_job', null, true, null, array['worker', 'heartbeat_at'], null,
       'Les dossiers préparés et essayés dans le cloud, et leur résultat.'),
    ('public', 'copilot_task', null, true, null, array['worker', 'heartbeat_at'], null,
       'Les tâches du copilote faites pour toi et leur résultat.'),
    ('public', 'copilot_field_outcome', null, true, null, null, null,
       'Ce que le copilote a observé champ par champ (rempli, vérifié, corrigé par toi).'),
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
    -- Exploitation : l'administration du propriétaire (241)
    ('public', 'account_block', null, false, null, null, null,
       'Suspension d''accès décidée par l''exploitant ; elle est dite à l''écran quand elle s''applique.'),
    ('public', 'mcp_usage_daily', null, false, null, null, null,
       'Compteur interne des appels de Claude (MCP) par jour, pour l''exploitation.')
  ) as v(s, t, section, exported, keep, drop, page_rows, reason)
  cross join lateral (
    select case when v.t = 'opportunity' then 'added_by' when v.s = 'reseau' then 'owner_id' else 'user_id' end as col
  ) a
  -- 241 : juste avant comme après la 234 (tables du copilote retirées).
  where to_regclass(pg_catalog.quote_ident(v.s) || '.' || pg_catalog.quote_ident(v.t)) is not null
$$;

revoke all on function public.kairo_account_export_catalog() from public, anon, authenticated;

notify pgrst, 'reload schema';

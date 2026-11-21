-- 223 — Export des données du compte, complet (18/11/2026). La 141 ne lisait que 26 tables : rien
-- de ce qui est venu après (Entretiens, Mon CV, Courrier, Leviers, Entraînement, Labos…). Et son
-- fichier d'un seul tenant ne passait plus : le compte du propriétaire a 40 000 notes d'offres
-- (≈ 39 Mo de JSON), une réponse de fonction Vercel s'arrête à 4,5 Mo.
--
-- Trois fonctions :
--   * `kairo_account_export_catalog()` — la décision, table par table : toute table qui porte une
--     colonne de compte y figure, exportée ou écartée, avec sa raison. Le test
--     `scraper/tests/test_account_export_db.py` échoue dès qu'une table nouvelle n'y est pas.
--     Privée : seules les deux fonctions ci-dessous la lisent.
--   * `kairo_account_export()` — le manifeste (format `kairo-export-2`) : le compte, chaque
--     section et son nombre de lignes, ce qui ne sort pas et pourquoi, les fichiers déposés (tous
--     les buckets, dossier du compte). Trois fois par jour au plus (règle `account_export` de la 071).
--   * `kairo_account_export_page(section, after, limit)` — les lignes d'une section, par pages
--     de 1 000 au plus, dans l'ordre de la clé primaire (curseur, pas d'OFFSET). Ouverte après un
--     manifeste (compteur `account_export` du compte, moins de deux jours) : un garde-fou d'usage,
--     pas une frontière — elle ne rend que les lignes du compte appelant. Le bouton de l'app
--     assemble le fichier dans le navigateur.
-- Écarté seulement : les secrets (jetons, empreintes, réponses chiffrées) et quelques compteurs ou
-- curseurs d'exploitation ; les journaux des calculs faits pour le compte sortent (droit d'accès).
-- Toujours `auth.uid()`, jamais un compte en paramètre ; pas de `kairo_paywall_guard` (droit
-- d'accès, comme la 141 ; le manifeste n'écrit que son compteur) ; colonne de compte retirée de
-- chaque ligne. Fonctions SECURITY DEFINER : elles lisent aussi des colonnes que l'API cache au
-- compte (`grant select (col)`), d'où une liste blanche pour le catalogue partagé `opportunity`.
-- Le manifeste change de forme (kairo-export-1 → 2) : appliquer, puis déployer l'app aussitôt
-- (l'app d'avant téléchargerait le manifeste seul). Retour arrière :
-- supabase/rollback/223_account_export_complete_down.sql.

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
immutable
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
    ('public', 'apply_profile', null, true, null, null, null, 'Ton profil candidat et tes réponses du copilote.'),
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
       'Les envois préparés par le copilote dans le cloud et leur résultat.'),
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
       'Marqueur interne d''exploitation (compte de test ou de service).')
  ) as v(s, t, section, exported, keep, drop, page_rows, reason)
  cross join lateral (
    select case when v.t = 'opportunity' then 'added_by' when v.s = 'reseau' then 'owner_id' else 'user_id' end as col
  ) a
$$;

revoke all on function public.kairo_account_export_catalog() from public, anon, authenticated;

-- Le manifeste. Le compteur `account_export` posé ici ouvre les pages.
create or replace function public.kairo_account_export()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_sections jsonb := '[]'::jsonb;
  v_rows bigint;
  c record;
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'Session requise.';
  end if;
  if not (select r.allowed from public.rate_limit_hit('account_export') r) then
    raise exception using errcode = '54000',
      message = 'Trois exports par jour au plus : réessaie demain.';
  end if;
  for c in select * from public.kairo_account_export_catalog() k where k.exported order by k.section loop
    execute format('select count(*) from %I.%I where %I = $1', c.schema_name, c.table_name, c.account_column)
      into v_rows using v_uid;
    v_sections := v_sections || jsonb_build_object(
      'section', c.section, 'table', c.schema_name || '.' || c.table_name,
      'rows', v_rows, 'page_rows', c.page_rows, 'about', c.reason);
  end loop;
  return jsonb_build_object(
    'format', 'kairo-export-2',
    'exported_at', now(),
    'account', (select jsonb_build_object('id', u.id, 'email', u.email, 'created_at', u.created_at)
                  from auth.users u where u.id = v_uid),
    'sections', v_sections,
    'not_exported', (select coalesce(jsonb_agg(jsonb_build_object(
                        'table', k.schema_name || '.' || k.table_name, 'reason', k.reason)
                        order by k.schema_name, k.table_name), '[]'::jsonb)
                       from public.kairo_account_export_catalog() k where not k.exported),
    -- Les fichiers déposés, dans tous les buckets : le premier niveau du chemin est le compte (règle de
    -- chaque bucket, 050 à 222). La route de l'app en fait des liens signés.
    'files', (select coalesce(jsonb_agg(jsonb_build_object(
                 'bucket', o.bucket_id, 'name', o.name, 'created_at', o.created_at)
                 order by o.bucket_id, o.name), '[]'::jsonb)
                from storage.objects o
               where (storage.foldername(o.name))[1] = v_uid::text)
  );
end
$$;
revoke all on function public.kairo_account_export() from public, anon;
grant execute on function public.kairo_account_export() to authenticated;

-- Une page d'une section : les lignes du compte appelant, dans l'ordre de la clé primaire, par
-- curseur (`p_after` = la clé de la dernière ligne reçue, rendue en `next`). Pas d'OFFSET : sur les
-- 40 000 notes du propriétaire, la 40e page relisait les 39 000 lignes d'avant (4 s, mesuré le 18/11),
-- le curseur la lit par l'index (≈ 40 ms).
drop function if exists public.kairo_account_export_page(text, integer, integer);
create or replace function public.kairo_account_export_page(p_section text, p_after text[], p_limit integer)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  c record;
  v_rel regclass;
  v_keys text[];
  v_types text[];
  v_order text;
  v_order_desc text;
  v_key_text text;
  v_after text := '';
  v_row text;
  v_cols text[];
  v_limit integer;
  v_rows jsonb;
  v_last text[];
  v_count integer;
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'Session requise.';
  end if;
  -- Ouverte par un manifeste récent (même compteur que lui, qui ne s'efface pas avant sa fenêtre
  -- suivante) : deux jours au plus, de quoi finir un export lancé juste avant minuit (UTC).
  if not exists (
    select 1 from public.rate_limit_counter r
     where r.user_id = v_uid and r.scope = 'account_export' and r.hits > 0
       and r.window_start > now() - interval '2 days'
  ) then
    raise exception using errcode = '42501', message = 'Export non commencé : lance l''export depuis Réglages.';
  end if;
  select * into c from public.kairo_account_export_catalog() k where k.section = p_section and k.exported;
  if not found then
    raise exception using errcode = '22023', message = format('Export : section inconnue « %s ».', left(p_section, 80));
  end if;
  v_rel := format('%I.%I', c.schema_name, c.table_name)::regclass;
  if not exists (select 1 from pg_catalog.pg_index i where i.indrelid = v_rel and i.indisprimary) then
    raise exception using errcode = '55000', message = format('Export : %s sans clé primaire.', v_rel);
  end if;

  -- La clé du curseur : la clé primaire sans la colonne de compte (toujours le compte appelant).
  select coalesce(array_agg(a.attname::text order by array_position(i.indkey, a.attnum)), '{}'),
         coalesce(array_agg(pg_catalog.format_type(a.atttypid, a.atttypmod) order by array_position(i.indkey, a.attnum)), '{}')
    into v_keys, v_types
    from pg_catalog.pg_index i
    join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
   where i.indrelid = v_rel and i.indisprimary and a.attname <> c.account_column;

  if cardinality(v_keys) = 0 then
    -- Clé primaire = le compte : une ligne au plus, une seule page.
    if p_after is not null then return jsonb_build_object('rows', '[]'::jsonb, 'next', null); end if;
    v_order := format('t.%I', c.account_column);
    v_order_desc := v_order;
    v_key_text := '';
  else
    select string_agg(format('t.%I', k), ', ' order by n), string_agg(format('t.%I desc', k), ', ' order by n),
           string_agg(format('t.%I::text', k), ', ' order by n)
      into v_order, v_order_desc, v_key_text
      from unnest(v_keys) with ordinality u(k, n);
    if p_after is not null then
      if cardinality(p_after) <> cardinality(v_keys) then
        raise exception using errcode = '22023', message = 'Export : curseur invalide.';
      end if;
      -- Les types viennent du catalogue de Postgres, les valeurs restent des paramètres ($4).
      select format(' and (%s) > (%s)', v_order,
                    string_agg(format('$4[%s]::%s', n, v_types[n]), ', ' order by n))
        into v_after
        from generate_series(1, cardinality(v_keys)) n;
    end if;
  end if;

  if c.keep_columns is not null then
    v_row := '(select jsonb_object_agg(e.key, e.value) from jsonb_each(to_jsonb(t)) e where e.key = any ($3))';
    v_cols := c.keep_columns;
  else
    v_row := 'to_jsonb(t) - $3';
    v_cols := c.drop_columns;
  end if;
  v_limit := least(greatest(coalesce(p_limit, c.page_rows), 1), c.page_rows);

  execute format(
    'with p as (select * from %s t where t.%I = $1%s order by %s limit $2) '
    'select coalesce((select jsonb_agg(%s order by %s) from p t), ''[]''::jsonb), '
    '       (select array[%s]::text[] from p t order by %s limit 1), '
    '       (select count(*)::integer from p)',
    v_rel, c.account_column, v_after, v_order, v_row, v_order, v_key_text, v_order_desc)
    into v_rows, v_last, v_count
    using v_uid, v_limit, v_cols, p_after;
  return jsonb_build_object(
    'rows', v_rows,
    'next', case when v_count = v_limit and cardinality(v_keys) > 0 then to_jsonb(v_last) end);
end
$$;
revoke all on function public.kairo_account_export_page(text, text[], integer) from public, anon;
grant execute on function public.kairo_account_export_page(text, text[], integer) to authenticated;

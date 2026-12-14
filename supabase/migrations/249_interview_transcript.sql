-- =============================================================================
-- 249 — Transcription d'un entretien et réponses de référence (14/12/2026, chantier
--   « entretien-transcription », plan `docs/plans/entretien-transcription.md` ; vocabulaire :
--   CONTEXT.md › Entretien).
--
--   interview_transcript   une Transcription : l'enregistrement d'un entretien mis par écrit par une
--                          app d'écoute (source `copilote`). `lines` = les Répliques nettoyées, celles
--                          de l'écran ; `raw` = l'export d'origine ENTIER, jamais montré à l'écran, lu
--                          par les LLM (outil MCP `entretien`) et rendu par l'export du compte ;
--                          `summary` = le Compte rendu. Un document : écrit d'un coup, jamais retouché ;
--   interview_moment       un Moment de la Transcription (une plage de Répliques) : une question posée
--                          — rattachée à son exercice — ou un passage sans question (présentation du
--                          poste, échange, fin). Les Répliques d'un exercice = celles de ses Moments ;
--   interview_reference    la Réponse de référence d'un exercice, écrite par le worker (jamais par la
--                          personne : la sienne est `interview_answer`). Une par exercice ;
--   interview_reference_request(exercices, refaire)   demande ces réponses : abonnement requis,
--                          exercices du compte, 60 par appel, cadence bornée ;
--   interview_reference_work(compte, limite)          ce que le worker lit pour les écrire : la
--                          question, jamais la réponse de la personne, ses notes ni la transcription ;
--   llm_job                le type `interview_reference` (propriétaire → `claude-cli`, autre compte →
--                          `sdk`, quota et plafonds vérifiés par le worker AVANT l'appel).
--
-- RLS par compte `(select auth.uid())`, politique RESTRICTIVE `paywall` (140) sur les trois tables :
-- une Réponse de référence ne se lit que par un compte abonné (ou le propriétaire). Clés étrangères
-- composées (entretien, compte) comme la 142. Un exercice supprimé rend son Moment à la
-- Transcription (`exercise_id` nul), sa Réponse de référence part avec lui.
-- Le catalogue d'export (223, dernier corps : 241) gagne les trois tables, rien d'autre n'y change.
-- ADDITIVE : trois tables, quatre fonctions, un type de job. Rejouable. Suppose 142, 140, 241.
-- À appliquer AVANT le déploiement de l'app (sans elle, la fiche d'un entretien se lit comme avant).
-- Retour arrière : supabase/rollback/249_interview_transcript_down.sql.
-- =============================================================================

create table if not exists public.interview_transcript (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null default auth.uid() references auth.users(id) on delete cascade,
  interview_id     uuid not null,
  source           text not null constraint interview_transcript_source_check check (source in ('copilote')),
  source_ref       text constraint interview_transcript_ref_check check (source_ref is null or char_length(source_ref) <= 160),
  started_at       timestamptz not null,
  duration_seconds int not null constraint interview_transcript_duration_check check (duration_seconds between 0 and 86400),
  -- [{ "at": secondes depuis le début, "who": "me" | "them" | "unknown", "text": … }]
  lines            jsonb not null
                   constraint interview_transcript_lines_check
                   check (jsonb_typeof(lines) = 'array' and jsonb_array_length(lines) between 1 and 5000
                          and octet_length(lines::text) <= 1048576),
  -- { "points": [{ "text", "at" }], "next": [], "open": [] } : `at` = où la transcription le dit
  summary          jsonb not null default '{}'::jsonb
                   constraint interview_transcript_summary_check
                   check (jsonb_typeof(summary) = 'object' and octet_length(summary::text) <= 65536),
  raw              jsonb not null
                   constraint interview_transcript_raw_check check (octet_length(raw::text) <= 1048576),
  import_key       text constraint interview_transcript_import_key_check
                   check (import_key is null or import_key ~ '^[A-Za-z0-9][A-Za-z0-9._:-]{0,159}$'),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint interview_transcript_id_interview_user unique (id, interview_id, user_id),
  constraint interview_transcript_interview_fkey foreign key (interview_id, user_id)
    references public.interview (id, user_id) on delete cascade,
  constraint interview_transcript_import_key unique (user_id, import_key)
);

comment on table public.interview_transcript is
  'Transcriptions d''entretiens (249) : répliques nettoyées, compte rendu, et l''export d''origine entier (jamais à l''écran).';

create index if not exists interview_transcript_interview on public.interview_transcript (interview_id, started_at);
create index if not exists interview_transcript_user on public.interview_transcript (user_id);

create table if not exists public.interview_moment (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  interview_id  uuid not null,
  transcript_id uuid not null,
  exercise_id   uuid,
  kind          text not null constraint interview_moment_kind_check check (kind in ('question', 'pitch', 'exchange', 'close')),
  title         text not null constraint interview_moment_title_check check (btrim(title) <> '' and char_length(title) <= 200),
  -- Première et dernière réplique (rang dans `lines`, à partir de 0), comprises.
  from_line     int not null constraint interview_moment_from_check check (from_line between 0 and 4999),
  to_line       int not null constraint interview_moment_to_check check (to_line between 0 and 4999),
  created_at    timestamptz not null default now(),
  constraint interview_moment_range_check check (to_line >= from_line),
  constraint interview_moment_transcript_fkey foreign key (transcript_id, interview_id, user_id)
    references public.interview_transcript (id, interview_id, user_id) on delete cascade,
  constraint interview_moment_exercise_fkey foreign key (exercise_id, interview_id, user_id)
    references public.interview_exercise (id, interview_id, user_id) on delete set null (exercise_id),
  constraint interview_moment_start unique (transcript_id, from_line)
);

comment on table public.interview_moment is
  'Moments d''une transcription (249) : une plage de répliques, rattachée à son exercice quand c''est une question posée.';

create index if not exists interview_moment_interview on public.interview_moment (interview_id);
create index if not exists interview_moment_exercise on public.interview_moment (exercise_id) where exercise_id is not null;
create index if not exists interview_moment_user on public.interview_moment (user_id);

create table if not exists public.interview_reference (
  exercise_id  uuid primary key,
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  status       text not null default 'queued' constraint interview_reference_status_check check (status in ('queued', 'ready', 'failed')),
  body         text constraint interview_reference_body_check check (body is null or char_length(body) <= 12000),
  error        text constraint interview_reference_error_check
               check (error is null or error in ('error', 'closed', 'quota', 'cap', 'paywall')),
  retry_at     timestamptz,
  model        text constraint interview_reference_model_check check (model is null or char_length(model) <= 80),
  requested_at timestamptz not null default now(),
  ready_at     timestamptz,
  constraint interview_reference_ready_check check (status <> 'ready' or body is not null),
  constraint interview_reference_exercise_fkey foreign key (exercise_id, user_id)
    references public.interview_exercise (id, user_id) on delete cascade
);

comment on table public.interview_reference is
  'Réponses de référence des exercices d''entretien (249) : écrites par le worker, jamais la réponse de la personne.';

create index if not exists interview_reference_user on public.interview_reference (user_id);
create index if not exists interview_reference_queued on public.interview_reference (user_id, requested_at) where status = 'queued';

-- --- RLS, paywall, droits, plafonds ---------------------------------------------------------------

alter table public.interview_transcript enable row level security;
alter table public.interview_moment     enable row level security;
alter table public.interview_reference  enable row level security;

drop policy if exists interview_transcript_own on public.interview_transcript;
create policy interview_transcript_own on public.interview_transcript for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists interview_moment_own on public.interview_moment;
create policy interview_moment_own on public.interview_moment for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists interview_reference_own on public.interview_reference;
create policy interview_reference_own on public.interview_reference for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists paywall on public.interview_transcript;
create policy paywall on public.interview_transcript as restrictive for all to authenticated
  using ((select public.kairo_has_access())) with check ((select public.kairo_has_access()));
drop policy if exists paywall on public.interview_moment;
create policy paywall on public.interview_moment as restrictive for all to authenticated
  using ((select public.kairo_has_access())) with check ((select public.kairo_has_access()));
drop policy if exists paywall on public.interview_reference;
create policy paywall on public.interview_reference as restrictive for all to authenticated
  using ((select public.kairo_has_access())) with check ((select public.kairo_has_access()));

revoke all on public.interview_transcript from public, anon, authenticated, service_role;
revoke all on public.interview_moment     from public, anon, authenticated, service_role;
revoke all on public.interview_reference  from public, anon, authenticated, service_role;
-- Une transcription et ses moments s'importent et s'effacent ; ils ne se réécrivent pas.
grant select, insert, delete on public.interview_transcript to authenticated;
grant select, insert, delete on public.interview_moment to authenticated;
-- La personne lit et efface ; seule la RPC demande, seul le worker écrit.
grant select, delete on public.interview_reference to authenticated;
grant select on public.interview_reference to service_role;
grant update (status, body, error, retry_at, model, ready_at) on public.interview_reference to service_role;

drop trigger if exists interview_transcript_cap on public.interview_transcript;
create trigger interview_transcript_cap before insert on public.interview_transcript
  for each row execute function public.interview_row_cap('100');
drop trigger if exists interview_moment_cap on public.interview_moment;
create trigger interview_moment_cap before insert on public.interview_moment
  for each row execute function public.interview_row_cap('3000');

drop trigger if exists interview_transcript_touch on public.interview_transcript;
create trigger interview_transcript_touch before update on public.interview_transcript
  for each row execute function public.touch_updated_at();

-- --- le type de job `interview_reference` (même règle que la 177) -----------------------------------

do $$
declare
  v_def   text;
  v_kinds text[];
begin
  select pg_get_constraintdef(c.oid) into v_def
    from pg_constraint c
   where c.conrelid = 'public.llm_job'::regclass and c.conname = 'llm_job_kind_check';
  select coalesce(array_agg(distinct k), '{}') into v_kinds
    from (
      select m[1] as k from regexp_matches(coalesce(v_def, ''), '''([a-z_]+)''', 'g') as m
      union
      select btrim(x) from regexp_matches(coalesce(v_def, ''), '\{([a-z_,]+)\}') as b,
                           unnest(string_to_array(b[1], ',')) as x
    ) found
   where k ~ '^[a-z_]+$';
  if v_def is not null and cardinality(v_kinds) = 0 then
    raise exception 'llm_job_kind_check illisible, rien n''est réécrit : %', v_def;
  end if;
  if not ('interview_reference' = any (v_kinds)) then
    v_kinds := array(select distinct k from unnest(v_kinds || array['interview_reference']) k order by k);
    alter table public.llm_job drop constraint if exists llm_job_kind_check;
    execute format('alter table public.llm_job add constraint llm_job_kind_check check (kind = any (array[%s]::text[]))',
                   (select string_agg(quote_literal(k), ', ' order by k) from unnest(v_kinds) k));
  end if;
end $$;

insert into public.rate_limit_rule (scope, max_hits, window_seconds, note) values
  ('interview_reference', 60, 3600, 'Entretiens : demandes de réponses de référence (249)')
on conflict (scope) do nothing;

-- Le job du compte : un seul ouvert (index de la 018), il vide la file de ses demandes.
create or replace function public.interview_reference_enqueue(p_user uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  select id into v_id from public.llm_job
   where user_id = p_user and kind = 'interview_reference' and status in ('queued', 'waiting', 'running')
   limit 1;
  if v_id is not null then
    return v_id;
  end if;
  begin
    insert into public.llm_job (user_id, kind, backend, payload)
    values (p_user, 'interview_reference',
            case when p_user = public.kairo_owner_id() then 'claude-cli' else 'sdk' end,
            '{}'::jsonb)
    returning id into v_id;
  exception when unique_violation then
    select id into v_id from public.llm_job
     where user_id = p_user and kind = 'interview_reference' and status in ('queued', 'waiting', 'running')
     limit 1;
  end;
  return v_id;
end $$;
revoke all on function public.interview_reference_enqueue(uuid) from public, anon, authenticated;

-- Rend le nombre de réponses mises en file. Une réponse déjà prête ou déjà en file n'est pas
-- redemandée (sauf `p_again` pour une réponse prête : « Refaire » ; l'ancienne reste lisible jusqu'à
-- ce que la nouvelle soit écrite).
create or replace function public.interview_reference_request(p_exercises uuid[], p_again boolean default false)
returns integer
language plpgsql security definer set search_path = '' as $$
declare
  v_uid   uuid := auth.uid();
  v_ids   uuid[] := array(select distinct x from unnest(coalesce(p_exercises, '{}')) as x where x is not null);
  v_count integer;
begin
  if v_uid is null then
    raise exception 'interview_reference_request : session requise' using errcode = '42501';
  end if;
  -- Kairo est payant (140) : la RPC passe outre la RLS, la règle `paywall` ne la retiendrait pas.
  if not public.kairo_has_access() then
    raise exception 'Abonnement Kairo requis : abonne-toi pour continuer.' using errcode = '42501', hint = 'interview_reference:paywall';
  end if;
  if cardinality(v_ids) not between 1 and 60 then
    raise exception 'interview_reference_request : de 1 à 60 exercices' using errcode = '22023', hint = 'interview_reference:count';
  end if;
  if (select count(*) from public.interview_exercise e where e.user_id = v_uid and e.id = any (v_ids)) <> cardinality(v_ids) then
    raise exception 'interview_reference_request : exercice inconnu' using errcode = '22023', hint = 'interview_reference:unknown';
  end if;
  if not (select allowed from public.rate_limit_hit('interview_reference')) then
    raise exception 'interview_reference_request : trop de demandes, réessaie plus tard' using errcode = '54000', hint = 'interview_reference:rate';
  end if;

  insert into public.interview_reference as r (exercise_id, user_id, status, requested_at)
  select x, v_uid, 'queued', clock_timestamp() from unnest(v_ids) as x
  on conflict (exercise_id) do update
     set status = 'queued', requested_at = excluded.requested_at, error = null, retry_at = null
   where r.user_id = v_uid
     and (r.status = 'failed' or (r.status = 'ready' and coalesce(p_again, false)));
  get diagnostics v_count = row_count;
  -- Une demande restée en file sans job (worker coupé) repart aussi.
  if exists (select 1 from public.interview_reference q where q.user_id = v_uid and q.status = 'queued') then
    perform public.interview_reference_enqueue(v_uid);
  end if;
  return v_count;
end $$;
revoke all on function public.interview_reference_request(uuid[], boolean) from public, anon;
grant execute on function public.interview_reference_request(uuid[], boolean) to authenticated;

-- Ce que le worker lit (service_role, qui n'a aucun droit sur les tables d'entretien) : la question.
create or replace function public.interview_reference_work(p_user uuid, p_limit integer default 1)
returns table (
  exercise_id uuid, requested_at timestamptz, company text, role text, interview_title text,
  interview_kind text, title text, format text, space text, statement text, rules text[],
  signature text, starter_code text, oral_prompt text
)
language sql stable security definer set search_path = '' as $$
  select r.exercise_id, r.requested_at, i.company, i.role, i.title, i.kind, e.title, e.format, e.space,
         e.statement, e.rules, e.signature, e.starter_code, e.oral_prompt
    from public.interview_reference r
    join public.interview_exercise e on e.id = r.exercise_id and e.user_id = r.user_id
    join public.interview i on i.id = e.interview_id and i.user_id = e.user_id
   where r.user_id = p_user and r.status = 'queued'
   order by r.requested_at, e.position
   limit least(greatest(coalesce(p_limit, 1), 1), 60)
$$;
revoke all on function public.interview_reference_work(uuid, integer) from public, anon, authenticated;
grant execute on function public.interview_reference_work(uuid, integer) to service_role;

-- --- l'export du compte : les trois tables ------------------------------------------------------------
-- Corps en prod au 15/12 (241, phrases de la 234), trois lignes de plus.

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
    ('public', 'interview_transcript', null, true, null, null, null, 'Les transcriptions de tes entretiens : texte nettoyé, compte rendu et export d''origine.'),
    ('public', 'interview_moment', null, true, null, null, null, 'Les moments de tes transcriptions.'),
    ('public', 'interview_reference', null, true, null, null, null, 'Les réponses de référence écrites par Kairo pour tes exercices.'),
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

-- Retour arrière de 234_retrait_copilote.sql.
--
-- 1. La STRUCTURE du copilote telle qu'elle était à la 233 (tables, séquence, vue, fonctions,
--    déclencheurs, politiques, droits), extraite de la base de répétition par
--    `pg_restore -L` sur un `pg_dump --schema-only` (aucun texte réécrit à la main).
-- 2. Les quatre fonctions que la 234 réécrit, dans leur définition d'avant.
-- 3. La règle d'abus `copilot_batch`.
-- Les DONNÉES ne reviennent pas avec ce fichier : les recharger ensuite depuis la sauvegarde
-- `--data-only` prise juste avant la 234 (docs/retrait-copilote/INVENTAIRE.md § Base).

begin;

-- Comme pg_restore : corps des fonctions vérifiés à l'appel, pas à la création (ordre du dump).
set local check_function_bodies = false;

-- ---------------------------------------------------------------------------------------
-- 1. Structure du copilote (233)
-- ---------------------------------------------------------------------------------------
--
-- PostgreSQL database dump
--


-- Dumped from database version 17.11 (Homebrew)
-- Dumped by pg_dump version 17.11 (Homebrew)


--
-- Name: attestation_owner_defaults(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.attestation_owner_defaults() RETURNS boolean
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare
  v_written int;
begin
  if auth.uid() is null or not public.kairo_is_owner() then
    return false;
  end if;
  if not exists (select 1 from public.attestation_choice c where c.user_id = auth.uid()) then
    -- Première ouverture : les onze types.
    insert into public.attestation_choice (user_id, type, choice)
    select auth.uid(), t, 'check'
      from unnest(array['truthfulness','privacy_notice','data_processing','data_retention','talent_pool',
                        'marketing','background_check','criminal_record','sanctions','non_compete',
                        'acknowledgment']) as t;
    return true;
  end if;
  -- Règles déjà posées (les dix de la 083) : seul le onzième type, s'il n'a pas encore de ligne.
  insert into public.attestation_choice (user_id, type, choice)
  values (auth.uid(), 'acknowledgment', 'check')
  on conflict (user_id, type) do nothing;
  get diagnostics v_written = row_count;
  return v_written > 0;
end;
$$;


--
-- Name: copilot_answer_cap(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.copilot_answer_cap() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  -- Remplacer une réponse déjà là n'ajoute rien : ce déclencheur part aussi pour un
  -- « insert … on conflict do update » (c'est ce que fait l'app), il ne doit pas le refuser.
  if exists (
    select 1 from public.copilot_answer a
     where a.user_id = new.user_id and a.scope = new.scope and a.question = new.question
  ) then
    return new;
  end if;
  if (select count(*) from public.copilot_answer a where a.user_id = new.user_id) >= 500 then
    raise exception 'copilot_answer : 500 réponses retenues au plus par compte'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;




--
-- Name: copilot_run; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.copilot_run (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid DEFAULT auth.uid() NOT NULL,
    batch_id uuid,
    application_id uuid NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    state text DEFAULT 'queued'::text NOT NULL,
    blocked_reason text,
    provider text,
    form_url text,
    step_index integer DEFAULT 0 NOT NULL,
    step_count integer,
    survey jsonb,
    counts jsonb,
    client jsonb,
    heartbeat_at timestamp with time zone,
    submit_clicked_at timestamp with time zone,
    submitted_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT copilot_run_blocked_reason_check CHECK ((blocked_reason = ANY (ARRAY['login_required'::text, 'posting_closed'::text, 'no_form'::text, 'needs_permission'::text, 'unsupported'::text, 'error'::text]))),
    CONSTRAINT copilot_run_check CHECK (((state = 'blocked'::text) = (blocked_reason IS NOT NULL))),
    CONSTRAINT copilot_run_client_check CHECK (((client IS NULL) OR (octet_length((client)::text) <= 2048))),
    CONSTRAINT copilot_run_counts_check CHECK (((counts IS NULL) OR (octet_length((counts)::text) <= 2048))),
    CONSTRAINT copilot_run_form_url_check CHECK (((form_url IS NULL) OR ((form_url ~ '^https://'::text) AND (char_length(form_url) <= 2048)))),
    CONSTRAINT copilot_run_provider_check CHECK ((provider = ANY (ARRAY['greenhouse'::text, 'lever'::text, 'ashby'::text, 'workday'::text, 'smartrecruiters'::text, 'generic'::text]))),
    CONSTRAINT copilot_run_state_check CHECK ((state = ANY (ARRAY['queued'::text, 'opening'::text, 'reading'::text, 'resolving'::text, 'filling'::text, 'review'::text, 'unconfirmed'::text, 'submitted'::text, 'blocked'::text, 'interrupted'::text, 'abandoned'::text]))),
    CONSTRAINT copilot_run_step_count_check CHECK (((step_count IS NULL) OR ((step_count >= 1) AND (step_count <= 30)))),
    CONSTRAINT copilot_run_step_index_check CHECK ((step_index >= 0)),
    CONSTRAINT copilot_run_survey_check CHECK (((survey IS NULL) OR (octet_length((survey)::text) <= 524288)))
);


--
-- Name: TABLE copilot_run; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.copilot_run IS 'Remplissage d''un formulaire par le copilote, pour une candidature. Aucune réponse ici : elles sont dans application.dossier.';


--
-- Name: copilot_mark_submitted(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.copilot_mark_submitted(p_run uuid, p_note text DEFAULT NULL::text) RETURNS public.copilot_run
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare
  v_run public.copilot_run;
  v_now timestamptz := now();
begin
  select * into v_run from public.copilot_run where id = p_run for update;
  if not found then
    raise exception using errcode = '42501', message = 'Remplissage introuvable.';
  end if;
  if v_run.state = 'submitted' then
    return v_run;
  end if;
  if v_run.state not in ('review','unconfirmed') then
    raise exception using errcode = 'P0001',
      message = 'Ce remplissage n''en est pas à l''envoi.';
  end if;
  perform set_config('kairo.copilot_submit', '1', true);
  update public.copilot_run
     set state = 'submitted', submitted_at = v_now,
         submit_clicked_at = coalesce(submit_clicked_at, v_now)
   where id = p_run
   returning * into v_run;
  perform set_config('kairo.copilot_submit', '', true);
  update public.application
     set status = 'applied', applied_at = (v_now at time zone 'UTC')::date,
         apply_status = 'submitted', submitted_at = v_now, apply_error = null,
         current_step = 'sent', next_action = 'Relancer dans 10 jours',
         next_due_at = v_now + interval '10 days', updated_at = v_now
   where id = v_run.application_id;
  insert into public.application_event (application_id, step, occurred_at, source, note)
  values (v_run.application_id, 'sent', v_now, 'copilot',
          left(coalesce(p_note, 'Envoyée par toi, formulaire rempli avec le copilote'), 300));
  insert into public.activity (application_id, type, content)
  values (v_run.application_id, 'status_change', 'Candidature envoyée (copilote)');
  return v_run;
end $$;


--
-- Name: copilot_pairing_bind(uuid, uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.copilot_pairing_bind(p_pairing_id uuid, p_session_id uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  update public.copilot_pairing p set session_id = p_session_id, connected_at = now()
   where p.id = p_pairing_id and p.redeemed_at is not null
     and p.session_id is null and p.revoked_at is null;
  return found;
end;
$$;


--
-- Name: copilot_pairing_close(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.copilot_pairing_close() RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare
  v_claim text := auth.jwt() ->> 'session_id';
  v_id uuid;
begin
  if v_claim is null or v_claim !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return false;
  end if;
  select p.id into v_id from public.copilot_pairing p
   where p.session_id = v_claim::uuid and p.user_id = auth.uid() and p.revoked_at is null;
  if not found then
    return false;
  end if;
  return public.copilot_pairing_revoke(v_id);
end;
$_$;


--
-- Name: copilot_pairing_redeem(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.copilot_pairing_redeem(p_selector text, p_verifier_hash text) RETURNS TABLE(pairing_id uuid, user_id uuid, email text)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v public.copilot_pairing%rowtype;
begin
  select * into v from public.copilot_pairing p
   where p.selector = p_selector and p.redeemed_at is null and p.revoked_at is null
   for update;
  if not found then
    return;
  end if;
  if v.expires_at <= now() or v.attempts >= 5 then
    return;
  end if;
  if p_verifier_hash is distinct from v.verifier_hash then
    update public.copilot_pairing p set attempts = p.attempts + 1 where p.id = v.id;
    return;
  end if;
  update public.copilot_pairing p set redeemed_at = now() where p.id = v.id;
  return query select v.id, v.user_id, u.email::text from auth.users u where u.id = v.user_id;
end;
$$;


--
-- Name: copilot_pairing_revoke(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.copilot_pairing_revoke(p_id uuid) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_user uuid := auth.uid();
  v_session uuid;
begin
  update public.copilot_pairing p set revoked_at = now()
   where p.id = p_id and p.user_id = v_user and p.revoked_at is null
   returning p.session_id into v_session;
  if not found then
    return false;
  end if;
  if v_session is not null then
    delete from auth.sessions s where s.id = v_session and s.user_id = v_user;
  end if;
  return true;
end;
$$;


--
-- Name: copilot_pairing_start(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.copilot_pairing_start(p_selector text, p_verifier_hash text) RETURNS TABLE(id uuid, expires_at timestamp with time zone)
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $_$
declare
  v_user uuid := auth.uid();
  v_id uuid;
  v_expires timestamptz := now() + interval '5 minutes';
begin
  if v_user is null then
    raise exception 'copilot_pairing : aucun compte connecté' using errcode = '42501';
  end if;
  if p_selector is null or p_selector !~ '^[0-9A-HJKMNP-TV-Z]{3}$'
     or p_verifier_hash is null or p_verifier_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'copilot_pairing : code mal formé' using errcode = '22023';
  end if;
  -- Un code ne se demande que depuis le site : la session d'une extension (même déconnectée)
  -- ne peut pas s'en fabriquer une autre, qui survivrait à sa propre déconnexion.
  if exists (select 1 from public.copilot_pairing p
              where p.session_id::text = lower(auth.jwt() ->> 'session_id')) then
    raise exception 'copilot_pairing : un code se demande depuis Kairo, pas depuis l''extension' using errcode = '42501';
  end if;
  -- Dix codes par heure et par compte : personne n'en demande autant à la main.
  if (select count(*) from public.copilot_pairing p
       where p.user_id = v_user and p.created_at > now() - interval '1 hour') >= 10 then
    raise exception 'copilot_pairing : trop de codes demandés, réessaie plus tard' using errcode = 'P0001';
  end if;
  -- Un seul code vivant par compte : le précédent tombe. Et les codes expirés de tous
  -- libèrent leur début ; ceux jamais utilisés disparaissent au bout d'un jour.
  update public.copilot_pairing p set revoked_at = now()
   where p.redeemed_at is null and p.revoked_at is null
     and (p.user_id = v_user or p.expires_at <= now());
  delete from public.copilot_pairing p
   where p.redeemed_at is null and p.expires_at < now() - interval '1 day';

  insert into public.copilot_pairing (user_id, selector, verifier_hash, expires_at)
  values (v_user, p_selector, p_verifier_hash, v_expires)
  returning copilot_pairing.id into v_id;
  return query select v_id, v_expires;
end;
$_$;


--
-- Name: copilot_run_close_with_application(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.copilot_run_close_with_application() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  if new.status is not distinct from old.status or new.status = 'saved' then
    return new;
  end if;
  update public.copilot_run
     set state = 'abandoned', blocked_reason = null
   where application_id = new.id
     and user_id = new.user_id
     and state not in ('submitted', 'abandoned');
  return new;
end $$;


--
-- Name: copilot_run_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.copilot_run_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare
  v_uid uuid := (select auth.uid());
begin
  new.updated_at := now();
  if tg_op = 'INSERT' then
    if v_uid is not null then
      new.user_id := v_uid;
      new.state := 'queued';
      new.blocked_reason := null;
      new.submit_clicked_at := null;
      new.submitted_at := null;
    end if;
    if not exists (select 1 from public.application a
                    where a.id = new.application_id and a.user_id = new.user_id) then
      raise exception using errcode = '42501', message = 'Candidature introuvable.';
    end if;
    if new.batch_id is not null and not exists (
         select 1 from public.copilot_batch b
          where b.id = new.batch_id and b.user_id = new.user_id) then
      raise exception using errcode = '42501', message = 'Lot introuvable.';
    end if;
    return new;
  end if;
  if new.user_id is distinct from old.user_id
     or new.application_id is distinct from old.application_id then
    raise exception using errcode = 'P0001',
      message = 'Un remplissage ne change ni de compte ni de candidature.';
  end if;
  if old.state in ('submitted','abandoned') and new.state is distinct from old.state then
    raise exception using errcode = 'P0001', message = 'Ce remplissage est terminé.';
  end if;
  -- « Envoyée » ne s'écrit que par copilot_mark_submitted (candidature, parcours et
  -- remplissage changent ensemble, ou pas du tout).
  if new.state = 'submitted' and old.state <> 'submitted'
     and coalesce(current_setting('kairo.copilot_submit', true), '') <> '1' then
    raise exception using errcode = 'P0001',
      message = 'Passe par copilot_mark_submitted pour marquer une candidature envoyée.';
  end if;
  return new;
end $$;


--
-- Name: copilot_session_revoked(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.copilot_session_revoked() RETURNS boolean
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
  select exists (
    select 1 from public.copilot_pairing p
     where p.revoked_at is not null
       and p.session_id::text = lower(auth.jwt() ->> 'session_id')
  );
$$;


--
-- Name: copilot_task_backend_guard(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.copilot_task_backend_guard() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  if new.backend = 'claude-cli' and new.user_id is distinct from public.kairo_owner_id() then
    raise exception 'copilot_task : le backend claude-cli est réservé au propriétaire';
  end if;
  if new.backend = 'sdk' and new.user_id = public.kairo_owner_id() then
    raise exception 'copilot_task : le propriétaire ne passe jamais par un backend facturé';
  end if;
  return new;
end $$;


--
-- Name: copilot_task; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.copilot_task (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    run_id uuid NOT NULL,
    kind text NOT NULL,
    backend text NOT NULL,
    status text DEFAULT 'queued'::text NOT NULL,
    input jsonb NOT NULL,
    result jsonb,
    attempts integer DEFAULT 0 NOT NULL,
    message text,
    worker text,
    heartbeat_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    started_at timestamp with time zone,
    finished_at timestamp with time zone,
    CONSTRAINT copilot_task_backend_check CHECK ((backend = ANY (ARRAY['claude-cli'::text, 'sdk'::text]))),
    CONSTRAINT copilot_task_input_check CHECK (((jsonb_typeof(input) = 'object'::text) AND (octet_length((input)::text) <= 262144))),
    CONSTRAINT copilot_task_kind_check CHECK ((kind = ANY (ARRAY['resolve'::text, 'draft'::text]))),
    CONSTRAINT copilot_task_status_check CHECK ((status = ANY (ARRAY['queued'::text, 'running'::text, 'done'::text, 'failed'::text, 'waiting'::text])))
);


--
-- Name: copilot_task_claim(text, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.copilot_task_claim(p_backend text, p_worker text) RETURNS SETOF public.copilot_task
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  update public.copilot_task
     set status = 'failed', finished_at = now(),
         message = 'Abandonnée après 3 tentatives.'
   where backend = p_backend and status = 'running' and attempts >= 3
     and heartbeat_at < now() - interval '2 minutes';
  return query
  update public.copilot_task t
     set status = 'running', worker = p_worker, attempts = t.attempts + 1,
         started_at = coalesce(t.started_at, now()), heartbeat_at = now()
   where t.id = (
     select c.id from public.copilot_task c
      where c.backend = p_backend
        and (c.status = 'queued'
             or (c.status = 'running' and c.heartbeat_at < now() - interval '2 minutes'))
      order by c.created_at
      limit 1
      for update skip locked)
  returning t.*;
end $$;


--
-- Name: copilot_task_daily_cap(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.copilot_task_daily_cap() RETURNS integer
    LANGUAGE sql IMMUTABLE
    AS $$ select 300 $$;


--
-- Name: copilot_task_enqueue(uuid, text, jsonb); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.copilot_task_enqueue(p_run uuid, p_kind text, p_input jsonb) RETURNS uuid
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  v_uid uuid := (select auth.uid());
  v_id  uuid;
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'Session requise.';
  end if;
  if not exists (select 1 from public.copilot_run r
                  where r.id = p_run and r.user_id = v_uid
                    and r.state not in ('submitted','abandoned')) then
    raise exception using errcode = '42501', message = 'Remplissage introuvable.';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text, 81));
  if (select count(*) from public.copilot_task
       where user_id = v_uid and created_at > now() - interval '24 hours')
     >= public.copilot_task_daily_cap() then
    raise exception using errcode = 'P0001',
      message = 'Trop de demandes aujourd''hui : réessaie demain.';
  end if;
  insert into public.copilot_task (user_id, run_id, kind, backend, input)
  values (v_uid, p_run, p_kind,
          case when v_uid = public.kairo_owner_id() then 'claude-cli' else 'sdk' end,
          p_input)
  returning id into v_id;
  return v_id;
end $$;


--
-- Name: attestation_choice; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.attestation_choice (
    user_id uuid DEFAULT auth.uid() NOT NULL,
    type text NOT NULL,
    choice text NOT NULL,
    decided_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT attestation_choice_choice_check CHECK ((choice = ANY (ARRAY['check'::text, 'leave'::text, 'ask'::text]))),
    CONSTRAINT attestation_choice_type_check CHECK ((type = ANY (ARRAY['truthfulness'::text, 'privacy_notice'::text, 'data_processing'::text, 'data_retention'::text, 'talent_pool'::text, 'marketing'::text, 'background_check'::text, 'criminal_record'::text, 'sanctions'::text, 'non_compete'::text, 'acknowledgment'::text])))
);


--
-- Name: attestation_wording; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.attestation_wording (
    user_id uuid DEFAULT auth.uid() NOT NULL,
    fingerprint text NOT NULL,
    label text NOT NULL,
    type text NOT NULL,
    checked_means text DEFAULT 'accept'::text NOT NULL,
    confirmed_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT attestation_wording_checked_means_check CHECK ((checked_means = ANY (ARRAY['accept'::text, 'refuse'::text]))),
    CONSTRAINT attestation_wording_fingerprint_check CHECK ((fingerprint ~ '^[0-9a-f]{24}$'::text)),
    CONSTRAINT attestation_wording_label_check CHECK (((char_length(label) >= 1) AND (char_length(label) <= 2000))),
    CONSTRAINT attestation_wording_type_check CHECK ((type = ANY (ARRAY['truthfulness'::text, 'privacy_notice'::text, 'data_processing'::text, 'data_retention'::text, 'talent_pool'::text, 'marketing'::text, 'background_check'::text, 'criminal_record'::text, 'sanctions'::text, 'non_compete'::text, 'acknowledgment'::text, 'other'::text])))
);


--
-- Name: copilot_answer; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.copilot_answer (
    user_id uuid DEFAULT auth.uid() NOT NULL,
    scope text DEFAULT ''::text NOT NULL,
    question text NOT NULL,
    label text NOT NULL,
    value jsonb NOT NULL,
    options jsonb,
    profile_key text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT copilot_answer_label_check CHECK ((((char_length(label) >= 1) AND (char_length(label) <= 500)) AND (label !~* '(authori[sz]|eligib\w* to work|(right|permit|permission|permitted|allowed|entitled) to work|legally (able|eligible|entitled|permitted|allowed)|work (permit|visa|status)|sponsor|\mvisa\M|citizen|nationalit|immigra|asylum|refugee|green card|residen(ce|cy|t) (permit|status)|permanent resident|passport|national id|social security|\mgender\M|\msexe?\M|pronoun|\m(fe)?male\M|\m(wo)?m[ae]n\M|non[- ]binary|transgender|lgbt|orientation|\mrace\M|ethnic|hispanic|latin[oax]\M|person of colou?r|minorit|underrepresent|\midentify as\M|veteran|military|disabilit|handicap|religio|marital|date of birth|birth ?date|\mage\M|pregnan|criminal|convict|felon|\meeo\M)'::text))),
    CONSTRAINT copilot_answer_options_check CHECK (((options IS NULL) OR ((jsonb_typeof(options) = 'array'::text) AND (octet_length((options)::text) <= 65536)))),
    CONSTRAINT copilot_answer_profile_key_check CHECK (((profile_key IS NULL) OR (profile_key ~ '^(education|employment|application)\.[a-z_]{1,40}$'::text))),
    CONSTRAINT copilot_answer_question_check CHECK (((char_length(question) >= 1) AND (char_length(question) <= 500))),
    CONSTRAINT copilot_answer_scope_check CHECK ((char_length(scope) <= 120)),
    CONSTRAINT copilot_answer_value_check CHECK (((octet_length((value)::text) <= 4096) AND (((jsonb_typeof(value) = 'string'::text) AND ((char_length((value #>> '{}'::text[])) >= 1) AND (char_length((value #>> '{}'::text[])) <= 2000))) OR ((jsonb_typeof(value) = 'array'::text) AND ((jsonb_array_length(value) >= 1) AND (jsonb_array_length(value) <= 50)) AND (NOT jsonb_path_exists(value, '$[*]?(@.type() != "string")'::jsonpath))))))
);


--
-- Name: TABLE copilot_answer; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.copilot_answer IS 'Copilote : réponses que la personne a demandé de retenir pour ses prochaines candidatures. Jamais une réponse sensible (diversité, droit au travail).';


--
-- Name: copilot_batch; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.copilot_batch (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid DEFAULT auth.uid() NOT NULL,
    label text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    closed_at timestamp with time zone,
    CONSTRAINT copilot_batch_label_check CHECK (((label IS NULL) OR (char_length(label) <= 80)))
);


--
-- Name: copilot_dossier; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.copilot_dossier (
    user_id uuid NOT NULL,
    application_id uuid NOT NULL,
    month date NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT copilot_dossier_month_check CHECK ((month = (date_trunc('month'::text, (month)::timestamp with time zone))::date))
);


--
-- Name: copilot_field_outcome; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.copilot_field_outcome (
    id bigint NOT NULL,
    user_id uuid DEFAULT auth.uid() NOT NULL,
    run_id uuid NOT NULL,
    field_key text NOT NULL,
    provider text,
    widget text,
    qtype text,
    class text,
    source text NOT NULL,
    confidence text,
    required boolean DEFAULT false NOT NULL,
    written boolean NOT NULL,
    verified boolean,
    final_same boolean,
    final_empty boolean,
    reviewed boolean,
    corrected_in text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT copilot_field_outcome_confidence_check CHECK ((confidence = ANY (ARRAY['high'::text, 'medium'::text, 'low'::text]))),
    CONSTRAINT copilot_field_outcome_corrected_in_check CHECK ((corrected_in = ANY (ARRAY['panel'::text, 'page'::text]))),
    CONSTRAINT copilot_field_outcome_field_key_check CHECK ((char_length(field_key) <= 200)),
    CONSTRAINT copilot_field_outcome_source_check CHECK ((source = ANY (ARRAY['profile'::text, 'memory'::text, 'alias'::text, 'rule'::text, 'llm'::text, 'page'::text, 'none'::text])))
);


--
-- Name: copilot_field_outcome_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.copilot_field_outcome ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.copilot_field_outcome_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: copilot_first_try; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.copilot_first_try WITH (security_invoker='true') AS
 SELECT o.user_id,
    o.provider,
    o.widget,
    o.source,
    count(*) FILTER (WHERE (o.final_empty IS FALSE)) AS sent_fields,
    count(*) FILTER (WHERE ((o.final_empty IS FALSE) AND o.written AND o.final_same)) AS right_first_time,
    count(*) FILTER (WHERE ((o.final_empty IS FALSE) AND (o.corrected_in IS NOT NULL))) AS corrected,
    count(*) FILTER (WHERE ((o.final_empty IS FALSE) AND (NOT o.written))) AS left_to_person,
    count(*) FILTER (WHERE (o.written AND (o.verified IS FALSE))) AS write_failed,
    count(*) FILTER (WHERE ((o.final_empty IS FALSE) AND o.written AND (o.confidence = ANY (ARRAY['medium'::text, 'low'::text])) AND (o.reviewed IS NOT TRUE))) AS sent_unreviewed
   FROM (public.copilot_field_outcome o
     JOIN public.copilot_run r ON (((r.id = o.run_id) AND (r.state = 'submitted'::text))))
  GROUP BY o.user_id, o.provider, o.widget, o.source;


--
-- Name: copilot_pairing; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.copilot_pairing (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    user_id uuid NOT NULL,
    selector text NOT NULL,
    verifier_hash text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    redeemed_at timestamp with time zone,
    session_id uuid,
    connected_at timestamp with time zone,
    revoked_at timestamp with time zone,
    CONSTRAINT copilot_pairing_selector_check CHECK ((selector ~ '^[0-9A-HJKMNP-TV-Z]{3}$'::text)),
    CONSTRAINT copilot_pairing_verifier_hash_check CHECK ((verifier_hash ~ '^[0-9a-f]{64}$'::text))
);


--
-- Name: TABLE copilot_pairing; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.copilot_pairing IS 'Appairage de l''extension du copilote : codes à usage unique (hachés) et extensions connectées. Aucun jeton ici.';


--
-- Name: attestation_choice attestation_choice_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attestation_choice
    ADD CONSTRAINT attestation_choice_pkey PRIMARY KEY (user_id, type);


--
-- Name: attestation_wording attestation_wording_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attestation_wording
    ADD CONSTRAINT attestation_wording_pkey PRIMARY KEY (user_id, fingerprint);


--
-- Name: copilot_answer copilot_answer_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.copilot_answer
    ADD CONSTRAINT copilot_answer_pkey PRIMARY KEY (user_id, scope, question);


--
-- Name: copilot_batch copilot_batch_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.copilot_batch
    ADD CONSTRAINT copilot_batch_pkey PRIMARY KEY (id);


--
-- Name: copilot_dossier copilot_dossier_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.copilot_dossier
    ADD CONSTRAINT copilot_dossier_pkey PRIMARY KEY (user_id, month, application_id);


--
-- Name: copilot_field_outcome copilot_field_outcome_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.copilot_field_outcome
    ADD CONSTRAINT copilot_field_outcome_pkey PRIMARY KEY (id);


--
-- Name: copilot_field_outcome copilot_field_outcome_run_id_field_key_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.copilot_field_outcome
    ADD CONSTRAINT copilot_field_outcome_run_id_field_key_key UNIQUE (run_id, field_key);


--
-- Name: copilot_pairing copilot_pairing_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.copilot_pairing
    ADD CONSTRAINT copilot_pairing_pkey PRIMARY KEY (id);


--
-- Name: copilot_run copilot_run_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.copilot_run
    ADD CONSTRAINT copilot_run_pkey PRIMARY KEY (id);


--
-- Name: copilot_task copilot_task_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.copilot_task
    ADD CONSTRAINT copilot_task_pkey PRIMARY KEY (id);


--
-- Name: copilot_batch_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX copilot_batch_user_idx ON public.copilot_batch USING btree (user_id, created_at DESC);


--
-- Name: copilot_field_outcome_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX copilot_field_outcome_user_idx ON public.copilot_field_outcome USING btree (user_id, created_at DESC);


--
-- Name: copilot_pairing_live_selector; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX copilot_pairing_live_selector ON public.copilot_pairing USING btree (selector) WHERE ((redeemed_at IS NULL) AND (revoked_at IS NULL));


--
-- Name: copilot_pairing_session_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX copilot_pairing_session_idx ON public.copilot_pairing USING btree (session_id) WHERE (session_id IS NOT NULL);


--
-- Name: copilot_pairing_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX copilot_pairing_user_idx ON public.copilot_pairing USING btree (user_id, created_at DESC);


--
-- Name: copilot_run_batch_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX copilot_run_batch_idx ON public.copilot_run USING btree (batch_id, "position");


--
-- Name: copilot_run_live_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX copilot_run_live_idx ON public.copilot_run USING btree (updated_at) WHERE (state = ANY (ARRAY['queued'::text, 'opening'::text, 'reading'::text, 'resolving'::text, 'filling'::text, 'review'::text]));


--
-- Name: copilot_run_one_live; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX copilot_run_one_live ON public.copilot_run USING btree (application_id) WHERE (state <> ALL (ARRAY['submitted'::text, 'abandoned'::text]));


--
-- Name: copilot_run_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX copilot_run_user_idx ON public.copilot_run USING btree (user_id, created_at DESC);


--
-- Name: copilot_task_one_resolve; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX copilot_task_one_resolve ON public.copilot_task USING btree (run_id) WHERE ((kind = 'resolve'::text) AND (status = ANY (ARRAY['queued'::text, 'running'::text, 'waiting'::text])));


--
-- Name: copilot_task_pick_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX copilot_task_pick_idx ON public.copilot_task USING btree (backend, status, created_at);


--
-- Name: copilot_task_run_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX copilot_task_run_idx ON public.copilot_task USING btree (run_id, created_at DESC);


--
-- Name: copilot_task_user_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX copilot_task_user_idx ON public.copilot_task USING btree (user_id, created_at DESC);


--
-- Name: copilot_answer copilot_answer_cap; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER copilot_answer_cap BEFORE INSERT ON public.copilot_answer FOR EACH ROW EXECUTE FUNCTION public.copilot_answer_cap();


--
-- Name: application copilot_run_close_with_application; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER copilot_run_close_with_application AFTER UPDATE OF status ON public.application FOR EACH ROW EXECUTE FUNCTION public.copilot_run_close_with_application();


--
-- Name: copilot_run copilot_run_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER copilot_run_guard BEFORE INSERT OR UPDATE ON public.copilot_run FOR EACH ROW EXECUTE FUNCTION public.copilot_run_guard();


--
-- Name: copilot_task copilot_task_backend_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER copilot_task_backend_guard BEFORE INSERT OR UPDATE OF backend, user_id ON public.copilot_task FOR EACH ROW EXECUTE FUNCTION public.copilot_task_backend_guard();


--
-- Name: copilot_task copilot_task_notify_insert; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER copilot_task_notify_insert AFTER INSERT ON public.copilot_task FOR EACH ROW WHEN ((new.status = ANY (ARRAY['queued'::text, 'waiting'::text]))) EXECUTE FUNCTION public.kairo_job_notify();


--
-- Name: copilot_task copilot_task_notify_update; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER copilot_task_notify_update AFTER UPDATE OF status ON public.copilot_task FOR EACH ROW WHEN (((new.status = ANY (ARRAY['queued'::text, 'waiting'::text])) AND (old.status IS DISTINCT FROM new.status))) EXECUTE FUNCTION public.kairo_job_notify();


--
-- Name: copilot_pairing paywall_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER paywall_guard BEFORE INSERT ON public.copilot_pairing FOR EACH ROW EXECUTE FUNCTION public.kairo_paywall_guard();


--
-- Name: copilot_task paywall_guard; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER paywall_guard BEFORE INSERT ON public.copilot_task FOR EACH ROW EXECUTE FUNCTION public.kairo_paywall_guard();


--
-- Name: attestation_choice attestation_choice_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attestation_choice
    ADD CONSTRAINT attestation_choice_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: attestation_wording attestation_wording_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.attestation_wording
    ADD CONSTRAINT attestation_wording_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: copilot_answer copilot_answer_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.copilot_answer
    ADD CONSTRAINT copilot_answer_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: copilot_batch copilot_batch_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.copilot_batch
    ADD CONSTRAINT copilot_batch_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: copilot_dossier copilot_dossier_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.copilot_dossier
    ADD CONSTRAINT copilot_dossier_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: copilot_field_outcome copilot_field_outcome_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.copilot_field_outcome
    ADD CONSTRAINT copilot_field_outcome_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.copilot_run(id) ON DELETE CASCADE;


--
-- Name: copilot_field_outcome copilot_field_outcome_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.copilot_field_outcome
    ADD CONSTRAINT copilot_field_outcome_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: copilot_pairing copilot_pairing_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.copilot_pairing
    ADD CONSTRAINT copilot_pairing_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: copilot_run copilot_run_application_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.copilot_run
    ADD CONSTRAINT copilot_run_application_id_fkey FOREIGN KEY (application_id) REFERENCES public.application(id) ON DELETE CASCADE;


--
-- Name: copilot_run copilot_run_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.copilot_run
    ADD CONSTRAINT copilot_run_batch_id_fkey FOREIGN KEY (batch_id) REFERENCES public.copilot_batch(id) ON DELETE SET NULL;


--
-- Name: copilot_run copilot_run_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.copilot_run
    ADD CONSTRAINT copilot_run_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: copilot_task copilot_task_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.copilot_task
    ADD CONSTRAINT copilot_task_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.copilot_run(id) ON DELETE CASCADE;


--
-- Name: copilot_task copilot_task_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.copilot_task
    ADD CONSTRAINT copilot_task_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: attestation_choice; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.attestation_choice ENABLE ROW LEVEL SECURITY;

--
-- Name: attestation_choice attestation_choice_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY attestation_choice_own ON public.attestation_choice TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid))) WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));


--
-- Name: attestation_wording; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.attestation_wording ENABLE ROW LEVEL SECURITY;

--
-- Name: attestation_wording attestation_wording_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY attestation_wording_own ON public.attestation_wording TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid))) WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));


--
-- Name: copilot_answer; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.copilot_answer ENABLE ROW LEVEL SECURITY;

--
-- Name: copilot_answer copilot_answer_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY copilot_answer_own ON public.copilot_answer TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid))) WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));


--
-- Name: copilot_batch; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.copilot_batch ENABLE ROW LEVEL SECURITY;

--
-- Name: copilot_batch copilot_batch_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY copilot_batch_own ON public.copilot_batch TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid))) WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));


--
-- Name: copilot_dossier; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.copilot_dossier ENABLE ROW LEVEL SECURITY;

--
-- Name: copilot_dossier copilot_dossier_own_read; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY copilot_dossier_own_read ON public.copilot_dossier FOR SELECT TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid)));


--
-- Name: copilot_field_outcome; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.copilot_field_outcome ENABLE ROW LEVEL SECURITY;

--
-- Name: copilot_field_outcome copilot_field_outcome_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY copilot_field_outcome_own ON public.copilot_field_outcome TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid))) WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));


--
-- Name: copilot_pairing; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.copilot_pairing ENABLE ROW LEVEL SECURITY;

--
-- Name: copilot_pairing copilot_pairing_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY copilot_pairing_own ON public.copilot_pairing FOR SELECT TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid)));


--
-- Name: copilot_run; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.copilot_run ENABLE ROW LEVEL SECURITY;

--
-- Name: copilot_run copilot_run_own; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY copilot_run_own ON public.copilot_run TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid))) WITH CHECK ((user_id = ( SELECT auth.uid() AS uid)));


--
-- Name: copilot_task; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.copilot_task ENABLE ROW LEVEL SECURITY;

--
-- Name: copilot_task copilot_task_self_select; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY copilot_task_self_select ON public.copilot_task FOR SELECT TO authenticated USING ((user_id = ( SELECT auth.uid() AS uid)));


--
-- Name: attestation_choice paywall; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY paywall ON public.attestation_choice AS RESTRICTIVE TO authenticated USING (( SELECT public.kairo_has_access() AS kairo_has_access)) WITH CHECK (( SELECT public.kairo_has_access() AS kairo_has_access));


--
-- Name: attestation_wording paywall; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY paywall ON public.attestation_wording AS RESTRICTIVE TO authenticated USING (( SELECT public.kairo_has_access() AS kairo_has_access)) WITH CHECK (( SELECT public.kairo_has_access() AS kairo_has_access));


--
-- Name: copilot_answer paywall; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY paywall ON public.copilot_answer AS RESTRICTIVE TO authenticated USING (( SELECT public.kairo_has_access() AS kairo_has_access)) WITH CHECK (( SELECT public.kairo_has_access() AS kairo_has_access));


--
-- Name: copilot_batch paywall; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY paywall ON public.copilot_batch AS RESTRICTIVE TO authenticated USING (( SELECT public.kairo_has_access() AS kairo_has_access)) WITH CHECK (( SELECT public.kairo_has_access() AS kairo_has_access));


--
-- Name: copilot_dossier paywall; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY paywall ON public.copilot_dossier AS RESTRICTIVE TO authenticated USING (( SELECT public.kairo_has_access() AS kairo_has_access)) WITH CHECK (( SELECT public.kairo_has_access() AS kairo_has_access));


--
-- Name: copilot_field_outcome paywall; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY paywall ON public.copilot_field_outcome AS RESTRICTIVE TO authenticated USING (( SELECT public.kairo_has_access() AS kairo_has_access)) WITH CHECK (( SELECT public.kairo_has_access() AS kairo_has_access));


--
-- Name: copilot_pairing paywall; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY paywall ON public.copilot_pairing AS RESTRICTIVE TO authenticated USING (( SELECT public.kairo_has_access() AS kairo_has_access)) WITH CHECK (( SELECT public.kairo_has_access() AS kairo_has_access));


--
-- Name: copilot_run paywall; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY paywall ON public.copilot_run AS RESTRICTIVE TO authenticated USING (( SELECT public.kairo_has_access() AS kairo_has_access)) WITH CHECK (( SELECT public.kairo_has_access() AS kairo_has_access));


--
-- Name: copilot_task paywall; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY paywall ON public.copilot_task AS RESTRICTIVE TO authenticated USING (( SELECT public.kairo_has_access() AS kairo_has_access)) WITH CHECK (( SELECT public.kairo_has_access() AS kairo_has_access));



-- Les droits par défaut du schéma (ALTER DEFAULT PRIVILEGES) viennent d'en donner à la création ;
-- on repart de zéro pour que les GRANT qui suivent rendent exactement ceux de la 233.
revoke all on function public.attestation_owner_defaults() from anon, authenticated, service_role;
revoke all on function public.copilot_answer_cap() from anon, authenticated, service_role;
revoke all on function public.copilot_mark_submitted(uuid, text) from anon, authenticated, service_role;
revoke all on function public.copilot_pairing_bind(uuid, uuid) from anon, authenticated, service_role;
revoke all on function public.copilot_pairing_close() from anon, authenticated, service_role;
revoke all on function public.copilot_pairing_redeem(text, text) from anon, authenticated, service_role;
revoke all on function public.copilot_pairing_revoke(uuid) from anon, authenticated, service_role;
revoke all on function public.copilot_pairing_start(text, text) from anon, authenticated, service_role;
revoke all on function public.copilot_run_close_with_application() from anon, authenticated, service_role;
revoke all on function public.copilot_run_guard() from anon, authenticated, service_role;
revoke all on function public.copilot_session_revoked() from anon, authenticated, service_role;
revoke all on function public.copilot_task_backend_guard() from anon, authenticated, service_role;
revoke all on function public.copilot_task_claim(text, text) from anon, authenticated, service_role;
revoke all on function public.copilot_task_daily_cap() from anon, authenticated, service_role;
revoke all on function public.copilot_task_enqueue(uuid, text, jsonb) from anon, authenticated, service_role;
revoke all on table public.attestation_choice, public.attestation_wording, public.copilot_answer, public.copilot_batch, public.copilot_dossier, public.copilot_field_outcome, public.copilot_first_try, public.copilot_pairing, public.copilot_run, public.copilot_task from public, anon, authenticated, service_role;
revoke all on sequence public.copilot_field_outcome_id_seq from public, anon, authenticated, service_role;

--
-- Name: FUNCTION attestation_owner_defaults(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.attestation_owner_defaults() FROM PUBLIC;
GRANT ALL ON FUNCTION public.attestation_owner_defaults() TO authenticated;


--
-- Name: FUNCTION copilot_answer_cap(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.copilot_answer_cap() FROM PUBLIC;
GRANT ALL ON FUNCTION public.copilot_answer_cap() TO service_role;


--
-- Name: TABLE copilot_run; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.copilot_run TO authenticated;
GRANT ALL ON TABLE public.copilot_run TO service_role;


--
-- Name: FUNCTION copilot_mark_submitted(p_run uuid, p_note text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.copilot_mark_submitted(p_run uuid, p_note text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.copilot_mark_submitted(p_run uuid, p_note text) TO authenticated;
GRANT ALL ON FUNCTION public.copilot_mark_submitted(p_run uuid, p_note text) TO service_role;


--
-- Name: FUNCTION copilot_pairing_bind(p_pairing_id uuid, p_session_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.copilot_pairing_bind(p_pairing_id uuid, p_session_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.copilot_pairing_bind(p_pairing_id uuid, p_session_id uuid) TO service_role;


--
-- Name: FUNCTION copilot_pairing_close(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.copilot_pairing_close() FROM PUBLIC;
GRANT ALL ON FUNCTION public.copilot_pairing_close() TO authenticated;
GRANT ALL ON FUNCTION public.copilot_pairing_close() TO service_role;


--
-- Name: FUNCTION copilot_pairing_redeem(p_selector text, p_verifier_hash text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.copilot_pairing_redeem(p_selector text, p_verifier_hash text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.copilot_pairing_redeem(p_selector text, p_verifier_hash text) TO service_role;


--
-- Name: FUNCTION copilot_pairing_revoke(p_id uuid); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.copilot_pairing_revoke(p_id uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION public.copilot_pairing_revoke(p_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.copilot_pairing_revoke(p_id uuid) TO service_role;


--
-- Name: FUNCTION copilot_pairing_start(p_selector text, p_verifier_hash text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.copilot_pairing_start(p_selector text, p_verifier_hash text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.copilot_pairing_start(p_selector text, p_verifier_hash text) TO authenticated;
GRANT ALL ON FUNCTION public.copilot_pairing_start(p_selector text, p_verifier_hash text) TO service_role;


--
-- Name: FUNCTION copilot_run_close_with_application(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.copilot_run_close_with_application() FROM PUBLIC;
GRANT ALL ON FUNCTION public.copilot_run_close_with_application() TO authenticated;
GRANT ALL ON FUNCTION public.copilot_run_close_with_application() TO service_role;


--
-- Name: FUNCTION copilot_run_guard(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.copilot_run_guard() FROM PUBLIC;
GRANT ALL ON FUNCTION public.copilot_run_guard() TO authenticated;
GRANT ALL ON FUNCTION public.copilot_run_guard() TO service_role;


--
-- Name: FUNCTION copilot_session_revoked(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.copilot_session_revoked() FROM PUBLIC;
GRANT ALL ON FUNCTION public.copilot_session_revoked() TO authenticated;
GRANT ALL ON FUNCTION public.copilot_session_revoked() TO service_role;


--
-- Name: FUNCTION copilot_task_backend_guard(); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.copilot_task_backend_guard() FROM PUBLIC;
GRANT ALL ON FUNCTION public.copilot_task_backend_guard() TO authenticated;
GRANT ALL ON FUNCTION public.copilot_task_backend_guard() TO service_role;


--
-- Name: TABLE copilot_task; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.copilot_task TO service_role;
GRANT SELECT ON TABLE public.copilot_task TO authenticated;


--
-- Name: FUNCTION copilot_task_claim(p_backend text, p_worker text); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.copilot_task_claim(p_backend text, p_worker text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.copilot_task_claim(p_backend text, p_worker text) TO service_role;


--
-- Name: FUNCTION copilot_task_daily_cap(); Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON FUNCTION public.copilot_task_daily_cap() TO anon;
GRANT ALL ON FUNCTION public.copilot_task_daily_cap() TO authenticated;
GRANT ALL ON FUNCTION public.copilot_task_daily_cap() TO service_role;


--
-- Name: FUNCTION copilot_task_enqueue(p_run uuid, p_kind text, p_input jsonb); Type: ACL; Schema: public; Owner: -
--

REVOKE ALL ON FUNCTION public.copilot_task_enqueue(p_run uuid, p_kind text, p_input jsonb) FROM PUBLIC;
GRANT ALL ON FUNCTION public.copilot_task_enqueue(p_run uuid, p_kind text, p_input jsonb) TO authenticated;
GRANT ALL ON FUNCTION public.copilot_task_enqueue(p_run uuid, p_kind text, p_input jsonb) TO service_role;


--
-- Name: TABLE attestation_choice; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.attestation_choice TO authenticated;
GRANT SELECT ON TABLE public.attestation_choice TO service_role;


--
-- Name: TABLE attestation_wording; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.attestation_wording TO authenticated;
GRANT SELECT ON TABLE public.attestation_wording TO service_role;


--
-- Name: TABLE copilot_answer; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE public.copilot_answer TO authenticated;
GRANT SELECT ON TABLE public.copilot_answer TO service_role;


--
-- Name: TABLE copilot_batch; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.copilot_batch TO authenticated;
GRANT ALL ON TABLE public.copilot_batch TO service_role;


--
-- Name: TABLE copilot_dossier; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.copilot_dossier TO service_role;
GRANT SELECT ON TABLE public.copilot_dossier TO authenticated;


--
-- Name: TABLE copilot_field_outcome; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.copilot_field_outcome TO service_role;
GRANT SELECT,INSERT ON TABLE public.copilot_field_outcome TO authenticated;


--
-- Name: SEQUENCE copilot_field_outcome_id_seq; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON SEQUENCE public.copilot_field_outcome_id_seq TO anon;
GRANT ALL ON SEQUENCE public.copilot_field_outcome_id_seq TO authenticated;
GRANT ALL ON SEQUENCE public.copilot_field_outcome_id_seq TO service_role;


--
-- Name: TABLE copilot_first_try; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.copilot_first_try TO authenticated;
GRANT ALL ON TABLE public.copilot_first_try TO service_role;


--
-- Name: TABLE copilot_pairing; Type: ACL; Schema: public; Owner: -
--

GRANT ALL ON TABLE public.copilot_pairing TO service_role;


--
-- Name: COLUMN copilot_pairing.id; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(id) ON TABLE public.copilot_pairing TO authenticated;


--
-- Name: COLUMN copilot_pairing.created_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(created_at) ON TABLE public.copilot_pairing TO authenticated;


--
-- Name: COLUMN copilot_pairing.expires_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(expires_at) ON TABLE public.copilot_pairing TO authenticated;


--
-- Name: COLUMN copilot_pairing.redeemed_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(redeemed_at) ON TABLE public.copilot_pairing TO authenticated;


--
-- Name: COLUMN copilot_pairing.connected_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(connected_at) ON TABLE public.copilot_pairing TO authenticated;


--
-- Name: COLUMN copilot_pairing.revoked_at; Type: ACL; Schema: public; Owner: -
--

GRANT SELECT(revoked_at) ON TABLE public.copilot_pairing TO authenticated;


--
-- PostgreSQL database dump complete
--

-- ---------------------------------------------------------------------------------------
-- 2. Fonctions réécrites par la 234, dans leur définition d'avant
-- ---------------------------------------------------------------------------------------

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
  runs as (
    select 'copilot'::text as channel,
           'fill'::text as step,
           coalesce(r.provider, f.offer_platform, 'unknown') as platform,
           case
             when r.state = 'submitted' then 'sent'
             when r.state in ('review', 'unconfirmed') then 'ready'
             when r.state = 'blocked' then 'blocked'
             when r.state = 'abandoned' then 'abandoned'
             else 'pending'
           end as outcome,
           case
             when r.state = 'blocked' then r.blocked_reason
             when r.state in ('queued', 'interrupted') then r.state
           end as reason,
           (r.counts is not null or r.state in ('review', 'unconfirmed', 'submitted')) as prepared
      from public.copilot_run r
      left join family f on f.application_id = r.application_id
     where r.created_at >= v_since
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
    from (select * from runs union all select * from jobs) x
   group by x.channel, x.step, x.platform, x.outcome, x.reason
   order by x.channel, x.platform, x.step, x.outcome, x.reason;
end;
$function$;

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
            or exists (select 1 from public.copilot_run r
                        where r.user_id = a.id and r.created_at >= a.created_at + interval '7 days')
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
    -- (165), entretien noté (142), formulaire officiel (112), copilote (080), envoi (050),
    -- échéance qui n'est pas celle de ce message (160).
    and not exists (select 1 from public.cv_interview x where x.application_id = v_app.id)
    and not exists (select 1 from public.interview x where x.application_id = v_app.id)
    and not exists (select 1 from public.application_official_form x where x.application_id = v_app.id)
    and not exists (select 1 from public.copilot_run x where x.application_id = v_app.id)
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

CREATE OR REPLACE FUNCTION public.kairo_account_export_catalog()
 RETURNS TABLE(schema_name text, table_name text, section text, account_column text, exported boolean, keep_columns text[], drop_columns text[], page_rows integer, reason text)
 LANGUAGE sql
 IMMUTABLE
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
$function$;

-- ---------------------------------------------------------------------------------------
-- 3. Règle d'abus
-- ---------------------------------------------------------------------------------------
insert into public.rate_limit_rule (scope, max_hits, window_seconds, note)
values ('copilot_batch', 60, 3600, 'Copilote : ouverture d''un remplissage (un clic par candidature)')
on conflict do nothing;

commit;

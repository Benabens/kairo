-- =============================================================================
-- 155 — Suivi par e-mail : les messages de recruteurs lus, leur effet, annulable
--       (idée #29 de Ben du 16/10/2026, brief du 20/10 ; décisions Q4-Q6 du 07/10,
--       docs/COPILOT-SPEC.md § 11.2 ; reprend le brouillon « 085 » jamais appliqué).
--
-- Un worker lit un message de recruteur (le Mac de Ben pour sa boîte Gmail, en lecture seule ;
-- le worker de la file pour une adresse de suivi, migration 156), le rattache à UNE candidature
-- du compte (domaine de l'employeur, nom ou alias explicite écrit dans le message — jamais par
-- ressemblance), le fait lire par le modèle (accusé, refus, test en ligne, entretien, offre,
-- autre) et vérifie la citation mot pour mot. Il remet ici ce qu'il a lu ; LA BASE décide du
-- sort du message d'après l'état réel de la candidature :
--
--   appliqué seul   refus, test en ligne, entretien : rattachement sûr, lecture sûre (citation
--                   vérifiée, expéditeur authentifié), candidature en cours, message pas plus
--                   ancien que sa dernière étape ; accusé de réception d'une candidature encore
--                   en Wishlist (Q6 : « accusé : toujours ») ;
--   à vérifier      tout le reste qui aurait un effet (dont toute offre) : la personne applique,
--                   choisit la candidature ou le type d'entretien, ou écarte ;
--   noté            « autre », accusé d'une candidature déjà envoyée, étape déjà notée ce jour-là.
--
-- L'effet (docs/adr/0002) :
--   - une étape de la timeline (`application_event`, source `email`, admise depuis la 022) : la
--     colonne du Pipeline suit, l'échéance d'un test est sur l'étape (`due_at`), la date d'un
--     entretien fixé est sa date (`occurred_at`) ;
--   - pour un test en ligne, un entretien ou une offre, l'ÉCHÉANCE dans la table `echeance` de
--     la page Échéances (migration 160, session agenda) : source `email`, clé
--     `email:<empreinte du message>` ; écrite seulement quand cette table existe (la 160 vient
--     après celle-ci), par SQL dynamique ;
--   - pour un test en ligne ou un entretien, « en process » posé sur l'entreprise (126) quand la
--     personne ne l'avait pas déjà fait.
-- Annuler retire l'étape et l'échéance, rend la candidature comme avant (si rien ne l'a touchée
-- depuis ; sinon elle se recalcule sur la dernière étape restante) et retire « en process »
-- s'il venait de ce message et n'a pas été retouché.
--
-- Ce qui est gardé d'un message : domaine de l'expéditeur, objet (200 caractères), date, la
-- citation (300), un lien https cité. JAMAIS le corps, ni l'adresse de l'expéditeur. L'empreinte
-- `message_key` (sha-256 de l'identifiant du message) sert au dédoublonnage.
--
--   mail_message      un message lu et son sort, par compte ; lu et effacé par la personne ;
--   mail_source       l'état de lecture d'une boîte, par compte (dernière lecture, erreur) ;
--   mail_candidates   (worker) les candidatures du compte et les clés de leur entreprise ;
--   mail_record       (worker) enregistre un message lu et pose son effet s'il est sûr ;
--   mail_apply        (personne) applique un message à vérifier ;
--   mail_dismiss      (personne) l'écarte ;
--   mail_undo         (personne) annule un effet posé ;
--   mail_seen         (worker) note la lecture d'une boîte (date, erreur courte) ;
--   mail_purge        (worker) efface le courrier de plus de 400 jours.
--
-- Suppose : tenancy (030-036), timeline (022), Réseau (024), en process (126). ADDITIVE : rien
-- d'existant n'est modifié. Rejouable. Sans elle, l'app tourne : pas de journal du courrier
-- (app/src/lib/mail-db.ts), le worker du Mac s'arrête en le disant.
-- Retour arrière : supabase/rollback/155_mail_tracking_down.sql.
-- =============================================================================

create table if not exists public.mail_message (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users(id) on delete cascade,
  channel        text not null constraint mail_message_channel_check
                 check (channel in ('gmail', 'forward')),
  message_key    text not null constraint mail_message_key_check
                 check (message_key ~ '^[0-9a-f]{64}$'),
  received_at    timestamptz not null,
  sender_domain  text not null constraint mail_message_sender_check
                 check (sender_domain ~ '^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$' and sender_domain like '%.%'),
  subject        text constraint mail_message_subject_check
                 check (subject is null or char_length(subject) <= 200),
  reading        text not null constraint mail_message_reading_check
                 check (reading in ('ack', 'rejection', 'assessment', 'interview', 'offer', 'other')),
  quote          text constraint mail_message_quote_check
                 check (quote is null or char_length(quote) between 1 and 300),
  -- La candidature : rattachement sûr. Sinon les candidatures possibles (la personne choisit).
  application_id uuid references public.application(id) on delete set null,
  candidates     uuid[] not null default '{}'
                 constraint mail_message_candidates_check check (cardinality(candidates) <= 10),
  -- L'effet : l'étape qu'il ajoute ; la date d'un entretien fixé (`step_day`, et `step_at` quand
  -- l'heure est dite) ; l'échéance d'un test en ligne ou d'une offre (`due_day`, `due_at`) ;
  -- durée et plateforme d'un test ; un lien https cité. Jours dans le fuseau du compte.
  step           text constraint mail_message_step_check
                 check (step is null or step in
                   ('sent', 'rejected', 'oa', 'phone_screen', 'tech_interview', 'final_round', 'replied', 'offer')),
  step_day       date,
  step_at        timestamptz,
  due_day        date,
  due_at         timestamptz,
  duration_min   integer constraint mail_message_duration_check
                 check (duration_min is null or duration_min between 1 and 1440),
  platform       text constraint mail_message_platform_check
                 check (platform is null or char_length(platform) between 1 and 120),
  link           text constraint mail_message_link_check
                 check (link is null or (link ~ '^https://[^\s<>"]+$' and char_length(link) <= 2000)),
  in_process     boolean not null default false,
  -- La lecture est-elle sûre aux yeux du worker (citation, expéditeur) ? Le reste, la base le juge.
  sure           boolean not null default false,
  fate           text not null constraint mail_message_fate_check
                 check (fate in ('applied', 'pending', 'noted', 'dismissed', 'undone')),
  decided_by     text constraint mail_message_decided_check
                 check (decided_by is null or decided_by in ('kairo', 'person')),
  -- Pourquoi c'est à vérifier : un code, que l'app dit en clair.
  why            text constraint mail_message_why_check
                 check (why is null or why in
                   ('ambiguous', 'sender', 'domain', 'reading', 'not_live', 'not_sent', 'stale', 'offer')),
  event_id       uuid references public.application_event(id) on delete set null,
  process_id     uuid references public.company_process(id) on delete set null,
  -- La candidature avant l'effet (pour l'annuler) et son `updated_at` juste après.
  before         jsonb,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  constraint mail_message_once unique (user_id, channel, message_key),
  -- Une lecture que Kairo applique SEUL porte sa preuve ; sans citation retrouvée, elle attend
  -- la personne (« à vérifier »), qui peut l'appliquer.
  constraint mail_message_quoted check (reading in ('ack', 'other') or quote is not null or decided_by is distinct from 'kairo'),
  constraint mail_message_applied_has_step check (fate <> 'applied' or step is not null)
);

create index if not exists mail_message_user_idx on public.mail_message (user_id, received_at desc);
create index if not exists mail_message_app_idx on public.mail_message (application_id) where application_id is not null;
create index if not exists mail_message_event_idx on public.mail_message (event_id) where event_id is not null;

comment on table public.mail_message is
  'Messages de recruteurs lus par Kairo (domaine, objet, date, citation — jamais le corps) et leur effet, annulable.';

create table if not exists public.mail_source (
  user_id    uuid not null references auth.users(id) on delete cascade,
  channel    text not null constraint mail_source_channel_check check (channel in ('gmail', 'forward')),
  -- Dernière lecture faite, et jusqu'où (date de réception du dernier message vu).
  seen_at    timestamptz,
  cursor_at  timestamptz,
  -- La dernière erreur, en clair et courte (jamais un contenu de message).
  error      text constraint mail_source_error_check check (error is null or char_length(error) <= 200),
  updated_at timestamptz not null default now(),
  primary key (user_id, channel)
);

comment on table public.mail_source is
  'Lecture d''une boîte par compte : dernière lecture, jusqu''où, dernière erreur.';

alter table public.mail_message enable row level security;
alter table public.mail_source enable row level security;
drop policy if exists mail_message_own_read on public.mail_message;
drop policy if exists mail_message_own_delete on public.mail_message;
drop policy if exists mail_source_own_read on public.mail_source;
create policy mail_message_own_read on public.mail_message for select to authenticated
  using (user_id = (select auth.uid()));
-- Effacer une ligne du journal (droit à l'effacement) : l'étape qu'elle a posée reste.
create policy mail_message_own_delete on public.mail_message for delete to authenticated
  using (user_id = (select auth.uid()));
create policy mail_source_own_read on public.mail_source for select to authenticated
  using (user_id = (select auth.uid()));

revoke all on public.mail_message, public.mail_source from public, anon, authenticated, service_role;
grant select, delete on public.mail_message to authenticated;
grant select on public.mail_source to authenticated;
-- Le worker passe par les fonctions ci-dessous ; il lit le courrier pour ne pas relire un message.
grant select on public.mail_message, public.mail_source to service_role;

-- -----------------------------------------------------------------------------
-- La colonne du Pipeline d'une étape : MIROIR de KANBAN_OF_STEP (app/src/lib/timeline.ts),
-- tenu par app/src/lib/__tests__/mail.test.mts (témoin).
-- -----------------------------------------------------------------------------
create or replace function public.mail_kanban_of(p_step text) returns text
language sql immutable
set search_path = ''
as $$
  select case p_step
    when 'wishlist' then 'saved'
    when 'prep_queued' then 'saved'
    when 'prep_drafted' then 'saved'
    when 'prep_ready' then 'saved'
    when 'prep_approved' then 'saved'
    when 'prep_submitting' then 'saved'
    when 'prep_needs_human' then 'saved'
    when 'sent' then 'applied'
    when 'followed_up' then 'followed_up'
    when 'replied' then 'replied'
    when 'oa' then 'interview'
    when 'phone_screen' then 'interview'
    when 'tech_interview' then 'interview'
    when 'final_round' then 'interview'
    when 'offer' then 'offer'
    when 'rejected' then 'rejected'
    when 'ghosted' then 'ghosted'
    when 'ignored' then 'ignored'
  end
$$;

-- L'étape qu'une lecture peut poser (la première est celle par défaut) : MIROIR de `STEPS_OF`
-- (app/src/lib/mail.ts), tenu par le même témoin.
create or replace function public.mail_steps_of(p_reading text) returns text[]
language sql immutable
set search_path = ''
as $$
  select case p_reading
    when 'ack' then array['sent']
    when 'rejection' then array['rejected']
    when 'assessment' then array['oa']
    when 'interview' then array['replied', 'phone_screen', 'tech_interview', 'final_round']
    when 'offer' then array['offer']
    else array[]::text[]
  end
$$;

-- -----------------------------------------------------------------------------
-- L'effet (interne) : ajoute l'étape, met la candidature à jour si l'étape est la dernière,
-- pose « en process » s'il le faut. Jamais appelé directement.
-- -----------------------------------------------------------------------------
create or replace function public.mail_effect(
  p_id uuid, p_application uuid, p_step text, p_by text
) returns public.mail_message
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_msg     public.mail_message;
  v_app     public.application;
  v_company text;
  v_at      timestamptz;
  v_latest  timestamptz;
  v_event   uuid;
  v_process uuid;
  v_before  jsonb;
  v_after   timestamptz;
  v_due     timestamptz;
  v_note    text;
  v_kind    text;
  v_title   text;
  v_timing  text;
  v_day     date;
  v_instant timestamptz;
begin
  select * into v_msg from public.mail_message where id = p_id for update;
  select * into v_app from public.application
   where id = p_application and user_id = v_msg.user_id for update;
  if not found then
    raise exception using errcode = '42501', message = 'Candidature introuvable pour ce compte.';
  end if;
  if not (p_step = any (public.mail_steps_of(v_msg.reading))) then
    raise exception using errcode = '22023', message = 'Étape impossible pour ce message.';
  end if;
  select o.company into v_company from public.opportunity o where o.id = v_app.opportunity_id;
  v_company := left(nullif(btrim(v_company), ''), 200);

  -- La date de l'étape : celle de l'entretien fixé (midi UTC pour un jour sans heure, comme une
  -- étape saisie dans la fiche), sinon la réception du message. L'échéance d'un test ou d'une
  -- offre : l'instant dit, ou le jour à minuit UTC (même convention que la fiche).
  v_at := case when p_step in ('phone_screen', 'tech_interview', 'final_round')
               then coalesce(v_msg.step_at, (v_msg.step_day::timestamp + time '12:00') at time zone 'UTC') end;
  v_at := coalesce(v_at, v_msg.received_at);
  v_due := case when p_step in ('oa', 'offer')
                then coalesce(v_msg.due_at, v_msg.due_day::timestamp at time zone 'UTC') end;
  v_note := case v_msg.reading
    when 'ack' then 'Accusé de réception reçu par e-mail'
    when 'rejection' then 'Refus reçu par e-mail'
    when 'assessment' then 'Test en ligne reçu par e-mail'
    when 'interview' then case when p_step = 'replied'
                               then 'Invitation à un entretien reçue par e-mail (type à préciser)'
                               else 'Invitation à un entretien reçue par e-mail' end
    when 'offer' then 'Offre reçue par e-mail'
  end;
  select max(e.occurred_at) into v_latest from public.application_event e where e.application_id = v_app.id;

  insert into public.application_event (application_id, step, occurred_at, due_at, note, link, source)
  values (v_app.id, p_step, v_at, v_due, v_note,
          case when p_step <> 'sent' and p_step <> 'rejected' then v_msg.link end, 'email')
  returning id into v_event;

  -- L'étape la plus récente fait la colonne (même règle que currentStepOf) ; une étape plus
  -- ancienne entre dans l'historique sans rien déplacer.
  if v_latest is null or v_at >= v_latest then
    v_before := jsonb_build_object(
      'status', v_app.status, 'current_step', v_app.current_step,
      'next_action', v_app.next_action, 'next_action_date', v_app.next_action_date,
      'next_due_at', v_app.next_due_at, 'applied_at', v_app.applied_at,
      'last_contact_at', v_app.last_contact_at);
    update public.application a set
      status = public.mail_kanban_of(p_step),
      current_step = p_step,
      -- Le libellé se calcule à l'affichage depuis la timeline ; l'ancien ne doit pas survivre.
      next_action = null,
      next_due_at = case when p_step in ('oa', 'offer') then v_due
                         when v_at > now() then v_at end,
      next_action_date = (case when p_step in ('oa', 'offer') then v_due
                               when v_at > now() then v_at end at time zone 'Europe/Zurich')::date,
      applied_at = case when p_step = 'sent'
                        then coalesce(a.applied_at, (v_msg.received_at at time zone 'Europe/Zurich')::date)
                        else a.applied_at end,
      last_contact_at = case when p_step in ('sent', 'replied')
                             then (v_msg.received_at at time zone 'Europe/Zurich')::date
                             else a.last_contact_at end
    where a.id = v_app.id
    returning a.updated_at into v_after;
    v_before := v_before || jsonb_build_object('after', v_after);
  end if;

  -- « En process » (126) : posé par un test en ligne ou un entretien, jamais par-dessus ce que
  -- la personne a écrit.
  if v_msg.in_process and p_step in ('oa', 'phone_screen', 'tech_interview', 'final_round', 'replied')
     and v_company is not null then
    insert into public.company_process (user_id, company, since, note)
    values (v_msg.user_id, v_company,
            least((v_msg.received_at at time zone 'Europe/Zurich')::date, current_date),
            case when p_step = 'oa' then 'Test en ligne reçu par e-mail' else 'Entretien proposé par e-mail' end)
    on conflict (user_id, match_key) do nothing
    returning id into v_process;
  end if;

  -- L'échéance de la page Échéances (160) : ce qu'il faut faire, et quand. Table absente
  -- (la 160 n'est pas encore appliquée) : rien, l'étape porte déjà la date.
  if p_step in ('oa', 'phone_screen', 'tech_interview', 'final_round', 'replied', 'offer')
     and to_regclass('public.echeance') is not null then
    v_kind := case when p_step = 'oa' then 'test' when p_step = 'offer' then 'autre' else 'interview' end;
    v_title := case p_step
      when 'oa' then 'Test en ligne'
      when 'phone_screen' then 'Appel de présélection'
      when 'tech_interview' then 'Entretien technique'
      when 'final_round' then 'Dernier tour'
      when 'replied' then 'Entretien à fixer'
      else 'Répondre à l''offre'
    end;
    v_timing := case when p_step in ('oa', 'offer') then 'before' else 'at' end;
    if p_step in ('oa', 'offer') then
      v_instant := v_msg.due_at;
      v_day := coalesce(v_msg.due_day, (v_msg.due_at at time zone 'Europe/Zurich')::date);
    elsif p_step <> 'replied' then
      v_instant := v_msg.step_at;
      v_day := coalesce(v_msg.step_day, (v_msg.step_at at time zone 'Europe/Zurich')::date);
    end if;
    begin
      execute $q$
        insert into public.echeance (user_id, kind, title, company, application_id, timing, precision,
          due_day, due_at, duration_min, platform, link, quote, source, source_key)
        values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'email', $14)
        on conflict (user_id, source_key) do nothing
      $q$ using v_msg.user_id, v_kind, v_title, v_company, v_app.id, v_timing,
        case when v_instant is not null then 'time' when v_day is not null then 'day' else 'none' end,
        v_day, v_instant, v_msg.duration_min, v_msg.platform, v_msg.link, v_msg.quote,
        'email:' || v_msg.message_key;
    exception when check_violation then
      -- Plafond d'échéances du compte atteint : l'étape suffit, rien ne se perd.
      null;
    end;
  end if;

  update public.mail_message m set
    fate = 'applied', decided_by = p_by, application_id = v_app.id, step = p_step,
    event_id = v_event, process_id = v_process, before = v_before, why = null, updated_at = now()
  where m.id = p_id
  returning * into v_msg;
  return v_msg;
end $$;

revoke all on function public.mail_effect(uuid, uuid, text, text) from public, anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- (worker) Les candidatures du compte et les clés de leur entreprise : son nom normalisé
-- (clé du Réseau) et les alias explicites de son organisation dans le Réseau du compte ; et les
-- DOMAINES CONNUS de l'entreprise — ceux des e-mails que la personne a elle-même appliqués pour
-- une candidature de la même entreprise. Un domaine qui ressemble seulement au nom
-- (`janestreet.careers`) n'est jamais une preuve : l'effet attend la personne (revue du 20/10).
-- -----------------------------------------------------------------------------
create or replace function public.mail_candidates(p_user uuid)
returns table (
  application_id uuid, status text, current_step text, company text, title text, url text,
  keys text[], domains text[], last_event_at timestamptz
)
language sql stable
security definer
set search_path = ''
as $$
  with mine as (
    select a.id, a.status, a.current_step, a.updated_at, o.company, o.title, o.url,
           array(
             select distinct k from (
               select reseau.organization_match_key(o.company) as k
               union
               select other.match_key
               from reseau.organization_alias named
               join reseau.organization_alias other
                 on other.organization_id = named.organization_id and other.owner_id = named.owner_id
               where named.owner_id = p_user
                 and named.match_key = reseau.organization_match_key(o.company)
             ) ks
             where k <> ''
             order by k
           ) as keys
    from public.application a
    join public.opportunity o on o.id = a.opportunity_id
    where a.user_id = p_user and a.status <> 'ignored'
  )
  select m.id, m.status, m.current_step, m.company, m.title, m.url, m.keys,
         array(
           select distinct mm.sender_domain
           from public.mail_message mm
           join public.application a2 on a2.id = mm.application_id
           join public.opportunity o2 on o2.id = a2.opportunity_id
           where mm.user_id = p_user and mm.fate = 'applied' and mm.decided_by = 'person'
             and reseau.organization_match_key(o2.company) = any (m.keys)
           order by 1
         ),
         (select max(e.occurred_at) from public.application_event e
           where e.application_id = m.id and e.occurred_at <= now())
  from mine m
  order by m.updated_at desc
  limit 500
$$;

-- -----------------------------------------------------------------------------
-- (worker) Enregistre un message lu ; la base décide de son sort et pose l'effet s'il est sûr.
-- Le même message relu (même empreinte) rend la ligne déjà là, sans rien rejouer.
-- -----------------------------------------------------------------------------
create or replace function public.mail_record(p_user uuid, p_msg jsonb)
returns public.mail_message
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row     public.mail_message;
  v_app     uuid := nullif(p_msg->>'application_id', '')::uuid;
  v_cands   uuid[] := coalesce(
              (select array_agg(distinct c::uuid) from jsonb_array_elements_text(
                 case when jsonb_typeof(p_msg->'candidates') = 'array' then p_msg->'candidates' else '[]'::jsonb end) c),
              '{}');
  v_reading text := p_msg->>'reading';
  v_step    text := nullif(p_msg->>'step', '');
  v_sure    boolean := coalesce((p_msg->>'sure')::boolean, false);
  v_why     text := nullif(p_msg->>'why', '');
  v_status  text;
  v_at      timestamptz;
  v_latest  timestamptz;
  v_fate    text;
begin
  if p_user is null or not exists (select 1 from auth.users u where u.id = p_user) then
    raise exception using errcode = '22023', message = 'Compte inconnu.';
  end if;
  if v_app is not null and not (v_app = any (v_cands)) then
    v_cands := v_cands || v_app;
  end if;
  if cardinality(v_cands) = 0 then
    raise exception using errcode = '22023', message = 'Un message sans candidature n''est pas gardé.';
  end if;
  if exists (select 1 from unnest(v_cands) c
             where not exists (select 1 from public.application a where a.id = c and a.user_id = p_user)) then
    raise exception using errcode = '42501', message = 'Cette candidature n''est pas à ce compte.';
  end if;
  if v_reading is null or v_reading not in ('ack', 'rejection', 'assessment', 'interview', 'offer', 'other') then
    raise exception using errcode = '22023', message = 'Lecture inconnue.';
  end if;
  -- Une lecture qui changerait le parcours sans citation retrouvée n'est jamais sûre.
  if v_reading not in ('ack', 'other') and nullif(btrim(p_msg->>'quote'), '') is null then
    v_sure := false;
    v_why := coalesce(v_why, 'reading');
  end if;
  if v_reading = 'other' then
    v_step := null;
  elsif v_step is null then
    v_step := (public.mail_steps_of(v_reading))[1];
  elsif not (v_step = any (public.mail_steps_of(v_reading))) then
    raise exception using errcode = '22023', message = 'Étape impossible pour cette lecture.';
  end if;

  insert into public.mail_message (
    user_id, channel, message_key, received_at, sender_domain, subject, reading, quote,
    application_id, candidates, step, step_day, step_at, due_day, due_at, duration_min, platform,
    link, in_process, sure, fate, why
  ) values (
    p_user, p_msg->>'channel', lower(p_msg->>'message_key'), (p_msg->>'received_at')::timestamptz,
    lower(p_msg->>'sender_domain'), left(nullif(btrim(p_msg->>'subject'), ''), 200), v_reading,
    left(nullif(btrim(p_msg->>'quote'), ''), 300),
    -- Le rattachement n'est sûr que si le worker l'a dit ; sinon les candidatures possibles.
    v_app, v_cands, v_step,
    (p_msg->>'step_day')::date, (p_msg->>'step_at')::timestamptz,
    (p_msg->>'due_day')::date, (p_msg->>'due_at')::timestamptz,
    (p_msg->>'duration_min')::integer, left(nullif(btrim(p_msg->>'platform'), ''), 120),
    nullif(p_msg->>'link', ''),
    coalesce((p_msg->>'in_process')::boolean, false), v_sure, 'noted', null
  )
  on conflict (user_id, channel, message_key) do nothing
  returning * into v_row;

  if v_row.id is null then
    select * into v_row from public.mail_message m
     where m.user_id = p_user and m.channel = p_msg->>'channel' and m.message_key = lower(p_msg->>'message_key');
    return v_row;
  end if;

  if v_reading = 'other' then
    v_fate := 'noted';
  elsif v_app is null then
    v_fate := 'pending'; v_why := 'ambiguous';
  else
    select a.status into v_status from public.application a where a.id = v_app;
    v_at := coalesce(case when v_step in ('phone_screen', 'tech_interview', 'final_round')
                          then coalesce(v_row.step_at, (v_row.step_day::timestamp + time '12:00') at time zone 'UTC') end,
                     v_row.received_at);
    select max(e.occurred_at) into v_latest from public.application_event e
     where e.application_id = v_app and e.occurred_at <= now();
    if v_reading = 'ack' then
      if v_status <> 'saved' then v_fate := 'noted';
      elsif v_sure then v_fate := 'apply';
      else v_fate := 'pending'; v_why := coalesce(v_why, 'reading');
      end if;
    elsif v_reading = 'offer' then
      v_fate := 'pending'; v_why := 'offer';
    elsif not v_sure then
      v_fate := 'pending'; v_why := coalesce(v_why, 'reading');
    elsif v_status = 'saved' then
      v_fate := 'pending'; v_why := 'not_sent';
    elsif v_status not in ('applied', 'followed_up', 'replied', 'interview') then
      v_fate := 'pending'; v_why := 'not_live';
    elsif v_row.received_at < v_latest then
      v_fate := 'pending'; v_why := 'stale';
    elsif exists (select 1 from public.application_event e
                  where e.application_id = v_app and e.step = v_step
                    and (e.occurred_at at time zone 'Europe/Zurich')::date = (v_at at time zone 'Europe/Zurich')::date) then
      v_fate := 'noted';
    else
      v_fate := 'apply';
    end if;
  end if;

  if v_fate = 'apply' then
    return public.mail_effect(v_row.id, v_app, v_step, 'kairo');
  end if;
  update public.mail_message m set fate = v_fate, why = case when v_fate = 'pending' then v_why end
   where m.id = v_row.id
  returning * into v_row;
  return v_row;
end $$;

-- -----------------------------------------------------------------------------
-- (personne) Appliquer un message à vérifier : la candidature parmi les possibles, et l'étape
-- parmi celles que sa lecture admet (le type d'un entretien).
-- -----------------------------------------------------------------------------
create or replace function public.mail_apply(
  p_id uuid, p_application uuid default null, p_step text default null
) returns public.mail_message
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_msg public.mail_message;
  v_app uuid;
begin
  select * into v_msg from public.mail_message m
   where m.id = p_id and m.user_id = (select auth.uid()) for update;
  if not found then
    raise exception using errcode = '42501', message = 'Message introuvable.';
  end if;
  if v_msg.fate not in ('pending', 'dismissed', 'undone') then
    raise exception using errcode = 'P0001', message = 'Ce message a déjà son effet.';
  end if;
  if v_msg.reading = 'other' then
    raise exception using errcode = 'P0001', message = 'Ce message n''a rien à appliquer.';
  end if;
  v_app := coalesce(p_application, v_msg.application_id);
  if v_app is null or not (v_app = any (v_msg.candidates)) then
    raise exception using errcode = '22023', message = 'Choisis la candidature de ce message.';
  end if;
  return public.mail_effect(p_id, v_app, coalesce(p_step, v_msg.step, (public.mail_steps_of(v_msg.reading))[1]), 'person');
end $$;

-- -----------------------------------------------------------------------------
-- (personne) Écarter un message à vérifier : il reste au journal, sans effet.
-- -----------------------------------------------------------------------------
create or replace function public.mail_dismiss(p_id uuid) returns public.mail_message
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_msg public.mail_message;
begin
  update public.mail_message m set fate = 'dismissed', updated_at = now()
   where m.id = p_id and m.user_id = (select auth.uid()) and m.fate = 'pending'
  returning * into v_msg;
  if v_msg.id is null then
    raise exception using errcode = '42501', message = 'Message introuvable, ou rien à écarter.';
  end if;
  return v_msg;
end $$;

-- -----------------------------------------------------------------------------
-- (personne) Annuler l'effet d'un message.
-- -----------------------------------------------------------------------------
create or replace function public.mail_undo(p_id uuid) returns public.mail_message
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_msg  public.mail_message;
  v_app  public.application;
  v_last text;
begin
  select * into v_msg from public.mail_message m
   where m.id = p_id and m.user_id = (select auth.uid()) for update;
  if not found then
    raise exception using errcode = '42501', message = 'Message introuvable.';
  end if;
  if v_msg.fate <> 'applied' then
    raise exception using errcode = 'P0001', message = 'Rien à annuler : ce message n''a pas d''effet posé.';
  end if;
  -- L'échéance que ce message avait posée (160), si la table existe — la sienne (`email:…`) et
  -- celle que la reprise de la 160 aurait tirée de son étape (`event:<étape>`).
  if to_regclass('public.echeance') is not null then
    execute 'delete from public.echeance where user_id = $1 and source_key in ($2, $3)'
      using v_msg.user_id, 'email:' || v_msg.message_key, 'event:' || coalesce(v_msg.event_id::text, '-');
  end if;
  if v_msg.event_id is not null then
    delete from public.application_event e where e.id = v_msg.event_id;
  end if;
  select * into v_app from public.application a where a.id = v_msg.application_id for update;
  if found and v_msg.before is not null then
    if v_app.updated_at = (v_msg.before->>'after')::timestamptz then
      update public.application a set
        status = v_msg.before->>'status', current_step = v_msg.before->>'current_step',
        next_action = v_msg.before->>'next_action',
        next_action_date = (v_msg.before->>'next_action_date')::date,
        next_due_at = (v_msg.before->>'next_due_at')::timestamptz,
        applied_at = (v_msg.before->>'applied_at')::date,
        last_contact_at = (v_msg.before->>'last_contact_at')::date
      where a.id = v_app.id;
    else
      -- La candidature a bougé depuis : elle se recalcule sur sa dernière étape restante.
      select e.step into v_last from public.application_event e
       where e.application_id = v_app.id order by e.occurred_at desc, e.created_at desc limit 1;
      if v_last is not null and public.mail_kanban_of(v_last) is not null then
        update public.application a set status = public.mail_kanban_of(v_last), current_step = v_last
         where a.id = v_app.id;
      end if;
    end if;
  end if;
  if v_msg.process_id is not null then
    delete from public.company_process p
     where p.id = v_msg.process_id and p.user_id = v_msg.user_id and p.updated_at = p.created_at;
  end if;
  update public.mail_message m set fate = 'undone', event_id = null, process_id = null,
         before = null, updated_at = now()
   where m.id = p_id
  returning * into v_msg;
  return v_msg;
end $$;

-- -----------------------------------------------------------------------------
-- (worker) La lecture d'une boîte : quand, jusqu'où, la dernière erreur.
-- -----------------------------------------------------------------------------
create or replace function public.mail_seen(
  p_user uuid, p_channel text, p_cursor timestamptz default null, p_error text default null
) returns public.mail_source
language sql volatile
security definer
set search_path = ''
as $$
  insert into public.mail_source (user_id, channel, seen_at, cursor_at, error, updated_at)
  values (p_user, p_channel, now(), p_cursor, left(nullif(btrim(p_error), ''), 200), now())
  on conflict (user_id, channel) do update set
    seen_at = now(),
    cursor_at = greatest(public.mail_source.cursor_at, excluded.cursor_at),
    error = excluded.error,
    updated_at = now()
  returning *
$$;

-- -----------------------------------------------------------------------------
-- (worker) Le courrier de plus de `p_days` jours s'efface ; ses étapes restent dans la timeline.
-- -----------------------------------------------------------------------------
create or replace function public.mail_purge(p_days integer default 400) returns integer
language sql volatile
security definer
set search_path = ''
as $$
  with gone as (
    delete from public.mail_message m
     where m.received_at < now() - make_interval(days => greatest(p_days, 30))
    returning 1
  )
  select count(*)::integer from gone
$$;

revoke all on function public.mail_kanban_of(text) from public, anon;
revoke all on function public.mail_steps_of(text) from public, anon;
revoke all on function public.mail_candidates(uuid) from public, anon, authenticated;
revoke all on function public.mail_record(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.mail_seen(uuid, text, timestamptz, text) from public, anon, authenticated;
revoke all on function public.mail_purge(integer) from public, anon, authenticated;
revoke all on function public.mail_apply(uuid, uuid, text) from public, anon, service_role;
revoke all on function public.mail_dismiss(uuid) from public, anon, service_role;
revoke all on function public.mail_undo(uuid) from public, anon, service_role;
grant execute on function public.mail_kanban_of(text), public.mail_steps_of(text) to authenticated, service_role;
grant execute on function public.mail_candidates(uuid), public.mail_record(uuid, jsonb),
  public.mail_seen(uuid, text, timestamptz, text), public.mail_purge(integer) to service_role;
grant execute on function public.mail_apply(uuid, uuid, text), public.mail_dismiss(uuid),
  public.mail_undo(uuid) to authenticated;

notify pgrst, 'reload schema';

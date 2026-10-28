-- =============================================================================
-- 196 — Courrier : la preuve de l'employeur par son PROPRE domaine, et le rejeu des messages
--       restés « à vérifier » faute de preuve (plainte de Ben du 28/10/2026 : « Pinterest et
--       plein d'autres m'ont refusé explicitement et ça n'apparaît pas » ; brief « mail-domaine »
--       de Cowork ; docs/MAILSYNC.md § 1 bis, docs/mail-domaine/RAPPORT.md).
--
-- Constat en prod : les refus de Pinterest étaient lus et rattachés, mais restaient « domaine
-- inconnu » — l'employeur n'était prouvé que par une plateforme, le domaine de l'annonce (ici
-- celui de Greenhouse) ou un domaine déjà appliqué à la main. Le worker sait maintenant prouver
-- le domaine de l'employeur lui-même (`scraper/mail/proof.py` : domaine officiel relu au dépôt,
-- ou libellé du domaine ÉGAL au nom de l'entreprise, jamais une ressemblance) ; cette migration :
--
--   - garde COMMENT l'expéditeur a été prouvé (`sender_proof`), pour l'audit, et quand un message
--     a été rejoué (`redecided_at`) ;
--   - sort la décision de `mail_record` (155) et de `mail_discover` (176) dans deux fonctions
--     internes, `mail_decide` et `mail_found_settle`, que le rejeu appelle aussi : LA MÊME
--     décision, pas une copie. Les deux fonctions publiques gardent leur signature et leur
--     comportement, à trois assouplissements près (ils ne relâchent aucune preuve) :
--       · un refus sur une carte déjà en Refusé (colonne posée à la main, sans étape datée) ou en
--         Sans nouvelles s'applique : l'étape datée entre dans la timeline (date du refus, délai
--         de recandidature) ; déjà refusée PAR UNE ÉTAPE : seulement noté ;
--       · un accusé dont aucune candidature possible n'est en Wishlist est noté au lieu
--         d'attendre un choix qui ne changerait rien (« accusé d'une candidature envoyée : noté ») ;
--   - ouvre au worker `mail_redecide` : les messages en attente pour une preuve (`domain`) ou une
--     lecture (`reading`) que les règles d'aujourd'hui tranchent reçoivent le sort qu'ils auraient
--     eu — dans l'ordre de leur date, sur l'état RÉEL des candidatures —, annulable comme
--     d'habitude (Courrier › Annuler). Essai à blanc par défaut : tout est fait puis défait dans
--     un point de sauvegarde, le résultat est rendu sans rien écrire.
--
-- Rien n'est jugé ici que la base ne jugeait déjà : la preuve et la lecture sont celles que le
-- worker remet (comme pour `mail_record`) ; la base vérifie que le message est au compte, qu'il
-- attend bien pour l'une de ces deux raisons, et décide du reste.
--
-- Suppose : 155, 176 (courrier), 140 (paywall). Remplace `mail_record` et `mail_discover` (même
-- signature ; corps de la 155 et de la 176 vérifiés identiques à la prod le 28/10, md5 du
-- source). ADDITIVE pour les données : deux colonnes nullables. Rejouable. Sans elle : les
-- workers tournent comme avant (la preuve élargie s'applique aux nouveaux messages, le rejeu
-- est sauté), l'app ne lit pas les nouvelles colonnes.
-- Retour arrière : supabase/rollback/196_mail_sender_proof_down.sql.
-- =============================================================================

alter table public.mail_message
  add column if not exists sender_proof text,
  add column if not exists redecided_at timestamptz;

alter table public.mail_message drop constraint if exists mail_message_sender_proof_check;
alter table public.mail_message add constraint mail_message_sender_proof_check check (
  sender_proof is null or sender_proof in ('platform', 'posting', 'known', 'official', 'name'));

comment on column public.mail_message.sender_proof is
  'Comment l''expéditeur est prouvé pour l''employeur (worker, scraper/mail/proof.py) : platform, posting (domaine de l''annonce), known (appliqué par la personne), official (domaine relu au dépôt), name (libellé du domaine = nom de l''entreprise).';
comment on column public.mail_message.redecided_at is
  'Quand le message a été rejoué par mail_redecide (196) : sa preuve ou sa lecture tranchée par des règles plus récentes.';

-- -----------------------------------------------------------------------------
-- (interne) Le sort d'un message RATTACHÉ, lu sur sa ligne : la décision de `mail_record` (155).
-- `p_why` : la raison du worker (expéditeur, domaine, lecture), gardée si le message attend.
-- -----------------------------------------------------------------------------
create or replace function public.mail_decide(p_id uuid, p_why text)
returns public.mail_message
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.mail_message;
  v_status text;
  v_at     timestamptz;
  v_latest timestamptz;
  v_live   boolean;
  v_fate   text;
  v_why    text := p_why;
begin
  select * into v_row from public.mail_message m where m.id = p_id for update;
  if not found then
    raise exception using errcode = '42501', message = 'Message introuvable.';
  end if;

  if v_row.reading = 'other' then
    v_fate := 'noted';
  elsif v_row.application_id is null then
    -- Un accusé quand aucune candidature possible n'est en Wishlist : il ne changerait rien,
    -- quelle que soit la bonne (196).
    if v_row.reading = 'ack' and not exists (
         select 1 from public.application a
          where a.id = any (v_row.candidates) and a.status = 'saved') then
      v_fate := 'noted';
    else
      v_fate := 'pending'; v_why := 'ambiguous';
    end if;
  else
    select a.status into v_status from public.application a where a.id = v_row.application_id;
    v_at := coalesce(case when v_row.step in ('phone_screen', 'tech_interview', 'final_round')
                          then coalesce(v_row.step_at, (v_row.step_day::timestamp + time '12:00') at time zone 'UTC') end,
                     v_row.received_at);
    select max(e.occurred_at) into v_latest from public.application_event e
     where e.application_id = v_row.application_id and e.occurred_at <= now();
    -- En cours ; ou un refus sur une carte en Sans nouvelles, ou en Refusé sans étape de refus
    -- (colonne posée à la main) : l'étape datée y entre (196).
    v_live := v_status in ('applied', 'followed_up', 'replied', 'interview')
      or (v_row.reading = 'rejection' and v_status in ('rejected', 'ghosted')
          and not exists (select 1 from public.application_event e
                           where e.application_id = v_row.application_id and e.step = 'rejected'));
    if v_row.reading = 'ack' then
      if v_status <> 'saved' then v_fate := 'noted';
      elsif v_row.sure then v_fate := 'apply';
      else v_fate := 'pending'; v_why := coalesce(v_why, 'reading');
      end if;
    elsif v_row.reading = 'offer' then
      v_fate := 'pending'; v_why := 'offer';
    elsif not v_row.sure then
      v_fate := 'pending'; v_why := coalesce(v_why, 'reading');
    elsif v_status = 'saved' then
      v_fate := 'pending'; v_why := 'not_sent';
    elsif v_row.reading = 'rejection' and v_status = 'rejected' and not v_live then
      -- Déjà refusée, et l'étape est dans la timeline : rien à faire.
      v_fate := 'noted';
    elsif not v_live then
      v_fate := 'pending'; v_why := 'not_live';
    elsif v_row.received_at < v_latest then
      v_fate := 'pending'; v_why := 'stale';
    elsif exists (select 1 from public.application_event e
                  where e.application_id = v_row.application_id and e.step = v_row.step
                    and (e.occurred_at at time zone 'Europe/Zurich')::date = (v_at at time zone 'Europe/Zurich')::date) then
      v_fate := 'noted';
    else
      v_fate := 'apply';
    end if;
  end if;

  if v_fate = 'apply' then
    return public.mail_effect(v_row.id, v_row.application_id, v_row.step, 'kairo');
  end if;
  update public.mail_message m set fate = v_fate, why = case when v_fate = 'pending' then v_why end,
         updated_at = now()
   where m.id = v_row.id
  returning * into v_row;
  return v_row;
end $$;

-- -----------------------------------------------------------------------------
-- (worker) Enregistre un message lu ; la base décide de son sort (`mail_decide`) et pose l'effet
-- s'il est sûr. Le même message relu (même empreinte) rend la ligne déjà là, sans rien rejouer.
-- Celle de la 155, plus la preuve de l'expéditeur.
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
  v_proof   text := nullif(p_msg->>'sender_proof', '');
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
  if v_proof is not null and v_proof not in ('platform', 'posting', 'known', 'official', 'name') then
    raise exception using errcode = '22023', message = 'Preuve inconnue.';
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
    link, in_process, sure, fate, why, sender_proof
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
    coalesce((p_msg->>'in_process')::boolean, false), v_sure, 'noted', null, v_proof
  )
  on conflict (user_id, channel, message_key) do nothing
  returning * into v_row;

  if v_row.id is null then
    select * into v_row from public.mail_message m
     where m.user_id = p_user and m.channel = p_msg->>'channel' and m.message_key = lower(p_msg->>'message_key');
    return v_row;
  end if;
  return public.mail_decide(v_row.id, v_why);
end $$;

-- -----------------------------------------------------------------------------
-- (interne) Le sort d'une candidature TROUVÉE qui n'a pas sa carte : ses autres candidatures chez
-- l'employeur, puis la raison d'attendre la personne, la plus grave d'abord ; aucune → créée
-- seule (`mail_found_create`). La décision de `mail_discover` (176), lue sur la ligne.
-- -----------------------------------------------------------------------------
create or replace function public.mail_found_settle(p_id uuid, p_why text)
returns public.mail_message
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row    public.mail_message;
  v_keys   text[];
  v_others uuid[];
  v_why    text;
begin
  select * into v_row from public.mail_message m where m.id = p_id for update;
  if not found or v_row.found_company is null then
    raise exception using errcode = '42501', message = 'Message introuvable.';
  end if;
  v_keys := public.mail_keys_of(v_row.user_id, v_row.found_company);
  -- Ses AUTRES candidatures chez cet employeur (un autre intitulé) : peut-être la même, mal
  -- nommée ; la personne choisit — l'y rattacher, ou l'ajouter. Jamais créée seule.
  v_others := array(
    select a.id from public.application a join public.opportunity o on o.id = a.opportunity_id
     where a.user_id = v_row.user_id and a.status <> 'ignored' and public.company_key(o.company) = any (v_keys)
     order by a.updated_at desc limit 10);
  update public.mail_message m set candidates = v_others where m.id = p_id;

  v_why := case
    when p_why = 'sender' then 'sender'
    when v_row.found_proof is null then 'domain'
    when not v_row.sure then coalesce(p_why, 'reading')
    when v_row.reading = 'offer' then 'offer'
    when cardinality(v_others) > 0 then 'other_post'
    when v_row.found_title is null then 'no_title'
  end;
  if v_why is null then
    begin
      return public.mail_found_create(p_id, v_row.found_title, v_row.step, 'kairo');
    exception when raise_exception then
      -- Plafond d'offres privées du compte atteint (030) : elle attend la personne, avec sa
      -- raison ; rien n'est perdu. Toute autre erreur remonte.
      if sqlerrm not like 'Tu as atteint la limite%' then
        raise;
      end if;
      v_why := 'limit';
    end;
  end if;
  update public.mail_message m set fate = 'pending', why = v_why, updated_at = now()
   where m.id = p_id
  returning * into v_row;
  return v_row;
end $$;

-- -----------------------------------------------------------------------------
-- (worker) Une candidature trouvée dans un message qui ne se rattachait à aucune : la même
-- est déjà là → rattachée (`mail_record`) ; sinon `mail_found_settle`. Le même message relu
-- (même empreinte) rend la ligne déjà là. Celle de la 176, plus la preuve de l'expéditeur.
-- -----------------------------------------------------------------------------
create or replace function public.mail_discover(p_user uuid, p_msg jsonb)
returns public.mail_message
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row     public.mail_message;
  v_company text := left(nullif(btrim(p_msg->>'found_company'), ''), 200);
  v_title   text := left(nullif(btrim(p_msg->>'found_title'), ''), 300);
  v_offer   uuid := nullif(p_msg->>'found_offer', '')::uuid;
  v_proof   text := nullif(p_msg->>'found_proof', '');
  v_sender  text := nullif(p_msg->>'sender_proof', '');
  v_reading text := p_msg->>'reading';
  v_step    text := nullif(p_msg->>'step', '');
  v_sure    boolean := coalesce((p_msg->>'sure')::boolean, false);
  v_why     text := nullif(p_msg->>'why', '');
  v_at      timestamptz := (p_msg->>'received_at')::timestamptz;
  v_keys    text[];
  v_apps    uuid[];
begin
  if p_user is null or not exists (select 1 from auth.users u where u.id = p_user) then
    raise exception using errcode = '22023', message = 'Compte inconnu.';
  end if;
  if not public.mail_has_access(p_user) then
    raise exception using errcode = '42501', message = 'Abonnement Kairo requis : rien ne se crée sans lui.';
  end if;
  if v_reading is null or v_reading not in ('ack', 'rejection', 'assessment', 'interview', 'offer') then
    raise exception using errcode = '22023', message = 'Un message qui ne parle d''aucune candidature n''est pas gardé.';
  end if;
  if v_company is null or public.company_key(v_company) = '' then
    raise exception using errcode = '22023', message = 'Une candidature trouvée nomme son employeur.';
  end if;
  if v_proof is not null and v_proof not in ('platform', 'domain') then
    raise exception using errcode = '22023', message = 'Preuve inconnue.';
  end if;
  if v_sender is not null and v_sender not in ('platform', 'posting', 'known', 'official', 'name') then
    raise exception using errcode = '22023', message = 'Preuve inconnue.';
  end if;
  if v_step is null then
    v_step := (public.mail_steps_of(v_reading))[1];
  elsif not (v_step = any (public.mail_steps_of(v_reading))) then
    raise exception using errcode = '22023', message = 'Étape impossible pour cette lecture.';
  end if;

  select * into v_row from public.mail_message m
   where m.user_id = p_user and m.channel = p_msg->>'channel' and m.message_key = lower(p_msg->>'message_key');
  if found then
    return v_row;
  end if;

  v_keys := public.mail_keys_of(p_user, v_company);
  -- L'offre : vue par ce compte, et de cet employeur ; sinon aucune.
  if v_offer is not null and not exists (
       select 1 from public.opportunity o
        where o.id = v_offer and public.company_key(o.company) = any (v_keys)
          and public.mail_offer_visible(p_user, o.id)) then
    v_offer := null;
  end if;
  -- Sans citation retrouvée, rien n'est sûr.
  if nullif(btrim(p_msg->>'quote'), '') is null then
    v_sure := false;
    v_why := coalesce(v_why, 'reading');
  end if;

  -- Déjà dans Kairo : le message s'y rattache comme s'il l'avait trouvée seul (155).
  v_apps := public.mail_same_candidature(p_user, v_keys, v_title, v_offer, v_at, v_reading);
  if cardinality(v_apps) > 0 then
    return public.mail_record(p_user,
      (p_msg - 'found_company' - 'found_title' - 'found_offer' - 'found_proof') || jsonb_build_object(
        'application_id', case when cardinality(v_apps) = 1 then v_apps[1] end,
        'candidates', to_jsonb(v_apps),
        'step', v_step,
        'sure', v_sure and v_proof is not null,
        'why', case when v_why = 'sender' then 'sender' when v_proof is null then 'domain' else v_why end));
  end if;

  insert into public.mail_message (
    user_id, channel, message_key, received_at, sender_domain, subject, reading, quote,
    application_id, candidates, step, step_day, step_at, due_day, due_at, duration_min, platform,
    link, in_process, sure, fate, why, found_company, found_title, found_offer, found_proof,
    sender_proof
  ) values (
    p_user, p_msg->>'channel', lower(p_msg->>'message_key'), v_at,
    lower(p_msg->>'sender_domain'), left(nullif(btrim(p_msg->>'subject'), ''), 200), v_reading,
    left(nullif(btrim(p_msg->>'quote'), ''), 300),
    null, '{}', v_step,
    (p_msg->>'step_day')::date, (p_msg->>'step_at')::timestamptz,
    (p_msg->>'due_day')::date, (p_msg->>'due_at')::timestamptz,
    (p_msg->>'duration_min')::integer, left(nullif(btrim(p_msg->>'platform'), ''), 120),
    nullif(p_msg->>'link', ''),
    coalesce((p_msg->>'in_process')::boolean, false), v_sure, 'noted', null,
    v_company, v_title, v_offer, v_proof, v_sender
  )
  on conflict (user_id, channel, message_key) do nothing
  returning * into v_row;
  if v_row.id is null then
    select * into v_row from public.mail_message m
     where m.user_id = p_user and m.channel = p_msg->>'channel' and m.message_key = lower(p_msg->>'message_key');
    return v_row;
  end if;
  return public.mail_found_settle(v_row.id, v_why);
end $$;

-- -----------------------------------------------------------------------------
-- (worker) Rejouer la décision de messages en attente pour une preuve (`domain`) ou une lecture
-- (`reading`) que les règles d'aujourd'hui tranchent. `p_items` : [{id, sure, why, proof}] — la
-- lecture (`sure`, `why` null ou 'reading') et la preuve de l'expéditeur refaite par le worker ;
-- sans elle, seule une trouvée qui a déjà la sienne en base (`found_proof`) est rejouée. Les messages sont repris dans l'ordre de leur
-- date (un accusé fait partir la carte, le refus qui suit s'y applique), sur l'état réel des
-- candidatures, par la décision de toujours (`mail_decide`, `mail_found_settle`, et la même
-- candidature retrouvée comme `mail_discover`). Un message qui n'attend plus pour l'une de ces
-- raisons n'est pas touché : rejouable sans effet. `p_dry` (par défaut) : tout est fait puis
-- défait (point de sauvegarde) — rend ce qui SE SERAIT passé, sans rien écrire.
-- Rend un tableau : {id, before, fate, why, step, application_id, created_application} ou
-- {id, skipped}. Jamais de contenu de message.
-- -----------------------------------------------------------------------------
create or replace function public.mail_redecide(p_user uuid, p_items jsonb, p_dry boolean default true)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_out    jsonb := '[]'::jsonb;
  v_done   jsonb := '[]'::jsonb;
  r        record;
  v_row    public.mail_message;
  v_new    public.mail_message;
  v_before text;
  v_keys   text[];
  v_apps   uuid[];
begin
  if p_user is null or not exists (select 1 from auth.users u where u.id = p_user) then
    raise exception using errcode = '22023', message = 'Compte inconnu.';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 500 then
    raise exception using errcode = '22023', message = 'Une liste de 500 messages au plus.';
  end if;
  if not public.mail_has_access(p_user) then
    raise exception using errcode = '42501', message = 'Abonnement Kairo requis : rien ne se rejoue sans lui.';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) i
              where (i->>'proof') is not null
                and (i->>'proof') not in ('platform', 'posting', 'known', 'official', 'name')) then
    raise exception using errcode = '22023', message = 'Preuve inconnue.';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) i
              where nullif(i->>'why', '') is not null and i->>'why' <> 'reading') then
    raise exception using errcode = '22023', message = 'Un rejeu ne garde que « lecture incertaine ».';
  end if;

  begin
    for r in
      select distinct on (m.received_at, m.id) m.id,
             coalesce((i->>'sure')::boolean, false) as sure,
             nullif(i->>'why', '') as why,
             nullif(i->>'proof', '') as proof
      from jsonb_array_elements(p_items) i
      join public.mail_message m on m.id = (i->>'id')::uuid and m.user_id = p_user
      order by m.received_at, m.id
    loop
      select * into v_row from public.mail_message m where m.id = r.id for update;
      -- Seulement ce qui attend une preuve ou une lecture ; une candidature, ou un employeur cité ;
      -- une lecture sûre pour qui attend la lecture (sinon rien ne changerait) ; et toujours une
      -- preuve : celle que le worker refait pour une carte, ou celle d'une trouvée, en base.
      if v_row.fate <> 'pending' or v_row.why is null or v_row.why not in ('domain', 'reading')
         or (v_row.application_id is null and v_row.found_company is null)
         or (v_row.why = 'reading' and not r.sure)
         or (r.proof is null and (v_row.application_id is not null or v_row.found_proof is null)) then
        v_out := v_out || jsonb_build_object('id', r.id, 'skipped', true);
        continue;
      end if;
      v_before := v_row.why;
      update public.mail_message m set
        sure = r.sure, why = null, redecided_at = now(), updated_at = now(),
        sender_proof = coalesce(r.proof, m.sender_proof),
        found_proof = case when m.found_company is null then m.found_proof
                           else coalesce(m.found_proof, case when r.proof = 'platform' then 'platform' else 'domain' end) end
       where m.id = r.id
      returning * into v_row;

      if v_row.application_id is not null then
        v_new := public.mail_decide(v_row.id, r.why);
      else
        v_keys := public.mail_keys_of(p_user, v_row.found_company);
        v_apps := public.mail_same_candidature(p_user, v_keys, v_row.found_title, v_row.found_offer,
                                               v_row.received_at, v_row.reading);
        if cardinality(v_apps) > 0 then
          -- Déjà dans Kairo : la ligne devient celle que `mail_discover` remet à `mail_record`
          -- (candidature(s), sans les champs d'une trouvée), puis la même décision.
          update public.mail_message m set
            application_id = case when cardinality(v_apps) = 1 then v_apps[1] end,
            candidates = v_apps, found_company = null, found_title = null, found_offer = null,
            found_proof = null
           where m.id = v_row.id;
          v_new := public.mail_decide(v_row.id, r.why);
        else
          v_new := public.mail_found_settle(v_row.id, r.why);
        end if;
      end if;
      v_done := v_done || jsonb_build_object(
        'id', v_new.id, 'before', v_before, 'fate', v_new.fate, 'why', v_new.why, 'step', v_new.step,
        'application_id', v_new.application_id, 'created_application', v_new.created_application);
    end loop;
    if p_dry then
      -- Défait tout ce que la boucle a écrit ; le résultat reste dans les variables.
      raise exception using errcode = 'KRDRY', message = 'essai à blanc';
    end if;
  exception when sqlstate 'KRDRY' then
    null;
  end;
  return v_out || v_done;
end $$;

revoke all on function public.mail_decide(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.mail_found_settle(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.mail_record(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.mail_discover(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.mail_redecide(uuid, jsonb, boolean) from public, anon, authenticated;
grant execute on function public.mail_record(uuid, jsonb), public.mail_discover(uuid, jsonb),
  public.mail_redecide(uuid, jsonb, boolean) to service_role;

notify pgrst, 'reload schema';

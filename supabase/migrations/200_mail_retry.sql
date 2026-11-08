-- =============================================================================
-- 200 — Courrier : plus aucun e-mail « à vérifier » en silence (décisions de Ben du 04/11/2026,
--       brief « mail-pending » de Cowork ; docs/MAILSYNC.md § 1 ter, § 7).
--
-- Constat en prod (04/11) : 61 e-mails en attente pour le propriétaire, presque tous jamais
-- repris — le rejeu de la 196 ne reprenait que deux raisons (preuve, lecture), une fois, et était
-- éteint par défaut. Cette migration :
--
--   - RÉESSAIE chaque e-mail en attente, quelle que soit sa raison : compteur d'essais
--     (`tries`), prochain essai (`next_try_at`), dernier essai (`tried_at`) ; attente croissante
--     (15 min, puis 1 h, 6 h, 24 h, 72 h) ; au bout de 5 essais, ou tout de suite pour ce
--     qu'aucun essai ne change (une offre, un expéditeur non authentifié), il attend la personne
--     (`next_try_at` vide : file « À vérifier » de Courrier). Un geste de la personne dans
--     Courrier, ou une candidature ajoutée, redonne un essai aux e-mails qui l'attendaient.
--     `mail_retry` (worker) : la décision de toujours (`mail_decide`, `mail_found_settle`), dans
--     l'ordre des dates, sur l'état réel des candidatures — et, pour un rattrapage, les e-mails
--     relus dans la boîte, intercalés à leur date. Essai à blanc par défaut (point de sauvegarde).
--   - Reconnaît l'employeur par les alias EXPLICITES du catalogue des firmes
--     (`scraper/top_firms.yaml` : « JPMorgan Chase & Co. », « JPMorganChase », « J.P. Morgan »
--     sont JPMorgan), remis par le worker et gardés sur la ligne (`found_keys`), en plus de ceux
--     du Réseau du compte — jamais par ressemblance.
--   - Une candidature trouvée SANS intitulé écrit (décision 2) : chez un employeur où la
--     personne a déjà une ou des cartes, le message les rejoint (règle de la § 1 : une seule
--     carte, pas d'intitulé écrit → elle) ; sinon elle est CRÉÉE, intitulé = celui du test ou
--     l'objet du message (`title_guess`, « à confirmer » par la personne : `mail_found_confirm`).
--     Toujours : expéditeur authentifié, employeur prouvé, citation retrouvée, accès (paywall),
--     Annuler possible.
--   - Deux affinages de la décision (ils ne relâchent aucune preuve) :
--       · un accusé PROUVÉ pour la même annonce qu'une carte « Ignoré » : la personne a postulé,
--         la carte passe en Candidaté (comme depuis la Wishlist) ;
--       · un e-mail plus ancien que la dernière étape, ou sur une carte close, dont l'étape est
--         déjà dans la timeline ce jour-là ou après : noté (rien à ajouter), au lieu d'attendre ;
--         de même une candidature trouvée dont une carte de l'employeur porte déjà la même étape
--         le même jour (le même test lu par deux e-mails).
--
-- Suppose : 155, 176, 196 (courrier), 140 (paywall). Remplace `mail_decide`, `mail_found_settle`,
-- `mail_discover` (196) et `mail_found_add` (176) — même signature. ADDITIVE pour les données :
-- cinq colonnes avec défaut. Rejouable. Sans elle : les workers tournent comme avant (aucun
-- intitulé deviné n'est envoyé, le réessai est sauté), l'app ne lit pas les nouvelles colonnes.
-- Retour arrière : supabase/rollback/200_mail_retry_down.sql.
-- =============================================================================

alter table public.mail_message
  add column if not exists found_keys text[] not null default '{}',
  add column if not exists title_guess boolean not null default false,
  add column if not exists tries smallint not null default 0,
  add column if not exists next_try_at timestamptz,
  add column if not exists tried_at timestamptz;

alter table public.mail_message drop constraint if exists mail_message_tries_check;
alter table public.mail_message add constraint mail_message_tries_check check (tries between 0 and 100);
alter table public.mail_message drop constraint if exists mail_message_found_keys_check;
alter table public.mail_message add constraint mail_message_found_keys_check check (cardinality(found_keys) <= 20);

comment on column public.mail_message.found_keys is
  'Les clés des alias EXPLICITES de l''employeur cité (catalogue des firmes, scraper/top_firms.yaml), remises par le worker (200).';
comment on column public.mail_message.title_guess is
  'L''intitulé de la candidature trouvée n''est pas écrit comme celui d''un poste : pris du test ou de l''objet (200), à confirmer par la personne.';
comment on column public.mail_message.tries is
  'Essais automatiques de la décision d''un message en attente (200).';
comment on column public.mail_message.next_try_at is
  'Prochain essai automatique d''un message en attente ; vide : il attend la personne (À vérifier).';
comment on column public.mail_message.tried_at is
  'Dernier essai automatique (200).';

create index if not exists mail_message_retry_idx
  on public.mail_message (user_id, next_try_at) where fate = 'pending';

-- Les e-mails déjà en attente : un essai tout de suite.
update public.mail_message set next_try_at = now(), tries = 0
 where fate = 'pending' and next_try_at is null and tries = 0;

-- -----------------------------------------------------------------------------
-- Un message qui ARRIVE en attente (lu, ou remis en attente) : premier essai dans 15 minutes —
-- jamais pour ce qu'aucun essai ne change (offre, expéditeur non authentifié). Sorti de l'attente :
-- plus d'essai prévu.
-- -----------------------------------------------------------------------------
create or replace function public.mail_retry_schedule() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.fate = 'pending' and (tg_op = 'INSERT' or old.fate is distinct from 'pending') then
    new.tries := 0;
    new.next_try_at := case when new.why in ('offer', 'sender') then null
                            else now() + interval '15 minutes' end;
  elsif new.fate is distinct from 'pending' then
    new.next_try_at := null;
  end if;
  return new;
end $$;

drop trigger if exists mail_message_retry_schedule on public.mail_message;
create trigger mail_message_retry_schedule
  before insert or update of fate on public.mail_message
  for each row execute function public.mail_retry_schedule();

-- -----------------------------------------------------------------------------
-- Un geste de la personne dans Courrier (appliquer, écarter, ajouter, annuler) ou une candidature
-- ajoutée : les e-mails du compte qui l'attendaient reçoivent un essai de plus — un domaine
-- appliqué devient connu, une carte ajoutée peut être la leur.
-- -----------------------------------------------------------------------------
create or replace function public.mail_retry_rearm() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if pg_trigger_depth() > 1 then
    return null;
  end if;
  -- Un geste de la personne : sa session (le worker n'en a pas), et le sort du message changé.
  if tg_table_name = 'mail_message' then
    if (select auth.uid()) is null or old.fate is not distinct from new.fate then
      return null;
    end if;
  end if;
  update public.mail_message m set next_try_at = now()
   where m.user_id = new.user_id and m.fate = 'pending' and m.next_try_at is null
     and m.why is distinct from 'offer' and m.why is distinct from 'sender'
     and (tg_table_name <> 'mail_message' or m.id <> new.id);
  return null;
end $$;

drop trigger if exists mail_message_retry_rearm on public.mail_message;
create trigger mail_message_retry_rearm
  after update of fate on public.mail_message
  for each row execute function public.mail_retry_rearm();

drop trigger if exists application_mail_retry_rearm on public.application;
create trigger application_mail_retry_rearm
  after insert on public.application
  for each row execute function public.mail_retry_rearm();

-- -----------------------------------------------------------------------------
-- Les clés d'un employeur cité : les siennes et celles du Réseau du compte (`mail_keys_of`),
-- plus celles que le worker a remises du catalogue des firmes (gardées sur la ligne).
-- -----------------------------------------------------------------------------
create or replace function public.mail_found_keys(p_user uuid, p_company text, p_extra text[])
returns text[]
language sql stable
set search_path = ''
as $$
  select coalesce(array_agg(distinct k order by k) filter (where k <> ''), '{}')
  from (
    select unnest(public.mail_keys_of(p_user, p_company)) as k
    union
    select public.company_key(x) from unnest(coalesce(p_extra, '{}'::text[])) x
  ) ks
$$;

-- Les clés remises par le worker, normalisées par la base (20 au plus).
create or replace function public.mail_keys_given(p_names jsonb) returns text[]
language sql immutable
set search_path = ''
as $$
  select coalesce(array_agg(distinct k order by k) filter (where k <> ''), '{}')
  from (
    select public.company_key(left(x, 200)) as k
    from jsonb_array_elements_text(case when jsonb_typeof(p_names) = 'array' then p_names else '[]'::jsonb end) x
    limit 20
  ) ks
$$;

-- -----------------------------------------------------------------------------
-- (worker) Les offres que le compte voit chez cet employeur, sous tous ses noms : `mail_offers_of`
-- (176) plus les alias du catalogue des firmes (`p_names`) — et, par le nom, une offre RETIRÉE sur
-- laquelle la personne a une carte (l'accusé du 14/10 de JPMorgan, annonce retirée le 02/11).
-- -----------------------------------------------------------------------------
create or replace function public.mail_firm_offers(p_user uuid, p_company text, p_links text[], p_names text[])
returns table (id uuid, title text, url text, by_link boolean)
language sql stable
security definer
set search_path = ''
as $$
  with keys as (
    select public.mail_found_keys(p_user, p_company, p_names) as ks
  ), links as (
    select coalesce(array_agg(distinct public.kairo_url_key(x.l)), '{}') as ls
    from (select l from unnest(coalesce(p_links, '{}'::text[])) l
           where l ~ '^https://[^\s<>"]+$' and char_length(l) <= 2000
           limit 30) x
  ), hits as (
    select coalesce(o.duplicate_of, o.id) as kept, false as by_link
    from public.opportunity o, keys
    where cardinality(keys.ks) > 0 and o.expired_at is null
      and public.company_key(o.company) = any (keys.ks)
    union all
    select coalesce(o.duplicate_of, o.id), false
    from public.application a
    join public.opportunity o on o.id = a.opportunity_id, keys
    where a.user_id = p_user and cardinality(keys.ks) > 0 and o.expired_at is not null
      and public.company_key(o.company) = any (keys.ks)
    union all
    select coalesce(o.duplicate_of, o.id), true
    from public.opportunity o, keys, links
    where cardinality(keys.ks) > 0 and cardinality(links.ls) > 0
      and o.url_key = any (links.ls) and public.company_key(o.company) = any (keys.ks)
  ), kept as (
    select h.kept, bool_or(h.by_link) as by_link from hits h group by h.kept
  )
  select o.id, o.title, o.url, h.by_link
  from kept h
  join public.opportunity o on o.id = h.kept
  where public.mail_offer_visible(p_user, o.id)
  order by h.by_link desc, o.scraped_at desc, o.id
  limit 500
$$;

-- -----------------------------------------------------------------------------
-- (interne) Le sort d'un message RATTACHÉ (196), avec deux affinages : l'accusé prouvé d'une
-- carte « Ignoré » (même annonce) la fait partir ; une étape déjà dans la timeline, ce jour-là
-- ou après, rend noté un message plus ancien ou d'une carte close.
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
  v_known  boolean;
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
    v_live := v_status in ('applied', 'followed_up', 'replied', 'interview')
      or (v_row.reading = 'rejection' and v_status in ('rejected', 'ghosted')
          and not exists (select 1 from public.application_event e
                           where e.application_id = v_row.application_id and e.step = 'rejected'));
    -- La même étape est déjà dans la timeline, le jour du message ou après (200).
    v_known := exists (
      select 1 from public.application_event e
       where e.application_id = v_row.application_id and e.step = v_row.step
         and (e.occurred_at at time zone 'Europe/Zurich')::date >= (v_at at time zone 'Europe/Zurich')::date);
    if v_row.reading = 'ack' then
      -- Une carte « Ignoré » n'est rejointe que par la même annonce (`mail_same_candidature`) :
      -- l'accusé prouvé dit que la personne y a postulé (200).
      if v_status not in ('saved', 'ignored') then v_fate := 'noted';
      elsif v_row.sure then v_fate := 'apply';
      else v_fate := 'pending'; v_why := coalesce(v_why, 'reading');
      end if;
    elsif v_row.reading = 'offer' then
      v_fate := 'pending'; v_why := 'offer';
    elsif not v_row.sure then
      v_fate := 'pending'; v_why := coalesce(v_why, 'reading');
    elsif v_status in ('saved', 'ignored') then
      v_fate := 'pending'; v_why := 'not_sent';
    elsif v_row.reading = 'rejection' and v_status = 'rejected' and not v_live then
      v_fate := 'noted';
    elsif (not v_live or v_row.received_at < v_latest) and v_known then
      -- Plus ancien que la dernière étape, ou carte close, et déjà noté : rien à ajouter (200).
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
-- (interne) Le sort d'une candidature TROUVÉE qui n'a pas sa carte (196), sous tous les noms de
-- l'employeur (alias du catalogue des firmes compris), avec deux règles de plus (200) :
--   - une de ses cartes chez l'employeur porte déjà la même étape le même jour : le message la
--     rejoint (le même test, le même refus, dit par deux e-mails) — noté par `mail_decide` ;
--   - pas d'intitulé écrit (ou seulement celui du test / de l'objet) et des cartes chez
--     l'employeur : il les rejoint (une seule → elle ; celle qui porte déjà l'étape, ce jour-là ou
--     après ; sinon la personne choisit) — jamais une seconde carte devinée ;
-- sinon la raison d'attendre, la plus grave d'abord ; aucune → créée seule.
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
  v_same   uuid[];
  v_pick   uuid;
  v_why    text;
  v_cited  boolean;
begin
  select * into v_row from public.mail_message m where m.id = p_id for update;
  if not found or v_row.found_company is null then
    raise exception using errcode = '42501', message = 'Message introuvable.';
  end if;
  v_keys := public.mail_found_keys(v_row.user_id, v_row.found_company, v_row.found_keys);
  v_others := array(
    select a.id from public.application a join public.opportunity o on o.id = a.opportunity_id
     where a.user_id = v_row.user_id and a.status <> 'ignored' and public.company_key(o.company) = any (v_keys)
     order by a.updated_at desc limit 10);
  update public.mail_message m set candidates = v_others where m.id = p_id;
  v_cited := v_row.found_title is not null and not v_row.title_guess;

  -- Le même événement, déjà noté sur une carte de l'employeur le jour du message.
  v_same := array(
    select x from unnest(v_others) x
     where exists (select 1 from public.application_event e
                    where e.application_id = x and e.step = v_row.step
                      and (e.occurred_at at time zone 'Europe/Zurich')::date
                          = (v_row.received_at at time zone 'Europe/Zurich')::date));
  if cardinality(v_same) = 1 then
    v_pick := v_same[1];
  elsif not v_cited and cardinality(v_others) > 0 then
    -- Sans intitulé : ses cartes chez l'employeur (règle de la § 1).
    v_same := array(
      select x from unnest(v_others) x
       where exists (select 1 from public.application_event e
                      where e.application_id = x and e.step = v_row.step
                        and (e.occurred_at at time zone 'Europe/Zurich')::date
                            >= (v_row.received_at at time zone 'Europe/Zurich')::date));
    v_pick := case when cardinality(v_same) = 1 then v_same[1]
                   when cardinality(v_others) = 1 then v_others[1] end;
    if v_pick is null then
      -- Plusieurs cartes possibles : la personne choisit (la ligne devient un rattachement ambigu).
      update public.mail_message m set
        application_id = null, candidates = v_others, found_company = null, found_title = null,
        found_offer = null, found_proof = null, title_guess = false,
        sure = m.sure and m.found_proof is not null
       where m.id = p_id;
      return public.mail_decide(p_id, case when p_why = 'sender' then 'sender'
                                           when v_row.found_proof is null then 'domain' else p_why end);
    end if;
  end if;
  if v_pick is not null then
    -- La ligne devient celle que `mail_discover` remet à `mail_record` : un rattachement.
    update public.mail_message m set
      application_id = v_pick, candidates = v_others, found_company = null, found_title = null,
      found_offer = null, found_proof = null, title_guess = false,
      sure = m.sure and m.found_proof is not null
     where m.id = p_id;
    return public.mail_decide(p_id, case when p_why = 'sender' then 'sender'
                                         when v_row.found_proof is null then 'domain' else p_why end);
  end if;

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
-- (worker) Une candidature trouvée (196), sous tous les noms de l'employeur : `found_names`
-- (alias du catalogue des firmes, remis par le worker) ; `title_guess` : l'intitulé est celui du
-- test ou de l'objet, pas celui d'un poste — il ne désigne jamais une carte par son intitulé.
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
  v_guess   boolean := coalesce((p_msg->>'title_guess')::boolean, false) and v_title is not null;
  v_given   text[] := public.mail_keys_given(p_msg->'found_names');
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

  v_keys := public.mail_found_keys(p_user, v_company, v_given);
  if v_offer is not null and not exists (
       select 1 from public.opportunity o
        where o.id = v_offer and public.company_key(o.company) = any (v_keys)
          and public.mail_offer_visible(p_user, o.id)) then
    v_offer := null;
  end if;
  if v_guess then
    v_offer := null;  -- un intitulé deviné ne prouve aucune annonce
  end if;
  if nullif(btrim(p_msg->>'quote'), '') is null then
    v_sure := false;
    v_why := coalesce(v_why, 'reading');
  end if;

  v_apps := public.mail_same_candidature(p_user, v_keys, case when v_guess then null else v_title end,
                                         v_offer, v_at, v_reading);
  if cardinality(v_apps) > 0 then
    return public.mail_record(p_user,
      (p_msg - 'found_company' - 'found_title' - 'found_offer' - 'found_proof' - 'found_names' - 'title_guess')
      || jsonb_build_object(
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
    sender_proof, found_keys, title_guess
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
    v_company, v_title, v_offer, v_proof, v_sender, v_given, v_guess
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
-- (personne) Ajouter une candidature trouvée (176), sous tous les noms de l'employeur ; un
-- intitulé tapé remplace celui deviné (`title_guess`).
-- -----------------------------------------------------------------------------
create or replace function public.mail_found_add(p_id uuid, p_title text default null, p_step text default null)
returns public.mail_message
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_msg    public.mail_message;
  v_title  text;
  v_typed  text := left(nullif(btrim(p_title), ''), 300);
  v_step   text;
  v_apps   uuid[];
  v_status text;
begin
  perform public.mail_found_guard();
  select * into v_msg from public.mail_message m
   where m.id = p_id and m.user_id = (select auth.uid()) for update;
  if not found then
    raise exception using errcode = '42501', message = 'Message introuvable.';
  end if;
  if v_msg.found_company is null or v_msg.application_id is not null
     or (cardinality(v_msg.candidates) > 0 and v_msg.why is distinct from 'other_post') then
    raise exception using errcode = 'P0001', message = 'Ce message n''est pas une candidature à ajouter.';
  end if;
  if v_msg.fate not in ('pending', 'dismissed', 'undone') then
    raise exception using errcode = 'P0001', message = 'Cette candidature est déjà dans Kairo.';
  end if;
  v_title := case when v_msg.title_guess then coalesce(v_typed, v_msg.found_title)
                  else coalesce(v_msg.found_title, v_typed) end;
  if v_title is null then
    raise exception using errcode = '22023', message = 'Écris l''intitulé du poste.';
  end if;
  v_step := coalesce(p_step, v_msg.step, (public.mail_steps_of(v_msg.reading))[1]);
  if not (v_step = any (public.mail_steps_of(v_msg.reading))) then
    raise exception using errcode = '22023', message = 'Étape impossible pour ce message.';
  end if;
  if v_msg.title_guess and v_typed is not null then
    update public.mail_message m set found_title = v_typed, title_guess = false where m.id = p_id;
  end if;

  v_apps := public.mail_same_candidature(v_msg.user_id,
              public.mail_found_keys(v_msg.user_id, v_msg.found_company, v_msg.found_keys),
              case when v_msg.title_guess and v_typed is null then null else v_title end,
              v_msg.found_offer, v_msg.received_at, v_msg.reading);
  if cardinality(v_apps) > 1 then
    update public.mail_message m set candidates = v_apps, step = v_step, fate = 'pending',
           why = 'ambiguous', updated_at = now()
     where m.id = p_id
    returning * into v_msg;
    return v_msg;
  elsif cardinality(v_apps) = 1 then
    update public.mail_message m set candidates = v_apps where m.id = p_id;
    select a.status into v_status from public.application a where a.id = v_apps[1];
    if v_msg.reading = 'ack' and v_status <> 'saved' then
      update public.mail_message m set application_id = v_apps[1], fate = 'noted', why = null,
             decided_by = 'person', updated_at = now()
       where m.id = p_id
      returning * into v_msg;
      return v_msg;
    end if;
    return public.mail_effect(p_id, v_apps[1], v_step, 'person');
  end if;
  return public.mail_found_create(p_id, v_title, v_step, 'person');
end $$;

-- -----------------------------------------------------------------------------
-- (personne) Confirmer l'intitulé d'une candidature créée sans intitulé écrit (`title_guess`) :
-- l'intitulé tapé remplace celui de son offre PRIVÉE née de ce message ; sinon il est gardé.
-- -----------------------------------------------------------------------------
create or replace function public.mail_found_confirm(p_id uuid, p_title text default null)
returns public.mail_message
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_msg   public.mail_message;
  v_title text := left(nullif(btrim(p_title), ''), 300);
begin
  perform public.mail_found_guard();
  select * into v_msg from public.mail_message m
   where m.id = p_id and m.user_id = (select auth.uid()) for update;
  if not found then
    raise exception using errcode = '42501', message = 'Message introuvable.';
  end if;
  if not v_msg.title_guess or v_msg.created_application is null then
    raise exception using errcode = 'P0001', message = 'Rien à confirmer pour ce message.';
  end if;
  if v_title is not null and v_msg.created_opportunity is not null then
    update public.opportunity o set title = v_title
     where o.id = v_msg.created_opportunity and o.added_by = v_msg.user_id and o.source = 'custom:email';
  end if;
  update public.mail_message m set title_guess = false,
         found_title = coalesce(v_title, m.found_title), updated_at = now()
   where m.id = p_id
  returning * into v_msg;
  return v_msg;
end $$;

-- -----------------------------------------------------------------------------
-- (worker) Réessayer la décision des messages en attente — TOUS, quelle que soit leur raison —
-- et, pour un rattrapage, enregistrer des messages relus dans la boîte, le tout dans l'ordre des
-- dates (un accusé fait partir la carte, le test qui suit s'y rattache).
--
-- `p_items` : [{id, sure, why, proof, reading, application_id, title, names}] — ce que le worker
-- refait sans relire le message : la preuve de l'expéditeur par son domaine gardé (`proof`), la
-- lecture par sa citation gardée (`sure` : pour un rattaché, lecture sûre ET expéditeur prouvé ;
-- pour une trouvée, la lecture seule ; `why` : 'domain', 'reading' ou rien), « autre » quand la
-- citation remercie d'un test passé (`reading`), la candidature dont l'intitulé est écrit dans
-- l'objet (`application_id`, parmi les possibles), l'intitulé du test ou de l'objet pour une
-- trouvée qui n'en a pas (`title`, deviné) et les alias de son employeur (`names`).
-- `p_new` : [{kind: 'record' | 'discover', msg}] — les messages relus, tels que le worker les
-- remet à `mail_record` / `mail_discover`.
-- `p_due` : seulement les messages dont l'essai est dû. `p_dry` (par défaut) : tout est fait puis
-- défait (point de sauvegarde), le résultat est rendu sans rien écrire.
-- Rend [{id, before, fate, why, tries, next_try_at, step, application_id, created_application}],
-- [{message_key, new, fate, why, …}] pour un message relu, {id, skipped} ou {…, error}.
-- Jamais de contenu de message.
-- -----------------------------------------------------------------------------
create or replace function public.mail_retry(
  p_user uuid, p_items jsonb, p_new jsonb default '[]'::jsonb, p_dry boolean default true,
  p_due boolean default true
) returns jsonb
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
  v_tries  integer;
  v_sure   boolean;
  v_why    text;
  v_proof  text;
  v_app    uuid;
  v_title  text;
  v_keys   text[];
  v_apps   uuid[];
  v_delay  interval[] := array[interval '1 hour', interval '6 hours', interval '24 hours', interval '72 hours'];
begin
  if p_user is null or not exists (select 1 from auth.users u where u.id = p_user) then
    raise exception using errcode = '22023', message = 'Compte inconnu.';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items) > 500
     or jsonb_typeof(p_new) is distinct from 'array' or jsonb_array_length(p_new) > 500 then
    raise exception using errcode = '22023', message = 'Des listes de 500 messages au plus.';
  end if;
  if not public.mail_has_access(p_user) then
    raise exception using errcode = '42501', message = 'Abonnement Kairo requis : rien ne se rejoue sans lui.';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) i
              where ((i->>'proof') is not null
                     and (i->>'proof') not in ('platform', 'posting', 'known', 'official', 'name'))
                 or (nullif(i->>'why', '') is not null and i->>'why' not in ('domain', 'reading'))
                 or (nullif(i->>'reading', '') is not null and i->>'reading' <> 'other')) then
    raise exception using errcode = '22023', message = 'Un essai ne garde que les raisons du worker.';
  end if;
  if exists (select 1 from jsonb_array_elements(p_new) n
              where n->>'kind' is null or n->>'kind' not in ('record', 'discover')
                 or jsonb_typeof(n->'msg') is distinct from 'object') then
    raise exception using errcode = '22023', message = 'Un message relu est à enregistrer ou à trouver.';
  end if;

  begin
    for r in
      select x.at, x.id, x.kind, x.item from (
        select m.received_at as at, m.id, 'retry'::text as kind, i as item
          from jsonb_array_elements(p_items) i
          join public.mail_message m on m.id = (i->>'id')::uuid and m.user_id = p_user
        union all
        select (n->'msg'->>'received_at')::timestamptz, null::uuid, n->>'kind', n->'msg'
          from jsonb_array_elements(p_new) n
      ) x
      order by x.at, x.kind, x.id
    loop
      -- Un message relu : enregistré comme par la passe (la base décide) ; une erreur sur lui
      -- est dite, le reste continue.
      if r.kind in ('record', 'discover') then
        begin
          if r.kind = 'record' then
            v_new := public.mail_record(p_user, r.item);
          else
            v_new := public.mail_discover(p_user, r.item);
          end if;
          v_done := v_done || jsonb_build_object(
            'message_key', lower(r.item->>'message_key'), 'new', true, 'id', v_new.id,
            'fate', v_new.fate, 'why', v_new.why, 'reading', v_new.reading, 'step', v_new.step,
            'tries', v_new.tries, 'next_try_at', v_new.next_try_at,
            'application_id', v_new.application_id, 'created_application', v_new.created_application);
        exception when others then
          v_done := v_done || jsonb_build_object(
            'message_key', lower(r.item->>'message_key'), 'new', true, 'error', sqlstate);
        end;
        continue;
      end if;

      select * into v_row from public.mail_message m where m.id = r.id for update;
      -- Dû : son essai est passé ; jamais celui qui attend la personne (`next_try_at` vide).
      if v_row.fate <> 'pending' or (p_due and (v_row.next_try_at is null or v_row.next_try_at > now())) then
        v_out := v_out || jsonb_build_object('id', r.id, 'skipped', true);
        continue;
      end if;
      v_before := v_row.why;
      v_tries := v_row.tries;
      v_sure := coalesce((r.item->>'sure')::boolean, false);
      v_why := nullif(r.item->>'why', '');
      v_proof := nullif(r.item->>'proof', '');
      -- Un expéditeur non authentifié à la réception ne le devient jamais.
      if v_row.why = 'sender' then
        v_sure := false;
        v_why := 'sender';
      end if;

      begin
        if r.item->>'reading' = 'other' then
          -- La citation remercie d'un test passé : « autre » aujourd'hui, rien à appliquer.
          update public.mail_message m set reading = 'other', step = null, in_process = false,
                 fate = 'noted', why = null, updated_at = now()
           where m.id = r.id
          returning * into v_new;
        elsif v_row.found_company is null then
          v_app := nullif(r.item->>'application_id', '')::uuid;
          update public.mail_message m set
            sure = v_sure, sender_proof = coalesce(v_proof, m.sender_proof),
            application_id = case when m.application_id is null and v_app = any (m.candidates)
                                  then v_app else m.application_id end
           where m.id = r.id;
          v_new := public.mail_decide(r.id, v_why);
        else
          v_title := left(nullif(btrim(r.item->>'title'), ''), 300);
          update public.mail_message m set
            sure = v_sure, sender_proof = coalesce(v_proof, m.sender_proof),
            found_proof = coalesce(m.found_proof, case when v_proof = 'platform' then 'platform'
                                                       when v_proof is not null then 'domain' end),
            found_keys = (select coalesce(array_agg(distinct k order by k), '{}')
                            from unnest(m.found_keys || public.mail_keys_given(r.item->'names')) k
                           where k <> ''),
            title_guess = m.title_guess or (m.found_title is null and v_title is not null),
            found_title = coalesce(m.found_title, v_title)
           where m.id = r.id
          returning * into v_row;
          v_keys := public.mail_found_keys(p_user, v_row.found_company, v_row.found_keys);
          v_apps := public.mail_same_candidature(p_user, v_keys,
                      case when v_row.title_guess then null else v_row.found_title end,
                      v_row.found_offer, v_row.received_at, v_row.reading);
          if cardinality(v_apps) > 0 then
            update public.mail_message m set
              application_id = case when cardinality(v_apps) = 1 then v_apps[1] end,
              candidates = v_apps, found_company = null, found_title = null, found_offer = null,
              found_proof = null, title_guess = false, sure = m.sure and m.found_proof is not null
             where m.id = r.id;
            v_new := public.mail_decide(r.id, case when v_why = 'sender' then 'sender'
                                                   when v_row.found_proof is null then 'domain' else v_why end);
          else
            v_new := public.mail_found_settle(r.id, v_why);
          end if;
        end if;

        -- L'essai compté ; encore en attente → le suivant, plus tard, ou la personne.
        if v_new.fate = 'pending' then
          v_tries := least(v_tries + 1, 100);
          update public.mail_message m set
            tries = v_tries, tried_at = now(),
            next_try_at = case when m.why in ('offer', 'sender') or v_tries >= 5 then null
                               else now() + v_delay[v_tries] end,
            redecided_at = case when m.why is distinct from v_before then now() else m.redecided_at end
           where m.id = r.id
          returning * into v_new;
        else
          update public.mail_message m set tried_at = now(), redecided_at = now()
           where m.id = r.id
          returning * into v_new;
        end if;
        v_done := v_done || jsonb_build_object(
          'id', v_new.id, 'before', v_before, 'fate', v_new.fate, 'why', v_new.why,
          'tries', v_new.tries, 'next_try_at', v_new.next_try_at, 'step', v_new.step,
          'reading', v_new.reading, 'application_id', v_new.application_id,
          'created_application', v_new.created_application);
      exception when others then
        v_done := v_done || jsonb_build_object('id', r.id, 'before', v_before, 'error', sqlstate);
      end;
    end loop;
    if p_dry then
      raise exception using errcode = 'KRDRY', message = 'essai à blanc';
    end if;
  exception when sqlstate 'KRDRY' then
    null;
  end;
  return v_out || v_done;
end $$;

revoke all on function public.mail_retry_schedule() from public, anon, authenticated, service_role;
revoke all on function public.mail_retry_rearm() from public, anon, authenticated, service_role;
revoke all on function public.mail_found_keys(uuid, text, text[]) from public, anon, authenticated, service_role;
revoke all on function public.mail_keys_given(jsonb) from public, anon, authenticated, service_role;
revoke all on function public.mail_decide(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.mail_found_settle(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.mail_firm_offers(uuid, text, text[], text[]) from public, anon, authenticated;
revoke all on function public.mail_discover(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.mail_retry(uuid, jsonb, jsonb, boolean, boolean) from public, anon, authenticated;
revoke all on function public.mail_found_add(uuid, text, text) from public, anon;
revoke all on function public.mail_found_confirm(uuid, text) from public, anon;
grant execute on function public.mail_firm_offers(uuid, text, text[], text[]), public.mail_discover(uuid, jsonb),
  public.mail_retry(uuid, jsonb, jsonb, boolean, boolean) to service_role;
grant execute on function public.mail_found_add(uuid, text, text), public.mail_found_confirm(uuid, text)
  to authenticated;

notify pgrst, 'reload schema';

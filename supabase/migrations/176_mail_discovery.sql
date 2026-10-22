-- =============================================================================
-- 176 — Courrier : les candidatures TROUVÉES dans les e-mails
--       (demande de Ben du 22/10/2026 : « que ça capte tout ce à quoi j'ai postulé » ;
--       brief « mail-decouverte » de Cowork ; suite des 155-156, docs/MAILSYNC.md § 7).
--
-- Jusqu'ici un message de recruteur qui ne se rattachait à aucune candidature était oublié :
-- l'accusé « Thank you for applying » d'une candidature jamais saisie dans Kairo était perdu.
-- Désormais le worker la TROUVE. Le modèle recopie l'employeur et l'intitulé du poste, le code
-- les retrouve mot pour mot dans le message (sinon jetés) et dit si l'employeur est PROUVÉ
-- (une plateforme de recrutement connue, ou le domaine d'une annonce de cet employeur) ; il
-- remet ici ce qu'il a lu (`mail_discover`), et LA BASE décide :
--
--   même candidature   même employeur (nom normalisé + alias explicites du Réseau) et même
--                      intitulé l'année mise à part (`mail_post_key`, miroir de `postKey` de
--                      l'app), candidature en Wishlist ou envoyée à un mois près — pour une
--                      réponse (refus, test, entretien, offre), jusqu'à six mois avant ; ou la
--                      même annonce : le message s'y RATTACHE (`mail_record`, règles de la 155),
--                      aucune carte n'est recréée ;
--   créée seule        expéditeur authentifié ET employeur prouvé ET citation retrouvée ET
--                      intitulé écrit ET pas une offre : la candidature naît à l'étape que le
--                      message prouve (Candidaté, refus, test, entretien), datée du message ;
--   à vérifier         tout le reste : Courrier la montre avec sa raison, la personne l'ajoute
--                      en un clic (`mail_found_add`) ou toutes d'un coup (`mail_found_add_all`).
--
-- Son offre : celle du catalogue quand l'annonce est PROUVÉE (un lien https du message qui a
-- sa clé d'annonce, ou employeur + intitulé exacts — le worker le dit, la base vérifie que le
-- compte la voit et qu'elle est bien de cet employeur) ; sinon une offre PRIVÉE du compte,
-- comme l'ajout à la main du kanban (source `custom:email`, rangée en stage si l'intitulé le
-- dit, sinon en emploi). Annuler (`mail_found_undo`) retire la carte si rien ne l'a touchée
-- depuis ; sinon seulement l'étape posée (`mail_undo`), la carte reste. Rien d'autre n'est
-- jamais supprimé.
--
-- Ce qui est gardé en plus d'un message : l'employeur et l'intitulé CITÉS (200 et 300
-- caractères), l'offre prouvée, la preuve, la candidature et l'offre créées. Jamais le corps.
--
--   mail_post_key           l'intitulé comparable d'un poste (sans casse, accents, ponctuation,
--                           mention de genre ni année) ;
--   mail_offers_of          (worker) les offres que le compte voit chez cet employeur, et
--                           celles qu'un lien du message désigne ;
--   mail_discover           (worker) enregistre une candidature trouvée, la rattache ou la crée ;
--   mail_found_add          (personne) ajoute une candidature trouvée « à vérifier » ;
--   mail_found_add_all      (personne) toutes celles qui ont leur intitulé, sauf les offres ;
--   mail_found_undo         (personne) annule : la carte créée part si rien ne l'a touchée.
--
-- Suppose : 155 (courrier), 096 (clé d'annonce), 140 (paywall), 152 (`company_key`). ADDITIVE :
-- des colonnes ajoutées, la contrainte `mail_message_why_check` ÉLARGIE ('no_title'), des
-- fonctions nouvelles ; aucune fonction de la 155 n'est remplacée. Rejouable. Sans elle, l'app
-- et les workers tournent comme avant (un message rattaché à rien reste oublié).
-- Retour arrière : supabase/rollback/176_mail_discovery_down.sql.
-- =============================================================================

alter table public.mail_message
  add column if not exists found_company       text,
  add column if not exists found_title         text,
  add column if not exists found_offer         uuid references public.opportunity(id) on delete set null,
  add column if not exists found_proof         text,
  add column if not exists created_application uuid references public.application(id) on delete set null,
  add column if not exists created_opportunity uuid references public.opportunity(id) on delete set null;

comment on column public.mail_message.found_company is
  'Candidature trouvée : l''employeur, CITÉ mot pour mot dans le message (vérifié par le worker).';
comment on column public.mail_message.found_title is
  'Candidature trouvée : l''intitulé du poste, CITÉ mot pour mot ; null s''il n''est pas écrit.';
comment on column public.mail_message.found_offer is
  'L''offre du catalogue dont l''annonce est prouvée (lien du message, ou employeur + intitulé exacts).';
comment on column public.mail_message.found_proof is
  'Pourquoi l''employeur est prouvé : platform (plateforme de recrutement connue) ou domain (domaine d''une annonce de cet employeur).';
comment on column public.mail_message.created_application is
  'La candidature que ce message a créée (Annuler la retire si rien ne l''a touchée depuis).';

alter table public.mail_message drop constraint if exists mail_message_found_check;
alter table public.mail_message add constraint mail_message_found_check check (
  (found_company is null or char_length(found_company) between 1 and 200)
  and (found_title is null or (found_company is not null and char_length(found_title) between 1 and 300))
  and (found_proof is null or found_proof in ('platform', 'domain'))
  and (created_application is null or found_company is not null)
);

-- Élargie : 'no_title' (l'e-mail n'écrit pas l'intitulé), 'other_post' (un autre poste chez un
-- employeur où la personne a déjà une candidature), 'limit' (plafond d'offres privées atteint).
alter table public.mail_message drop constraint if exists mail_message_why_check;
alter table public.mail_message add constraint mail_message_why_check check (why is null or why in
  ('ambiguous', 'sender', 'domain', 'reading', 'not_live', 'not_sent', 'stale', 'offer', 'no_title',
   'other_post', 'limit'));

create index if not exists mail_message_found_idx on public.mail_message (user_id, received_at desc)
  where found_company is not null;
create index if not exists mail_message_created_idx on public.mail_message (created_application)
  where created_application is not null;

-- -----------------------------------------------------------------------------
-- L'intitulé comparable d'un poste : même règle que `postKey` de la page Entreprises (PR #79,
-- app/src/lib/company-history.ts ; valeurs attendues tenues par test_mail_discovery_db.py) — nom
-- normalisé comme une entreprise (`company_key`), sans mention de genre (« (H/F) », « m/w/d »,
-- « all genders ») ni année. Égalité seulement, jamais ressemblance : « Software Engineer
-- Intern, London » n'est pas celui de Paris ; le stage d'été 2027 est celui de 2026.
-- -----------------------------------------------------------------------------
create or replace function public.mail_post_key(p_title text) returns text
language sql stable
set search_path = ''
as $$
  select coalesce(string_agg(t.w, ' ' order by t.n), '')
  from unnest(string_to_array(public.company_key(
         regexp_replace(coalesce(p_title, ''),
           '\(?\y(?:[hfmwdxn](?:/[hfmwdxn]){1,2}|all genders?)\y\)?', ' ', 'gi')), ' '))
       with ordinality as t(w, n)
  where t.w <> '' and t.w !~ '^(19|20)[0-9][0-9]$'
$$;

-- Un intitulé de stage (rangement d'une offre privée née d'un e-mail) : ses mots le disent.
create or replace function public.mail_is_internship(p_title text) returns boolean
language sql stable
set search_path = ''
as $$
  select (' ' || public.company_key(p_title) || ' ') ~
    ' (intern|interns|internship|internships|stage|stages|stagiaire|stagiaires|praktikum|praktikant|praktikantin|werkstudent|werkstudentin|placement|alternance|alternant|alternante|apprenti|apprentie|apprentice|apprenticeship|working student|summer analyst|summer associate|co op) '
$$;

-- Les clés d'un employeur pour un compte : son nom normalisé et les alias de la même
-- organisation dans le Réseau du compte (mêmes clés que `mail_candidates`, 155).
create or replace function public.mail_keys_of(p_user uuid, p_company text) returns text[]
language sql stable
set search_path = ''
as $$
  select coalesce(array_agg(distinct ks.k order by ks.k) filter (where ks.k <> ''), '{}')
  from (
    select public.company_key(p_company) as k
    union
    select other.match_key
    from reseau.organization_alias named
    join reseau.organization_alias other
      on other.organization_id = named.organization_id and other.owner_id = named.owner_id
    where named.owner_id = p_user and named.match_key = public.company_key(p_company)
  ) ks
$$;

-- Une offre que ce compte voit : le catalogue (pas une offre réservée au propriétaire, sauf
-- pour lui) ou les siennes. Même règle que la lecture d'`opportunity` (033), pour un worker.
create or replace function public.mail_offer_visible(p_user uuid, p_offer uuid) returns boolean
language sql stable
set search_path = ''
as $$
  select exists (
    select 1 from public.opportunity o
     where o.id = p_offer
       and (o.added_by = p_user
            or (o.added_by is null and (not o.owner_only or p_user = public.kairo_owner_id()))))
$$;

-- Un compte a-t-il accès (paywall, 140) ? La règle de `kairo_has_access()`, pour un compte donné :
-- le worker n'a pas de session. Sans accès, rien ne se crée pour lui.
create or replace function public.mail_has_access(p_user uuid) returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select not public.kairo_paywall_on()
      or p_user = public.kairo_owner_id()
      or public.kairo_subscribed(p_user)
$$;

-- -----------------------------------------------------------------------------
-- (worker) Les offres que le compte voit chez cet employeur (clés + alias), la ligne GARDÉE
-- de chaque groupe de doublons ; `by_link` : un lien https du message porte sa clé d'annonce
-- (`kairo_url_key`, 096). Les liens ne sont pas gardés : ils servent à la comparaison.
-- -----------------------------------------------------------------------------
create or replace function public.mail_offers_of(p_user uuid, p_company text, p_links text[] default '{}')
returns table (id uuid, title text, url text, by_link boolean)
language sql stable
security definer
set search_path = ''
as $$
  with keys as (
    select public.mail_keys_of(p_user, p_company) as ks
  ), links as (
    select coalesce(array_agg(distinct public.kairo_url_key(x.l)), '{}') as ls
    from (select l from unnest(coalesce(p_links, '{}'::text[])) l
           where l ~ '^https://[^\s<>"]+$' and char_length(l) <= 2000
           limit 30) x
  ), hits as (
    -- Par le nom : les offres vivantes (index `opportunity_company_key_idx`, 152 ; 4 ms au lieu
    -- de 400 sur le catalogue du 22/10). Par un lien du message : toutes, même retirées (index
    -- `opportunity_url_key_idx`, 096), toujours de cet employeur.
    select coalesce(o.duplicate_of, o.id) as kept, false as by_link
    from public.opportunity o, keys
    where cardinality(keys.ks) > 0 and o.expired_at is null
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
-- La même candidature, déjà dans Kairo (au plus dix) : la même annonce (quel que soit son
-- statut : une candidature par offre), ou même employeur + même intitulé comparable, en
-- Wishlist ou envoyée à un mois près du message — et pour une réponse (refus, test, entretien,
-- offre), envoyée jusqu'à six mois avant lui.
-- -----------------------------------------------------------------------------
create or replace function public.mail_same_candidature(
  p_user uuid, p_keys text[], p_title text, p_offer uuid, p_at timestamptz, p_reading text
) returns uuid[]
language sql stable
set search_path = ''
as $$
  select coalesce(array_agg(x.id order by x.updated_at desc), '{}')
  from (
    select a.id, a.updated_at
    from public.application a
    join public.opportunity o on o.id = a.opportunity_id
    where a.user_id = p_user
      and (
        (p_offer is not null
         and (a.opportunity_id = p_offer or o.duplicate_of = p_offer
              or a.opportunity_id = (select o2.duplicate_of from public.opportunity o2 where o2.id = p_offer)))
        or (a.status <> 'ignored'
            and public.mail_post_key(p_title) <> ''
            and public.company_key(o.company) = any (p_keys)
            and public.mail_post_key(o.title) = public.mail_post_key(p_title)
            and (a.status = 'saved'
                 or abs(coalesce(a.applied_at, (a.created_at at time zone 'Europe/Zurich')::date)
                        - (p_at at time zone 'Europe/Zurich')::date) <= 31
                 or (p_reading <> 'ack'
                     and coalesce(a.applied_at, (a.created_at at time zone 'Europe/Zurich')::date)
                         between ((p_at at time zone 'Europe/Zurich') - interval '6 months')::date
                             and (p_at at time zone 'Europe/Zurich')::date)))
      )
    order by a.updated_at desc
    limit 10
  ) x
$$;

-- -----------------------------------------------------------------------------
-- (interne) Crée la candidature d'un message trouvé : l'offre prouvée, sinon une offre privée ;
-- la candidature datée du message ; puis l'effet de la 155 (`mail_effect` : étape, colonne,
-- échéance, « en process »). Jamais appelé directement.
-- -----------------------------------------------------------------------------
create or replace function public.mail_found_create(p_id uuid, p_title text, p_step text, p_by text)
returns public.mail_message
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_msg   public.mail_message;
  v_title text := left(nullif(btrim(p_title), ''), 300);
  v_opp   uuid;
  v_made  uuid;
  v_app   uuid;
  v_space text;
begin
  select * into v_msg from public.mail_message m where m.id = p_id for update;
  if not found or v_msg.found_company is null then
    raise exception using errcode = '42501', message = 'Message introuvable.';
  end if;
  if v_title is null then
    raise exception using errcode = '22023', message = 'Écris l''intitulé du poste.';
  end if;
  -- L'offre prouvée, par sa ligne GARDÉE quand elle est la copie d'une autre (091).
  v_opp := coalesce((select o.duplicate_of from public.opportunity o where o.id = v_msg.found_offer),
                    v_msg.found_offer);
  if v_opp is not null and not public.mail_offer_visible(v_msg.user_id, v_opp) then
    v_opp := null;
  end if;
  if v_opp is not null and exists (select 1 from public.application a
                                    where a.user_id = v_msg.user_id
                                      and a.opportunity_id in (v_opp, v_msg.found_offer)) then
    raise exception using errcode = 'P0001', message = 'Cette candidature est déjà dans Kairo.';
  end if;
  if v_opp is null then
    v_space := case when public.mail_is_internship(v_title) then 'internship' else 'job' end;
    insert into public.opportunity (dedupe_hash, space, kind, title, company, location, source,
                                    added_by, owner_only)
    values ('manual:' || v_msg.user_id::text || ':email:' || gen_random_uuid()::text, v_space,
            v_space, v_title, v_msg.found_company, '', 'custom:email', v_msg.user_id, false)
    returning id into v_opp;
    v_made := v_opp;
  end if;
  -- Datée du message (« date de candidature = date du message ») ; l'effet la fait avancer.
  insert into public.application (user_id, opportunity_id, status, applied_at, current_step)
  values (v_msg.user_id, v_opp, 'saved', (v_msg.received_at at time zone 'Europe/Zurich')::date, 'wishlist')
  returning id into v_app;
  update public.mail_message m set candidates = array[v_app] where m.id = p_id;
  perform public.mail_effect(p_id, v_app, p_step, p_by);
  update public.mail_message m set created_application = v_app, created_opportunity = v_made,
         why = null, updated_at = now()
   where m.id = p_id
  returning * into v_msg;
  return v_msg;
end $$;

-- -----------------------------------------------------------------------------
-- (worker) Une candidature trouvée dans un message qui ne se rattachait à aucune : la même
-- est déjà là → rattachée (`mail_record`) ; sinon créée seule quand tout est prouvé, ou « à
-- vérifier ». Le même message relu (même empreinte) rend la ligne déjà là, sans rien rejouer.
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
  v_reading text := p_msg->>'reading';
  v_step    text := nullif(p_msg->>'step', '');
  v_sure    boolean := coalesce((p_msg->>'sure')::boolean, false);
  v_why     text := nullif(p_msg->>'why', '');
  v_at      timestamptz := (p_msg->>'received_at')::timestamptz;
  v_keys    text[];
  v_apps    uuid[];
  v_others  uuid[];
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
  -- Ses AUTRES candidatures chez cet employeur (un autre intitulé) : peut-être la même, mal
  -- nommée ; la personne choisit — l'y rattacher, ou l'ajouter. Jamais créée seule.
  v_others := array(
    select a.id from public.application a join public.opportunity o on o.id = a.opportunity_id
     where a.user_id = p_user and a.status <> 'ignored' and public.company_key(o.company) = any (v_keys)
     order by a.updated_at desc limit 10);

  insert into public.mail_message (
    user_id, channel, message_key, received_at, sender_domain, subject, reading, quote,
    application_id, candidates, step, step_day, step_at, due_day, due_at, duration_min, platform,
    link, in_process, sure, fate, why, found_company, found_title, found_offer, found_proof
  ) values (
    p_user, p_msg->>'channel', lower(p_msg->>'message_key'), v_at,
    lower(p_msg->>'sender_domain'), left(nullif(btrim(p_msg->>'subject'), ''), 200), v_reading,
    left(nullif(btrim(p_msg->>'quote'), ''), 300),
    null, v_others, v_step,
    (p_msg->>'step_day')::date, (p_msg->>'step_at')::timestamptz,
    (p_msg->>'due_day')::date, (p_msg->>'due_at')::timestamptz,
    (p_msg->>'duration_min')::integer, left(nullif(btrim(p_msg->>'platform'), ''), 120),
    nullif(p_msg->>'link', ''),
    coalesce((p_msg->>'in_process')::boolean, false), v_sure, 'noted', null,
    v_company, v_title, v_offer, v_proof
  )
  on conflict (user_id, channel, message_key) do nothing
  returning * into v_row;
  if v_row.id is null then
    select * into v_row from public.mail_message m
     where m.user_id = p_user and m.channel = p_msg->>'channel' and m.message_key = lower(p_msg->>'message_key');
    return v_row;
  end if;

  -- La raison d'attendre la personne, la plus grave d'abord ; aucune → créée seule.
  v_why := case
    when v_why = 'sender' then 'sender'
    when v_proof is null then 'domain'
    when not v_sure then coalesce(v_why, 'reading')
    when v_reading = 'offer' then 'offer'
    when cardinality(v_others) > 0 then 'other_post'
    when v_title is null then 'no_title'
  end;
  if v_why is null then
    begin
      return public.mail_found_create(v_row.id, v_title, v_step, 'kairo');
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
   where m.id = v_row.id
  returning * into v_row;
  return v_row;
end $$;

-- -----------------------------------------------------------------------------
-- Paywall des fonctions de la personne (140) : un compte sans accès n'ajoute ni ne retire rien.
-- -----------------------------------------------------------------------------
create or replace function public.mail_found_guard() returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception using errcode = '42501', message = 'Connexion requise.';
  end if;
  if not public.kairo_has_access() then
    raise exception using errcode = '42501', message = 'Abonnement Kairo requis : abonne-toi pour continuer.';
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- (personne) Ajouter une candidature trouvée « à vérifier » : l'intitulé tapé quand l'e-mail
-- ne l'écrit pas, le type d'un entretien. La même est déjà là → rattachée (plusieurs : la
-- personne choisit, comme un message ambigu de la 155).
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
  -- Une candidature trouvée pas encore dans le Pipeline ; avec des candidatures possibles, seulement
  -- « un autre poste » (l'ajouter en plus est le choix de la personne) — pas une ambiguïté.
  if v_msg.found_company is null or v_msg.application_id is not null
     or (cardinality(v_msg.candidates) > 0 and v_msg.why is distinct from 'other_post') then
    raise exception using errcode = 'P0001', message = 'Ce message n''est pas une candidature à ajouter.';
  end if;
  if v_msg.fate not in ('pending', 'dismissed', 'undone') then
    raise exception using errcode = 'P0001', message = 'Cette candidature est déjà dans Kairo.';
  end if;
  v_title := coalesce(v_msg.found_title, left(nullif(btrim(p_title), ''), 300));
  if v_title is null then
    raise exception using errcode = '22023', message = 'Écris l''intitulé du poste.';
  end if;
  v_step := coalesce(p_step, v_msg.step, (public.mail_steps_of(v_msg.reading))[1]);
  if not (v_step = any (public.mail_steps_of(v_msg.reading))) then
    raise exception using errcode = '22023', message = 'Étape impossible pour ce message.';
  end if;

  v_apps := public.mail_same_candidature(v_msg.user_id, public.mail_keys_of(v_msg.user_id, v_msg.found_company),
                                          v_title, v_msg.found_offer, v_msg.received_at, v_msg.reading);
  if cardinality(v_apps) > 1 then
    update public.mail_message m set candidates = v_apps, step = v_step, fate = 'pending',
           why = 'ambiguous', updated_at = now()
     where m.id = p_id
    returning * into v_msg;
    return v_msg;
  elsif cardinality(v_apps) = 1 then
    update public.mail_message m set candidates = v_apps where m.id = p_id;
    select a.status into v_status from public.application a where a.id = v_apps[1];
    -- Un accusé d'une candidature déjà envoyée : rattaché, noté, rien ne bouge (155).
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
-- (personne) « Tout ajouter » : les candidatures trouvées à vérifier qui ont leur intitulé,
-- de la plus ancienne à la plus récente (l'accusé crée la carte, le refus qui suit s'y
-- rattache). Une offre se confirme une par une, jamais en lot.
-- -----------------------------------------------------------------------------
create or replace function public.mail_found_add_all() returns setof public.mail_message
language plpgsql
security definer
set search_path = ''
as $$
declare
  r record;
begin
  perform public.mail_found_guard();
  for r in
    select m.id from public.mail_message m
     where m.user_id = (select auth.uid()) and m.fate = 'pending' and m.found_company is not null
       and m.found_title is not null and m.application_id is null and cardinality(m.candidates) = 0
       and m.reading <> 'offer'
     order by m.received_at, m.id
  loop
    return next public.mail_found_add(r.id);
  end loop;
end $$;

-- -----------------------------------------------------------------------------
-- (personne) Annuler une candidature trouvée. La carte créée par ce message part — avec son
-- offre privée — si rien ne l'a touchée depuis (aucune autre étape, aucune note, aucun autre
-- e-mail, pas modifiée) ; sinon seulement l'étape de ce message (`mail_undo`), la carte reste.
-- Un message qui n'a rien créé : `mail_undo`, tel quel.
-- -----------------------------------------------------------------------------
create or replace function public.mail_found_undo(p_id uuid) returns public.mail_message
language plpgsql
security definer
set search_path = ''
as $$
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
end $$;

revoke all on function public.mail_post_key(text) from public, anon, authenticated, service_role;
revoke all on function public.mail_is_internship(text) from public, anon, authenticated, service_role;
revoke all on function public.mail_keys_of(uuid, text) from public, anon, authenticated, service_role;
revoke all on function public.mail_offer_visible(uuid, uuid) from public, anon, authenticated, service_role;
revoke all on function public.mail_has_access(uuid) from public, anon, authenticated, service_role;
revoke all on function public.mail_same_candidature(uuid, text[], text, uuid, timestamptz, text) from public, anon, authenticated, service_role;
revoke all on function public.mail_found_create(uuid, text, text, text) from public, anon, authenticated, service_role;
revoke all on function public.mail_found_guard() from public, anon, authenticated, service_role;
revoke all on function public.mail_offers_of(uuid, text, text[]) from public, anon, authenticated;
revoke all on function public.mail_discover(uuid, jsonb) from public, anon, authenticated;
revoke all on function public.mail_found_add(uuid, text, text) from public, anon, service_role;
revoke all on function public.mail_found_add_all() from public, anon, service_role;
revoke all on function public.mail_found_undo(uuid) from public, anon, service_role;
grant execute on function public.mail_offers_of(uuid, text, text[]), public.mail_discover(uuid, jsonb) to service_role;
grant execute on function public.mail_found_add(uuid, text, text), public.mail_found_add_all(),
  public.mail_found_undo(uuid) to authenticated;

notify pgrst, 'reload schema';

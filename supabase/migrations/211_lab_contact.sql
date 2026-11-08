-- =============================================================================
-- 211 — Recherche en labo, partie 2 : écrire à un labo (26/10/2026, docs/recherche/RAPPORT.md).
--   Écrite comme 188, renumérotée 193 le 26/10 (après la 192, ex-187, de la partie 1),
--   puis 211 le 08/11 (la 207 de main était en prod ; 208-210 prises par des branches ouvertes).
--
-- La personne ajoute un responsable de labo (CONTEXT.md) — son nom, son établissement, la page
-- qu'elle donne, et pour lire ses publications l'identifiant ORCID ou OpenAlex qu'elle colle.
-- Kairo ne trouve jamais un nom lui-même. Ses publications se lisent dans OpenAlex (données CC0)
-- par la file du worker ; le brouillon (e-mail court + variante LinkedIn) est écrit par le modèle
-- et vérifié par le code (`scraper/lab_contact.py`). Rien ne part : la personne copie.
--
--   lab_contact          un responsable de labo du compte, et sa « demande à un labo » : l'offre
--                        privée (`opportunity_id`, type `lab_request`, page du labo comme annonce)
--                        que suivent le Pipeline, les Échéances (relance datée par la personne) et
--                        le Courrier (par l'adresse exacte saisie, rien d'autre) ; `reseau_person_id` quand la personne
--                        l'a ajouté au Réseau. 50 au plus par compte ;
--   lab_paper            ses publications lues dans OpenAlex — écrites par le worker seul ;
--   lab_draft            un brouillon demandé (1 à 3 publications choisies) et ce que le worker en
--                        a fait — écrit par le worker seul ; la personne le lit et l'efface ;
--   lab_request_papers   demande la lecture des publications (job `lab_contact`, sans IA) ;
--   lab_request_draft    demande un brouillon : 8 par jour et par compte au plus, cadence bornée ;
--   llm_job              le type `lab_contact` (propriétaire → `claude-cli`, autre compte → `sdk`,
--                        quota et plafonds vérifiés par le worker AVANT l'appel) ;
--   Courrier             `mail_candidates` (155, recréée : colonne `senders`), `mail_offers_of`
--                        (176), `mail_found_settle` (207), `mail_same_candidature` (202),
--                        `mail_firm_offers` (200) : une demande à un labo ne se rattache que par
--                        l'adresse exacte, jamais par le domaine ni le nom de l'établissement ;
--   inbox_view           le type d'offre `lab_request` reconnu (corps de la 205, la liste des types).
--
-- RLS par compte `user_id = (select auth.uid())` ; politique RESTRICTIVE `paywall` (140) sur les
-- trois tables ; garde `paywall_guard` (140) sur ce qu'écrivent les RPC et sur le job qu'elles
-- ouvrent : sans abonnement, aucune demande.
-- ADDITIVE : trois tables, des fonctions nouvelles, un type de job ; six fonctions réécrites depuis
-- leur dernier corps en prod, chacune à un prédicat ou une colonne près (`mail_candidates` gagne
-- `senders` : supprimée puis recréée, appelée par le seul worker). Rejouable. Suppose 207.
-- À appliquer AVANT le déploiement de l'app (sans
-- elle, l'onglet « Écrire à un labo » dit qu'il n'est pas encore ouvert).
-- Retour arrière : supabase/rollback/211_lab_contact_down.sql.
-- =============================================================================

create table if not exists public.lab_contact (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null default auth.uid() references auth.users(id) on delete cascade,
  first_name          text not null constraint lab_contact_first_check check (char_length(btrim(first_name)) between 1 and 80),
  last_name           text not null constraint lab_contact_last_check check (char_length(btrim(last_name)) between 1 and 80),
  lab_name            text constraint lab_contact_lab_check check (lab_name is null or char_length(lab_name) <= 120),
  institution         text not null constraint lab_contact_institution_check check (char_length(btrim(institution)) between 1 and 160),
  page_url            text not null constraint lab_contact_page_check check (page_url ~ '^https://[^[:space:]]+$' and char_length(page_url) <= 500),
  email               text constraint lab_contact_email_check check (email is null or (email ~ '^[^@[:space:]]+@[^@[:space:]]+[.][^@[:space:]]+$' and char_length(email) <= 254)),
  author_ref          text constraint lab_contact_author_check check (author_ref is null or author_ref ~ '^([0-9]{4}-[0-9]{4}-[0-9]{4}-[0-9]{3}[0-9X]|A[0-9]{4,12})$'),
  period              text constraint lab_contact_period_check check (period is null or char_length(period) <= 120),
  language            text not null default 'en' constraint lab_contact_language_check check (language in ('fr', 'en')),
  opportunity_id      uuid references public.opportunity(id) on delete set null,
  reseau_person_id    uuid,
  papers_requested_at timestamptz,
  papers_at           timestamptz,
  papers_error        text constraint lab_contact_papers_error_check check (papers_error is null or papers_error in ('error', 'no_author', 'not_found', 'ambiguous', 'closed')),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

comment on table public.lab_contact is
  'Responsables de labo ajoutés par le compte (211) — jamais trouvés par Kairo — et leur demande à un labo (offre privée lab_request).';

create index if not exists lab_contact_user_idx on public.lab_contact (user_id, created_at desc);
create unique index if not exists lab_contact_one_per_person on public.lab_contact
  (user_id, lower(page_url), lower(btrim(last_name)), lower(btrim(first_name)));

create or replace function public.lab_contact_guard() returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  new.first_name  := btrim(regexp_replace(new.first_name, '[[:space:]]+', ' ', 'g'));
  new.last_name   := btrim(regexp_replace(new.last_name, '[[:space:]]+', ' ', 'g'));
  new.institution := btrim(regexp_replace(new.institution, '[[:space:]]+', ' ', 'g'));
  new.lab_name    := nullif(btrim(coalesce(new.lab_name, '')), '');
  new.period      := nullif(btrim(coalesce(new.period, '')), '');
  new.email       := nullif(lower(btrim(coalesce(new.email, ''))), '');
  new.updated_at  := now();
  -- L'offre liée est la sienne, privée (ajoutée par ce compte) : jamais une offre du catalogue.
  if new.opportunity_id is not null and not exists (
       select 1 from public.opportunity o where o.id = new.opportunity_id and o.added_by = new.user_id) then
    raise exception 'lab_contact : offre liée inconnue' using errcode = '23503';
  end if;
  if new.reseau_person_id is not null and not exists (
       select 1 from reseau.person p where p.id = new.reseau_person_id and p.owner_id = new.user_id) then
    raise exception 'lab_contact : contact du Réseau inconnu' using errcode = '23503';
  end if;
  if tg_op = 'INSERT' and (select count(*) from public.lab_contact c where c.user_id = new.user_id) >= 50 then
    raise exception 'lab_contact_limit : 50 responsables de labo au plus' using errcode = '23514';
  end if;
  return new;
end $$;

drop trigger if exists lab_contact_guard on public.lab_contact;
create trigger lab_contact_guard before insert or update on public.lab_contact
  for each row execute function public.lab_contact_guard();

create table if not exists public.lab_paper (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users(id) on delete cascade,
  lab_contact_id uuid not null references public.lab_contact(id) on delete cascade,
  work_id        text not null constraint lab_paper_work_check check (work_id ~ '^https://openalex[.]org/W[0-9]+$'),
  title          text not null constraint lab_paper_title_check check (char_length(btrim(title)) between 1 and 300),
  year           smallint,
  url            text not null constraint lab_paper_url_check check (url ~ '^https://' and char_length(url) <= 500),
  venue          text constraint lab_paper_venue_check check (venue is null or char_length(venue) <= 160),
  abstract       text constraint lab_paper_abstract_check check (abstract is null or char_length(abstract) <= 1500),
  position       smallint not null default 0,
  fetched_at     timestamptz not null default now(),
  constraint lab_paper_once unique (lab_contact_id, work_id)
);

comment on table public.lab_paper is
  'Publications publiques d''un responsable de labo, lues dans OpenAlex (CC0) par le worker (211).';

create index if not exists lab_paper_contact_idx on public.lab_paper (lab_contact_id, position);
create index if not exists lab_paper_user_idx on public.lab_paper (user_id);

create table if not exists public.lab_draft (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users(id) on delete cascade,
  lab_contact_id uuid not null references public.lab_contact(id) on delete cascade,
  papers         text[] not null constraint lab_draft_papers_check check (cardinality(papers) between 1 and 3),
  status         text not null default 'queued' constraint lab_draft_status_check check (status in ('queued', 'ready', 'failed')),
  subject        text constraint lab_draft_subject_check check (subject is null or char_length(subject) <= 200),
  body           text constraint lab_draft_body_check check (body is null or char_length(body) <= 6000),
  linkedin       text constraint lab_draft_linkedin_check check (linkedin is null or char_length(linkedin) <= 600),
  cited          text[] not null default '{}',
  error          text constraint lab_draft_error_check check (error is null or error in ('error', 'rejected', 'closed', 'quota', 'cap')),
  model          text,
  created_at     timestamptz not null default now(),
  ready_at       timestamptz
);

comment on table public.lab_draft is
  'Brouillons de prise de contact avec un labo (211) : écrits par le worker, vérifiés par le code, jamais envoyés par Kairo.';

create index if not exists lab_draft_contact_idx on public.lab_draft (lab_contact_id, created_at desc);
create index if not exists lab_draft_user_day_idx on public.lab_draft (user_id, created_at);
create index if not exists lab_draft_queued_idx on public.lab_draft (status) where status = 'queued';

-- --- RLS, paywall, droits -------------------------------------------------------------------

alter table public.lab_contact enable row level security;
alter table public.lab_paper   enable row level security;
alter table public.lab_draft   enable row level security;

drop policy if exists lab_contact_own on public.lab_contact;
create policy lab_contact_own on public.lab_contact for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists lab_paper_own on public.lab_paper;
create policy lab_paper_own on public.lab_paper for select to authenticated
  using (user_id = (select auth.uid()));
drop policy if exists lab_draft_own on public.lab_draft;
create policy lab_draft_own on public.lab_draft for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

do $$
begin
  if to_regprocedure('public.kairo_has_access()') is not null then
    drop policy if exists paywall on public.lab_contact;
    create policy paywall on public.lab_contact as restrictive for all to authenticated
      using ((select public.kairo_has_access())) with check ((select public.kairo_has_access()));
    drop policy if exists paywall on public.lab_paper;
    create policy paywall on public.lab_paper as restrictive for all to authenticated
      using ((select public.kairo_has_access())) with check ((select public.kairo_has_access()));
    drop policy if exists paywall on public.lab_draft;
    create policy paywall on public.lab_draft as restrictive for all to authenticated
      using ((select public.kairo_has_access())) with check ((select public.kairo_has_access()));
  end if;
  -- Les RPC `lab_request_*` écrivent en `security definer` (la politique ne les voit pas) : la
  -- garde de la 140 passe sur ce qu'elles écrivent, même quand le job du compte est déjà ouvert.
  -- Un worker (service_role, sans session) n'est pas concerné.
  if to_regprocedure('public.kairo_paywall_guard()') is not null then
    drop trigger if exists paywall_guard on public.lab_contact;
    create trigger paywall_guard before insert or update on public.lab_contact
      for each row execute function public.kairo_paywall_guard();
    drop trigger if exists paywall_guard on public.lab_draft;
    create trigger paywall_guard before insert on public.lab_draft
      for each row execute function public.kairo_paywall_guard();
  end if;
end
$$;

revoke all on public.lab_contact from public, anon, authenticated;
revoke all on public.lab_paper   from public, anon, authenticated;
revoke all on public.lab_draft   from public, anon, authenticated;
-- La personne écrit ce qu'elle sait de son responsable ; jamais les champs du worker.
grant select, delete on public.lab_contact to authenticated;
grant insert (first_name, last_name, lab_name, institution, page_url, email, author_ref, period, language,
              opportunity_id, reseau_person_id) on public.lab_contact to authenticated;
grant update (first_name, last_name, lab_name, institution, page_url, email, author_ref, period, language,
              opportunity_id, reseau_person_id) on public.lab_contact to authenticated;
grant select on public.lab_paper to authenticated;
grant select, delete on public.lab_draft to authenticated;
grant select, insert, update, delete on public.lab_contact, public.lab_paper, public.lab_draft to service_role;

-- --- cadence ------------------------------------------------------------------------------------

insert into public.rate_limit_rule (scope, max_hits, window_seconds, note) values
  ('lab_papers', 30, 3600, 'Écrire à un labo : lectures de publications demandées (211)'),
  ('lab_draft', 20, 3600, 'Écrire à un labo : brouillons demandés (211)')
on conflict (scope) do nothing;

-- --- le type de job `lab_contact` (même règle que la 177) -----------------------------------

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
  if not ('lab_contact' = any (v_kinds)) then
    v_kinds := array(select distinct k from unnest(v_kinds || array['lab_contact']) k order by k);
    alter table public.llm_job drop constraint if exists llm_job_kind_check;
    execute format('alter table public.llm_job add constraint llm_job_kind_check check (kind = any (array[%s]::text[]))',
                   (select string_agg(quote_literal(k), ', ' order by k) from unnest(v_kinds) k));
  end if;
end $$;

-- Le job du compte : un seul ouvert (index de la 018), il vide la file de ses demandes.
create or replace function public.lab_open_job(p_uid uuid) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  select id into v_id from public.llm_job
   where user_id = p_uid and kind = 'lab_contact' and status in ('queued', 'waiting', 'running')
   limit 1;
  if v_id is not null then
    return v_id;
  end if;
  begin
    insert into public.llm_job (user_id, kind, backend, payload)
    values (p_uid, 'lab_contact',
            case when p_uid = public.kairo_owner_id() then 'claude-cli' else 'sdk' end, '{}'::jsonb)
    returning id into v_id;
  exception when unique_violation then
    select id into v_id from public.llm_job
     where user_id = p_uid and kind = 'lab_contact' and status in ('queued', 'waiting', 'running')
     limit 1;
  end;
  return v_id;
end
$$;
revoke all on function public.lab_open_job(uuid) from public, anon, authenticated;

create or replace function public.lab_request_papers(p_contact uuid) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_ref text;
begin
  if v_uid is null then
    raise exception 'lab_request_papers : session requise' using errcode = '42501';
  end if;
  select author_ref into v_ref from public.lab_contact where id = p_contact and user_id = v_uid;
  if not found then
    raise exception 'lab_request_papers : responsable inconnu' using errcode = '22023';
  end if;
  if v_ref is null then
    raise exception 'lab_request_papers : identifiant ORCID ou OpenAlex manquant' using errcode = '22023';
  end if;
  if not (select allowed from public.rate_limit_hit('lab_papers')) then
    raise exception 'lab_request_papers : trop de demandes, réessaie plus tard' using errcode = '54000';
  end if;
  update public.lab_contact set papers_requested_at = now(), papers_error = null
   where id = p_contact and user_id = v_uid;
  return public.lab_open_job(v_uid);
end
$$;
revoke all on function public.lab_request_papers(uuid) from public, anon;
grant execute on function public.lab_request_papers(uuid) to authenticated;

create or replace function public.lab_request_draft(p_contact uuid, p_papers text[]) returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid    uuid := auth.uid();
  v_papers text[] := array(select distinct x from unnest(coalesce(p_papers, '{}')) as x where x is not null);
  v_found  integer;
  v_today  integer;
  v_id     uuid;
begin
  if v_uid is null then
    raise exception 'lab_request_draft : session requise' using errcode = '42501';
  end if;
  if not exists (select 1 from public.lab_contact where id = p_contact and user_id = v_uid) then
    raise exception 'lab_request_draft : responsable inconnu' using errcode = '22023';
  end if;
  if cardinality(v_papers) not between 1 and 3 then
    raise exception 'lab_request_draft : de 1 à 3 publications' using errcode = '22023';
  end if;
  select count(*) into v_found from public.lab_paper
   where lab_contact_id = p_contact and user_id = v_uid and work_id = any(v_papers);
  if v_found <> cardinality(v_papers) then
    raise exception 'lab_request_draft : publication inconnue' using errcode = '22023';
  end if;
  -- 8 brouillons par jour civil (Zurich) et par compte : au-delà, demain.
  select count(*) into v_today from public.lab_draft
   where user_id = v_uid
     and created_at >= (date_trunc('day', now() at time zone 'Europe/Zurich') at time zone 'Europe/Zurich');
  if v_today >= 8 then
    raise exception 'lab_draft_cap : 8 brouillons par jour, réessaie demain' using errcode = '54000';
  end if;
  if not (select allowed from public.rate_limit_hit('lab_draft')) then
    raise exception 'lab_request_draft : trop de demandes, réessaie plus tard' using errcode = '54000';
  end if;
  insert into public.lab_draft (user_id, lab_contact_id, papers)
  values (v_uid, p_contact, v_papers)
  returning id into v_id;
  perform public.lab_open_job(v_uid);
  return v_id;
end
$$;
revoke all on function public.lab_request_draft(uuid, text[]) from public, anon;
grant execute on function public.lab_request_draft(uuid, text[]) to authenticated;

-- -----------------------------------------------------------------------------
-- Courrier (155, 176) : une demande à un labo ne se rattache que par l'adresse EXACTE que la
-- personne a saisie (`lab_contact.email`) — jamais par le domaine ni le nom de l'établissement,
-- qui ramèneraient tout son courrier universitaire. Sans adresse : aucun rattachement.
-- `mail_candidates` gagne la colonne `senders` (signature changée : recréée) ; `mail_offers_of`
-- n'offre plus une demande à un labo comme preuve d'employeur.
-- -----------------------------------------------------------------------------
drop function if exists public.mail_candidates(uuid);
create function public.mail_candidates(p_user uuid)
returns table (
  application_id uuid, status text, current_step text, company text, title text, url text,
  keys text[], domains text[], last_event_at timestamptz, senders text[]
)
language sql stable
security definer
set search_path = ''
as $$
  with mine as (
    select a.id, a.status, a.current_step, a.updated_at, o.company, o.title, o.url,
           o.kind = 'lab_request' as lab,
           (select array_agg(distinct lower(btrim(lc.email)))
              from public.lab_contact lc
             where lc.user_id = p_user and lc.opportunity_id = o.id and lc.email is not null) as lab_senders,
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
  select m.id, m.status, m.current_step, m.company, m.title,
         case when m.lab then null else m.url end,
         case when m.lab then '{}'::text[] else m.keys end,
         case when m.lab then '{}'::text[] else array(
           select distinct mm.sender_domain
           from public.mail_message mm
           join public.application a2 on a2.id = mm.application_id
           join public.opportunity o2 on o2.id = a2.opportunity_id
           where mm.user_id = p_user and mm.fate = 'applied' and mm.decided_by = 'person'
             and reseau.organization_match_key(o2.company) = any (m.keys)
             -- La réponse d'un labo ne fait pas de l'université un domaine connu (211).
             and o2.kind is distinct from 'lab_request'
           order by 1
         ) end,
         (select max(e.occurred_at) from public.application_event e
           where e.application_id = m.id and e.occurred_at <= now()),
         case when m.lab then coalesce(m.lab_senders, '{}'::text[]) else '{}'::text[] end
  from mine m
  order by m.updated_at desc
  limit 500
$$;
revoke all on function public.mail_candidates(uuid) from public, anon, authenticated;
grant execute on function public.mail_candidates(uuid) to service_role;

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
    and o.kind is distinct from 'lab_request'  -- 211 : la page d'un labo ne prouve pas un employeur
  order by h.by_link desc, o.scraped_at desc, o.id
  limit 500
$$;
revoke all on function public.mail_offers_of(uuid, text, text[]) from public, anon, authenticated;
grant execute on function public.mail_offers_of(uuid, text, text[]) to service_role;

-- Courrier, par le nom (200, 202, 207) : la découverte (`mail_found_settle`), la même
-- candidature (`mail_same_candidature`) et les offres d'une firme suivie (`mail_firm_offers`)
-- ignorent une demande à un labo. Sans ceci, un accusé « Thank you for applying » d'une adresse
-- de l'université, seule carte de cet établissement, s'y rattacherait par le nom et la ferait
-- passer de Repéré à Candidaté. Corps de la 207, de la 202 et de la 200 (les dernières en prod au
-- 08/11), un seul prédicat ajouté à chacune.
create or replace function public.mail_found_settle(p_id uuid, p_why text)
returns public.mail_message
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.mail_message; v_keys text[]; v_others uuid[]; v_same uuid[]; v_pick uuid;
  v_why text; v_cited boolean;
begin
  select * into v_row from public.mail_message m where m.id = p_id for update;
  if not found or v_row.found_company is null then
    raise exception using errcode = '42501', message = 'Message introuvable.';
  end if;
  v_keys := public.mail_found_keys(v_row.user_id, v_row.found_company, v_row.found_keys);
  v_others := array(
    select a.id from public.application a join public.opportunity o on o.id = a.opportunity_id
     where a.user_id = v_row.user_id and a.status <> 'ignored' and public.company_key(o.company) = any (v_keys)
       and o.kind is distinct from 'lab_request'
     order by a.updated_at desc limit 10);
  update public.mail_message m set candidates = v_others where m.id = p_id;
  v_cited := v_row.found_title is not null and not v_row.title_guess;
  v_same := array(select x from unnest(v_others) x where exists (
    select 1 from public.application_event e where e.application_id = x and e.step = v_row.step
      and (e.occurred_at at time zone 'Europe/Zurich')::date = (v_row.received_at at time zone 'Europe/Zurich')::date));
  if cardinality(v_same) = 1 then
    v_pick := v_same[1];
  elsif not v_cited and cardinality(v_others) > 0 then
    v_same := array(select x from unnest(v_others) x where exists (
      select 1 from public.application_event e where e.application_id = x and e.step = v_row.step
        and (e.occurred_at at time zone 'Europe/Zurich')::date >= (v_row.received_at at time zone 'Europe/Zurich')::date));
    v_pick := case when cardinality(v_same) = 1 then v_same[1]
                   when cardinality(v_others) = 1 then v_others[1] end;
    if v_pick is null then
      update public.mail_message m set application_id = null, candidates = v_others,
        found_company = null, found_title = null, found_offer = null, found_proof = null,
        title_guess = false, sure = m.sure and m.found_proof is not null where m.id = p_id;
      return public.mail_decide(p_id, 'ambiguous');
    end if;
  end if;
  if v_pick is not null then
    update public.mail_message m set application_id = v_pick, candidates = v_others,
      found_company = null, found_title = null, found_offer = null, found_proof = null,
      title_guess = false, sure = m.sure and m.found_proof is not null where m.id = p_id;
    return public.mail_decide(p_id, case when p_why = 'sender' then 'sender'
      when v_row.found_proof is null then 'domain' else p_why end);
  end if;
  v_why := case
    when p_why = 'sender' then 'sender'
    when v_row.found_proof is null then 'domain'
    when not v_row.sure then coalesce(p_why, 'reading')
    when v_row.reading = 'offer' then 'offer'
    -- Un accusé sûr avec son intitulé est une nouvelle candidature, même chez une firme suivie.
    when cardinality(v_others) > 0 and not (v_row.reading = 'ack' and v_cited) then 'other_post'
    when v_row.found_title is null then 'no_title'
  end;
  if v_why is null then
    begin
      return public.mail_found_create(p_id, v_row.found_title, v_row.step, 'kairo');
    exception when raise_exception then
      if sqlerrm not like 'Tu as atteint la limite%' then raise; end if;
      v_why := 'limit';
    end;
  end if;
  update public.mail_message m set fate = 'pending', why = v_why, updated_at = now()
   where m.id = p_id returning * into v_row;
  return v_row;
end $$;
revoke all on function public.mail_found_settle(uuid, text) from public, anon, authenticated, service_role;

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
    cross join lateral (
      select public.mail_post_key(o.title) card, public.mail_post_key(p_title) cited
    ) k
    where a.user_id = p_user
      and (
        (p_offer is not null
         and (a.opportunity_id = p_offer or o.duplicate_of = p_offer
              or a.opportunity_id = (select o2.duplicate_of from public.opportunity o2 where o2.id = p_offer)))
        or (a.status <> 'ignored' and o.kind is distinct from 'lab_request'
            and k.cited <> '' and public.company_key(o.company) = any (p_keys)
            and (k.card = k.cited
                 or (cardinality(string_to_array(k.cited, ' ')) >= 2
                     and (' ' || k.card || ' ') like ('% ' || k.cited || ' %'))
                 or (cardinality(string_to_array(k.card, ' ')) >= 2
                     and (' ' || k.cited || ' ') like ('% ' || k.card || ' %')))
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
revoke all on function public.mail_same_candidature(uuid, text[], text, uuid, timestamptz, text) from public, anon, authenticated, service_role;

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
  where public.mail_offer_visible(p_user, o.id) and o.kind is distinct from 'lab_request'
  order by h.by_link desc, o.scraped_at desc, o.id
  limit 500
$$;
revoke all on function public.mail_firm_offers(uuid, text, text[], text[]) from public, anon, authenticated;
grant execute on function public.mail_firm_offers(uuid, text, text[], text[]) to service_role;

-- -----------------------------------------------------------------------------
-- Inbox : le type `lab_request` est connu (corps de la 205, la dernière en prod au 08/11 ; liste
-- des types étendue, rien d'autre).
-- -----------------------------------------------------------------------------
create or replace function public.inbox_view(
  p_space      text,
  p_today      date,
  p_last_visit timestamptz,
  p_sort       text    default 'score',
  p_group      text    default 'tier',
  p_tiers      text[]  default array['top', 'great', 'good', 'fair', 'weak'],
  p_kinds      text[]  default null,
  p_sources    text[]  default null,
  p_due        text    default 'all',
  p_only_new   boolean default false,
  p_only_ids   uuid[]  default null,
  p_collapsed  text[]  default '{}',
  p_offset     integer default 0,
  p_limit      integer default 120
)
returns jsonb
language sql stable security invoker
set search_path = pg_catalog, public
as $$
with
-- Racines déjà suivies : calculées une fois, puis jointes à la boîte.
mine as materialized (
  select distinct coalesce(o.duplicate_of, o.id) as posting_id
  from public.application a
  join public.opportunity o on o.id = a.opportunity_id
  where a.user_id = (select public.kairo_uid())
),
-- Boîte de l'espace : tout ce qui n'a pas de candidature ni n'est retiré, avec les valeurs dérivées.
box as materialized (
  select
    o.id, ou.score, o.scraped_at, o.company,
    -- kind de l'UI : hors nomenclature → kind par défaut de l'espace (data.ts `toOpportunity`)
    case when o.kind in ('internship', 'job', 'scholarship', 'hackathon', 'excellence_program', 'api_credits', 'conference',
                         'research_program', 'lab_request')
         then o.kind
         else case p_space when 'job' then 'job' when 'program' then 'excellence_program' else 'internship' end
    end as ui_kind,
    -- famille de source (inbox-view.ts `sourceKey`)
    case when starts_with(o.source, 'ats:') then 'ats:' || split_part(o.source, ':', 2) else o.source end as source_key,
    -- score provisoire : repli heuristique (constants.ts `isProvisionalScore`)
    (ou.score is not null and ou.score_reason is not null and starts_with(ou.score_reason, '[heuristique]')) as provisional,
    -- palier (constants.ts `tierOf`)
    case when ou.score is null then 'unscored'
         when ou.score <= 0   then 'dropped'
         when ou.score >= 90  then 'top'
         when ou.score >= 80  then 'great'
         when ou.score >= 70  then 'good'
         when ou.score >= 60  then 'fair'
         else 'weak'
    end as tier,
    (o.scraped_at > p_last_visit) as fresh,
    -- jours avant l'échéance (inbox.ts `dueOf`) : date limite de candidature d'abord ;
    -- sinon début de l'événement, 0 tant qu'il est en cours ; null = inconnue ; < 0 = dépassée
    case when o.deadline is not null then o.deadline - p_today
         when o.starts_at is not null then
           case when o.starts_at - p_today >= 0 then o.starts_at - p_today
                when coalesce(o.ends_at, o.starts_at) - p_today >= 0 then 0
                else coalesce(o.ends_at, o.starts_at) - p_today
           end
    end as due_days,
    -- jours entiers depuis le scrape (format.ts `daysSince`, référence = minuit UTC du jour)
    floor(extract(epoch from ((p_today::timestamp at time zone 'UTC') - o.scraped_at)) / 86400)::int as age_days,
    -- ville seule, « Remote » si télétravail (inbox.ts `cityOf`) — calculée pour le seul regroupement par lieu
    case when p_group <> 'location' then null
         when o.remote then 'Remote'
         else coalesce(nullif(regexp_replace(split_part(o.location, ',', 1), '^[\s ﻿]+|[\s ﻿]+$', '', 'g'), ''), 'Non précisé')
    end as city
  from public.opportunity o
  left join public.opportunity_user ou
    on ou.opportunity_id = o.id and ou.user_id = (select public.kairo_uid())
  left join mine m on m.posting_id = coalesce(o.duplicate_of, o.id)
  where o.space = p_space
    and m.posting_id is null
    and o.expired_at is null  -- 125 : une annonce retirée n'est plus à trier
),
-- Filtres : palier coché, puis type, source, contact et échéance (inbox.ts `matchesDue`).
-- Les drapeaux ne sont jamais NULL (une échéance inconnue vaut « non »), sinon `not (…)` perdrait la ligne.
flagged as materialized (
  select b.*,
    (b.tier = any(p_tiers)) as in_tiers,
    (    (p_kinds is null or b.ui_kind = any(p_kinds))
     and (p_sources is null or b.source_key = any(p_sources))
     and (p_only_ids is null or b.id = any(p_only_ids))
     and case p_due
           when 'known' then b.due_days is not null
           when 'none'  then b.due_days is null
           when '7d'    then b.due_days is not null and b.due_days between 0 and 7
           when '30d'   then b.due_days is not null and b.due_days between 0 and 30
           else true
         end
    ) as passes_others,
    -- rang dans le tri de référence (constants.ts `compareByScore`) : ordre des facettes
    row_number() over (order by (b.score is null), b.score desc, b.provisional, b.scraped_at desc, b.id) as score_rn
  from box b
),
-- Lignes affichées, rangées selon le tri choisi (inbox.ts `compareBy`), avec leur groupe.
ranked as materialized (
  select v.*,
    row_number() over (
      order by
        -- « Échéance » : à venir (la plus proche), puis inconnues, puis dépassées (la moins ancienne)
        case when p_sort = 'due' then case when v.due_days is null then 1 when v.due_days < 0 then 2 else 0 end end,
        case when p_sort = 'due' then case when v.due_days is null then 0 when v.due_days < 0 then -v.due_days else v.due_days end end,
        -- « Fraîcheur » : dernier scan d'abord
        case when p_sort = 'fresh' then v.scraped_at end desc nulls last,
        (v.score is null), v.score desc, v.provisional, v.scraped_at desc, v.id
    ) as rn,
    case p_group
      when 'tier' then 'tier:' || v.tier
      when 'due' then 'due:' || case when v.due_days is null then 'none'
                                     when v.due_days < 0   then 'past'
                                     when v.due_days <= 7  then 'week'
                                     when v.due_days <= 30 then 'month'
                                     else 'later' end
      when 'age' then 'age:' || case when v.age_days <= 0 then 'today'
                                     when v.age_days < 7  then 'week'
                                     when v.age_days < 30 then 'month'
                                     else 'older' end
      when 'company'  then 'co:'  || lower(v.company collate "und-x-icu")
      when 'location' then 'loc:' || lower(v.city collate "und-x-icu")
      else 'all'
    end as gkey
  from flagged v
  where v.in_tiers and v.passes_others and (not p_only_new or v.fresh)
),
-- Groupes : paliers, horizons et âges dans leur ordre fixe ; entreprises et lieux
-- dans l'ordre d'apparition (leur meilleure ligne au sens du tri).
grouped as (
  select g.gkey, g.n, g.first_rn,
         case p_group when 'company' then f.company when 'location' then f.city else g.gkey end as label,
         row_number() over (
           order by coalesce(array_position(array[
             'tier:top', 'tier:great', 'tier:good', 'tier:fair', 'tier:weak', 'tier:dropped', 'tier:unscored',
             'due:week', 'due:month', 'due:later', 'due:none', 'due:past',
             'age:today', 'age:week', 'age:month', 'age:older'], g.gkey), 0), g.first_rn
         ) as ord
  from (select gkey, count(*) as n, min(rn) as first_rn from ranked group by gkey) g
  join ranked f on f.rn = g.first_rn
),
-- Fenêtre : chaque groupe déplié la consomme dans l'ordre.
windowed as (
  select g.*,
         (g.gkey = any(p_collapsed)) as collapsed,
         coalesce(sum(case when g.gkey = any(p_collapsed) then 0 else g.n end)
                    over (order by g.ord rows between unbounded preceding and 1 preceding), 0) as before
  from grouped g
),
headers as (
  select w.*,
         (not w.collapsed and p_offset + p_limit - w.before <= 0) as beyond,
         sum(case when not w.collapsed and p_offset + p_limit - w.before <= 0 then 1 else 0 end) over (order by w.ord) as beyond_rank
  from windowed w
),
-- Suite des lignes des groupes dépliés, dans l'ordre d'affichage.
sequence as (
  select r.id, row_number() over (order by w.ord, r.rn) as idx
  from ranked r
  join windowed w on w.gkey = r.gkey
  where not w.collapsed
),
-- Compteurs de la boîte, en une passe.
stats as (
  select
    count(*) filter (where tier = 'top')      as top,
    count(*) filter (where tier = 'great')    as great,
    count(*) filter (where tier = 'good')     as good,
    count(*) filter (where tier = 'fair')     as fair,
    count(*) filter (where tier = 'weak')     as weak,
    count(*) filter (where tier = 'dropped')  as dropped,
    count(*) filter (where tier = 'unscored') as unscored,
    count(*) filter (where score > 0)                 as relevant_total,
    count(*) filter (where score > 0 and fresh)       as new_total,
    count(*) filter (where in_tiers and passes_others and fresh) as new_count,
    count(*) filter (where score > 0 and not in_tiers) as below_tiers,
    count(*) filter (where score > 0 and in_tiers and not (passes_others and (not p_only_new or fresh))) as others
  from flagged
)
select jsonb_build_object(
  'tierCounts', (
    select jsonb_build_object('top', top, 'great', great, 'good', good, 'fair', fair, 'weak', weak,
                              'dropped', dropped, 'unscored', unscored) from stats),
  'relevantTotal', (select relevant_total from stats),
  'newTotal',      (select new_total from stats),
  -- Facettes : les pertinents, plus écartés et non notés quand un de leurs paliers est coché.
  'kinds', (
    select coalesce(jsonb_agg(ui_kind order by first), '[]'::jsonb)
    from (select ui_kind, min(score_rn) as first from flagged
          where score > 0 or p_tiers && array['dropped', 'unscored'] group by ui_kind) k),
  'sources', (
    select coalesce(jsonb_agg(source_key order by first), '[]'::jsonb)
    from (select source_key, min(score_rn) as first from flagged
          where score > 0 or p_tiers && array['dropped', 'unscored'] group by source_key) s),
  'visibleCount', (select count(*) from ranked),
  'newCount',     (select new_count from stats),
  'belowTiers',   (select below_tiers from stats),
  'others',       (select others from stats),
  'orderedTotal', (select count(*) from sequence),
  -- En-têtes : groupes avec des lignes dans la fenêtre, groupes repliés, puis 6 au-delà.
  'groups', (
    select coalesce(jsonb_agg(jsonb_build_object('key', gkey, 'label', label, 'count', n) order by ord), '[]'::jsonb)
    from headers where not beyond or beyond_rank <= 6),
  'beyondHidden', (select count(*) from headers where beyond and beyond_rank > 6),
  'offset', p_offset,
  -- 199 : la file à candidater — pour les lignes de la fenêtre, déjà candidaté dans la firme,
  -- drapeau sourcé, adresse directe (`inbox_standing`, référence lib/apply-standing.ts).
  'standing', public.inbox_standing(
    array(select s.id from sequence s where s.idx > p_offset and s.idx <= p_offset + p_limit), p_today),
  -- Lignes de la fenêtre : mêmes colonnes que le reste de l'app (data.ts OPPORTUNITY_COLUMNS).
  'rows', (
    select coalesce(jsonb_agg(jsonb_build_object(
             'id', o.id, 'space', o.space, 'kind', o.kind, 'title', o.title, 'company', o.company,
             'location', o.location, 'remote', o.remote, 'url', o.url,
             'salary_min', o.salary_min, 'salary_max', o.salary_max, 'currency', o.currency,
             'source', o.source, 'posted_at', o.posted_at, 'deadline', o.deadline,
             'starts_at', o.starts_at, 'ends_at', o.ends_at,
             'score', ou.score, 'score_reason', ou.score_reason, 'scraped_at', o.scraped_at
           ) order by s.idx), '[]'::jsonb)
    from sequence s
    join public.opportunity o on o.id = s.id
    left join public.opportunity_user ou
      on ou.opportunity_id = o.id and ou.user_id = (select public.kairo_uid())
    where s.idx > p_offset and s.idx <= p_offset + p_limit)
)
$$;

revoke all on function public.inbox_view(text, date, timestamptz, text, text, text[], text[], text[], text, boolean, uuid[], text[], integer, integer) from public, anon;
grant execute on function public.inbox_view(text, date, timestamptz, text, text, text[], text[], text[], text, boolean, uuid[], text[], integer, integer) to authenticated, service_role;

-- 190 (vitesse) : ses tris en mémoire. `create or replace` remet la configuration de la
-- fonction à zéro ; sans ceci, la 211 appliquée après la 190 rendrait l'Inbox lente.
alter function public.inbox_view(text, date, timestamptz, text, text, text[], text[], text[], text, boolean, uuid[], text[], integer, integer)
  set work_mem = '16MB';

notify pgrst, 'reload schema';

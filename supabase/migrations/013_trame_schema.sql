-- =============================================================================
-- 013 — Pont Kairo ↔ Trame : schéma `trame` dans le projet Kairo (option A,
-- docs/PONT-TRAME.md). Décidé avec Ben le 18/09/2026.
--
-- Kairo reste intégralement dans `public` (rien n'y est modifié). Trame arrive
-- dans un schéma `trame` : enums, configuration de recherche, fonctions,
-- tables, index, triggers et RLS repris des migrations
-- trame/app/supabase/migrations/001_schema.sql + 002_descriptor.sql, tous
-- QUALIFIÉS (trame.person, trame.org_kind, trame.fr_unaccent…). `unaccent`
-- est installé une seule fois dans le schéma `extensions` et appelé qualifié.
--
-- Nouveautés par rapport à Trame :
--   trame.organization_alias         alias EXPLICITES d'une organisation (la
--                                    seule façon de rapprocher l'employeur en
--                                    texte libre d'une offre Kairo — aucun
--                                    fuzzy matching, jamais) ;
--   trame.organization_match_key()   normalisation mécanique seulement :
--                                    minuscules, sans accents, ponctuation →
--                                    espaces, espaces réduits, trim ; les mots
--                                    métier (« investment bank ») restent ;
--   public.trame_contacts_for_opportunity(uuid)   le RPC du pont (lecture) ;
--   public.trame_organizations()                  liste pour « lier une entreprise » ;
--   public.trame_link_company(text, uuid)         crée un alias (action de Ben) ;
--   public.trame_unlink_company(text)             le retire.
--
-- Additive : ne touche aucune table de `public`. Idempotente : ré-exécutable.
-- Après application, le schéma `trame` n'est PAS exposé au Data API (PostgREST)
-- tant que l'app Trame n'est pas basculée : Kairo ne passe que par les RPC de
-- `public`. Exposition (bascule, docs/PONT-TRAME-BASCULE.md) :
--   Dashboard → Settings → API → Exposed schemas → ajouter `trame`.
-- =============================================================================

create schema if not exists extensions;
create extension if not exists unaccent with schema extensions;
create schema if not exists trame;

-- -----------------------------------------------------------------------------
-- Types énumérés
-- -----------------------------------------------------------------------------
do $$ begin
  create type trame.org_kind as enum ('école', 'entreprise', 'club', 'event');
exception when duplicate_object then null; end $$;
do $$ begin
  create type trame.fact_kind as enum ('joke', 'topic', 'event_mentioned', 'preference', 'family', 'info');
exception when duplicate_object then null; end $$;
do $$ begin
  create type trame.interaction_kind as enum ('rencontre', 'message', 'call', 'note');
exception when duplicate_object then null; end $$;
do $$ begin
  create type trame.reminder_kind as enum ('birthday', 'follow_up', 'event');
exception when duplicate_object then null; end $$;
do $$ begin
  create type trame.reminder_status as enum ('pending', 'done', 'snoozed', 'dismissed');
exception when duplicate_object then null; end $$;

-- -----------------------------------------------------------------------------
-- Recherche plein texte FR insensible aux accents (dictionnaire qualifié)
-- -----------------------------------------------------------------------------
do $$
begin
  if not exists (
    select 1 from pg_ts_config c join pg_namespace n on n.oid = c.cfgnamespace
    where c.cfgname = 'fr_unaccent' and n.nspname = 'trame'
  ) then
    create text search configuration trame.fr_unaccent (copy = pg_catalog.french);
    alter text search configuration trame.fr_unaccent
      alter mapping for hword, hword_part, word with extensions.unaccent, pg_catalog.french_stem;
  end if;
end
$$;

-- -----------------------------------------------------------------------------
-- Fonctions utilitaires (triggers)
-- -----------------------------------------------------------------------------
create or replace function trame.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

create or replace function trame.person_search_tsv_update() returns trigger
language plpgsql as $$
begin
  new.search_tsv := to_tsvector('trame.fr_unaccent'::regconfig,
    coalesce(new.first_name,'') || ' ' || coalesce(new.last_name,'') || ' ' ||
    coalesce(new.descriptor,'') || ' ' ||
    coalesce(new.met_at,'') || ' ' || coalesce(new.met_context,'') || ' ' ||
    coalesce(new.title,'') || ' ' || coalesce(new.summary,'') || ' ' ||
    array_to_string(new.tags, ' '));
  return new;
end $$;

create or replace function trame.fact_search_tsv_update() returns trigger
language plpgsql as $$
begin
  new.search_tsv := to_tsvector('trame.fr_unaccent'::regconfig, coalesce(new.content,''));
  return new;
end $$;

create or replace function trame.interaction_search_tsv_update() returns trigger
language plpgsql as $$
begin
  new.search_tsv := to_tsvector('trame.fr_unaccent'::regconfig,
    coalesce(new.title,'') || ' ' || coalesce(new.content,''));
  return new;
end $$;

-- -----------------------------------------------------------------------------
-- person (002 repliée : first_name nullable + descriptor)
-- -----------------------------------------------------------------------------
create table if not exists trame.person (
  id                     uuid primary key default gen_random_uuid(),
  owner_id               uuid not null default auth.uid() references auth.users (id) on delete cascade,
  slug                   text not null,
  first_name             text,
  last_name              text,
  descriptor             text,                 -- titre de repli quand aucun nom
  phone                  text,
  email                  text,
  linkedin_url           text,
  photo_url              text,
  birthday               date,
  birthday_has_year      boolean not null default false,
  met_at                 text,
  met_on                 date,
  met_context            text,
  met_intro_by           text,
  location               text,
  title                  text,
  summary                text,
  tags                   text[] not null default '{}',
  last_contact_at        date,
  follow_up_every_months int,
  avatar_cluster         text not null default 'slate',
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  search_tsv             tsvector
);
drop trigger if exists person_search_tsv_trg on trame.person;
create trigger person_search_tsv_trg
  before insert or update on trame.person
  for each row execute function trame.person_search_tsv_update();
drop trigger if exists person_set_updated_at on trame.person;
create trigger person_set_updated_at before update on trame.person
  for each row execute function trame.set_updated_at();
create index if not exists person_owner_idx        on trame.person (owner_id);
create unique index if not exists person_owner_slug_idx on trame.person (owner_id, slug);
create index if not exists person_last_contact_idx on trame.person (owner_id, last_contact_at desc nulls last);
create index if not exists person_search_idx       on trame.person using gin (search_tsv);
create index if not exists person_tags_idx         on trame.person using gin (tags);

-- -----------------------------------------------------------------------------
-- organization + person_organization
-- -----------------------------------------------------------------------------
create table if not exists trame.organization (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name       text not null,
  kind       trame.org_kind not null default 'entreprise',
  monogram   text,
  created_at timestamptz not null default now()
);
create index if not exists organization_owner_idx on trame.organization (owner_id);
create unique index if not exists organization_owner_name_idx on trame.organization (owner_id, lower(name));

create table if not exists trame.person_organization (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  person_id  uuid not null references trame.person (id) on delete cascade,
  org_id     uuid not null references trame.organization (id) on delete cascade,
  role       text,
  start_date date,
  end_date   date,
  is_primary boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists person_org_person_idx on trame.person_organization (person_id);
create index if not exists person_org_org_idx    on trame.person_organization (org_id);

-- -----------------------------------------------------------------------------
-- fact / interaction / person_link / reminder
-- -----------------------------------------------------------------------------
create table if not exists trame.fact (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null default auth.uid() references auth.users (id) on delete cascade,
  person_id    uuid not null references trame.person (id) on delete cascade,
  kind         trame.fact_kind not null default 'info',
  content      text not null,
  resurface_on date,
  created_at   timestamptz not null default now(),
  search_tsv   tsvector
);
drop trigger if exists fact_search_tsv_trg on trame.fact;
create trigger fact_search_tsv_trg
  before insert or update on trame.fact
  for each row execute function trame.fact_search_tsv_update();
create index if not exists fact_person_idx    on trame.fact (person_id);
create index if not exists fact_owner_idx     on trame.fact (owner_id);
create index if not exists fact_resurface_idx on trame.fact (owner_id, resurface_on) where resurface_on is not null;
create index if not exists fact_search_idx    on trame.fact using gin (search_tsv);

create table if not exists trame.interaction (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  person_id   uuid not null references trame.person (id) on delete cascade,
  kind        trame.interaction_kind not null default 'note',
  title       text,
  content     text,
  happened_at date not null default current_date,
  created_at  timestamptz not null default now(),
  search_tsv  tsvector
);
drop trigger if exists interaction_search_tsv_trg on trame.interaction;
create trigger interaction_search_tsv_trg
  before insert or update on trame.interaction
  for each row execute function trame.interaction_search_tsv_update();
create index if not exists interaction_person_idx on trame.interaction (person_id);
create index if not exists interaction_owner_idx  on trame.interaction (owner_id);
create index if not exists interaction_search_idx on trame.interaction using gin (search_tsv);

create table if not exists trame.person_link (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  person_a   uuid not null references trame.person (id) on delete cascade,
  person_b   uuid not null references trame.person (id) on delete cascade,
  how        text,
  created_at timestamptz not null default now()
);
create index if not exists person_link_a_idx on trame.person_link (person_a);
create index if not exists person_link_b_idx on trame.person_link (person_b);

create table if not exists trame.reminder (
  id              uuid primary key default gen_random_uuid(),
  owner_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  person_id       uuid not null references trame.person (id) on delete cascade,
  kind            trame.reminder_kind not null,
  due_date        date,
  fact_id         uuid references trame.fact (id) on delete set null,
  suggested_angle text,
  status          trame.reminder_status not null default 'pending',
  created_at      timestamptz not null default now()
);
create index if not exists reminder_owner_idx  on trame.reminder (owner_id, status, due_date);
create index if not exists reminder_person_idx on trame.reminder (person_id);

-- -----------------------------------------------------------------------------
-- Alias explicites d'organisation — le SEUL rapprochement Kairo → Trame
-- -----------------------------------------------------------------------------
-- Normalisation mécanique : minuscules, sans accents, tout ce qui n'est pas
-- lettre ou chiffre devient un espace, espaces réduits, trim. Rien d'autre :
-- « UBS Investment Bank » ≠ « UBS » tant qu'un alias ne le dit pas.
-- Forme à deux arguments d'unaccent : le dictionnaire est nommé explicitement,
-- la fonction ne dépend pas du search_path (RPC, triggers).
create or replace function trame.organization_match_key(p_name text) returns text
language sql stable
as $$
  select btrim(regexp_replace(
    regexp_replace(
      lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(p_name, ''))),
      '[^[:alnum:]]+', ' ', 'g'),
    '\s+', ' ', 'g'))
$$;

create table if not exists trame.organization_alias (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references trame.organization (id) on delete cascade,
  owner_id        uuid not null default auth.uid() references auth.users (id) on delete cascade,
  alias           text not null check (btrim(alias) <> ''),
  match_key       text not null,
  created_at      timestamptz not null default now(),
  unique (owner_id, match_key)   -- une clé ne pointe jamais vers deux organisations
);
create index if not exists organization_alias_org_idx on trame.organization_alias (organization_id);

create or replace function trame.organization_alias_normalize() returns trigger
language plpgsql as $$
begin
  new.alias := btrim(new.alias);
  new.match_key := trame.organization_match_key(new.alias);
  if new.match_key = '' then
    raise exception 'alias vide après normalisation : %', new.alias;
  end if;
  return new;
end $$;
drop trigger if exists organization_alias_normalize_trg on trame.organization_alias;
create trigger organization_alias_normalize_trg
  before insert or update on trame.organization_alias
  for each row execute function trame.organization_alias_normalize();

-- Chaque organisation obtient d'office l'alias de son propre nom (aussi pour
-- celles créées plus tard depuis Trame). Collision de clé avec un alias
-- existant → l'organisation reste SANS alias canonique : à revoir à la main
-- (le script d'import le signale), jamais de choix arbitraire.
create or replace function trame.organization_canonical_alias() returns trigger
language plpgsql as $$
begin
  insert into trame.organization_alias (organization_id, owner_id, alias)
  values (new.id, new.owner_id, new.name)
  on conflict (owner_id, match_key) do nothing;
  return new;
end $$;
drop trigger if exists organization_canonical_alias_trg on trame.organization;
create trigger organization_canonical_alias_trg
  after insert or update of name on trame.organization
  for each row execute function trame.organization_canonical_alias();

-- -----------------------------------------------------------------------------
-- Recherche plein texte de Trame (qualifiée)
-- -----------------------------------------------------------------------------
create or replace function trame.search_people(q text)
returns table (person_id uuid, rank real)
language sql stable security invoker as $$
  with query as (select websearch_to_tsquery('trame.fr_unaccent'::regconfig, q) as ts)
  select p.id, max(ts_rank(m.tsv, query.ts)) as rank
  from query,
  lateral (
    select p.id as pid, p.search_tsv as tsv from trame.person p where p.owner_id = auth.uid()
    union all
    select f.person_id, f.search_tsv from trame.fact f where f.owner_id = auth.uid()
    union all
    select i.person_id, i.search_tsv from trame.interaction i where i.owner_id = auth.uid()
  ) m
  join trame.person p on p.id = m.pid and p.owner_id = auth.uid()
  where m.tsv @@ query.ts
  group by p.id
  order by rank desc;
$$;

-- -----------------------------------------------------------------------------
-- RLS — mono-utilisateur : owner_id = auth.uid() sur les 8 tables
-- -----------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'person','organization','person_organization','fact',
    'interaction','person_link','reminder','organization_alias'
  ] loop
    execute format('alter table trame.%I enable row level security;', t);
    execute format('drop policy if exists %I on trame.%I;', t || '_owner_all', t);
    execute format($f$
      create policy %I on trame.%I
        for all to authenticated
        using (owner_id = auth.uid())
        with check (owner_id = auth.uid());
    $f$, t || '_owner_all', t);
  end loop;
end
$$;

-- Droits : l'utilisateur authentifié (Ben, via RLS) et service_role. Rien pour anon.
grant usage on schema trame to authenticated, service_role;
grant select, insert, update, delete on all tables in schema trame to authenticated, service_role;
alter default privileges in schema trame grant select, insert, update, delete on tables to authenticated, service_role;
grant execute on function trame.search_people(text), trame.organization_match_key(text) to authenticated, service_role;
revoke all on schema trame from anon;

-- -----------------------------------------------------------------------------
-- RPC du pont, dans `public` (le seul chemin que Kairo emprunte)
-- -----------------------------------------------------------------------------
-- Les contacts que Ben connaît dans l'entreprise d'une offre. security invoker :
-- la RLS de `trame` s'applique avec auth.uid() ; sans session (anon,
-- service_role sans JWT) auth.uid() est null et rien ne sort. Postes courants
-- seulement (end_date null). Le client n'envoie qu'un UUID d'offre.
create or replace function public.trame_contacts_for_opportunity(p_opportunity_id uuid)
returns table (
  person_id              uuid,
  slug                   text,
  person_name            text,
  organization_id        uuid,
  organization_name      text,
  role                   text,
  is_primary             boolean,
  met_at                 text,
  met_on                 date,
  met_context            text,
  last_contact_at        date,
  last_interaction_at    date,
  last_interaction_title text
)
language sql stable security invoker
set search_path = pg_catalog, public, trame, extensions
as $$
  with target as (
    select o.id, trame.organization_match_key(o.company) as match_key
    from public.opportunity o
    where o.id = p_opportunity_id
      and btrim(o.company) <> ''
  ),
  matched_org as (
    select distinct a.organization_id
    from target t
    join trame.organization_alias a
      on a.owner_id = auth.uid()
     and a.match_key = t.match_key
  )
  select
    p.id as person_id,
    p.slug,
    coalesce(
      nullif(btrim(concat_ws(' ', p.first_name, p.last_name)), ''),
      p.descriptor,
      'Contact sans nom'
    ) as person_name,
    org.id as organization_id,
    org.name as organization_name,
    coalesce(po.role, p.title) as role,
    po.is_primary,
    p.met_at,
    p.met_on,
    p.met_context,
    p.last_contact_at,
    last_i.happened_at as last_interaction_at,
    last_i.title as last_interaction_title
  from matched_org m
  join trame.organization org
    on org.id = m.organization_id
   and org.owner_id = auth.uid()
  join trame.person_organization po
    on po.org_id = org.id
   and po.owner_id = auth.uid()
  join trame.person p
    on p.id = po.person_id
   and p.owner_id = auth.uid()
  left join lateral (
    select i.happened_at, i.title
    from trame.interaction i
    where i.person_id = p.id
      and i.owner_id = auth.uid()
    order by i.happened_at desc, i.created_at desc
    limit 1
  ) last_i on true
  where po.end_date is null
  order by po.is_primary desc, p.last_contact_at desc nulls last, person_name;
$$;
revoke all on function public.trame_contacts_for_opportunity(uuid) from public, anon;
grant execute on function public.trame_contacts_for_opportunity(uuid) to authenticated, service_role;

-- Organisations de Ben (pour « lier une entreprise »). Vide sans session.
create or replace function public.trame_organizations()
returns table (id uuid, name text, kind text, contact_count bigint)
language sql stable security invoker
set search_path = pg_catalog, public, trame, extensions
as $$
  select o.id, o.name, o.kind::text,
         (select count(*) from trame.person_organization po
           where po.org_id = o.id and po.owner_id = auth.uid() and po.end_date is null) as contact_count
  from trame.organization o
  where o.owner_id = auth.uid()
  order by lower(o.name);
$$;
revoke all on function public.trame_organizations() from public, anon;
grant execute on function public.trame_organizations() to authenticated, service_role;

-- Lier l'employeur d'une offre (texte libre) à une organisation Trame : crée
-- l'alias. Une clé déjà liée à une AUTRE organisation est refusée (jamais de
-- re-pointage silencieux) : délier d'abord.
create or replace function public.trame_link_company(p_company text, p_organization_id uuid)
returns void
language plpgsql security invoker
set search_path = pg_catalog, public, trame, extensions
as $$
declare
  v_key text := trame.organization_match_key(p_company);
  v_existing uuid;
  v_existing_name text;
begin
  if auth.uid() is null then
    raise exception 'non authentifié';
  end if;
  if v_key = '' then
    raise exception 'nom d''entreprise vide';
  end if;
  if not exists (select 1 from trame.organization o where o.id = p_organization_id and o.owner_id = auth.uid()) then
    raise exception 'organisation Trame inconnue';
  end if;
  select a.organization_id, o.name into v_existing, v_existing_name
  from trame.organization_alias a join trame.organization o on o.id = a.organization_id
  where a.owner_id = auth.uid() and a.match_key = v_key;
  if v_existing is not null and v_existing <> p_organization_id then
    raise exception '« % » est déjà lié à %s — délie d''abord', btrim(p_company), v_existing_name;
  end if;
  if v_existing is null then
    insert into trame.organization_alias (organization_id, owner_id, alias)
    values (p_organization_id, auth.uid(), btrim(p_company));
  end if;
end $$;
revoke all on function public.trame_link_company(text, uuid) from public, anon;
grant execute on function public.trame_link_company(text, uuid) to authenticated, service_role;

-- Retirer un alias créé depuis Kairo. L'alias canonique (le nom même de
-- l'organisation) ne se retire pas d'ici : renommer l'organisation dans Trame.
create or replace function public.trame_unlink_company(p_company text)
returns void
language plpgsql security invoker
set search_path = pg_catalog, public, trame, extensions
as $$
declare
  v_key text := trame.organization_match_key(p_company);
  v_alias trame.organization_alias%rowtype;
  v_org_name text;
begin
  if auth.uid() is null then
    raise exception 'non authentifié';
  end if;
  select a.* into v_alias from trame.organization_alias a
  where a.owner_id = auth.uid() and a.match_key = v_key;
  if v_alias.id is null then
    return;
  end if;
  select o.name into v_org_name from trame.organization o where o.id = v_alias.organization_id;
  if trame.organization_match_key(v_org_name) = v_key then
    raise exception 'alias canonique de « % » : renomme l''organisation dans Trame', v_org_name;
  end if;
  delete from trame.organization_alias a where a.id = v_alias.id;
end $$;
revoke all on function public.trame_unlink_company(text) from public, anon;
grant execute on function public.trame_unlink_company(text) to authenticated, service_role;

-- =============================================================================
-- 024 — Le schéma des contacts s'appelle « reseau » (décision de Ben, 28/09/2026 :
--       l'ancien projet séparé est abandonné, il n'existe plus que Kairo).
--
--   schéma trame            → reseau (tables, types, index, politiques, triggers,
--                             configuration de recherche suivent : ils sont liés
--                             par OID, pas par nom) ;
--   fonctions internes      recréées : leur corps (texte relu à l'exécution) citait
--                             le schéma par son nom (recherche plein texte, alias) ;
--   RPC publiques           trame_* → reseau_* (mêmes signatures, mêmes corps au nom
--                             près, security invoker, owner = auth.uid(), refus à anon) ;
--                             les anciennes sont supprimées : le code déployé passe
--                             aux nouvelles au même moment.
--
-- Aucune donnée touchée ; aucun index / contrainte / politique / trigger ne porte le
-- nom de l'ancien projet (vérifié en prod le 28/09) : rien d'autre à renommer.
-- Idempotente : ré-exécutable (renommage conditionnel, create or replace, drop if exists).
--
-- APRÈS application : exposer `reseau` au Data API à la place de l'ancien nom
-- (Settings → API → Exposed schemas / `db_schema`), sinon PostgREST ne le voit pas.
-- =============================================================================

do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'trame')
     and not exists (select 1 from pg_namespace where nspname = 'reseau') then
    execute 'alter schema trame rename to reseau';
  end if;
end
$$;

-- -----------------------------------------------------------------------------
-- Fonctions internes dont le corps nommait le schéma
-- -----------------------------------------------------------------------------
create or replace function reseau.person_search_tsv_update() returns trigger
language plpgsql as $$
begin
  new.search_tsv := to_tsvector('reseau.fr_unaccent'::regconfig,
    coalesce(new.first_name,'') || ' ' || coalesce(new.last_name,'') || ' ' ||
    coalesce(new.descriptor,'') || ' ' ||
    coalesce(new.met_at,'') || ' ' || coalesce(new.met_context,'') || ' ' ||
    coalesce(new.title,'') || ' ' || coalesce(new.summary,'') || ' ' ||
    array_to_string(new.tags, ' '));
  return new;
end $$;

create or replace function reseau.fact_search_tsv_update() returns trigger
language plpgsql as $$
begin
  new.search_tsv := to_tsvector('reseau.fr_unaccent'::regconfig, coalesce(new.content,''));
  return new;
end $$;

create or replace function reseau.interaction_search_tsv_update() returns trigger
language plpgsql as $$
begin
  new.search_tsv := to_tsvector('reseau.fr_unaccent'::regconfig,
    coalesce(new.title,'') || ' ' || coalesce(new.content,''));
  return new;
end $$;

create or replace function reseau.organization_alias_normalize() returns trigger
language plpgsql as $$
begin
  new.alias := btrim(new.alias);
  new.match_key := reseau.organization_match_key(new.alias);
  if new.match_key = '' then
    raise exception 'alias vide après normalisation : %', new.alias;
  end if;
  return new;
end $$;

create or replace function reseau.organization_canonical_alias() returns trigger
language plpgsql as $$
begin
  insert into reseau.organization_alias (organization_id, owner_id, alias)
  values (new.id, new.owner_id, new.name)
  on conflict (owner_id, match_key) do nothing;
  return new;
end $$;

create or replace function reseau.search_people(q text)
returns table (person_id uuid, rank real)
language sql stable security invoker as $$
  with query as (select websearch_to_tsquery('reseau.fr_unaccent'::regconfig, q) as ts)
  select p.id, max(ts_rank(m.tsv, query.ts)) as rank
  from query,
  lateral (
    select p.id as pid, p.search_tsv as tsv from reseau.person p where p.owner_id = auth.uid()
    union all
    select f.person_id, f.search_tsv from reseau.fact f where f.owner_id = auth.uid()
    union all
    select i.person_id, i.search_tsv from reseau.interaction i where i.owner_id = auth.uid()
  ) m
  join reseau.person p on p.id = m.pid and p.owner_id = auth.uid()
  where m.tsv @@ query.ts
  group by p.id
  order by rank desc;
$$;
grant execute on function reseau.search_people(text), reseau.organization_match_key(text) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- RPC publiques : nouveaux noms (anciens supprimés en fin de fichier)
-- -----------------------------------------------------------------------------
-- Contacts liés à l'entreprise d'une offre — postes ACTUELS seulement.
create or replace function public.reseau_contacts_for_opportunity(p_opportunity_id uuid)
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
set search_path = pg_catalog, public, reseau, extensions
as $$
  with target as (
    select o.id, reseau.organization_match_key(o.company) as match_key
    from public.opportunity o
    where o.id = p_opportunity_id
      and btrim(o.company) <> ''
  ),
  matched_org as (
    select distinct a.organization_id
    from target t
    join reseau.organization_alias a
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
  join reseau.organization org
    on org.id = m.organization_id
   and org.owner_id = auth.uid()
  join reseau.person_organization po
    on po.org_id = org.id
   and po.owner_id = auth.uid()
  join reseau.person p
    on p.id = po.person_id
   and p.owner_id = auth.uid()
  left join lateral (
    select i.happened_at, i.title
    from reseau.interaction i
    where i.person_id = p.id
      and i.owner_id = auth.uid()
    order by i.happened_at desc, i.created_at desc
    limit 1
  ) last_i on true
  where po.end_date is null
    and po.relation_kind = 'current'
  order by po.is_primary desc, p.last_contact_at desc nulls last, person_name;
$$;
revoke all on function public.reseau_contacts_for_opportunity(uuid) from public, anon;
grant execute on function public.reseau_contacts_for_opportunity(uuid) to authenticated, service_role;

-- Tous les types de lien, avec période et citation.
create or replace function public.reseau_contacts_for_opportunity_v2(p_opportunity_id uuid)
returns table (
  person_id              uuid,
  slug                   text,
  person_name            text,
  organization_id        uuid,
  organization_name      text,
  relation_kind          text,
  role                   text,
  start_date             date,
  end_date               date,
  is_primary             boolean,
  evidence               text,
  met_at                 text,
  met_on                 date,
  met_context            text,
  last_contact_at        date,
  last_interaction_at    date,
  last_interaction_title text
)
language sql stable security invoker
set search_path = pg_catalog, public, reseau, extensions
as $$
  with target as (
    select o.id, reseau.organization_match_key(o.company) as match_key
    from public.opportunity o
    where o.id = p_opportunity_id
      and btrim(o.company) <> ''
  ),
  matched_org as (
    select distinct a.organization_id
    from target t
    join reseau.organization_alias a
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
    po.relation_kind,
    case when po.relation_kind = 'current' then coalesce(po.role, p.title) else po.role end as role,
    po.start_date,
    po.end_date,
    po.is_primary,
    po.evidence,
    p.met_at,
    p.met_on,
    p.met_context,
    p.last_contact_at,
    last_i.happened_at as last_interaction_at,
    last_i.title as last_interaction_title
  from matched_org m
  join reseau.organization org
    on org.id = m.organization_id
   and org.owner_id = auth.uid()
  join reseau.person_organization po
    on po.org_id = org.id
   and po.owner_id = auth.uid()
  join reseau.person p
    on p.id = po.person_id
   and p.owner_id = auth.uid()
  left join lateral (
    select i.happened_at, i.title
    from reseau.interaction i
    where i.person_id = p.id
      and i.owner_id = auth.uid()
    order by i.happened_at desc, i.created_at desc
    limit 1
  ) last_i on true
  order by
    case po.relation_kind when 'current' then 0 when 'intern' then 1 when 'past' then 2 else 3 end,
    po.is_primary desc,
    p.last_contact_at desc nulls last,
    person_name;
$$;
revoke all on function public.reseau_contacts_for_opportunity_v2(uuid) from public, anon;
grant execute on function public.reseau_contacts_for_opportunity_v2(uuid) to authenticated, service_role;

-- Organisations de Ben (« Lier à une organisation ») ; compteur = postes actuels.
create or replace function public.reseau_organizations()
returns table (id uuid, name text, kind text, contact_count bigint)
language sql stable security invoker
set search_path = pg_catalog, public, reseau, extensions
as $$
  select o.id, o.name, o.kind::text,
         (select count(*) from reseau.person_organization po
           where po.org_id = o.id and po.owner_id = auth.uid()
             and po.end_date is null and po.relation_kind = 'current') as contact_count
  from reseau.organization o
  where o.owner_id = auth.uid()
  order by lower(o.name);
$$;
revoke all on function public.reseau_organizations() from public, anon;
grant execute on function public.reseau_organizations() to authenticated, service_role;

-- Lier l'employeur d'une offre (texte libre) à une organisation : crée l'alias.
-- Une clé déjà liée à une AUTRE organisation est refusée : délier d'abord.
create or replace function public.reseau_link_company(p_company text, p_organization_id uuid)
returns void
language plpgsql security invoker
set search_path = pg_catalog, public, reseau, extensions
as $$
declare
  v_key text := reseau.organization_match_key(p_company);
  v_existing uuid;
  v_existing_name text;
begin
  if auth.uid() is null then
    raise exception 'non authentifié';
  end if;
  if v_key = '' then
    raise exception 'nom d''entreprise vide';
  end if;
  if not exists (select 1 from reseau.organization o where o.id = p_organization_id and o.owner_id = auth.uid()) then
    raise exception 'organisation inconnue';
  end if;
  select a.organization_id, o.name into v_existing, v_existing_name
  from reseau.organization_alias a join reseau.organization o on o.id = a.organization_id
  where a.owner_id = auth.uid() and a.match_key = v_key;
  if v_existing is not null and v_existing <> p_organization_id then
    raise exception '« % » est déjà lié à % — délie d''abord', btrim(p_company), v_existing_name;
  end if;
  if v_existing is null then
    insert into reseau.organization_alias (organization_id, owner_id, alias)
    values (p_organization_id, auth.uid(), btrim(p_company));
  end if;
end $$;
revoke all on function public.reseau_link_company(text, uuid) from public, anon;
grant execute on function public.reseau_link_company(text, uuid) to authenticated, service_role;

-- Retirer un alias posé depuis une offre. L'alias canonique (le nom même de
-- l'organisation) ne se retire pas : renommer l'organisation.
create or replace function public.reseau_unlink_company(p_company text)
returns void
language plpgsql security invoker
set search_path = pg_catalog, public, reseau, extensions
as $$
declare
  v_key text := reseau.organization_match_key(p_company);
  v_alias reseau.organization_alias%rowtype;
  v_org_name text;
begin
  if auth.uid() is null then
    raise exception 'non authentifié';
  end if;
  select a.* into v_alias from reseau.organization_alias a
  where a.owner_id = auth.uid() and a.match_key = v_key;
  if v_alias.id is null then
    return;
  end if;
  select o.name into v_org_name from reseau.organization o where o.id = v_alias.organization_id;
  if reseau.organization_match_key(v_org_name) = v_key then
    raise exception 'alias canonique de « % » : renomme l''organisation', v_org_name;
  end if;
  delete from reseau.organization_alias a where a.id = v_alias.id;
end $$;
revoke all on function public.reseau_unlink_company(text) from public, anon;
grant execute on function public.reseau_unlink_company(text) to authenticated, service_role;

-- Offres ouvertes (non écartées, échéance non passée) chez les organisations du réseau.
create or replace function public.reseau_network_opportunities()
returns table (
  opportunity_id    uuid,
  person_id         uuid,
  organization_id   uuid,
  organization_name text,
  relation_kind     text
)
language sql stable security invoker
set search_path = pg_catalog, public, reseau, extensions
as $$
  with keys as (
    select a.match_key, a.organization_id
    from reseau.organization_alias a
    where a.owner_id = auth.uid()
  ),
  companies as (
    select distinct o.company
    from public.opportunity o
    where (o.score is null or o.score > 0)
      and (o.deadline is null or o.deadline >= current_date)
      and btrim(o.company) <> ''
      and exists (select 1 from keys)
  ),
  matched as (
    select c.company, k.organization_id
    from companies c
    join keys k on k.match_key = reseau.organization_match_key(c.company)
  )
  select o.id, po.person_id, org.id, org.name, po.relation_kind
  from matched m
  join public.opportunity o
    on o.company = m.company
   and (o.score is null or o.score > 0)
   and (o.deadline is null or o.deadline >= current_date)
  join reseau.organization org
    on org.id = m.organization_id
   and org.owner_id = auth.uid()
  join reseau.person_organization po
    on po.org_id = org.id
   and po.owner_id = auth.uid()
  join reseau.person p
    on p.id = po.person_id
   and p.owner_id = auth.uid()
  order by o.id, po.person_id;
$$;
revoke all on function public.reseau_network_opportunities() from public, anon;
grant execute on function public.reseau_network_opportunities() to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Anciennes RPC : supprimées (le code déployé en même temps n'utilise que reseau_*)
-- -----------------------------------------------------------------------------
drop function if exists public.trame_contacts_for_opportunity(uuid);
drop function if exists public.trame_contacts_for_opportunity_v2(uuid);
drop function if exists public.trame_organizations();
drop function if exists public.trame_link_company(text, uuid);
drop function if exists public.trame_unlink_company(text);
drop function if exists public.trame_network_opportunities();

-- =============================================================================
-- 023 — Réseau (fusion de Trame dans Kairo) : liens typés contact ↔ organisation
--       et rapprochement réseau ↔ offres. Brief docs/prompts/PROMPT-FUSION-TRAME.md.
--
-- Les contacts vivent déjà dans le schéma `trame` (013, 020, 021 appliquées) ;
-- rien n'est renommé, aucune donnée n'est supprimée.
--
--   trame.person_organization
--     + relation_kind   current (y travaille) | past (y a travaillé) |
--                       intern (y a fait / y fait un stage) |
--                       knows_someone (connaît quelqu'un là-bas).
--                       Défaut 'current' : les liens existants (2 en prod, tous
--                       deux des postes actuels) le sont déjà.
--     + evidence        la citation de la note qui justifie le type (capture) ;
--     + updated_at      horodatage de la dernière modification (changement de poste).
--
--   public.trame_contacts_for_opportunity_v2(uuid)
--                       comme la v1, mais TOUS les types de lien, avec type,
--                       période et citation ; la v1 reste (même signature) pour le
--                       code déjà déployé, restreinte aux postes actuels.
--   public.trame_network_opportunities()
--                       les offres ouvertes (non écartées, échéance non passée)
--                       chez une organisation du réseau : (offre, contact,
--                       organisation, type de lien). Alimente « N signaux bien
--                       notés où tu as un contact » (Aujourd'hui), le filtre
--                       Réseau de l'Inbox et « Offres ouvertes chez ses
--                       organisations » (fiche contact).
--
-- Rapprochement : alias EXPLICITES seulement (trame.organization_alias, 013),
-- jamais de fuzzy. security invoker partout : la RLS de `trame` (owner) et de
-- `public.opportunity` (kairo_is_owner, 014) s'appliquent ; en plus, chaque
-- lecture de `trame` filtre owner_id = auth.uid() (sans session : rien ne sort).
--
-- Additive (colonnes nouvelles avec défaut, fonctions nouvelles, deux corps de
-- fonction resserrés à signature identique). Idempotente : ré-exécutable.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- person_organization : type de lien, citation, horodatage
-- -----------------------------------------------------------------------------
alter table trame.person_organization
  add column if not exists relation_kind text not null default 'current',
  add column if not exists evidence      text,
  add column if not exists updated_at    timestamptz not null default now();

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'person_organization_relation_kind_check'
      and conrelid = 'trame.person_organization'::regclass
  ) then
    alter table trame.person_organization
      add constraint person_organization_relation_kind_check
      check (relation_kind in ('current', 'past', 'intern', 'knows_someone'));
  end if;
end
$$;

-- Un lien déjà terminé (end_date passée) n'est pas un poste actuel. 0 ligne en
-- prod au 28/09 ; posé pour l'exactitude si des liens datés existaient.
update trame.person_organization
   set relation_kind = 'past'
 where relation_kind = 'current'
   and end_date is not null
   and end_date < current_date;

drop trigger if exists person_organization_set_updated_at on trame.person_organization;
create trigger person_organization_set_updated_at before update on trame.person_organization
  for each row execute function trame.set_updated_at();

create index if not exists person_org_org_kind_idx on trame.person_organization (org_id, relation_kind);

-- -----------------------------------------------------------------------------
-- v1 (013) : même signature, postes ACTUELS seulement — un lien « passé » sans
-- date de fin ne doit plus y apparaître comme un contact en poste.
-- -----------------------------------------------------------------------------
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
    and po.relation_kind = 'current'
  order by po.is_primary desc, p.last_contact_at desc nulls last, person_name;
$$;
revoke all on function public.trame_contacts_for_opportunity(uuid) from public, anon;
grant execute on function public.trame_contacts_for_opportunity(uuid) to authenticated, service_role;

-- Compteur « contacts » de la liste des organisations : postes actuels seulement.
create or replace function public.trame_organizations()
returns table (id uuid, name text, kind text, contact_count bigint)
language sql stable security invoker
set search_path = pg_catalog, public, trame, extensions
as $$
  select o.id, o.name, o.kind::text,
         (select count(*) from trame.person_organization po
           where po.org_id = o.id and po.owner_id = auth.uid()
             and po.end_date is null and po.relation_kind = 'current') as contact_count
  from trame.organization o
  where o.owner_id = auth.uid()
  order by lower(o.name);
$$;
revoke all on function public.trame_organizations() from public, anon;
grant execute on function public.trame_organizations() to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- v2 : tous les types de lien, avec période et citation
-- -----------------------------------------------------------------------------
create or replace function public.trame_contacts_for_opportunity_v2(p_opportunity_id uuid)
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
    po.relation_kind,
    -- Le poste de la fiche ne vaut que pour un poste actuel.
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
  order by
    case po.relation_kind when 'current' then 0 when 'intern' then 1 when 'past' then 2 else 3 end,
    po.is_primary desc,
    p.last_contact_at desc nulls last,
    person_name;
$$;
revoke all on function public.trame_contacts_for_opportunity_v2(uuid) from public, anon;
grant execute on function public.trame_contacts_for_opportunity_v2(uuid) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Offres ouvertes chez les organisations du réseau
-- -----------------------------------------------------------------------------
-- « Ouverte » = ni écartée par les règles (score 0), ni échéance passée. Les
-- non scorées (NULL) restent : elles le seront au prochain rattrapage. Une ligne
-- par (offre, lien contact ↔ organisation). La clé est calculée une fois par
-- ENTREPRISE distincte (~6 300), pas par offre (~48 ms mesurés en prod le 28/09).
create or replace function public.trame_network_opportunities()
returns table (
  opportunity_id    uuid,
  person_id         uuid,
  organization_id   uuid,
  organization_name text,
  relation_kind     text
)
language sql stable security invoker
set search_path = pg_catalog, public, trame, extensions
as $$
  with keys as (
    select a.match_key, a.organization_id
    from trame.organization_alias a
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
    join keys k on k.match_key = trame.organization_match_key(c.company)
  )
  select o.id, po.person_id, org.id, org.name, po.relation_kind
  from matched m
  join public.opportunity o
    on o.company = m.company
   and (o.score is null or o.score > 0)
   and (o.deadline is null or o.deadline >= current_date)
  join trame.organization org
    on org.id = m.organization_id
   and org.owner_id = auth.uid()
  join trame.person_organization po
    on po.org_id = org.id
   and po.owner_id = auth.uid()
  join trame.person p
    on p.id = po.person_id
   and p.owner_id = auth.uid()
  order by o.id, po.person_id;
$$;
revoke all on function public.trame_network_opportunities() from public, anon;
grant execute on function public.trame_network_opportunities() to authenticated, service_role;

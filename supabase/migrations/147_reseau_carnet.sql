-- =============================================================================
-- 147 — Réseau : le carnet (20/10/2026, docs/CHEMINS.md).
--
-- Les personnes que le compte importe de SES exports : LinkedIn (« Obtenir une copie de vos
-- données » → Connections.csv), Google Contacts (CSV), vCard. Kairo ne lit jamais LinkedIn
-- lui-même et ne devine aucun 2e degré qu'il n'a pas. Le fichier est lu dans le navigateur :
-- n'arrivent ici que le nom, l'entreprise, le poste, la date de connexion, le profil
-- LinkedIn (https) et l'e-mail — jamais un téléphone, une adresse, une note.
--
-- Le carnet n'est PAS le Réseau : il ne remplit aucune fiche, ne remplace aucune saisie et
-- n'apparaît pas dans la liste des contacts (le shell ne le charge pas). Il sert aux Chemins :
-- une personne du carnet est un contact direct (preuve : l'import et sa date).
--
--   reseau.carnet_entry          une personne d'un export ; ré-importer met à jour la même
--                                ligne (clé : profil LinkedIn, sinon e-mail, sinon nom +
--                                entreprise), sans toucher à ce que la personne a décidé :
--                                `dismissed` (« Ignorer » : jamais dans un chemin, jamais
--                                reproposée — ni par cette ligne, ni par une autre source qui
--                                porte le même profil, le même e-mail ou la même clé),
--                                `dismissed_company_keys` (« garder la fiche » contre ce que dit
--                                l'export : chaque entreprise refusée, gardée), `person_id`.
--   person_id                    le contact du Réseau que c'est, reconnu par identité stricte
--                                (même profil LinkedIn, même e-mail, ou même nom ET même
--                                entreprise par les alias explicites — un seul candidat), par
--                                la base seule ; jamais par ressemblance.
--   public.reseau_carnet_import  écrit un lot (≤ 2 000 lignes) puis reconnaît les contacts ;
--   public.reseau_carnet_summary par source : nombre de personnes, dernier import ;
--   public.reseau_carnet_at      les personnes d'un ensemble d'entreprises (clés), et celles
--                                reconnues comme contacts — ce que lit la recherche ;
--   public.reseau_carnet_keep_fiche  « Garder la fiche » sur toutes les lignes du contact.
--
-- Effacement (RGPD) : la personne supprime un carnet entier (par source) ou une ligne ;
-- supprimer le compte efface tout (on delete cascade). Base légale et information :
-- docs/CHEMINS.md § Données de tiers.
--
-- Suppose : Réseau (013, 024), 145. ADDITIVE : une table et trois fonctions nouvelles.
-- Rejouable. Sans elle, l'app tourne : l'import répond « indisponible », les chemins se
-- calculent sans carnet. Retour arrière : supabase/rollback/147_reseau_carnet_down.sql.
-- =============================================================================

-- La clé d'une personne du carnet, la même pour le déclencheur et pour l'import.
create or replace function reseau.carnet_entry_key(p_linkedin text, p_email text, p_name text, p_company text)
returns text
language sql stable
set search_path = pg_catalog, reseau, extensions
as $$
  select coalesce(
    nullif(p_linkedin, ''),
    nullif(lower(btrim(coalesce(p_email, ''))), ''),
    reseau.organization_match_key(p_name) || '|' || reseau.organization_match_key(p_company)
  )
$$;

create table if not exists reseau.carnet_entry (
  id                    uuid primary key default gen_random_uuid(),
  owner_id              uuid not null default auth.uid() references auth.users (id) on delete cascade,
  source                text not null,
  entry_key             text not null,
  first_name            text,
  last_name             text,
  full_name             text not null,
  email                 text,
  linkedin_url          text,
  company               text,
  company_key           text not null default '',
  position              text,
  connected_on          date,
  person_id             uuid references reseau.person (id) on delete set null,
  dismissed             boolean not null default false,
  dismissed_company_keys text[] not null default '{}',
  import_id             uuid not null,
  imported_at           timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint carnet_entry_one_per_key unique (owner_id, source, entry_key),
  constraint carnet_entry_source_check check (source in ('linkedin', 'google', 'vcard')),
  constraint carnet_entry_shape_check check (
    btrim(full_name) <> '' and char_length(full_name) <= 200
    and (first_name is null or char_length(first_name) <= 120)
    and (last_name is null or char_length(last_name) <= 120)
    and (company is null or char_length(company) <= 200)
    and (position is null or char_length(position) <= 200)
    and (email is null or (char_length(email) <= 254 and email ~ '^[^[:space:]@<>"'',;]+@[^[:space:]@<>"'',;]+\.[[:alpha:]]{2,}$'))
    and (linkedin_url is null or (char_length(linkedin_url) <= 160 and linkedin_url ~ '^https://www\.linkedin\.com/in/[^/?#[:space:]]+$'))
    and (connected_on is null or connected_on between date '2003-01-01' and current_date + 1)
    and cardinality(dismissed_company_keys) <= 50
  )
);

comment on table reseau.carnet_entry is
  'Le carnet (147) : personnes des exports du compte (LinkedIn, Google, vCard). Ni téléphone, ni adresse, ni note. Hors Réseau ; sert aux Chemins.';

create index if not exists carnet_entry_company_idx on reseau.carnet_entry (owner_id, company_key) where not dismissed;
create index if not exists carnet_entry_person_idx  on reseau.carnet_entry (person_id) where person_id is not null;

create or replace function reseau.carnet_entry_normalize() returns trigger
language plpgsql
set search_path = pg_catalog, reseau, extensions
as $$
begin
  new.first_name := nullif(btrim(regexp_replace(coalesce(new.first_name, ''), '\s+', ' ', 'g')), '');
  new.last_name  := nullif(btrim(regexp_replace(coalesce(new.last_name, ''), '\s+', ' ', 'g')), '');
  new.full_name  := btrim(regexp_replace(coalesce(new.full_name, ''), '\s+', ' ', 'g'));
  new.company    := nullif(btrim(regexp_replace(coalesce(new.company, ''), '\s+', ' ', 'g')), '');
  new.position   := nullif(btrim(regexp_replace(coalesce(new.position, ''), '\s+', ' ', 'g')), '');
  new.email      := nullif(lower(btrim(coalesce(new.email, ''))), '');
  new.company_key := coalesce(reseau.organization_match_key(new.company), '');
  new.entry_key  := reseau.carnet_entry_key(new.linkedin_url, new.email, new.full_name, new.company);
  if new.person_id is not null
     and not exists (select 1 from reseau.person p where p.id = new.person_id and p.owner_id = new.owner_id) then
    raise exception 'carnet_entry : contact inconnu' using errcode = '23503';
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists carnet_entry_normalize on reseau.carnet_entry;
create trigger carnet_entry_normalize before insert or update on reseau.carnet_entry
  for each row execute function reseau.carnet_entry_normalize();

alter table reseau.carnet_entry enable row level security;
drop policy if exists carnet_entry_owner_all on reseau.carnet_entry;
create policy carnet_entry_owner_all on reseau.carnet_entry for all to authenticated
  using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));

revoke all on reseau.carnet_entry from public, anon;
grant select, insert, update, delete on reseau.carnet_entry to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Un lien LinkedIn tapé dans une fiche (« linkedin.com/in/Paul-M/ ») ramené à la forme du carnet.
-- -----------------------------------------------------------------------------
create or replace function reseau.linkedin_profile_key(p_url text) returns text
language sql immutable
set search_path = pg_catalog
as $$
  select case
    when p_url ~* '^(https?://)?([a-z]{2,3}\.)?linkedin\.com/in/[^/?#[:space:]]+/?([?#].*)?$'
    then 'https://www.linkedin.com/in/' || lower(substring(p_url from '(?i)linkedin\.com/in/([^/?#[:space:]]+)'))
  end
$$;

-- -----------------------------------------------------------------------------
-- Import d'un lot
-- -----------------------------------------------------------------------------
create or replace function public.reseau_carnet_import(p_source text, p_import_id uuid, p_rows jsonb)
returns jsonb
language plpgsql volatile security invoker
set search_path = pg_catalog, public, reseau, extensions
as $$
declare
  v_uid uuid := (select auth.uid());
  v_inserted int := 0;
  v_updated int := 0;
  v_linked int := 0;
begin
  if v_uid is null then
    raise exception 'non authentifié' using errcode = '42501';
  end if;
  if p_source not in ('linkedin', 'google', 'vcard') then
    raise exception 'source inconnue : %', p_source using errcode = '22023';
  end if;
  if p_import_id is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 2000 then
    raise exception 'lot invalide (2 000 lignes au plus)' using errcode = '22023';
  end if;

  with incoming as (
    -- Deux lignes du lot qui désignent la même personne n'en font qu'une (la première).
    select distinct on (reseau.carnet_entry_key(r.linkedin_url, r.email, r.full_name, r.company))
           r.first_name, r.last_name, r.full_name, r.email, r.linkedin_url, r.company, r."position", r.connected_on
    from rows from (
           jsonb_to_recordset(p_rows) as (first_name text, last_name text, full_name text, email text,
                                          linkedin_url text, company text, "position" text, connected_on date)
         ) with ordinality
         as r(first_name, last_name, full_name, email, linkedin_url, company, "position", connected_on, ordinality)
    where nullif(btrim(r.full_name), '') is not null
    order by reseau.carnet_entry_key(r.linkedin_url, r.email, r.full_name, r.company), r.ordinality
  ),
  written as (
    insert into reseau.carnet_entry
      (owner_id, source, first_name, last_name, full_name, email, linkedin_url, company, "position", connected_on, import_id, entry_key)
    select v_uid, p_source, i.first_name, i.last_name, i.full_name, i.email, i.linkedin_url, i.company, i."position",
           i.connected_on, p_import_id, ''
    from incoming i
    on conflict (owner_id, source, entry_key) do update
       set first_name = excluded.first_name, last_name = excluded.last_name, full_name = excluded.full_name,
           email = coalesce(excluded.email, carnet_entry.email),
           linkedin_url = coalesce(excluded.linkedin_url, carnet_entry.linkedin_url),
           company = excluded.company, "position" = excluded."position",
           connected_on = coalesce(excluded.connected_on, carnet_entry.connected_on),
           import_id = excluded.import_id, imported_at = now()
       -- `dismissed`, `dismissed_company_keys`, `person_id` : décisions de la personne, jamais touchées.
    returning (xmax = 0) as inserted
  )
  select count(*) filter (where inserted), count(*) filter (where not inserted) into v_inserted, v_updated from written;

  -- Identité stricte, un seul candidat, jamais un lien déjà posé remplacé.
  with candidates as (
    select e.id as entry_id, p.id as person_id
    from reseau.carnet_entry e
    join reseau.person p on p.owner_id = e.owner_id
    where e.owner_id = v_uid and e.import_id = p_import_id and e.person_id is null
      and (
        (e.linkedin_url is not null and reseau.linkedin_profile_key(p.linkedin_url) = e.linkedin_url)
        or (e.email is not null and lower(btrim(p.email)) = e.email)
        or (
          e.company_key <> ''
          and reseau.organization_match_key(concat_ws(' ', p.first_name, p.last_name)) = reseau.organization_match_key(e.full_name)
          and exists (
            select 1 from reseau.person_organization po
            join reseau.organization_alias a on a.organization_id = po.org_id and a.owner_id = po.owner_id
            where po.person_id = p.id and po.owner_id = v_uid and a.match_key = e.company_key
          )
        )
      )
  ),
  single as (
    select entry_id, min(person_id::text)::uuid as person_id
    from candidates group by entry_id having count(distinct person_id) = 1
  ),
  -- Un contact n'est reconnu qu'une fois par source.
  unique_person as (
    select s.* from single s
    where not exists (
      select 1 from reseau.carnet_entry other
      where other.owner_id = v_uid and other.person_id = s.person_id and other.source = p_source and other.id <> s.entry_id
    )
    and (select count(*) from single s2 where s2.person_id = s.person_id) = 1
  )
  update reseau.carnet_entry e set person_id = u.person_id
  from unique_person u where e.id = u.entry_id;
  get diagnostics v_linked = row_count;

  return jsonb_build_object('inserted', v_inserted, 'updated', v_updated, 'linked', v_linked);
end $$;

-- -----------------------------------------------------------------------------
-- Résumé par source
-- -----------------------------------------------------------------------------
create or replace function public.reseau_carnet_summary()
returns table (source text, entries bigint, dismissed bigint, linked bigint, last_import timestamptz)
language sql stable security invoker
set search_path = pg_catalog, public, reseau
as $$
  select e.source, count(*), count(*) filter (where e.dismissed), count(*) filter (where e.person_id is not null), max(e.imported_at)
  from reseau.carnet_entry e
  where e.owner_id = (select auth.uid())
  group by e.source
  order by e.source
$$;

-- -----------------------------------------------------------------------------
-- Ce que lit la recherche : les personnes d'un ensemble d'entreprises, et les contacts reconnus.
-- Une personne ignorée l'est partout : une autre ligne qui porte le même profil, le même e-mail
-- ou la même clé (une autre source) ne la ramène pas.
-- -----------------------------------------------------------------------------
create or replace function public.reseau_carnet_at(p_keys text[])
returns table (
  id uuid, source text, full_name text, first_name text, company text, company_key text, "position" text,
  connected_on date, linkedin_url text, email text, person_id uuid, dismissed_company_keys text[]
)
language sql stable security invoker
set search_path = pg_catalog, public, reseau
as $$
  select e.id, e.source, e.full_name, e.first_name, e.company, e.company_key, e.position, e.connected_on,
         e.linkedin_url, e.email, e.person_id, e.dismissed_company_keys
  from reseau.carnet_entry e
  where e.owner_id = (select auth.uid())
    and not e.dismissed
    and ((e.company_key <> '' and e.company_key = any (coalesce(p_keys, '{}'))) or e.person_id is not null)
    and not exists (
      select 1 from reseau.carnet_entry d
      where d.owner_id = e.owner_id and d.dismissed and d.id <> e.id
        and (d.entry_key = e.entry_key
             or (e.linkedin_url is not null and d.linkedin_url = e.linkedin_url)
             or (e.email is not null and d.email = e.email))
    )
  order by e.full_name
  limit 5000
$$;

-- « Garder la fiche » : l'entreprise de cette ligne rejoint les refus du contact, sur TOUTES ses
-- lignes (toutes sources) — elle ne sera plus proposée, ni par LinkedIn ni par Google.
create or replace function public.reseau_carnet_keep_fiche(p_entry uuid)
returns void
language plpgsql volatile security invoker
set search_path = pg_catalog, public, reseau
as $$
declare
  v_uid uuid := (select auth.uid());
  v_row reseau.carnet_entry%rowtype;
begin
  if v_uid is null then
    raise exception 'non authentifié' using errcode = '42501';
  end if;
  select * into v_row from reseau.carnet_entry e where e.id = p_entry and e.owner_id = v_uid;
  if v_row.id is null or v_row.company_key = '' then
    return;
  end if;
  update reseau.carnet_entry e
     set dismissed_company_keys = array(select distinct k from unnest(e.dismissed_company_keys || v_row.company_key) k order by k)
   where e.owner_id = v_uid
     and (e.id = v_row.id or (v_row.person_id is not null and e.person_id = v_row.person_id))
     and not (v_row.company_key = any (e.dismissed_company_keys));
end $$;

-- Cadence d'import par compte : chaque lot compte (`rateLimit(sb, "carnet_import")`), 80 lots = 80 000 personnes par heure.
do $$
begin
  if to_regclass('public.rate_limit_rule') is not null then
    insert into public.rate_limit_rule (scope, max_hits, window_seconds, note)
    values ('carnet_import', 80, 3600, 'Réseau : un lot (1 000 personnes au plus) d''un export LinkedIn, Google ou vCard')
    on conflict (scope) do nothing;
  end if;
end $$;

revoke all on function public.reseau_carnet_import(text, uuid, jsonb) from public, anon;
revoke all on function public.reseau_carnet_summary() from public, anon;
revoke all on function public.reseau_carnet_at(text[]) from public, anon;
revoke all on function public.reseau_carnet_keep_fiche(uuid) from public, anon;
grant execute on function public.reseau_carnet_import(text, uuid, jsonb) to authenticated;
grant execute on function public.reseau_carnet_summary() to authenticated;
grant execute on function public.reseau_carnet_at(text[]) to authenticated;
grant execute on function public.reseau_carnet_keep_fiche(uuid) to authenticated;

notify pgrst, 'reload schema';

-- 233 — Classement incrémental, élection des doublons sautée quand rien n'a bougé, texte des
-- annonces comparé par empreinte (chantier egress-max, docs/egress.md § « egress-max »).
--
-- Suppose : 031 (opportunity_user), 091 (duplicate_of), 092/125 (my_opportunity), 030
-- (kairo_uid). ADDITIVE : une colonne, une petite table, quatre fonctions ; rien n'est retiré.
-- Sans elle, `rerank.py` et `db.py` font exactement ce qu'ils faisaient (passe complète).
--
-- 1. Passe 3 de `rerank.py` (lectures d'un compte). Elle relisait TOUTES les offres visibles
--    du compte à chaque passe (~43 000 lignes, ~40 Mo pour le propriétaire) pour en réécrire
--    une dizaine. Sa sortie pour une offre est une fonction pure de : la ligne et son groupe
--    de doublons (la ligne gardée et ses copies, colonnes de `_READING_SELECT`), le suivi au
--    kanban de chacune, la version du classement du compte et le code. `rank_input` garde
--    l'empreinte de tout cela telle qu'elle était quand la passe a calculé la lecture ;
--    `kairo_rank_dirty` ne rend que les offres dont l'empreinte a bougé, avec leurs groupes
--    entiers. Une offre dont rien n'a bougé aurait reçu de la passe complète la lecture
--    qu'elle a déjà : la sauter ne change aucune note.
-- 2. Passe 2 (doublons) : elle relisait tout le catalogue (~6,5 Mo) même sans annonce
--    nouvelle. `kairo_cluster_digest` est l'empreinte de ce qu'elle lit ; égale à celle de la
--    dernière élection (`rank_state`), l'élection rendrait les mêmes doublons.
-- 3. Ingestion (`db.py`) : elle téléchargeait le texte de chaque annonce revue pour savoir
--    s'il avait changé. `description_md5` (colonne calculée du catalogue) suffit à le savoir.

-- ---------------------------------------------------------------------------------------
-- 1. Empreinte des lectures
-- ---------------------------------------------------------------------------------------
alter table public.opportunity_user add column if not exists rank_input text;

comment on column public.opportunity_user.rank_input is
  'Empreinte de ce que la passe 3 de rerank.py a lu pour cette lecture (ligne, groupe de doublons, kanban, version du classement et du code). Posée par kairo_rank_seal ; vide = à relire.';

-- Les offres que la passe 3 doit relire pour le compte qui appelle (service_role +
-- x-kairo-user, comme la vue), en UNE valeur `[[id, seen], …]` (un ensemble de lignes serait
-- coupé à 1 000 par PostgREST) : `seen` = l'empreinte à poser après le calcul pour celles qui
-- ont bougé ; NULL pour celles qui ne viennent que compléter leur groupe.
--
-- Relue, une offre :
--   · privée (ajoutée par le compte) : ses faits sont lus dans son texte par rerank.py ;
--   · dont l'empreinte diffère de `rank_input` (ou n'en a pas encore) ;
--   · sans lecture, mais qui pourrait en recevoir une : copie d'une ligne visible pas suivie
--     au kanban (elle sera cachée), ou programme de recherche (son éligibilité).
-- Une offre sans lecture qui n'est ni l'une ni l'autre n'en reçoit jamais (plan_readings) :
-- elle ne compte que dans l'empreinte de son groupe.
create or replace function public.kairo_rank_dirty(p_version text)
returns jsonb
language sql
stable
set search_path = ''
set timezone = 'UTC'
set datestyle = 'ISO, YMD'
as $$
  with v as materialized (
    select o.id, o.duplicate_of, o.added_by, o.kind,
           ou.opportunity_id is not null as has_reading,
           ou.rank_input,
           t.opportunity_id is not null as tracked,
           hashtextextended(row(
             o.id, o.kind, o.title, o.company, o.location, o.space, o.source, o.scraped_at,
             o.deadline, o.added_by, o.signals, o.duplicate_of, o.score, o.score_reason,
             o.base_score, o.base_reason, o.rank_version, o.rank_flags, o.fit_verdict,
             o.fit_gaps, t.opportunity_id is not null
           )::text, 0) as h
    from public.my_opportunity o
    left join public.opportunity_user ou
      on ou.user_id = (select public.kairo_uid()) and ou.opportunity_id = o.id
    left join (
      select distinct a.opportunity_id
      from public.application a
      where a.user_id = (select public.kairo_uid())
    ) t on t.opportunity_id = o.id
    where (select public.kairo_uid()) is not null
  ),
  -- Le groupe de k : la ligne k elle-même et les lignes qui pointent vers elle.
  grp as (
    select g.k, md5(string_agg(v.h::text, ',' order by v.id)) as d
    from v
    cross join lateral (values (v.id), (v.duplicate_of)) as g(k)
    where g.k is not null
    group by g.k
  ),
  f as materialized (
    select v.id, v.duplicate_of, v.added_by, v.kind, v.has_reading, v.rank_input, v.tracked,
           kv.id is not null as kept_visible,
           md5(p_version || ':' || gi.d || ':' || coalesce(gd.d, '')) as seen
    from v
    join grp gi on gi.k = v.id
    left join grp gd on gd.k = v.duplicate_of
    left join v kv on kv.id = v.duplicate_of
  ),
  dirty as (
    select f.id, f.seen, f.duplicate_of
    from f
    where f.added_by is not null
       or (f.has_reading and f.rank_input is distinct from f.seen)
       or (not f.has_reading
           and (f.kind = 'research_program'
                or (f.duplicate_of is not null and f.kept_visible and not f.tracked)))
  ),
  keys as (
    select d.id as k from dirty d
    union
    select d.duplicate_of from dirty d where d.duplicate_of is not null
  )
  select coalesce(jsonb_agg(jsonb_build_array(f.id, d.seen)), '[]'::jsonb)
  from f
  left join dirty d on d.id = f.id
  where f.id in (select k from keys) or f.duplicate_of in (select k from keys)
$$;

comment on function public.kairo_rank_dirty(text) is
  'Passe 3 de rerank.py : les offres du compte appelant à relire (empreinte changée) et leurs groupes de doublons. p_version = version du classement du compte + empreinte du code.';

-- Pose les empreintes lues par `kairo_rank_dirty` AVANT le calcul : ce qui a bougé depuis
-- (une écriture de la passe elle-même comprise) a une autre empreinte, la passe suivante le
-- relit. Seulement les lectures du compte appelant ; une offre sans lecture n'a rien à porter.
create or replace function public.kairo_rank_seal(p_seen jsonb)
returns integer
language sql
volatile
set search_path = ''
as $$
  with s as (
    select (e ->> 'id')::uuid as id, e ->> 'seen' as seen
    from jsonb_array_elements(coalesce(p_seen, '[]'::jsonb)) as e
  ),
  done as (
    update public.opportunity_user ou
    set rank_input = s.seen
    from s
    where ou.user_id = (select public.kairo_uid())
      and ou.opportunity_id = s.id
      and ou.rank_input is distinct from s.seen
    returning 1
  )
  select count(*)::int from done
$$;

comment on function public.kairo_rank_seal(jsonb) is
  'Passe 3 de rerank.py : pose rank_input ([{id, seen}]) sur les lectures du compte appelant.';

revoke all on function public.kairo_rank_dirty(text) from public, anon, authenticated;
revoke all on function public.kairo_rank_seal(jsonb) from public, anon, authenticated;
grant execute on function public.kairo_rank_dirty(text) to service_role;
grant execute on function public.kairo_rank_seal(jsonb) to service_role;

-- ---------------------------------------------------------------------------------------
-- 2. Empreinte de l'élection des doublons
-- ---------------------------------------------------------------------------------------
create table if not exists public.rank_state (
  key        text primary key,
  digest     text not null,
  updated_at timestamptz not null default now()
);

comment on table public.rank_state is
  'Empreintes des passes de rerank.py (clé « clusters » : ce que la passe 2 a lu à sa dernière élection). Écrite par le scraper (service_role) seulement.';

alter table public.rank_state enable row level security;
revoke all on public.rank_state from anon, authenticated;
grant select, insert, update on public.rank_state to service_role;

-- Ce que lit la passe 2 (`_CLUSTER_SELECT` + « a son texte ») sur tout le catalogue partagé,
-- avec l'empreinte du code de l'élection (p_code).
create or replace function public.kairo_cluster_digest(p_code text)
returns text
language sql
stable
set search_path = ''
set timezone = 'UTC'
set datestyle = 'ISO, YMD'
as $$
  select md5(p_code || ':' || coalesce(string_agg(
    hashtextextended(row(
      o.id, o.cluster_key, o.source, o.owner_only, o.scraped_at, o.location, o.duplicate_of,
      o.description is null
    )::text, 0)::text, ',' order by o.id), ''))
  from public.opportunity o
  where o.added_by is null
$$;

comment on function public.kairo_cluster_digest(text) is
  'Passe 2 de rerank.py : empreinte des colonnes lues par l''élection des doublons (catalogue partagé).';

revoke all on function public.kairo_cluster_digest(text) from public, anon, authenticated;
grant execute on function public.kairo_cluster_digest(text) to service_role;

-- ---------------------------------------------------------------------------------------
-- 3. Empreinte du texte d'une annonce (colonne calculée du catalogue)
-- ---------------------------------------------------------------------------------------
-- `select=id,description_md5` sur `opportunity` : md5 des octets UTF-8 du texte, comme
-- hashlib.md5(texte.encode()) côté Python ; NULL sans texte. Sur la TABLE et non sur la vue :
-- une fonction qui prend la ligne de la vue empêcherait de la supprimer (retours arrière).
create or replace function public.description_md5(public.opportunity)
returns text
language sql
stable
set search_path = ''
as $$
  select md5($1.description)
$$;

comment on function public.description_md5(public.opportunity) is
  'Colonne calculée : md5 du texte de l''annonce (ingestion de db.py, sans télécharger le texte).';

revoke all on function public.description_md5(public.opportunity) from public, anon, authenticated;
grant execute on function public.description_md5(public.opportunity) to service_role;

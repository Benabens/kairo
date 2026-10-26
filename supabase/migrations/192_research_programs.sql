-- =============================================================================
-- 192 — Programmes de recherche d'été, partie 1 (26/10/2026, docs/recherche/RAPPORT.md).
--   Écrite comme 187, renumérotée 192 le 26/10 (187 = 187_mcp_token_role sur main).
--
-- Un programme de recherche (CONTEXT.md) est une offre de l'espace Programmes, de type
-- `research_program`, tenue d'après le registre `scraper/research_programs.yaml` (source
-- `custom:research`). Ses faits — date limite, dates, financement, conditions d'éligibilité,
-- chacun avec sa citation vérifiée — vivent au catalogue (`opportunity.requirements.research`,
-- `deadline`, `starts_at`, `ends_at`) : aucune table nouvelle. Son éligibilité pour un compte
-- est calculée SANS modèle au classement (`scraper/scoring/eligibility.py`, rank-v6) et écrite
-- dans sa lecture (`opportunity_user.fit_verdict` / `fit_gaps`, colonnes existantes).
--
--   profile.school          l'école où le compte est inscrit, telle qu'il l'écrit (reconnue
--                           par égalité aux noms du registre, jamais par ressemblance) ;
--   profile.school_country  son pays d'inscription (ISO-2) ;
--   profile.citizenships    ses nationalités (ISO-2, cinq au plus) — une liste fermée, lue par
--                           le seul calcul déterministe : jamais dans un prompt ni un journal ;
--   profile.study_year      son année d'études en cours dans son cursus (1 à 8) ;
--   research_page           le texte des pages officielles, lu chaque jour par le client poli
--                           (`research_programs.py sync`) : la matière de la lecture, gardée
--                           HORS de la portée des comptes (aucun droit pour anon ni
--                           authenticated) — la plupart des sites interdisent d'en republier
--                           le contenu ; un compte n'en voit que des citations courtes, avec
--                           le lien de la page (docs/recherche/CONDITIONS.md) ;
--   llm_job                 le type `research_read` (lecture des pages du registre : un travail
--                           du catalogue, pour le propriétaire, sur son abonnement) ;
--   inbox_view              le type `research_program` reconnu (corps de la 125, une seule
--                           ligne change : la liste des types connus, miroir de `data.ts`).
--
-- ADDITIVE : quatre colonnes vides par défaut (un champ vide = « à vérifier », jamais
-- supposé), une table réservée aux workers, un type de job de plus, une fonction réécrite à
-- l'identique sauf ce type.
-- Lecture et écriture du profil par le compte lui-même (politique `profile_own`, 033 ; verrou
-- `paywall`, 140) ; les workers lisent en service_role. Rejouable.
-- À appliquer AVANT le déploiement de l'app (Réglages › Études écrit ces colonnes ; sans
-- elles l'app tourne, la section dit qu'elle n'est pas encore disponible).
-- Retour arrière : supabase/rollback/192_research_programs_down.sql.
-- =============================================================================

alter table public.profile add column if not exists school         text;
alter table public.profile add column if not exists school_country text;
alter table public.profile add column if not exists citizenships   text[] not null default '{}';
alter table public.profile add column if not exists study_year     smallint;

comment on column public.profile.school is
  'École où le compte est inscrit, telle qu''il l''écrit. Reconnue par égalité aux noms du registre des programmes de recherche (192).';
comment on column public.profile.school_country is
  'Pays d''inscription (ISO-2). Vide = conditions de pays d''inscription « à vérifier ».';
comment on column public.profile.citizenships is
  'Nationalités (ISO-2, 5 au plus). Lues par l''éligibilité des programmes de recherche, sans modèle ; jamais dans un prompt ni un journal.';
comment on column public.profile.study_year is
  'Année d''études en cours dans le cursus actuel (1 à 8). Vide = conditions d''année « à vérifier ».';

-- Forme et nombre : des codes, une année plausible, une école courte (un compte écrit aussi
-- sans passer par le formulaire).
create or replace function public.kairo_profile_research_bounds()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.school := nullif(btrim(regexp_replace(coalesce(new.school, ''), '\s+', ' ', 'g')), '');
  new.school_country := nullif(upper(btrim(coalesce(new.school_country, ''))), '');
  if new.school is not null and char_length(new.school) > 160 then
    raise exception using errcode = '23514', message = 'Nom d''école trop long (160 caractères au plus).';
  end if;
  if new.school_country is not null and new.school_country !~ '^[A-Z]{2}$' then
    raise exception using errcode = '23514', message = 'Pays d''inscription attendu sous forme de code (CH, FR, US…).';
  end if;
  if coalesce(cardinality(new.citizenships), 0) > 5
     or exists (select 1 from unnest(coalesce(new.citizenships, '{}')) as t(code) where t.code !~ '^[A-Z]{2}$') then
    raise exception using errcode = '23514', message = 'Nationalités attendues sous forme de codes (FR, CH…), cinq au plus.';
  end if;
  if new.study_year is not null and (new.study_year < 1 or new.study_year > 8) then
    raise exception using errcode = '23514', message = 'Année d''études entre 1 et 8.';
  end if;
  return new;
end $$;

revoke all on function public.kairo_profile_research_bounds() from public, anon, authenticated;

drop trigger if exists profile_research_bounds on public.profile;
create trigger profile_research_bounds
  before insert or update of school, school_country, citizenships, study_year on public.profile
  for each row execute function public.kairo_profile_research_bounds();

-- -----------------------------------------------------------------------------
-- Le texte des pages officielles : pour les workers seulement.
-- -----------------------------------------------------------------------------
create table if not exists public.research_page (
  opportunity_id uuid primary key references public.opportunity(id) on delete cascade,
  url            text not null constraint research_page_url_check check (url ~ '^https://'),
  body           text not null constraint research_page_body_check check (char_length(body) <= 60000),
  text_hash      text not null,
  fetched_at     timestamptz not null default now()
);

comment on table public.research_page is
  'Texte des pages officielles des programmes de recherche (192), lu par research_programs.py sync. Workers seulement : jamais montré à un compte (citations courtes au catalogue).';

alter table public.research_page enable row level security;
revoke all on public.research_page from public, anon, authenticated;
grant select, insert, update, delete on public.research_page to service_role;

-- -----------------------------------------------------------------------------
-- Le type de job `research_read`, en gardant tous ceux déjà admis (même règle que la 177).
-- -----------------------------------------------------------------------------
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
  if not ('research_read' = any (v_kinds)) then
    v_kinds := array(select distinct k from unnest(v_kinds || array['research_read']) k order by k);
    alter table public.llm_job drop constraint if exists llm_job_kind_check;
    execute format('alter table public.llm_job add constraint llm_job_kind_check check (kind = any (array[%s]::text[]))',
                   (select string_agg(quote_literal(k), ', ' order by k) from unnest(v_kinds) k));
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- Inbox : `research_program` est un type connu (corps de la 125, liste des types étendue).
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
-- Boîte de l'espace : tout ce qui n'a pas de candidature ni n'est retiré, avec les valeurs dérivées.
box as materialized (
  select
    o.id, ou.score, o.scraped_at, o.company,
    -- kind de l'UI : hors nomenclature → kind par défaut de l'espace (data.ts `toOpportunity`)
    case when o.kind in ('internship', 'job', 'scholarship', 'hackathon', 'excellence_program', 'api_credits', 'conference',
                         'research_program')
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
  where o.space = p_space
    and not exists (select 1 from public.application a where a.opportunity_id = o.id and a.user_id = (select public.kairo_uid()))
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
-- fonction à zéro ; sans ceci, la 192 appliquée après la 190 rendrait l'Inbox lente.
alter function public.inbox_view(text, date, timestamptz, text, text, text[], text[], text[], text, boolean, uuid[], text[], integer, integer)
  set work_mem = '16MB';

notify pgrst, 'reload schema';

-- =============================================================================
-- 125 — Offres expirées (test réel du 17/10/2026, points #32 et #39) : une annonce
--       retirée par l'employeur sort de l'Inbox et de la file « À envoyer ».
--
-- Pinely (Ashby), Flow Traders, IMC (Greenhouse, redirigées vers `?error=true`) restaient
-- en tête de l'Inbox à 86-88 et le copilote chargeait à vide. L'expiration est un FAIT de
-- l'annonce : elle vit dans le catalogue partagé et vaut pour tous les comptes.
--
--   opportunity.expired_at        date où Kairo a vu l'annonce retirée (null = ouverte) ;
--   opportunity.expired_reason    pourquoi, en code (liste fermée ci-dessous) ;
--   opportunity.expired_evidence  ce qui a été vu, une phrase courte (montrée dans la fiche) ;
--   opportunity.alive_checked_at  dernière vérification d'une annonce de tête.
--
-- Une offre expirée n'est JAMAIS supprimée : elle reste dans la fiche et au Pipeline avec
-- sa raison ; elle sort de `inbox_view` / `inbox_counts` (corps de la 032 à cette seule
-- condition près — preuve : inbox-view-sql.test.mts). Seul un worker (service_role) écrit
-- l'expiration, par les fonctions ci-dessous (`scraper/offers_health.py`) : une reprise
-- d'agrégateur copie d'une annonce retirée l'est avec elle ; rouverte, elle revient.
--
-- Suppose : tenancy (030-036), 091 (duplicate_of), 092 (my_opportunity). ADDITIVE : rien
-- d'existant n'est retiré, la vue garde ses colonnes dans le même ordre. Rejouable.
-- Sans elle : l'app lit l'expiration à part et tolère son absence (aucune offre expirée).
-- Retour arrière : supabase/rollback/125_offer_expiry_down.sql.
-- =============================================================================

alter table public.opportunity
  add column if not exists expired_at       timestamptz,
  add column if not exists expired_reason   text,
  add column if not exists expired_evidence text,
  add column if not exists alive_checked_at timestamptz;

alter table public.opportunity drop constraint if exists opportunity_expired_check;
alter table public.opportunity add constraint opportunity_expired_check check (
  (expired_at is null) = (expired_reason is null)
  and (expired_reason is null or expired_reason in (
    'absent_from_board',  -- absente de la liste entière de son board au dernier scan
    'api_gone',           -- l'API de la plateforme ne connaît plus l'annonce (404)
    'http_gone',          -- la page répond 404 / 410
    'error_redirect',     -- la page redirige vers une page d'erreur (`?error=true`…)
    'not_found_page',     -- la page dit elle-même que l'annonce n'existe plus
    'copy_of_expired',    -- reprise d'agrégateur d'une annonce retirée
    'aggregator_age'      -- reprise d'agrégateur trop ancienne, sans annonce directe
  ))
  and (expired_evidence is null or char_length(expired_evidence) <= 300)
);

comment on column public.opportunity.expired_at is
  'Annonce vue retirée par l''employeur (null = ouverte). Jamais supprimée : sort de l''Inbox.';
comment on column public.opportunity.expired_reason is
  'Pourquoi l''offre est expirée (code). Écrit par scraper/offers_health.py seulement.';
comment on column public.opportunity.expired_evidence is
  'Ce qui a été vu (« HTTP 404 », « page Ashby vide »…), une phrase courte montrée dans la fiche.';
comment on column public.opportunity.alive_checked_at is
  'Dernière vérification de l''annonce (offres de tête et file « À envoyer »).';

grant select (expired_at, expired_reason, expired_evidence) on public.opportunity to authenticated;

-- -----------------------------------------------------------------------------
-- La vue : mêmes colonnes, dans le même ordre (092), puis l'expiration.
-- -----------------------------------------------------------------------------
create or replace view public.my_opportunity
with (security_invoker = true) as
select
  o.id, o.space, o.kind, o.title, o.company, o.location, o.remote, o.url, o.description,
  o.salary_min, o.salary_max, o.currency, o.source, o.posted_at, o.deadline, o.starts_at, o.ends_at,
  o.scraped_at, o.dedupe_hash, o.deadline_llm_checked_at, o.requirements, o.requirements_checked_at,
  o.added_by, o.owner_only,
  ou.score, ou.score_reason, ou.score_version, ou.rule_action,
  coalesce(ou.rule_flags, '{}'::text[]) as rule_flags,
  ou.fit_verdict, ou.fit_gaps, ou.skill_gaps, ou.fit_checked_at, ou.alerted_at,
  o.signals, o.cluster_key, o.duplicate_of,
  ou.base_score, ou.base_reason, ou.rank_version,
  coalesce(ou.rank_flags, '{}'::text[]) as rank_flags,
  o.expired_at, o.expired_reason, o.expired_evidence
from public.opportunity o
left join public.opportunity_user ou
  on ou.opportunity_id = o.id
 and ou.user_id = (select public.kairo_uid())
where o.added_by = (select public.kairo_uid())
   or (o.added_by is null
       and (not o.owner_only or (select public.kairo_uid()) = (select public.kairo_owner_id())));

revoke all on public.my_opportunity from anon, authenticated;
grant select on public.my_opportunity to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Inbox : une annonce retirée n'est plus à trier (corps de la 032 + `expired_at is null`).
-- -----------------------------------------------------------------------------
create or replace function public.inbox_counts(p_last_visit timestamptz)
returns jsonb
language sql stable security invoker
set search_path = pg_catalog, public
as $$
  select coalesce(jsonb_object_agg(space, counts), '{}'::jsonb)
  from (
    select o.space,
           jsonb_build_object(
             'top',      count(*) filter (where ou.score >= 90),
             'great',    count(*) filter (where ou.score between 80 and 89),
             'good',     count(*) filter (where ou.score between 70 and 79),
             'fair',     count(*) filter (where ou.score between 60 and 69),
             'weak',     count(*) filter (where ou.score between 1 and 59),
             'dropped',  count(*) filter (where ou.score <= 0),
             'unscored', count(*) filter (where ou.score is null),
             'fresh',    count(*) filter (where ou.score > 0 and o.scraped_at > p_last_visit)
           ) as counts
    from public.opportunity o
    left join public.opportunity_user ou
      on ou.opportunity_id = o.id and ou.user_id = (select public.kairo_uid())
    where not exists (select 1 from public.application a where a.opportunity_id = o.id and a.user_id = (select public.kairo_uid()))
      and o.expired_at is null  -- 125 : une annonce retirée n'est plus à trier
    group by o.space
  ) s
$$;

revoke all on function public.inbox_counts(timestamptz) from public, anon;
grant execute on function public.inbox_counts(timestamptz) to authenticated, service_role;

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
    case when o.kind in ('internship', 'job', 'scholarship', 'hackathon', 'excellence_program', 'api_credits', 'conference')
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

-- -----------------------------------------------------------------------------
-- Annonces à vérifier une par une (scraper/offers_health.py, service_role) : pour chaque
-- compte, ses `p_per_account` premières offres ouvertes de l'Inbox, plus toutes celles de
-- ses candidatures pas encore envoyées (statut `saved` : la file « À envoyer ») — sans
-- celles vérifiées depuis moins de `p_recheck`. Les moins récemment vérifiées d'abord.
-- -----------------------------------------------------------------------------
create or replace function public.kairo_offer_health_head(
  p_per_account integer  default 60,
  p_recheck     interval default interval '20 hours'
)
returns table (
  id uuid, url text, source text, company text, title text,
  posted_at date, scraped_at timestamptz, duplicate_of uuid, added_by uuid
)
language sql stable security invoker
set search_path = pg_catalog, public
as $$
  with ranked as (
    select ou.opportunity_id,
           row_number() over (partition by ou.user_id
                              order by ou.score desc, ou.opportunity_id) as rn
    from public.opportunity_user ou
    join public.opportunity o on o.id = ou.opportunity_id
    where o.expired_at is null
      and ou.score > 0
      and ou.rule_action is distinct from 'drop'
      and not exists (select 1 from public.application a
                      where a.opportunity_id = o.id and a.user_id = ou.user_id)
  ),
  wanted as (
    select opportunity_id from ranked where rn <= p_per_account
    union
    select a.opportunity_id from public.application a where a.status = 'saved'
  )
  select o.id, o.url, o.source, o.company, o.title, o.posted_at, o.scraped_at,
         o.duplicate_of, o.added_by
  from wanted w
  join public.opportunity o on o.id = w.opportunity_id
  where o.expired_at is null
    and (o.alive_checked_at is null or o.alive_checked_at < now() - p_recheck)
  order by o.alive_checked_at nulls first, o.id
$$;

-- -----------------------------------------------------------------------------
-- Écritures (service_role seulement). `p_items` : [{"id", "reason", "evidence"}].
-- Expirer une offre expire aussi ses reprises d'agrégateur (`duplicate_of`) encore
-- ouvertes — jamais une annonce directe, qui se juge elle-même. Rouvrir une offre rouvre
-- les copies qu'elle avait entraînées. Chaque fonction rend le nombre de lignes changées.
-- -----------------------------------------------------------------------------
create or replace function public.kairo_offer_expire(p_items jsonb)
returns integer
language plpgsql volatile security invoker
set search_path = pg_catalog, public
as $$
declare
  v_ids     uuid[];
  v_direct  integer;
  v_copies  integer;
begin
  with items as (
    select (i ->> 'id')::uuid as id, i ->> 'reason' as reason, nullif(i ->> 'evidence', '') as evidence
    from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) i
  ),
  done as (
    update public.opportunity o
       set expired_at = now(), expired_reason = it.reason,
           expired_evidence = left(it.evidence, 300), alive_checked_at = now()
      from items it
     where o.id = it.id and o.expired_at is null
    returning o.id
  )
  select array_agg(id), count(*) into v_ids, v_direct from done;

  update public.opportunity c
     set expired_at = now(), expired_reason = 'copy_of_expired',
         expired_evidence = 'copie d''une annonce retirée'
   where c.duplicate_of = any(coalesce(v_ids, '{}'))
     and c.expired_at is null
     and not starts_with(c.source, 'ats:');
  get diagnostics v_copies = row_count;
  return v_direct + v_copies;
end
$$;

create or replace function public.kairo_offer_reopen(p_ids uuid[])
returns integer
language plpgsql volatile security invoker
set search_path = pg_catalog, public
as $$
declare
  v_direct integer;
  v_copies integer;
begin
  update public.opportunity
     set expired_at = null, expired_reason = null, expired_evidence = null,
         alive_checked_at = now()
   where id = any(coalesce(p_ids, '{}')) and expired_at is not null;
  get diagnostics v_direct = row_count;
  update public.opportunity
     set expired_at = null, expired_reason = null, expired_evidence = null
   where duplicate_of = any(coalesce(p_ids, '{}')) and expired_reason = 'copy_of_expired';
  get diagnostics v_copies = row_count;
  return v_direct + v_copies;
end
$$;

create or replace function public.kairo_offer_checked(p_ids uuid[])
returns integer
language sql volatile security invoker
set search_path = pg_catalog, public
as $$
  with done as (
    update public.opportunity set alive_checked_at = now()
     where id = any(coalesce(p_ids, '{}')) and expired_at is null
    returning 1
  )
  select count(*)::integer from done
$$;

revoke all on function public.kairo_offer_health_head(integer, interval) from public, anon, authenticated;
revoke all on function public.kairo_offer_expire(jsonb) from public, anon, authenticated;
revoke all on function public.kairo_offer_reopen(uuid[]) from public, anon, authenticated;
revoke all on function public.kairo_offer_checked(uuid[]) from public, anon, authenticated;
grant execute on function public.kairo_offer_health_head(integer, interval) to service_role;
grant execute on function public.kairo_offer_expire(jsonb) to service_role;
grant execute on function public.kairo_offer_reopen(uuid[]) to service_role;
grant execute on function public.kairo_offer_checked(uuid[]) to service_role;

notify pgrst, 'reload schema';

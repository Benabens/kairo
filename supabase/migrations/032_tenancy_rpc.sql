-- =============================================================================
-- 032 — Plusieurs comptes, étape A3 : les fonctions lisent et écrivent pour LE
--       compte de la requête (06/10/2026). Contrat : docs/TENANCY.md § 5 et § 6.
--
-- ADDITIVE et compatible avec le code en prod : mêmes noms, mêmes signatures, même
-- JSON. Pour Ben le résultat est identique (ses notes sont dans `opportunity_user`
-- depuis la 031, tenues à jour par le miroir de transition). Ré-exécutable.
-- Retour arrière : supabase/rollback/032_tenancy_rpc_down.sql.
--
--   inbox_counts, inbox_view      la note est celle du compte ; la boîte exclut SES
--                                 candidatures. Corps = celui de la 025, à la source
--                                 de la note près (preuve : inbox-view-sql.test.mts) ;
--   application_save              une candidature canonique par (compte, offre) ;
--   llm_job_enqueue               security definer : pose le compte et le backend
--                                 lui-même, seul moyen d'enfiler pour un compte ;
--   llm_job                       garde : backend claude-cli = propriétaire seulement ;
--   reseau_network_opportunities  « non écartée » se lit dans la note du compte ;
--   catalog_last_scan             date du dernier scan, pour tous les comptes.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Effectifs par espace (badge de la sidebar, chapeau d'Aujourd'hui)
-- ---------------------------------------------------------------------------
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
    group by o.space
  ) s
$$;

revoke all on function public.inbox_counts(timestamptz) from public, anon;
grant execute on function public.inbox_counts(timestamptz) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Vue de l'Inbox (paramètres : voir la 025)
-- ---------------------------------------------------------------------------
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
-- Boîte de l'espace : tout ce qui n'a pas de candidature, avec les valeurs dérivées.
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

-- ---------------------------------------------------------------------------
-- Candidature : une ligne canonique par (compte, offre). Même signature que la 028.
-- ---------------------------------------------------------------------------
create or replace function public.application_save(
  p_row jsonb,
  p_expected_updated_at timestamptz default null
)
returns setof public.application
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_current public.application%rowtype;
  v_uid uuid := public.kairo_uid();
  v_id uuid := (p_row->>'id')::uuid;
  v_opportunity_id uuid := (p_row->>'opportunity_id')::uuid;
begin
  if v_uid is null then
    raise exception 'application_save : session sans compte';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(v_uid::text || ':' || v_opportunity_id::text, 0));

  select * into v_current
  from public.application
  where opportunity_id = v_opportunity_id and user_id = v_uid
  for update;

  if found and v_current.id <> v_id then
    -- La première session reste canonique. Ne jamais la remplacer : activity,
    -- application_event et dossier continuent tous de pointer vers cette ligne.
    return next v_current;
    return;
  end if;

  if found and p_expected_updated_at is not null
     and v_current.updated_at <> p_expected_updated_at then
    raise exception using
      errcode = '40001',
      message = 'Cette candidature a été modifiée dans une autre session. Recharge-la avant de réessayer.';
  end if;

  insert into public.application (
    id, user_id, opportunity_id, status, applied_at, last_contact_at, next_action,
    next_action_date, notes, apply_status, dossier, dossier_previous,
    dossier_hash, approved_at, submitted_at, apply_error, captures,
    current_step, next_due_at
  ) values (
    v_id, v_uid, v_opportunity_id, p_row->>'status', (p_row->>'applied_at')::date,
    (p_row->>'last_contact_at')::date, p_row->>'next_action',
    (p_row->>'next_action_date')::date, p_row->>'notes', p_row->>'apply_status',
    -- Un `null` JSON doit devenir un NULL SQL (dossier abandonné), pas la valeur jsonb 'null'.
    nullif(p_row->'dossier', 'null'::jsonb), nullif(p_row->'dossier_previous', 'null'::jsonb),
    p_row->>'dossier_hash',
    (p_row->>'approved_at')::timestamptz, (p_row->>'submitted_at')::timestamptz,
    p_row->>'apply_error', coalesce(nullif(p_row->'captures', 'null'::jsonb), '[]'::jsonb),
    p_row->>'current_step', (p_row->>'next_due_at')::timestamptz
  )
  -- La clé primaire d'un AUTRE compte ne se met jamais à jour : la condition la laisse
  -- intacte, et l'appelant ne reçoit rien (sa RLS ne la lui montrerait pas non plus).
  on conflict (id) do update set
    status = excluded.status, applied_at = excluded.applied_at,
    last_contact_at = excluded.last_contact_at, next_action = excluded.next_action,
    next_action_date = excluded.next_action_date, notes = excluded.notes,
    apply_status = excluded.apply_status, dossier = excluded.dossier,
    dossier_previous = case when p_row ? 'dossier_previous' then excluded.dossier_previous else application.dossier_previous end,
    dossier_hash = excluded.dossier_hash,
    approved_at = excluded.approved_at, submitted_at = excluded.submitted_at,
    apply_error = excluded.apply_error, captures = excluded.captures,
    current_step = excluded.current_step, next_due_at = excluded.next_due_at
    where application.user_id = v_uid
  returning * into v_current;

  if v_current.id is null then
    raise exception 'application_save : cette candidature appartient à un autre compte';
  end if;
  return next v_current;
end;
$$;

revoke all on function public.application_save(jsonb, timestamptz) from public, anon;
grant execute on function public.application_save(jsonb, timestamptz) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- File LLM : un compte n'écrit jamais `llm_job` lui-même (033). Il enfile ici, et
-- c'est la fonction qui décide pour qui et sur quel backend.
-- ---------------------------------------------------------------------------
create or replace function public.llm_job_enqueue(p_kind text, p_payload jsonb default '{}'::jsonb)
returns public.llm_job
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := public.kairo_uid();
  v_job public.llm_job;
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_backend text;
begin
  if v_uid is null then
    raise exception 'llm_job_enqueue : session sans utilisateur';
  end if;
  v_backend := case when v_uid = public.kairo_owner_id() then 'claude-cli' else 'sdk' end;
  if p_kind not in ('score','rescore','deadlines','requirements','apply_plan') then
    raise exception 'llm_job_enqueue : type de job inconnu %', p_kind;
  end if;
  -- Un autre compte ne demande que la notation de SES offres : `rescore`, qui lit et écrit
  -- pour le compte du job. `score` note le fichier du scan du jour, ingéré ensuite au nom du
  -- propriétaire : lancé pour un autre compte, il réécrirait les notes de Ben avec le profil
  -- de ce compte. Les passes sur tout le catalogue (échéances, exigences) et la préparation
  -- d'une candidature restent aussi au propriétaire tant que les chantiers 2 et 3 n'ont pas
  -- posé quotas et file dédiée.
  if v_uid <> public.kairo_owner_id() and p_kind <> 'rescore' then
    raise exception 'llm_job_enqueue : type de job réservé au propriétaire (%)', p_kind;
  end if;
  -- Estimation affichée dans Réglages : un changement de profil rend obsolètes
  -- toutes les notes DU COMPTE (hors offres écartées par ses règles).
  if p_kind = 'rescore' and not (v_payload ? 'estimated') then
    select v_payload || jsonb_build_object(
      'estimated', (select count(*) from public.opportunity_user ou
                    where ou.user_id = v_uid and ou.score is not null
                      and ou.rule_action is distinct from 'drop'))
      into v_payload;
  end if;
  select * into v_job from public.llm_job
   where user_id = v_uid and kind = p_kind and status in ('queued','waiting','running')
   order by created_at limit 1;
  if found then
    return v_job;
  end if;
  insert into public.llm_job (user_id, kind, payload, backend)
  values (v_uid, p_kind, v_payload, v_backend)
  on conflict (user_id, kind) where status in ('queued','waiting','running') do nothing
  returning * into v_job;
  if v_job.id is null then
    select * into v_job from public.llm_job
     where user_id = v_uid and kind = p_kind and status in ('queued','waiting','running')
     order by created_at limit 1;
  end if;
  return v_job;
end
$$;
revoke all on function public.llm_job_enqueue(text, jsonb) from public, anon;
grant execute on function public.llm_job_enqueue(text, jsonb) to authenticated, service_role;

-- Le backend claude-cli tourne sur le Mac de Ben, avec son abonnement : jamais pour
-- un autre compte, quel que soit le rôle qui écrit la ligne.
create or replace function public.kairo_llm_job_backend_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.backend = 'claude-cli' and new.user_id is distinct from public.kairo_owner_id() then
    raise exception 'llm_job : le backend claude-cli est réservé au propriétaire';
  end if;
  return new;
end $$;

drop trigger if exists llm_job_backend_guard on public.llm_job;
create trigger llm_job_backend_guard before insert or update of backend, user_id on public.llm_job
  for each row execute function public.kairo_llm_job_backend_guard();

-- ---------------------------------------------------------------------------
-- Offres ouvertes (non écartées POUR CE COMPTE, échéance non passée) chez les
-- organisations de son réseau. Même résultat que la 024, à la source de la note près.
-- ---------------------------------------------------------------------------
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
  open_offers as (
    select o.id, o.company
    from public.opportunity o
    left join public.opportunity_user ou
      on ou.opportunity_id = o.id and ou.user_id = auth.uid()
    where (ou.score is null or ou.score > 0)
      and (o.deadline is null or o.deadline >= current_date)
      and btrim(o.company) <> ''
      and exists (select 1 from keys)
  ),
  matched as (
    select c.company, k.organization_id
    from (select distinct company from open_offers) c
    join keys k on k.match_key = reseau.organization_match_key(c.company)
  )
  select o.id, po.person_id, org.id, org.name, po.relation_kind
  from matched m
  join open_offers o
    on o.company = m.company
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

-- ---------------------------------------------------------------------------
-- « Dernier scan » : le journal `scrape_run` (coûts, erreurs, métriques) reste au
-- propriétaire ; tout compte peut connaître la date du dernier scan terminé.
-- ---------------------------------------------------------------------------
create or replace function public.catalog_last_scan()
returns timestamptz
language sql
stable
security definer
set search_path = ''
as $$
  select max(started_at) from public.scrape_run where finished_at is not null
$$;
revoke all on function public.catalog_last_scan() from public, anon;
grant execute on function public.catalog_last_scan() to authenticated, service_role;

notify pgrst, 'reload schema';

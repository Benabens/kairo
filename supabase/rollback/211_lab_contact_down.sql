-- Retour arrière de la 211 (écrire à un labo). Les responsables de labo, leurs publications et les
-- brouillons du compte sont EFFACÉS ; les offres privées et candidatures créées restent (Pipeline).
-- Le type de job `lab_contact` reste admis (inoffensif) ; ses jobs en file sont retirés.
-- Attention : sans la 211, une candidature `lab_request` restante retrouve l'adresse de la page du
-- labo et le nom de l’établissement dans le Courrier (155, 176, 200, 202, 207) — elle se rattacherait alors par le
-- domaine de l'université. La passer en « Ignorée » d'abord si le Courrier tourne.
delete from public.llm_job where kind = 'lab_contact' and status in ('queued', 'waiting');
-- Courrier : `mail_candidates` (155) et `mail_offers_of` (176) tels qu'avant la 211.
drop function if exists public.mail_candidates(uuid);
create or replace function public.mail_candidates(p_user uuid)
returns table (
  application_id uuid, status text, current_step text, company text, title text, url text,
  keys text[], domains text[], last_event_at timestamptz
)
language sql stable
security definer
set search_path = ''
as $$
  with mine as (
    select a.id, a.status, a.current_step, a.updated_at, o.company, o.title, o.url,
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
  select m.id, m.status, m.current_step, m.company, m.title, m.url, m.keys,
         array(
           select distinct mm.sender_domain
           from public.mail_message mm
           join public.application a2 on a2.id = mm.application_id
           join public.opportunity o2 on o2.id = a2.opportunity_id
           where mm.user_id = p_user and mm.fate = 'applied' and mm.decided_by = 'person'
             and reseau.organization_match_key(o2.company) = any (m.keys)
           order by 1
         ),
         (select max(e.occurred_at) from public.application_event e
           where e.application_id = m.id and e.occurred_at <= now())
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
  order by h.by_link desc, o.scraped_at desc, o.id
  limit 500
$$;
revoke all on function public.mail_offers_of(uuid, text, text[]) from public, anon, authenticated;
grant execute on function public.mail_offers_of(uuid, text, text[]) to service_role;
-- Courrier par le nom : `mail_found_settle` (207), `mail_same_candidature` (202) et
-- `mail_firm_offers` (200) tels qu'avant la 211.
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
        or (a.status <> 'ignored'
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
  where public.mail_offer_visible(p_user, o.id)
  order by h.by_link desc, o.scraped_at desc, o.id
  limit 500
$$;
revoke all on function public.mail_firm_offers(uuid, text, text[], text[]) from public, anon, authenticated;
grant execute on function public.mail_firm_offers(uuid, text, text[], text[]) to service_role;
drop function if exists public.lab_request_draft(uuid, text[]);
drop function if exists public.lab_request_papers(uuid);
drop function if exists public.lab_open_job(uuid);
drop table if exists public.lab_draft;
drop table if exists public.lab_paper;
drop trigger if exists lab_contact_guard on public.lab_contact;
drop table if exists public.lab_contact;
drop function if exists public.lab_contact_guard();
delete from public.rate_limit_rule where scope in ('lab_papers', 'lab_draft');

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

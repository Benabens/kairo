-- 205 — MCP Courrier : rouvrir un message écarté pour l'annulation commune, et tenir une annonce
-- déjà suivie hors de l'Inbox même si la candidature porte sur sa copie directe/agrégateur.

create or replace function public.kairo_paywall_guard(p_action text)
returns void
language plpgsql stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null and not public.kairo_has_access() then
    raise exception using errcode = '42501', message = 'Abonnement Kairo requis : abonne-toi pour continuer.';
  end if;
end $$;

revoke all on function public.kairo_paywall_guard(text) from public, anon, authenticated;

create or replace function public.mail_reopen(p_id uuid)
returns public.mail_message
language plpgsql
security definer
set search_path = ''
as $$
declare v_msg public.mail_message;
begin
  perform public.kairo_paywall_guard('mail_reopen');
  update public.mail_message m set fate = 'pending', updated_at = now()
   where m.id = p_id and m.user_id = (select auth.uid()) and m.fate = 'dismissed'
  returning * into v_msg;
  if v_msg.id is null then
    raise exception using errcode = '42501', message = 'Message introuvable, ou plus écarté.';
  end if;
  return v_msg;
end $$;

revoke all on function public.mail_reopen(uuid) from public, anon, service_role;
grant execute on function public.mail_reopen(uuid) to authenticated;

create or replace function public.kairo_same_posting(p_left uuid, p_right uuid)
returns boolean
language sql stable security invoker
set search_path = pg_catalog, public
as $$
  select coalesce(l.duplicate_of, l.id) = coalesce(r.duplicate_of, r.id)
  from public.opportunity l, public.opportunity r
  where l.id = p_left and r.id = p_right
$$;

revoke all on function public.kairo_same_posting(uuid, uuid) from public, anon;
grant execute on function public.kairo_same_posting(uuid, uuid) to authenticated, service_role;

-- Définitions complètes basées sur origin/main (199 + wrappers publics de 203).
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

-- 190 (vitesse) : ses tris en mémoire — `create or replace` remet la configuration à zéro.
alter function public.inbox_view(text, date, timestamptz, text, text, text[], text[], text[], text, boolean, uuid[], text[], integer, integer)
  set work_mem = '16MB';


-- -----------------------------------------------------------------------------
-- 7. La même file pour le MCP (`inbox`, `meilleures_offres`) : tous espaces, filtres, et une
--    pagination par CURSEUR stable — la clé de tri de la dernière ligne rendue (note, note
--    provisoire, date de collecte, identifiant : l'ordre de `compareByScore`, constants.ts).
--    Une offre classée ou ajoutée entre deux pages ne fait ni sauter ni répéter une ligne.
--    Même boîte que l'Inbox : vivante, sans candidature du compte ; `p_include_applied` à
--    false écarte aussi les firmes où une candidature est partie (choix de l'appelant —
--    l'Inbox, elle, ne masque jamais).
-- -----------------------------------------------------------------------------
create or replace function public.inbox_queue(
  p_today           date,
  p_limit           integer default 20,
  p_cursor          text    default null,
  p_space           text    default null,
  p_kind            text    default null,
  p_company         text    default null,
  p_score_min       integer default 1,
  p_include_applied boolean default true,
  p_locations       text[]  default null
)
returns jsonb
language sql stable security invoker
set search_path = pg_catalog, public, reseau, extensions
as $$
with
cur as (
  select nullif(split_part(p_cursor, '|', 1), '')::int as score,
         nullif(split_part(p_cursor, '|', 2), '')::boolean as prov,
         nullif(split_part(p_cursor, '|', 3), '')::timestamptz as scraped,
         nullif(split_part(p_cursor, '|', 4), '')::uuid as id
  where p_cursor is not null and p_cursor ~ '^-?[0-9]+\|(true|false)\|[^|]+\|[0-9a-f-]{36}$'
),
grp as materialized (
  select g.match_key, g.group_key from public.kairo_company_groups() g
  where p_company is not null or not p_include_applied
),
wanted as (
  select coalesce((select g.group_key from grp g where g.match_key = k.key), k.key) as gk
  from (select reseau.organization_match_key(coalesce(p_company, '')) as key) k
  where p_company is not null and k.key <> ''
),
-- Les firmes où une candidature du compte est partie (seulement si on les écarte).
applied_firms as materialized (
  select distinct coalesce(g.group_key, k.key) as gk
  from public.application a
  join public.opportunity o on o.id = a.opportunity_id
  cross join lateral (select reseau.organization_match_key(coalesce(o.company, '')) as key) k
  left join grp g on g.match_key = k.key
  where not p_include_applied
    and a.user_id = (select public.kairo_uid())
    and (coalesce(nullif(a.current_step, ''), a.status) not in ('wishlist', 'saved', 'ignored')
         or a.apply_status = 'submitted' or a.applied_at is not null or a.submitted_at is not null)
    and k.key <> ''
),
-- Les offres suivies par le compte : une anti-jointure par hachage (le plan générique d'une
-- fonction SQL la ferait sinon en boucle, offre par offre).
mine as materialized (
  select distinct coalesce(o.duplicate_of, o.id) as opportunity_id
  from public.application a
  join public.opportunity o on o.id = a.opportunity_id
  where a.user_id = (select public.kairo_uid())
),
-- La boîte : vivante, notée, sans candidature du compte, aux filtres simples.
base as materialized (
  select o.id, o.company, ou.score, o.scraped_at,
         (ou.score_reason is not null and starts_with(ou.score_reason, '[heuristique]')) as prov
  from public.opportunity o
  join public.opportunity_user ou
    on ou.opportunity_id = o.id and ou.user_id = (select public.kairo_uid())
  left join mine m on m.opportunity_id = coalesce(o.duplicate_of, o.id)
  where m.opportunity_id is null
    and o.expired_at is null
    and ou.score is not null and ou.score >= coalesce(p_score_min, 1)
    and (p_space is null or o.space = p_space)
    and (p_kind is null or o.kind = p_kind)
    and (p_locations is null or o.location ilike any (p_locations))
),
-- La firme de chaque NOM d'entreprise de la boîte, calculée une fois par nom (et seulement si
-- un filtre la demande) : la clé normalisée, puis son groupe d'alias explicites.
firms as materialized (
  select d.company, coalesce(g.group_key, d.key) as gk
  from (select n.company, reseau.organization_match_key(coalesce(n.company, '')) as key
        from (select distinct b.company from base b where p_company is not null or not p_include_applied) n) d
  left join grp g on g.match_key = d.key
),
box as (
  select b.*
  from base b
  left join firms f on f.company = b.company
  where case when p_company is null then true
             else b.company ilike '%' || replace(replace(replace(p_company, '\', '\\'), '%', '\%'), '_', '\_') || '%'
                  or f.gk in (select w.gk from wanted w)
        end
    and case when p_include_applied then true
             else f.gk is null or f.gk = '' or f.gk not in (select af.gk from applied_firms af)
        end
),
page as (
  select b.*
  from box b
  left join cur c on true
  where c.id is null
     or b.score < c.score
     or (b.score = c.score and (b.prov and not c.prov
         or (b.prov = c.prov and (b.scraped_at < c.scraped
             or (b.scraped_at = c.scraped and b.id > c.id)))))
  order by b.score desc, b.prov, b.scraped_at desc, b.id
  limit greatest(1, least(coalesce(p_limit, 20), 200)) + 1
),
numbered as (
  select p.*, row_number() over (order by p.score desc, p.prov, p.scraped_at desc, p.id) as rn
  from page p
),
shown as (select * from numbered where rn <= greatest(1, least(coalesce(p_limit, 20), 200))),
-- Matérialisé : calculé UNE fois pour la page (sinon une fois par ligne rendue).
standing as materialized (select public.inbox_standing(array(select id from shown), p_today) as s)
select jsonb_build_object(
  'rows', coalesce((
    select jsonb_agg(jsonb_build_object(
             'id', o.id, 'space', o.space, 'kind', o.kind, 'title', o.title, 'company', o.company,
             'location', o.location, 'remote', o.remote, 'url', o.url,
             'salary_min', o.salary_min, 'salary_max', o.salary_max, 'currency', o.currency,
             'source', o.source, 'posted_at', o.posted_at, 'deadline', o.deadline,
             'starts_at', o.starts_at, 'ends_at', o.ends_at,
             'score', ou.score, 'score_reason', ou.score_reason, 'scraped_at', o.scraped_at,
             'expired_at', o.expired_at,
             'standing', (select st.s -> o.id::text from standing st)
           ) order by sh.rn)
    from shown sh
    join public.opportunity o on o.id = sh.id
    join public.opportunity_user ou on ou.opportunity_id = o.id and ou.user_id = (select public.kairo_uid())), '[]'::jsonb),
  'next_cursor', (
    select sh.score || '|' || sh.prov || '|' || sh.scraped_at::text || '|' || sh.id
    from shown sh
    where exists (select 1 from numbered n where n.rn > (select max(rn) from shown))
    order by sh.rn desc limit 1)
)
$$;

revoke all on function public.inbox_queue(date, integer, text, text, text, text, integer, boolean, text[]) from public, anon;
grant execute on function public.inbox_queue(date, integer, text, text, text, text, integer, boolean, text[]) to authenticated, service_role;
alter function public.inbox_queue(date, integer, text, text, text, text, integer, boolean, text[]) set work_mem = '16MB';

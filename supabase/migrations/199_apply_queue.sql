-- =============================================================================
-- 199 — L'Inbox devient la file « prochaines offres à candidater » (décisions de Ben du
--       04/11/2026, docs/inbox-file/RAPPORT.md, docs/REGLES.md § Inbox, file à candidater).
--
-- L'Inbox montre TOUTES les offres vivantes, triées par note ; elle ne masque jamais une offre
-- parce que la personne a déjà postulé dans la firme : elle la MARQUE. Seule sortie : une
-- candidature à CETTE offre (règle de la 025, inchangée). Sur chaque offre :
--
--   already_applied_company   combien de candidatures parties dans la même firme, la dernière
--                             date et la dernière étape ;
--   reapply_flag              « interdit » | « limite atteinte N/N » | « attendre jusqu'au … »,
--                             TOUJOURS avec la phrase source et son adresse ; sans règle
--                             sourcée et vérifiée : rien (l'offre est candidatable) ;
--   apply                     l'adresse directe du formulaire (l'offre si elle n'est pas
--                             d'un agrégateur, sinon sa copie directe connue au catalogue —
--                             `duplicate_of`, dans un sens ou dans l'autre), la plateforme,
--                             et « compte requis » (un badge, jamais un filtre).
--
-- Une firme = nom normalisé (`reseau.organization_match_key`) + alias EXPLICITES : ceux du
-- catalogue (`company_alias`, nouveau, tenu par `scraper/apply_policy.py aliases` d'après
-- `top_firms.yaml` et `apply_policies.yaml`) et ceux du Réseau du compte (024) — jamais une
-- ressemblance. `company_alias_groups` (150) rend désormais les deux, réunis : l'historique par
-- entreprise de l'app et du MCP en profite sans seconde règle.
--
--   company_alias            le catalogue des noms d'une même firme (lecture pour tous) ;
--   company_apply_policy     les règles de candidature d'une firme, une phrase source chacune
--                            (lecture pour tous, écriture par le service seul) ;
--   kairo_company_groups()   les noms réunis pour le compte (catalogue ∪ son Réseau) ;
--   kairo_add_wait / kairo_post_key / kairo_url_host / kairo_is_aggregator /
--   kairo_offer_platform / kairo_account_required
--                            les miroirs SQL de `lib/company-history.ts` (`addWait`,
--                            `postKey`) et de `lib/ats.ts` (`aggregatorOf`, `platformOfOffer`,
--                            `accountRequired`) — prouvés par les mêmes jeux d'essai ;
--   inbox_standing(ids, jour)   le calcul par offre, référence `app/src/lib/apply-standing.ts`
--                            (test différentiel `apply-standing-sql.test.mts`) ;
--   inbox_view               rend aussi `standing` pour les lignes de sa fenêtre (corps de
--                            la 192, rien d'autre ne change) ;
--   inbox_queue              la même file pour le MCP (`inbox`, `meilleures_offres`) :
--                            tous espaces, filtres, pagination par CURSEUR stable ;
--   company_apply_policy_put / company_apply_policy_sync_postings
--                            l'écriture des règles (service seul).
--
-- AUCUN effet sur la note ni le classement. Paywall : les deux tables portent le verrou
-- RESTRICTIVE `paywall` (140) ; les fonctions sont `security invoker` (RLS du compte).
-- ADDITIVE : deux tables, des fonctions ; `inbox_view` et `company_alias_groups` gardent leur
-- signature et leur forme (une clé de plus pour la première). Rejouable.
-- Sans elle, l'app tourne : l'Inbox n'affiche ni marque de la file ni drapeau, l'outil MCP
-- `inbox` répond « pas encore disponible ». À appliquer AVANT le déploiement de l'app et du
-- MCP, puis amorcer (docs/inbox-file/RAPPORT.md § Mise en prod).
-- Retour arrière : supabase/rollback/199_apply_queue_down.sql.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Le catalogue des noms d'une même firme : alias EXPLICITES, jamais une ressemblance.
-- -----------------------------------------------------------------------------
create table if not exists public.company_alias (
  match_key  text primary key,
  alias      text not null
             constraint company_alias_alias_check check (btrim(alias) <> '' and char_length(alias) <= 200),
  firm_key   text not null,
  firm_name  text not null
             constraint company_alias_firm_check check (btrim(firm_name) <> '' and char_length(firm_name) <= 200),
  -- D'où vient le nom : le catalogue des firmes (`top_firms.yaml`) ou une décision écrite
  -- (`apply_policies.yaml` › groups : Citadel et Citadel Securities, ByteDance et TikTok).
  source     text not null default 'top_firms'
             constraint company_alias_source_check check (source in ('top_firms', 'decision')),
  updated_at timestamptz not null default now()
);

comment on table public.company_alias is
  'Noms EXPLICITES d''une même firme (catalogue partagé) : top_firms.yaml + décisions écrites (apply_policies.yaml). Lu par l''historique par entreprise et la file à candidater.';

create or replace function public.company_alias_normalize() returns trigger
language plpgsql
set search_path = pg_catalog, public, reseau, extensions
as $$
begin
  new.alias := btrim(regexp_replace(new.alias, '\s+', ' ', 'g'));
  new.firm_name := btrim(regexp_replace(new.firm_name, '\s+', ' ', 'g'));
  new.match_key := reseau.organization_match_key(new.alias);
  new.firm_key := reseau.organization_match_key(new.firm_name);
  if new.match_key = '' or new.firm_key = '' then
    raise exception 'company_alias_alias_check : nom vide après normalisation' using errcode = '23514';
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists company_alias_normalize on public.company_alias;
create trigger company_alias_normalize before insert or update on public.company_alias
  for each row execute function public.company_alias_normalize();

create index if not exists company_alias_firm_idx on public.company_alias (firm_key);

alter table public.company_alias enable row level security;
drop policy if exists company_alias_read on public.company_alias;
create policy company_alias_read on public.company_alias for select to authenticated using (true);
drop policy if exists paywall on public.company_alias;
create policy paywall on public.company_alias as restrictive for all to authenticated
  using ((select public.kairo_has_access())) with check ((select public.kairo_has_access()));

revoke all on public.company_alias from public, anon, authenticated;
grant select on public.company_alias to authenticated;
grant all on public.company_alias to service_role;

-- -----------------------------------------------------------------------------
-- 2. Les noms réunis pour le compte : le catalogue et SON Réseau, réunis par composantes
--    (un nom du Réseau relié à un nom du catalogue tire toute la firme). `group_key` = la plus
--    petite clé du groupe. Une clé seule n'a pas de ligne : elle est son propre groupe.
-- -----------------------------------------------------------------------------
create or replace function public.kairo_company_groups()
returns table (match_key text, group_key text)
language sql stable security invoker
set search_path = pg_catalog, public, reseau
as $$
  with recursive
  edge as (
    select a.match_key as k, '#f:' || a.firm_key as n from public.company_alias a
    union
    select a.firm_key, '#f:' || a.firm_key from public.company_alias a
    union
    select x.match_key, '#o:' || x.organization_id::text
    from reseau.organization_alias x
    where x.owner_id = (select public.kairo_uid())
  ),
  link as (select k as a, n as b from edge union select n, k from edge),
  reach (node, root) as (
    select l.a, l.a from link l
    union
    select l.b, r.root from reach r join link l on l.a = r.node
  ),
  comp as (
    select node, min(root) filter (where root not like '#%') as group_key
    from reach
    where node not like '#%'
    group by node
  )
  select c.node, c.group_key
  from comp c
  where c.group_key is not null
    and exists (select 1 from comp d where d.group_key = c.group_key and d.node <> c.node)
$$;

-- `company_alias_groups` (150) : mêmes colonnes, groupes réunis (catalogue ∪ Réseau du compte).
-- `organization_id` : une organisation du Réseau du groupe s'il y en a une, sinon null.
create or replace function public.company_alias_groups()
returns table (organization_id uuid, keys text[])
language sql stable security invoker
set search_path = pg_catalog, public, reseau
as $$
  select (select min(x.organization_id::text)::uuid
            from reseau.organization_alias x
           where x.owner_id = (select public.kairo_uid())
             and x.match_key = any (array_agg(g.match_key))) as organization_id,
         array_agg(distinct g.match_key order by g.match_key) as keys
  from public.kairo_company_groups() g
  group by g.group_key
  having count(distinct g.match_key) > 1
$$;

-- -----------------------------------------------------------------------------
-- 3. Les règles de candidature d'une firme : une phrase source chacune, vérifiée.
-- -----------------------------------------------------------------------------
create table if not exists public.company_apply_policy (
  id           uuid primary key default gen_random_uuid(),
  firm_key     text not null,
  firm_name    text not null
               constraint company_apply_policy_firm_check check (btrim(firm_name) <> '' and char_length(firm_name) <= 200),
  -- limit             : `max_applications` au plus, comptées sur `period` ;
  -- after_application : `cooldown` après l'envoi d'une candidature ;
  -- after_rejection   : `cooldown` après un refus, ou jusqu'à `reapply_on` (la saison suivante,
  --                     la date la plus tôt que la phrase permet), ou, sans l'un ni l'autre,
  --                     « pas cette saison » (12 mois après le refus, convention écrite) ;
  -- after_test        : `cooldown` après un test en ligne passé ou un entretien.
  rule         text not null
               constraint company_apply_policy_rule_check
               check (rule in ('limit', 'after_application', 'after_rejection', 'after_test')),
  max_applications int
               constraint company_apply_policy_max_check check (max_applications between 1 and 10),
  -- Fenêtre de comptage d'un plafond : durée ISO, ou `cycle` (« per recruitment cycle /
  -- season » sans date : 12 mois glissants) ; null : toutes les candidatures.
  period       text
               constraint company_apply_policy_period_check
               check (period is null or period = 'cycle' or period ~ '^P[1-9][0-9]{0,2}[DWMY]$'),
  cooldown     text
               constraint company_apply_policy_cooldown_check
               check (cooldown is null or cooldown ~ '^P[1-9][0-9]{0,2}[DWMY]$'),
  reapply_on   date,
  -- firm   : toute la firme ;
  -- post   : le même poste (même intitulé comparable, l'année en moins : `kairo_post_key`) ;
  -- family : les annonces de la firme qui portent la MÊME phrase (Optiver : rôles quant,
  --          tech, FPGA — chaque famille a sa phrase).
  scope        text not null default 'firm'
               constraint company_apply_policy_scope_check check (scope in ('firm', 'post', 'family')),
  source_quote text not null
               constraint company_apply_policy_quote_check check (char_length(btrim(source_quote)) between 6 and 400),
  source_url   text not null
               constraint company_apply_policy_url_check check (source_url ~ '^https://[^/@\s]+\.[^/@\s]+(/|$)' and char_length(source_url) <= 2048),
  -- posting : lue dans une annonce du catalogue (111, 151, ou le job de lecture) ;
  -- careers : lue sur une page carrières / FAQ de la firme (registre ou job de lecture).
  source_kind  text not null
               constraint company_apply_policy_kind_check check (source_kind in ('posting', 'careers')),
  opportunity_id uuid references public.opportunity (id) on delete cascade,
  -- Vrai seulement quand le code a retrouvé la phrase mot pour mot dans la page lue.
  verified     boolean not null default false,
  verified_at  timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint company_apply_policy_shape_check check (
    case rule
      when 'limit' then max_applications is not null and cooldown is null and reapply_on is null
      when 'after_rejection' then max_applications is null and period is null
                                  and not (cooldown is not null and reapply_on is not null)
      else max_applications is null and period is null and reapply_on is null and cooldown is not null
    end
    and (not verified or verified_at is not null)
  ),
  constraint company_apply_policy_one_per_quote unique (firm_key, rule, source_quote)
);

comment on table public.company_apply_policy is
  'Règles de candidature d''une firme (plafond, délais), UNE phrase source vérifiée chacune. Catalogue partagé, écrit par le service seul (scraper/apply_policy.py). AUCUN effet sur la note.';

create or replace function public.company_apply_policy_normalize() returns trigger
language plpgsql
set search_path = pg_catalog, public, reseau, extensions
as $$
declare
  v_key text;
begin
  new.firm_name := btrim(regexp_replace(new.firm_name, '\s+', ' ', 'g'));
  new.source_quote := btrim(new.source_quote);
  v_key := reseau.organization_match_key(new.firm_name);
  -- La firme d'un nom connu du catalogue (« IMC Trading » → IMC) ; sinon le nom lui-même.
  new.firm_key := coalesce((select a.firm_key from public.company_alias a where a.match_key = v_key), v_key);
  if new.firm_key = '' then
    raise exception 'company_apply_policy_firm_check : nom de firme vide' using errcode = '23514';
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists company_apply_policy_normalize on public.company_apply_policy;
create trigger company_apply_policy_normalize before insert or update on public.company_apply_policy
  for each row execute function public.company_apply_policy_normalize();

create index if not exists company_apply_policy_firm_idx on public.company_apply_policy (firm_key) where verified;

alter table public.company_apply_policy enable row level security;
drop policy if exists company_apply_policy_read on public.company_apply_policy;
create policy company_apply_policy_read on public.company_apply_policy for select to authenticated using (verified);
drop policy if exists paywall on public.company_apply_policy;
create policy paywall on public.company_apply_policy as restrictive for all to authenticated
  using ((select public.kairo_has_access())) with check ((select public.kairo_has_access()));

revoke all on public.company_apply_policy from public, anon, authenticated;
grant select on public.company_apply_policy to authenticated;
grant all on public.company_apply_policy to service_role;

-- Écriture des règles (service seul) : une ligne par (firme, règle, phrase), mise à jour sur place.
create or replace function public.company_apply_policy_put(p_rows jsonb)
returns integer
language plpgsql volatile security invoker
set search_path = pg_catalog, public, reseau, extensions
as $$
declare
  v_n integer;
begin
  -- Une même phrase lue sous deux noms de la même firme (« IMC Trading », « IMC Financial
  -- Markets ») est UNE règle : une seule ligne par clé dans le lot (sinon « ON CONFLICT … cannot
  -- affect row a second time »), la vérifiée d'abord.
  insert into public.company_apply_policy as p
    (firm_key, firm_name, rule, max_applications, period, cooldown, reapply_on, scope,
     source_quote, source_url, source_kind, opportunity_id, verified, verified_at)
  select distinct on (f.key, r.rule, btrim(r.source_quote))
         '', r.firm_name, r.rule, r.max_applications, r.period, r.cooldown, r.reapply_on,
         coalesce(r.scope, 'firm'), r.source_quote, r.source_url, r.source_kind, r.opportunity_id,
         coalesce(r.verified, false), case when coalesce(r.verified, false) then coalesce(r.verified_at, now()) end
  from jsonb_to_recordset(coalesce(p_rows, '[]'::jsonb)) as r(
    firm_name text, rule text, max_applications int, period text, cooldown text, reapply_on date,
    scope text, source_quote text, source_url text, source_kind text, opportunity_id uuid,
    verified boolean, verified_at timestamptz)
  cross join lateral (
    select coalesce((select a.firm_key from public.company_alias a
                      where a.match_key = reseau.organization_match_key(r.firm_name)),
                    reseau.organization_match_key(r.firm_name)) as key) f
  order by f.key, r.rule, btrim(r.source_quote), coalesce(r.verified, false) desc, r.source_url
  on conflict (firm_key, rule, source_quote) do update
     set firm_name = excluded.firm_name, max_applications = excluded.max_applications,
         period = excluded.period, cooldown = excluded.cooldown, reapply_on = excluded.reapply_on,
         scope = excluded.scope, source_url = excluded.source_url, source_kind = excluded.source_kind,
         opportunity_id = excluded.opportunity_id, verified = excluded.verified,
         verified_at = excluded.verified_at;
  get diagnostics v_n = row_count;
  return v_n;
end $$;

-- Les règles lues dans les annonces : l'ensemble est REMPLACÉ (une phrase qui a quitté toutes
-- les annonces vivantes tombe). Les règles des pages carrières ne sont jamais touchées ici.
create or replace function public.company_apply_policy_sync_postings(p_rows jsonb)
returns jsonb
language plpgsql volatile security invoker
set search_path = pg_catalog, public, reseau
as $$
declare
  v_put integer;
  v_gone integer;
begin
  v_put := public.company_apply_policy_put(p_rows);
  delete from public.company_apply_policy p
   where p.source_kind = 'posting'
     and not exists (
       select 1 from jsonb_to_recordset(coalesce(p_rows, '[]'::jsonb)) as r(firm_name text, rule text, source_quote text)
       where r.rule = p.rule and btrim(r.source_quote) = p.source_quote
         and coalesce((select a.firm_key from public.company_alias a
                        where a.match_key = reseau.organization_match_key(r.firm_name)),
                      reseau.organization_match_key(r.firm_name)) = p.firm_key);
  get diagnostics v_gone = row_count;
  return jsonb_build_object('written', v_put, 'removed', v_gone);
end $$;

revoke all on function public.company_apply_policy_put(jsonb) from public, anon, authenticated;
revoke all on function public.company_apply_policy_sync_postings(jsonb) from public, anon, authenticated;
grant execute on function public.company_apply_policy_put(jsonb) to service_role;
grant execute on function public.company_apply_policy_sync_postings(jsonb) to service_role;

-- -----------------------------------------------------------------------------
-- 4. Miroirs SQL des règles pures de l'app (mêmes jeux d'essai des deux côtés).
-- -----------------------------------------------------------------------------

-- Une durée ISO (P90D, P4W, P8M, P1Y) en intervalle : jours et semaines exacts, mois et années
-- calendaires. null : mal formée.
create or replace function public.kairo_wait_interval(p_wait text)
returns interval
language sql immutable
set search_path = pg_catalog
as $$
  select case
    when p_wait is null or p_wait !~ '^P[0-9]{1,3}[DWMY]$' then null
    else case right(p_wait, 1)
      when 'D' then make_interval(days => substring(p_wait from 2 for length(p_wait) - 2)::int)
      when 'W' then make_interval(days => 7 * substring(p_wait from 2 for length(p_wait) - 2)::int)
      when 'M' then make_interval(months => substring(p_wait from 2 for length(p_wait) - 2)::int)
      else make_interval(years => substring(p_wait from 2 for length(p_wait) - 2)::int)
    end
  end
$$;

-- `addWait` (company-history.ts) : le jour où le délai est écoulé (fin de mois tenue : 31/01 + 1 mois = 28/02).
create or replace function public.kairo_add_wait(p_from date, p_wait text)
returns date
language sql immutable
set search_path = pg_catalog, public
as $$
  select (p_from + public.kairo_wait_interval(p_wait))::date
$$;

-- Le début d'une fenêtre de comptage qui finit aujourd'hui : `cycle` = 12 mois (convention
-- écrite : une saison dont la phrase ne donne pas les dates) ; null : pas de fenêtre.
create or replace function public.kairo_window_start(p_today date, p_period text)
returns date
language sql immutable
set search_path = pg_catalog, public
as $$
  select case when p_period is null then null
              when p_period = 'cycle' then (p_today - interval '12 months')::date
              else (p_today - public.kairo_wait_interval(p_period))::date end
$$;

-- `postKey` (company-history.ts) : l'intitulé comparable — sans casse, accents, ponctuation ni
-- mention de genre, l'année en moins. Égalité seulement, jamais ressemblance.
create or replace function public.kairo_post_key(p_title text)
returns text
language sql stable
set search_path = pg_catalog, public, reseau, extensions
as $$
  select coalesce(array_to_string(array(
    select w
    from unnest(string_to_array(reseau.organization_match_key(
           regexp_replace(coalesce(p_title, ''), '\(?\m(?:[hfmwdxn](?:/[hfmwdxn]){1,2}|all genders?)\M\)?', ' ', 'gi')), ' ')) with ordinality as t(w, i)
    where w <> '' and w !~ '^(19|20)[0-9]{2}$'
    order by i), ' '), '')
$$;

-- L'hôte d'une adresse (minuscules, sans point final) ; null : pas une adresse http(s). Comme le
-- navigateur : « \ » finit l'hôte comme « / », les identifiants vont jusqu'au DERNIER « @ ».
create or replace function public.kairo_url_host(p_url text)
returns text
language sql immutable
set search_path = pg_catalog
as $$
  select nullif(rtrim(lower(substring(btrim(coalesce(p_url, '')) from '^[Hh][Tt][Tt][Pp][Ss]?://(?:[^/\\?#]*@)?([^/\\:?#@]+)')), '.'), '')
$$;

-- `aggregatorOf` (ats.ts) : LinkedIn, Indeed — le copilote n'y lit ni n'y remplit rien.
create or replace function public.kairo_is_aggregator(p_url text)
returns boolean
language sql immutable
set search_path = pg_catalog, public
as $$
  select coalesce(public.kairo_url_host(p_url) ~ '(^|\.)(linkedin\.com|licdn\.com|lnkd\.in)$'
               or public.kairo_url_host(p_url) ~ '(^|\.)indeed\.[a-z]{2,4}(\.[a-z]{2})?$', false)
$$;

-- `officialTarget` (official-form.ts) : https, sans identifiants ni port, un vrai nom d'hôte, pas un agrégateur.
create or replace function public.kairo_is_official_url(p_url text)
returns boolean
language sql immutable
set search_path = pg_catalog, public
as $$
  select coalesce(
    btrim(p_url) ~* '^https://[^/\\?#@:]*\.[^/\\?#@:]*(:[0-9]*)?([/\\?#]|$)'
    and char_length(btrim(p_url)) <= 2048
    and not public.kairo_is_aggregator(p_url), false)
$$;

-- `platformOfOffer` (ats.ts) : la plateforme que dit la source (`ats:<plateforme>:<board>`),
-- sinon la signature de l'adresse. null : inconnue (site de l'employeur, agrégateur).
create or replace function public.kairo_offer_platform(p_source text, p_url text)
returns text
language sql immutable
set search_path = pg_catalog, public
as $$
  select coalesce(
    case when split_part(coalesce(p_source, ''), ':', 1) = 'ats'
               and split_part(p_source, ':', 3) <> ''
               and split_part(p_source, ':', 2) = any (array[
                 'greenhouse', 'lever', 'ashby', 'workday', 'smartrecruiters', 'eightfold', 'icims',
                 'oracle', 'successfactors', 'teamtailor', 'workable', 'personio', 'taleo'])
         then split_part(p_source, ':', 2) end,
    (select case
       when h is null then null
       when h ~ '(^|\.)greenhouse\.io$' then 'greenhouse'
       when h ~ '(^|\.)lever\.co$' then 'lever'
       when h ~ '(^|\.)ashbyhq\.com$' then 'ashby'
       when h ~ '(^|\.)(myworkdayjobs|myworkdaysite)\.com$' then 'workday'
       when h ~ '(^|\.)smartrecruiters\.com$' then 'smartrecruiters'
       when h ~ '(^|\.)eightfold\.ai$' then 'eightfold'
       when h ~ '(^|\.)icims\.com$' then 'icims'
       when h ~ '(^|\.)oraclecloud\.com$' and coalesce(p, '') ~* '/hcmUI/CandidateExperience/' then 'oracle'
       when h ~ '(^|\.)(successfactors\.(com|eu)|sapsf\.(com|eu))$' then 'successfactors'
       when h ~ '(^|\.)teamtailor\.com$' then 'teamtailor'
       when h ~ '(^|\.)workable\.com$' then 'workable'
       when h ~ '\.jobs\.personio\.(de|com)$' then 'personio'
       when h ~ '(^|\.)taleo\.net$' then 'taleo'
     end
     from (select nullif(lower(substring(btrim(coalesce(p_url, '')) from '^[Hh][Tt][Tt][Pp][Ss]?://(?:[^/\\?#]*@)?([^/\\:?#@]+)')), '') as h,
                  substring(btrim(coalesce(p_url, '')) from '^[^:/?#]+://[^/\\?#]*([/\\][^?#]*)') as p) x))
$$;

-- `accountRequired` (ats.ts) : la plateforme demande un compte candidat avant le formulaire.
create or replace function public.kairo_account_required(p_platform text)
returns boolean
language sql immutable
set search_path = pg_catalog
as $$
  select coalesce(p_platform = any (array['workday', 'oracle', 'eightfold', 'icims', 'taleo']), false)
$$;

-- -----------------------------------------------------------------------------
-- 5. Le calcul par offre : déjà candidaté dans la firme, drapeau sourcé, adresse directe.
--    Référence pure : app/src/lib/apply-standing.ts (test différentiel). Sous la RLS du
--    compte : ses candidatures, son Réseau, ses délais notés (150).
-- -----------------------------------------------------------------------------
create or replace function public.inbox_standing(p_ids uuid[], p_today date)
returns jsonb
language sql stable security invoker
set search_path = pg_catalog, public, reseau, extensions
as $$
with
grp as materialized (select g.match_key, g.group_key from public.kairo_company_groups() g),
-- L'offre regardée : sa firme, son poste comparable, les phrases que porte son annonce.
offer as materialized (
  select o.id, o.company, o.url, o.source, o.duplicate_of, o.apply_limit_quote, o.reapply_quote,
         coalesce(g.group_key, k.key) as gk,
         public.kairo_post_key(o.title) as pk
  from public.opportunity o
  cross join lateral (select reseau.organization_match_key(coalesce(o.company, '')) as key) k
  left join grp g on g.match_key = k.key
  where o.id = any (p_ids)
),
-- Les candidatures du compte, telles que l'historique les lit (même règle que le serveur du
-- copilote : l'étape enregistrée, sinon celle que dit la colonne du Pipeline).
ev as materialized (
  select e.application_id,
         min(e.occurred_at) filter (where e.step = 'sent')::date as sent_ev,
         max(e.occurred_at) filter (where e.step = 'rejected')::date as rejected_ev,
         max(e.occurred_at) filter (where e.step in ('oa_done', 'phone_screen', 'tech_interview', 'final_round'))::date as test_ev,
         bool_or(e.step = 'oa') as had_oa,
         max(e.occurred_at)::date as last_ev
  from public.application_event e
  where e.user_id = (select public.kairo_uid())
  group by e.application_id
),
app as materialized (
  select a.id, a.opportunity_id, a.applied_at, a.last_contact_at,
         s.step,
         coalesce(g.group_key, k.key) as gk,
         public.kairo_post_key(o.title) as pk,
         o.title, o.apply_limit_quote, o.reapply_quote,
         (s.step = any (array['sent', 'followed_up', 'replied', 'oa', 'oa_done', 'phone_screen', 'tech_interview',
                              'final_round', 'offer', 'rejected', 'ghosted'])
          or a.apply_status = 'submitted' or a.applied_at is not null or a.submitted_at is not null) as sent,
         least(a.applied_at, a.submitted_at::date, ev.sent_ev) as sent_on,
         case when s.step = 'rejected' then coalesce(ev.rejected_ev, a.last_contact_at) end as rejected_on,
         -- Un test en ligne PASSÉ ou un entretien (« test non fait » : rien ne part).
         case when s.step in ('oa_done', 'phone_screen', 'tech_interview', 'final_round', 'offer')
                or ev.test_ev is not null
                or (s.step = 'rejected' and coalesce(ev.had_oa, false))
              then coalesce(ev.test_ev, a.last_contact_at, ev.last_ev) end as test_on,
         greatest(a.applied_at, a.submitted_at::date, a.last_contact_at, ev.last_ev) as last_on,
         a.updated_at
  from public.application a
  join public.opportunity o on o.id = a.opportunity_id
  left join ev on ev.application_id = a.id
  cross join lateral (select coalesce(nullif(a.current_step, ''), case a.status
      when 'applied' then 'sent' when 'followed_up' then 'followed_up' when 'replied' then 'replied'
      when 'interview' then 'tech_interview' when 'offer' then 'offer' when 'rejected' then 'rejected'
      when 'ghosted' then 'ghosted' when 'ignored' then 'ignored' else 'wishlist' end) as step) s
  cross join lateral (select reseau.organization_match_key(coalesce(o.company, '')) as key) k
  left join grp g on g.match_key = k.key
  where a.user_id = (select public.kairo_uid())
),
sent as materialized (select * from app where sent and gk <> ''),
-- Le délai noté par la personne sur la firme (150) : il prime, pour elle, sur ceux de la firme.
person as materialized (
  select distinct on (gk) coalesce(g.group_key, r.match_key) as gk, r.months, r.note
  from public.company_reapply r
  left join grp g on g.match_key = r.match_key
  where r.user_id = (select public.kairo_uid())
  order by gk, r.updated_at desc
),
policy as materialized (
  select p.*, coalesce(g.group_key, p.firm_key) as gk
  from public.company_apply_policy p
  left join grp g on g.match_key = p.firm_key
  where p.verified
),
-- Chaque règle de la firme de l'offre, ce qu'elle dit pour CE compte aujourd'hui.
judged as (
  select o.id as oid, p.id as pid, p.rule, p.max_applications, p.source_quote, p.source_url, p.source_kind,
         x.n, x.until, x.blocked
  from offer o
  join policy p on p.gk = o.gk
  cross join lateral (select public.kairo_window_start(p_today, p.period) as since) w
  cross join lateral (
    select
      -- Un plafond compte les candidatures parties dans sa fenêtre ; une date inconnue ne
      -- compte que sans fenêtre (on ne la place pas dans une saison).
      count(*) filter (where p.rule = 'limit'
        and (p.period is null or coalesce(s.sent_on, s.last_on) > w.since)) as n,
      max(case
            when p.rule = 'after_application' then public.kairo_add_wait(s.sent_on, p.cooldown)
            when p.rule = 'after_rejection' and p.cooldown is not null then public.kairo_add_wait(s.rejected_on, p.cooldown)
            when p.rule = 'after_rejection' and p.reapply_on is not null
                 and s.rejected_on < p.reapply_on and s.rejected_on >= (p.reapply_on - interval '12 months')::date
              then p.reapply_on
            when p.rule = 'after_test' then public.kairo_add_wait(s.test_on, p.cooldown)
          end) as until,
      coalesce(bool_or(p.rule = 'after_rejection' and p.cooldown is null and p.reapply_on is null
              and s.rejected_on > public.kairo_window_start(p_today, 'cycle')), false) as blocked
    from sent s
    where s.gk = o.gk and s.opportunity_id <> o.id
      and (p.scope = 'firm'
           or (p.scope = 'post' and o.pk <> '' and s.pk = o.pk)
           or (p.scope = 'family' and p.source_quote in (s.apply_limit_quote, s.reapply_quote)))
  ) x
  where (p.scope <> 'family' or p.source_quote in (o.apply_limit_quote, o.reapply_quote))
    -- Un délai noté par la personne remplace les délais de la firme (pas ses plafonds).
    and (p.rule = 'limit' or not exists (select 1 from person pr where pr.gk = o.gk))
),
flag as (
  select j.oid, j.pid, j.source_quote, j.source_url, j.source_kind,
         case when j.blocked then 'forbidden'
              when j.rule = 'limit' and j.n >= j.max_applications then 'limit'
              when j.rule <> 'limit' and j.until > p_today then 'wait' end as kind,
         case when j.rule = 'limit' then j.n end as n,
         j.max_applications,
         case when not j.blocked and j.rule <> 'limit' then j.until end as until
  from judged j
),
-- Le délai de la personne part de la dernière trace de sa dernière candidature TERMINÉE
-- (même règle que `standingOf`, company-history.ts).
person_flag as (
  select o.id as oid, pr.months, pr.note,
         public.kairo_add_wait(max(s.last_on), 'P' || pr.months || 'M') as until
  from offer o
  join person pr on pr.gk = o.gk and pr.months > 0
  join sent s on s.gk = o.gk and s.opportunity_id <> o.id and s.step in ('rejected', 'ghosted', 'offer')
  group by o.id, pr.months, pr.note
),
best as (
  select distinct on (oid) *
  from (
    select f.oid, f.kind, f.n, f.max_applications as max, f.until, f.source_quote as quote, f.source_url as url,
           f.source_kind as source, null::int as months
    from flag f where f.kind is not null
    union all
    select pf.oid, 'wait', null, null, pf.until, pf.note, null, 'person', pf.months
    from person_flag pf where pf.until > p_today
  ) c
  order by oid, case kind when 'forbidden' then 0 when 'limit' then 1 else 2 end, until desc nulls last,
           quote collate "C" nulls last, url collate "C" nulls last
),
applied as (
  select o.id as oid, count(s.*) as n,
         (array_agg(coalesce(s.sent_on, s.last_on) order by coalesce(s.sent_on, s.last_on) desc nulls last, s.updated_at desc, s.id::text collate "C"))[1] as last_on,
         (array_agg(s.step order by coalesce(s.sent_on, s.last_on) desc nulls last, s.updated_at desc, s.id::text collate "C"))[1] as last_step,
         (array_agg(s.title order by coalesce(s.sent_on, s.last_on) desc nulls last, s.updated_at desc, s.id::text collate "C"))[1] as last_title
  from offer o
  join sent s on s.gk = o.gk and s.opportunity_id <> o.id
  group by o.id
),
-- L'adresse directe : l'offre si elle n'est pas d'un agrégateur ; sinon la ligne gardée de son
-- groupe de doublons, sinon une copie directe qui pointe vers elle (091) — jamais devinée.
target as (
  select o.id as oid,
         case when o.url is not null and btrim(o.url) <> '' and not public.kairo_is_aggregator(o.url)
                then jsonb_build_object('url', btrim(o.url), 'source', o.source, 'via', 'direct')
              else coalesce(
                (select jsonb_build_object('url', btrim(k.url), 'source', k.source, 'via', 'catalogue')
                   from public.opportunity k
                  where k.id = o.duplicate_of and public.kairo_is_official_url(k.url)),
                (select jsonb_build_object('url', btrim(c.url), 'source', c.source, 'via', 'catalogue')
                   from public.opportunity c
                  where c.duplicate_of = o.id and public.kairo_is_official_url(c.url)
                  order by starts_with(coalesce(c.source, ''), 'ats:') desc, c.scraped_at desc, c.id::text collate "C"
                  limit 1))
         end as t
  from offer o
)
select coalesce(jsonb_object_agg(o.id, jsonb_build_object(
  'appliedCompany', case when ap.n > 0 then jsonb_build_object(
      'count', ap.n, 'lastOn', ap.last_on, 'lastStep', ap.last_step, 'lastTitle', ap.last_title) end,
  'flag', case when b.kind is not null then jsonb_build_object(
      'kind', b.kind, 'count', b.n, 'max', b.max, 'until', b.until, 'months', b.months,
      'quote', b.quote, 'url', b.url, 'source', b.source) end,
  'apply', jsonb_build_object(
      'url', t.t ->> 'url',
      'via', t.t ->> 'via',
      'platform', pl.platform,
      'accountRequired', public.kairo_account_required(pl.platform))
)), '{}'::jsonb)
from offer o
left join applied ap on ap.oid = o.id
left join best b on b.oid = o.id
left join target t on t.oid = o.id
cross join lateral (select public.kairo_offer_platform(coalesce(t.t ->> 'source', o.source), coalesce(t.t ->> 'url', o.url)) as platform) pl
$$;

revoke all on function public.inbox_standing(uuid[], date) from public, anon;
grant execute on function public.inbox_standing(uuid[], date) to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 6. Inbox : corps de la 192, une clé de plus (`standing`, lignes de la fenêtre seulement).
-- -----------------------------------------------------------------------------
create or replace function public.kairo_same_posting(p_left uuid, p_right uuid)
returns boolean language sql stable security invoker
set search_path = pg_catalog, public
as $$
  select coalesce(l.duplicate_of, l.id) = coalesce(r.duplicate_of, r.id)
  from public.opportunity l, public.opportunity r
  where l.id = p_left and r.id = p_right
$$;

revoke all on function public.kairo_same_posting(uuid, uuid) from public, anon;
grant execute on function public.kairo_same_posting(uuid, uuid) to authenticated, service_role;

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
    and not exists (select 1 from public.application a where a.user_id = (select public.kairo_uid()) and public.kairo_same_posting(a.opportunity_id, o.id))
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
  select coalesce(o.duplicate_of, o.id) as opportunity_id
  from public.application a join public.opportunity o on o.id = a.opportunity_id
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

-- -----------------------------------------------------------------------------
-- 8. Le job de lecture des règles (`apply_policy_read`) : un travail du CATALOGUE, fait pour le
--    propriétaire sur son abonnement (comme `research_read`, 192). Le modèle CITE, le code
--    retrouve la phrase mot pour mot dans la page lue, sinon elle est jetée.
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
  if not ('apply_policy_read' = any (v_kinds)) then
    v_kinds := array(select distinct k from unnest(v_kinds || array['apply_policy_read']) k order by k);
    alter table public.llm_job drop constraint if exists llm_job_kind_check;
    execute format('alter table public.llm_job add constraint llm_job_kind_check check (kind = any (array[%s]::text[]))',
                   (select string_agg(quote_literal(k), ', ' order by k) from unnest(v_kinds) k));
  end if;
end $$;

-- Ce que le job a déjà lu (une page carrières, une annonce) et sous quelle empreinte : une
-- source n'est relue que si son texte change ou que la lecture change. Service seul.
create table if not exists public.company_policy_read (
  key        text primary key
             constraint company_policy_read_key_check check (key ~ '^(page|posting):' and char_length(key) <= 2100),
  firm_name  text not null,
  url        text not null,
  text_hash  text not null,
  version    integer not null,
  found      integer not null default 0,
  status     text not null default 'read'
             constraint company_policy_read_status_check check (status in ('read', 'unreadable')),
  read_at    timestamptz not null default now()
);
alter table public.company_policy_read enable row level security;
revoke all on public.company_policy_read from public, anon, authenticated;
grant all on public.company_policy_read to service_role;

revoke all on function public.kairo_company_groups() from public, anon;
grant execute on function public.kairo_company_groups() to authenticated, service_role;
revoke all on function public.company_alias_groups() from public, anon;
grant execute on function public.company_alias_groups() to authenticated, service_role;

notify pgrst, 'reload schema';

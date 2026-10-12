-- =============================================================================
-- 105 — Clé d'annonce : les plateformes de l'étape B, et le rapprochement de l'ingestion
--
-- Suite de la 096 (docs/SOURCES.md § 6). Deux choses :
--
--   1. `kairo_url_key` apprend les adresses des connecteurs ajoutés : Amazon (langue du site
--      et titre en clair), tal.net (jeton de visite `xf-…`), Avature (`/JobDetail/<titre>/<n°>`),
--      Workday (le numéro de réquisition remplace le chemin : un titre retouché ne change
--      plus la clé),
--      D. E. Shaw (titre en clair), Société Générale (titre en clair, deux langues), Google
--      Careers et Apple (titre en clair, filtres de la recherche), et les
--      paramètres de langue (`lang`, `locale`) cessent de distinguer deux adresses.
--      La colonne `opportunity.url_key` est STOCKÉE : les lignes concernées sont recalculées
--      ici (une réécriture à l'identique de `url` suffit).
--
--   2. `kairo_catalogue_by_url(urls)` : pour chaque adresse, la ligne du catalogue qui porte
--      la même clé d'annonce. L'ingestion s'en sert quand ni l'empreinte ni l'adresse exacte
--      ne retrouvent une offre : une annonce directe dont l'empreinte change (son identifiant
--      d'annonce y entre désormais) ou dont l'adresse a changé de forme est mise à jour EN
--      PLACE au lieu d'être doublée.
--
-- PRÉREQUIS : 096. Rien n'est retiré (ni colonne, ni fonction, ni droit) : le code en prod
-- tient avec ou sans elle. Mais ce n'est pas un simple ajout : elle REMPLACE la règle de
-- `kairo_url_key` et réécrit la clé stockée des lignes concernées (Workday, Amazon, tal.net,
-- Avature, D. E. Shaw, Société Générale, Google, Apple, adresses à `lang` / `locale`).
-- Retour arrière : supabase/rollback/105_url_key_platforms_down.sql (rétablit la règle 096
-- et recalcule).
-- =============================================================================

do $$
begin
  if to_regprocedure('public.kairo_url_key(text)') is null then
    raise exception '105 : appliquer d''abord la migration 096 (kairo_url_key)';
  end if;
end $$;

create or replace function public.kairo_url_key(p_url text)
returns text
language plpgsql
immutable
parallel safe
set search_path = ''
as $$
declare
  v_url   text := btrim(coalesce(p_url, ''));
  v_host  text;
  v_path  text;
  v_query text;
  v_m     text[];
begin
  if v_url = '' then
    return null;
  end if;
  v_m := regexp_match(v_url, '^(?:[a-zA-Z][a-zA-Z0-9+.-]*://)?([^/?#]+)([^?#]*)(?:\?([^#]*))?');
  if v_m is null then
    return lower(v_url);
  end if;
  v_host  := regexp_replace(lower(v_m[1]), '^www\.', '');
  v_path  := regexp_replace(coalesce(v_m[2], ''), '/+$', '');
  v_query := coalesce(v_m[3], '');

  -- Greenhouse : l'identifiant d'annonce est global, quel que soit le site qui l'affiche
  -- (board Greenhouse, page de l'entreprise avec ?gh_jid=, pages de Jane Street).
  v_m := regexp_match(v_query, '(?:^|&)gh_jid=(\d+)');
  if v_m is not null then
    return 'greenhouse:' || v_m[1];
  end if;
  if v_host ~ '(^|\.)greenhouse\.io$' then
    v_m := regexp_match(v_path, '/jobs/(\d+)');
    if v_m is not null then
      return 'greenhouse:' || v_m[1];
    end if;
  end if;
  if v_host = 'janestreet.com' then
    v_m := regexp_match(v_path, '^/join-jane-street/(?:position|apply)/(\d+)');
    if v_m is not null then
      return 'greenhouse:' || v_m[1];
    end if;
  end if;

  -- Eightfold : /careers/job/<id>[-titre-en-clair] et /careers?pid=<id>. Un identifiant
  -- Eightfold a douze chiffres : on en exige neuf, pour ne pas prendre « /careers/job/2026/… »
  -- d'un autre site pour une annonce.
  v_m := regexp_match(v_path, '^/careers/job/(\d{9,})(?:-[^/]*)?$');
  if v_m is not null then
    return v_host || '/careers/job/' || v_m[1];
  end if;
  if v_path = '/careers' then
    v_m := regexp_match(v_query, '(?:^|&)pid=(\d{9,})(?:&|$)');
    if v_m is not null then
      return v_host || '/careers/job/' || v_m[1];
    end if;
  end if;

  -- Workday : l'annonce est son numéro de réquisition, ce qui suit le dernier « _ » du chemin
  -- (`/<site>/job/<lieu>/<titre en clair>_JR2027251`) — la règle de `workday.posting_id`. Ni la
  -- langue en tête de chemin, ni le lieu, ni le titre (qu'un recruteur retouche) ne la font.
  -- Une adresse Workday sans numéro garde son chemin, comme en 096.
  if v_host ~ '\.myworkdayjobs\.com$' then
    v_path := regexp_replace(v_path, '^/[a-z]{2}-[A-Z]{2}(?=/)', '');
    v_m := regexp_match(v_path, '^/([^/]+)/job/(?:[^/]+/)*[^/_]*(?:_[^/_]*)*_([A-Za-z0-9-]+)$');
    if v_m is not null then
      return v_host || '/' || v_m[1] || '/job/' || v_m[2];
    end if;
    return v_host || v_path;
  end if;

  -- Oracle Recruiting Cloud : la langue du site ne fait pas l'annonce.
  v_m := regexp_match(v_path, '^/hcmUI/CandidateExperience/[^/]+/sites/([^/]+)/job/([^/]+)');
  if v_m is not null then
    return v_host || '/sites/' || v_m[1] || '/job/' || v_m[2];
  end if;

  -- Lever, Ashby : la page de l'annonce et son formulaire sont la même annonce.
  if v_host in ('jobs.lever.co', 'jobs.eu.lever.co', 'jobs.ashbyhq.com') then
    return v_host || regexp_replace(v_path, '/(?:apply|application)$', '');
  end if;

  -- Amazon : la langue du site et le titre en clair ne font pas l'annonce.
  if v_host = 'amazon.jobs' then
    v_m := regexp_match(v_path, '^/(?:[a-z]{2}(?:-[a-z]{2})?/)?jobs/(\d+)');
    if v_m is not null then
      return 'amazon.jobs/jobs/' || v_m[1];
    end if;
  end if;

  -- tal.net : le segment `xf-…` est un jeton de visite ; l'annonce est son numéro.
  if v_host ~ '\.tal\.net$' then
    v_m := regexp_match(v_path, '/opp/(\d+)(?:-|/|$)');
    if v_m is not null then
      return v_host || '/opp/' || v_m[1];
    end if;
  end if;

  -- Avature : /…/JobDetail/<titre en clair>/<numéro>.
  v_m := regexp_match(v_path, '/JobDetail/[^/]+/(\d+)$');
  if v_m is not null then
    return v_host || '/JobDetail/' || v_m[1];
  end if;

  -- D. E. Shaw : /careers/<titre en clair>-<numéro> ; le numéro fait l'annonce.
  if v_host = 'deshaw.com' then
    v_m := regexp_match(v_path, '^/careers/[^/]*-(\d+)$');
    if v_m is not null then
      return 'deshaw.com/careers/' || v_m[1];
    end if;
  end if;

  -- Société Générale : …/<titre en clair>-<référence>-<langue> ; la même offre existe en
  -- français et en anglais sous deux adresses.
  if v_host = 'careers.societegenerale.com' then
    v_m := regexp_match(v_path, '-([0-9A-Z]{8})-(?:en|fr)$');
    if v_m is not null then
      return 'careers.societegenerale.com/offer/' || v_m[1];
    end if;
  end if;

  -- Google Careers : …/jobs/results/<numéro>[-titre en clair], sur les deux hôtes du site ;
  -- les filtres de la recherche restent dans l'adresse copiée et ne font pas l'annonce.
  if v_host in ('google.com', 'careers.google.com') then
    v_m := regexp_match(v_path, '/jobs/results/(\d{6,})(?:[-/]|$)');
    if v_m is not null then
      return 'google.com/careers/' || v_m[1];
    end if;
  end if;

  -- Apple : /<langue>/details/<numéro>[-<code du lieu>][/titre en clair] ; ni la langue, ni
  -- l'équipe filtrée, ni le lieu (un poste ouvert dans deux villes a un seul numéro).
  if v_host = 'jobs.apple.com' then
    v_m := regexp_match(v_path, '/details/(\d+)(?:-\d+)?(?:/|$)');
    if v_m is not null then
      return 'jobs.apple.com/details/' || v_m[1];
    end if;
  end if;

  -- LinkedIn : le numéro de l'annonce, quel que soit le sous-domaine de pays.
  if v_host ~ '(^|\.)linkedin\.com$' then
    v_m := regexp_match(v_path, '^/jobs/view/(?:[^/]*-)?(\d+)$');
    if v_m is not null then
      return 'linkedin:' || v_m[1];
    end if;
  end if;

  -- Partout ailleurs : l'adresse, sans les paramètres qui ne servent QU'À suivre le visiteur
  -- ou à choisir sa langue (`lang`, `locale` : `careers.sig.com/jobs/11620?lang=en-us`).
  -- Liste courte et sans ambiguïté : `ref`, `source`, `src`, `id` peuvent désigner l'annonce
  -- sur un site qu'on ne connaît pas — ils restent dans la clé.
  v_query := regexp_replace(
    v_query,
    '(?:^|&)(?:utm_[^=&]*|gh_src|lever-source|fbclid|gclid|mc_[^=&]*|lang|locale)=[^&]*',
    '', 'gi');
  v_query := regexp_replace(v_query, '^&+|&+$', '', 'g');
  return v_host || v_path || case when v_query <> '' then '?' || v_query else '' end;
end $$;


-- Recalcul des clés que les nouvelles règles changent (colonne stockée : une clé n'est
-- recalculée que quand sa ligne est écrite). Ne touche que les adresses concernées.
update public.opportunity
   set url = url
 where url is not null
   and (url ~* 'myworkdayjobs\.com/|amazon\.jobs/|\.tal\.net/|/JobDetail/|deshaw\.com/careers/|careers\.societegenerale\.com/|/jobs/results/|jobs\.apple\.com/|[?&](lang|locale)=')
   and url_key is distinct from public.kairo_url_key(url);

-- L'offre du CATALOGUE qui porte la clé d'annonce de chaque adresse donnée. S'il y en a
-- plusieurs : la ligne visible d'abord (`duplicate_of`, 091), une page carrière avant une
-- reprise, puis la plus récemment vue. service_role seulement (l'ingestion).
create or replace function public.kairo_catalogue_by_url(p_urls text[])
returns table (url text, id uuid)
language sql
stable
set search_path = ''
as $$
  select distinct on (given.url) given.url, o.id
  from unnest(coalesce(p_urls, '{}'::text[])) as given(url)
  join public.opportunity o
    on o.added_by is null
   and o.url_key = public.kairo_url_key(given.url)
  order by given.url, (o.duplicate_of is not null), o.owner_only, o.scraped_at desc, o.id
$$;

revoke all on function public.kairo_catalogue_by_url(text[]) from public, anon, authenticated;
grant execute on function public.kairo_catalogue_by_url(text[]) to service_role;

comment on function public.kairo_catalogue_by_url(text[]) is
  'Pour chaque adresse : l''offre du catalogue de même clé d''annonce (rapprochement de l''ingestion).';

notify pgrst, 'reload schema';

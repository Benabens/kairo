-- Retour arrière de la 105 : retire le rapprochement de l'ingestion par clé d'annonce, rétablit
-- la règle de clé de la migration 096 (copiée ci-dessous telle qu'elle a été appliquée) et
-- recalcule les clés stockées que la 105 avait changées.
drop function if exists public.kairo_catalogue_by_url(text[]);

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

  -- Workday : la langue en tête de chemin et les paramètres ne font pas l'annonce.
  if v_host ~ '\.myworkdayjobs\.com$' then
    return v_host || regexp_replace(v_path, '^/[a-z]{2}-[A-Z]{2}(?=/)', '');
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

  -- LinkedIn : le numéro de l'annonce, quel que soit le sous-domaine de pays.
  if v_host ~ '(^|\.)linkedin\.com$' then
    v_m := regexp_match(v_path, '^/jobs/view/(?:[^/]*-)?(\d+)$');
    if v_m is not null then
      return 'linkedin:' || v_m[1];
    end if;
  end if;

  -- Partout ailleurs : l'adresse, sans les paramètres qui ne servent QU'À suivre le visiteur.
  -- Liste courte et sans ambiguïté : `ref`, `source`, `src`, `id` peuvent désigner l'annonce
  -- sur un site qu'on ne connaît pas — ils restent dans la clé.
  v_query := regexp_replace(
    v_query,
    '(?:^|&)(?:utm_[^=&]*|gh_src|lever-source|fbclid|gclid|mc_[^=&]*)=[^&]*',
    '', 'gi');
  v_query := regexp_replace(v_query, '^&+|&+$', '', 'g');
  return v_host || v_path || case when v_query <> '' then '?' || v_query else '' end;
end $$;

update public.opportunity
   set url = url
 where url is not null
   and url_key is distinct from public.kairo_url_key(url);

notify pgrst, 'reload schema';

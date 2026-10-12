-- =============================================================================
-- 096 — Clé d'annonce : `opportunity.url_key`, l'identité d'une annonce dans son adresse
--
-- Chantier « couverture des sources » (docs/SOURCES.md § Clé d'annonce). La même annonce a
-- plusieurs adresses : avec ou sans paramètres de suivi, sur le board Greenhouse ou sur le
-- site de l'entreprise, avec ou sans titre dans le chemin (Eightfold), dans une langue ou
-- une autre (Workday, Oracle). Jusqu'ici deux adresses n'étaient « la même annonce » que
-- caractère pour caractère : une offre ajoutée à la main ne retrouvait pas l'offre du
-- catalogue, et inversement.
--
--   kairo_url_key(url)   la clé : l'identifiant d'annonce quand la plateforme en a un
--                        (`greenhouse:<id>`, `<hôte>/careers/job/<id>`…), sinon l'adresse
--                        normalisée (hôte en minuscules, sans `www.`, sans fragment ni
--                        paramètres de suivi, sans `/` final). UNE seule écriture de la
--                        règle : ici. L'app et le scraper la demandent à la base.
--   opportunity.url_key  colonne calculée (jamais écrite à la main, ne peut pas dériver).
--   kairo_find_offer_by_url(url)  l'offre que le compte voit déjà pour cette adresse :
--                        celle du catalogue d'abord, sinon la sienne. Sous sa RLS.
--
-- PRÉREQUIS : 091 (`opportunity.duplicate_of`, la clé de doublons du classement).
-- ADDITIVE. La colonne calculée réécrit la table une fois (≈ 22 000 lignes le 12/10/2026 :
-- quelques secondes sous verrou). Aucun code en service ne la lit avant son déploiement.
--
-- CHANGER LA RÈGLE plus tard : la colonne est STOCKÉE, une clé n'est recalculée que quand sa
-- ligne est écrite. Une migration qui modifie `kairo_url_key` doit donc aussi recalculer :
--     update public.opportunity set url = url where url is not null;
-- Prudence sur la règle : une clé trop large confond deux annonces, et la réconciliation
-- (097) relie alors une offre privée à la mauvaise. Dans le doute, la clé reste l'adresse.
-- Retour arrière : supabase/rollback/096_opportunity_url_key_down.sql.
-- =============================================================================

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

revoke all on function public.kairo_url_key(text) from public, anon;
grant execute on function public.kairo_url_key(text) to authenticated, service_role;

comment on function public.kairo_url_key(text) is
  'Clé d''une annonce d''après son adresse : identifiant de la plateforme, sinon adresse normalisée.';

alter table public.opportunity
  add column if not exists url_key text generated always as (public.kairo_url_key(url)) stored;

comment on column public.opportunity.url_key is
  'Clé d''annonce calculée de `url` (kairo_url_key) : la même annonce a la même clé sous toutes ses adresses.';

create index if not exists opportunity_url_key_idx
  on public.opportunity (url_key) where url_key is not null;

-- Colonne du catalogue lue par un compte (règle de la 035 : droit explicite).
grant select (url_key) on public.opportunity to authenticated;

-- L'offre que le compte voit DÉJÀ pour cette adresse : celle du catalogue d'abord (une page
-- carrière avant une reprise, comme la 097), sinon la sienne. Les deux clés cohabitent :
-- `url_key` reconnaît l'annonce, `duplicate_of` (091) mène à la ligne GARDÉE de son groupe
-- de doublons — c'est elle qui est rendue, pas la copie cachée. SECURITY INVOKER : la politique de lecture de `opportunity` (033) décide —
-- jamais l'offre privée d'un autre, jamais une offre réservée au propriétaire.
create or replace function public.kairo_find_offer_by_url(p_url text)
returns uuid
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(o.duplicate_of, o.id)
  from public.opportunity o
  where o.url_key = public.kairo_url_key(p_url)
  order by (o.added_by is not null), (o.duplicate_of is not null), o.owner_only,
           o.scraped_at desc, o.id
  limit 1
$$;

revoke all on function public.kairo_find_offer_by_url(text) from public, anon;
grant execute on function public.kairo_find_offer_by_url(text) to authenticated, service_role;

notify pgrst, 'reload schema';

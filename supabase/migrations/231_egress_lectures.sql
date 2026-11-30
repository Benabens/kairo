-- 231 — Lectures sobres (chantier egress du 30/11, docs/egress.md).
--
-- Le quota d'egress de l'offre gratuite (5 Go par cycle) a été dépassé en novembre. Ces
-- fonctions renvoient le RÉSULTAT d'un calcul que le scraper faisait en Python après avoir relu
-- tout le catalogue (~43 000 offres) plusieurs fois par jour. Additive : rien n'est retiré, le
-- code garde son ancien chemin tant que la migration n'est pas appliquée.

-- -----------------------------------------------------------------------------
-- Quasi-doublons du catalogue (db.collapse_fuzzy_duplicates, à chaque ingestion).
-- -----------------------------------------------------------------------------
-- Avant : toute la vue my_opportunity, description comprise (~70 Mo par appel, jusqu'à 6 appels
-- par jour). Ici : les seules offres dont le titre ET la société, réduits à leurs lettres et
-- chiffres en minuscules, reviennent au moins deux fois. Cette clé est plus GROSSIÈRE que
-- `dedupe.fuzzy_key` (qui garde les espaces et ajoute la ville) : deux offres que Python
-- regroupe sont toujours ici ; Python refait les groupes exacts sur ce sous-ensemble. La
-- description n'est pas renvoyée, seulement sa longueur (le départage du gagnant).
-- Invocateur : même lecture que my_opportunity (compte agissant = celui du service).
create or replace function public.catalogue_fuzzy_candidates()
returns jsonb
language sql stable security invoker
set search_path = pg_catalog, public
as $$
  with keyed as (
    select m.id, m.title, m.company, m.location, m.score, m.deadline, m.source, m.url, m.description,
           count(*) over (
             partition by lower(regexp_replace(m.title collate "und-x-icu", '[^[:alnum:]]+', '', 'g')),
                          lower(regexp_replace(m.company collate "und-x-icu", '[^[:alnum:]]+', '', 'g'))
           ) as n
    from public.my_opportunity m
    where m.added_by is null
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', k.id, 'title', k.title, 'company', k.company, 'location', k.location,
           'score', k.score, 'deadline', k.deadline, 'source', k.source, 'url', k.url,
           'description_len', coalesce(length(k.description), 0))), '[]'::jsonb)
  from keyed k
  where k.n > 1
$$;

revoke all on function public.catalogue_fuzzy_candidates() from public, anon, authenticated;
grant execute on function public.catalogue_fuzzy_candidates() to service_role;

-- =============================================================================
-- 152 — « Repostuler » : les offres ouvertes d'une liste d'entreprises (souhait de Ben, 17/10).
--
-- Sur une entreprise où le compte a été refusé et dont le délai de recandidature est passé,
-- Aujourd'hui propose ses offres ouvertes qui correspondent au profil (note du compte ≥ 70,
-- le seuil par défaut de l'Inbox). Quelles entreprises, l'app le décide (historique,
-- app/src/lib/company-history.ts) ; la base rend leurs offres, rien d'autre.
--
--   public.company_key(text)          la clé du Réseau (`reseau.organization_match_key`), même
--                                     corps, déclarée IMMUTABLE pour être indexée (le
--                                     dictionnaire `unaccent` est nommé, il ne change pas) ;
--   opportunity_company_key_idx       index des annonces ouvertes par clé d'entreprise (sans
--                                     lui : 2,3 s de parcours du catalogue, mesuré le 20/10) ;
--   company_open_offers(...)          les offres ouvertes, non suivies, bien notées pour le
--                                     compte, d'entreprises désignées par leurs clés (nom
--                                     normalisé + alias explicites : l'app les a déjà).
--
-- Égalité de clé seulement, jamais de ressemblance. Lu sous le jeton du compte : `my_opportunity`
-- tient ses sources réservées et SA note. Aucune écriture.
--
-- ADDITIVE, ré-exécutable. Sans elle : la liste « Repostuler » ne s'affiche pas.
-- Retour arrière : supabase/rollback/152_company_open_offers_down.sql.
-- =============================================================================

create or replace function public.company_key(p_name text) returns text
language sql immutable parallel safe
set search_path = ''
as $$
  select btrim(regexp_replace(
    regexp_replace(
      lower(extensions.unaccent('extensions.unaccent'::regdictionary, coalesce(p_name, ''))),
      '[^[:alnum:]]+', ' ', 'g'),
    '\s+', ' ', 'g'))
$$;

comment on function public.company_key(text) is
  'Clé d''entreprise du Réseau (= reseau.organization_match_key), indexable. Égalité seulement.';

create index if not exists opportunity_company_key_idx
  on public.opportunity (public.company_key(company))
  where expired_at is null;

create or replace function public.company_open_offers(
  p_keys      text[],
  p_space     text,
  p_today     date,
  p_min_score int default 70,
  p_limit     int default 12
)
returns table (
  id uuid, space text, kind text, title text, company text, location text, remote boolean,
  url text, salary_min int, salary_max int, currency text, source text, posted_at date,
  deadline date, starts_at date, ends_at date, score int, score_reason text, scraped_at timestamptz
)
language sql stable security invoker
set search_path = pg_catalog, public
as $$
  select m.id, m.space, m.kind, m.title, m.company, m.location, m.remote, m.url,
         m.salary_min, m.salary_max, m.currency, m.source, m.posted_at, m.deadline,
         m.starts_at, m.ends_at, m.score, m.score_reason, m.scraped_at
  from public.my_opportunity m
  where cardinality(p_keys) between 1 and 200
    and public.company_key(m.company) = any(p_keys)
    and m.expired_at is null
    and m.space = p_space
    and m.score >= greatest(p_min_score, 1)
    and (m.deadline is null or m.deadline >= p_today)
    and not exists (
      select 1 from public.application a
      where a.opportunity_id = m.id and a.user_id = (select public.kairo_uid())
    )
  order by m.score desc, m.deadline nulls last, m.id
  limit least(greatest(p_limit, 1), 50)
$$;

revoke all on function public.company_open_offers(text[], text, date, int, int) from public, anon;
grant execute on function public.company_open_offers(text[], text, date, int, int) to authenticated;
grant execute on function public.company_key(text) to authenticated, service_role;

notify pgrst, 'reload schema';

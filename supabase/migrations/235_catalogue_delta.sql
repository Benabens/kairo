-- 235 — Mémoire du scan : ne relire du catalogue que ce qui a bougé (chantier egress, 3e passe,
-- docs/egress.md § « Mémoire du scan »).
--
-- Suppose : 031 (opportunity_user), 030 (kairo_uid). ADDITIVE : deux fonctions ; rien n'est
-- retiré. Sans elle, `db.py` fait exactement ce qu'il faisait (il relit chaque offre revue).
--
-- L'ingestion (`db.upsert_opportunities`) relisait chaque offre que le scan revoyait (~7 000 par
-- jour, la ligne entière et la lecture du compte) pour savoir si elle avait changé, alors que la
-- plupart reviennent à l'identique. Sa décision pour une offre est une fonction pure de ce que le
-- scan apporte et de la ligne en base (`_merge`, `_changed`) : quand le scan apporte la même chose
-- qu'à une passe où la ligne était inchangée, et que la ligne n'a pas bougé depuis, la décision
-- est la même (inchangée), sans rien relire. `scraper/scan_memory.py` garde, par offre, ce que
-- le scan apportait (son empreinte) et l'horizon de la lecture ; ces fonctions disent seulement
-- quelles offres ont bougé depuis.

-- L'horizon d'une lecture : tout ce qu'elle ne voyait pas a été écrit par une transaction de
-- numéro au moins égal (le xmin de l'instantané). Pris AVANT de relire quoi que ce soit.
create or replace function public.kairo_xid_horizon()
returns bigint
language sql stable security invoker
set search_path = pg_catalog, public
as $$
  select pg_snapshot_xmin(pg_current_snapshot())::text::bigint
$$;

-- Parmi ces offres du catalogue (empreinte d'upsert `h`, horizon de leur dernière lecture `s`,
-- `r` = leur lecture du compte avait une valeur), celles qu'il faut relire, en UNE valeur
-- `[[h, état], …]` (un ensemble de lignes serait coupé à 1 000 par PostgREST) :
--   · 'gone'    plus au catalogue sous cette empreinte (effacée, privée, ou devenue invisible) ;
--   · 'changed' la ligne, ou la lecture du compte qui appelle (service_role + x-kairo-user,
--               comme la vue `my_opportunity`), a été écrite depuis l'horizon (`xmin` au
--               moins aussi récent : toute écriture, de n'importe qui, en pose un neuf), ou
--               la lecture qui avait une valeur a disparu, ou l'horizon ne vient pas de cette
--               base telle qu'elle est (numéro plus loin que le prochain : retour dans le
--               temps, reprise d'une sauvegarde ; ou trop ancien pour être comparé).
-- Les autres sont telles que lors de leur dernière lecture. Comparaison en âge (32 bits,
-- `age`), comme la sauvegarde incrémentale : sans effet de bouclage des numéros.
create or replace function public.kairo_catalogue_delta(p_hashes text[], p_since bigint[], p_read boolean[])
returns jsonb
language sql stable security invoker
set search_path = pg_catalog, public
as $$
  with k as (
    select h, s as s8, (s % 4294967296)::text::xid as s, r
    from unnest(p_hashes, p_since, p_read) as k(h, s, r)
  ), me as (
    select public.kairo_uid() as uid, public.kairo_owner_id() as owner,
           pg_snapshot_xmax(pg_current_snapshot())::text::bigint as next_xid
  )
  select coalesce(jsonb_agg(jsonb_build_array(k.h, case when o.id is null then 'gone' else 'changed' end)), '[]'::jsonb)
  from k
  cross join me
  left join public.opportunity o
    on o.dedupe_hash = k.h and o.added_by is null and (not o.owner_only or me.uid = me.owner)
  left join public.opportunity_user ou on ou.opportunity_id = o.id and ou.user_id = me.uid
  where o.id is null
     or k.s8 > me.next_xid or me.next_xid - k.s8 > 1000000000
     or age(o.xmin) <= age(k.s)
     or (ou.opportunity_id is not null and age(ou.xmin) <= age(k.s))
     or (k.r and ou.opportunity_id is null)
$$;

revoke all on function public.kairo_xid_horizon() from public, anon, authenticated;
revoke all on function public.kairo_catalogue_delta(text[], bigint[], boolean[]) from public, anon, authenticated;
grant execute on function public.kairo_xid_horizon() to service_role;
grant execute on function public.kairo_catalogue_delta(text[], bigint[], boolean[]) to service_role;

notify pgrst, 'reload schema';

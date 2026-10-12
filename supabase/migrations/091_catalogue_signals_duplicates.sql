-- =============================================================================
-- 091 — Faisabilité, étape 2 : ce que l'annonce dit d'elle-même, et la même annonce
--       vue par plusieurs sources (12/10/2026). Contrat : docs/RANKING.md.
--
-- ADDITIVE et compatible avec le code en prod (aucune colonne existante ne change,
-- `dedupe_hash` reste la clé d'upsert de l'ingestion, rien n'est supprimé).
--
--   opportunity.signals       faits lus dans l'annonce sans le profil : pays, langue,
--                             niveau demandé, sponsoring (scraper/scoring/signals.py).
--                             Un fait de l'annonce, comme `requirements` : calculé une
--                             fois, valable pour tous les comptes ;
--   opportunity.cluster_key   société canonique | titre | ville | espace : la même
--                             annonce d'une source à l'autre (scraper/dedupe.py).
--                             Chaîne vide = pas assez pour comparer ; NULL = à calculer ;
--   opportunity.duplicate_of  la ligne gardée de son groupe. NULL = cette ligne est
--                             visible. La ligne cachée garde son URL (source secondaire).
--
-- Ces trois colonnes sont écrites par `rerank.py` (service_role) et par lui seul. Quand
-- le texte d'une annonce change, la base les remet à NULL : elles sont recalculées à la
-- passe suivante, jamais laissées périmées. Quand une offre s'ouvre (source fermée →
-- source ouverte, 072), `signals` repart de zéro avec la description : ses citations
-- viennent du texte de la source fermée.
--
-- Ré-exécutable. Retour arrière : supabase/rollback/091_catalogue_signals_duplicates_down.sql.
-- =============================================================================

alter table public.opportunity add column if not exists signals      jsonb;
alter table public.opportunity add column if not exists cluster_key  text;
alter table public.opportunity add column if not exists duplicate_of uuid
  references public.opportunity(id) on delete set null;

comment on column public.opportunity.signals is
  'Faits de faisabilité lus dans l''annonce (pays, langue, niveau, sponsoring) — scoring/signals.py. NULL = à lire.';
comment on column public.opportunity.cluster_key is
  'Clé de la même annonce entre sources (société | titre | ville | espace) — dedupe.py. Vide = non comparable.';
comment on column public.opportunity.duplicate_of is
  'Ligne gardée du groupe de doublons ; NULL = ligne visible. Jamais de suppression.';

create index if not exists opportunity_cluster_key_idx on public.opportunity (cluster_key)
  where cluster_key is not null and cluster_key <> '';
create index if not exists opportunity_duplicate_of_idx on public.opportunity (duplicate_of)
  where duplicate_of is not null;
-- Ce que la passe doit (re)lire : peu de lignes en régime établi.
create index if not exists opportunity_facts_todo_idx on public.opportunity (id)
  where signals is null or cluster_key is null;

-- La vue my_opportunity (092) lit ces colonnes sous le rôle de l'appelant.
grant select (signals, cluster_key, duplicate_of) on public.opportunity to authenticated;

-- -----------------------------------------------------------------------------
-- Le texte change → les faits dérivés repartent de zéro (sauf si la même écriture
-- les fournit). Indépendant de l'ordre des triggers : l'ouverture d'une offre est
-- reconnue à sa source, pas à `owner_only`.
-- -----------------------------------------------------------------------------
create or replace function public.kairo_opportunity_facts_reset()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_opening boolean := old.added_by is null and old.owner_only
                       and new.source is distinct from old.source
                       and public.kairo_source_is_public(new.source);
begin
  if (v_opening
      or new.title is distinct from old.title
      or new.description is distinct from old.description
      or new.location is distinct from old.location
      or new.requirements is distinct from old.requirements)
     and new.signals is not distinct from old.signals then
    new.signals := null;
  end if;
  if (new.title is distinct from old.title
      or new.company is distinct from old.company
      or new.location is distinct from old.location
      or new.space is distinct from old.space)
     and new.cluster_key is not distinct from old.cluster_key then
    new.cluster_key := null;
  end if;
  return new;
end $$;

revoke all on function public.kairo_opportunity_facts_reset() from public, anon, authenticated;

drop trigger if exists opportunity_facts_reset on public.opportunity;
create trigger opportunity_facts_reset
  before update on public.opportunity
  for each row execute function public.kairo_opportunity_facts_reset();

-- -----------------------------------------------------------------------------
-- Écriture par lots des faits du catalogue (rerank.py). PostgREST ne sait pas mettre
-- à jour N lignes avec N valeurs en une requête sans passer par un upsert complet.
--   p_rows : [{"id": uuid, "signals": {...}?, "cluster_key": text?, "duplicate_of": uuid|null?}]
-- Seules les clés présentes sont écrites. Offres du catalogue seulement : une offre
-- privée n'a ni faits partagés ni doublon. Rend le nombre de lignes écrites.
-- -----------------------------------------------------------------------------
create or replace function public.kairo_catalogue_facts_set(p_rows jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.opportunity o
     set signals      = case when x.r ? 'signals' then x.r -> 'signals' else o.signals end,
         cluster_key  = case when x.r ? 'cluster_key' then x.r ->> 'cluster_key' else o.cluster_key end,
         duplicate_of = case when x.r ? 'duplicate_of' then nullif(x.r ->> 'duplicate_of', '')::uuid
                             else o.duplicate_of end
    from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) as x(r)
   where o.id = (x.r ->> 'id')::uuid
     and o.added_by is null
     and (x.r ->> 'duplicate_of') is distinct from o.id::text;  -- jamais doublon de soi-même
  get diagnostics v_count = row_count;
  return v_count;
end $$;

revoke all on function public.kairo_catalogue_facts_set(jsonb) from public, anon, authenticated;
grant execute on function public.kairo_catalogue_facts_set(jsonb) to service_role;

notify pgrst, 'reload schema';

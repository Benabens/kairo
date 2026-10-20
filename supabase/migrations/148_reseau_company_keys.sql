-- =============================================================================
-- 148 — Réseau : les clés d'une entreprise cible (Chemins, 20/10/2026, docs/CHEMINS.md).
--
-- La recherche de chemins vers « Qube Research & Technologies » doit trouver ce que le
-- Réseau et le carnet appellent « QRT » — mais seulement si la personne a relié les deux
-- (alias explicite, `reseau_link_company`) : jamais par ressemblance (règle du dépôt).
--
--   public.reseau_company_keys(text)
--       le nom normalisé par la base (`reseau.organization_match_key`), et, si ce nom est
--       un alias d'une organisation du compte, tous les alias de cette organisation ;
--       avec l'organisation trouvée (ou null). Vide sans session.
--
-- La normalisation reste en SQL : l'app ne calcule jamais une clé d'entreprise.
-- ADDITIVE (une fonction nouvelle). Rejouable.
-- Retour arrière : supabase/rollback/148_reseau_company_keys_down.sql.
-- =============================================================================

create or replace function public.reseau_company_keys(p_company text)
returns table (match_key text, organization_id uuid, organization_name text)
language sql stable security invoker
set search_path = pg_catalog, public, reseau, extensions
as $$
  with k as (select reseau.organization_match_key(left(coalesce(p_company, ''), 200)) as key),
  org as (
    select a.organization_id
    from reseau.organization_alias a, k
    where a.owner_id = (select auth.uid()) and a.match_key = k.key and k.key <> ''
  )
  select k.key, null::uuid, null::text from k
  where k.key <> '' and (select auth.uid()) is not null and not exists (select 1 from org)
  union all
  select a.match_key, o.id, o.name
  from org
  join reseau.organization o on o.id = org.organization_id and o.owner_id = (select auth.uid())
  join reseau.organization_alias a on a.organization_id = o.id and a.owner_id = (select auth.uid())
  order by 1
$$;

-- Cadence de recherche par compte (`rateLimit(sb, "chemins")`) : une recherche lit tout le Réseau.
do $$
begin
  if to_regclass('public.rate_limit_rule') is not null then
    insert into public.rate_limit_rule (scope, max_hits, window_seconds, note)
    values ('chemins', 240, 3600, 'Réseau : recherche de chemins vers une entreprise')
    on conflict (scope) do nothing;
  end if;
end $$;

revoke all on function public.reseau_company_keys(text) from public, anon;
grant execute on function public.reseau_company_keys(text) to authenticated;

notify pgrst, 'reload schema';

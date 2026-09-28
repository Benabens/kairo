-- =============================================================================
-- 020 — Trame : index manquants + RLS en initplan (renumérotée 018→020, 018 déjà prise ; APPLIQUÉE le 28/09 avec feu vert de Ben)
--
-- Rédigée le 27/09/2026 pendant la passe polish de Trame, à partir des
-- advisors de performance Supabase (projet ealoldcwufvzytyhonpi) :
--   • 3 clés étrangères du schéma `trame` sans index couvrant ;
--   • 8 politiques RLS `owner_id = auth.uid()` ré-évaluées à chaque ligne
--     (lint auth_rls_initplan) → `(select auth.uid())` les évalue une fois.
--
-- Strictement ADDITIVE : aucune table, aucune colonne, aucune donnée modifiée.
-- Idempotente : ré-exécutable. Kairo (`public`) n'est pas touché.
-- À appliquer par Ben, à la main, après relecture (SQL Editor ou CLI).
-- =============================================================================

-- Clés étrangères sans index (advisor unindexed_foreign_keys)
create index if not exists person_organization_owner_idx on trame.person_organization (owner_id);
create index if not exists person_link_owner_idx         on trame.person_link (owner_id);
create index if not exists reminder_fact_idx             on trame.reminder (fact_id) where fact_id is not null;

-- RLS : `auth.uid()` évalué une fois par requête au lieu d'une fois par ligne
-- (advisor auth_rls_initplan). Même sémantique, mêmes droits.
do $$
declare t text;
begin
  foreach t in array array[
    'person','organization','person_organization','fact',
    'interaction','person_link','reminder','organization_alias'
  ] loop
    execute format('drop policy if exists %I on trame.%I;', t || '_owner_all', t);
    execute format($f$
      create policy %I on trame.%I
        for all to authenticated
        using (owner_id = (select auth.uid()))
        with check (owner_id = (select auth.uid()));
    $f$, t || '_owner_all', t);
  end loop;
end
$$;

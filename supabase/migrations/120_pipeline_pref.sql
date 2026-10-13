-- =============================================================================
-- 120 — Pipeline : réglages du tableau, par compte (décisions de Ben du 13/10/2026 :
--       limite d'en-cours par colonne, colonnes repliées, couloirs).
--
-- Une ligne par compte, un objet JSON :
--
--   limits   : limite d'en-cours par colonne ({"interview": 4, "replied": null}).
--              Clé absente = la valeur par défaut de l'app ; null = aucune, choisi ;
--   collapsed: colonnes repliées en étiquette (["offer"]) ;
--   lanes    : couloirs — "none", "space" ou "priority" ;
--   laneOpen : couloirs ouverts ou fermés à la main ({"space:jobs": true}).
--
-- La forme est celle de l'app (`parsePipelinePrefs`, app/src/lib/pipeline-board.ts), qui
-- écarte à la lecture tout ce qu'elle ne connaît pas : la base ne garde ici que deux
-- garde-fous — un objet, et petit. Aucune donnée de candidature, aucun texte libre.
--
-- Lu et écrit par la personne seule, sous son jeton. Aucun worker n'y touche.
--
-- Suppose : tenancy (030-036). ADDITIVE : rien d'existant n'est touché. Rejouable.
-- Sans elle, l'app tourne : le tableau garde ses réglages par défaut et un changement
-- ne tient que le temps de la page (app/src/lib/pipeline-prefs.ts).
-- Retour arrière : supabase/rollback/120_pipeline_pref_down.sql.
-- =============================================================================

create table if not exists public.pipeline_pref (
  user_id    uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  prefs      jsonb not null default '{}'::jsonb
             constraint pipeline_pref_prefs_check check (
               jsonb_typeof(prefs) = 'object' and octet_length(prefs::text) <= 2048
             ),
  updated_at timestamptz not null default now()
);

comment on table public.pipeline_pref is
  'Pipeline : réglages du tableau d''un compte (limites d''en-cours, colonnes repliées, couloirs).';

alter table public.pipeline_pref enable row level security;
drop policy if exists pipeline_pref_own on public.pipeline_pref;
create policy pipeline_pref_own on public.pipeline_pref for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.pipeline_pref from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.pipeline_pref to authenticated;

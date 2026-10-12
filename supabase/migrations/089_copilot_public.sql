-- =============================================================================
-- 089 — Le copilote de candidature pour TOUS les comptes (décision de Ben, 12/10/2026).
--
--   1. Le verrou « propriétaire seulement » de la 072 (section 3) est levé : un compte
--      ouvre ses remplissages, dépose ses tâches, appaire son extension, écrit ses règles
--      de cases de consentement. Ce qui le tenait à ses seules données ne change pas :
--      la RLS `user_id = (select auth.uid())` de chaque table (080 → 087) et leurs gardes
--      (un remplissage ne se crée que sur SA candidature, une tâche que sur SON
--      remplissage, backend posé par la base : propriétaire → claude-cli, autres → sdk).
--   2. Le quota du plan compte des CANDIDATURES aidées par l'IA, pas des appels : le
--      registre `copilot_dossier` garde une ligne par (compte, candidature, mois), écrite
--      par le worker (service_role) à son premier appel payant. Le compte la lit, ne
--      l'écrit pas, et ne peut pas l'effacer en supprimant un remplissage ou une
--      candidature (pas de clé étrangère vers elles : le compteur survit).
--      Lu par scraper/copilot_worker.py (`_budget`) : au-delà du quota
--      (`apply_dossiers_per_month`, scoring/plans.py), le formulaire est rempli par les
--      règles seules — jamais refusé.
--
--   3. Cadence : la route qui ouvre un remplissage est maintenant publique — une règle
--      `copilot_batch` dans `rate_limit_rule` (071), lue par `rateLimit(sb, …)` côté app.
--      Sans la 071 (base de test partielle), rien n'est posé.
--   4. Un index pour la question que le worker pose toutes les une à trois secondes :
--      « un remplissage a-t-il bougé depuis quinze minutes ? ».
--
-- Suppose : 072 et 080 → 088 (dans cet ordre ou l'autre : chaque objet n'est touché que
-- s'il existe). ADDITIVE : rien de ce que fait le propriétaire ne change. Rejouable.
-- NE PAS rejouer la 072 après celle-ci : sa section 3 reposerait le verrou.
-- Retour arrière : supabase/rollback/089_copilot_public_down.sql.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Lever le verrou de la 072
-- -----------------------------------------------------------------------------
do $$
declare
  v_table text;
begin
  foreach v_table in array array[
    'copilot_run', 'copilot_batch', 'copilot_task', 'copilot_pairing',
    'copilot_field_outcome', 'attestation_choice', 'attestation_wording'
  ] loop
    if to_regclass('public.' || v_table) is not null then
      execute format('drop trigger if exists %I on public.%I', v_table || '_owner_only', v_table);
    end if;
  end loop;
end $$;
drop function if exists public.kairo_copilot_owner_only();

-- -----------------------------------------------------------------------------
-- 2. Registre des candidatures aidées par l'IA (quota du plan)
-- -----------------------------------------------------------------------------
create table if not exists public.copilot_dossier (
  user_id        uuid not null references auth.users(id) on delete cascade,
  -- Pas de clé étrangère : supprimer la candidature ne rend pas l'unité de quota.
  application_id uuid not null,
  -- Premier jour du mois (UTC) où la candidature a reçu son premier appel payant.
  month          date not null check (month = date_trunc('month', month)::date),
  created_at     timestamptz not null default now(),
  primary key (user_id, month, application_id)
);

alter table public.copilot_dossier enable row level security;
drop policy if exists copilot_dossier_own_read on public.copilot_dossier;
create policy copilot_dossier_own_read on public.copilot_dossier for select to authenticated
  using (user_id = (select auth.uid()));
revoke all on public.copilot_dossier from public, anon, authenticated;
grant select on public.copilot_dossier to authenticated;  -- écrire : le worker seulement
grant all on public.copilot_dossier to service_role;

-- -----------------------------------------------------------------------------
-- 3. Cadence d'ouverture des remplissages (par compte)
-- -----------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.rate_limit_rule') is not null then
    insert into public.rate_limit_rule (scope, max_hits, window_seconds, note)
    values ('copilot_batch', 60, 3600, 'Copilote : ouverture d''un remplissage (un clic par candidature)')
    on conflict (scope) do nothing;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 4. Le worker demande sans cesse « quelqu'un remplit-il ? » : les vivants, par date
-- -----------------------------------------------------------------------------
do $$
begin
  if to_regclass('public.copilot_run') is not null then
    create index if not exists copilot_run_live_idx on public.copilot_run (updated_at)
      where state in ('queued', 'opening', 'reading', 'resolving', 'filling', 'review');
  end if;
end $$;

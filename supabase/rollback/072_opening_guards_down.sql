-- Retour arrière de la migration 072 (garde-fous d'ouverture). Rejouable.
--
-- Rien n'est perdu : les exigences vidées par la 072 (section 1) sont une donnée dérivée,
-- recalculée par `requirements.py` ; ce fichier ne les restaure pas.
--
-- JALON S4 DU COPILOTE (ouverture aux autres comptes) : n'exécuter QUE la section 3.

-- 3. Copilote : lever le verrou « propriétaire seulement »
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

-- 2. Bornes du profil et des offres privées
drop trigger if exists profile_bounds on public.profile;
drop function if exists public.kairo_profile_bounds();
drop trigger if exists opportunity_private_bounds on public.opportunity;
drop function if exists public.kairo_private_offer_bounds();
drop function if exists public.kairo_private_offer_cap();

-- 1. Catalogue : la fonction de la 070, telle quelle (une offre qui s'ouvre garde ses exigences)
create or replace function public.kairo_opportunity_owner_only()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.added_by is not null then
    return new;
  end if;
  if tg_op = 'UPDATE' and (new.source is distinct from old.source or old.added_by is not null) then
    new.owner_only := not public.kairo_source_is_public(new.source);
  else
    new.owner_only := new.owner_only or not public.kairo_source_is_public(new.source);
  end if;
  return new;
end $$;
revoke all on function public.kairo_opportunity_owner_only() from public, anon, authenticated;

-- 4. Hygiène : `search_path` rendu à la session (état d'avant)
alter function public.touch_updated_at() reset search_path;
do $$
begin
  if to_regprocedure('public.apply_job_daily_cap()') is not null then
    alter function public.apply_job_daily_cap() reset search_path;
  end if;
  if to_regprocedure('public.copilot_task_daily_cap()') is not null then
    alter function public.copilot_task_daily_cap() reset search_path;
  end if;
end $$;

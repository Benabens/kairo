-- =============================================================================
-- 036 — Plusieurs comptes, étape C2 : les colonnes personnelles quittent le
--       catalogue (06/10/2026). Contrat : docs/TENANCY.md § 3 et § 8.
--
-- NON ADDITIVE et DESTRUCTIVE : sauvegarde (pg_dump) AVANT. À appliquer après la
-- 035, quand plus rien ne lit ces colonnes (elles ne sont plus tenues à jour depuis
-- la bascule du code). Leur contenu vit dans `opportunity_user` depuis la 031 :
-- la migration le VÉRIFIE avant de supprimer et s'arrête au moindre manque.
-- Retour arrière : supabase/rollback/036_drop_legacy_personal_down.sql recrée les
-- colonnes et y recopie les lectures de Ben.
-- =============================================================================

do $$
declare
  v_missing bigint;
begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'opportunity' and column_name = 'score') then
    return;  -- déjà appliquée
  end if;
  if exists (select 1 from pg_trigger where tgname = 'opportunity_mirror_legacy_personal') then
    raise exception '036 : la 035 n''est pas appliquée (miroir de transition encore en place)';
  end if;
  execute $sql$
    select count(*)
    from public.opportunity o
    where (o.score is not null or o.score_reason is not null or o.score_version is not null
           or o.rule_action is not null or o.rule_flags <> '{}'
           or o.fit_verdict is not null or o.fit_gaps is not null or o.skill_gaps is not null
           or o.alerted_at is not null)
      and (o.added_by is null or o.added_by = public.kairo_owner_id())
      and not exists (select 1 from public.opportunity_user ou
                      where ou.opportunity_id = o.id and ou.user_id = public.kairo_owner_id())
  $sql$ into v_missing;
  if v_missing > 0 then
    raise exception '036 : % offre(s) portent une lecture de Ben absente d''opportunity_user — rien n''est supprimé', v_missing;
  end if;

  alter table public.opportunity
    drop column score,
    drop column score_reason,
    drop column score_version,
    drop column rule_action,
    drop column rule_flags,
    drop column fit_verdict,
    drop column fit_gaps,
    drop column skill_gaps,
    drop column alerted_at;
end $$;

notify pgrst, 'reload schema';

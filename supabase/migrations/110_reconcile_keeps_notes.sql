-- =============================================================================
-- 110 — Réconciliation : la note d'une offre ajoutée à la main ne se perd plus
--
-- Incident du 12/10/2026 (quatre offres Millennium). La 097 gardait la lecture que le compte
-- avait déjà sur l'offre du catalogue, « faite sur le texte complet ». Or l'ingestion pose
-- cette lecture AVANT toute notation, avec le seul verdict des règles (`rule_action`, pas de
-- note) : la lecture de l'offre privée, qui portait la note, n'était donc pas déplacée, et
-- la suppression de l'offre privée l'emportait en cascade. Le journal des fusions ne la
-- gardait pas non plus : il copie `opportunity`, la note vit dans `opportunity_user`.
--
-- Ce qui change dans kairo_reconcile_private_offers :
--   · la lecture du catalogue reste la référence, mais ce qu'elle n'a pas, celle de l'offre
--     privée le lui donne : la note (si elle n'en a aucune — le 0 des règles n'en est pas
--     une), l'éligibilité (si elle n'a jamais été calculée), l'alerte déjà envoyée. Une note
--     n'est jamais remplacée par du vide.
--   · une note reprise est marquée « à recalculer » (`rank_version` vide, 092) : elle a été
--     donnée sur l'offre privée, la faisabilité se rejoue sur les faits de l'annonce (rerank.py).
--   · `opportunity_merge_log.private_reading` : la lecture telle qu'elle était, pour rétablir.
--
-- PRÉREQUIS : 092 (`base_score`, `rank_version`) et 097. ADDITIVE.
-- Retour arrière : supabase/rollback/110_reconcile_keeps_notes_down.sql.
-- =============================================================================

do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'opportunity_user' and column_name = 'rank_version'
  ) then
    raise exception '110 : opportunity_user.rank_version manque — appliquer d''abord la migration 092';
  end if;
  if to_regclass('public.opportunity_merge_log') is null then
    raise exception '110 : opportunity_merge_log manque — appliquer d''abord la migration 097';
  end if;
end $$;

alter table public.opportunity_merge_log add column if not exists private_reading jsonb;

comment on column public.opportunity_merge_log.private_reading is
  'La lecture du compte sur l''offre privée au moment de la fusion (note, éligibilité) ; NULL : il n''en avait pas.';

-- -----------------------------------------------------------------------------
-- Une lecture porte-t-elle une VRAIE note ? Même lecture que le scraper : une note d'intérêt,
-- ou une note d'avant le classement (`ranking.interest`, scraper/scoring/ranking.py) ; le 0
-- d'une copie cachée jamais notée n'en est pas une, le 0 des règles non plus
-- (`db._has_reusable_score` : raison « [écarté par règles] … » — une vraie note survit à une
-- offre écartée par les règles, dont le verdict `rule_action` reste).
-- -----------------------------------------------------------------------------
create or replace function public.kairo_reading_is_noted(
  p_score int, p_score_reason text, p_base_score int, p_base_reason text, p_rank_version text
) returns boolean
language sql
immutable
set search_path = ''
as $$
  select (p_base_score is not null or (p_rank_version is null and p_score is not null))
     and not (coalesce(p_base_score, p_score) = 0
              and coalesce(p_base_reason, p_score_reason, '') like '[écarté par règles]%');
$$;
revoke all on function public.kairo_reading_is_noted(int, text, int, text, text) from public, anon, authenticated;
grant execute on function public.kairo_reading_is_noted(int, text, int, text, text) to service_role;

create or replace function public.kairo_reconcile_private_offers(
  p_user  uuid default null,
  p_apply boolean default false
)
returns table (private_id uuid, catalogue_id uuid, account uuid, action text)
language plpgsql
set search_path = ''
as $$
declare
  v_pair  record;
  v_owner uuid := public.kairo_owner_id();
begin
  for v_pair in
    select p.id as private_id, p.added_by as account, p.url_key, c.id as catalogue_id
    from public.opportunity p
    cross join lateral (
      -- L'offre du catalogue que ce compte voit pour cette annonce. `url_key` reconnaît
      -- l'annonce ; si la ligne trouvée est une copie cachée (`duplicate_of`, 091), c'est la
      -- ligne GARDÉE de son groupe qui reçoit la candidature — la version directe quand il y
      -- en a une. La visibilité se juge sur cette ligne-là. S'il y en a plusieurs : une ligne
      -- visible d'abord, une page carrière avant une reprise, puis la plus récemment vue.
      select k.id
      from public.opportunity o
      join public.opportunity k on k.id = coalesce(o.duplicate_of, o.id)
      where o.added_by is null
        and k.added_by is null
        and o.url_key = p.url_key
        and (not k.owner_only or p.added_by = v_owner)
      order by (o.duplicate_of is not null), k.owner_only, o.scraped_at desc, o.id
      limit 1
    ) c
    where p.added_by is not null
      and p.url_key is not null
      and (p_user is null or p.added_by = p_user)
    order by p.added_by, p.id
  loop
    private_id := v_pair.private_id;
    catalogue_id := v_pair.catalogue_id;
    account := v_pair.account;

    if exists (
      select 1 from public.application a
      where a.user_id = v_pair.account and a.opportunity_id = v_pair.catalogue_id
    ) and exists (
      select 1 from public.application a
      where a.user_id = v_pair.account and a.opportunity_id = v_pair.private_id
    ) then
      action := 'laissée : le compte suit déjà les deux offres';
      return next;
      continue;
    end if;

    action := case when p_apply then 'reliée' else 'à relier' end;
    if p_apply then
      insert into public.opportunity_merge_log (user_id, private_id, catalogue_id, url_key, private_row, private_reading)
      select v_pair.account, v_pair.private_id, v_pair.catalogue_id, v_pair.url_key, to_jsonb(p),
             (select to_jsonb(ou) - 'user_id' - 'opportunity_id'
              from public.opportunity_user ou
              where ou.user_id = v_pair.account and ou.opportunity_id = v_pair.private_id)
      from public.opportunity p where p.id = v_pair.private_id;

      insert into public.activity (application_id, user_id, type, content)
      select a.id, a.user_id, 'note',
             'Offre reliée à l''annonce de la page carrière (même adresse) : description et dates à jour.'
      from public.application a
      where a.user_id = v_pair.account and a.opportunity_id = v_pair.private_id;

      update public.application a
         set opportunity_id = v_pair.catalogue_id
       where a.user_id = v_pair.account and a.opportunity_id = v_pair.private_id;

      -- La lecture du compte suit l'offre, sauf s'il en a déjà une sur celle du catalogue…
      update public.opportunity_user ou
         set opportunity_id = v_pair.catalogue_id
       where ou.user_id = v_pair.account and ou.opportunity_id = v_pair.private_id
         and not exists (
           select 1 from public.opportunity_user kept
           where kept.user_id = v_pair.account and kept.opportunity_id = v_pair.catalogue_id);

      -- … auquel cas celle du catalogue reste, complétée de ce qu'elle n'a pas (« a une
      -- note » : kairo_reading_is_noted, plus haut).
      update public.opportunity_user kept
         set score         = src.score,
             score_reason  = src.score_reason,
             score_version = src.score_version,
             base_score    = coalesce(src.base_score, src.score),
             base_reason   = coalesce(src.base_reason, src.score_reason),
             rank_version  = null,
             rank_flags    = '{}'::text[]
        from public.opportunity_user src
       where kept.user_id = v_pair.account and kept.opportunity_id = v_pair.catalogue_id
         and src.user_id = v_pair.account and src.opportunity_id = v_pair.private_id
         and not public.kairo_reading_is_noted(kept.score, kept.score_reason, kept.base_score, kept.base_reason, kept.rank_version)
         and public.kairo_reading_is_noted(src.score, src.score_reason, src.base_score, src.base_reason, src.rank_version);

      update public.opportunity_user kept
         set fit_verdict    = src.fit_verdict,
             fit_gaps       = src.fit_gaps,
             skill_gaps     = src.skill_gaps,
             fit_checked_at = src.fit_checked_at
        from public.opportunity_user src
       where kept.user_id = v_pair.account and kept.opportunity_id = v_pair.catalogue_id
         and src.user_id = v_pair.account and src.opportunity_id = v_pair.private_id
         and kept.fit_checked_at is null and src.fit_checked_at is not null;

      update public.opportunity_user kept
         set alerted_at = src.alerted_at
        from public.opportunity_user src
       where kept.user_id = v_pair.account and kept.opportunity_id = v_pair.catalogue_id
         and src.user_id = v_pair.account and src.opportunity_id = v_pair.private_id
         and kept.alerted_at is null and src.alerted_at is not null;

      delete from public.opportunity p where p.id = v_pair.private_id;
    end if;
    return next;
  end loop;
end $$;

revoke all on function public.kairo_reconcile_private_offers(uuid, boolean) from public, anon, authenticated;
grant execute on function public.kairo_reconcile_private_offers(uuid, boolean) to service_role;

comment on function public.kairo_reconcile_private_offers(uuid, boolean) is
  'Relie les offres ajoutées à la main à l''offre du catalogue de même clé d''annonce (essai à blanc par défaut). Une note du compte n''est jamais perdue (110).';

notify pgrst, 'reload schema';

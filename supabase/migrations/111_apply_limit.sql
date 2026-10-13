-- =============================================================================
-- 111 — Le plafond de candidatures qu'un employeur énonce dans son annonce
--
-- Test réel du 13/10/2026 : les 4 offres Millennium attendaient dans la file « À envoyer »
-- alors que l'annonce dit « you may submit a maximum of 2 applications ». Kairo l'ignorait.
--
--   opportunity.apply_limit        N : le nombre de candidatures que l'employeur accepte
--   opportunity.apply_limit_quote  la phrase de l'annonce qui le dit, mot pour mot
--
-- Un FAIT de l'annonce, valable pour tous les comptes (comme `signals`, 091) : lu par des
-- règles dans son texte (scraper/apply_limits.py — aucun modèle), écrit par le service seul.
-- La règle du projet « rien d'inventé : citation vérifiée, sinon jeté » est tenue ICI aussi :
--   · un plafond ne s'écrit qu'avec sa citation, et la citation doit être dans la description ;
--   · quand le texte de l'annonce change et ne porte plus la phrase, le plafond tombe.
--
-- Lecture : tout compte qui voit l'offre (RLS inchangée, droit de lecture par colonne). La vue
-- `my_opportunity` n'est PAS touchée : l'app lit ces deux colonnes à part, pour sa file.
--
-- ADDITIVE, ré-exécutable. Le code marche sans elle (aucun plafond connu, rien n'est refusé).
-- Retour arrière : supabase/rollback/111_apply_limit_down.sql.
-- =============================================================================

alter table public.opportunity add column if not exists apply_limit       int;
alter table public.opportunity add column if not exists apply_limit_quote text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'opportunity_apply_limit_check') then
    alter table public.opportunity add constraint opportunity_apply_limit_check check (
      (apply_limit is null and apply_limit_quote is null)
      or (apply_limit between 1 and 10
          and char_length(apply_limit_quote) between 1 and 300)
    );
  end if;
end $$;

comment on column public.opportunity.apply_limit is
  'Nombre de candidatures que l''employeur accepte, d''après son annonce (scraper/apply_limits.py). NULL : l''annonce n''en dit rien de sûr.';
comment on column public.opportunity.apply_limit_quote is
  'La phrase de l''annonce qui énonce apply_limit, mot pour mot — toujours présente dans description (garde opportunity_apply_limit_guard).';

-- -----------------------------------------------------------------------------
-- Garde : la citation est la preuve, et seul le service l'écrit. SECURITY INVOKER (aucune
-- lecture hors de la ligne).
-- -----------------------------------------------------------------------------
create or replace function public.opportunity_apply_limit_guard() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_set boolean := tg_op = 'INSERT'
                   or new.apply_limit is distinct from old.apply_limit
                   or new.apply_limit_quote is distinct from old.apply_limit_quote;
begin
  -- La moitié d'un plafond n'en est pas un.
  if new.apply_limit is null or new.apply_limit_quote is null then
    new.apply_limit := null;
    new.apply_limit_quote := null;
    return new;
  end if;
  -- Écrit par le service seul : un compte (jeton d'une personne) ne pose pas de plafond, même
  -- sur sa propre offre ajoutée à la main — la file et le serveur s'y fient pour retenir.
  if v_set and (select auth.uid()) is not null then
    raise exception using errcode = '42501',
      message = 'Le plafond de candidatures d''une annonce n''est écrit que par le service.';
  end if;
  if position(new.apply_limit_quote in coalesce(new.description, '')) > 0 then
    return new;
  end if;
  if v_set then
    raise exception using errcode = 'P0001',
      message = 'Plafond de candidatures refusé : sa citation n''est pas dans le texte de l''annonce.';
  end if;
  -- Le texte de l'annonce a changé et ne porte plus la phrase : le plafond n'est plus prouvé.
  new.apply_limit := null;
  new.apply_limit_quote := null;
  return new;
end $$;
revoke all on function public.opportunity_apply_limit_guard() from public, anon, authenticated;

drop trigger if exists opportunity_apply_limit_guard on public.opportunity;
create trigger opportunity_apply_limit_guard
  before insert or update of description, apply_limit, apply_limit_quote on public.opportunity
  for each row execute function public.opportunity_apply_limit_guard();

-- Lecture par colonne, comme les autres faits du catalogue lus par l'app (docs/TENANCY.md).
grant select (apply_limit, apply_limit_quote) on public.opportunity to authenticated;

-- La file et le serveur du copilote cherchent les annonces plafonnées d'un employeur.
create index if not exists opportunity_apply_limit_idx on public.opportunity (company) where apply_limit is not null;

notify pgrst, 'reload schema';

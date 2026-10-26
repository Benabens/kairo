-- =============================================================================
-- 151 — Le délai de recandidature qu'un employeur énonce dans son annonce
--
-- Idée de Ben (16 et 20/10/2026) : « si on ne peut postuler que tous les 6 mois, là ça fait
-- 6 mois, c'est bon ». Phrases réelles du catalogue (20/10) :
--   Optiver  « […] in the past 8 months, please note that you are not yet eligible to reapply. »
--   Figma    « […] within 90 days of receiving a rejection. »
--   IMC      « […] you may reapply when the next recruitment season begins in 2027. »
--
--   opportunity.reapply_wait   le délai, en durée ISO 8601 (P90D, P4W, P8M, P1Y) ; NULL avec une
--                              citation : une RÈGLE DE SAISON (« one application per role each
--                              year ») — elle n'a pas de date, la personne juge
--   opportunity.reapply_quote  la phrase de l'annonce qui le dit, mot pour mot
--
-- Un FAIT de l'annonce, valable pour tous les comptes (comme `apply_limit`, 111) : lu par des
-- règles dans son texte (scraper/reapply_delays.py — aucun modèle), écrit par le service seul.
-- « Rien d'inventé : citation vérifiée, sinon jeté » est tenu ICI aussi :
--   · un délai ne s'écrit qu'avec sa citation, et la citation doit être dans la description ;
--   · quand le texte de l'annonce change et ne porte plus la phrase, le délai tombe.
--
-- AUCUN effet sur la note ni le classement (décision de Ben du 20/10) : seuls l'historique par
-- entreprise, la file « À envoyer » et le copilote le lisent (app/src/lib/company-history.ts).
-- Lecture : tout compte qui voit l'offre (droit de lecture par colonne). `my_opportunity` n'est
-- PAS touchée : l'app lit ces deux colonnes à part.
--
-- ADDITIVE, ré-exécutable. Le code marche sans elle (aucun délai connu, rien n'est demandé).
-- Retour arrière : supabase/rollback/151_reapply_wait_down.sql.
-- =============================================================================

alter table public.opportunity add column if not exists reapply_wait  text;
alter table public.opportunity add column if not exists reapply_quote text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'opportunity_reapply_check') then
    alter table public.opportunity add constraint opportunity_reapply_check check (
      -- Un délai sans sa phrase n'en est pas un ; une phrase seule est une règle de saison.
      (reapply_wait is null or reapply_quote is not null)
      and (reapply_quote is null or char_length(reapply_quote) between 1 and 300)
      -- Bornes : 730 jours, 104 semaines, 36 mois, 3 ans (scraper/reapply_delays.py).
      and (reapply_wait is null or reapply_wait ~ (
        '^P(([1-9][0-9]?|[1-6][0-9][0-9]|7[0-2][0-9]|730)D'
        || '|([1-9][0-9]?|10[0-4])W|([1-9]|[12][0-9]|3[0-6])M|[1-3]Y)$'))
    );
  end if;
end $$;

comment on column public.opportunity.reapply_wait is
  'Délai de recandidature énoncé par l''annonce, durée ISO 8601 (scraper/reapply_delays.py). NULL avec reapply_quote : règle de saison, sans date.';
comment on column public.opportunity.reapply_quote is
  'La phrase de l''annonce qui énonce le délai ou la règle de saison, mot pour mot — toujours présente dans description (garde opportunity_reapply_guard).';

-- -----------------------------------------------------------------------------
-- Garde : la citation est la preuve, et seul le service l'écrit. SECURITY INVOKER (aucune
-- lecture hors de la ligne). Même garde que le plafond de candidatures (111).
-- -----------------------------------------------------------------------------
create or replace function public.opportunity_reapply_guard() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_set boolean := tg_op = 'INSERT'
                   or new.reapply_wait is distinct from old.reapply_wait
                   or new.reapply_quote is distinct from old.reapply_quote;
begin
  if new.reapply_quote is null then
    new.reapply_wait := null;
    return new;
  end if;
  -- Écrit par le service seul : un compte (jeton d'une personne) ne pose pas de délai sur une
  -- annonce — le sien se note sur l'entreprise (`company_reapply`, migration 150).
  if v_set and (select auth.uid()) is not null then
    raise exception using errcode = '42501',
      message = 'Le délai de recandidature d''une annonce n''est écrit que par le service.';
  end if;
  if position(new.reapply_quote in coalesce(new.description, '')) > 0 then
    return new;
  end if;
  if v_set then
    raise exception using errcode = 'P0001',
      message = 'Délai de recandidature refusé : sa citation n''est pas dans le texte de l''annonce.';
  end if;
  -- Le texte de l'annonce a changé et ne porte plus la phrase : le délai n'est plus prouvé.
  new.reapply_wait := null;
  new.reapply_quote := null;
  return new;
end $$;
revoke all on function public.opportunity_reapply_guard() from public, anon, authenticated;

drop trigger if exists opportunity_reapply_guard on public.opportunity;
create trigger opportunity_reapply_guard
  before insert or update of description, reapply_wait, reapply_quote on public.opportunity
  for each row execute function public.opportunity_reapply_guard();

-- Lecture par colonne, comme les autres faits du catalogue lus par l'app (docs/TENANCY.md).
grant select (reapply_wait, reapply_quote) on public.opportunity to authenticated;

notify pgrst, 'reload schema';

-- =============================================================================
-- 090 — Faisabilité, étape 1 : ce que le profil d'un compte dit de sa mobilité et
--       de ses langues (12/10/2026). Contrat : docs/RANKING.md.
--
-- ADDITIVE et compatible avec le code en prod. Trois colonnes sur `profile`, vides
-- par défaut : un champ vide éteint SA règle (aucun effet sur le classement).
--
--   work_countries   pays où le compte travaille sans visa. Codes ISO-2, ou le groupe
--                    « EU » (Union européenne + EEE) ;
--   visa_countries   pays où il partirait avec un visa sponsorisé (forte pénalité,
--                    levée si l'annonce dit sponsoriser). Tout autre pays, quand
--                    work_countries est renseigné, est « hors zone » ;
--   languages        langues parlées, codes ISO 639-1 (fr, en, de…).
--
-- Le niveau d'études (`study_level`, 030) et les lieux souhaités (`locations`, 001)
-- existent déjà. Ces champs ne partent dans AUCUN prompt : seul le calcul déterministe
-- (scraper/scoring/feasibility.py) les lit. Lecture et écriture par le compte lui-même
-- (politique `profile_own`, 033) ; les workers lisent en service_role.
--
-- Ré-exécutable. Retour arrière : supabase/rollback/090_profile_feasibility_down.sql.
-- =============================================================================

alter table public.profile add column if not exists work_countries text[] not null default '{}';
alter table public.profile add column if not exists visa_countries text[] not null default '{}';
alter table public.profile add column if not exists languages      text[] not null default '{}';

comment on column public.profile.work_countries is
  'Pays où le compte travaille sans visa : codes ISO-2 ou groupe EU (UE + EEE). Vide = règle du lieu éteinte.';
comment on column public.profile.visa_countries is
  'Pays où le compte partirait avec un visa sponsorisé (codes ISO-2). Ailleurs = hors zone.';
comment on column public.profile.languages is
  'Langues parlées, codes ISO 639-1. Vide = règle de la langue éteinte.';

-- Forme et nombre : des codes, jamais du texte libre (rien ici n'entre dans un prompt,
-- mais un compte écrit aussi sans passer par le formulaire). Vaut pour tous les comptes.
create or replace function public.kairo_profile_feasibility_bounds()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(cardinality(new.work_countries), 0) > 80
     or coalesce(cardinality(new.visa_countries), 0) > 80
     or coalesce(cardinality(new.languages), 0) > 30 then
    raise exception using errcode = '23514',
      message = 'Trop de pays ou de langues dans le profil.';
  end if;
  if exists (
       select 1
         from unnest(coalesce(new.work_countries, '{}') || coalesce(new.visa_countries, '{}')) as t(code)
        where t.code !~ '^[A-Z]{2,3}$') then
    raise exception using errcode = '23514',
      message = 'Pays attendu sous forme de code (FR, CH, US…) ou du groupe EU.';
  end if;
  if exists (
       select 1 from unnest(coalesce(new.languages, '{}')) as t(code)
        where t.code !~ '^[a-z]{2,3}$') then
    raise exception using errcode = '23514',
      message = 'Langue attendue sous forme de code (fr, en, de…).';
  end if;
  return new;
end $$;

revoke all on function public.kairo_profile_feasibility_bounds() from public, anon, authenticated;

drop trigger if exists profile_feasibility_bounds on public.profile;
create trigger profile_feasibility_bounds
  before insert or update of work_countries, visa_countries, languages on public.profile
  for each row execute function public.kairo_profile_feasibility_bounds();

notify pgrst, 'reload schema';

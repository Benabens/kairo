-- =============================================================================
-- 115 — Copilote : réponses retenues (décision de Ben du 13/10/2026, après le premier
--       vrai envoi : « il devine au lieu de demander »).
--
-- Le copilote ne devine plus un fait sur la personne (une date, un mois, une école, comment
-- elle a connu l'entreprise, un bureau préféré) : il le lui demande. Ce qu'elle répond dans
-- le panneau, et demande de garder (« Retenir pour mes prochaines candidatures »), vit ici —
-- une ligne par question :
--
--   question    : la question, normalisée (clé de la ligne, posée par l'app) ;
--   label       : son libellé tel qu'elle l'a lu (montré dans Réglages › Réponses retenues) ;
--   value       : sa réponse — un texte, ou une liste de textes (choix multiple) ;
--   options     : la liste du formulaire à ce moment-là (null : un champ libre). Une option
--                 choisie dans une liste n'est pas prise pour le fait lui-même ;
--   scope       : '' = vaut pour toutes ses candidatures ; sinon l'employeur à qui la réponse
--                 est propre (« As-tu déjà travaillé chez nous ? », une question qui le nomme) ;
--   profile_key : le fait de son profil que la question demandait, s'il y en avait un
--                 (`education.graduation_month`…) : la réponse le complète là où le profil est
--                 muet (scraper/apply/retained.py). Jamais une section sensible.
--
-- Lu par les workers du copilote (service_role, lecture seule) ; écrit par la personne seule,
-- sous son jeton. Ce qui n'y entre JAMAIS, refusé par la base elle-même : une question de
-- diversité ou de droit au travail — ces réponses-là ne vivent que chiffrées
-- (apply_profile_secret, migration 050) et ne se règlent que dans Réglages.
--
-- Suppose : tenancy (030-036). ADDITIVE : rien d'existant n'est touché. Rejouable.
-- Retour arrière : supabase/rollback/115_copilot_answer_down.sql.
-- =============================================================================

create table if not exists public.copilot_answer (
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  scope       text not null default '' check (char_length(scope) <= 120),
  question    text not null check (char_length(question) between 1 and 500),
  label       text not null
              constraint copilot_answer_label_check check (
                char_length(label) between 1 and 500
                -- Diversité, identité, droit au travail : jamais en clair ici. LE MÊME motif que
                -- l'app (NEVER_RETAINED, app/src/lib/copilot.ts) et le cerveau (_RX_NEVER_KEPT,
                -- scraper/apply/retained.py) : scraper/tests/test_copilot_asks.py les compare.
                and label !~* '(authori[sz]|eligib\w* to work|(right|permit|permission|permitted|allowed|entitled) to work|legally (able|eligible|entitled|permitted|allowed)|work (permit|visa|status)|sponsor|\mvisa\M|citizen|nationalit|immigra|asylum|refugee|green card|residen(ce|cy|t) (permit|status)|permanent resident|passport|national id|social security|\mgender\M|\msexe?\M|pronoun|\m(fe)?male\M|\m(wo)?m[ae]n\M|non[- ]binary|transgender|lgbt|orientation|\mrace\M|ethnic|hispanic|latin[oax]\M|person of colou?r|minorit|underrepresent|\midentify as\M|veteran|military|disabilit|handicap|religio|marital|date of birth|birth ?date|\mage\M|pregnan|criminal|convict|felon|\meeo\M)'
              ),
  value       jsonb not null
              constraint copilot_answer_value_check check (
                octet_length(value::text) <= 4096
                and (
                  (jsonb_typeof(value) = 'string' and char_length(value #>> '{}') between 1 and 2000)
                  or (
                    jsonb_typeof(value) = 'array'
                    and jsonb_array_length(value) between 1 and 50
                    and not jsonb_path_exists(value, '$[*] ? (@.type() != "string")')
                  )
                )
              ),
  options     jsonb check (
                options is null
                or (jsonb_typeof(options) = 'array' and octet_length(options::text) <= 65536)
              ),
  profile_key text
              constraint copilot_answer_profile_key_check check (
                profile_key is null
                or profile_key ~ '^(education|employment|application)\.[a-z_]{1,40}$'
              ),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (user_id, scope, question)
);

comment on table public.copilot_answer is
  'Copilote : réponses que la personne a demandé de retenir pour ses prochaines candidatures. Jamais une réponse sensible (diversité, droit au travail).';

alter table public.copilot_answer enable row level security;
drop policy if exists copilot_answer_own on public.copilot_answer;
create policy copilot_answer_own on public.copilot_answer for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- Écrit sous le jeton de la personne seulement ; lu par les workers (ils remplissent avec).
revoke all on public.copilot_answer from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.copilot_answer to authenticated;
grant select on public.copilot_answer to service_role;

-- -----------------------------------------------------------------------------
-- Pas un espace de stockage libre : 500 réponses par compte au plus.
-- -----------------------------------------------------------------------------
create or replace function public.copilot_answer_cap()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Remplacer une réponse déjà là n'ajoute rien : ce déclencheur part aussi pour un
  -- « insert … on conflict do update » (c'est ce que fait l'app), il ne doit pas le refuser.
  if exists (
    select 1 from public.copilot_answer a
     where a.user_id = new.user_id and a.scope = new.scope and a.question = new.question
  ) then
    return new;
  end if;
  if (select count(*) from public.copilot_answer a where a.user_id = new.user_id) >= 500 then
    raise exception 'copilot_answer : 500 réponses retenues au plus par compte'
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

revoke all on function public.copilot_answer_cap() from public, anon, authenticated;

drop trigger if exists copilot_answer_cap on public.copilot_answer;
create trigger copilot_answer_cap
  before insert on public.copilot_answer
  for each row execute function public.copilot_answer_cap();

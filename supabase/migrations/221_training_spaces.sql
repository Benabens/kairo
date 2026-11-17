-- =============================================================================
-- 221 — Entretiens v2 : trois espaces, moteur d'entraînement, veille compétences, ajouts de
-- préparation (16/11/2026, brief Cowork « entretiens-v2 », plan `docs/plans/entretiens-v2.md`).
--
--   A. interview_exercise.space   l'Espace d'une question : technique · fit · code. Une RÈGLE
--                                 écrite (`interview_exercise_space_rule`, ci-dessous) le pose à
--                                 chaque écriture, quel que soit le chemin (app, MCP, import) ;
--                                 la personne peut déplacer une question (`space_by = 'person'`,
--                                 jamais réécrit par la règle). Les questions existantes sont
--                                 rangées ici même.
--   B. training_review            le journal des PASSAGES (append-only) : une note 1-4, un
--                                 retour court, et la mémoire FSRS-6 qui en sort (stabilité,
--                                 difficulté, jour de retour), calculée par le moteur de l'app
--                                 (`app/src/lib/training/fsrs.ts`, copie dans le MCP). L'état
--                                 d'une question = son dernier passage ; annuler une note =
--                                 supprimer ce passage. Une question = un exercice du compte OU
--                                 une question vue en vrai du catalogue public (`real_key`).
--   C. skill_post                 les fiches de veille (Leviers › Veille compétences) : résumé,
--                                 compétences citées, source, date.
--   D. prep_entry                 les ajouts de préparation d'un compte (entreprise × tour).
--                                 « official » exige une source datée ; que ce domaine soit
--                                 officiel, l'app et le MCP le vérifient contre la fiche de
--                                 l'entreprise (le catalogue vit dans le code).
--
-- CONFIDENTIALITÉ : tout est au compte seul (RLS `user_id = (select auth.uid())`), verrou du
-- paywall (140, 170), ni visiteur ni worker. Un passage appartient toujours au compte de sa
-- question (clé étrangère composée). Garde-fous d'abus : 50 000 passages, 2 000 fiches de
-- veille, 500 ajouts de préparation par compte.
--
-- Suppose : tenancy (030-036), paywall (140), entretiens (142), banque (195). ADDITIVE : une
-- colonne remplie par la base, trois tables. Rejouable. Le code en prod avant elle ne lit rien de
-- neuf ; l'app d'après lit `space` et dit « pas encore disponible » si une table manque.
-- Retour arrière : supabase/rollback/221_training_spaces_down.sql.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- A. L'espace d'une question
-- -----------------------------------------------------------------------------
alter table public.interview_exercise add column if not exists space text
  constraint interview_exercise_space_check check (space in ('technique', 'fit', 'code'));
alter table public.interview_exercise add column if not exists space_by text not null default 'rule'
  constraint interview_exercise_space_by_check check (space_by in ('rule', 'person'));

comment on column public.interview_exercise.space is
  'Espace (221) : technique · fit · code. Posé par interview_exercise_space_rule tant que space_by = rule ; la personne peut le déplacer (space_by = person).';

-- La règle, dans cet ordre :
--   1. CODE : un exercice à coder — du matériau de code (signature, code de départ, tests) ou un
--      format de code (« code », « implémentation », « débogage », une plateforme de code), sauf
--      un format oral (« question orale », « lecture de code » : on lit, on répond à voix haute) ;
--   2. FIT : une question sur la personne — les mots de la règle « Fit / comportemental » de
--      `lib/questions/tags.ts` (et quelques autres) dans le titre, le format ou la consigne
--      orale, ou un entretien comportemental ;
--   3. TECHNIQUE : tout le reste (concepts, probas, estimation, system design, questions sur les
--      projets, épreuves non codées d'un test en ligne).
create or replace function public.interview_exercise_space_rule(
  p_kind text, p_format text, p_title text, p_oral_prompt text,
  p_signature text, p_starter_code text, p_tests text
) returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when coalesce(p_format, '') !~* '(question orale|lecture de code|\moral\M)'
     and (coalesce(btrim(p_signature), '') <> ''
          or coalesce(btrim(p_starter_code), '') <> ''
          or coalesce(btrim(p_tests), '') <> ''
          or coalesce(p_format, '') ~* '(\mcode\M|impl[ée]ment|d[ée]bog|\mdebug|leetcode|hackerrank|codesignal|codility|coderpad)')
      then 'code'
    when p_kind = 'behavioral'
      or concat_ws(' ', p_title, p_format, p_oral_prompt) ~* (
           'introduce yourself|tell me about yourself|pr[ée]sente[- ]toi|parle[- ]moi de toi|skill ?sets?'
        || '|why (do you want|this|our|us|should we)\M|pourquoi (nous|cette|ce poste|devrions)'
        || '|motivation|strengths?|weakness|qualit[ée]s? et d[ée]fauts?|teamwork|travail d.[ée]quipe'
        || '|conflict|conflit|leadership|tell me about a time|a time (when|you)|raconte[- ]moi une fois'
        || '|une situation o[uù]|greatest (achievement|challenge)|where do you see yourself|o[uù] te vois[- ]tu'
         )
      then 'fit'
    else 'technique'
  end
$$;

revoke all on function public.interview_exercise_space_rule(text, text, text, text, text, text, text) from public, anon;
-- Appelée par le déclencheur sous le rôle qui écrit (session de la personne, ou un worker).
grant execute on function public.interview_exercise_space_rule(text, text, text, text, text, text, text) to authenticated, service_role;

-- Pose l'espace par la règle, sauf quand la personne l'a choisi (space_by = 'person' avec un
-- espace). SECURITY INVOKER : le type de l'entretien se lit sous la RLS du compte qui écrit.
create or replace function public.interview_exercise_space_guard() returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_kind text;
begin
  if new.space_by = 'person' and new.space is not null then
    return new;
  end if;
  select i.kind into v_kind from public.interview i where i.id = new.interview_id and i.user_id = new.user_id;
  new.space := public.interview_exercise_space_rule(
    v_kind, new.format, new.title, new.oral_prompt, new.signature, new.starter_code, new.tests);
  new.space_by := 'rule';
  return new;
end $$;

revoke all on function public.interview_exercise_space_guard() from public, anon, authenticated;

drop trigger if exists interview_exercise_space on public.interview_exercise;
create trigger interview_exercise_space before insert or update of
  space, space_by, format, title, oral_prompt, signature, starter_code, tests
  on public.interview_exercise
  for each row execute function public.interview_exercise_space_guard();

-- Le type d'un entretien change (« comportemental ») : ses questions rangées par la règle se
-- re-rangent. UPDATE avec WHERE (pg-safeupdate, 178).
create or replace function public.interview_kind_respace() returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.kind is distinct from old.kind then
    update public.interview_exercise e
       set space_by = 'rule'
     where e.interview_id = new.id and e.user_id = new.user_id and e.space_by = 'rule';
  end if;
  return new;
end $$;

revoke all on function public.interview_kind_respace() from public, anon, authenticated;

drop trigger if exists interview_kind_respace on public.interview;
create trigger interview_kind_respace after update of kind on public.interview
  for each row execute function public.interview_kind_respace();

-- Rangement des questions existantes (sans toucher leur date de modification).
alter table public.interview_exercise disable trigger interview_exercise_touch;
update public.interview_exercise e
   set space = public.interview_exercise_space_rule(
         i.kind, e.format, e.title, e.oral_prompt, e.signature, e.starter_code, e.tests),
       space_by = 'rule'
  from public.interview i
 where i.id = e.interview_id and e.space is null;
alter table public.interview_exercise enable trigger interview_exercise_touch;

alter table public.interview_exercise alter column space set not null;

create index if not exists interview_exercise_user_space on public.interview_exercise (user_id, space);

-- -----------------------------------------------------------------------------
-- B. Les passages (moteur d'entraînement)
-- -----------------------------------------------------------------------------
create table if not exists public.training_review (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  exercise_id   uuid,
  real_key      text constraint training_review_real_key_check
                check (real_key is null or real_key ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  grade         smallint not null constraint training_review_grade_check check (grade between 1 and 4),
  feedback      text constraint training_review_feedback_check
                check (feedback is null or char_length(feedback) <= 2000),
  answer        text constraint training_review_answer_check
                check (answer is null or char_length(answer) <= 8000),
  -- Le jour LOCAL du passage (fuseau du compte), celui que lit le moteur.
  reviewed_on   date not null,
  reviewed_at   timestamptz not null default now(),
  elapsed_days  int not null constraint training_review_elapsed_check check (elapsed_days between 0 and 36500),
  stability     double precision not null
                constraint training_review_stability_check check (stability > 0 and stability <= 36500),
  difficulty    double precision not null
                constraint training_review_difficulty_check check (difficulty between 1 and 10),
  interval_days int not null constraint training_review_interval_check check (interval_days between 1 and 365),
  due_on        date not null,
  origin        text not null default 'app' constraint training_review_origin_check check (origin in ('app', 'mcp')),
  created_at    timestamptz not null default now(),
  constraint training_review_one_target check ((exercise_id is null) <> (real_key is null)),
  constraint training_review_due check (due_on = reviewed_on + interval_days),
  constraint training_review_exercise_fkey foreign key (exercise_id, user_id)
    references public.interview_exercise (id, user_id) on delete cascade
);

comment on table public.training_review is
  'Passages d''entraînement (221) : note 1-4 + mémoire FSRS-6 qui en sort. Append-only ; l''état d''une question = son dernier passage.';

create index if not exists training_review_exercise on public.training_review (user_id, exercise_id, reviewed_on desc, reviewed_at desc)
  where exercise_id is not null;
create index if not exists training_review_real on public.training_review (user_id, real_key, reviewed_on desc, reviewed_at desc)
  where real_key is not null;
create index if not exists training_review_user_day on public.training_review (user_id, reviewed_on desc);
create index if not exists training_review_exercise_fk on public.training_review (exercise_id) where exercise_id is not null;

alter table public.training_review enable row level security;
drop policy if exists training_review_own on public.training_review;
create policy training_review_own on public.training_review for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists paywall on public.training_review;
create policy paywall on public.training_review as restrictive for all to authenticated
  using ((select public.kairo_has_access())) with check ((select public.kairo_has_access()));

-- Append-only : pas d'UPDATE (une note se défait en supprimant son passage).
revoke all on public.training_review from public, anon, authenticated, service_role;
grant select, insert, delete on public.training_review to authenticated;

-- Un passage ne date ni de demain (au fuseau le plus en avance, +14 h) ni d'avant le dernier
-- passage de la même question : la chaîne des mémoires reste dans l'ordre des jours.
create or replace function public.training_review_guard() returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_last date;
begin
  if new.reviewed_on > (now() at time zone 'Pacific/Kiritimati')::date then
    raise exception 'training_review_future: un passage ne date pas de demain' using errcode = 'check_violation';
  end if;
  select max(r.reviewed_on) into v_last from public.training_review r
   where r.user_id = new.user_id
     and (r.exercise_id = new.exercise_id or r.real_key = new.real_key);
  if v_last is not null and new.reviewed_on < v_last then
    raise exception 'training_review_order: un passage ne date pas d''avant le dernier (%)', v_last using errcode = 'check_violation';
  end if;
  return new;
end $$;

revoke all on function public.training_review_guard() from public, anon, authenticated;

drop trigger if exists training_review_guard on public.training_review;
create trigger training_review_guard before insert on public.training_review
  for each row execute function public.training_review_guard();

drop trigger if exists training_review_cap on public.training_review;
create trigger training_review_cap before insert on public.training_review
  for each row execute function public.interview_row_cap('50000');

-- -----------------------------------------------------------------------------
-- C. Les fiches de veille (Leviers › Veille compétences)
-- -----------------------------------------------------------------------------
create or replace function public.skill_post_skills_ok(p_skills text[]) returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(cardinality(p_skills), 0) <= 40
     and not exists (select 1 from unnest(p_skills) s where s is null or btrim(s) = '' or char_length(s) > 60)
$$;

revoke all on function public.skill_post_skills_ok(text[]) from public, anon;
grant execute on function public.skill_post_skills_ok(text[]) to authenticated, service_role;

create table if not exists public.skill_post (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  summary      text not null constraint skill_post_summary_check
               check (btrim(summary) <> '' and char_length(summary) <= 600),
  skills       text[] not null default '{}' constraint skill_post_skills_check check (public.skill_post_skills_ok(skills)),
  author       text constraint skill_post_author_check check (author is null or (btrim(author) <> '' and char_length(author) <= 200)),
  source_url   text constraint skill_post_source_url_check
               check (source_url is null or (source_url ~ '^https://' and char_length(source_url) <= 2000)),
  -- Le jour du post quand on le connaît ; le jour où la personne l'a gardé, toujours.
  posted_on    date,
  saved_on     date not null default current_date,
  origin       text not null default 'app' constraint skill_post_origin_check check (origin in ('app', 'mcp', 'vault')),
  -- Clé d'import (une note du vault et son bloc) : un import rejoué ne double rien.
  import_key   text constraint skill_post_import_key_check check (import_key is null or char_length(import_key) <= 300),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint skill_post_import_one unique (user_id, import_key)
);

create unique index if not exists skill_post_source_one on public.skill_post (user_id, source_url) where source_url is not null;
create index if not exists skill_post_user_saved on public.skill_post (user_id, saved_on desc);

alter table public.skill_post enable row level security;
drop policy if exists skill_post_own on public.skill_post;
create policy skill_post_own on public.skill_post for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists paywall on public.skill_post;
create policy paywall on public.skill_post as restrictive for all to authenticated
  using ((select public.kairo_has_access())) with check ((select public.kairo_has_access()));

revoke all on public.skill_post from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.skill_post to authenticated;

drop trigger if exists skill_post_touch on public.skill_post;
create trigger skill_post_touch before update on public.skill_post
  for each row execute function public.touch_updated_at();

drop trigger if exists skill_post_cap on public.skill_post;
create trigger skill_post_cap before insert on public.skill_post
  for each row execute function public.interview_row_cap('2000');

-- -----------------------------------------------------------------------------
-- D. Les ajouts de préparation (entreprise × tour), privés
-- -----------------------------------------------------------------------------
create table if not exists public.prep_entry (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null default auth.uid() references auth.users(id) on delete cascade,
  -- Clé de l'entreprise : celle de sa fiche au catalogue, sinon le slug de son nom.
  company_key   text not null constraint prep_entry_company_key_check check (company_key ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  company_name  text not null constraint prep_entry_company_name_check
                check (btrim(company_name) <> '' and char_length(company_name) <= 120),
  -- Le tour : celui d'une fiche (« test-en-ligne ») ou un tour nouveau.
  round_slug    text not null constraint prep_entry_round_slug_check check (round_slug ~ '^[a-z0-9][a-z0-9-]{0,79}$'),
  round_title   text not null constraint prep_entry_round_title_check
                check (btrim(round_title) <> '' and char_length(round_title) <= 120),
  kind          text not null default 'technical' constraint prep_entry_kind_check
                check (kind in ('online_test', 'phone_screen', 'technical', 'behavioral', 'case_study', 'final_round', 'other')),
  summary       text not null constraint prep_entry_summary_check
                check (btrim(summary) <> '' and char_length(summary) <= 1200),
  reliability   text not null default 'candidates' constraint prep_entry_reliability_check
                check (reliability in ('official', 'candidates')),
  source_url    text constraint prep_entry_source_url_check
                check (source_url is null or (source_url ~ '^https://' and char_length(source_url) <= 2000)),
  source_label  text constraint prep_entry_source_label_check
                check (source_label is null or (btrim(source_label) <> '' and char_length(source_label) <= 200)),
  quote         text constraint prep_entry_quote_check check (quote is null or char_length(quote) <= 400),
  checked_on    date,
  -- Où ranger un tour nouveau parmi ceux de la fiche (1 = le premier) ; nul = à la fin.
  position      smallint constraint prep_entry_position_check check (position is null or position between 1 and 50),
  origin        text not null default 'app' constraint prep_entry_origin_check check (origin in ('app', 'mcp')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint prep_entry_one unique (user_id, company_key, round_slug),
  -- « Vérifié » jamais sans une source datée (règle de la préparation, 20/10).
  constraint prep_entry_official_sourced check (reliability <> 'official' or (source_url is not null and checked_on is not null))
);

alter table public.prep_entry enable row level security;
drop policy if exists prep_entry_own on public.prep_entry;
create policy prep_entry_own on public.prep_entry for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

drop policy if exists paywall on public.prep_entry;
create policy paywall on public.prep_entry as restrictive for all to authenticated
  using ((select public.kairo_has_access())) with check ((select public.kairo_has_access()));

revoke all on public.prep_entry from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.prep_entry to authenticated;

drop trigger if exists prep_entry_touch on public.prep_entry;
create trigger prep_entry_touch before update on public.prep_entry
  for each row execute function public.touch_updated_at();

drop trigger if exists prep_entry_cap on public.prep_entry;
create trigger prep_entry_cap before insert on public.prep_entry
  for each row execute function public.interview_row_cap('500');

notify pgrst, 'reload schema';

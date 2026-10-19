-- =============================================================================
-- 143 — Préparation des entretiens, par entreprise et par tour (20/10/2026).
--
-- Le CATALOGUE (catégories, fiches d'entreprise découpées en tours, sources datées, exercices
-- inventés) est PUBLIC et vit dans le dépôt (app/src/lib/prep/) : rien de public en base. Cette
-- migration ne porte que la partie PRIVÉE, à chaque compte :
--
--   prep_plan          son plan pour une entreprise du catalogue (clé), avec une date de rappel ;
--   prep_plan_item     les choses à travailler, avec un rythme par semaine ;
--   prep_session       les séances cochées (une ligne par séance, datée) ;
--   prep_practice      ses tests sur un exercice inventé du catalogue ;
--   prep_attempt       ses essais sur un exercice inventé (50 derniers par exercice) ;
--   interview.prep_round_key      le tour du catalogue qu'un de SES entretiens a passé : c'est
--                                 ce qui fait passer ce tour en « vérifié » pour lui seul ;
--   interview_exercise.ready_at   un de SES exercices qu'il sait réexpliquer.
--
-- CONFIDENTIALITÉ : RLS `user_id = (select auth.uid())` sur chaque table, clés étrangères
-- composées (une ligne enfant est du compte de son plan) ; ni visiteur ni worker n'y ont accès.
-- Aucun contenu d'un compte ne nourrit le catalogue public ni un modèle d'IA.
-- Plafonds par compte (compteur générique de la 142) : 100 plans, 1 000 choses à travailler,
-- 5 000 séances, 1 000 exercices pratiqués, 3 000 essais.
--
-- Suppose : 142 (interview, interview_exercise, interview_row_cap), 001 (touch_updated_at).
-- ADDITIVE : cinq tables, deux colonnes nullables, une contrainte sur la colonne ajoutée.
-- Rejouable. Sans elle, l'app tourne : la Préparation affiche le catalogue public et dit
-- « pas encore disponible » pour le plan ; les pages Entretiens (142) ne lisent jamais ces
-- colonnes. Retour arrière : supabase/rollback/143_interview_prep_down.sql.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Le plan d'entraînement d'un compte pour une entreprise du catalogue : des choses à
-- travailler (un rythme par semaine), des séances cochées, et une date de rappel.
-- -----------------------------------------------------------------------------
create table if not exists public.prep_plan (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null default auth.uid() references auth.users(id) on delete cascade,
  company_key text not null
              constraint prep_plan_company_key_check check (company_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(company_key) <= 60),
  remind_on   date,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint prep_plan_id_user unique (id, user_id),
  constraint prep_plan_one_per_company unique (user_id, company_key)
);

create table if not exists public.prep_plan_item (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  plan_id    uuid not null,
  position   int not null default 0 constraint prep_plan_item_position_check check (position between 0 and 999),
  text       text not null
             constraint prep_plan_item_text_check check (btrim(text) <> '' and char_length(text) <= 200),
  per_week   int constraint prep_plan_item_per_week_check check (per_week is null or per_week between 1 and 14),
  created_at timestamptz not null default now(),
  constraint prep_plan_item_id_user unique (id, user_id),
  constraint prep_plan_item_plan_fkey foreign key (plan_id, user_id)
    references public.prep_plan (id, user_id) on delete cascade
);

create index if not exists prep_plan_item_plan on public.prep_plan_item (plan_id, position);
create index if not exists prep_plan_item_user on public.prep_plan_item (user_id);

create table if not exists public.prep_session (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users(id) on delete cascade,
  item_id    uuid not null,
  done_on    date not null default current_date,
  created_at timestamptz not null default clock_timestamp(),
  constraint prep_session_item_fkey foreign key (item_id, user_id)
    references public.prep_plan_item (id, user_id) on delete cascade
);

create index if not exists prep_session_item on public.prep_session (item_id, done_on desc);
create index if not exists prep_session_user on public.prep_session (user_id);

alter table public.prep_plan enable row level security;
alter table public.prep_plan_item enable row level security;
alter table public.prep_session enable row level security;
drop policy if exists prep_plan_own on public.prep_plan;
drop policy if exists prep_plan_item_own on public.prep_plan_item;
drop policy if exists prep_session_own on public.prep_session;
create policy prep_plan_own on public.prep_plan for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy prep_plan_item_own on public.prep_plan_item for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy prep_session_own on public.prep_session for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.prep_plan, public.prep_plan_item, public.prep_session from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.prep_plan, public.prep_plan_item, public.prep_session to authenticated;

-- -----------------------------------------------------------------------------
-- S'entraîner sur un exercice INVENTÉ du catalogue public : mes tests et mes essais restent à
-- moi (même forme que interview_attempt, 50 derniers gardés par exercice).
-- -----------------------------------------------------------------------------
create table if not exists public.prep_practice (
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  exercise_key text not null
               constraint prep_practice_exercise_key_check check (exercise_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(exercise_key) <= 80),
  tests        text constraint prep_practice_tests_check check (tests is null or char_length(tests) <= 50000),
  updated_at   timestamptz not null default now(),
  constraint prep_practice_pkey primary key (user_id, exercise_key)
);

create table if not exists public.prep_attempt (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null default auth.uid() references auth.users(id) on delete cascade,
  exercise_key       text not null
                     constraint prep_attempt_exercise_key_check check (exercise_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(exercise_key) <= 80),
  started_at         timestamptz not null,
  finished_at        timestamptz not null default now(),
  elapsed_seconds    int not null constraint prep_attempt_elapsed_check check (elapsed_seconds between 0 and 86400),
  time_limit_seconds int constraint prep_attempt_limit_check check (time_limit_seconds is null or time_limit_seconds between 60 and 36000),
  code               text not null constraint prep_attempt_code_check check (char_length(code) <= 100000),
  tests              text constraint prep_attempt_tests_check check (tests is null or char_length(tests) <= 50000),
  status             text not null
                     constraint prep_attempt_status_check check (status in ('passed', 'failed', 'error', 'timeout', 'no_tests')),
  passed             int not null default 0 constraint prep_attempt_passed_check check (passed between 0 and 1000),
  failed             int not null default 0 constraint prep_attempt_failed_check check (failed between 0 and 1000),
  output             text constraint prep_attempt_output_check check (output is null or char_length(output) <= 20000),
  results            jsonb not null default '[]'::jsonb
                     constraint prep_attempt_results_check
                     check (jsonb_typeof(results) = 'array' and jsonb_array_length(results) <= 200 and octet_length(results::text) <= 65536),
  created_at         timestamptz not null default clock_timestamp(),
  constraint prep_attempt_times_check check (finished_at >= started_at)
);

create index if not exists prep_attempt_user_key on public.prep_attempt (user_id, exercise_key, created_at desc);

create or replace function public.prep_attempt_keep_recent() returns trigger
language plpgsql set search_path = '' as $$
begin
  delete from public.prep_attempt a
   where a.user_id = new.user_id and a.exercise_key = new.exercise_key
     and a.id not in (select k.id from public.prep_attempt k
                       where k.user_id = new.user_id and k.exercise_key = new.exercise_key
                       order by k.created_at desc, k.id desc
                       limit 50);
  return null;
end $$;
revoke all on function public.prep_attempt_keep_recent() from public, anon, authenticated;

drop trigger if exists prep_attempt_keep_recent on public.prep_attempt;
create trigger prep_attempt_keep_recent after insert on public.prep_attempt
  for each row execute function public.prep_attempt_keep_recent();

alter table public.prep_practice enable row level security;
alter table public.prep_attempt enable row level security;
drop policy if exists prep_practice_own on public.prep_practice;
drop policy if exists prep_attempt_own on public.prep_attempt;
create policy prep_practice_own on public.prep_practice for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy prep_attempt_own on public.prep_attempt for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

revoke all on public.prep_practice, public.prep_attempt from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.prep_practice to authenticated;
grant select, insert, delete on public.prep_attempt to authenticated;

-- -----------------------------------------------------------------------------
-- Plafonds par compte (garde-fou d'abus) : le compteur générique de la 142.
-- -----------------------------------------------------------------------------
drop trigger if exists prep_plan_cap on public.prep_plan;
create trigger prep_plan_cap before insert on public.prep_plan
  for each row execute function public.interview_row_cap('100');
drop trigger if exists prep_plan_item_cap on public.prep_plan_item;
create trigger prep_plan_item_cap before insert on public.prep_plan_item
  for each row execute function public.interview_row_cap('1000');
drop trigger if exists prep_session_cap on public.prep_session;
create trigger prep_session_cap before insert on public.prep_session
  for each row execute function public.interview_row_cap('5000');
drop trigger if exists prep_practice_cap on public.prep_practice;
create trigger prep_practice_cap before insert on public.prep_practice
  for each row execute function public.interview_row_cap('1000');
drop trigger if exists prep_attempt_cap on public.prep_attempt;
create trigger prep_attempt_cap before insert on public.prep_attempt
  for each row execute function public.interview_row_cap('3000');

drop trigger if exists prep_plan_touch on public.prep_plan;
create trigger prep_plan_touch before update on public.prep_plan
  for each row execute function public.touch_updated_at();
drop trigger if exists prep_practice_touch on public.prep_practice;
create trigger prep_practice_touch before update on public.prep_practice
  for each row execute function public.touch_updated_at();

-- -----------------------------------------------------------------------------
-- Le tour du catalogue qu'un entretien a passé (« entreprise:tour ») : c'est ce qui le fait
-- passer en « vérifié » pour CE compte — jamais pour les autres. Et un exercice que la
-- personne sait réexpliquer (questions « sur ton test » des tours suivants).
-- -----------------------------------------------------------------------------
alter table public.interview add column if not exists prep_round_key text;
alter table public.interview drop constraint if exists interview_prep_round_key_check;
alter table public.interview add constraint interview_prep_round_key_check
  check (prep_round_key is null
         or (prep_round_key ~ '^[a-z0-9]+(-[a-z0-9]+)*:[a-z0-9]+(-[a-z0-9]+)*$' and char_length(prep_round_key) <= 120));
create index if not exists interview_prep_round on public.interview (user_id, prep_round_key) where prep_round_key is not null;

alter table public.interview_exercise add column if not exists ready_at timestamptz;

notify pgrst, 'reload schema';

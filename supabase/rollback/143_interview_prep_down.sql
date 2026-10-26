-- Retour arrière de la 143 (préparation des entretiens). Les plans, séances et essais sur les
-- exercices du catalogue sont PERDUS ; les entretiens restent (leurs deux colonnes ajoutées
-- partent). L'app tolère tout cela absent.
drop index if exists public.interview_prep_round;
alter table public.interview drop constraint if exists interview_prep_round_key_check;
alter table public.interview drop column if exists prep_round_key;
alter table public.interview_exercise drop column if exists ready_at;
drop table if exists public.practice_variant;
drop table if exists public.prep_attempt;
drop table if exists public.prep_practice;
drop function if exists public.prep_attempt_keep_recent();
drop table if exists public.prep_session;
drop table if exists public.prep_plan_item;
drop table if exists public.prep_plan;

notify pgrst, 'reload schema';

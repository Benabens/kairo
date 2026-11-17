-- Retour arrière de la 221 (Entretiens v2) : retire les trois tables, la règle et la colonne
-- d'espace. Les questions elles-mêmes (interview_exercise, 142) restent ; seuls leur espace, les
-- passages d'entraînement, les fiches de veille et les ajouts de préparation sont perdus.
drop table if exists public.prep_entry;
drop table if exists public.skill_post;
drop function if exists public.skill_post_skills_ok(text[]);
drop table if exists public.training_review;
drop function if exists public.training_review_guard();
drop trigger if exists interview_kind_respace on public.interview;
drop function if exists public.interview_kind_respace();
drop trigger if exists interview_exercise_space on public.interview_exercise;
drop function if exists public.interview_exercise_space_guard();
drop index if exists public.interview_exercise_user_space;
alter table public.interview_exercise drop column if exists space_by;
alter table public.interview_exercise drop column if exists space;
drop function if exists public.interview_exercise_space_rule(text, text, text, text, text, text, text);
notify pgrst, 'reload schema';

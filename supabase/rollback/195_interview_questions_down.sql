-- Retour arrière de la 195 (Entretiens › Questions) : retire la fonction et les deux tables.
-- Les questions elles-mêmes (interview_exercise, 142) ne sont pas touchées ; seuls l'état de
-- révision, les réponses modèles, les notes et les compétences posées à la main sont perdus.
drop function if exists public.interview_review_mark(uuid, text);
drop table if exists public.interview_tag;
drop table if exists public.interview_review;
notify pgrst, 'reload schema';

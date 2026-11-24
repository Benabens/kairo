-- Retour arrière de la 224 (le cours de la personne) : retire les cours et le lien de cours des
-- questions. Les questions elles-mêmes restent. Le catalogue d'export revient à celui de la 223
-- (rejouer le bloc `kairo_account_export_catalog` de 223_account_export_complete.sql).
alter table public.interview_exercise drop column if exists course_url;
alter table public.interview_exercise drop column if exists course_subject;
drop table if exists public.subject_course;
notify pgrst, 'reload schema';

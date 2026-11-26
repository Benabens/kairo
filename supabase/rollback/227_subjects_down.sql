-- Retour arrière de la 227 (Mes compétences) : retire les ajouts, les lignes liées et la sorte de
-- sujet. Le renommage `fit-motivation` → `behavioral` n'est pas défait (les deux clés désignent la
-- même compétence depuis la 227 ; le titre de la personne n'a pas bougé). Le catalogue d'export
-- revient à celui de la 224 (rejouer son bloc `kairo_account_export_catalog`).
drop table if exists public.subject_cv_line;
drop table if exists public.subject_course_entry;
alter table public.subject_course drop column if exists kind;
notify pgrst, 'reload schema';

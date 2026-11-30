-- Retour arrière de la 229 : les sujets retirés reviennent dans la liste de « Mes compétences ».
alter table public.subject_course drop column if exists hidden_at;
notify pgrst, 'reload schema';

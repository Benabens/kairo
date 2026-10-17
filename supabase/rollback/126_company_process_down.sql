-- Retour arrière de la 126 (« en process » par entreprise). Les entreprises saisies sont
-- perdues : l'Inbox n'en montre plus, le copilote ne demande plus de confirmation. Le code qui
-- les lit et les écrit tolère la table absente.
drop function if exists public.company_process_list();
drop function if exists public.company_process_set(text, date, text);
drop table if exists public.company_process;
drop function if exists public.company_process_normalize();

notify pgrst, 'reload schema';

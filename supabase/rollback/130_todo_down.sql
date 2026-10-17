-- Retour arrière de la 130 (« À faire » d'Aujourd'hui). Les tâches écrites et les tâches auto
-- vues sont perdues ; l'app retombe sur la liste du navigateur (use-todos.ts tolère la table absente).
drop trigger if exists todo_cap on public.todo;
drop table if exists public.todo;
drop function if exists public.todo_cap();

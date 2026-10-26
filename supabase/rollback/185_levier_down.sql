-- Retour arrière de la 185 (leviers). Les leviers écrits par les comptes sont perdus ; l'app
-- retombe sur ce qu'elle faisait avant : la page Leviers dit qu'elle n'est pas disponible,
-- l'agenda ne lit plus aucun levier. Rien d'autre n'est touché.
drop trigger if exists levier_cap on public.levier;
drop trigger if exists levier_before_write on public.levier;
drop table if exists public.levier;
drop function if exists public.levier_cap();
drop function if exists public.levier_before_write();
drop function if exists public.levier_names_ok(text[]);
notify pgrst, 'reload schema';

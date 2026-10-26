-- Retour arrière de la 191 (ex-131) (source des inscrits, compteur de lancement). Les sources
-- enregistrées sont perdues ; l'app tolère leur absence (rien n'est enregistré, la section
-- de Réglages dit « migration non appliquée »).
drop function if exists public.launch_stats(date);
drop function if exists public.record_signup_attribution(text, text, text, text, text);
drop table if exists public.signup_attribution;

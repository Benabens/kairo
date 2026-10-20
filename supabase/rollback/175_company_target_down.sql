-- Retour arrière de la 175 (entreprises cibles). Les listes des comptes sont perdues : le
-- classement les ignore au recalcul suivant (`rerank.py --all`), la section de Réglages dit
-- qu'elle n'est pas disponible. Le code tolère tables et fonctions absentes.
drop function if exists public.kairo_target_names();
drop function if exists public.kairo_company_targets(uuid);
drop function if exists public.company_target_list();
drop function if exists public.company_target_set(jsonb);
drop function if exists public.company_target_names(uuid, text, text);
drop table if exists public.company_target;
drop function if exists public.company_target_normalize();

notify pgrst, 'reload schema';

-- Retour arrière de la 150 (délai de recandidature noté par la personne, noms réunis par le
-- Réseau). Les délais notés sont perdus : l'historique ne garde que ceux des annonces (151), et
-- les noms ne se réunissent plus que par égalité. Le code tolère tables et fonctions absentes.
drop function if exists public.company_alias_groups();
drop function if exists public.company_reapply_list();
drop function if exists public.company_reapply_set(text, int, text);
drop table if exists public.company_reapply;
drop function if exists public.company_reapply_normalize();

notify pgrst, 'reload schema';

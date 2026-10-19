-- Retour arrière de la 148 (clés d'une entreprise cible). La page Chemins répond « indisponible ».
drop function if exists public.reseau_company_keys(text);
delete from public.rate_limit_rule where scope = 'chemins';
notify pgrst, 'reload schema';

-- Retour arrière de la 148 (clés d'une entreprise cible). La page Chemins répond « indisponible ».
drop function if exists public.reseau_company_keys(text);
notify pgrst, 'reload schema';

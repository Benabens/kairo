-- Retour arrière de la 146 (ton parcours). Perdu : ce que le compte a dit de lui (écoles,
-- employeurs, groupes, villes) ; les Chemins se calculent sans affinité.
drop table if exists reseau.self_tie;
drop function if exists reseau.self_tie_guard();
notify pgrst, 'reload schema';
